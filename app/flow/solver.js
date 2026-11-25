/**
 * Net wire-graph current-distribution solver & fallback connectivity for BARQ Flow.
 *
 * Given per-pin currents (SPICE convention: positive INTO the part pin) and wire
 * geometry per net, solves KCL on each net's wire graph:
 *   - Trees: exact O(V) post-order subtree summation.
 *   - Cycles: exact least-norm solution via pre-factored Cholesky (LDL^T / LL^T)
 *     of the reduced weighted graph Laplacian (Jacobi-CG fallback for very large nets).
 *
 * Pure ES module (Node 22 compatible, zero DOM).
 */

const TWO_PIN_BRIDGE_TYPES = new Set([
  'R', 'C', 'CPOL', 'L', 'D', 'ZD', 'LED', 'SW', 'PB', 'LAMP',
  'AMMETER', 'VDC', 'BAT', 'VSIN', 'VPULSE', 'VPWL', 'FGEN', 'IDC',
]);

const PORTAL_TYPES = new Set(['GND', 'LABEL']);

const DIGITAL_DRIVER_PINS = new Set([
  'CLOCK.y', 'LOGICIN.y', 'NOT.y', 'BUF.y',
  'AND.y', 'OR.y', 'NAND.y', 'NOR.y', 'XOR.y', 'XNOR.y',
  'DFF.q', 'DFF.qn', 'JKFF.q', 'JKFF.qn',
  'COUNTER4.q0', 'COUNTER4.q1', 'COUNTER4.q2', 'COUNTER4.q3',
  'DAC4.out', 'DAC4.y',
]);

/**
 * Quantized spatial key for grid/sub-grid vertex deduplication.
 * @param {number} x
 * @param {number} y
 * @returns {string}
 */
export function coordKey(x, y) {
  return `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
}

/**
 * Compute world coordinates of a pin given part placement and local pin offset.
 * Screen coordinates are Y-down; rot is clockwise in degrees (0|90|180|270).
 * Mirror flips local X before rotation.
 * @param {{ x:number, y:number, rot?:number, mirror?:boolean }} part
 * @param {{ x:number, y:number }} pinDef
 * @returns {[number, number]}
 */
export function transformPinLocal(part, pinDef) {
  let lx = pinDef.x || 0;
  const ly = pinDef.y || 0;
  if (part.mirror) lx = -lx;
  const rot = ((part.rot || 0) % 360 + 360) % 360;
  let rx = lx;
  let ry = ly;
  if (rot === 90) {
    rx = -ly;
    ry = lx;
  } else if (rot === 180) {
    rx = -lx;
    ry = -ly;
  } else if (rot === 270) {
    rx = ly;
    ry = -lx;
  }
  return [(part.x || 0) + rx, (part.y || 0) + ry];
}

/**
 * Check if point Q lies on segment AB and return parameter t in [0, 1] if within eps.
 * @returns {number|null}
 */
export function pointOnSegmentParam(qx, qy, ax, ay, bx, by, eps = 1e-4) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return null;
  const t = ((qx - ax) * dx + (qy - ay) * dy) / len2;
  if (t < -eps || t > 1 + eps) return null;
  const px = ax + t * dx;
  const py = ay + t * dy;
  const dist2 = (qx - px) * (qx - px) + (qy - py) * (qy - py);
  if (dist2 > eps * eps) return null;
  return Math.max(0, Math.min(1, t));
}

/**
 * Fallback connectivity following CONTRACT §4 exactly:
 * Two things connect iff they share an integer grid point (pin-pin, pin-wire vertex/endpoint,
 * wire endpoint-wire vertex, or wire endpoint/pin lying on interior of another wire segment).
 * Crossings without shared vertex/endpoint do not connect. GND -> '0', LABEL -> name.
 *
 * @param {object} doc
 * @param {Function} getPinDefs (partType) => [{ id, x, y }]
 * @returns {{ wireNet: Record<string, string>, pinNet: Record<string, string>, partPins: Array }}
 */
export function computeFallbackConnectivity(doc, getPinDefs) {
  const wires = doc?.wires || [];
  const parts = doc?.parts || [];

  const partPins = [];
  for (const part of parts) {
    const defs = getPinDefs(part.type) || [];
    for (const p of defs) {
      const [wx, wy] = transformPinLocal(part, p);
      partPins.push({
        key: `${part.id}.${p.id}`,
        partId: part.id,
        partType: part.type,
        pinId: p.id,
        x: wx,
        y: wy,
        isPortal: PORTAL_TYPES.has(part.type),
        labelName: part.type === 'LABEL' ? (part.params?.name || part.params?.label || part.id) : null,
      });
    }
  }

  // Disjoint-set union over items: 0..wires.length-1 are wires,
  // wires.length..wires.length+partPins.length-1 are pins.
  const total = wires.length + partPins.length;
  const parent = new Int32Array(total);
  for (let i = 0; i < total; i++) parent[i] = i;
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

  // Map coordinate key -> first item index touching that point (for shared vertices/pins)
  const ptOwner = new Map();
  const touchPoint = (x, y, itemIdx) => {
    const k = coordKey(x, y);
    const prev = ptOwner.get(k);
    if (prev === undefined) ptOwner.set(k, itemIdx);
    else union(prev, itemIdx);
  };

  const wireEndpoints = [];
  for (let wi = 0; wi < wires.length; wi++) {
    const pts = wires[wi].points || [];
    for (let pi = 0; pi < pts.length; pi++) {
      touchPoint(pts[pi][0], pts[pi][1], wi);
    }
    if (pts.length >= 1) {
      wireEndpoints.push({ x: pts[0][0], y: pts[0][1], item: wi });
      if (pts.length > 1) {
        const last = pts[pts.length - 1];
        wireEndpoints.push({ x: last[0], y: last[1], item: wi });
      }
    }
  }

  for (let pi = 0; pi < partPins.length; pi++) {
    const pin = partPins[pi];
    touchPoint(pin.x, pin.y, wires.length + pi);
  }

  // T-junction checks: wire endpoints and pins landing on interior of any wire segment
  const candidates = [
    ...wireEndpoints,
    ...partPins.map((p, idx) => ({ x: p.x, y: p.y, item: wires.length + idx })),
  ];
  for (let wi = 0; wi < wires.length; wi++) {
    const pts = wires[wi].points || [];
    for (let si = 0; si < pts.length - 1; si++) {
      const ax = pts[si][0], ay = pts[si][1];
      const bx = pts[si + 1][0], by = pts[si + 1][1];
      for (const q of candidates) {
        if (q.item === wi) continue;
        const t = pointOnSegmentParam(q.x, q.y, ax, ay, bx, by);
        if (t !== null && t > 1e-4 && t < 1 - 1e-4) {
          union(wi, q.item);
        }
      }
    }
  }

  // Merge GND pins together and equal LABEL pins together
  let firstGnd = -1;
  const labelGroups = new Map();
  for (let pi = 0; pi < partPins.length; pi++) {
    const pin = partPins[pi];
    const item = wires.length + pi;
    if (pin.partType === 'GND') {
      if (firstGnd < 0) firstGnd = item;
      else union(firstGnd, item);
    } else if (pin.partType === 'LABEL' && pin.labelName) {
      const prev = labelGroups.get(pin.labelName);
      if (prev === undefined) labelGroups.set(pin.labelName, item);
      else union(prev, item);
    }
  }

  // Assign deterministic net names matching CONTRACT §4
  const groups = new Map();
  for (let i = 0; i < total; i++) {
    const r = find(i);
    let g = groups.get(r);
    if (!g) {
      g = { isGnd: false, labels: [], pinKeys: [], wires: [], pins: [] };
      groups.set(r, g);
    }
    if (i < wires.length) {
      g.wires.push(wires[i]);
    } else {
      const pin = partPins[i - wires.length];
      g.pins.push(pin);
      g.pinKeys.push(pin.key);
      if (pin.partType === 'GND') g.isGnd = true;
      if (pin.partType === 'LABEL' && pin.labelName) g.labels.push(pin.labelName);
    }
  }

  const unnamed = [];
  const rootToNet = new Map();
  for (const [r, g] of groups) {
    if (g.isGnd) {
      rootToNet.set(r, '0');
    } else if (g.labels.length > 0) {
      g.labels.sort();
      rootToNet.set(r, g.labels[0]);
    } else {
      g.pinKeys.sort();
      const sortKey = g.pinKeys[0] || `~${g.wires[0]?.id || r}`;
      unnamed.push({ r, sortKey });
    }
  }
  unnamed.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  let seq = 1;
  for (const item of unnamed) {
    rootToNet.set(item.r, `N${String(seq++).padStart(3, '0')}`);
  }

  const wireNet = {};
  for (let wi = 0; wi < wires.length; wi++) {
    const wid = wires[wi].id || `w${wi}`;
    wireNet[wid] = rootToNet.get(find(wi));
  }
  const pinNet = {};
  for (let pi = 0; pi < partPins.length; pi++) {
    const net = rootToNet.get(find(wires.length + pi));
    partPins[pi].net = net;
    pinNet[partPins[pi].key] = net;
  }

  return { wireNet, pinNet, partPins };
}

/**
 * In-place dense Cholesky factorization L * L^T = A for m x m SPD matrix.
 * Returns flat Float64Array lower-triangular L (row-major), or null if singular.
 */
function factorCholesky(A, m) {
  const L = new Float64Array(m * m);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i * m + j];
      for (let k = 0; k < j; k++) {
        sum -= L[i * m + k] * L[j * m + k];
      }
      if (i === j) {
        if (sum <= 1e-14) return null;
        L[i * m + j] = Math.sqrt(sum);
      } else {
        L[i * m + j] = sum / L[j * m + j];
      }
    }
  }
  return L;
}

/** Solve (L * L^T) * x = b in-place into x (length m). */
function solveCholesky(L, b, m, x) {
  for (let i = 0; i < m; i++) {
    let sum = b[i];
    for (let k = 0; k < i; k++) sum -= L[i * m + k] * x[k];
    x[i] = sum / L[i * m + i];
  }
  for (let i = m - 1; i >= 0; i--) {
    let sum = x[i];
    for (let k = i + 1; k < m; k++) sum -= L[k * m + i] * x[k];
    x[i] = sum / L[i * m + i];
  }
}

/**
 * Jacobi-preconditioned Conjugate Gradient for very large cyclic graphs (m > 220).
 */
function solveConjugateGradient(adj, diagInv, rootIdx, b, nV, phiOut) {
  phiOut.fill(0);
  const r = new Float64Array(nV);
  const z = new Float64Array(nV);
  const p = new Float64Array(nV);
  const Ap = new Float64Array(nV);

  let rz = 0;
  for (let i = 0; i < nV; i++) {
    if (i === rootIdx) continue;
    r[i] = b[i];
    z[i] = diagInv[i] * r[i];
    p[i] = z[i];
    rz += r[i] * z[i];
  }
  if (rz < 1e-24) return;

  const maxIter = Math.min(nV * 2, 600);
  for (let iter = 0; iter < maxIter; iter++) {
    let pAp = 0;
    for (let i = 0; i < nV; i++) {
      if (i === rootIdx) {
        Ap[i] = 0;
        continue;
      }
      let sum = 0;
      let selfW = 0;
      const list = adj[i];
      for (let k = 0; k < list.length; k++) {
        const nb = list[k];
        selfW += nb.w;
        sum -= nb.w * p[nb.to];
      }
      Ap[i] = selfW * p[i] + sum;
      pAp += p[i] * Ap[i];
    }
    if (pAp <= 1e-24) break;
    const alpha = rz / pAp;
    let rzNew = 0;
    for (let i = 0; i < nV; i++) {
      if (i === rootIdx) continue;
      phiOut[i] += alpha * p[i];
      r[i] -= alpha * Ap[i];
      z[i] = diagInv[i] * r[i];
      rzNew += r[i] * z[i];
    }
    if (rzNew < 1e-20) break;
    const beta = rzNew / rz;
    for (let i = 0; i < nV; i++) {
      if (i === rootIdx) continue;
      p[i] = z[i] + beta * p[i];
    }
    rz = rzNew;
  }
}

/**
 * Build pre-compiled net wire graphs for fast per-frame current solving.
 *
 * @param {Array<{ wireId?:string, id?:string, net:string, points:number[][] }>} wires
 * @param {Array<{ key:string, partId?:string, pinId?:string, x:number, y:number, net:string, isPortal?:boolean }>} pins
 * @param {{ weighting?: 'length'|'unit', activePinKeys?: Set<string>|null }} [options]
 * @returns {object} compiledGraphs
 */
export function buildNetGraphs(wires = [], pins = [], options = {}) {
  const weighting = options.weighting === 'unit' ? 'unit' : 'length';
  const activePinKeys = options.activePinKeys || null;

  // Group wires & pins by net id
  const byNet = new Map();
  const ensureNet = (netId) => {
    let entry = byNet.get(netId);
    if (!entry) {
      entry = { netId, wires: [], pins: [] };
      byNet.set(netId, entry);
    }
    return entry;
  };

  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    const netId = w.net || 'N000';
    ensureNet(netId).wires.push(w);
  }
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    const netId = p.net || 'N000';
    ensureNet(netId).pins.push(p);
  }

  const netGraphs = [];
  const allEdges = [];

  for (const [netId, data] of byNet) {
    // 1. Collect split candidates (wire endpoints + wire vertices + pins on this net)
    const splitPoints = [];
    const rawSegs = [];

    for (const w of data.wires) {
      const wid = w.wireId || w.id || 'w';
      const pts = w.points || [];
      for (let i = 0; i < pts.length; i++) {
        splitPoints.push([pts[i][0], pts[i][1]]);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0], ay = pts[i][1];
        const bx = pts[i + 1][0], by = pts[i + 1][1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len > 1e-6) {
          rawSegs.push({ wireId: wid, segIdx: i, ax, ay, bx, by, len });
        }
      }
    }

    for (const p of data.pins) {
      splitPoints.push([p.x, p.y]);
    }

    // 2. Deduplicate vertices & split segments at interior vertices/endpoints/pins
    const vertMap = new Map(); // coordKey -> vertex index
    const vertices = []; // { key, x, y, pins: [], portalCount: number, monitoredCount: number }
    const getVert = (x, y) => {
      const k = coordKey(x, y);
      let idx = vertMap.get(k);
      if (idx === undefined) {
        idx = vertices.length;
        vertMap.set(k, idx);
        vertices.push({
          idx,
          key: k,
          x,
          y,
          pins: [],
          portalPins: [],
          driverPins: [],
          monitoredPins: [],
        });
      }
      return idx;
    };

    for (const p of data.pins) {
      const vi = getVert(p.x, p.y);
      const isPortal = Boolean(p.isPortal) || (activePinKeys ? !activePinKeys.has(p.key) : false);
      const isDriver = !isPortal && DIGITAL_DRIVER_PINS.has(`${p.partType}.${p.pinId}`);
      const rec = { key: p.key, partId: p.partId, pinId: p.pinId, isPortal, isDriver };
      vertices[vi].pins.push(rec);
      if (isPortal) vertices[vi].portalPins.push(rec);
      else if (isDriver) {
        vertices[vi].driverPins.push(rec);
        vertices[vi].monitoredPins.push(rec);
      } else {
        vertices[vi].monitoredPins.push(rec);
      }
    }

    const netEdges = [];
    for (const seg of rawSegs) {
      const ts = [0, 1];
      for (let k = 0; k < splitPoints.length; k++) {
        const q = splitPoints[k];
        const t = pointOnSegmentParam(q[0], q[1], seg.ax, seg.ay, seg.bx, seg.by);
        if (t !== null && t > 1e-4 && t < 1 - 1e-4) {
          ts.push(t);
        }
      }
      ts.sort((a, b) => a - b);
      const uniqueTs = [ts[0]];
      for (let i = 1; i < ts.length; i++) {
        if (ts[i] - uniqueTs[uniqueTs.length - 1] > 1e-5) {
          uniqueTs.push(ts[i]);
        }
      }
      for (let i = 0; i < uniqueTs.length - 1; i++) {
        const t0 = uniqueTs[i];
        const t1 = uniqueTs[i + 1];
        const x0 = seg.ax + (seg.bx - seg.ax) * t0;
        const y0 = seg.ay + (seg.by - seg.ay) * t0;
        const x1 = seg.ax + (seg.bx - seg.ax) * t1;
        const y1 = seg.ay + (seg.by - seg.ay) * t1;
        const u = getVert(x0, y0);
        const v = getVert(x1, y1);
        if (u === v) continue;
        const len = Math.hypot(x1 - x0, y1 - y0);
        if (len <= 1e-6) continue;
        const globalIdx = allEdges.length;
        const edge = {
          globalIdx,
          localIdx: netEdges.length,
          netId,
          wireId: seg.wireId,
          segIdx: seg.segIdx,
          u,
          v,
          uKey: vertices[u].key,
          vKey: vertices[v].key,
          x0,
          y0,
          x1,
          y1,
          len,
          w: weighting === 'unit' ? 1.0 : 1.0 / Math.max(len, 1e-4),
        };
        netEdges.push(edge);
        allEdges.push(edge);
      }
    }

    // 3. Build adjacency & connected components
    const nV = vertices.length;
    const adj = Array.from({ length: nV }, () => []);
    for (const e of netEdges) {
      adj[e.u].push({ to: e.v, edge: e, dir: 1, w: e.w });
      adj[e.v].push({ to: e.u, edge: e, dir: -1, w: e.w });
    }

    const visited = new Uint8Array(nV);
    const components = [];
    for (let start = 0; start < nV; start++) {
      if (visited[start]) continue;
      const verts = [];
      const edgeSet = new Set();
      const queue = [start];
      visited[start] = 1;
      for (let qi = 0; qi < queue.length; qi++) {
        const cur = queue[qi];
        verts.push(cur);
        for (const nb of adj[cur]) {
          edgeSet.add(nb.edge);
          if (!visited[nb.to]) {
            visited[nb.to] = 1;
            queue.push(nb.to);
          }
        }
      }
      const compEdges = Array.from(edgeSet);
      const portalVerts = [];
      const driverVerts = [];
      const monitoredVerts = [];
      for (const vi of verts) {
        if (vertices[vi].portalPins.length > 0) portalVerts.push(vi);
        if (vertices[vi].driverPins.length > 0) driverVerts.push(vi);
        if (vertices[vi].monitoredPins.length > 0) monitoredVerts.push(vi);
      }

      if (compEdges.length === 0) {
        components.push({ kind: 'point', verts, edges: compEdges, portalVerts, driverVerts, monitoredVerts });
        continue;
      }

      if (compEdges.length === verts.length - 1) {
        // Tree: compile exact O(V) post-order traversal
        // Pick a leaf if possible for cleanliness
        let root = verts[0];
        for (const vi of verts) {
          if (adj[vi].length === 1) {
            root = vi;
            break;
          }
        }
        const order = [];
        const parent = new Int32Array(nV).fill(-1);
        const parentEdge = new Int32Array(nV).fill(-1);
        const parentSign = new Int8Array(nV);
        const seen = new Uint8Array(nV);
        const bfs = [root];
        seen[root] = 1;
        for (let qi = 0; qi < bfs.length; qi++) {
          const cur = bfs[qi];
          order.push(cur);
          for (const nb of adj[cur]) {
            if (!seen[nb.to]) {
              seen[nb.to] = 1;
              parent[nb.to] = cur;
              parentEdge[nb.to] = nb.edge.globalIdx;
              // nb.dir === 1 means edge is cur -> nb.to, so flow from nb.to -> cur is -edge
              parentSign[nb.to] = -nb.dir;
              bfs.push(nb.to);
            }
          }
        }
        components.push({
          kind: 'tree',
          verts,
          edges: compEdges,
          portalVerts,
          driverVerts,
          monitoredVerts,
          order,
          parent,
          parentEdge,
          parentSign,
        });
      } else {
        // Cycles: compile least-norm weighted Laplacian solver
        const root = verts[0];
        const reducedVerts = [];
        const localMap = new Int32Array(nV).fill(-1);
        for (const vi of verts) {
          if (vi === root) continue;
          localMap[vi] = reducedVerts.length;
          reducedVerts.push(vi);
        }
        const m = reducedVerts.length;
        let cholesky = null;
        let diagInv = null;

        if (m > 0 && m <= 220) {
          const A = new Float64Array(m * m);
          for (const e of compEdges) {
            const li = localMap[e.u];
            const lj = localMap[e.v];
            if (li >= 0) A[li * m + li] += e.w;
            if (lj >= 0) A[lj * m + lj] += e.w;
            if (li >= 0 && lj >= 0) {
              A[li * m + lj] -= e.w;
              A[lj * m + li] -= e.w;
            }
          }
          cholesky = factorCholesky(A, m);
        }

        if (!cholesky && m > 0) {
          diagInv = new Float64Array(nV);
          for (const vi of verts) {
            let sumW = 0;
            for (const nb of adj[vi]) sumW += nb.w;
            diagInv[vi] = sumW > 1e-12 ? 1 / sumW : 0;
          }
        }

        components.push({
          kind: 'cycle',
          verts,
          edges: compEdges,
          portalVerts,
          driverVerts,
          monitoredVerts,
          root,
          reducedVerts,
          localMap,
          cholesky,
          diagInv,
          adj,
        });
      }
    }

    netGraphs.push({
      netId,
      vertices,
      edges: netEdges,
      adj,
      components,
    });
  }

  // Reusable scratch buffers sized to max vertex count across nets
  let maxV = 1;
  for (const ng of netGraphs) {
    if (ng.vertices.length > maxV) maxV = ng.vertices.length;
  }

  return {
    weighting,
    netGraphs,
    edges: allEdges,
    edgeCurrents: new Float64Array(allEdges.length),
    _scratch: {
      b: new Float64Array(maxV),
      flow: new Float64Array(maxV),
      phi: new Float64Array(maxV),
      rhs: new Float64Array(maxV),
      sol: new Float64Array(maxV),
    },
  };
}

/**
 * Solve per-segment currents on compiled net graphs.
 *
 * @param {object} compiled Output of buildNetGraphs
 * @param {Record<string, number> | ((pinKey:string) => number)} pinCurrents
 *   Currents flowing INTO each part pin (SPICE convention).
 * @returns {{ edgeCurrents: Float64Array, junctions: Array }}
 */
export function solveNetCurrents(compiled, pinCurrents) {
  const { netGraphs, edgeCurrents, _scratch } = compiled;
  edgeCurrents.fill(0);
  const readRaw = typeof pinCurrents === 'function'
    ? pinCurrents
    : (k) => (pinCurrents && k in pinCurrents ? pinCurrents[k] : 0);
  const readI = (k) => {
    const val = readRaw(k);
    return Number.isFinite(val) ? val : 0;
  };

  const { b, flow, phi, rhs, sol } = _scratch;
  const junctions = [];

  for (let ni = 0; ni < netGraphs.length; ni++) {
    const ng = netGraphs[ni];
    const verts = ng.vertices;
    const nV = verts.length;
    if (nV === 0) continue;

    // Injection INTO wire graph at vertex v = - sum(pinI into pins at v)
    // Addendum A1: GND and LABEL pins get NaN = free terminal absorbing net imbalance.
    const freeTermVerts = new Uint8Array(nV);
    for (let vi = 0; vi < nV; vi++) {
      let inj = 0;
      const mPins = verts[vi].monitoredPins;
      for (let pi = 0; pi < mPins.length; pi++) {
        const raw = readRaw(mPins[pi].key);
        if (!Number.isFinite(raw)) freeTermVerts[vi] = 1;
        else inj -= raw;
      }
      const pPins = verts[vi].portalPins;
      for (let pi = 0; pi < pPins.length; pi++) {
        freeTermVerts[vi] = 1;
        inj -= readI(pPins[pi].key);
      }
      b[vi] = inj;
    }

    for (let ci = 0; ci < ng.components.length; ci++) {
      const comp = ng.components[ci];
      if (comp.edges.length === 0) continue;

      // Collect free terminals (portal pins or NaN pinI) inside this component
      const freeList = [];
      for (let k = 0; k < comp.verts.length; k++) {
        const vi = comp.verts[k];
        if (freeTermVerts[vi]) freeList.push(vi);
      }

      // Balance residual KCL deficit across free terminals first (GND / LABEL / NaN),
      // then zero-current digital drivers on mixed-signal nets, then monitored pins, else all vertices.
      let sumB = 0;
      for (let k = 0; k < comp.verts.length; k++) {
        sumB += b[comp.verts[k]];
      }
      if (Math.abs(sumB) > 1e-13) {
        let targets = freeList;
        if (targets.length === 0 && comp.driverVerts?.length > 0) {
          const idleDrivers = [];
          for (let k = 0; k < comp.driverVerts.length; k++) {
            const dvi = comp.driverVerts[k];
            if (Math.abs(b[dvi]) < 1e-12) idleDrivers.push(dvi);
          }
          if (idleDrivers.length > 0) targets = idleDrivers;
        }
        if (targets.length === 0) {
          targets = comp.monitoredVerts.length > 0 ? comp.monitoredVerts : comp.verts;
        }
        const corr = sumB / targets.length;
        for (let k = 0; k < targets.length; k++) {
          b[targets[k]] -= corr;
        }
      }

      if (comp.kind === 'tree') {
        const { order, parent, parentEdge, parentSign } = comp;
        for (let k = 0; k < comp.verts.length; k++) {
          const vi = comp.verts[k];
          flow[vi] = b[vi];
        }
        for (let k = order.length - 1; k >= 1; k--) {
          const v = order[k];
          const f = flow[v];
          edgeCurrents[parentEdge[v]] = (f * parentSign[v]) || 0;
          flow[parent[v]] += f;
        }
      } else if (comp.kind === 'cycle') {
        const { reducedVerts, localMap, cholesky, diagInv, root, adj, edges } = comp;
        const m = reducedVerts.length;
        for (let k = 0; k < comp.verts.length; k++) phi[comp.verts[k]] = 0;

        if (cholesky && m > 0) {
          for (let li = 0; li < m; li++) {
            rhs[li] = b[reducedVerts[li]];
          }
          solveCholesky(cholesky, rhs, m, sol);
          for (let li = 0; li < m; li++) {
            phi[reducedVerts[li]] = sol[li];
          }
        } else if (diagInv && m > 0) {
          solveConjugateGradient(adj, diagInv, root, b, nV, phi);
        }

        for (let ei = 0; ei < edges.length; ei++) {
          const e = edges[ei];
          edgeCurrents[e.globalIdx] = (e.w * (phi[e.u] - phi[e.v])) || 0;
        }
      }
    }

    // Detect active junction pulse nodes (degree >= 3, or >= 2 wire edges + pin split, with flow)
    for (let vi = 0; vi < nV; vi++) {
      const nbs = ng.adj[vi];
      if (nbs.length < 3 && !(nbs.length >= 2 && verts[vi].pins.length > 0)) continue;
      let activeBranches = 0;
      let totalIn = 0;
      for (let k = 0; k < nbs.length; k++) {
        const absI = Math.abs(edgeCurrents[nbs[k].edge.globalIdx]);
        if (absI > 1e-7) {
          activeBranches++;
          totalIn += absI;
        }
      }
      if (activeBranches >= 3 || (activeBranches >= 2 && Math.abs(b[vi]) > 1e-7)) {
        junctions.push({
          x: verts[vi].x,
          y: verts[vi].y,
          netId: ng.netId,
          current: 0.5 * totalIn + 0.5 * Math.abs(b[vi]),
        });
      }
    }
  }

  return { edgeCurrents, junctions };
}

/**
 * Build unified comet flow edges combining wire edges and 2-pin/3-pin part traversal bridges
 * so comets glide seamlessly across bends, T-junctions, and through passive/source parts.
 *
 * @param {object} compiled Output of buildNetGraphs
 * @param {Array} parts Doc parts
 * @param {Map<string, [number, number]>} pinWorldMap Map of "partId.pinId" -> [x, y]
 * @returns {{ wireEdges: Array, partBridges: Array }}
 */
export function buildPartBridges(parts = [], pinWorldMap) {
  const partBridges = [];
  for (const part of parts) {
    if (TWO_PIN_BRIDGE_TYPES.has(part.type)) {
      const p0 = findTwoPinIds(part.type);
      const c0 = pinWorldMap.get(`${part.id}.${p0[0]}`);
      const c1 = pinWorldMap.get(`${part.id}.${p0[1]}`);
      if (!c0 || !c1) continue;
      const len = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
      if (len < 1e-5) continue;
      partBridges.push({
        partId: part.id,
        partType: part.type,
        pinA: `${part.id}.${p0[0]}`,
        pinB: `${part.id}.${p0[1]}`,
        x0: c0[0],
        y0: c0[1],
        x1: c1[0],
        y1: c1[1],
        uKey: coordKey(c0[0], c0[1]),
        vKey: coordKey(c1[0], c1[1]),
        len,
        isPart: true,
      });
    } else if (part.type === 'POT') {
      const ca = pinWorldMap.get(`${part.id}.a`);
      const cw = pinWorldMap.get(`${part.id}.w`);
      const cb = pinWorldMap.get(`${part.id}.b`);
      if (ca && cw) {
        const len = Math.hypot(cw[0] - ca[0], cw[1] - ca[1]);
        if (len > 1e-5) {
          partBridges.push({
            partId: part.id, partType: 'POT',
            pinA: `${part.id}.a`, pinB: `${part.id}.w`, singlePin: `${part.id}.a`,
            x0: ca[0], y0: ca[1], x1: cw[0], y1: cw[1],
            uKey: coordKey(ca[0], ca[1]), vKey: coordKey(cw[0], cw[1]),
            len, isPart: true,
          });
        }
      }
      if (cw && cb) {
        const len = Math.hypot(cb[0] - cw[0], cb[1] - cw[1]);
        if (len > 1e-5) {
          partBridges.push({
            partId: part.id, partType: 'POT',
            pinA: `${part.id}.w`, pinB: `${part.id}.b`, singlePin: `${part.id}.b`, invertSingle: true,
            x0: cw[0], y0: cw[1], x1: cb[0], y1: cb[1],
            uKey: coordKey(cw[0], cw[1]), vKey: coordKey(cb[0], cb[1]),
            len, isPart: true,
          });
        }
      }
    } else if (part.type === 'SPDT') {
      const cc = pinWorldMap.get(`${part.id}.c`);
      const ca = pinWorldMap.get(`${part.id}.a`);
      const cb = pinWorldMap.get(`${part.id}.b`);
      if (cc && ca) {
        const len = Math.hypot(ca[0] - cc[0], ca[1] - cc[1]);
        if (len > 1e-5) {
          partBridges.push({
            partId: part.id, partType: 'SPDT',
            pinA: `${part.id}.c`, pinB: `${part.id}.a`, singlePin: `${part.id}.a`, invertSingle: true,
            x0: cc[0], y0: cc[1], x1: ca[0], y1: ca[1],
            uKey: coordKey(cc[0], cc[1]), vKey: coordKey(ca[0], ca[1]),
            len, isPart: true,
          });
        }
      }
      if (cc && cb) {
        const len = Math.hypot(cb[0] - cc[0], cb[1] - cc[1]);
        if (len > 1e-5) {
          partBridges.push({
            partId: part.id, partType: 'SPDT',
            pinA: `${part.id}.c`, pinB: `${part.id}.b`, singlePin: `${part.id}.b`, invertSingle: true,
            x0: cc[0], y0: cc[1], x1: cb[0], y1: cb[1],
            uKey: coordKey(cc[0], cc[1]), vKey: coordKey(cb[0], cb[1]),
            len, isPart: true,
          });
        }
      }
    }
  }
  return partBridges;
}

function findTwoPinIds(type) {
  switch (type) {
    case 'CPOL':
    case 'VDC':
    case 'BAT':
    case 'IDC':
    case 'VSIN':
    case 'VPULSE':
    case 'VPWL':
    case 'FGEN':
      return ['p', 'n'];
    case 'D':
    case 'ZD':
    case 'LED':
      return ['a', 'k'];
    default:
      return ['a', 'b'];
  }
}
