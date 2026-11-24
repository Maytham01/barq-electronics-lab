/**
 * Schematic compiler: .barq Document -> analog netlist, digital netlist, mixed bridges (CONTRACT §5).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 */

import { catalog } from '../catalog/catalog.js';
import { models as builtinModels, LED_COLOR_MODEL } from '../engine/devices/models.js';
import { normalizeDoc } from './doc.js';
import { connectivity } from './connectivity.js';

const IDEAL_VSOURCE_TYPES = new Set(['VDC', 'VSIN', 'VPULSE', 'VPWL', 'FGEN', 'AMMETER']);
const BRANCH_SOURCE_TYPES = new Set(['VDC', 'BAT', 'VSIN', 'VPULSE', 'VPWL', 'FGEN', 'AMMETER', 'E', 'H']);

/**
 * Compile a .barq circuit document into engine-ready analog/digital netlists and mixed bridges.
 *
 * @param {object} rawDoc
 * @returns {{
 *   ok: boolean,
 *   errors: Array<{code:string, msg:{ar:string,en:string}, parts?:string[], nets?:string[]}>,
 *   warnings: Array<{code:string, msg:{ar:string,en:string}, parts?:string[], nets?:string[]}>,
 *   nets: Array<object>,
 *   analog: { nodes:string[], elements:Array<object>, models:Record<string, object> },
 *   digital: { signals:string[], gates:Array<object> },
 *   bridges: Array<{ kind:'d2a'|'a2d', net:string, signal:string, family:string, elementId:string, part:string, pin:string }>,
 *   partMap: Record<string, string[]>
 * }}
 */
export function compile(rawDoc) {
  const doc = normalizeDoc(rawDoc);
  const conn = connectivity(doc);
  const { nets, pinNet } = conn;

  const errors = [];
  const warnings = [];
  const pushErr = (code, ar, en, extra = {}) => errors.push({ code, msg: { ar, en }, ...extra });
  const pushWarn = (code, ar, en, extra = {}) => warnings.push({ code, msg: { ar, en }, ...extra });

  const customModels = (rawDoc && typeof rawDoc.models === 'object' && rawDoc.models) ? rawDoc.models : {};
  const analogElements = [];
  const analogModels = {};
  const digitalGates = [];
  const digitalSignalSet = new Set();
  const bridges = [];
  const partMap = {};

  const partsById = new Map();
  for (const p of doc.parts) {
    partsById.set(p.id, p);
    partMap[p.id] = [];
  }

  // Validate unknown part types first
  const nonMetaParts = [];
  for (const p of doc.parts) {
    const def = Object.prototype.hasOwnProperty.call(catalog, p.type) ? catalog[p.type] : null;
    if (!def) {
      pushErr(
        'E_UNKNOWN_PART',
        `نوع العنصر «${p.type}» (${p.id}) غير معروف.`,
        `Unknown part type "${p.type}" (${p.id}).`,
        { parts: [p.id] },
      );
      continue;
    }
    if (p.type !== 'GND' && p.type !== 'LABEL') {
      nonMetaParts.push({ part: p, def });
    }
  }

  if (nonMetaParts.length === 0 && errors.length === 0) {
    pushWarn('W_EMPTY', 'الدارة فارغة ولا تحتوي على عناصر.', 'Circuit is empty and contains no parts.');
  }

  // Classify every net as analog, pure digital, or mixed.
  // Net '0' is always analog ground.
  const netInfo = new Map(); // netId -> { id, hasAnalog, digitalIns:[], digitalOuts:[], analogPins:[], nonMetaCount }
  for (const net of nets) {
    const info = {
      id: net.id,
      hasAnalog: net.id === '0',
      digitalIns: [],
      digitalOuts: [],
      analogPins: [],
      nonMetaCount: 0,
      hasLabel: Boolean(net.name),
    };

    for (const ref of net.pins) {
      const p = partsById.get(ref.part);
      const def = p ? catalog[p.type] : null;
      if (!def) continue;
      if (p.type === 'GND' || p.type === 'LABEL') continue;

      info.nonMetaCount += 1;
      const pinDef = def.pins.find((pd) => pd.id === ref.pin);
      if (!pinDef) continue;

      if (pinDef.digital) {
        const entry = {
          part: p,
          def,
          pinDef,
          family: p.params?.family || 'cmos5',
        };
        if (pinDef.dir === 'out') info.digitalOuts.push(entry);
        else info.digitalIns.push(entry);
      } else {
        info.hasAnalog = true;
        info.analogPins.push({ part: p, def, pinDef });
      }
    }

    netInfo.set(net.id, info);
  }

  // Check unconnected pins and completely floating parts
  for (const { part, def } of nonMetaParts) {
    if (part.type === 'VCC') {
      const nid = pinNet[`${part.id}.n`];
      const info = netInfo.get(nid);
      if (!info || (info.nonMetaCount <= 1 && !info.hasLabel && nid !== '0')) {
        pushErr(
          'E_FLOATING_PART',
          `مصدر التغذية ${part.id} غير موصول بأي عنصر آخر.`,
          `Supply rail ${part.id} is floating and not connected to any other part.`,
          { parts: [part.id], nets: nid ? [nid] : [] },
        );
      }
      continue;
    }

    let connectedPins = 0;
    const openPins = [];
    for (const pinDef of def.pins) {
      const nid = pinNet[`${part.id}.${pinDef.id}`];
      const info = netInfo.get(nid);
      const isConnected = Boolean(info && (info.nonMetaCount > 1 || info.hasLabel || nid === '0'));
      if (isConnected) {
        connectedPins += 1;
      } else if (!pinDef.optional) {
        openPins.push(pinDef.id);
      }
    }

    if (connectedPins === 0 && def.pins.length > 0) {
      pushErr(
        'E_FLOATING_PART',
        `العنصر ${part.id} عائم وغير موصول بأي عنصر آخر.`,
        `Part ${part.id} is completely floating (all pins unconnected).`,
        { parts: [part.id] },
      );
    } else if (openPins.length > 0) {
      pushWarn(
        'W_UNCONNECTED_PIN',
        `الطرف (${openPins.join('، ')}) في العنصر ${part.id} غير موصول.`,
        `Unconnected pin(s) (${openPins.join(', ')}) on part ${part.id}.`,
        { parts: [part.id] },
      );
    }
  }

  // Deduplicate identical VCC rails touching the same net; error on conflicting VCC voltages on same net
  const vccByNet = new Map(); // netId -> { id, V }
  const analogNodeSet = new Set();

  const registerModelRef = (part, paramsCopy) => {
    if (part.type === 'LED') {
      const color = paramsCopy.color || 'red';
      const chosen = paramsCopy.model || LED_COLOR_MODEL[color] || 'LED_RED';
      paramsCopy.model = chosen;
      if (customModels[chosen]) {
        analogModels[chosen] = structuredClone(customModels[chosen]);
      } else if (builtinModels[chosen]) {
        analogModels[chosen] = builtinModels[chosen];
      } else {
        pushWarn('W_UNKNOWN_MODEL', `طراز الصمام الضوئي «${chosen}» غير معروف في المكتبة.`, `Unknown LED model "${chosen}".`, { parts: [part.id] });
      }
      return;
    }

    if (Object.prototype.hasOwnProperty.call(paramsCopy, 'model')) {
      let modelName = String(paramsCopy.model || '');
      if (part.type === 'OPAMP' && modelName === 'ideal') {
        modelName = 'ideal_opamp';
        paramsCopy.model = 'ideal_opamp';
      }
      if (customModels[modelName]) {
        analogModels[modelName] = structuredClone(customModels[modelName]);
      } else if (builtinModels[modelName]) {
        analogModels[modelName] = builtinModels[modelName];
      } else if (modelName) {
        pushWarn('W_UNKNOWN_MODEL', `الطراز «${modelName}» في ${part.id} غير معروف في المكتبة.`, `Unknown model "${modelName}" on ${part.id}.`, { parts: [part.id] });
      }
    }
  };

  // Emit analog elements & digital gates
  for (const { part, def } of nonMetaParts) {
    if (part.type === 'VCC') {
      const n = pinNet[`${part.id}.n`];
      const V = Number(part.params?.V ?? 5);
      const existing = vccByNet.get(n);
      if (existing) {
        if (Math.abs(existing.V - V) > 1e-12) {
          pushErr(
            'E_SHORTED_SOURCE',
            `تعارض جهد التغذية على العقدة ${n}: ${existing.id} (${existing.V} V) و ${part.id} (${V} V).`,
            `Conflicting VCC voltages on net ${n}: ${existing.id} (${existing.V} V) vs ${part.id} (${V} V).`,
            { parts: [existing.id, part.id], nets: [n] },
          );
        } else {
          // Alias onto the same VCC element so partMap still resolves cleanly
          partMap[part.id] = [existing.id];
        }
        continue;
      }
      if (n === '0') {
        pushErr(
          'E_SHORTED_SOURCE',
          `مصدر التغذية ${part.id} مقصور مباشرةً بالأرضي.`,
          `Supply rail ${part.id} is shorted directly to ground ('0').`,
          { parts: [part.id], nets: ['0'] },
        );
      }
      vccByNet.set(n, { id: part.id, V });
      analogElements.push({
        id: part.id,
        type: 'VDC',
        nodes: [n, '0'],
        params: { V },
        part: part.id,
      });
      analogNodeSet.add(n);
      analogNodeSet.add('0');
      partMap[part.id] = [part.id];
      continue;
    }

    if (def.domain === 'digital') {
      const pinsObj = {};
      const inputs = [];
      const outputs = [];
      for (const pinDef of def.pins) {
        const sig = pinNet[`${part.id}.${pinDef.id}`];
        const info = netInfo.get(sig);
        const isConnected = Boolean(info && (info.nonMetaCount > 1 || info.hasLabel || sig === '0'));
        if (pinDef.optional && !isConnected) {
          pinsObj[pinDef.id] = null;
          if (pinDef.dir !== 'out') inputs.push(null);
          continue;
        }
        pinsObj[pinDef.id] = sig;
        digitalSignalSet.add(sig);
        if (pinDef.dir === 'out') outputs.push(sig);
        else inputs.push(sig);
      }
      digitalGates.push({
        id: part.id,
        type: part.type,
        inputs,
        outputs,
        pins: pinsObj,
        params: structuredClone(part.params ?? {}),
      });
      partMap[part.id] = [part.id];
      continue;
    }

    // Analog or mixed (e.g. TIMER555) part -> analog element
    const nodes = def.pins.map((pinDef) => {
      const nid = pinNet[`${part.id}.${pinDef.id}`];
      analogNodeSet.add(nid);
      return nid;
    });
    const paramsCopy = structuredClone(part.params ?? {});
    registerModelRef(part, paramsCopy);

    // Check F/H controlled source reference
    if (part.type === 'F' || part.type === 'H') {
      const ctrlId = String(paramsCopy.ctrl || '');
      const ctrlPart = partsById.get(ctrlId);
      if (!ctrlPart || !BRANCH_SOURCE_TYPES.has(ctrlPart.type)) {
        pushErr(
          'E_INVALID_CTRL',
          `مصدر التحكم «${ctrlId}» في ${part.id} غير موجود أو ليس مصدر جهد/أميتر.`,
          `Control source "${ctrlId}" referenced by ${part.id} does not exist or has no branch current.`,
          { parts: [part.id] },
        );
      }
    }

    analogElements.push({
      id: part.id,
      type: part.type,
      nodes,
      params: paramsCopy,
      part: part.id,
    });
    partMap[part.id] = [part.id];
  }

  // Emit mixed-signal bridges (CONTRACT §5) and check digital multi-driver contention
  const usedElemIds = new Set(analogElements.map((e) => e.id));
  const uniqueBridgeId = (prefix) => {
    let idx = 1;
    while (usedElemIds.has(`${prefix}_${idx}`)) idx += 1;
    const id = `${prefix}_${idx}`;
    usedElemIds.add(id);
    return id;
  };

  for (const info of netInfo.values()) {
    const nonTristateOuts = info.digitalOuts.filter((d) => d.part.type !== 'TRIBUF');
    if (nonTristateOuts.length > 1) {
      pushWarn(
        'W_MULTI_DRIVER',
        `العقدة الرقمية ${info.id} موصولة بأكثر من مخرج منطقي (${nonTristateOuts.map((d) => d.part.id).join('، ')}).`,
        `Digital net ${info.id} has multiple driving outputs (${nonTristateOuts.map((d) => d.part.id).join(', ')}).`,
        { nets: [info.id], parts: nonTristateOuts.map((d) => d.part.id) },
      );
    }

    const isMixed = info.hasAnalog && (info.digitalIns.length > 0 || info.digitalOuts.length > 0);
    if (!isMixed) continue;

    digitalSignalSet.add(info.id);
    analogNodeSet.add(info.id);
    analogNodeSet.add('0');

    for (const drv of info.digitalOuts) {
      const elemId = uniqueBridgeId(`DOUT_${info.id}`);
      bridges.push({
        kind: 'd2a',
        net: info.id,
        signal: info.id,
        family: drv.family,
        elementId: elemId,
        part: drv.part.id,
        pin: drv.pinDef.id,
      });
      analogElements.push({
        id: elemId,
        type: 'DOUT',
        nodes: [info.id, '0'],
        params: { family: drv.family, level: 0 },
        part: drv.part.id,
      });
    }

    for (const rcv of info.digitalIns) {
      const elemId = uniqueBridgeId(`DIN_${info.id}`);
      bridges.push({
        kind: 'a2d',
        net: info.id,
        signal: info.id,
        family: rcv.family,
        elementId: elemId,
        part: rcv.part.id,
        pin: rcv.pinDef.id,
      });
      analogElements.push({
        id: elemId,
        type: 'DIN',
        nodes: [info.id, '0'],
        params: { family: rcv.family },
        part: rcv.part.id,
      });
    }
  }

  // ── Analog structural checks ────────────────────────────────────────────────────────────────
  if (analogElements.length > 0) {
    // 1. Ground check (CONTRACT §2)
    if (!analogNodeSet.has('0')) {
      pushErr(
        'E_NO_GROUND',
        'الدارة لا تحتوي على مرجع أرضي (GND). أضف رمز أرضي واحد على الأقل.',
        'Circuit has no ground reference (GND). Add at least one Ground part.',
      );
    } else {
      // 2. Check for analog components/islands completely disconnected from ground '0'
      const adj = new Map(); // node -> Array<{ to, part }>
      const addEdge = (u, v, partId) => {
        if (!adj.has(u)) adj.set(u, []);
        if (!adj.has(v)) adj.set(v, []);
        adj.get(u).push({ to: v, part: partId });
        adj.get(v).push({ to: u, part: partId });
      };

      for (const el of analogElements) {
        const ns = el.nodes;
        for (let i = 1; i < ns.length; i += 1) {
          addEdge(ns[0], ns[i], el.part);
        }
      }

      const visited = new Set(['0']);
      const queue = ['0'];
      for (let head = 0; head < queue.length; head += 1) {
        const cur = queue[head];
        for (const edge of adj.get(cur) ?? []) {
          if (!visited.has(edge.to)) {
            visited.add(edge.to);
            queue.push(edge.to);
          }
        }
      }

      const floatingSubParts = new Set();
      const floatingNets = new Set();
      for (const el of analogElements) {
        if (el.nodes.some((n) => !visited.has(n))) {
          // Only report if not already flagged as an isolated floating part
          const alreadyFlagged = errors.some((e) => e.code === 'E_FLOATING_PART' && e.parts?.includes(el.part));
          if (!alreadyFlagged) {
            floatingSubParts.add(el.part);
            for (const n of el.nodes) {
              if (!visited.has(n)) floatingNets.add(n);
            }
          }
        }
      }
      if (floatingSubParts.size > 0) {
        pushErr(
          'E_FLOATING_PART',
          `العناصر (${[...floatingSubParts].join('، ')}) معزولة عن الأرضي (لا يوجد مسار متصل بالمرجع 0).`,
          `Floating subcircuit disconnected from ground ('0'): ${[...floatingSubParts].join(', ')}.`,
          { parts: [...floatingSubParts], nets: [...floatingNets] },
        );
      }
    }

    // 3. Short-circuited ideal voltage source & voltage-source loops
    const idealVAdj = new Map(); // node -> Array<{ to, id, part }>
    const reportedShortLoops = new Set();

    const isIdealVSource = (el) => {
      if (IDEAL_VSOURCE_TYPES.has(el.type)) return true;
      if (el.type === 'BAT') return Number(el.params?.Rint ?? 0) <= 0;
      return false;
    };

    for (const el of analogElements) {
      if (!isIdealVSource(el)) continue;
      const [np, nn] = el.nodes;
      if (np === nn) {
        pushErr(
          'E_SHORTED_SOURCE',
          `مصدر الجهد ${el.id} مقصور على نفسه (نفس العقدة ${np}).`,
          `Voltage source ${el.id} is short-circuited (both terminals on net ${np}).`,
          { parts: [el.part], nets: [np] },
        );
        continue;
      }

      // Check if an existing path of ideal voltage sources already connects np and nn
      const seen = new Set([np]);
      const parentEdge = new Map();
      const q = [np];
      let foundCycle = false;
      for (let head = 0; head < q.length && !foundCycle; head += 1) {
        const cur = q[head];
        for (const e of idealVAdj.get(cur) ?? []) {
          if (e.to === nn) {
            // Cycle of ideal voltage sources detected!
            const loopParts = new Set([el.part, e.part]);
            let trace = cur;
            while (parentEdge.has(trace)) {
              const pe = parentEdge.get(trace);
              loopParts.add(pe.part);
              trace = pe.from;
            }
            const key = [...loopParts].sort().join(',');
            if (!reportedShortLoops.has(key)) {
              reportedShortLoops.add(key);
              pushErr(
                'E_SHORTED_SOURCE',
                `حلقة مصادر جهد مثالية متصلة على التوازي بدون مقاومة (${[...loopParts].join('، ')}).`,
                `Short-circuited loop of ideal voltage sources (${[...loopParts].join(', ')}).`,
                { parts: [...loopParts], nets: [np, nn] },
              );
            }
            foundCycle = true;
            break;
          }
          if (!seen.has(e.to)) {
            seen.add(e.to);
            parentEdge.set(e.to, { from: cur, part: e.part });
            q.push(e.to);
          }
        }
      }

      if (!idealVAdj.has(np)) idealVAdj.set(np, []);
      if (!idealVAdj.has(nn)) idealVAdj.set(nn, []);
      idealVAdj.get(np).push({ to: nn, id: el.id, part: el.part });
      idealVAdj.get(nn).push({ to: np, id: el.id, part: el.part });
    }
  }

  const analogNodes = [...analogNodeSet].sort((a, b) => {
    if (a === '0') return -1;
    if (b === '0') return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });

  const digitalSignals = [...digitalSignalSet].sort();

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    nets,
    analog: {
      nodes: analogNodes,
      elements: analogElements,
      models: analogModels,
    },
    digital: {
      signals: digitalSignals,
      gates: digitalGates,
    },
    bridges,
    partMap,
  };
}
