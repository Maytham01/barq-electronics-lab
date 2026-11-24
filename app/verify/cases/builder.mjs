/**
 * @fileoverview Declarative `.barq` circuit builder for analytic verification cases.
 * Uses `catalog.part(type)` when available so pin coordinates always match A05's
 * authoritative catalog, and routes collision-free orthogonal Manhattan buses.
 */

const FALLBACK_PINS = {
  GND: [{ id: 'g', x: 0, y: 0 }],
  VCC: [{ id: 'n', x: 0, y: 0 }],
  LABEL: [{ id: 'n', x: 0, y: 0 }],
  R: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  POT: [{ id: 'a', x: -2, y: 0 }, { id: 'w', x: 0, y: -2 }, { id: 'b', x: 2, y: 0 }],
  C: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  CPOL: [{ id: 'p', x: -2, y: 0 }, { id: 'n', x: 2, y: 0 }],
  L: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  XFMR: [
    { id: 'p1', x: -2, y: -2 }, { id: 'p2', x: -2, y: 2 },
    { id: 's1', x: 2, y: -2 }, { id: 's2', x: 2, y: 2 },
  ],
  VDC: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  BAT: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  IDC: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  VSIN: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  VPULSE: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  VPWL: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  FGEN: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  E: [{ id: 'p', x: 2, y: -1 }, { id: 'n', x: 2, y: 1 }, { id: 'cp', x: -2, y: -1 }, { id: 'cn', x: -2, y: 1 }],
  G: [{ id: 'p', x: 2, y: -1 }, { id: 'n', x: 2, y: 1 }, { id: 'cp', x: -2, y: -1 }, { id: 'cn', x: -2, y: 1 }],
  F: [{ id: 'p', x: 2, y: -1 }, { id: 'n', x: 2, y: 1 }],
  H: [{ id: 'p', x: 2, y: -1 }, { id: 'n', x: 2, y: 1 }],
  D: [{ id: 'a', x: -2, y: 0 }, { id: 'k', x: 2, y: 0 }],
  ZD: [{ id: 'a', x: -2, y: 0 }, { id: 'k', x: 2, y: 0 }],
  LED: [{ id: 'a', x: -2, y: 0 }, { id: 'k', x: 2, y: 0 }],
  NPN: [{ id: 'c', x: 1, y: -2 }, { id: 'b', x: -2, y: 0 }, { id: 'e', x: 1, y: 2 }],
  PNP: [{ id: 'c', x: 1, y: 2 }, { id: 'b', x: -2, y: 0 }, { id: 'e', x: 1, y: -2 }],
  NMOS: [{ id: 'd', x: 1, y: -2 }, { id: 'g', x: -2, y: 0 }, { id: 's', x: 1, y: 2 }],
  PMOS: [{ id: 'd', x: 1, y: 2 }, { id: 'g', x: -2, y: 0 }, { id: 's', x: 1, y: -2 }],
  OPAMP: [{ id: 'inp', x: -3, y: -1 }, { id: 'inn', x: -3, y: 1 }, { id: 'out', x: 3, y: 0 }],
  SW: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  AMMETER: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  TIMER555: [
    { id: 'gnd', x: -4, y: -3 }, { id: 'trig', x: -4, y: -1 },
    { id: 'out', x: 4, y: -1 }, { id: 'reset', x: 4, y: -3 },
    { id: 'ctrl', x: 4, y: 3 }, { id: 'thr', x: -4, y: 1 },
    { id: 'dis', x: -4, y: 3 }, { id: 'vcc', x: 4, y: 1 },
  ],
  AND: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  OR: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  NAND: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  NOR: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  XOR: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  XNOR: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  NOT: [{ id: 'a', x: -3, y: 0 }, { id: 'y', x: 3, y: 0 }],
  BUF: [{ id: 'a', x: -3, y: 0 }, { id: 'y', x: 3, y: 0 }],
  DFF: [{ id: 'd', x: -3, y: -1 }, { id: 'clk', x: -3, y: 1 }, { id: 'q', x: 3, y: -1 }, { id: 'qn', x: 3, y: 1 }],
  JKFF: [{ id: 'j', x: -3, y: -2 }, { id: 'clk', x: -3, y: 0 }, { id: 'k', x: -3, y: 2 }, { id: 'q', x: 3, y: -1 }, { id: 'qn', x: 3, y: 1 }],
  CLOCK: [{ id: 'y', x: 2, y: 0 }],
  LOGICIN: [{ id: 'y', x: 2, y: 0 }],
  LOGICOUT: [{ id: 'a', x: -2, y: 0 }],
  COUNTER4: [
    { id: 'clk', x: -3, y: -1 }, { id: 'rst', x: -3, y: 1 },
    { id: 'q0', x: 3, y: -2 }, { id: 'q1', x: 3, y: -1 },
    { id: 'q2', x: 3, y: 1 }, { id: 'q3', x: 3, y: 2 },
  ],
};

function getPins(type, catalog) {
  const entry = catalog?.part ? catalog.part(type) : catalog?.[type];
  if (entry?.pins?.length) return entry.pins;
  return FALLBACK_PINS[type] || [];
}

function getBbox(type, pins, catalog) {
  const entry = catalog?.part ? catalog.part(type) : catalog?.[type];
  if (entry?.bbox) return entry.bbox;
  let minX = -2, maxX = 2, minY = -2, maxY = 2;
  for (const p of pins) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Build a valid `.barq` v1 circuit document from parts and net-to-pin mappings.
 *
 * @param {object} spec
 * @param {object} spec.title - Bilingual title `{ ar, en }`
 * @param {Array<{id:string, type:string, params?:object}>} spec.parts
 * @param {Record<string, string[]>} spec.nets - Map of netName -> array of `'PART.pin'`
 * @param {object} [spec.sim]
 * @param {object} [catalog] - A05 catalog module `{ part }` or map
 * @returns {object} `.barq` document
 */
export function buildBarqDoc(spec, catalog) {
  const SPACING_X = 60;
  const parts = [];
  const pinWorld = new Map();

  spec.parts.forEach((p, idx) => {
    const x = idx * SPACING_X;
    const y = 0;
    parts.push({
      id: p.id,
      type: p.type,
      x,
      y,
      rot: 0,
      mirror: false,
      params: p.params ? { ...p.params } : {},
    });

    const pins = getPins(p.type, catalog);
    const bbox = getBbox(p.type, pins, catalog);
    const leftEdge = x + Math.min(bbox.x, ...pins.map((q) => q.x)) - 4;
    const rightEdge = x + Math.max(bbox.x + bbox.w, ...pins.map((q) => q.x)) + 4;

    let leftSlot = 0;
    let rightSlot = 0;

    for (const pin of pins) {
      const key = `${p.id}.${pin.id}`;
      const wx = x + pin.x;
      const wy = y + pin.y;
      const isLeft = pin.x <= 0;
      const colX = isLeft ? leftEdge - (leftSlot++) * 2 : rightEdge + (rightSlot++) * 2;
      pinWorld.set(key, { wx, wy, colX });
    }
  });

  const wires = [];
  let wireIdx = 1;
  const netNames = Object.keys(spec.nets);

  netNames.forEach((netName, netIdx) => {
    const pinKeys = spec.nets[netName];
    if (!pinKeys?.length) return;
    const busY = 24 + netIdx * 2;
    const cols = [];

    for (const key of pinKeys) {
      const info = pinWorld.get(key);
      if (!info) {
        throw new Error(`Unknown pin reference "${key}" in net "${netName}"`);
      }
      const { wx, wy, colX } = info;
      cols.push(colX);
      // Orthogonal drop from pin (wx, wy) out to colX and down to busY
      wires.push({
        id: `w${wireIdx++}`,
        points: [[wx, wy], [colX, wy], [colX, busY]],
      });
    }

    const minCol = Math.min(...cols);
    const maxCol = Math.max(...cols);
    if (minCol !== maxCol) {
      wires.push({
        id: `w${wireIdx++}`,
        points: [[minCol, busY], [maxCol, busY]],
      });
    }

    if (netName === '0' || netName === 'GND') {
      const gndPins = getPins('GND', catalog);
      const gp = gndPins[0] || { x: 0, y: 0 };
      const gx = minCol - gp.x;
      const gy = busY - gp.y;
      parts.push({
        id: `GND_${wireIdx}`,
        type: 'GND',
        x: gx,
        y: gy,
        rot: 0,
        mirror: false,
        params: {},
      });
    } else {
      const labelPins = getPins('LABEL', catalog);
      const lp = labelPins[0] || { x: 0, y: 0 };
      parts.push({
        id: `LBL_${netIdx + 1}`,
        type: 'LABEL',
        x: maxCol - lp.x,
        y: busY - lp.y,
        rot: 0,
        mirror: false,
        params: { name: netName },
      });
    }
  });

  const now = '2026-11-25T00:00:00.000Z';
  return {
    format: 'barq',
    version: 1,
    meta: {
      title: spec.title,
      author: 'A10 verify',
      created: now,
      modified: now,
      tags: ['verify'],
    },
    parts,
    wires,
    probes: [],
    sim: spec.sim || { mode: 'realtime' },
  };
}

/**
 * Resolve the actual compiled net ID for a given `'PART.pin'` using A05 connectivity/compile.
 */
export function resolveNet(compiled, pinKey, fallbackName) {
  if (compiled?.nets) {
    const [partId, pinId] = pinKey.split('.');
    for (const net of compiled.nets) {
      if (net.pins?.some((p) => p.part === partId && p.pin === pinId)) {
        return net.id;
      }
    }
  }
  return fallbackName;
}
