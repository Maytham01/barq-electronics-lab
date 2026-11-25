/**
 * Deterministic .barq circuit builder for A09 Labs.
 * Produces pure CONTRACT §4 .barq v1 documents with exact pin-aligned orthogonal wires.
 * Syncs pin offsets with A05 `app/catalog/catalog.js` when present on disk.
 */

export const PIN_TABLE = {
  GND: { g: [0, 0] },
  VCC: { n: [0, 0] },
  LABEL: { n: [0, 0] },
  R: { a: [-2, 0], b: [2, 0] },
  POT: { a: [-2, 0], w: [0, -2], b: [2, 0] },
  C: { a: [-2, 0], b: [2, 0] },
  CPOL: { p: [-2, 0], n: [2, 0] },
  L: { a: [-2, 0], b: [2, 0] },
  VDC: { p: [0, -2], n: [0, 2] },
  BAT: { p: [0, -2], n: [0, 2] },
  IDC: { p: [0, -2], n: [0, 2] },
  VSIN: { p: [0, -2], n: [0, 2] },
  VPULSE: { p: [0, -2], n: [0, 2] },
  FGEN: { p: [0, -2], n: [0, 2] },
  D: { a: [-2, 0], k: [2, 0] },
  ZD: { a: [-2, 0], k: [2, 0] },
  LED: { a: [-2, 0], k: [2, 0] },
  NPN: { c: [1, -2], b: [-2, 0], e: [1, 2] },
  PNP: { c: [1, -2], b: [-2, 0], e: [1, 2] },
  NMOS: { d: [1, -2], g: [-2, 0], s: [1, 2] },
  PMOS: { d: [1, -2], g: [-2, 0], s: [1, 2] },
  OPAMP: { inp: [-3, -1], inn: [-3, 1], out: [3, 0] },
  SW: { a: [-2, 0], b: [2, 0] },
  PB: { a: [-2, 0], b: [2, 0] },
  SPDT: { c: [-2, 0], a: [2, -1], b: [2, 1] },
  LAMP: { a: [-2, 0], b: [2, 0] },
  AMMETER: { a: [-2, 0], b: [2, 0] },
  TIMER555: {
    gnd: [0, 4],
    trig: [-3, -2],
    out: [3, 0],
    reset: [1, -4],
    ctrl: [-3, 2],
    thr: [-3, 0],
    dis: [3, -2],
    vcc: [-1, -4],
  },
  AND: { a: [-3, -1], b: [-3, 1], y: [3, 0] },
  OR: { a: [-3, -1], b: [-3, 1], y: [3, 0] },
  NAND: { a: [-3, -1], b: [-3, 1], y: [3, 0] },
  NOR: { a: [-3, -1], b: [-3, 1], y: [3, 0] },
  XOR: { a: [-3, -1], b: [-3, 1], y: [3, 0] },
  XNOR: { a: [-3, -1], b: [-3, 1], y: [3, 0] },
  NOT: { a: [-2, 0], y: [2, 0] },
  BUF: { a: [-2, 0], y: [2, 0] },
  DFF: { d: [-3, -1], clk: [-3, 1], q: [3, -1], qn: [3, 1] },
  JKFF: { j: [-3, -1], clk: [-3, 0], k: [-3, 1], q: [3, -1], qn: [3, 1] },
  CLOCK: { y: [2, 0] },
  LOGICIN: { y: [2, 0] },
  LOGICOUT: { a: [-2, 0] },
  SEG7: {
    a: [-3, -3],
    b: [-3, -2],
    c: [-3, -1],
    d: [-3, 0],
    e: [-3, 1],
    f: [-3, 2],
    g: [-3, 3],
  },
  COUNTER4: {
    clk: [-3, -1],
    rst: [-3, 1],
    q0: [3, -2],
    q1: [3, -1],
    q2: [3, 0],
    q3: [3, 1],
  },
};

// Optional sync with A05 catalog when available
try {
  const cat = await import('../../catalog/catalog.js');
  if (cat && cat.catalog) {
    for (const [type, entry] of Object.entries(cat.catalog)) {
      if (entry?.pins) {
        const map = {};
        for (const p of entry.pins) map[p.id] = [p.x, p.y];
        PIN_TABLE[type] = map;
      }
    }
  }
} catch {
  // Use local PIN_TABLE until A05 catalog is present
}

/** Rotate local offset [dx, dy] by rot (0|90|180|270) and optional mirror. */
export function transformPin([dx, dy], rot = 0, mirror = false) {
  let x = mirror ? -dx : dx;
  let y = dy;
  const r = ((rot % 360) + 360) % 360;
  if (r === 90) return [-y, x];
  if (r === 180) return [-x, -y];
  if (r === 270) return [y, -x];
  return [x, y];
}

/** Compute world [x, y] of a part's pin. */
export function pinPos(part, pinId) {
  const table = PIN_TABLE[part.type];
  const off = table?.[pinId] ?? [0, 0];
  const [rx, ry] = transformPin(off, part.rot || 0, Boolean(part.mirror));
  return [part.x + rx, part.y + ry];
}

/** Simplify consecutive collinear or duplicate points on an orthogonal polyline. */
function cleanPoints(pts) {
  const out = [];
  for (const p of pts) {
    if (!out.length || out[out.length - 1][0] !== p[0] || out[out.length - 1][1] !== p[1]) {
      out.push(p);
    }
  }
  return out;
}

/** Create orthogonal L/Z-shaped polyline between two points. */
function orthoRoute(a, b, viaY = null) {
  if (a[0] === b[0] && a[1] === b[1]) return null;
  if (a[0] === b[0] || a[1] === b[1]) return [a, b];
  if (viaY !== null) {
    return cleanPoints([a, [a[0], viaY], [b[0], viaY], b]);
  }
  return cleanPoints([a, [b[0], a[1]], b]);
}

/**
 * Build a complete CONTRACT §4 .barq v1 document.
 * @param {object} spec
 * @param {object} spec.title - {ar, en}
 * @param {object} [spec.description] - {ar, en}
 * @param {string[]} [spec.tags]
 * @param {Array} spec.parts - [{id, type, x, y, rot?, mirror?, params?}]
 * @param {Array} [spec.connect] - [[pinRefA, pinRefB, viaY?], ...] where pinRef is 'R1.a' or [x,y]
 * @param {Array} [spec.labels] - [{net, pin:'R1.a'}] (creates LABEL meta parts cleanly if desired)
 * @param {Array} [spec.probes]
 * @param {object} [spec.sim]
 */
export function buildCircuit(spec) {
  const parts = (spec.parts || []).map((p) => ({
    id: p.id,
    type: p.type,
    x: p.x,
    y: p.y,
    rot: p.rot ?? 0,
    mirror: Boolean(p.mirror),
    params: { ...(p.params || {}) },
  }));

  const partById = new Map(parts.map((p) => [p.id, p]));
  const resolveRef = (ref) => {
    if (Array.isArray(ref)) return ref;
    const [pid, pin] = String(ref).split('.');
    const p = partById.get(pid);
    if (!p) throw new Error(`Unknown part "${pid}" in wire connection "${ref}"`);
    return pinPos(p, pin);
  };

  const wires = [];
  let wIdx = 1;
  for (const conn of spec.connect || []) {
    const [refA, refB, viaY = null] = conn;
    const pa = resolveRef(refA);
    const pb = resolveRef(refB);
    const pts = orthoRoute(pa, pb, viaY);
    if (pts && pts.length >= 2) {
      wires.push({ id: `w${wIdx++}`, points: pts });
    }
  }

  for (const w of spec.wires || []) {
    wires.push(w);
  }

  // Optional net labels attached directly to a pin coordinate
  let lblIdx = 1;
  for (const lbl of spec.labels || []) {
    const [lx, ly] = resolveRef(lbl.pin);
    parts.push({
      id: lbl.id || `LBL_${lblIdx++}`,
      type: 'LABEL',
      x: lx,
      y: ly,
      rot: 0,
      mirror: false,
      params: { name: lbl.net },
    });
  }

  return {
    format: 'barq',
    version: 1,
    meta: {
      title: spec.title,
      description: spec.description || spec.title,
      author: 'BARQ University Lab Curriculum',
      created: '2026-11-25T00:00:00Z',
      modified: '2026-11-25T00:00:00Z',
      tags: spec.tags || [],
    },
    parts,
    wires,
    probes: spec.probes || [],
    sim: spec.sim || { mode: 'realtime', speed: 1 },
  };
}
