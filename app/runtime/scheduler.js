/**
 * BARQ Mixed-Signal Co-Simulation Scheduler (CONTRACT §8.1–§8.4).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 *
 * Responsibilities:
 *   - Compile circuit documents and construct canonical topology tables
 *   - Compute automatic visual simulation speed from circuit time constants / frequencies
 *   - Co-simulate analog MNA + event-driven digital in lock-step at event boundaries
 *   - Evaluate a2d thresholds with hysteresis and drive d2a DOUT elements
 *   - Recompile on edits while preserving state when netlist topology is unchanged
 *   - Populate display outputs (LED, LAMP, LOGICOUT, SEG7) and stream ring buffers
 *   - Execute isolated OP / AC / DC / TRAN analyses keyed by schematic net & part IDs
 */

import { part as getCatalogPart } from '../catalog/catalog.js';
import { makeBilingualError } from './strings.js';
import { StreamManager } from './streams.js';
import { resolveEngines } from './stubs.js';

export const PROTOCOL_VERSION = 1;

export const LOGIC_FAMILIES = Object.freeze({
  cmos5:  { vol: 0.0, voh: 5.0, vil: 1.50, vih: 3.50 },
  cmos33: { vol: 0.0, voh: 3.3, vil: 0.99, vih: 2.31 },
  ttl:    { vol: 0.2, voh: 3.4, vil: 0.80, vih: 2.00 },
});

const LOGIC_CHAR = ['0', '1', 'X', 'Z'];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function round125(val) {
  if (!Number.isFinite(val) || val <= 0) return 1;
  const exp = Math.floor(Math.log10(val));
  const base = Math.pow(10, exp);
  const mant = val / base;
  let nice = 1;
  if (mant >= 7.5) nice = 10;
  else if (mant >= 3.5) nice = 5;
  else if (mant >= 1.5) nice = 2;
  return nice * base;
}

/**
 * Compute an intuitive realtime speed (sim-seconds per wall-second) so circuit
 * dynamics (waves, blinks, RC charging) are clearly visible (~1.5 cycles/sec).
 * @param {object} doc
 * @param {object} compiled
 * @returns {number}
 */
export function computeAutoSpeed(doc, compiled) {
  const parts = doc?.parts || [];
  const freqs = [];
  const resVals = [];
  const capVals = [];
  const indVals = [];

  for (const p of parts) {
    const prm = p.params || {};
    if (p.type === 'VSIN' || p.type === 'FGEN' || p.type === 'CLOCK') {
      const f = Number(prm.f);
      if (Number.isFinite(f) && f > 0) freqs.push(f);
    } else if (p.type === 'VPULSE') {
      const per = Number(prm.PER ?? prm.per);
      if (Number.isFinite(per) && per > 0) freqs.push(1 / per);
    } else if (p.type === 'VPWL' && Array.isArray(prm.points) && prm.points.length >= 2) {
      const span = Number(prm.points[prm.points.length - 1][0]) - Number(prm.points[0][0]);
      if (Number.isFinite(span) && span > 0) freqs.push(1 / span);
    } else if (p.type === 'R' || p.type === 'POT') {
      const r = Number(prm.R ?? (p.type === 'POT' ? 10000 : 1000));
      if (Number.isFinite(r) && r > 0) resVals.push(r);
    } else if (p.type === 'C' || p.type === 'CPOL') {
      const c = Number(prm.C ?? 1e-6);
      if (Number.isFinite(c) && c > 0) capVals.push(c);
    } else if (p.type === 'L') {
      const l = Number(prm.L ?? 1e-3);
      if (Number.isFinite(l) && l > 0) indVals.push(l);
    }
  }

  // Also check compiled elements in case doc params omitted defaults
  for (const el of compiled?.analog?.elements || []) {
    if (el.type === 'VSIN' || el.type === 'FGEN') {
      const f = Number(el.params?.f);
      if (Number.isFinite(f) && f > 0) freqs.push(f);
    } else if (el.type === 'R') {
      const r = Number(el.params?.R);
      if (Number.isFinite(r) && r > 0) resVals.push(r);
    } else if (el.type === 'C' || el.type === 'CPOL') {
      const c = Number(el.params?.C);
      if (Number.isFinite(c) && c > 0) capVals.push(c);
    } else if (el.type === 'L') {
      const l = Number(el.params?.L);
      if (Number.isFinite(l) && l > 0) indVals.push(l);
    }
  }
  for (const g of compiled?.digital?.gates || []) {
    if (g.type === 'CLOCK') {
      const f = Number(g.params?.f);
      if (Number.isFinite(f) && f > 0) freqs.push(f);
    }
  }

  let charPeriod = null;
  if (freqs.length > 0) {
    const fMax = Math.max(...freqs);
    charPeriod = 1 / fMax;
  } else {
    const taus = [];
    const rEff = resVals.length > 0
      ? Math.exp(resVals.reduce((s, r) => s + Math.log(r), 0) / resVals.length)
      : 1000;
    for (const c of capVals) taus.push(rEff * c);
    for (const l of indVals) taus.push(l / rEff);
    if (capVals.length > 0 && indVals.length > 0) {
      taus.push(2 * Math.PI * Math.sqrt(Math.min(...indVals) * Math.min(...capVals)));
    }
    if (taus.length > 0) {
      charPeriod = Math.min(...taus) * 2.5;
    }
  }

  if (charPeriod === null || !Number.isFinite(charPeriod) || charPeriod <= 0) {
    return 1;
  }

  const targetCyclesPerWallSec = 1.5;
  const rawSpeed = charPeriod * targetCyclesPerWallSec;
  return clamp(round125(rawSpeed), 1e-9, 100);
}

/**
 * Compute a structural topology hash ignoring parameter values (used to preserve
 * state across doc:changed recompiles when topology is identical).
 */
export function computeTopologySignature(doc, compiled) {
  const nets = (compiled?.nets || []).map((n) => n.id).sort().join(',');
  const elems = (compiled?.analog?.elements || [])
    .map((e) => `${e.id}:${e.type}:${(e.nodes || []).join('/')}`)
    .sort()
    .join(';');
  const gates = (compiled?.digital?.gates || [])
    .map((g) => `${g.id}:${g.type}:${(g.inputs || []).join('/')}>${(g.outputs || []).join('/')}`)
    .sort()
    .join(';');
  const bridges = (compiled?.bridges || [])
    .map((b) => `${b.kind}:${b.net}:${b.signal}:${b.family || 'cmos5'}`)
    .sort()
    .join(';');
  const partIds = (doc?.parts || []).map((p) => `${p.id}:${p.type}`).sort().join(',');
  return `${partIds}|${nets}|${elems}|${gates}|${bridges}`;
}

function getPinDefsForPart(partObj) {
  const def = getCatalogPart(partObj.type);
  if (def?.pins) return def.pins;
  return [{ id: 'a' }, { id: 'b' }];
}

function normalizeMixedBridges(compiled) {
  const analog = {
    nodes: [...(compiled.analog?.nodes || ['0'])],
    elements: (compiled.analog?.elements || []).map((e) => ({ ...e, nodes: [...(e.nodes || [])], params: { ...(e.params || {}) } })),
    models: { ...(compiled.analog?.models || {}) },
  };
  const bridges = (compiled.bridges || []).map((b) => ({ ...b }));
  const nodeSet = new Set(analog.nodes);

  const ensureNode = (n) => {
    if (!nodeSet.has(n)) {
      nodeSet.add(n);
      analog.nodes.push(n);
    }
  };

  for (const br of bridges) {
    const fam = br.family || 'cmos5';
    const bridgeId = br.elemId || br.elementId;
    if (br.kind === 'd2a') {
      let el = bridgeId ? analog.elements.find((e) => e.id === bridgeId) : null;
      if (!el) {
        el = analog.elements.find((e) => e.type === 'DOUT' && e.nodes?.[0] === br.net);
      }
      if (!el) {
        const id = bridgeId || `DOUT_${br.net}_${analog.elements.length}`;
        ensureNode(br.net);
        ensureNode('0');
        el = { id, type: 'DOUT', nodes: [br.net, '0'], params: { family: fam, level: 0 }, part: br.part || br.net };
        analog.elements.push(el);
      }
      br.elemId = el.id;
    } else if (br.kind === 'a2d') {
      let el = bridgeId ? analog.elements.find((e) => e.id === bridgeId) : null;
      if (!el) {
        el = analog.elements.find((e) => e.type === 'DIN' && e.nodes?.[0] === br.net);
      }
      if (!el) {
        const id = bridgeId || `DIN_${br.net}_${analog.elements.length}`;
        ensureNode(br.net);
        ensureNode('0');
        el = { id, type: 'DIN', nodes: [br.net, '0'], params: { family: fam }, part: br.part || br.net };
        analog.elements.push(el);
      }
      br.elemId = el.id;
    }
  }

  return { analog, bridges };
}

function buildTopologyAndMaps(doc, compiled, rt, analogElements = []) {
  const partsList = (doc?.parts || []).map((p) => p.id);
  const partById = new Map((doc?.parts || []).map((p) => [p.id, p]));
  const partIndex = new Map(partsList.map((id, i) => [id, i]));
  const elemNodesById = new Map((analogElements || []).map((e) => [e.id, e.nodes || []]));

  // Canonical net order: schematic nets from compiled.nets, plus any digital signal not already listed
  const netSet = new Set();
  const nets = [];
  for (const n of compiled.nets || []) {
    if (!netSet.has(n.id)) {
      netSet.add(n.id);
      nets.push(n.id);
    }
  }
  for (const sig of compiled.digital?.signals || []) {
    if (!netSet.has(sig) && !sig.endsWith('_NC')) {
      netSet.add(sig);
      nets.push(sig);
    }
  }
  if (!netSet.has('0') && (compiled.analog?.nodes || []).includes('0')) {
    netSet.add('0');
    nets.unshift('0');
  }
  const netIndex = new Map(nets.map((id, i) => [id, i]));

  // Pin net lookup from compiled.nets
  const pinNet = {};
  for (const n of compiled.nets || []) {
    for (const p of n.pins || []) {
      pinNet[`${p.part}.${p.pin}`] = n.id;
    }
  }

  // Canonical pin order: every part in doc.parts in catalog pin order
  const pins = [];
  const pinIndex = new Map();
  const partFirstPinIndex = new Map();
  for (const p of doc?.parts || []) {
    const pinDefs = getPinDefsForPart(p);
    for (let k = 0; k < pinDefs.length; k++) {
      const idx = pins.length;
      const key = `${p.id}.${pinDefs[k].id}`;
      pins.push([p.id, pinDefs[k].id]);
      pinIndex.set(key, idx);
      if (k === 0) partFirstPinIndex.set(p.id, idx);
    }
  }

  // Map rt nodeOrder -> netIndex
  const rtNodeToNetIdx = [];
  if (rt?.nodeOrder) {
    for (let i = 0; i < rt.nodeOrder.length; i++) {
      const netId = rt.nodeOrder[i];
      rtNodeToNetIdx.push(netIndex.has(netId) ? netIndex.get(netId) : -1);
    }
  }

  // Map rt elemOrder -> partIndex + element lookup
  const partMap = compiled.partMap || {};
  const elemToPartIdx = new Map();
  const elemIdToRtIdx = new Map();
  const elemIdToRtPins = new Map();

  if (rt?.elemOrder) {
    for (let i = 0; i < rt.elemOrder.length; i++) {
      elemIdToRtIdx.set(rt.elemOrder[i], i);
    }
  }
  if (rt?.pinOrder) {
    for (let i = 0; i < rt.pinOrder.length; i++) {
      const [eid, pinIdx] = rt.pinOrder[i];
      let arr = elemIdToRtPins.get(eid);
      if (!arr) { arr = []; elemIdToRtPins.set(eid, arr); }
      arr[pinIdx] = i;
    }
  }

  for (const pId of partsList) {
    const pIdx = partIndex.get(pId);
    const eIds = partMap[pId] || [pId];
    for (const eid of eIds) {
      elemToPartIdx.set(eid, pIdx);
    }
  }

  // Map each canonical schematic pin [partId, pinId] -> array of { rtPinIdx }
  // so frame.pinI obeys KCL at every schematic net.
  // Per CONTRACT Addendum A1 §4, GND and LABEL pins get NaN ("free terminal").
  const pinIsFreeTerminal = new Uint8Array(pins.length);
  const pinSources = pins.map(([partId, pinId], pi) => {
    const p = partById.get(partId);
    if (!p) return [];
    if (p.type === 'GND' || p.type === 'LABEL') {
      pinIsFreeTerminal[pi] = 1;
      return [];
    }
    const def = getCatalogPart(p.type);
    if (def?.domain === 'digital') {
      return [];
    }
    const eIds = partMap[partId] || [partId];
    if (eIds.length === 0) return [];

    if (p.type === 'VCC') {
      const rtPins = elemIdToRtPins.get(eIds[0]);
      return rtPins && rtPins[0] !== undefined ? [rtPins[0]] : [];
    }
    if (p.type === 'POT' && eIds.length >= 2) {
      const pa = elemIdToRtPins.get(eIds[0]) || [];
      const pb = elemIdToRtPins.get(eIds[1]) || [];
      if (pinId === 'a') return pa[0] !== undefined ? [pa[0]] : [];
      if (pinId === 'w') {
        const res = [];
        if (pa[1] !== undefined) res.push(pa[1]);
        if (pb[0] !== undefined) res.push(pb[0]);
        return res;
      }
      if (pinId === 'b') return pb[1] !== undefined ? [pb[1]] : [];
    }
    if (p.type === 'SPDT' && eIds.length >= 2) {
      const sa = elemIdToRtPins.get(eIds[0]) || [];
      const sb = elemIdToRtPins.get(eIds[1]) || [];
      if (pinId === 'c') {
        const res = [];
        if (sa[0] !== undefined) res.push(sa[0]);
        if (sb[0] !== undefined) res.push(sb[0]);
        return res;
      }
      if (pinId === 'a') return sa[1] !== undefined ? [sa[1]] : [];
      if (pinId === 'b') return sb[1] !== undefined ? [sb[1]] : [];
    }
    if (p.type === 'BAT' && eIds.length >= 2) {
      const targetNet = pinNet[`${partId}.${pinId}`];
      const matches = [];
      for (const eid of eIds) {
        const nodes = elemNodesById.get(eid) || [];
        const pinsForEl = elemIdToRtPins.get(eid) || [];
        for (let k = 0; k < nodes.length; k++) {
          if (nodes[k] === targetNet && pinsForEl[k] !== undefined) {
            matches.push(pinsForEl[k]);
          }
        }
      }
      if (matches.length > 0) return matches;
      const sv = elemIdToRtPins.get(eIds[0]) || [];
      const sr = elemIdToRtPins.get(eIds[1]) || [];
      if (pinId === 'p') return sr[0] !== undefined ? [sr[0]] : [];
      if (pinId === 'n') return sv[1] !== undefined ? [sv[1]] : [];
    }

    const pinDefs = getPinDefsForPart(p);
    const localIdx = pinDefs.findIndex((d) => d.id === pinId);
    const rtPins = elemIdToRtPins.get(eIds[0]);
    if (rtPins && localIdx >= 0 && rtPins[localIdx] !== undefined) {
      return [rtPins[localIdx]];
    }
    return [];
  });

  // Classify net domain for dig[] array (255 = analog-only, 0..3 = digital or mixed)
  const mixedNets = new Set((compiled.bridges || []).map((b) => b.net));
  const digitalSignalSet = new Set(compiled.digital?.signals || []);
  const netIsDigital = nets.map((id) => digitalSignalSet.has(id) || mixedNets.has(id));

  // Determine logic family per digital net for nominal voltage mapping on pure-digital nets
  const netFamily = new Map();
  for (const g of compiled.digital?.gates || []) {
    const fam = g.params?.family || 'cmos5';
    for (const s of g.outputs || []) netFamily.set(s, fam);
    for (const s of g.inputs || []) if (!netFamily.has(s)) netFamily.set(s, fam);
  }

  return {
    nets,
    parts: partsList,
    pins,
    partMap,
    pinNet,
    netIndex,
    partIndex,
    pinIndex,
    partFirstPinIndex,
    rtNodeToNetIdx,
    elemToPartIdx,
    elemIdToRtIdx,
    pinSources,
    pinIsFreeTerminal,
    netIsDigital,
    netFamily,
    partTypes: Object.fromEntries((doc?.parts || []).map((p) => [p.id, p.type])),
  };
}

/**
 * Create a pure mixed-signal simulation scheduler.
 * @param {{ engines?: object, maxBytes?: number }} [opts]
 */
export function createScheduler(opts = {}) {
  let engines = opts.engines || null;
  const streams = new StreamManager({ maxInFlight: opts.maxInFlight ?? 4 });

  let currentDoc = null;
  let currentCompiled = null;
  let topo = null;
  let topoSig = '';
  let rt = null;
  let digital = null;
  let bridges = [];
  let analogElemSet = new Set();
  let analogElemParams = new Map();

  let simTime = 0;
  let autoSpeed = 1;
  let a2dState = new Map(); // bridge -> 0|1|2
  let lastD2aSent = new Map(); // elemId -> level
  let latestFrame = null;
  let pendingDigitalError = null;

  async function ensureEngines() {
    if (!engines) {
      engines = await resolveEngines(opts.engineOverrides);
    }
    return engines;
  }

  function mapEngineError(errOrRes, fallbackCode = 'E_UNKNOWN') {
    const elems = Array.isArray(errOrRes?.elements) ? errOrRes.elements : [];
    const parts = [];
    for (const eid of elems) {
      if (topo?.partIndex) {
        // Resolve elementId -> partId via partMap reverse lookup
        for (const [pId, eList] of Object.entries(topo.partMap || {})) {
          if (eList.includes(eid)) parts.push(pId);
        }
        if (topo.partIndex.has(eid)) parts.push(eid);
      } else {
        parts.push(eid);
      }
    }
    const nets = Array.isArray(errOrRes?.nets)
      ? errOrRes.nets
      : Array.isArray(errOrRes?.nodes)
        ? errOrRes.nodes
        : [];
    return makeBilingualError(
      errOrRes?.code || fallbackCode,
      errOrRes?.msg,
      parts,
      errOrRes?.hint,
      nets
    );
  }

  function syncD2A(force = false) {
    if (!rt || !digital) return;
    for (const br of bridges) {
      if (br.kind !== 'd2a') continue;
      const val = digital.get(br.signal);
      // CONTRACT §8.4: d2a via DOUT.set('level', 0|1) (pass X/Z if supported, else 0/1)
      const level = val === 0 ? 0 : val === 1 ? 1 : val;
      if (force || lastD2aSent.get(br.elemId) !== level) {
        lastD2aSent.set(br.elemId, level);
        rt.setParam(br.elemId, 'level', level);
      }
    }
  }

  function evaluateA2D(vVec, tNow) {
    if (!digital || bridges.length === 0) return false;
    let changed = false;
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (br.kind !== 'a2d') continue;
      const nIdx = topo.netIndex.get(br.net);
      const vNet = nIdx !== undefined ? vVec[nIdx] : 0;
      const fam = LOGIC_FAMILIES[br.family || 'cmos5'] || LOGIC_FAMILIES.cmos5;
      const prev = a2dState.get(br);
      let next;
      if (!Number.isFinite(vNet)) {
        next = 2; // X
      } else if (vNet >= fam.vih) {
        next = 1;
      } else if (vNet <= fam.vil) {
        next = 0;
      } else {
        next = prev !== undefined ? prev : 2; // hysteresis hold
      }
      if (next !== prev) {
        a2dState.set(br, next);
        digital.set(br.signal, next, tNow);
        changed = true;
      }
    }
    return changed;
  }

  function buildFrame(tNow) {
    const nNets = topo.nets.length;
    const nPins = topo.pins.length;
    const nParts = topo.parts.length;

    const v = new Float32Array(nNets);
    const pinI = new Float32Array(nPins);
    const p = new Float32Array(nParts);
    const dig = new Uint8Array(nNets);
    dig.fill(255); // default: analog

    let st = null;
    if (rt) {
      st = rt.state();
      for (let i = 0; i < st.v.length; i++) {
        const netIdx = topo.rtNodeToNetIdx[i];
        if (netIdx >= 0) v[netIdx] = st.v[i];
      }
      if (st.p && rt.elemOrder) {
        for (let ei = 0; ei < rt.elemOrder.length; ei++) {
          const pIdx = topo.elemToPartIdx.get(rt.elemOrder[ei]);
          if (pIdx !== undefined) p[pIdx] += st.p[ei] || 0;
        }
      }
      if (st.pinI) {
        for (let pi = 0; pi < nPins; pi++) {
          if (topo.pinIsFreeTerminal[pi]) {
            pinI[pi] = Number.NaN;
            continue;
          }
          const srcs = topo.pinSources[pi];
          let sum = 0;
          for (let k = 0; k < srcs.length; k++) {
            sum += st.pinI[srcs[k]] || 0;
          }
          pinI[pi] = sum;
        }
      } else {
        for (let pi = 0; pi < nPins; pi++) {
          if (topo.pinIsFreeTerminal[pi]) pinI[pi] = Number.NaN;
        }
      }
    } else {
      for (let pi = 0; pi < nPins; pi++) {
        if (topo.pinIsFreeTerminal[pi]) pinI[pi] = Number.NaN;
      }
    }

    // Populate digital & mixed net states + nominal digital voltages for pure-digital nets
    for (let ni = 0; ni < nNets; ni++) {
      if (!topo.netIsDigital[ni]) continue;
      const netId = topo.nets[ni];
      const val = digital ? digital.get(netId) : 2;
      dig[ni] = val;
      // Only synthesize nominal logic voltage if the net is pure digital (no analog driver/node)
      const isAnalogNode = analogElemSet.has(netId);
      if (!isAnalogNode) {
        const fam = LOGIC_FAMILIES[topo.netFamily.get(netId) || 'cmos5'] || LOGIC_FAMILIES.cmos5;
        if (val === 1) v[ni] = fam.voh;
        else if (val === 0) v[ni] = fam.vol;
        else if (val === 2) v[ni] = 0.5 * (fam.vol + fam.voh);
        else v[ni] = 0;
      }
    }

    // Build display map per CONTRACT Addendum A1 §5 (LED, LAMP, LOGICOUT, SEG7, and over-rating halos)
    const display = {};
    for (const partObj of currentDoc?.parts || []) {
      const pIdx = topo.partIndex.get(partObj.id);
      if (partObj.type === 'LED') {
        const eId = (topo.partMap[partObj.id] || [partObj.id])[0];
        const probeRes = rt?.probe?.(eId);
        let brightness;
        const firstPinIdx = topo.partFirstPinIndex.get(partObj.id);
        const iAnode = firstPinIdx !== undefined ? pinI[firstPinIdx] : 0;
        if (probeRes && typeof probeRes.light === 'number') {
          brightness = clamp(probeRes.light, 0, 1);
        } else {
          brightness = clamp(Math.pow(Math.max(0, iAnode) / 0.015, 0.7), 0, 1);
        }
        display[partObj.id] = {
          light: brightness,
          brightness,
          color: probeRes?.color || partObj.params?.color || 'red',
          current: iAnode,
          ...(probeRes?.over ? { over: probeRes.over } : {}),
        };
      } else if (partObj.type === 'LAMP') {
        const eId = (topo.partMap[partObj.id] || [partObj.id])[0];
        const probeRes = rt?.probe?.(eId);
        const power = pIdx !== undefined ? Math.max(0, p[pIdx]) : 0;
        const pr = Math.max(0.01, Number(partObj.params?.Pr ?? 5));
        const brightness = probeRes && typeof probeRes.light === 'number'
          ? clamp(probeRes.light, 0, 1)
          : clamp(Math.pow(power / pr, 0.6), 0, 1);
        display[partObj.id] = {
          light: brightness,
          brightness,
          power,
          ...(probeRes?.over ? { over: probeRes.over } : {}),
        };
      } else if (partObj.type === 'LOGICOUT') {
        const disp = digital?.display?.(partObj.id);
        if (disp) {
          const valNum = typeof disp.value === 'number'
            ? disp.value
            : typeof disp.state === 'number'
              ? disp.state
              : disp.state === '0' ? 0 : disp.state === '1' ? 1 : disp.state === 'Z' ? 3 : 2;
          const lit = disp.lit !== undefined ? Boolean(disp.lit) : valNum === 1;
          display[partObj.id] = {
            value: valNum,
            state: valNum,
            label: LOGIC_CHAR[valNum] ?? 'X',
            light: lit ? 1 : 0,
            brightness: disp.brightness ?? (lit ? 1 : 0),
          };
        } else {
          const netId = topo.pinNet[`${partObj.id}.a`];
          const valNum = netId && digital ? digital.get(netId) : 2;
          display[partObj.id] = {
            value: valNum,
            state: valNum,
            label: LOGIC_CHAR[valNum] ?? 'X',
            light: valNum === 1 ? 1 : 0,
            brightness: valNum === 1 ? 1 : 0,
          };
        }
      } else if (partObj.type === 'SEG7') {
        const disp = digital?.display?.(partObj.id);
        if (disp && typeof disp.segments === 'number') {
          display[partObj.id] = {
            segments: disp.segments,
            common: disp.common || (partObj.params?.common === 'anode' ? 'anode' : 'cathode'),
            states: disp.raw || disp.states,
            ...(disp.hex !== undefined ? { hex: disp.hex } : {}),
          };
        } else {
          const common = partObj.params?.common === 'anode' ? 'anode' : 'cathode';
          const segNames = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
          let mask = 0;
          const states = [];
          for (let si = 0; si < 7; si++) {
            const netId = topo.pinNet[`${partObj.id}.${segNames[si]}`];
            const val = netId && digital ? digital.get(netId) : 2;
            states.push(val);
            const lit = common === 'anode' ? val === 0 : val === 1;
            if (lit) mask |= (1 << si);
          }
          display[partObj.id] = { segments: mask, states, common };
        }
      } else if (rt?.probe) {
        const eIds = topo.partMap[partObj.id] || [];
        for (const eid of eIds) {
          const probeRes = rt.probe(eid);
          if (probeRes?.over) {
            display[partObj.id] = { over: probeRes.over };
            break;
          }
        }
      }
    }

    return { t: tNow, v, pinI, p, dig, display };
  }

  function snapshotAnalogVoltages() {
    if (!latestFrame || !topo) return null;
    const vMap = {};
    for (let i = 0; i < topo.nets.length; i++) {
      vMap[topo.nets[i]] = latestFrame.v[i];
    }
    return vMap;
  }

  /**
   * Compile and initialize a document for realtime simulation.
   * @param {object} doc
   * @param {{ preserveState?: boolean }} [loadOpts]
   */
  async function load(doc, loadOpts = {}) {
    await ensureEngines();
    const compiled = engines.compile(doc);
    if (!compiled.ok) {
      const errs = (compiled.errors || []).map((e) => mapEngineError(e, 'E_COMPILE'));
      return { ok: false, errors: errs, warnings: compiled.warnings || [] };
    }

    const nextSig = computeTopologySignature(doc, compiled);
    const canPreserve = Boolean(loadOpts.preserveState && topoSig && nextSig === topoSig && latestFrame);
    const prevT = canPreserve ? simTime : 0;
    const prevV = canPreserve ? snapshotAnalogVoltages() : null;
    const prevDig = canPreserve && digital
      ? Object.fromEntries((compiled.digital?.signals || []).map((s) => [s, digital.get(s)]))
      : null;

    const { analog, bridges: normBridges } = normalizeMixedBridges(compiled);
    currentDoc = structuredClone(doc);
    currentCompiled = compiled;
    bridges = normBridges;
    topoSig = nextSig;

    analogElemSet = new Set(analog.nodes || []);
    analogElemParams = new Map();
    for (const el of analog.elements || []) {
      analogElemParams.set(el.id, { ...(el.params || {}) });
    }

    autoSpeed = computeAutoSpeed(currentDoc, compiled);
    const tmax = clamp(autoSpeed / 240, 1e-9, 1e-2);

    // Initialize digital engine first so initial clock / LOGICIN values can seed DOUT
    if ((compiled.digital?.gates?.length || 0) > 0 || (compiled.digital?.signals?.length || 0) > 0) {
      digital = engines.createDigital(compiled.digital, { parts: engines.digitalParts });
      if (canPreserve && prevDig) {
        for (const [sig, val] of Object.entries(prevDig)) {
          digital.set(sig, val, prevT);
        }
      }
      try {
        digital.advanceTo(prevT);
      } catch (err) {
        return { ok: false, errors: [mapEngineError(err, 'E_DIGITAL_LOOP')] };
      }
    } else {
      digital = null;
    }

    // Initialize analog circuit
    if ((analog.elements?.length || 0) > 0) {
      try {
        const ckt = engines.createCircuit(analog, {
          devices: engines.devices,
          models: engines.models,
          options: { models: analog.models },
        });
        const initialState = canPreserve ? { t: prevT, v: prevV } : undefined;
        rt = ckt.realtime({ tmax, initialState });
      } catch (err) {
        return { ok: false, errors: [mapEngineError(err, 'E_SINGULAR')] };
      }
    } else {
      rt = null;
    }

    topo = buildTopologyAndMaps(currentDoc, compiled, rt, analog.elements);
    streams.bindTopology(topo);
    if (!canPreserve) streams.clearBuffers();

    simTime = prevT;
    a2dState.clear();
    lastD2aSent.clear();
    pendingDigitalError = null;

    if (rt && digital) {
      syncD2A(true);
      // Settle initial operating point at prevT with initial DOUT levels
      const settle = rt.advance(1e-12);
      if (settle && settle.ok === false) {
        return { ok: false, errors: [mapEngineError(settle, 'E_NO_CONVERGE')] };
      }
    }

    latestFrame = buildFrame(simTime);
    if (rt && digital) {
      if (evaluateA2D(latestFrame.v, simTime)) {
        try {
          digital.advanceTo(simTime);
          syncD2A(false);
        } catch (err) {
          return { ok: false, errors: [mapEngineError(err, 'E_DIGITAL_LOOP')] };
        }
        latestFrame = buildFrame(simTime);
      }
    }

    streams.recordSample(latestFrame.t, latestFrame.v, latestFrame.pinI, latestFrame.p, latestFrame.dig);

    return {
      ok: true,
      preserved: canPreserve,
      autoSpeed,
      topology: getPublicTopology(),
      frame: latestFrame,
      warnings: compiled.warnings || [],
    };
  }

  /**
   * Advance mixed-signal co-simulation by dtSim seconds in lock-step.
   * @param {number} dtSim
   * @param {{ deadlineMs?: number }} [opts]
   */
  function advance(dtSim, advanceOpts = {}) {
    if (!topo) return { ok: false, error: makeBilingualError('E_COMPILE') };
    if (pendingDigitalError) {
      const err = pendingDigitalError;
      pendingDigitalError = null;
      return { ok: false, error: err };
    }
    if (!(dtSim > 0)) return { ok: true, frame: latestFrame };

    const tTarget = simTime + dtSim;
    const hasA2D = bridges.some((b) => b.kind === 'a2d');
    const maxA2dCheckStep = hasA2D ? Math.max(dtSim / 8, 1e-8) : Infinity;
    const deadlineMs = advanceOpts.deadlineMs ?? Infinity;

    let subSteps = 0;
    const maxSubSteps = 10000;

    while (simTime < tTarget - 1e-15) {
      if (++subSteps > maxSubSteps) {
        return { ok: false, error: makeBilingualError('E_DIGITAL_LOOP') };
      }
      if (subSteps > 1 && deadlineMs < Infinity && performance.now() > deadlineMs) {
        break;
      }

      const nextDig = digital ? digital.nextEventTime() : Infinity;
      let tStep = Math.min(tTarget, nextDig);
      if (hasA2D && tStep - simTime > maxA2dCheckStep) {
        tStep = simTime + maxA2dCheckStep;
      }

      const dtChunk = tStep - simTime;
      if (dtChunk > 1e-16 && rt) {
        const res = rt.advance(dtChunk);
        if (res && res.ok === false) {
          return { ok: false, error: mapEngineError(res, 'E_NO_CONVERGE') };
        }
      }

      simTime = tStep;

      if (digital && (nextDig <= simTime + 1e-15 || simTime >= tTarget - 1e-15)) {
        try {
          digital.advanceTo(simTime);
        } catch (err) {
          return { ok: false, error: mapEngineError(err, 'E_DIGITAL_LOOP') };
        }
        if (nextDig <= simTime + 1e-15) syncD2A(false);
      }

      const subFrame = buildFrame(simTime);
      if (hasA2D && evaluateA2D(subFrame.v, simTime)) {
        try {
          digital.advanceTo(simTime);
        } catch (err) {
          return { ok: false, error: mapEngineError(err, 'E_DIGITAL_LOOP') };
        }
        syncD2A(false);
        latestFrame = buildFrame(simTime);
      } else {
        latestFrame = subFrame;
      }

      streams.recordSample(latestFrame.t, latestFrame.v, latestFrame.pinI, latestFrame.p, latestFrame.dig);
    }

    return { ok: true, t: simTime, frame: latestFrame };
  }

  /**
   * Apply a live parameter update without recompiling.
   */
  function setParam(partId, key, value) {
    if (!currentDoc || !topo) return false;
    const partObj = (currentDoc.parts || []).find((p) => p.id === partId);
    if (partObj) {
      partObj.params = { ...(partObj.params || {}), [key]: value };
    }

    const eIds = topo.partMap[partId] || [partId];
    if (digital && partObj && getCatalogPart(partObj.type)?.domain === 'digital') {
      try {
        digital.advanceTo(simTime);
      } catch {
        // Ignore
      }
      digital.setParam(partId, key, value);
      try {
        digital.advanceTo(simTime);
      } catch (err) {
        pendingDigitalError = mapEngineError(err, 'E_DIGITAL_LOOP');
      }
      syncD2A(false);
    }

    if (rt && partObj) {
      if (partObj.type === 'POT' && eIds.length >= 2) {
        const rTot = Math.max(1, Number(partObj.params.R ?? 10000));
        const pos = clamp(Number(partObj.params.pos ?? 0.5), 0.001, 0.999);
        rt.setParam(eIds[0], 'R', rTot * pos);
        rt.setParam(eIds[1], 'R', rTot * (1 - pos));
      } else if (partObj.type === 'SPDT' && eIds.length >= 2) {
        const pos = partObj.params.pos === 'b' ? 'b' : 'a';
        rt.setParam(eIds[0], 'closed', pos === 'a');
        rt.setParam(eIds[1], 'closed', pos === 'b');
      } else if (partObj.type === 'BAT' && eIds.length >= 2) {
        if (key === 'V') rt.setParam(eIds[0], 'V', Number(value));
        if (key === 'Rint') rt.setParam(eIds[1], 'R', Math.max(1e-3, Number(value)));
      } else {
        for (const eid of eIds) {
          rt.setParam(eid, key, value);
        }
      }
    }

    if (key === 'f' || key === 'PER' || key === 'C' || key === 'L') {
      autoSpeed = computeAutoSpeed(currentDoc, currentCompiled);
    }

    // Recompute instantaneous static reflection (switches use 5 us smooth transition window)
    if (rt) {
      const settleDt = partObj && (partObj.type === 'SW' || partObj.type === 'PB' || partObj.type === 'SPDT')
        ? 6e-6
        : 1e-12;
      const settle = rt.advance(settleDt);
      if (!settle || settle.ok !== false) {
        simTime += settleDt;
      }
    }
    latestFrame = buildFrame(simTime);
    streams.recordSample(latestFrame.t, latestFrame.v, latestFrame.pinI, latestFrame.p, latestFrame.dig);
    return true;
  }

  async function reset() {
    if (!currentDoc) return { ok: false, errors: [] };
    simTime = 0;
    return load(currentDoc, { preserveState: false });
  }

  /**
   * Run isolated OP / AC / DC / TRAN analysis on a snapshot (opts.doc or currentDoc)
   * without disturbing the live simulation, returning results keyed by net / part IDs.
   */
  async function analyze(kind, analyzeOpts = {}) {
    await ensureEngines();
    const targetDoc = analyzeOpts?.doc || currentDoc;
    if (!targetDoc) {
      return { ok: false, ...makeBilingualError('E_ANALYSIS') };
    }

    const compiled = engines.compile(targetDoc);
    if (!compiled.ok) {
      return {
        ok: false,
        errors: (compiled.errors || []).map((e) => mapEngineError(e, 'E_COMPILE')),
      };
    }

    const { analog } = normalizeMixedBridges(compiled);
    const analysisTopo = buildTopologyAndMaps(targetDoc, compiled, null, analog.elements);
    const partMap = compiled.partMap || {};

    // For mixed or digital-heavy TRAN, use an isolated scheduler run
    if (kind === 'tran' && (compiled.digital?.gates?.length || 0) > 0) {
      const iso = createScheduler({ engines });
      const loaded = await iso.load(targetDoc);
      if (!loaded.ok) return { ok: false, errors: loaded.errors };
      const tstop = Math.max(1e-9, Number(analyzeOpts.tstop ?? 1e-3));
      const tstep = Math.max(1e-12, Math.min(tstop, Number(analyzeOpts.tstep ?? tstop / 200)));
      const nSteps = Math.max(1, Math.min(5000, Math.ceil(tstop / tstep)));
      const dt = tstop / nSteps;

      const tArr = new Float64Array(nSteps + 1);
      const vOut = {};
      const digOut = {};
      for (const nId of loaded.topology.nets) {
        vOut[nId] = new Float64Array(nSteps + 1);
        digOut[nId] = new Uint8Array(nSteps + 1);
      }
      const iOut = {};
      for (const pId of loaded.topology.parts) iOut[pId] = new Float64Array(nSteps + 1);

      const recordStep = (k, fr) => {
        tArr[k] = fr.t;
        for (let ni = 0; ni < loaded.topology.nets.length; ni++) {
          const nid = loaded.topology.nets[ni];
          vOut[nid][k] = fr.v[ni];
          digOut[nid][k] = fr.dig[ni];
        }
        for (let pi = 0; pi < loaded.topology.parts.length; pi++) {
          const pid = loaded.topology.parts[pi];
          const fpin = loaded.topology.pins.findIndex(([pp]) => pp === pid);
          iOut[pid][k] = fpin >= 0 ? fr.pinI[fpin] : 0;
        }
      };

      recordStep(0, loaded.frame);
      for (let k = 1; k <= nSteps; k++) {
        const adv = iso.advance(dt);
        if (!adv.ok) return { ok: false, ...adv.error };
        recordStep(k, adv.frame);
      }
      return { ok: true, t: tArr, v: vOut, i: iOut, dig: digOut, stats: { steps: nSteps } };
    }

    const ckt = engines.createCircuit(analog, {
      devices: engines.devices,
      models: engines.models,
      options: { models: analog.models },
    });

    const mapElemSeriesToPart = (rawIMap) => {
      const out = {};
      if (!rawIMap) return out;
      for (const partId of analysisTopo.parts) {
        const eIds = partMap[partId] || [partId];
        const primary = eIds.find((id) => rawIMap[id] !== undefined);
        if (primary !== undefined) out[partId] = rawIMap[primary];
      }
      return out;
    };

    const mapElemScalarsToPart = (rawMap) => {
      const out = {};
      if (!rawMap) return out;
      for (const partId of analysisTopo.parts) {
        const eIds = partMap[partId] || [partId];
        const primary = eIds.find((id) => rawMap[id] !== undefined);
        if (primary !== undefined) out[partId] = rawMap[primary];
      }
      return out;
    };

    const buildAnalyzePinI = (rawPinI, rawI, seriesLen = 0) => {
      const out = {};
      for (const partObj of targetDoc.parts || []) {
        const pId = partObj.id;
        const pDefs = getPinDefsForPart(partObj);
        const eIds = partMap[pId] || [pId];
        const primaryEl = eIds[0];
        const pinMap = {};
        const srcPin = (rawPinI && (rawPinI[primaryEl] || rawPinI[pId])) || null;
        if (Array.isArray(srcPin)) {
          for (let k = 0; k < pDefs.length && k < srcPin.length; k++) {
            pinMap[pDefs[k].id] = srcPin[k];
          }
        } else if (srcPin && typeof srcPin === 'object') {
          Object.assign(pinMap, srcPin);
        } else if (rawI && rawI[primaryEl] !== undefined) {
          const iVal = rawI[primaryEl];
          if (seriesLen > 0 && iVal instanceof Float64Array) {
            if (pDefs.length >= 1) pinMap[pDefs[0].id] = new Float64Array(iVal);
            if (pDefs.length === 2) {
              const neg = new Float64Array(seriesLen);
              for (let k = 0; k < seriesLen; k++) neg[k] = -iVal[k];
              pinMap[pDefs[1].id] = neg;
            }
          } else if (typeof iVal === 'number') {
            if (pDefs.length >= 1) pinMap[pDefs[0].id] = iVal;
            if (pDefs.length === 2) pinMap[pDefs[1].id] = -iVal;
          }
        }
        out[pId] = pinMap;
      }
      return out;
    };

    if (kind === 'op') {
      const res = ckt.op({ ...analyzeOpts, includePinI: true });
      if (!res?.ok) return { ok: false, ...mapEngineError(res, 'E_ANALYSIS') };
      const v = { '0': 0 };
      for (const netId of analysisTopo.nets) {
        if (res.v && netId in res.v) v[netId] = res.v[netId];
      }
      const i = mapElemScalarsToPart(res.i);
      return {
        ok: true,
        v,
        i,
        pinI: buildAnalyzePinI(res.pinI, res.i, 0),
        p: mapElemScalarsToPart(res.p),
        iters: res.iters,
        method: res.method,
      };
    }

    if (kind === 'ac') {
      if (analyzeOpts.source) {
        const srcIds = partMap[analyzeOpts.source] || [analyzeOpts.source];
        for (const el of analog.elements) {
          if (srcIds.includes(el.id) && !(Number(el.params?.acmag) > 0)) {
            el.params = { ...(el.params || {}), acmag: 1 };
          }
        }
      }
      const cktAc = analyzeOpts.source
        ? engines.createCircuit(analog, {
            devices: engines.devices,
            models: engines.models,
            options: { models: analog.models },
          })
        : ckt;
      const res = cktAc.ac(analyzeOpts);
      if (!res?.ok) return { ok: false, ...mapEngineError(res, 'E_ANALYSIS') };
      const v = {};
      for (const netId of analysisTopo.nets) {
        if (res.v && res.v[netId]) v[netId] = res.v[netId];
      }
      return { ok: true, f: res.f, v };
    }

    if (kind === 'dc') {
      let sourceElem = analyzeOpts.source;
      if (sourceElem && partMap[sourceElem]?.length) {
        const mapped = partMap[sourceElem].find((id) =>
          analog.elements.some((e) =>
            e.id === id && ['VDC', 'V', 'IDC', 'I', 'BAT', 'VSIN', 'VPULSE', 'VPWL', 'FGEN'].includes(e.type)
          )
        );
        if (mapped) sourceElem = mapped;
      }
      const res = ckt.dc({ ...analyzeOpts, source: sourceElem, includePinI: true });
      if (!res?.ok) return { ok: false, ...mapEngineError(res, 'E_ANALYSIS') };
      const v = {};
      for (const netId of analysisTopo.nets) {
        if (res.v && res.v[netId]) v[netId] = res.v[netId];
      }
      return {
        ok: true,
        source: analyzeOpts.source,
        x: res.x,
        v,
        i: mapElemSeriesToPart(res.i),
        pinI: buildAnalyzePinI(res.pinI, res.i, res.x?.length || 0),
      };
    }

    if (kind === 'tran') {
      const tstop = Number(analyzeOpts.tstop ?? 1e-3);
      const tstep = Number(analyzeOpts.tstep ?? tstop / 200);
      const res = ckt.tran({ ...analyzeOpts, tstop, tstep, includePinI: true });
      if (!res?.ok) return { ok: false, ...mapEngineError(res, 'E_ANALYSIS') };
      const v = {};
      for (const netId of analysisTopo.nets) {
        if (res.v && res.v[netId]) v[netId] = res.v[netId];
      }
      return {
        ok: true,
        t: res.t,
        v,
        i: mapElemSeriesToPart(res.i),
        pinI: buildAnalyzePinI(res.pinI, res.i, res.t?.length || 0),
        stats: res.stats,
      };
    }

    return { ok: false, ...makeBilingualError('E_ANALYSIS') };
  }

  function getPublicTopology() {
    if (!topo) return { nets: [], parts: [], pins: [] };
    return {
      nets: [...topo.nets],
      parts: [...topo.parts],
      pins: topo.pins.map((p) => [...p]),
      partTypes: { ...topo.partTypes },
      pinNet: { ...topo.pinNet },
    };
  }

  return {
    init: ensureEngines,
    load,
    advance,
    setParam,
    reset,
    analyze,
    streams,
    get topology() { return getPublicTopology(); },
    get frame() { return latestFrame; },
    get t() { return simTime; },
    get autoSpeed() { return autoSpeed; },
    get doc() { return currentDoc; },
    get usingReal() { return engines?.usingReal || { compile: false, analog: false, devices: false, digital: false }; },
    subscribe: (subId, target, subOpts) => streams.subscribe(subId, target, subOpts),
    unsubscribe: (subId) => streams.unsubscribe(subId),
  };
}
