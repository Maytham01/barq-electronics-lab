/**
 * Schematic connectivity extraction (CONTRACT §4).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 *
 * Exact rules:
 * - Two things connect iff they share an integer grid point:
 *   pin <-> pin, pin <-> wire vertex/endpoint, wire endpoint <-> wire vertex,
 *   or a wire endpoint lying on the interior of another wire's segment (T-junction).
 * - Two segments crossing without a shared vertex do NOT connect.
 * - LABEL parts with equal `name` join nets.
 * - GND pins all join net `'0'`.
 * - Net IDs: `'0'` for ground, LABEL name if present, else `N001`, `N002`...
 *   assigned deterministically (sorted by smallest pin key).
 */

import { catalog } from '../catalog/catalog.js';
import { pinWorldPos } from './doc.js';

class DisjointSet {
  constructor(n) {
    this.parent = new Int32Array(n);
    this.rank = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) this.parent[i] = i;
  }

  find(x) {
    let r = x;
    while (this.parent[r] !== r) r = this.parent[r];
    let cur = x;
    while (cur !== r) {
      const nxt = this.parent[cur];
      this.parent[cur] = r;
      cur = nxt;
    }
    return r;
  }

  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return ra;
    if (this.rank[ra] < this.rank[rb]) {
      this.parent[ra] = rb;
      return rb;
    }
    if (this.rank[ra] > this.rank[rb]) {
      this.parent[rb] = ra;
      return ra;
    }
    this.parent[rb] = ra;
    this.rank[ra] += 1;
    return ra;
  }
}

function ptKey(x, y) {
  return `${x},${y}`;
}

/**
 * Compute electrical connectivity for a .barq document.
 * @param {object} doc
 * @returns {{
 *   nets: Array<{id:string, name?:string, pins:Array<{part:string, pin:string}>, wires:string[], junctions:Array<[number,number]>}>,
 *   pinNet: Record<string, string>,
 *   wireNet: Record<string, string>
 * }}
 */
export function connectivity(doc) {
  const parts = Array.isArray(doc?.parts) ? doc.parts : [];
  const wires = Array.isArray(doc?.wires) ? doc.wires : [];

  // Assign each pin and each wire a dense node index for Union-Find.
  const pinItems = []; // { unitIdx, partId, pinId, type, x, y, labelName? }
  const wireItems = []; // { unitIdx, wireId, points }

  let unitCount = 0;

  for (const p of parts) {
    const def = Object.prototype.hasOwnProperty.call(catalog, p.type) ? catalog[p.type] : null;
    if (!def) continue;
    for (const pinDef of def.pins) {
      const [wx, wy] = pinWorldPos(p, pinDef);
      pinItems.push({
        unitIdx: unitCount++,
        partId: p.id,
        pinId: pinDef.id,
        partType: p.type,
        x: wx,
        y: wy,
        labelName: p.type === 'LABEL' ? String(p.params?.name ?? '').trim() : null,
      });
    }
  }

  for (const w of wires) {
    const pts = Array.isArray(w.points) ? w.points : [];
    if (pts.length === 0) continue;
    wireItems.push({
      unitIdx: unitCount++,
      wireId: w.id,
      points: pts,
    });
  }

  if (unitCount === 0) {
    return { nets: [], pinNet: {}, wireNet: {} };
  }

  const dsu = new DisjointSet(unitCount);

  // 1. Spatial point hash: connect everything sharing an exact integer grid point
  //    (pin<->pin, pin<->wire vertex/endpoint, wire vertex<->wire vertex).
  //    Also track degree/incidence at each grid point for junction detection.
  const pointMap = new Map(); // key -> Array<{ unitIdx, kind:'pin'|'end'|'bend' }>
  const addPointEntry = (x, y, entry) => {
    const k = ptKey(x, y);
    let bucket = pointMap.get(k);
    if (!bucket) {
      bucket = [];
      pointMap.set(k, bucket);
    }
    bucket.push(entry);
  };

  for (const pi of pinItems) {
    addPointEntry(pi.x, pi.y, { unitIdx: pi.unitIdx, kind: 'pin', x: pi.x, y: pi.y });
  }

  // Segment spatial hashes for T-junction detection (horizontal by y, vertical by x)
  const horizByY = new Map(); // y -> Array<{ unitIdx, x1, x2 }>
  const vertByX = new Map();  // x -> Array<{ unitIdx, y1, y2 }>
  const wireEndpoints = [];   // Array<{ unitIdx, x, y }>

  for (const wi of wireItems) {
    const pts = wi.points;
    for (let i = 0; i < pts.length; i += 1) {
      const [x, y] = pts[i];
      const isEndpoint = i === 0 || i === pts.length - 1;
      addPointEntry(x, y, { unitIdx: wi.unitIdx, kind: isEndpoint ? 'end' : 'bend', x, y });
      if (isEndpoint) {
        wireEndpoints.push({ unitIdx: wi.unitIdx, x, y });
      }
      if (i > 0) {
        const [px, py] = pts[i - 1];
        if (py === y && px !== x) {
          const x1 = Math.min(px, x);
          const x2 = Math.max(px, x);
          let arr = horizByY.get(y);
          if (!arr) {
            arr = [];
            horizByY.set(y, arr);
          }
          arr.push({ unitIdx: wi.unitIdx, x1, x2 });
        } else if (px === x && py !== y) {
          const y1 = Math.min(py, y);
          const y2 = Math.max(py, y);
          let arr = vertByX.get(x);
          if (!arr) {
            arr = [];
            vertByX.set(x, arr);
          }
          arr.push({ unitIdx: wi.unitIdx, y1, y2 });
        }
      }
    }
  }

  const junctionPoints = new Map(); // key -> { x, y, unitIdx }

  // Union all items sharing the same grid point
  for (const [k, bucket] of pointMap.entries()) {
    const first = bucket[0];
    let wireIncidence = 0;
    let hasPin = false;
    for (let i = 0; i < bucket.length; i += 1) {
      const item = bucket[i];
      if (i > 0) dsu.union(first.unitIdx, item.unitIdx);
      if (item.kind === 'end') wireIncidence += 1;
      else if (item.kind === 'bend') wireIncidence += 2; // bend has two incident segments
      else if (item.kind === 'pin') hasPin = true;
    }
    // A junction dot appears where 3+ wire branches meet, or 2+ wire ends/bends + a pin?
    // Standard schematic rule: 3+ connected wire branches (or T-junction) gets a junction dot.
    // Specifically: >= 3 wire branches, OR (wireIncidence >= 2 && hasPin && bucket.filter(b => b.kind === 'end').length >= 2)
    if (wireIncidence >= 3 || (hasPin && wireIncidence >= 2 && bucket.filter((b) => b.kind !== 'pin').length >= 2)) {
      junctionPoints.set(k, { x: first.x, y: first.y, unitIdx: first.unitIdx });
    }
  }

  // 2. T-junctions: a wire endpoint lying strictly on the interior of another wire's segment.
  for (const ep of wireEndpoints) {
    const hSegs = horizByY.get(ep.y);
    if (hSegs) {
      for (const seg of hSegs) {
        if (seg.x1 < ep.x && ep.x < seg.x2) {
          dsu.union(ep.unitIdx, seg.unitIdx);
          const k = ptKey(ep.x, ep.y);
          if (!junctionPoints.has(k)) {
            junctionPoints.set(k, { x: ep.x, y: ep.y, unitIdx: ep.unitIdx });
          }
        }
      }
    }
    const vSegs = vertByX.get(ep.x);
    if (vSegs) {
      for (const seg of vSegs) {
        if (seg.y1 < ep.y && ep.y < seg.y2) {
          dsu.union(ep.unitIdx, seg.unitIdx);
          const k = ptKey(ep.x, ep.y);
          if (!junctionPoints.has(k)) {
            junctionPoints.set(k, { x: ep.x, y: ep.y, unitIdx: ep.unitIdx });
          }
        }
      }
    }
  }

  // 3. Join all GND pins together, and join LABEL pins with equal non-empty names.
  let firstGndUnit = -1;
  const labelGroups = new Map(); // name -> firstUnitIdx

  for (const pi of pinItems) {
    if (pi.partType === 'GND') {
      if (firstGndUnit === -1) firstGndUnit = pi.unitIdx;
      else dsu.union(firstGndUnit, pi.unitIdx);
    } else if (pi.partType === 'LABEL' && pi.labelName) {
      if (pi.labelName === '0') {
        if (firstGndUnit === -1) firstGndUnit = pi.unitIdx;
        else dsu.union(firstGndUnit, pi.unitIdx);
      } else {
        const prev = labelGroups.get(pi.labelName);
        if (prev === undefined) labelGroups.set(pi.labelName, pi.unitIdx);
        else dsu.union(prev, pi.unitIdx);
      }
    }
  }

  // 4. Collect connected components by DSU root
  const components = new Map(); // root -> { isGround, labelNames:Set, pins, wires, junctions }
  const getComp = (root) => {
    let comp = components.get(root);
    if (!comp) {
      comp = {
        isGround: false,
        labelNames: new Set(),
        pins: [],
        wires: [],
        junctions: [],
      };
      components.set(root, comp);
    }
    return comp;
  };

  for (const pi of pinItems) {
    const root = dsu.find(pi.unitIdx);
    const comp = getComp(root);
    if (pi.partType === 'GND') comp.isGround = true;
    if (pi.partType === 'LABEL' && pi.labelName) {
      if (pi.labelName === '0') comp.isGround = true;
      else comp.labelNames.add(pi.labelName);
    }
    comp.pins.push({ part: pi.partId, pin: pi.pinId, key: `${pi.partId}.${pi.pinId}` });
  }

  for (const wi of wireItems) {
    const root = dsu.find(wi.unitIdx);
    const comp = getComp(root);
    comp.wires.push(wi.wireId);
  }

  for (const jp of junctionPoints.values()) {
    const root = dsu.find(jp.unitIdx);
    const comp = getComp(root);
    comp.junctions.push([jp.x, jp.y]);
  }

  // 5. Assign deterministic net IDs
  const usedNames = new Set();
  const unnamed = [];
  const named = [];

  for (const comp of components.values()) {
    comp.pins.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    comp.wires.sort();
    comp.junctions.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));

    if (comp.isGround) {
      comp.id = '0';
      if (comp.labelNames.size > 0) {
        comp.name = [...comp.labelNames].sort()[0];
      }
      usedNames.add('0');
      named.push(comp);
    } else if (comp.labelNames.size > 0) {
      const sortedLabels = [...comp.labelNames].sort();
      // Pick first non-colliding label, or deterministic first
      const primary = sortedLabels[0];
      comp.id = primary;
      comp.name = primary;
      usedNames.add(primary);
      named.push(comp);
    } else {
      const sortKey = comp.pins.length > 0
        ? `0:${comp.pins[0].key}`
        : `1:${comp.wires[0] ?? ''}`;
      unnamed.push({ comp, sortKey });
    }
  }

  unnamed.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));

  let autoCounter = 1;
  for (const { comp } of unnamed) {
    let candidate;
    do {
      candidate = `N${String(autoCounter).padStart(3, '0')}`;
      autoCounter += 1;
    } while (usedNames.has(candidate));
    usedNames.add(candidate);
    comp.id = candidate;
    named.push(comp);
  }

  // Sort final nets list: '0' first, then sorted by id
  named.sort((a, b) => {
    if (a.id === '0') return -1;
    if (b.id === '0') return 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const pinNet = {};
  const wireNet = {};
  const nets = named.map((comp) => {
    const cleanPins = comp.pins.map(({ part, pin, key }) => {
      pinNet[key] = comp.id;
      return { part, pin };
    });
    for (const wid of comp.wires) {
      wireNet[wid] = comp.id;
    }
    const out = {
      id: comp.id,
      pins: cleanPins,
      wires: comp.wires,
      junctions: comp.junctions,
    };
    if (comp.name !== undefined) {
      out.name = comp.name;
    }
    return out;
  });

  return { nets, pinNet, wireNet };
}
