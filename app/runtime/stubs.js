/**
 * Local fallback stubs + feature-detecting engine loader for BARQ Runtime.
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 *
 * Uses real modules from A02/A03/A04/A05 automatically as soon as they exist,
 * and falls back cleanly per-module until they land.
 */

import { part as getCatalogPart } from '../catalog/catalog.js';
import { makeBilingualError } from './strings.js';

// ── Digital 4-State Constants (CONTRACT §8.3) ────────────────────────────────────────────────
const ZERO = 0;
const ONE = 1;
const X = 2;
const Z = 3;

function parseDigitalVal(v) {
  if (v === 0 || v === false || v === '0') return ZERO;
  if (v === 1 || v === true || v === '1') return ONE;
  if (v === 3 || v === 'Z' || v === 'z') return Z;
  return X;
}

function resolve4State(vals) {
  let acc = Z;
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    if (v === Z) continue;
    if (acc === Z) acc = v;
    else if (acc !== v) return X;
    if (acc === X) return X;
  }
  return acc;
}

// ── Connectivity & Compile Stub (CONTRACT §4–§5) ─────────────────────────────────────────────
function pinWorld(p, pinDef) {
  const lx = p.mirror ? -pinDef.x : pinDef.x;
  const ly = pinDef.y;
  const rot = ((p.rot ?? 0) % 360 + 360) % 360;
  let rx = lx;
  let ry = ly;
  if (rot === 90) { rx = -ly; ry = lx; }
  else if (rot === 180) { rx = -lx; ry = -ly; }
  else if (rot === 270) { rx = ly; ry = -lx; }
  return [Math.round((p.x || 0) + rx), Math.round((p.y || 0) + ry)];
}

function onSegment(px, py, ax, ay, bx, by) {
  if (ax === bx && px === ax) {
    const lo = Math.min(ay, by);
    const hi = Math.max(ay, by);
    return py >= lo && py <= hi;
  }
  if (ay === by && py === ay) {
    const lo = Math.min(ax, bx);
    const hi = Math.max(ax, bx);
    return px >= lo && px <= hi;
  }
  // Fallback collinear check
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return px === ax && py === ay;
  const cross = (px - ax) * dy - (py - ay) * dx;
  if (Math.abs(cross) > 1e-6) return false;
  const dot = (px - ax) * dx + (py - ay) * dy;
  return dot >= -1e-6 && dot <= len2 + 1e-6;
}

export function stubConnectivity(doc) {
  const parts = doc?.parts || [];
  const wires = doc?.wires || [];
  const items = []; // { kind:'pin'|'wire', idx, ... }
  const pinItems = [];
  const wireItems = [];

  for (const p of parts) {
    const def = getCatalogPart(p.type);
    const pinDefs = def?.pins || [];
    for (const pd of pinDefs) {
      const [wx, wy] = pinWorld(p, pd);
      const item = {
        id: items.length,
        kind: 'pin',
        key: `${p.id}.${pd.id}`,
        part: p.id,
        pin: pd.id,
        type: p.type,
        labelName: p.type === 'LABEL' ? String(p.params?.name ?? 'NET1') : null,
        x: wx,
        y: wy,
      };
      items.push(item);
      pinItems.push(item);
    }
  }

  for (const w of wires) {
    const pts = (w.points || []).map(([x, y]) => [Math.round(x), Math.round(y)]);
    const item = { id: items.length, kind: 'wire', wireId: w.id, points: pts };
    items.push(item);
    wireItems.push(item);
  }

  const parent = new Int32Array(items.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Spatial map by integer point
  const pointMap = new Map();
  const addPoint = (x, y, itemId) => {
    const k = `${x},${y}`;
    let list = pointMap.get(k);
    if (!list) {
      list = [];
      pointMap.set(k, list);
    }
    list.push(itemId);
  };

  for (const p of pinItems) addPoint(p.x, p.y, p.id);
  for (const w of wireItems) {
    for (const [x, y] of w.points) addPoint(x, y, w.id);
  }

  // Merge exact shared points
  for (const group of pointMap.values()) {
    for (let i = 1; i < group.length; i++) union(group[0], group[i]);
  }

  // T-junctions: wire endpoints & pins lying on interior of any wire segment
  const junctionSet = new Set();
  for (const w of wireItems) {
    for (let s = 1; s < w.points.length; s++) {
      const [ax, ay] = w.points[s - 1];
      const [bx, by] = w.points[s];
      for (const p of pinItems) {
        if (onSegment(p.x, p.y, ax, ay, bx, by)) {
          union(w.id, p.id);
        }
      }
      for (const w2 of wireItems) {
        if (w2.id === w.id || w2.points.length === 0) continue;
        const endpoints = [w2.points[0], w2.points[w2.points.length - 1]];
        for (const [ex, ey] of endpoints) {
          if (onSegment(ex, ey, ax, ay, bx, by)) {
            union(w.id, w2.id);
            if (!(ex === ax && ey === ay) && !(ex === bx && ey === by)) {
              junctionSet.add(`${ex},${ey}`);
            }
          }
        }
      }
    }
  }

  // Merge all GND pins and same-named LABEL pins
  const gnds = pinItems.filter((p) => p.type === 'GND');
  for (let i = 1; i < gnds.length; i++) union(gnds[0].id, gnds[i].id);

  const labelGroups = new Map();
  for (const p of pinItems) {
    if (p.labelName) {
      let arr = labelGroups.get(p.labelName);
      if (!arr) { arr = []; labelGroups.set(p.labelName, arr); }
      arr.push(p.id);
    }
  }
  for (const arr of labelGroups.values()) {
    for (let i = 1; i < arr.length; i++) union(arr[0], arr[i]);
  }

  // Group into nets
  const groups = new Map();
  for (const item of items) {
    const r = find(item.id);
    let g = groups.get(r);
    if (!g) {
      g = { root: r, pins: [], wires: [], hasGnd: false, labelNames: [], minPinKey: null };
      groups.set(r, g);
    }
    if (item.kind === 'pin') {
      g.pins.push({ part: item.part, pin: item.pin, key: item.key });
      if (item.type === 'GND') g.hasGnd = true;
      if (item.labelName) g.labelNames.push(item.labelName);
      if (!g.minPinKey || item.key < g.minPinKey) g.minPinKey = item.key;
    } else {
      g.wires.push(item.wireId);
    }
  }

  const ordered = [...groups.values()].sort((a, b) => {
    if (a.hasGnd && !b.hasGnd) return -1;
    if (!a.hasGnd && b.hasGnd) return 1;
    const ka = a.minPinKey || a.wires[0] || '';
    const kb = b.minPinKey || b.wires[0] || '';
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  const nets = [];
  const pinNet = {};
  const wireNet = {};
  const usedIds = new Set(['0']);
  let autoIdx = 1;

  for (const g of ordered) {
    let id;
    if (g.hasGnd) {
      id = '0';
    } else if (g.labelNames.length > 0 && !usedIds.has(g.labelNames[0])) {
      id = g.labelNames[0];
    } else {
      do {
        id = `N${String(autoIdx++).padStart(3, '0')}`;
      } while (usedIds.has(id));
    }
    usedIds.add(id);

    const netPins = g.pins.map(({ part, pin }) => ({ part, pin }));
    for (const np of netPins) pinNet[`${np.part}.${np.pin}`] = id;
    for (const wid of g.wires) wireNet[wid] = id;

    const junctions = [];
    for (const [k, list] of pointMap) {
      if (list.length >= 3 && find(list[0]) === g.root) {
        junctions.push(k.split(',').map(Number));
      }
    }
    for (const jk of junctionSet) {
      const list = pointMap.get(jk);
      if (list && find(list[0]) === g.root) {
        junctions.push(jk.split(',').map(Number));
      }
    }

    nets.push({
      id,
      name: g.labelNames[0] || undefined,
      pins: netPins,
      wires: g.wires,
      junctions,
    });
  }

  return { nets, pinNet, wireNet };
}

export function stubCompile(doc) {
  const parts = doc?.parts || [];
  const conn = stubConnectivity(doc);
  const errors = [];
  const warnings = [];
  const partMap = {};
  const analogNodes = new Set(['0']);
  const analogElements = [];
  const digitalSignals = new Set();
  const digitalGates = [];
  const bridges = [];
  const models = {};

  const pinRoleByNet = new Map(); // netId -> { analogPins:[], digOut:[], digIn:[] }
  const ensureRole = (netId) => {
    let r = pinRoleByNet.get(netId);
    if (!r) { r = { analogPins: [], digOut: [], digIn: [] }; pinRoleByNet.set(netId, r); }
    return r;
  };

  for (const p of parts) {
    const def = getCatalogPart(p.type);
    const params = {};
    for (const pd of def?.params || []) {
      params[pd.key] = p.params?.[pd.key] !== undefined ? p.params[pd.key] : pd.default;
    }
    Object.assign(params, p.params || {});

    if (p.type === 'GND' || p.type === 'LABEL') {
      partMap[p.id] = [];
      continue;
    }

    if (p.type === 'VCC') {
      const net = conn.pinNet[`${p.id}.n`] || '0';
      analogNodes.add(net);
      analogElements.push({ id: p.id, type: 'VDC', nodes: [net, '0'], params: { V: Number(params.V ?? 5) }, part: p.id });
      ensureRole(net).analogPins.push({ part: p.id, pin: 'n' });
      partMap[p.id] = [p.id];
      continue;
    }

    if (def?.domain === 'digital') {
      const inputs = [];
      const outputs = [];
      const fam = params.family || 'cmos5';
      for (const pd of def.pins) {
        const net = conn.pinNet[`${p.id}.${pd.id}`] || `${p.id}.${pd.id}_NC`;
        digitalSignals.add(net);
        const role = ensureRole(net);
        if (pd.dir === 'out') {
          outputs.push(net);
          role.digOut.push({ part: p.id, pin: pd.id, family: fam });
        } else {
          inputs.push(net);
          role.digIn.push({ part: p.id, pin: pd.id, family: fam });
        }
      }
      const gate = { id: p.id, type: p.type, inputs, outputs, params };
      // Named pin mapping for multi-pin parts (DFF/JKFF/COUNTER4/SEG7)
      gate.pinNets = {};
      for (const pd of def.pins) {
        gate.pinNets[pd.id] = conn.pinNet[`${p.id}.${pd.id}`] || `${p.id}.${pd.id}_NC`;
      }
      digitalGates.push(gate);
      partMap[p.id] = [p.id];
      continue;
    }

    if (p.type === 'POT') {
      const na = conn.pinNet[`${p.id}.a`] || `${p.id}.a_NC`;
      const nw = conn.pinNet[`${p.id}.w`] || `${p.id}.w_NC`;
      const nb = conn.pinNet[`${p.id}.b`] || `${p.id}.b_NC`;
      const rTot = Math.max(1, Number(params.R ?? 10000));
      const pos = Math.max(0.001, Math.min(0.999, Number(params.pos ?? 0.5)));
      analogNodes.add(na); analogNodes.add(nw); analogNodes.add(nb);
      analogElements.push({ id: `${p.id}.a`, type: 'R', nodes: [na, nw], params: { R: rTot * pos }, part: p.id });
      analogElements.push({ id: `${p.id}.b`, type: 'R', nodes: [nw, nb], params: { R: rTot * (1 - pos) }, part: p.id });
      ensureRole(na).analogPins.push({ part: p.id, pin: 'a' });
      ensureRole(nw).analogPins.push({ part: p.id, pin: 'w' });
      ensureRole(nb).analogPins.push({ part: p.id, pin: 'b' });
      partMap[p.id] = [`${p.id}.a`, `${p.id}.b`];
      continue;
    }

    if (p.type === 'BAT') {
      const np = conn.pinNet[`${p.id}.p`] || `${p.id}.p_NC`;
      const nn = conn.pinNet[`${p.id}.n`] || `${p.id}.n_NC`;
      const mid = `${p.id}__int`;
      analogNodes.add(np); analogNodes.add(nn); analogNodes.add(mid);
      analogElements.push({ id: `${p.id}.v`, type: 'VDC', nodes: [mid, nn], params: { V: Number(params.V ?? 9) }, part: p.id });
      analogElements.push({ id: `${p.id}.r`, type: 'R', nodes: [np, mid], params: { R: Math.max(1e-3, Number(params.Rint ?? 0.5)) }, part: p.id });
      ensureRole(np).analogPins.push({ part: p.id, pin: 'p' });
      ensureRole(nn).analogPins.push({ part: p.id, pin: 'n' });
      partMap[p.id] = [`${p.id}.v`, `${p.id}.r`];
      continue;
    }

    if (p.type === 'SPDT') {
      const nc = conn.pinNet[`${p.id}.c`] || `${p.id}.c_NC`;
      const na = conn.pinNet[`${p.id}.a`] || `${p.id}.a_NC`;
      const nb = conn.pinNet[`${p.id}.b`] || `${p.id}.b_NC`;
      const pos = params.pos === 'b' ? 'b' : 'a';
      analogNodes.add(nc); analogNodes.add(na); analogNodes.add(nb);
      analogElements.push({ id: `${p.id}.a`, type: 'SW', nodes: [nc, na], params: { closed: pos === 'a' }, part: p.id });
      analogElements.push({ id: `${p.id}.b`, type: 'SW', nodes: [nc, nb], params: { closed: pos === 'b' }, part: p.id });
      ensureRole(nc).analogPins.push({ part: p.id, pin: 'c' });
      ensureRole(na).analogPins.push({ part: p.id, pin: 'a' });
      ensureRole(nb).analogPins.push({ part: p.id, pin: 'b' });
      partMap[p.id] = [`${p.id}.a`, `${p.id}.b`];
      continue;
    }

    // Standard analog or mixed part
    const pinDefs = def?.pins || [{ id: 'a' }, { id: 'b' }];
    const nodes = pinDefs.map((pd) => {
      const net = conn.pinNet[`${p.id}.${pd.id}`] || `${p.id}.${pd.id}_NC`;
      analogNodes.add(net);
      ensureRole(net).analogPins.push({ part: p.id, pin: pd.id });
      return net;
    });
    const elType = p.type === 'OPAMP' ? 'OA' : p.type;
    analogElements.push({ id: p.id, type: elType, nodes, params, part: p.id });
    partMap[p.id] = [p.id];
  }

  // Create mixed-signal bridges whenever a net touches both analog and digital pins
  for (const [netId, role] of pinRoleByNet) {
    if (role.analogPins.length === 0) continue;
    for (const outPin of role.digOut) {
      const elemId = `DOUT_${netId}_${outPin.part}`;
      analogNodes.add(netId);
      analogElements.push({
        id: elemId,
        type: 'DOUT',
        nodes: [netId, '0'],
        params: { family: outPin.family, level: 0 },
        part: outPin.part,
      });
      bridges.push({ kind: 'd2a', net: netId, signal: netId, family: outPin.family, elemId, part: outPin.part });
    }
    if (role.digIn.length > 0) {
      const fam = role.digIn[0].family || 'cmos5';
      const elemId = `DIN_${netId}`;
      analogNodes.add(netId);
      analogElements.push({
        id: elemId,
        type: 'DIN',
        nodes: [netId, '0'],
        params: { family: fam },
        part: role.digIn[0].part,
      });
      bridges.push({ kind: 'a2d', net: netId, signal: netId, family: fam, elemId, part: role.digIn[0].part });
    }
  }

  const hasGround = conn.nets.some((n) => n.id === '0');
  if (analogElements.length > 0 && !hasGround) {
    errors.push(makeBilingualError('E_NO_GROUND'));
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    nets: conn.nets,
    analog: {
      nodes: [...analogNodes],
      elements: analogElements,
      models,
    },
    digital: {
      signals: [...digitalSignals],
      gates: digitalGates,
    },
    bridges,
    partMap,
  };
}

// ── Event-Driven 4-State Digital Stub (CONTRACT §8.3) ────────────────────────────────────────
class MinEventHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  peek() { return this.items[0]; }
  push(ev) {
    const a = this.items;
    a.push(ev);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].t < ev.t || (a[p].t === ev.t && a[p].seq <= ev.seq)) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = ev;
  }
  pop() {
    const a = this.items;
    if (a.length === 0) return null;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      let i = 0;
      const n = a.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < n && (a[l].t < last.t || (a[l].t === last.t && a[l].seq < last.seq))) m = l;
        if (r < n && (a[r].t < (m === i ? last.t : a[m].t) || (a[r].t === (m === i ? last.t : a[m].t) && a[r].seq < (m === i ? last.seq : a[m].seq)))) m = r;
        if (m === i) break;
        a[i] = a[m];
        i = m;
      }
      a[i] = last;
    }
    return top;
  }
  clear() { this.items.length = 0; }
}

const SEG7_HEX = [
  0b0111111, 0b0000110, 0b1011011, 0b1001111,
  0b1100110, 0b1101101, 0b1111101, 0b0000111,
  0b1111111, 0b1101111, 0b1110111, 0b1111100,
  0b0111001, 0b1011110, 0b1111001, 0b1110001,
];

function evalGateLogic(gate, getSig, prevState) {
  const ins = gate.inputs.map(getSig);
  const type = gate.type;
  if (type === 'BUF') return [ins[0] === ZERO || ins[0] === ONE ? ins[0] : X];
  if (type === 'NOT') return [ins[0] === ZERO ? ONE : ins[0] === ONE ? ZERO : X];
  if (type === 'AND' || type === 'NAND') {
    let out = ONE;
    for (const v of ins) {
      if (v === ZERO) { out = ZERO; break; }
      if (v !== ONE) out = X;
    }
    return [type === 'NAND' ? (out === ZERO ? ONE : out === ONE ? ZERO : X) : out];
  }
  if (type === 'OR' || type === 'NOR') {
    let out = ZERO;
    for (const v of ins) {
      if (v === ONE) { out = ONE; break; }
      if (v !== ZERO) out = X;
    }
    return [type === 'NOR' ? (out === ZERO ? ONE : out === ONE ? ZERO : X) : out];
  }
  if (type === 'XOR' || type === 'XNOR') {
    let parity = 0;
    let unknown = false;
    for (const v of ins) {
      if (v !== ZERO && v !== ONE) { unknown = true; break; }
      parity ^= v;
    }
    const out = unknown ? X : parity;
    return [type === 'XNOR' ? (out === ZERO ? ONE : out === ONE ? ZERO : X) : out];
  }
  if (type === 'DFF') {
    const d = gate.pinNets ? getSig(gate.pinNets.d) : ins[0];
    const clk = gate.pinNets ? getSig(gate.pinNets.clk) : ins[1];
    const rising = prevState.prevClk === ZERO && clk === ONE;
    prevState.prevClk = clk;
    if (rising) {
      const q = d === ZERO || d === ONE ? d : X;
      prevState.q = q;
    }
    const q = prevState.q ?? ZERO;
    return [q, q === ZERO ? ONE : q === ONE ? ZERO : X];
  }
  if (type === 'JKFF') {
    const j = gate.pinNets ? getSig(gate.pinNets.j) : ins[0];
    const k = gate.pinNets ? getSig(gate.pinNets.k) : ins[1];
    const clk = gate.pinNets ? getSig(gate.pinNets.clk) : ins[2];
    const rising = prevState.prevClk === ZERO && clk === ONE;
    prevState.prevClk = clk;
    if (rising) {
      const qPrev = prevState.q ?? ZERO;
      if (j === ZERO && k === ZERO) prevState.q = qPrev;
      else if (j === ZERO && k === ONE) prevState.q = ZERO;
      else if (j === ONE && k === ZERO) prevState.q = ONE;
      else if (j === ONE && k === ONE) prevState.q = qPrev === ZERO ? ONE : qPrev === ONE ? ZERO : X;
      else prevState.q = X;
    }
    const q = prevState.q ?? ZERO;
    return [q, q === ZERO ? ONE : q === ONE ? ZERO : X];
  }
  if (type === 'COUNTER4') {
    const clk = gate.pinNets ? getSig(gate.pinNets.clk) : ins[0];
    const rst = gate.pinNets ? getSig(gate.pinNets.rst) : ins[1];
    if (rst === ONE) {
      prevState.count = 0;
    } else if (prevState.prevClk === ZERO && clk === ONE) {
      prevState.count = ((prevState.count ?? 0) + 1) & 15;
    }
    prevState.prevClk = clk;
    const c = prevState.count ?? 0;
    return [(c >> 0) & 1, (c >> 1) & 1, (c >> 2) & 1, (c >> 3) & 1];
  }
  return [];
}

export function stubCreateDigital(digitalNetlist = {}) {
  const signalList = [...new Set(digitalNetlist.signals || [])];
  const gates = (digitalNetlist.gates || []).map((g) => ({
    ...g,
    params: { ...(g.params || {}) },
    inputs: [...(g.inputs || [])],
    outputs: [...(g.outputs || [])],
    state: { q: ZERO, count: 0, prevClk: ZERO },
  }));

  const signalValues = new Map();
  const driversBySignal = new Map(); // sig -> Map(driverKey -> val)
  const pendingDriverVal = new Map(); // `${sig}::${driverKey}` -> { seq, val }
  const fanoutBySignal = new Map();
  const gateById = new Map();
  const heap = new MinEventHeap();
  let currentTime = 0;
  let seqCounter = 0;

  for (const s of signalList) {
    signalValues.set(s, X);
    driversBySignal.set(s, new Map());
    fanoutBySignal.set(s, []);
  }
  for (const g of gates) {
    gateById.set(g.id, g);
    for (const s of g.inputs) {
      if (!signalValues.has(s)) {
        signalValues.set(s, X);
        driversBySignal.set(s, new Map());
        fanoutBySignal.set(s, []);
      }
      const list = fanoutBySignal.get(s);
      if (!list.includes(g)) list.push(g);
    }
    for (const s of g.outputs) {
      if (!signalValues.has(s)) {
        signalValues.set(s, X);
        driversBySignal.set(s, new Map());
        fanoutBySignal.set(s, []);
      }
    }
  }

  function scheduleDriver(sig, driverKey, val, atTime, meta = null) {
    const seq = ++seqCounter;
    const key = `${sig}::${driverKey}`;
    pendingDriverVal.set(key, { seq, val });
    heap.push({ t: atTime, seq, sig, driverKey, val, key, meta });
  }

  function scheduleClockNext(g, baseTime, nextHigh) {
    const f = Math.max(0.01, Number(g.params.f ?? 1));
    const duty = Math.max(0.05, Math.min(0.95, Number(g.params.duty ?? 0.5)));
    const period = 1 / f;
    const dt = nextHigh ? period * (1 - duty) : period * duty;
    const outSig = g.outputs[0];
    if (!outSig) return;
    const nextVal = nextHigh ? ONE : ZERO;
    scheduleDriver(outSig, g.id, nextVal, baseTime + dt, { clockGate: g, nextHigh: !nextHigh });
  }

  function initState() {
    currentTime = 0;
    seqCounter = 0;
    heap.clear();
    pendingDriverVal.clear();
    for (const s of signalValues.keys()) {
      signalValues.set(s, X);
      driversBySignal.get(s).clear();
    }
    for (const g of gates) {
      g.state = { q: ZERO, count: 0, prevClk: ZERO };
      if (g.type === 'LOGICIN') {
        const val = parseDigitalVal(g.params.value ?? 0);
        if (g.outputs[0]) scheduleDriver(g.outputs[0], g.id, val, 0);
      } else if (g.type === 'CLOCK') {
        if (g.outputs[0]) {
          scheduleDriver(g.outputs[0], g.id, ONE, 0, { clockGate: g, nextHigh: false });
        }
      } else if (g.outputs.length > 0 && g.type !== 'LOGICOUT' && g.type !== 'SEG7') {
        const vals = evalGateLogic(g, (s) => signalValues.get(s) ?? X, g.state);
        const tpd = Math.max(0, Number(g.params.tpd ?? 10e-9));
        for (let i = 0; i < g.outputs.length; i++) {
          scheduleDriver(g.outputs[i], `${g.id}.${i}`, vals[i] ?? X, tpd);
        }
      }
    }
  }

  initState();

  function evaluateGate(g, now) {
    if (g.type === 'CLOCK' || g.type === 'LOGICIN' || g.type === 'LOGICOUT' || g.type === 'SEG7') return;
    const vals = evalGateLogic(g, (s) => signalValues.get(s) ?? X, g.state);
    const tpd = Math.max(0, Number(g.params.tpd ?? 10e-9));
    for (let i = 0; i < g.outputs.length; i++) {
      const outSig = g.outputs[i];
      const nextVal = vals[i] ?? X;
      const dKey = `${g.id}.${i}`;
      const curDriver = driversBySignal.get(outSig)?.get(dKey);
      const pendKey = `${outSig}::${dKey}`;
      const pending = pendingDriverVal.get(pendKey);
      if (pending && pending.val === nextVal) continue;
      if (!pending && curDriver === nextVal) continue;
      scheduleDriver(outSig, dKey, nextVal, now + tpd);
    }
  }

  return {
    signals: [...signalValues.keys()],
    set(signal, value, t = currentTime) {
      if (!signalValues.has(signal)) {
        signalValues.set(signal, X);
        driversBySignal.set(signal, new Map());
        fanoutBySignal.set(signal, []);
      }
      scheduleDriver(signal, '__ext__', parseDigitalVal(value), Math.max(currentTime, t));
    },
    get(signal) {
      return signalValues.get(signal) ?? X;
    },
    nextEventTime() {
      return heap.size > 0 ? heap.peek().t : Infinity;
    },
    advanceTo(tTarget) {
      const emitted = [];
      let safety = 0;
      while (heap.size > 0 && heap.peek().t <= tTarget + 1e-15) {
        if (++safety > 50000) {
          throw Object.assign(new Error('Digital event loop'), { code: 'E_DIGITAL_LOOP' });
        }
        const ev = heap.pop();
        currentTime = Math.max(currentTime, ev.t);
        const pend = pendingDriverVal.get(ev.key);
        if (pend && pend.seq !== ev.seq) {
          // Cancelled by newer inertial transition
          continue;
        }
        if (pend && pend.seq === ev.seq) {
          pendingDriverVal.delete(ev.key);
        }

        if (ev.meta?.clockGate) {
          const cg = ev.meta.clockGate;
          if (!cg.params._clockToken || cg.params._clockToken === ev.meta.token) {
            scheduleClockNext(cg, currentTime, ev.meta.nextHigh);
          }
        }

        const drvMap = driversBySignal.get(ev.sig);
        drvMap.set(ev.driverKey, ev.val);
        const resolved = drvMap.size > 0 ? resolve4State([...drvMap.values()]) : Z;
        const prev = signalValues.get(ev.sig);
        if (resolved !== prev) {
          signalValues.set(ev.sig, resolved);
          emitted.push({ t: currentTime, signal: ev.sig, value: resolved });
          const fanout = fanoutBySignal.get(ev.sig) || [];
          for (const g of fanout) evaluateGate(g, currentTime);
        }
      }
      currentTime = Math.max(currentTime, tTarget);
      return emitted;
    },
    setParam(gateId, key, v) {
      const g = gateById.get(gateId);
      if (!g) return;
      g.params[key] = v;
      if (g.type === 'LOGICIN' && key === 'value' && g.outputs[0]) {
        scheduleDriver(g.outputs[0], g.id, parseDigitalVal(v), currentTime);
      } else if (g.type === 'CLOCK' && (key === 'f' || key === 'duty') && g.outputs[0]) {
        const tok = ++seqCounter;
        g.params._clockToken = tok;
        const cur = signalValues.get(g.outputs[0]) ?? ZERO;
        scheduleDriver(g.outputs[0], g.id, cur, currentTime, { clockGate: g, nextHigh: cur !== ONE, token: tok });
      }
    },
    reset() {
      initState();
    },
    display(id) {
      const g = gateById.get(id);
      if (!g) return null;
      if (g.type === 'LOGICOUT') {
        const s = signalValues.get(g.inputs[0]) ?? X;
        return {
          kind: 'LOGICOUT',
          value: s,
          state: s === 0 ? '0' : s === 1 ? '1' : s === 2 ? 'X' : 'Z',
          lit: s === 1,
          brightness: s === 1 ? 1 : 0,
        };
      }
      if (g.type === 'SEG7') {
        const common = g.params.common === 'anode' ? 'anode' : 'cathode';
        const segNames = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
        let mask = 0;
        const states = [];
        for (let i = 0; i < 7; i++) {
          const sig = g.pinNets?.[segNames[i]] ?? g.inputs[i];
          const val = sig ? (signalValues.get(sig) ?? X) : X;
          states.push(val);
          const lit = common === 'anode' ? val === ZERO : val === ONE;
          if (lit) mask |= (1 << i);
        }
        return { segments: mask, states, common };
      }
      return null;
    },
  };
}

// ── Feature-Detection Loader ─────────────────────────────────────────────────────────────────
async function tryImport(relPath) {
  try {
    return await import(relPath);
  } catch {
    return null;
  }
}

/**
 * Load real A02/A03/A04/A05 engines when present on disk, falling back to local stubs otherwise.
 * @param {object} [overrides] Optional explicit engines for tests.
 */
export async function resolveEngines(overrides = {}) {
  if (overrides.forceStubs) {
    const stubAnalogMod = (!overrides.createCircuit || !overrides.devices || !overrides.models)
      ? await import('./stub-analog.js')
      : null;
    return {
      compile: overrides.compile || stubCompile,
      createCircuit: overrides.createCircuit || stubAnalogMod.stubCreateCircuit,
      devices: overrides.devices || stubAnalogMod.stubDevices,
      models: overrides.models || stubAnalogMod.stubModels,
      createDigital: overrides.createDigital || stubCreateDigital,
      digitalParts: overrides.digitalParts || null,
      usingReal: { compile: false, analog: false, devices: false, digital: false },
    };
  }

  const [compileMod, analogMod, devicesMod, digitalMod] = await Promise.all([
    overrides.compile ? null : tryImport('../model/compile.js'),
    overrides.createCircuit ? null : tryImport('../engine/analog/index.js'),
    overrides.devices ? null : tryImport('../engine/devices/index.js'),
    overrides.createDigital ? null : tryImport('../engine/digital/index.js'),
  ]);

  const realCompile = typeof compileMod?.compile === 'function' ? compileMod.compile : null;
  const realAnalog = typeof analogMod?.createCircuit === 'function' ? analogMod.createCircuit : null;
  const realDevices = devicesMod?.devices && typeof devicesMod.devices === 'object' ? devicesMod.devices : null;
  const realModels = devicesMod?.models && typeof devicesMod.models === 'object' ? devicesMod.models : null;
  const realDigital = typeof digitalMod?.createDigital === 'function' ? digitalMod.createDigital : null;

  // Load stub-analog.js ONLY as a last-resort fallback if real analog or devices failed to load
  let stubAnalogMod = null;
  if ((!overrides.createCircuit && !realAnalog) || (!overrides.devices && !realDevices) || (!overrides.models && !realModels)) {
    stubAnalogMod = await tryImport('./stub-analog.js');
  }

  return {
    compile: overrides.compile || realCompile || stubCompile,
    createCircuit: overrides.createCircuit || realAnalog || stubAnalogMod?.stubCreateCircuit,
    devices: overrides.devices || realDevices || stubAnalogMod?.stubDevices,
    models: overrides.models || realModels || stubAnalogMod?.stubModels,
    createDigital: overrides.createDigital || realDigital || stubCreateDigital,
    digitalParts: overrides.digitalParts || digitalMod?.parts || null,
    usingReal: {
      compile: Boolean(realCompile),
      analog: Boolean(realAnalog),
      devices: Boolean(realDevices),
      digital: Boolean(realDigital),
    },
  };
}
