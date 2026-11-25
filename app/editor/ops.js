/**
 * Pure schematic editing operation builders (never mutating `doc` directly;
 * every edit produces CONTRACT §4 ops for `app.history.apply`).
 */

import {
  allPinsWorld,
  buildObstacles,
  insertVertexOnWire,
  normalizeRot,
  orthogonalSimplify,
  rubberBandWire,
  snapToGrid,
  spliceInlineSegment,
  transformLocalPoint,
} from './geometry.js';

function allocateBatchId(usedIds, catalog, kindOrType) {
  let prefix = 'X';
  if (kindOrType === 'wire') {
    prefix = 'w';
  } else {
    const def = catalog?.part?.(kindOrType) ?? catalog?.[kindOrType];
    prefix = def?.prefix || String(kindOrType || 'X');
  }
  let n = 1;
  while (usedIds.has(`${prefix}${n}`)) n++;
  const id = `${prefix}${n}`;
  usedIds.add(id);
  return id;
}

function collectUsedIds(doc) {
  const used = new Set();
  for (const p of doc?.parts ?? []) if (p?.id) used.add(p.id);
  for (const w of doc?.wires ?? []) if (w?.id) used.add(w.id);
  for (const pr of doc?.probes ?? []) if (pr?.id) used.add(pr.id);
  return used;
}

/**
 * Append connect-on-drop wire-splitting / vertex-insertion ops when `newParts`
 * drop onto existing wires in `wires`.
 */
function buildConnectOnDropWireOps(wires, newParts, catalog, usedIds) {
  const ops = [];
  const modifiedWirePoints = new Map(); // wireId -> current points
  const deletedWires = new Set();

  const getPoints = (w) => modifiedWirePoints.get(w.id) ?? w.points;

  for (const part of newParts) {
    const def = catalog?.part?.(part.type) ?? catalog?.[part.type];
    if (!def?.pins?.length) continue;
    const pins = allPinsWorld(part, def);

    // Special convenience: if a 2-pin part drops inline onto a single straight wire
    // segment that spans both pins, splice out the segment between the two pins!
    if (pins.length === 2) {
      const pA = [pins[0].x, pins[0].y];
      const pB = [pins[1].x, pins[1].y];
      let spliced = false;
      for (const w of wires) {
        if (deletedWires.has(w.id)) continue;
        const pts = getPoints(w);
        const res = spliceInlineSegment(pts, pA, pB);
        if (res) {
          deletedWires.add(w.id);
          if (res.head.length >= 2) {
            modifiedWirePoints.set(w.id, res.head);
            ops.push({ op: 'set', id: w.id, path: 'points', value: res.head });
          } else {
            ops.push({ op: 'remove', id: w.id });
          }
          if (res.tail.length >= 2) {
            const newId = allocateBatchId(usedIds, catalog, 'wire');
            ops.push({ op: 'add', item: { id: newId, points: res.tail } });
          }
          spliced = true;
          break;
        }
      }
      if (spliced) continue;
    }

    // Otherwise, insert vertex on any wire segment touched strictly in its interior by a pin
    for (const pin of pins) {
      for (const w of wires) {
        if (deletedWires.has(w.id)) continue;
        const pts = getPoints(w);
        const updated = insertVertexOnWire(pts, pin.x, pin.y);
        if (updated) {
          modifiedWirePoints.set(w.id, updated);
        }
      }
    }
  }

  for (const [wireId, pts] of modifiedWirePoints) {
    if (!deletedWires.has(wireId)) {
      ops.push({ op: 'set', id: wireId, path: 'points', value: pts });
    }
  }

  return ops;
}

/**
 * Build ops to place a new part at `(x, y)` with automatic connect-on-drop.
 */
export function buildPlacePartOps(doc, catalog, type, x, y, opts = {}) {
  const def = catalog?.part?.(type) ?? catalog?.[type];
  if (!def) return null;
  const [sx, sy] = snapToGrid(x, y);
  const usedIds = collectUsedIds(doc);
  const id = allocateBatchId(usedIds, catalog, type);

  const params = {};
  for (const spec of def.params ?? []) {
    params[spec.key] = structuredClone(spec.default);
  }
  if (opts.params) Object.assign(params, opts.params);

  const item = {
    id,
    type,
    x: sx,
    y: sy,
    rot: normalizeRot(opts.rot ?? 0),
    mirror: Boolean(opts.mirror),
    params,
  };

  const ops = [{ op: 'add', item }];
  if (opts.connectOnDrop !== false) {
    const connectOps = buildConnectOnDropWireOps(doc?.wires ?? [], [item], catalog, usedIds);
    ops.push(...connectOps);
  }

  return {
    partId: id,
    op: ops.length === 1 ? ops[0] : { op: 'batch', ops },
  };
}

/**
 * Compute moved pin position map and rubber-banded wire ops when transforming parts.
 */
function buildRubberBandOpsForTransformedParts(doc, catalog, oldParts, newParts, selectedSet) {
  const movedMap = new Map();
  for (let i = 0; i < oldParts.length; i++) {
    const oldP = oldParts[i];
    const newP = newParts[i];
    const def = catalog?.part?.(oldP.type) ?? catalog?.[oldP.type];
    if (!def?.pins) continue;
    for (const pin of def.pins) {
      const [ox, oy] = transformLocalPoint(pin.x, pin.y, oldP);
      const [nx, ny] = transformLocalPoint(pin.x, pin.y, newP);
      if (ox !== nx || oy !== ny) {
        movedMap.set(`${ox},${oy}`, [nx, ny]);
      }
    }
  }

  if (movedMap.size === 0) return [];
  const tempDoc = {
    parts: (doc?.parts ?? []).map((p) => {
      const idx = oldParts.findIndex((op) => op.id === p.id);
      return idx >= 0 ? newParts[idx] : p;
    }),
  };
  const obstacles = buildObstacles(tempDoc, catalog);

  const ops = [];
  for (const w of doc?.wires ?? []) {
    if (selectedSet.has(w.id)) continue;
    const nextPts = rubberBandWire(w, movedMap, obstacles);
    if (nextPts !== w.points && JSON.stringify(nextPts) !== JSON.stringify(w.points)) {
      ops.push({ op: 'set', id: w.id, path: 'points', value: nextPts });
    }
  }
  return ops;
}

/**
 * Build atomic move + orthogonal wire rubber-banding + connect-on-drop op.
 */
export function buildMoveOps(doc, catalog, selectedIds, dx, dy, opts = {}) {
  const idx = Math.round(dx);
  const idy = Math.round(dy);
  if (idx === 0 && idy === 0) return null;

  const selSet = new Set(selectedIds);
  const oldParts = (doc?.parts ?? []).filter((p) => selSet.has(p.id) && !p.locked);
  const movedWires = (doc?.wires ?? []).filter((w) => selSet.has(w.id));
  const movableIds = [...oldParts.map((p) => p.id), ...movedWires.map((w) => w.id)];
  if (movableIds.length === 0) return null;

  const newParts = oldParts.map((p) => ({ ...p, x: p.x + idx, y: p.y + idy }));
  const ops = [{ op: 'move', ids: movableIds, dx: idx, dy: idy }];

  const rubberOps = buildRubberBandOpsForTransformedParts(doc, catalog, oldParts, newParts, selSet);
  ops.push(...rubberOps);

  if (opts.connectOnDrop !== false && newParts.length > 0) {
    const usedIds = collectUsedIds(doc);
    // Apply rubber-band point updates to stationary wires before checking connect-on-drop
    // so a pin sliding along an already-attached wire does not re-split it.
    const rubberMap = new Map(rubberOps.map((o) => [o.id, o.value]));
    const stationaryWires = (doc?.wires ?? [])
      .filter((w) => !selSet.has(w.id))
      .map((w) => (rubberMap.has(w.id) ? { ...w, points: rubberMap.get(w.id) } : w));
    const connectOps = buildConnectOnDropWireOps(stationaryWires, newParts, catalog, usedIds);
    // Deduplicate multiple set ops targeting the same wire id (keep latest points)
    const setIdxByWire = new Map();
    for (let i = 0; i < ops.length; i++) {
      if (ops[i].op === 'set' && ops[i].path === 'points') setIdxByWire.set(ops[i].id, i);
    }
    for (const cOp of connectOps) {
      if ((cOp.op === 'set' || cOp.op === 'remove') && setIdxByWire.has(cOp.id)) {
        ops[setIdxByWire.get(cOp.id)] = cOp;
      } else {
        ops.push(cOp);
      }
    }
  }

  return ops.length === 1 ? ops[0] : { op: 'batch', ops };
}

/**
 * Build atomic rotate + orthogonal wire rubber-banding op.
 */
export function buildRotateOps(doc, catalog, selectedIds, angle = 90) {
  const selSet = new Set(selectedIds);
  const oldParts = (doc?.parts ?? []).filter((p) => selSet.has(p.id) && !p.locked);
  if (oldParts.length === 0) return null;

  const norm = normalizeRot(angle);
  const newParts = oldParts.map((p) => ({ ...p, rot: normalizeRot((p.rot ?? 0) + norm) }));
  const ops = [{ op: 'rotate', ids: oldParts.map((p) => p.id), angle: norm }];
  ops.push(...buildRubberBandOpsForTransformedParts(doc, catalog, oldParts, newParts, selSet));

  return ops.length === 1 ? ops[0] : { op: 'batch', ops };
}

/**
 * Build atomic mirror + orthogonal wire rubber-banding op.
 */
export function buildMirrorOps(doc, catalog, selectedIds) {
  const selSet = new Set(selectedIds);
  const oldParts = (doc?.parts ?? []).filter((p) => selSet.has(p.id) && !p.locked);
  if (oldParts.length === 0) return null;

  const newParts = oldParts.map((p) => ({ ...p, mirror: !p.mirror }));
  const ops = newParts.map((p) => ({ op: 'set', id: p.id, path: 'mirror', value: p.mirror }));
  ops.push(...buildRubberBandOpsForTransformedParts(doc, catalog, oldParts, newParts, selSet));

  return ops.length === 1 ? ops[0] : { op: 'batch', ops };
}

/**
 * Build atomic delete op for selected parts and wires.
 */
export function buildDeleteOps(doc, selectedIds) {
  const selSet = new Set(selectedIds);
  const toRemove = [];
  for (const w of doc?.wires ?? []) {
    if (selSet.has(w.id)) toRemove.push(w.id);
  }
  for (const p of doc?.parts ?? []) {
    if (selSet.has(p.id) && !p.locked) toRemove.push(p.id);
  }
  if (toRemove.length === 0) return null;
  if (toRemove.length === 1) return { op: 'remove', id: toRemove[0] };
  return { op: 'batch', ops: toRemove.map((id) => ({ op: 'remove', id })) };
}

/**
 * Build an op adding a simplified orthogonal wire.
 */
export function buildAddWireOp(doc, catalog, rawPoints) {
  const points = orthogonalSimplify(rawPoints);
  if (points.length < 2) return null;
  const usedIds = collectUsedIds(doc);
  const id = allocateBatchId(usedIds, catalog, 'wire');
  return {
    wireId: id,
    op: { op: 'add', item: { id, points } },
  };
}

/**
 * Serialize selected parts and wires into a portable BARQ clipboard JSON payload.
 */
export function serializeClipboard(doc, selectedIds) {
  const selSet = new Set(selectedIds);
  const parts = (doc?.parts ?? [])
    .filter((p) => selSet.has(p.id))
    .map((p) => structuredClone(p));
  const wires = (doc?.wires ?? [])
    .filter((w) => selSet.has(w.id))
    .map((w) => structuredClone(w));

  return JSON.stringify({
    format: 'barq-clip',
    version: 1,
    parts,
    wires,
  });
}

/**
 * Parse clipboard JSON text safely. Returns null if not valid BARQ clipboard data.
 */
export function parseClipboard(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    const obj = JSON.parse(text);
    if (!obj || obj.format !== 'barq-clip' || obj.version !== 1) return null;
    if (!Array.isArray(obj.parts) && !Array.isArray(obj.wires)) return null;
    return obj;
  } catch {
    return null;
  }
}

/**
 * Build atomic paste op from clipboard JSON string or parsed object.
 */
export function buildPasteOps(doc, catalog, clipOrText, offset = [2, 2]) {
  const clip = typeof clipOrText === 'string' ? parseClipboard(clipOrText) : clipOrText;
  if (!clip) return null;
  const [dx, dy] = snapToGrid(offset[0] ?? 2, offset[1] ?? 2);
  const usedIds = collectUsedIds(doc);
  const ops = [];
  const pastedIds = [];

  for (const p of clip.parts ?? []) {
    if (!p?.type) continue;
    const def = catalog?.part?.(p.type) ?? catalog?.[p.type];
    if (!def) continue;
    const id = allocateBatchId(usedIds, catalog, p.type);
    const clone = structuredClone(p);
    clone.id = id;
    clone.x = Math.round((clone.x ?? 0) + dx);
    clone.y = Math.round((clone.y ?? 0) + dy);
    ops.push({ op: 'add', item: clone });
    pastedIds.push(id);
  }

  for (const w of clip.wires ?? []) {
    if (!Array.isArray(w?.points) || w.points.length < 2) continue;
    const id = allocateBatchId(usedIds, catalog, 'wire');
    const pts = w.points.map(([px, py]) => [Math.round(px + dx), Math.round(py + dy)]);
    ops.push({ op: 'add', item: { id, points: pts } });
    pastedIds.push(id);
  }

  if (ops.length === 0) return null;
  return {
    pastedIds,
    op: ops.length === 1 ? ops[0] : { op: 'batch', ops },
  };
}
