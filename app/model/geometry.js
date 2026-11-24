/**
 * World-space coordinate transforms for parts and pins (CONTRACT §99 Addendum A1).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 *
 * Transform order:
 *   world = part.xy + R(rot) · M(mirror) · local
 *   - mirror: true negates local x first
 *   - rot: clockwise in screen coords (y-down):
 *     0   -> ( x,  y)
 *     90  -> (-y,  x)
 *     180 -> (-x, -y)
 *     270 -> ( y, -x)
 */

import { part as getPartDef } from '../catalog/catalog.js';

function cleanZero(n) {
  return n === 0 ? 0 : n;
}

/**
 * Transform a local-space point [x, y] into world coordinates for `part`.
 * Works for both integer grid points and fractional symbol coordinates.
 *
 * @param {{x:number, y:number, rot?:number, mirror?:boolean}} partObj
 * @param {[number, number]} point
 * @returns {[number, number]}
 */
export function transformPoint(partObj, point) {
  const px = Array.isArray(point) ? point[0] : point.x;
  const py = Array.isArray(point) ? point[1] : point.y;

  const lx = partObj.mirror ? -px : px;
  const ly = py;
  const rot = (((partObj.rot ?? 0) % 360) + 360) % 360;

  let rx;
  let ry;
  if (rot === 0) {
    rx = lx;
    ry = ly;
  } else if (rot === 90) {
    rx = -ly;
    ry = lx;
  } else if (rot === 180) {
    rx = -lx;
    ry = -ly;
  } else if (rot === 270) {
    rx = ly;
    ry = -lx;
  } else {
    const rad = (rot * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    rx = lx * c - ly * s;
    ry = lx * s + ly * c;
  }

  return [cleanZero((partObj.x ?? 0) + rx), cleanZero((partObj.y ?? 0) + ry)];
}

/**
 * Compute world integer grid coordinates [wx, wy] for a named pin on a part.
 * Returns null if the part type or pinId does not exist.
 *
 * @param {{type:string, x:number, y:number, rot?:number, mirror?:boolean}} partObj
 * @param {string|{x:number, y:number}} pinId
 * @returns {[number, number]|null}
 */
export function pinWorld(partObj, pinId) {
  if (!partObj) return null;
  let pinDef;
  if (pinId && typeof pinId === 'object') {
    pinDef = pinId;
  } else {
    const def = getPartDef(partObj.type);
    if (!def) return null;
    pinDef = def.pins.find((p) => p.id === pinId);
    if (!pinDef) return null;
  }
  const [wx, wy] = transformPoint(partObj, [pinDef.x, pinDef.y]);
  return [cleanZero(Math.round(wx)), cleanZero(Math.round(wy))];
}

/**
 * Compute the world-space axis-aligned bounding box { x, y, w, h } of a placed part.
 * @param {{type:string, x:number, y:number, rot?:number, mirror?:boolean}} partObj
 * @returns {{x:number, y:number, w:number, h:number}|null}
 */
export function partBBoxWorld(partObj) {
  const def = getPartDef(partObj?.type);
  if (!def) return null;
  const { x, y, w, h } = def.bbox;
  const corners = [
    transformPoint(partObj, [x, y]),
    transformPoint(partObj, [x + w, y]),
    transformPoint(partObj, [x, y + h]),
    transformPoint(partObj, [x + w, y + h]),
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [cx, cy] of corners) {
    if (cx < minX) minX = cx;
    if (cy < minY) minY = cy;
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
  }
  return {
    x: cleanZero(minX),
    y: cleanZero(minY),
    w: cleanZero(maxX - minX),
    h: cleanZero(maxY - minY),
  };
}
