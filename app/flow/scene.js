/**
 * Scene builder for BARQ Flow: wire ribbon miter geometry, energized grid stars,
 * part effect evaluators, switch toggle sparks, and over-rating fault detection.
 *
 * Pure ES module (Node 22 compatible, zero DOM).
 */

import { computeFallbackConnectivity, coordKey, transformPinLocal } from './solver.js';
import { flowPair } from './strings.js';

export const EFFECT_TYPE = {
  RESISTOR_HEAT: 0,
  CAP_PLATES: 1,
  INDUCTOR_RINGS: 2,
  LED_BLOOM: 3,
  LAMP_WARMTH: 4,
  JUNCTION_PULSE: 5,
  FAULT_HALO: 6,
  SWITCH_SPARK: 7,
  LOGIC_GLOW: 8,
};

export const FLOATS_PER_EFFECT = 12;
// [x, y, rotRad, radiusX, radiusY, type, intensity, aux0, aux1, r, g, b]

export const FLOATS_PER_STAR = 4;
// [x, y, vNorm, intensity]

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
    { id: 'p1', x: -2, y: -1 }, { id: 'p2', x: -2, y: 1 },
    { id: 's1', x: 2, y: -1 }, { id: 's2', x: 2, y: 1 },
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
  F: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  H: [{ id: 'p', x: 0, y: -2 }, { id: 'n', x: 0, y: 2 }],
  D: [{ id: 'a', x: -2, y: 0 }, { id: 'k', x: 2, y: 0 }],
  ZD: [{ id: 'a', x: -2, y: 0 }, { id: 'k', x: 2, y: 0 }],
  LED: [{ id: 'a', x: -2, y: 0 }, { id: 'k', x: 2, y: 0 }],
  NPN: [{ id: 'c', x: 1, y: -2 }, { id: 'b', x: -2, y: 0 }, { id: 'e', x: 1, y: 2 }],
  PNP: [{ id: 'c', x: 1, y: -2 }, { id: 'b', x: -2, y: 0 }, { id: 'e', x: 1, y: 2 }],
  NMOS: [{ id: 'd', x: 1, y: -2 }, { id: 'g', x: -2, y: 0 }, { id: 's', x: 1, y: 2 }],
  PMOS: [{ id: 'd', x: 1, y: -2 }, { id: 'g', x: -2, y: 0 }, { id: 's', x: 1, y: 2 }],
  OPAMP: [{ id: 'inp', x: -3, y: -1 }, { id: 'inn', x: -3, y: 1 }, { id: 'out', x: 3, y: 0 }],
  SW: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  PB: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  SPDT: [{ id: 'c', x: -2, y: 0 }, { id: 'a', x: 2, y: -1 }, { id: 'b', x: 2, y: 1 }],
  LAMP: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  AMMETER: [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }],
  CLOCK: [{ id: 'y', x: 2, y: 0 }],
  LOGICIN: [{ id: 'y', x: 2, y: 0 }],
  LOGICOUT: [{ id: 'a', x: -2, y: 0 }],
  NOT: [{ id: 'a', x: -3, y: 0 }, { id: 'y', x: 3, y: 0 }],
  BUF: [{ id: 'a', x: -3, y: 0 }, { id: 'y', x: 3, y: 0 }],
  AND: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  OR: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  NAND: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  NOR: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  XOR: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
  XNOR: [{ id: 'a', x: -3, y: -1 }, { id: 'b', x: -3, y: 1 }, { id: 'y', x: 3, y: 0 }],
};

export function getPinDefsForPart(type, catalog) {
  const entry = catalog?.part?.(type);
  if (entry && Array.isArray(entry.pins)) return entry.pins;
  return FALLBACK_PINS[type] || [];
}

/**
 * Resolve wires, pins, and pinWorldMap using app.editor if available, else fallback connectivity.
 */
export function resolveCircuitGeometry({ doc, catalog, editor, model, topology }) {
  const parts = doc?.parts || [];
  let wireGeom = typeof editor?.wireGeometry === 'function' ? editor.wireGeometry() : null;

  const fallback = (!wireGeom || typeof model?.connectivity !== 'function')
    ? computeFallbackConnectivity(doc, (t) => getPinDefsForPart(t, catalog))
    : null;

  const conn = typeof model?.connectivity === 'function' && doc
    ? model.connectivity(doc)
    : fallback;

  if (!wireGeom) {
    const rawWires = doc?.wires || [];
    wireGeom = rawWires.map((w, idx) => {
      const id = w.id || `w${idx}`;
      return {
        wireId: id,
        net: conn?.wireNet?.[id] || fallback?.wireNet?.[id] || 'N000',
        points: w.points || [],
      };
    });
  }

  const pinWorldMap = new Map();
  const pins = [];
  const activePinKeys = topology?.pins
    ? new Set(topology.pins.map(([pid, pinId]) => `${pid}.${pinId}`))
    : null;

  for (const part of parts) {
    const defs = getPinDefsForPart(part.type, catalog);
    const isPortalPart = part.type === 'GND' || part.type === 'LABEL';
    for (const def of defs) {
      const key = `${part.id}.${def.id}`;
      let pos = null;
      if (typeof editor?.pinWorld === 'function') {
        try {
          pos = editor.pinWorld(part.id, def.id);
        } catch {
          pos = null;
        }
      }
      if ((!pos || !Number.isFinite(pos[0]) || !Number.isFinite(pos[1])) && typeof model?.pinWorld === 'function') {
        try {
          pos = model.pinWorld(part, def.id);
        } catch {
          pos = null;
        }
      }
      if (!pos || !Number.isFinite(pos[0]) || !Number.isFinite(pos[1])) {
        pos = transformPinLocal(part, def);
      }
      pinWorldMap.set(key, pos);
      const net = conn?.pinNet?.[key] || fallback?.pinNet?.[key] || (part.type === 'GND' ? '0' : 'N000');
      pins.push({
        key,
        partId: part.id,
        partType: part.type,
        pinId: def.id,
        x: pos[0],
        y: pos[1],
        net,
        isPortal: isPortalPart,
      });
    }
  }

  return { wires: wireGeom, pins, pinWorldMap, activePinKeys, conn };
}

/**
 * Build mitered-segment vertex buffer for all wire polylines.
 * Each segment produces 4 vertices (2 triangles via indices) with zero corner overlap.
 *
 * Vertex layout (13 floats per vertex):
 *   0,1: ax, ay
 *   2,3: bx, by
 *   4: len
 *   5: miterStartSlope
 *   6: miterEndSlope
 *   7: capStart (1 or 0)
 *   8: capEnd (1 or 0)
 *   9: endSign (-1 at A, +1 at B)
 *  10: sideSign (-1 or +1)
 *  11: netIdx
 *  12: wireHash (for subtle hover match if needed, or hover flag slot)
 */
export const FLOATS_PER_WIRE_VERT = 13;

export function buildWireRibbonGeometry(wires, netToIndex) {
  const segList = [];

  for (let wi = 0; wi < wires.length; wi++) {
    const w = wires[wi];
    const ptsRaw = w.points || [];
    const pts = [];
    for (let i = 0; i < ptsRaw.length; i++) {
      const p = ptsRaw[i];
      if (pts.length === 0) {
        pts.push([p[0], p[1]]);
      } else {
        const prev = pts[pts.length - 1];
        if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-5) {
          pts.push([p[0], p[1]]);
        }
      }
    }
    if (pts.length < 2) continue;

    const netIdx = netToIndex.get(w.net || 'N000') ?? 0;
    const nSegs = pts.length - 1;
    const dirs = [];
    const norms = [];
    const lens = [];

    for (let i = 0; i < nSegs; i++) {
      const dx = pts[i + 1][0] - pts[i][0];
      const dy = pts[i + 1][1] - pts[i][1];
      const len = Math.hypot(dx, dy);
      const tx = dx / len;
      const ty = dy / len;
      dirs.push([tx, ty]);
      norms.push([-ty, tx]);
      lens.push(len);
    }

    for (let i = 0; i < nSegs; i++) {
      const [tx, ty] = dirs[i];
      const [nx, ny] = norms[i];

      let miterStart = 0;
      let capStart = 1;
      if (i > 0) {
        const [pnx, pny] = norms[i - 1];
        const denom = 1 + (pnx * nx + pny * ny);
        if (denom > 0.25) {
          miterStart = (pnx * tx + pny * ty) / denom;
          capStart = 0;
        }
      }

      let miterEnd = 0;
      let capEnd = 1;
      if (i < nSegs - 1) {
        const [nnx, nny] = norms[i + 1];
        const denom = 1 + (nnx * nx + nny * ny);
        if (denom > 0.25) {
          miterEnd = (nnx * tx + nny * ty) / denom;
          capEnd = 0;
        }
      }

      segList.push({
        wireId: w.wireId || w.id || '',
        ax: pts[i][0],
        ay: pts[i][1],
        bx: pts[i + 1][0],
        by: pts[i + 1][1],
        len: lens[i],
        miterStart,
        miterEnd,
        capStart,
        capEnd,
        netIdx,
      });
    }
  }

  const numSegs = segList.length;
  const vertices = new Float32Array(numSegs * 4 * FLOATS_PER_WIRE_VERT);
  const indices = new Uint32Array(numSegs * 6);
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (let s = 0; s < numSegs; s++) {
    const seg = segList[s];
    const vBase = s * 4;
    for (let c = 0; c < 4; c++) {
      const off = (vBase + c) * FLOATS_PER_WIRE_VERT;
      vertices[off] = seg.ax;
      vertices[off + 1] = seg.ay;
      vertices[off + 2] = seg.bx;
      vertices[off + 3] = seg.by;
      vertices[off + 4] = seg.len;
      vertices[off + 5] = seg.miterStart;
      vertices[off + 6] = seg.miterEnd;
      vertices[off + 7] = seg.capStart;
      vertices[off + 8] = seg.capEnd;
      vertices[off + 9] = corners[c][0]; // endSign
      vertices[off + 10] = corners[c][1]; // sideSign
      vertices[off + 11] = seg.netIdx;
      vertices[off + 12] = 0;
    }
    const iBase = s * 6;
    indices[iBase] = vBase;
    indices[iBase + 1] = vBase + 1;
    indices[iBase + 2] = vBase + 2;
    indices[iBase + 3] = vBase;
    indices[iBase + 4] = vBase + 2;
    indices[iBase + 5] = vBase + 3;
  }

  return { vertices, indices, numSegs, segments: segList };
}

/**
 * Precompute integer grid coordinates within `radius` cells of wire segments.
 * Stores top-2 closest net entries per grid point so sky glow updates in O(stars) per frame.
 */
export function buildGridStarMap(wires, netToIndex, radius = 3.45) {
  const starMap = new Map(); // coordKey -> { x, y, n0, w0, n1, w1 }
  const rCeil = Math.floor(radius);
  const r2 = radius * radius;

  for (let wi = 0; wi < wires.length; wi++) {
    const w = wires[wi];
    const netIdx = netToIndex.get(w.net || 'N000');
    if (netIdx === undefined) continue;
    const pts = w.points || [];
    for (let si = 0; si < pts.length - 1; si++) {
      const ax = pts[si][0], ay = pts[si][1];
      const bx = pts[si + 1][0], by = pts[si + 1][1];
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      if (len2 < 1e-10) continue;

      const minX = Math.floor(Math.min(ax, bx)) - rCeil;
      const maxX = Math.ceil(Math.max(ax, bx)) + rCeil;
      const minY = Math.floor(Math.min(ay, by)) - rCeil;
      const maxY = Math.ceil(Math.max(ay, by)) + rCeil;

      for (let iy = minY; iy <= maxY; iy++) {
        for (let ix = minX; ix <= maxX; ix++) {
          const t = Math.max(0, Math.min(1, ((ix - ax) * dx + (iy - ay) * dy) / len2));
          const px = ax + t * dx;
          const py = ay + t * dy;
          const d2 = (ix - px) * (ix - px) + (iy - py) * (iy - py);
          if (d2 > r2) continue;
          const falloff = Math.pow(1 - Math.sqrt(d2) / radius, 1.5);
          if (falloff <= 0.004) continue;

          const k = coordKey(ix, iy);
          let entry = starMap.get(k);
          if (!entry) {
            entry = { x: ix, y: iy, n0: netIdx, w0: falloff, n1: -1, w1: 0 };
            starMap.set(k, entry);
          } else if (entry.n0 === netIdx) {
            if (falloff > entry.w0) entry.w0 = falloff;
          } else if (entry.n1 === netIdx) {
            if (falloff > entry.w1) entry.w1 = falloff;
          } else if (falloff > entry.w0) {
            entry.n1 = entry.n0;
            entry.w1 = entry.w0;
            entry.n0 = netIdx;
            entry.w0 = falloff;
          } else if (falloff > entry.w1) {
            entry.n1 = netIdx;
            entry.w1 = falloff;
          }
        }
      }
    }
  }

  return Array.from(starMap.values());
}

/**
 * Evaluate per-part visual effects, junction pulses, and over-rating faults.
 */
export function evaluateEffects({
  doc,
  frame,
  topology,
  pinNetMap,
  netVoltages,
  pinCurrents,
  partPower,
  junctions,
  sparks,
  ranger,
  theme = 'night',
  simActive = false,
  ledColorFn,
  lampColorFn,
}) {
  const effects = [];
  const faults = [];
  if (!simActive || !doc) return { effects, faults };

  const parts = doc.parts || [];
  const display = frame?.display || {};
  const scale = Math.max(0.25, ranger.scale || 5.0);

  const readNetV = (netId) => {
    if (!netId || netId === '0') return 0;
    const v = netVoltages.get(netId);
    return Number.isFinite(v) ? v : 0;
  };
  const readPinI = (partId, pinId) => {
    const v = pinCurrents.get(`${partId}.${pinId}`);
    return Number.isFinite(v) ? v : 0;
  };

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const params = part.params || {};
    const rotRad = ((part.rot || 0) * Math.PI) / 180;
    const wx = part.x || 0;
    const wy = part.y || 0;
    const P = partPower.get(part.id) ?? 0;
    const dObj = display[part.id];
    let hasFaultHalo = false;

    // Addendum A1: any part beyond its rating may carry frame.display[partId].over
    if (dObj && typeof dObj === 'object' && dObj.over) {
      const msg = dObj.over.msg && dObj.over.msg.ar && dObj.over.msg.en
        ? dObj.over.msg
        : flowPair('fault.generic');
      faults.push({
        partId: part.id,
        kind: dObj.over.code || 'over',
        ratio: 1.5,
        msg,
      });
      effects.push({
        x: wx, y: wy, rotRad: 0,
        rx: 2.05, ry: 1.75,
        type: EFFECT_TYPE.FAULT_HALO,
        intensity: 1.15,
        aux0: i * 1.43, aux1: 0,
        r: 1, g: 0.36, b: 0.45,
      });
      hasFaultHalo = true;
    }

    if (part.type === 'R' || part.type === 'POT') {
      const pMax = params.Pmax ?? params.pmax ?? 0.25;
      const ratio = Math.max(0, P) / Math.max(1e-6, pMax);
      if (ratio > 0.015) {
        const heat = Math.min(1.4, Math.pow(ratio, 0.58));
        effects.push({
          x: wx, y: wy, rotRad,
          rx: 1.5, ry: 0.85,
          type: EFFECT_TYPE.RESISTOR_HEAT,
          intensity: heat,
          aux0: Math.min(1, ratio),
          aux1: 0,
          r: 1, g: 0.42, b: 0.24,
        });
      }
      const faultLimit = params.Pmax ?? params.pmax ? pMax * 1.05 : 0.50;
      if (!hasFaultHalo && P > faultLimit) {
        const msg = flowPair('fault.overPower');
        faults.push({ partId: part.id, kind: 'overPower', ratio: P / faultLimit, msg });
        effects.push({
          x: wx, y: wy, rotRad: 0,
          rx: 2.1, ry: 1.5,
          type: EFFECT_TYPE.FAULT_HALO,
          intensity: Math.min(1.4, 0.7 + 0.3 * (P / faultLimit)),
          aux0: i * 1.37, aux1: 0,
          r: 1, g: 0.36, b: 0.45,
        });
      }
    } else if (part.type === 'C' || part.type === 'CPOL') {
      const p0 = part.type === 'CPOL' ? 'p' : 'a';
      const p1 = part.type === 'CPOL' ? 'n' : 'b';
      const v0 = readNetV(pinNetMap.get(`${part.id}.${p0}`));
      const v1 = readNetV(pinNetMap.get(`${part.id}.${p1}`));
      const vc = v0 - v1;
      const absVc = Math.abs(vc);
      const lum = Math.min(1, Math.pow(absVc / scale, 0.65));
      if (lum > 0.02) {
        effects.push({
          x: wx, y: wy, rotRad,
          rx: 0.95, ry: 1.15,
          type: EFFECT_TYPE.CAP_PLATES,
          intensity: lum,
          aux0: ranger.normalize(v0),
          aux1: ranger.normalize(v1),
          r: 1, g: 1, b: 1,
        });
      }
      const revPolar = part.type === 'CPOL' && vc < -0.15;
      const overVolt = params.vmax && absVc > params.vmax * 1.02;
      if (!hasFaultHalo && (revPolar || overVolt)) {
        const msg = flowPair(revPolar ? 'fault.cpolReversed' : 'fault.overVoltage');
        faults.push({
          partId: part.id,
          kind: revPolar ? 'cpolReversed' : 'overVoltage',
          ratio: revPolar ? Math.abs(vc) : absVc / params.vmax,
          msg,
        });
        effects.push({
          x: wx, y: wy, rotRad: 0,
          rx: 1.85, ry: 1.65,
          type: EFFECT_TYPE.FAULT_HALO,
          intensity: 1.1,
          aux0: i * 1.91, aux1: 0,
          r: 1, g: 0.36, b: 0.45,
        });
      }
    } else if (part.type === 'L' || part.type === 'XFMR') {
      const ia = part.type === 'XFMR' ? Math.max(Math.abs(readPinI(part.id, 'p1')), Math.abs(readPinI(part.id, 's1'))) : Math.abs(readPinI(part.id, 'a'));
      const iMag = ia > 1e-6 ? Math.min(1, Math.log10(ia / 1e-6) / 6) : 0;
      if (iMag > 0.03) {
        effects.push({
          x: wx, y: wy, rotRad,
          rx: 1.9, ry: 1.45,
          type: EFFECT_TYPE.INDUCTOR_RINGS,
          intensity: iMag,
          aux0: i * 0.73, aux1: 0,
          r: 0.28, g: 0.79, b: 0.84,
        });
      }
    } else if (part.type === 'LED') {
      const d = dObj;
      const ia = readPinI(part.id, 'a');
      let bright = 0;
      let ledCol = params.color || 'red';
      let dispFault = false;
      if (typeof d === 'number') bright = d;
      else if (d && typeof d === 'object') {
        bright = d.light ?? d.brightness ?? d.level ?? d.value ?? 0;
        if (d.color) ledCol = d.color;
        dispFault = Boolean(d.fault || d.overCurrent || d.over);
      } else {
        bright = Math.max(0, Math.min(1, ia / (params.inom ?? 0.015)));
      }
      if (bright > 0.01) {
        const [r, g, b] = ledColorFn(ledCol, theme);
        effects.push({
          x: wx, y: wy, rotRad: 0,
          rx: 1.8 + 0.55 * Math.min(1, bright),
          ry: 1.8 + 0.55 * Math.min(1, bright),
          type: EFFECT_TYPE.LED_BLOOM,
          intensity: Math.min(1.4, bright),
          aux0: 0, aux1: 0,
          r, g, b,
        });
      }
      const imax = params.Imax ?? params.imax ?? 0.035;
      const va = readNetV(pinNetMap.get(`${part.id}.a`));
      const vk = readNetV(pinNetMap.get(`${part.id}.k`));
      const vrev = vk - va;
      const overI = dispFault || ia > imax;
      const overRev = vrev > (params.Vrmax ?? 6.0);
      if (!hasFaultHalo && (overI || overRev)) {
        const msg = flowPair(overI ? 'fault.overCurrentLed' : 'fault.reverseLed');
        faults.push({
          partId: part.id,
          kind: overI ? 'overCurrentLed' : 'reverseLed',
          ratio: overI ? ia / imax : vrev / (params.Vrmax ?? 6.0),
          msg,
        });
        effects.push({
          x: wx, y: wy, rotRad: 0,
          rx: 2.0, ry: 1.8,
          type: EFFECT_TYPE.FAULT_HALO,
          intensity: 1.15,
          aux0: i * 2.13, aux1: 0,
          r: 1, g: 0.36, b: 0.45,
        });
      }
    } else if (part.type === 'LAMP') {
      const d = dObj;
      const pr = params.Pr ?? 1.0;
      let bright = 0;
      if (typeof d === 'number') bright = d;
      else if (d && typeof d === 'object') bright = d.light ?? d.brightness ?? d.level ?? 0;
      else bright = Math.max(0, Math.min(1.2, P / Math.max(1e-4, pr)));

      if (bright > 0.02) {
        const [r, g, b] = lampColorFn(bright, theme);
        effects.push({
          x: wx, y: wy, rotRad: 0,
          rx: 2.0 + 0.5 * Math.min(1, bright),
          ry: 2.0 + 0.5 * Math.min(1, bright),
          type: EFFECT_TYPE.LAMP_WARMTH,
          intensity: Math.min(1.3, bright),
          aux0: 0, aux1: 0,
          r, g, b,
        });
      }
    } else if (part.type === 'LOGICOUT' || part.type === 'SEG7') {
      const d = dObj;
      let val = 0;
      if (typeof d === 'number') {
        val = d;
      } else if (d && typeof d === 'object') {
        const rawVal = d.state ?? d.value ?? d.light ?? 0;
        if (typeof rawVal === 'number') val = rawVal;
        else if (rawVal === '1' || rawVal === 'H') val = 1;
        else if (rawVal === 'X' || rawVal === 'x') val = 2;
        else if (rawVal === 'Z' || rawVal === 'z') val = 3;
      }
      if (part.type === 'SEG7' && d && typeof d === 'object' && typeof d.segments === 'number') {
        val = d.segments > 0 ? 1 : 0;
      }
      if (val === 0 && topology?.nets && frame?.dig) {
        const net = pinNetMap.get(`${part.id}.a`);
        const ni = topology.nets.indexOf(net);
        if (ni >= 0 && frame.dig[ni] !== 255) val = frame.dig[ni];
      }
      if (val === 1 || val === 2) {
        const isX = val === 2;
        effects.push({
          x: wx, y: wy, rotRad: 0,
          rx: 1.45, ry: 1.45,
          type: EFFECT_TYPE.LOGIC_GLOW,
          intensity: isX ? 0.75 : 0.95,
          aux0: isX ? 1 : 0, aux1: i,
          r: isX ? 0.95 : 0.34,
          g: isX ? 0.76 : 0.85,
          b: isX ? 0.31 : 0.64,
        });
      }
    } else if (part.type === 'D' || part.type === 'ZD' || part.type === 'NPN' || part.type === 'PNP' || part.type === 'NMOS' || part.type === 'PMOS' || part.type === 'OPAMP') {
      const pMax = params.Pmax ?? params.pmax ?? 0.65;
      if (!hasFaultHalo && P > pMax * 1.1) {
        const msg = flowPair('fault.overPower');
        faults.push({ partId: part.id, kind: 'overPower', ratio: P / pMax, msg });
        effects.push({
          x: wx, y: wy, rotRad: 0,
          rx: 2.1, ry: 1.9,
          type: EFFECT_TYPE.FAULT_HALO,
          intensity: 1.0,
          aux0: i * 1.61, aux1: 0,
          r: 1, g: 0.36, b: 0.45,
        });
      }
    }
  }

  // Junction pulses where current splits/merges
  if (junctions && junctions.length > 0) {
    for (let j = 0; j < junctions.length; j++) {
      const jn = junctions[j];
      const mag = jn.current > 1e-7 ? Math.min(1.2, Math.log10(jn.current / 1e-7) / 6.5) : 0;
      if (mag <= 0.02) continue;
      const vNorm = ranger.normalize(readNetV(jn.netId));
      effects.push({
        x: jn.x, y: jn.y, rotRad: 0,
        rx: 0.68, ry: 0.68,
        type: EFFECT_TYPE.JUNCTION_PULSE,
        intensity: mag,
        aux0: vNorm, aux1: j * 0.93,
        r: 1, g: 0.96, b: 0.88,
      });
    }
  }

  // Switch toggle micro-sparks
  if (sparks && sparks.length > 0) {
    for (let k = 0; k < sparks.length; k++) {
      const sp = sparks[k];
      effects.push({
        x: sp.x, y: sp.y, rotRad: sp.seed,
        rx: 1.45, ry: 1.45,
        type: EFFECT_TYPE.SWITCH_SPARK,
        intensity: sp.life, // 1 -> 0 over ~0.22 s
        aux0: sp.seed, aux1: 0,
        r: 1.0, g: 0.95, b: 0.80,
      });
    }
  }

  return { effects, faults };
}

/**
 * Pack effect objects into a Float32Array for GPU instancing.
 */
export function packEffectsBuffer(effects, outBuffer) {
  const n = Math.min(effects.length, Math.floor(outBuffer.length / FLOATS_PER_EFFECT));
  for (let i = 0; i < n; i++) {
    const e = effects[i];
    const base = i * FLOATS_PER_EFFECT;
    outBuffer[base] = e.x;
    outBuffer[base + 1] = e.y;
    outBuffer[base + 2] = e.rotRad;
    outBuffer[base + 3] = e.rx;
    outBuffer[base + 4] = e.ry;
    outBuffer[base + 5] = e.type;
    outBuffer[base + 6] = e.intensity;
    outBuffer[base + 7] = e.aux0;
    outBuffer[base + 8] = e.aux1;
    outBuffer[base + 9] = e.r;
    outBuffer[base + 10] = e.g;
    outBuffer[base + 11] = e.b;
  }
  return n;
}
