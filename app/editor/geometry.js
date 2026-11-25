/**
 * Pure schematic geometry, transforms, hit-testing, orthogonal routing,
 * wire rubber-banding, segment dragging, and auto-junction calculation.
 *
 * Zero DOM dependencies — runs identically in Node 22 tests and browser.
 */

export const GRID = 1;
export const CELL_PX = 20;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 6;

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function snapScalar(v, step = GRID) {
  return Math.round(v / step) * step;
}

export function snapToGrid(x, y, step = GRID) {
  return [snapScalar(x, step), snapScalar(y, step)];
}

/**
 * Convert world coordinates [wx, wy] to stage CSS pixel coordinates [sx, sy].
 * Formula per CONTRACT §7: screen = (world - view.xy) * view.zoom * 20.
 */
export function worldToScreen([wx, wy], view) {
  const vx = view?.x ?? 0;
  const vy = view?.y ?? 0;
  const zoom = view?.zoom ?? 1;
  const scale = zoom * CELL_PX;
  return [(wx - vx) * scale, (wy - vy) * scale];
}

/**
 * Convert stage CSS pixel coordinates [sx, sy] to world coordinates [wx, wy].
 */
export function screenToWorld([sx, sy], view) {
  const vx = view?.x ?? 0;
  const vy = view?.y ?? 0;
  const zoom = view?.zoom ?? 1;
  const scale = zoom * CELL_PX;
  return [sx / scale + vx, sy / scale + vy];
}

/**
 * Normalize rotation angle to 0 | 90 | 180 | 270.
 */
export function normalizeRot(rot = 0) {
  const r = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
  return r;
}

/**
 * Transform a local symbol point (lx, ly) into world coordinates for `part`.
 * Order: T(part.x, part.y) * R(part.rot clockwise) * S(part.mirror ? -x : x, y).
 */
function cleanZero(n) {
  return n === 0 ? 0 : n;
}

export function transformLocalPoint(lx, ly, part) {
  const x0 = part.mirror ? -lx : lx;
  const y0 = ly;
  const rot = normalizeRot(part.rot || 0);
  let rx = x0;
  let ry = y0;
  if (rot === 90) {
    rx = -y0;
    ry = x0;
  } else if (rot === 180) {
    rx = -x0;
    ry = -y0;
  } else if (rot === 270) {
    rx = y0;
    ry = -x0;
  }
  return [cleanZero(part.x + rx), cleanZero(part.y + ry)];
}

/**
 * Transform a local direction vector (dx, dy) without translation.
 */
export function transformLocalDir(dx, dy, part) {
  const x0 = part.mirror ? -dx : dx;
  const y0 = dy;
  const rot = normalizeRot(part.rot || 0);
  if (rot === 90) return [cleanZero(-y0), cleanZero(x0)];
  if (rot === 180) return [cleanZero(-x0), cleanZero(-y0)];
  if (rot === 270) return [cleanZero(y0), cleanZero(-x0)];
  return [cleanZero(x0), cleanZero(y0)];
}

/**
 * Inverse transform world [wx, wy] into part local coords.
 */
export function inverseTransformPoint(wx, wy, part) {
  const dx = wx - part.x;
  const dy = wy - part.y;
  const rot = normalizeRot(part.rot || 0);
  let ux = dx;
  let uy = dy;
  if (rot === 90) {
    ux = dy;
    uy = -dx;
  } else if (rot === 180) {
    ux = -dx;
    uy = -dy;
  } else if (rot === 270) {
    ux = -dy;
    uy = dx;
  }
  return [part.mirror ? -ux : ux, uy];
}

/**
 * Compute world coordinate of a specific pin on `part`.
 */
export function pinWorldFromDef(part, def, pinId) {
  if (!part || !def?.pins) return null;
  const pin = def.pins.find((p) => p.id === pinId);
  if (!pin) return null;
  return transformLocalPoint(pin.x, pin.y, part);
}

/**
 * Compute all pins of `part` in world coordinates: [{ id, x, y, pin }].
 */
export function allPinsWorld(part, def) {
  if (!part || !def?.pins) return [];
  return def.pins.map((pin) => {
    const [wx, wy] = transformLocalPoint(pin.x, pin.y, part);
    return { id: pin.id, x: wx, y: wy, pin };
  });
}

/**
 * Estimate outward direction vector [dx, dy] for a pin away from the part center/body.
 */
export function pinOutwardDir(part, def, pinId) {
  const pin = def?.pins?.find((p) => p.id === pinId);
  if (!pin) return null;
  if (Array.isArray(pin.dir)) return transformLocalDir(pin.dir[0], pin.dir[1], part);
  const bx = def.bbox ? def.bbox.x + def.bbox.w / 2 : 0;
  const by = def.bbox ? def.bbox.y + def.bbox.h / 2 : 0;
  const dx = pin.x - bx;
  const dy = pin.y - by;
  if (Math.abs(dx) === 0 && Math.abs(dy) === 0) return null;
  const localDir = Math.abs(dx) >= Math.abs(dy)
    ? [Math.sign(dx), 0]
    : [0, Math.sign(dy)];
  return transformLocalDir(localDir[0], localDir[1], part);
}

/**
 * Compute transformed world bounding box `{ x, y, w, h }` for a part.
 */
export function partWorldBBox(part, def) {
  const b = def?.bbox ?? { x: -2, y: -1, w: 4, h: 2 };
  const corners = [
    transformLocalPoint(b.x, b.y, part),
    transformLocalPoint(b.x + b.w, b.y, part),
    transformLocalPoint(b.x + b.w, b.y + b.h, part),
    transformLocalPoint(b.x, b.y + b.h, part),
  ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [cx, cy] of corners) {
    if (cx < minX) minX = cx;
    if (cy < minY) minY = cy;
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Compute inner body box for obstacle avoidance during routing (insets away from pins).
 */
export function partObstacleBox(part, def) {
  const box = partWorldBBox(part, def);
  const pins = allPinsWorld(part, def);
  // Inset horizontally/vertically by 0.45 only if pins lie on or near edges,
  // preserving pin grid points as valid entry points while keeping body interior blocked.
  const insetX = Math.min(0.45, box.w * 0.28);
  const insetY = Math.min(0.45, box.h * 0.28);
  let x = box.x + insetX;
  let y = box.y + insetY;
  let w = Math.max(0.2, box.w - insetX * 2);
  let h = Math.max(0.2, box.h - insetY * 2);
  // Ensure no pin falls strictly inside the obstacle box
  for (const p of pins) {
    if (p.x > x && p.x < x + w && p.y > y && p.y < y + h) {
      return null;
    }
  }
  return { x, y, w, h, partId: part.id };
}

export function distPointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Check whether an axis-aligned segment (ax,ay)->(bx,by) strictly intersects an obstacle rectangle.
 */
export function segmentIntersectsRect(ax, ay, bx, by, rect) {
  if (!rect) return false;
  const minSX = Math.min(ax, bx);
  const maxSX = Math.max(ax, bx);
  const minSY = Math.min(ay, by);
  const maxSY = Math.max(ay, by);
  const rx1 = rect.x;
  const ry1 = rect.y;
  const rx2 = rect.x + rect.w;
  const ry2 = rect.y + rect.h;
  return maxSX > rx1 + 1e-6 && minSX < rx2 - 1e-6 && maxSY > ry1 + 1e-6 && minSY < ry2 - 1e-6;
}

/**
 * Check if point [px, py] lies strictly in the interior of segment [a, b] (orthogonal).
 */
export function pointOnSegmentInterior(px, py, a, b, tol = 1e-6) {
  const minX = Math.min(a[0], b[0]);
  const maxX = Math.max(a[0], b[0]);
  const minY = Math.min(a[1], b[1]);
  const maxY = Math.max(a[1], b[1]);
  if (px < minX - tol || px > maxX + tol || py < minY - tol || py > maxY + tol) return false;
  if (Math.hypot(px - a[0], py - a[1]) <= tol) return false;
  if (Math.hypot(px - b[0], py - b[1]) <= tol) return false;
  return distPointToSegment(px, py, a[0], a[1], b[0], b[1]) <= tol;
}

/**
 * Hit-test the document at stage CSS pixel coordinates `(sx, sy)`.
 * Priority: pin > part > wire > empty.
 */
export function hitTestDoc(doc, catalog, connectivityInfo, sx, sy, view, opts = {}) {
  const world = screenToWorld([sx, sy], view);
  const [wx, wy] = world;
  const zoom = view?.zoom ?? 1;
  const pxPerGrid = zoom * CELL_PX;
  const pinRadius = opts.pinRadius ?? Math.max(0.38, 10 / pxPerGrid);
  const wireRadius = opts.wireRadius ?? Math.max(0.3, 8 / pxPerGrid);
  const partMargin = opts.partMargin ?? Math.max(0.18, 5 / pxPerGrid);

  const parts = doc?.parts ?? [];
  const wires = doc?.wires ?? [];
  const pinNet = connectivityInfo?.pinNet ?? {};
  const wireNet = connectivityInfo?.wireNet ?? {};

  // 1. Pins (nearest within pinRadius)
  let bestPin = null;
  let bestPinDist = pinRadius;
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    const def = catalog?.part?.(part.type) ?? catalog?.[part.type];
    if (!def?.pins) continue;
    for (const pin of def.pins) {
      const [px, py] = transformLocalPoint(pin.x, pin.y, part);
      const d = Math.hypot(wx - px, wy - py);
      if (d <= bestPinDist) {
        bestPinDist = d;
        bestPin = {
          kind: 'pin',
          id: part.id,
          pin: pin.id,
          net: pinNet[`${part.id}.${pin.id}`],
          pinPos: [px, py],
          world,
        };
      }
    }
  }
  if (bestPin) return bestPin;

  // 2. Parts (reverse render order so topmost wins)
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    const def = catalog?.part?.(part.type) ?? catalog?.[part.type];
    const box = partWorldBBox(part, def);
    if (
      wx >= box.x - partMargin &&
      wx <= box.x + box.w + partMargin &&
      wy >= box.y - partMargin &&
      wy <= box.y + box.h + partMargin
    ) {
      return {
        kind: 'part',
        id: part.id,
        world,
      };
    }
  }

  // 3. Wires (nearest segment within wireRadius)
  let bestWire = null;
  let bestWireDist = wireRadius;
  for (let i = wires.length - 1; i >= 0; i--) {
    const w = wires[i];
    const pts = w.points ?? [];
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, ay] = pts[s];
      const [bx, by] = pts[s + 1];
      const d = distPointToSegment(wx, wy, ax, ay, bx, by);
      if (d <= bestWireDist) {
        bestWireDist = d;
        bestWire = {
          kind: 'wire',
          id: w.id,
          net: wireNet[w.id],
          segIndex: s,
          world,
        };
      }
    }
  }
  if (bestWire) return bestWire;

  return { kind: 'empty', world };
}

/**
 * Compute bounding view `{ x, y, zoom }` fitting the entire schematic inside viewport `(width, height)`.
 * Leaves ~12% viewport margin and caps automatic fit zoom at 2.0× per review guidance.
 */
export function fitDocumentView(doc, catalog, width, height, paddingPx = null) {
  const parts = doc?.parts ?? [];
  const wires = doc?.wires ?? [];
  const w = Math.max(100, width || 800);
  const h = Math.max(100, height || 600);
  const margin = paddingPx ?? Math.max(48, Math.round(Math.min(w, h) * 0.12));

  if (parts.length === 0 && wires.length === 0) {
    return {
      x: -w / (2 * CELL_PX),
      y: -h / (2 * CELL_PX),
      zoom: 1,
    };
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const part of parts) {
    const def = catalog?.part?.(part.type) ?? catalog?.[part.type];
    const box = partWorldBBox(part, def);
    // Extra breathing room for labels
    minX = Math.min(minX, box.x - 1);
    minY = Math.min(minY, box.y - 1);
    maxX = Math.max(maxX, box.x + box.w + 1);
    maxY = Math.max(maxY, box.y + box.h + 1.2);
  }
  for (const wire of wires) {
    for (const [px, py] of wire.points ?? []) {
      minX = Math.min(minX, px - 0.5);
      minY = Math.min(minY, py - 0.5);
      maxX = Math.max(maxX, px + 0.5);
      maxY = Math.max(maxY, py + 0.5);
    }
  }

  const worldW = Math.max(4, maxX - minX);
  const worldH = Math.max(4, maxY - minY);
  const availW = Math.max(60, w - margin * 2);
  const availH = Math.max(60, h - margin * 2);

  const rawZoom = Math.min(availW / (worldW * CELL_PX), availH / (worldH * CELL_PX));
  const zoom = clamp(Math.round(rawZoom * 100) / 100, MIN_ZOOM, Math.min(2.0, MAX_ZOOM));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  return {
    x: cx - w / (2 * zoom * CELL_PX),
    y: cy - h / (2 * zoom * CELL_PX),
    zoom,
  };
}

/**
 * Clean up an orthogonal polyline: snap to integer grid, ensure orthogonality,
 * remove zero-length segments and collinear intermediate vertices.
 */
export function orthogonalSimplify(points) {
  if (!points || points.length === 0) return [];
  const snapped = [];
  for (const pt of points) {
    const sx = snapScalar(pt[0]);
    const sy = snapScalar(pt[1]);
    const prev = snapped[snapped.length - 1];
    if (prev && prev[0] === sx && prev[1] === sy) continue;
    if (prev && prev[0] !== sx && prev[1] !== sy) {
      // Repair accidental diagonal by inserting an L corner
      snapped.push([sx, prev[1]]);
    }
    snapped.push([sx, sy]);
  }

  // Collapse collinear triples iteratively (including foldbacks like (0,0)->(4,0)->(2,0))
  let changed = true;
  let arr = snapped;
  while (changed && arr.length >= 3) {
    changed = false;
    const next = [arr[0]];
    for (let i = 1; i < arr.length - 1; i++) {
      const a = next[next.length - 1];
      const b = arr[i];
      const c = arr[i + 1];
      const sameX = a[0] === b[0] && b[0] === c[0];
      const sameY = a[1] === b[1] && b[1] === c[1];
      if (sameX || sameY) {
        changed = true;
        continue;
      }
      next.push(b);
    }
    next.push(arr[arr.length - 1]);
    // Also dedupe again in case foldback collapsed endpoints onto each other
    arr = [];
    for (const p of next) {
      const last = arr[arr.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) arr.push(p);
    }
  }
  return arr;
}

function pathCost(pts, obstacles, opts) {
  if (pts.length < 2) return 0;
  let length = 0;
  let obstacleHits = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    length += Math.abs(bx - ax) + Math.abs(by - ay);
    for (const rect of obstacles) {
      if (segmentIntersectsRect(ax, ay, bx, by, rect)) {
        obstacleHits++;
      }
    }
  }
  const bends = Math.max(0, pts.length - 2);
  let dirPenalty = 0;
  if (opts.startDir && pts.length >= 2) {
    const sdx = Math.sign(pts[1][0] - pts[0][0]);
    const sdy = Math.sign(pts[1][1] - pts[0][1]);
    if (sdx === -opts.startDir[0] && sdy === -opts.startDir[1]) {
      dirPenalty += 20;
    } else if (sdx === opts.startDir[0] && sdy === opts.startDir[1]) {
      dirPenalty -= 0.25;
    }
  }
  if (opts.endDir && pts.length >= 2) {
    const n = pts.length;
    const edx = Math.sign(pts[n - 2][0] - pts[n - 1][0]);
    const edy = Math.sign(pts[n - 2][1] - pts[n - 1][1]);
    if (edx === -opts.endDir[0] && edy === -opts.endDir[1]) {
      dirPenalty += 20;
    } else if (edx === opts.endDir[0] && edy === opts.endDir[1]) {
      dirPenalty -= 0.25;
    }
  }
  return length + bends * 1.5 + dirPenalty + obstacleHits * 1000;
}

/**
 * Compute all obstacle boxes for a document, optionally excluding specific part IDs.
 */
export function buildObstacles(doc, catalog, excludePartIds = null) {
  const out = [];
  for (const part of doc?.parts ?? []) {
    if (excludePartIds && excludePartIds.has(part.id)) continue;
    const def = catalog?.part?.(part.type) ?? catalog?.[part.type];
    const rect = partObstacleBox(part, def);
    if (rect) out.push(rect);
  }
  return out;
}

/**
 * Smart orthogonal auto-router between grid points `start` and `end`.
 * Avoids crossing part bodies (`obstacles`) using L-shapes, Z-shapes,
 * and a fast bounded A* fallback when obstructed.
 */
export function routeOrthogonalWire(start, end, obstacles = [], opts = {}) {
  const sx = snapScalar(start[0]);
  const sy = snapScalar(start[1]);
  const ex = snapScalar(end[0]);
  const ey = snapScalar(end[1]);
  const p0 = [sx, sy];
  const p1 = [ex, ey];

  if (sx === ex && sy === ey) return [p0];

  const candidates = [];
  const pref = opts.preferredBend || 'auto';

  if (sx === ex || sy === ey) {
    candidates.push([p0, p1]);
  }

  const hv = orthogonalSimplify([p0, [ex, sy], p1]);
  const vh = orthogonalSimplify([p0, [sx, ey], p1]);
  if (pref === 'vh') {
    candidates.push(vh, hv);
  } else {
    candidates.push(hv, vh);
  }

  // Z-shapes around midpoints and pin stubs
  const midX = Math.round((sx + ex) / 2);
  const midY = Math.round((sy + ey) / 2);
  candidates.push(
    orthogonalSimplify([p0, [midX, sy], [midX, ey], p1]),
    orthogonalSimplify([p0, [sx, midY], [ex, midY], p1]),
  );

  if (opts.startDir) {
    const [dx, dy] = opts.startDir;
    const stub = [sx + dx, sy + dy];
    candidates.push(
      orthogonalSimplify([p0, stub, [ex, stub[1]], p1]),
      orthogonalSimplify([p0, stub, [stub[0], ey], p1]),
    );
  }
  if (opts.endDir) {
    const [dx, dy] = opts.endDir;
    const stub = [ex + dx, ey + dy];
    candidates.push(
      orthogonalSimplify([p0, [stub[0], sy], stub, p1]),
      orthogonalSimplify([p0, [sx, stub[1]], stub, p1]),
    );
  }

  // Detour candidates along obstacle boundaries if any obstacle lies near the bounding box
  for (const rect of obstacles) {
    const minOX = Math.floor(rect.x) - 1;
    const maxOX = Math.ceil(rect.x + rect.w) + 1;
    const minOY = Math.floor(rect.y) - 1;
    const maxOY = Math.ceil(rect.y + rect.h) + 1;
    for (const gy of [minOY, maxOY]) {
      candidates.push(orthogonalSimplify([p0, [sx, gy], [ex, gy], p1]));
    }
    for (const gx of [minOX, maxOX]) {
      candidates.push(orthogonalSimplify([p0, [gx, sy], [gx, ey], p1]));
    }
  }

  // If user explicitly requested HV or VH and that L-shape is obstacle-free, pick it
  if (pref === 'hv' && pathCost(hv, obstacles, opts) < 500) return hv;
  if (pref === 'vh' && pathCost(vh, obstacles, opts) < 500) return vh;

  let best = candidates[0];
  let bestScore = pathCost(best, obstacles, opts);
  for (let i = 1; i < candidates.length; i++) {
    const sc = pathCost(candidates[i], obstacles, opts);
    if (sc < bestScore - 1e-6) {
      bestScore = sc;
      best = candidates[i];
    }
  }

  // If best candidate still intersects an obstacle, run bounded grid A*
  if (bestScore >= 1000 && obstacles.length > 0) {
    const astarPath = routeAStar(p0, p1, obstacles, opts);
    if (astarPath) {
      const astarScore = pathCost(astarPath, obstacles, opts);
      if (astarScore < bestScore) return astarPath;
    }
  }

  return best;
}

function pointInsideAnyObstacle(x, y, obstacles) {
  for (const rect of obstacles) {
    if (x > rect.x + 1e-6 && x < rect.x + rect.w - 1e-6 && y > rect.y + 1e-6 && y < rect.y + rect.h - 1e-6) {
      return true;
    }
  }
  return false;
}

function routeAStar(start, end, obstacles, opts) {
  let minX = Math.min(start[0], end[0]) - 4;
  let maxX = Math.max(start[0], end[0]) + 4;
  let minY = Math.min(start[1], end[1]) - 4;
  let maxY = Math.max(start[1], end[1]) + 4;
  for (const r of obstacles) {
    if (r.x + r.w >= minX && r.x <= maxX && r.y + r.h >= minY && r.y <= maxY) {
      minX = Math.min(minX, Math.floor(r.x) - 2);
      maxX = Math.max(maxX, Math.ceil(r.x + r.w) + 2);
      minY = Math.min(minY, Math.floor(r.y) - 2);
      maxY = Math.max(maxY, Math.ceil(r.y + r.h) + 2);
    }
  }

  // Clamp search box so huge worlds stay fast
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  if (w * h > 3600) return null;

  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const key = (x, y, dirIdx) => `${x},${y},${dirIdx}`;
  const gScore = new Map();
  const parent = new Map();
  const open = [];

  for (let d = 0; d < 4; d++) {
    const k = key(start[0], start[1], d);
    gScore.set(k, 0);
    open.push({
      x: start[0],
      y: start[1],
      d,
      g: 0,
      f: Math.abs(end[0] - start[0]) + Math.abs(end[1] - start[1]),
    });
  }

  let expansions = 0;
  const maxExpansions = 3200;

  while (open.length > 0 && expansions < maxExpansions) {
    expansions++;
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open[bestIdx];
    open[bestIdx] = open[open.length - 1];
    open.pop();

    if (cur.x === end[0] && cur.y === end[1]) {
      const raw = [[cur.x, cur.y]];
      let traceKey = key(cur.x, cur.y, cur.d);
      while (parent.has(traceKey)) {
        const p = parent.get(traceKey);
        raw.push([p.x, p.y]);
        traceKey = key(p.x, p.y, p.d);
      }
      raw.reverse();
      return orthogonalSimplify(raw);
    }

    const curKey = key(cur.x, cur.y, cur.d);
    if (cur.g > (gScore.get(curKey) ?? Infinity)) continue;

    for (let nd = 0; nd < 4; nd++) {
      const [dx, dy] = dirs[nd];
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      const isGoal = nx === end[0] && ny === end[1];
      if (!isGoal && pointInsideAnyObstacle(nx, ny, obstacles)) continue;
      let blocked = false;
      for (const rect of obstacles) {
        if (segmentIntersectsRect(cur.x, cur.y, nx, ny, rect)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      let stepCost = 1 + (nd !== cur.d ? 1.5 : 0);
      if (cur.x === start[0] && cur.y === start[1] && opts.startDir) {
        if (dx === -opts.startDir[0] && dy === -opts.startDir[1]) stepCost += 12;
      }
      const ng = cur.g + stepCost;
      const nk = key(nx, ny, nd);
      if (ng < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, ng);
        parent.set(nk, { x: cur.x, y: cur.y, d: cur.d });
        const hDist = Math.abs(end[0] - nx) + Math.abs(end[1] - ny);
        open.push({ x: nx, y: ny, d: nd, g: ng, f: ng + hDist });
      }
    }
  }
  return null;
}

/**
 * Rubber-band a stationary wire when one or both of its endpoints move
 * (for example, because a connected component was moved or rotated).
 *
 * `movedPointsMap`: Map<string "x,y", [newX, newY]>
 */
export function rubberBandWire(wire, movedPointsMap, obstacles = []) {
  const pts = wire?.points;
  if (!pts || pts.length < 2 || !movedPointsMap || movedPointsMap.size === 0) {
    return pts;
  }
  const n = pts.length;
  const firstKey = `${pts[0][0]},${pts[0][1]}`;
  const lastKey = `${pts[n - 1][0]},${pts[n - 1][1]}`;
  const newStart = movedPointsMap.get(firstKey);
  const newEnd = movedPointsMap.get(lastKey);

  if (!newStart && !newEnd) return pts;

  // If both endpoints moved by the exact same delta and wire is simple, shift whole wire
  if (newStart && newEnd) {
    const dx0 = newStart[0] - pts[0][0];
    const dy0 = newStart[1] - pts[0][1];
    const dx1 = newEnd[0] - pts[n - 1][0];
    const dy1 = newEnd[1] - pts[n - 1][1];
    if (dx0 === dx1 && dy0 === dy1) {
      return pts.map(([x, y]) => [x + dx0, y + dy0]);
    }
    return routeOrthogonalWire(newStart, newEnd, obstacles);
  }

  // Only start endpoint moved
  if (newStart) {
    if (n === 2) {
      return routeOrthogonalWire(newStart, pts[1], obstacles);
    }
    const clone = pts.map(([x, y]) => [x, y]);
    const p0 = clone[0];
    const p1 = clone[1];
    const wasHoriz = p0[1] === p1[1] && p0[0] !== p1[0];
    const wasVert = p0[0] === p1[0] && p0[1] !== p1[1];
    clone[0] = [newStart[0], newStart[1]];
    if (wasHoriz) {
      clone[1] = [p1[0], newStart[1]];
    } else if (wasVert) {
      clone[1] = [newStart[0], p1[1]];
    } else {
      const leg = routeOrthogonalWire(newStart, p1, obstacles);
      return orthogonalSimplify([...leg, ...clone.slice(2)]);
    }
    return orthogonalSimplify(clone);
  }

  // Only end endpoint moved
  if (newEnd) {
    if (n === 2) {
      return routeOrthogonalWire(pts[0], newEnd, obstacles);
    }
    const clone = pts.map(([x, y]) => [x, y]);
    const pPrev = clone[n - 2];
    const pLast = clone[n - 1];
    const wasHoriz = pPrev[1] === pLast[1] && pPrev[0] !== pLast[0];
    const wasVert = pPrev[0] === pLast[0] && pPrev[1] !== pLast[1];
    clone[n - 1] = [newEnd[0], newEnd[1]];
    if (wasHoriz) {
      clone[n - 2] = [pPrev[0], newEnd[1]];
    } else if (wasVert) {
      clone[n - 2] = [newEnd[0], pPrev[1]];
    } else {
      const leg = routeOrthogonalWire(pPrev, newEnd, obstacles);
      return orthogonalSimplify([...clone.slice(0, n - 2), ...leg]);
    }
    return orthogonalSimplify(clone);
  }

  return pts;
}

/**
 * Drag segment `segIndex` (between points[segIndex] and points[segIndex + 1])
 * orthogonally to `targetWorld = [wx, wy]`, keeping endpoints anchored if connected.
 */
export function dragWireSegmentPoints(points, segIndex, targetWorld, opts = {}) {
  if (!points || segIndex < 0 || segIndex >= points.length - 1) return points;
  const [tx, ty] = snapToGrid(targetWorld[0], targetWorld[1]);
  const a = points[segIndex];
  const b = points[segIndex + 1];
  const isHoriz = a[1] === b[1] && a[0] !== b[0];
  const isVert = a[0] === b[0] && a[1] !== b[1];
  if (!isHoriz && !isVert) return points;

  const lockStart = opts.lockStart ?? (segIndex === 0);
  const lockEnd = opts.lockEnd ?? (segIndex === points.length - 2);
  const next = points.map(([x, y]) => [x, y]);

  if (isHoriz) {
    if (ty === a[1]) return next;
    const prefix = [];
    const suffix = [];
    if (segIndex === 0 && lockStart) {
      // Keep original start pin attached and step vertically out to ty
      prefix.push([a[0], a[1]]);
    }
    next[segIndex][1] = ty;
    next[segIndex + 1][1] = ty;
    if (segIndex === points.length - 2 && lockEnd) {
      suffix.push([b[0], b[1]]);
    }
    return orthogonalSimplify([...prefix, ...next, ...suffix]);
  }

  // Vertical segment: drag along X
  if (tx === a[0]) return next;
  const prefix = [];
  const suffix = [];
  if (segIndex === 0 && lockStart) {
    prefix.push([a[0], a[1]]);
  }
  next[segIndex][0] = tx;
  next[segIndex + 1][0] = tx;
  if (segIndex === points.length - 2 && lockEnd) {
    suffix.push([b[0], b[1]]);
  }
  return orthogonalSimplify([...prefix, ...next, ...suffix]);
}

/**
 * Insert grid point `[px, py]` as a vertex into `points` if it lies strictly on
 * an interior segment of the wire. Returns updated points array or null if unchanged.
 */
export function insertVertexOnWire(points, px, py) {
  if (!points || points.length < 2) return null;
  for (const pt of points) {
    if (pt[0] === px && pt[1] === py) return null; // already a vertex
  }
  for (let i = 0; i < points.length - 1; i++) {
    if (pointOnSegmentInterior(px, py, points[i], points[i + 1])) {
      const out = points.map(([x, y]) => [x, y]);
      out.splice(i + 1, 0, [px, py]);
      return out;
    }
  }
  return null;
}

/**
 * Given a wire `points` and two points `[ax, ay]` and `[bx, by]` lying on the SAME segment,
 * splice out the subsegment between them (used when dropping a 2-pin inline component onto a wire).
 * Returns `{ head: points[], tail: points[] }` or null.
 */
export function spliceInlineSegment(points, pA, pB) {
  if (!points || points.length < 2) return null;
  for (let i = 0; i < points.length - 1; i++) {
    const s0 = points[i];
    const s1 = points[i + 1];
    const onA = distPointToSegment(pA[0], pA[1], s0[0], s0[1], s1[0], s1[1]) < 1e-6;
    const onB = distPointToSegment(pB[0], pB[1], s0[0], s0[1], s1[0], s1[1]) < 1e-6;
    if (!onA || !onB) continue;
    // Order along segment from s0 to s1
    const distA = Math.hypot(pA[0] - s0[0], pA[1] - s0[1]);
    const distB = Math.hypot(pB[0] - s0[0], pB[1] - s0[1]);
    const first = distA <= distB ? pA : pB;
    const second = distA <= distB ? pB : pA;
    const head = orthogonalSimplify([...points.slice(0, i + 1), first]);
    const tail = orthogonalSimplify([second, ...points.slice(i + 1)]);
    return { head, tail };
  }
  return null;
}

/**
 * Compute all junction coordinates `[x, y]` in a document:
 * - any wire endpoint touching an interior segment of another wire (T-junction)
 * - any grid node touched by >= 3 incident branches (pins + wire segments)
 */
export function computeJunctionDots(doc, catalog, connectivityInfo) {
  if (connectivityInfo?.nets) {
    const out = [];
    const seen = new Set();
    for (const net of connectivityInfo.nets) {
      for (const j of net.junctions ?? []) {
        const k = `${j[0]},${j[1]}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push([j[0], j[1]]);
        }
      }
    }
    return out;
  }

  // Fallback computation from raw doc geometry
  const degree = new Map();
  const inc = (x, y, d = 1) => {
    const k = `${x},${y}`;
    degree.set(k, (degree.get(k) ?? 0) + d);
  };

  for (const part of doc?.parts ?? []) {
    const def = catalog?.part?.(part.type) ?? catalog?.[part.type];
    for (const p of allPinsWorld(part, def)) {
      inc(p.x, p.y, 1);
    }
  }

  const wires = doc?.wires ?? [];
  for (const w of wires) {
    const pts = w.points ?? [];
    for (let i = 0; i < pts.length - 1; i++) {
      inc(pts[i][0], pts[i][1], 1);
      inc(pts[i + 1][0], pts[i + 1][1], 1);
    }
  }

  // Check T-junctions: endpoint or pin touching wire segment interior
  const junctions = [];
  const seen = new Set();
  const addJ = (x, y) => {
    const k = `${x},${y}`;
    if (!seen.has(k)) {
      seen.add(k);
      junctions.push([x, y]);
    }
  };

  for (const w of wires) {
    const pts = w.points ?? [];
    if (pts.length < 2) continue;
    for (const endPt of [pts[0], pts[pts.length - 1]]) {
      for (const other of wires) {
        if (other.id === w.id) continue;
        const opts = other.points ?? [];
        for (let i = 0; i < opts.length - 1; i++) {
          if (pointOnSegmentInterior(endPt[0], endPt[1], opts[i], opts[i + 1])) {
            addJ(endPt[0], endPt[1]);
          }
        }
      }
    }
  }

  for (const [k, deg] of degree) {
    if (deg >= 3) {
      const [x, y] = k.split(',').map(Number);
      addJ(x, y);
    }
  }
  return junctions;
}

/**
 * Compute IDs of parts and wires touched/intersected by world marquee rectangle `[x0, y0, x1, y1]`.
 */
export function selectInMarquee(doc, catalog, x0, y0, x1, y1) {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  const ids = [];

  for (const part of doc?.parts ?? []) {
    const def = catalog?.part?.(part.type) ?? catalog?.[part.type];
    const b = partWorldBBox(part, def);
    const overlaps = b.x <= maxX && b.x + b.w >= minX && b.y <= maxY && b.y + b.h >= minY;
    if (overlaps) ids.push(part.id);
  }

  for (const wire of doc?.wires ?? []) {
    const pts = wire.points ?? [];
    let hit = false;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const sMinX = Math.min(ax, bx);
      const sMaxX = Math.max(ax, bx);
      const sMinY = Math.min(ay, by);
      const sMaxY = Math.max(ay, by);
      if (sMaxX >= rect.x && sMinX <= rect.x + rect.w && sMaxY >= rect.y && sMinY <= rect.y + rect.h) {
        hit = true;
        break;
      }
    }
    if (hit) ids.push(wire.id);
  }
  return ids;
}
