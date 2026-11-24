/**
 * Vector symbol drawing primitives and theme palette helpers.
 * All local coordinates are in grid units (1 unit = 20 CSS px at zoom 1).
 */

import { normalizeRot } from '../geometry.js';

/**
 * Transform a local offset `(lx, ly)` by `rot` & `mirror` around part origin (0, 0)
 * in the un-transformed world frame (used to keep engraved text upright).
 */
export function localToOrientedOffset(lx, ly, rot = 0, mirror = false) {
  const x0 = mirror ? -lx : lx;
  const y0 = ly;
  const r = normalizeRot(rot);
  if (r === 90) return [-y0, x0];
  if (r === 180) return [-x0, -y0];
  if (r === 270) return [y0, -x0];
  return [x0, y0];
}

/**
 * Draw upright crisp text at local `(lx, ly)` even when the symbol context is rotated/mirrored.
 */
export function drawUprightText(ctx, lx, ly, text, opts = {}) {
  if (!text && text !== 0) return;
  const {
    rot = 0,
    mirror = false,
    font = '600 0.48px "JetBrains Mono", monospace',
    color = '#C8A15A',
    align = 'center',
    baseline = 'middle',
    scale = 1,
  } = opts;

  ctx.save();
  ctx.translate(lx, ly);
  if (mirror) ctx.scale(-1, 1);
  if (rot) ctx.rotate((-normalizeRot(rot) * Math.PI) / 180);
  // Render at 20x pixel scale so browser font rasterizer gets clean >= 10px glyphs instead of 0.5px!
  const pxScale = 1 / 20;
  ctx.scale(pxScale * scale, pxScale * scale);
  ctx.font = font.replace(/([\d.]+)px/, (_, n) => `${(Number(n) * 20).toFixed(2)}px`);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(String(text), 0, 0);
  ctx.restore();
}

export function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

export function polyline(ctx, pts, close = false) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  if (close) ctx.closePath();
  ctx.stroke();
}

export function drawArrowHead(ctx, x1, y1, x2, y2, size = 0.28, fill = true) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const a1 = ang + Math.PI * 0.82;
  const a2 = ang - Math.PI * 0.82;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 + Math.cos(a1) * size, y2 + Math.sin(a1) * size);
  if (fill) {
    ctx.lineTo(x2 + Math.cos(a2) * size, y2 + Math.sin(a2) * size);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 + Math.cos(a2) * size, y2 + Math.sin(a2) * size);
    ctx.stroke();
  }
}

export function drawPlusMinus(ctx, cx, cy, isPlus, r = 0.19) {
  line(ctx, cx - r, cy, cx + r, cy);
  if (isPlus) {
    line(ctx, cx, cy - r, cx, cy + r);
  }
}

export function drawInductorCoils(ctx, xStart = -1.12, xEnd = 1.12, loops = 4, radiusFactor = 0.5) {
  const step = (xEnd - xStart) / loops;
  const r = step * radiusFactor;
  ctx.beginPath();
  ctx.moveTo(-2, 0);
  ctx.lineTo(xStart, 0);
  for (let i = 0; i < loops; i++) {
    const cx = xStart + step * (i + 0.5);
    ctx.arc(cx, 0, r, Math.PI, 0, false);
  }
  ctx.lineTo(2, 0);
  ctx.stroke();
}

export function drawSourceBody(ctx, r = 0.88, leadMin = -2, leadMax = 2) {
  line(ctx, 0, leadMin, 0, -r);
  line(ctx, 0, r, 0, leadMax);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
}

export function drawDiodeBase(ctx, isZener = false, isLed = false) {
  line(ctx, -2, 0, -0.52, 0);
  line(ctx, 0.52, 0, 2, 0);

  // Triangle
  ctx.beginPath();
  ctx.moveTo(-0.52, -0.62);
  ctx.lineTo(0.52, 0);
  ctx.lineTo(-0.52, 0.62);
  ctx.closePath();
  ctx.stroke();

  // Cathode bar
  if (isZener) {
    ctx.beginPath();
    ctx.moveTo(0.24, -0.78);
    ctx.lineTo(0.52, -0.62);
    ctx.lineTo(0.52, 0.62);
    ctx.lineTo(0.8, 0.78);
    ctx.stroke();
  } else {
    line(ctx, 0.52, -0.62, 0.52, 0.62);
  }

  if (isLed) {
    // Two crisp photon arrows pointing up-right
    const arrows = [
      [-0.08, -0.76, 0.45, -1.28],
      [0.34, -0.56, 0.87, -1.08],
    ];
    for (const [ax, ay, bx, by] of arrows) {
      line(ctx, ax, ay, bx, by);
      drawArrowHead(ctx, ax, ay, bx, by, 0.22, true);
    }
  }
}

export function drawBubble(ctx, cx, cy, r = 0.24, fillColor = '#070A12') {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.stroke();
}

/**
 * 7-segment polygon rectangles for segments a..g inside SEG7 body [-2, -3.5, 4, 7].
 */
export const SEG7_PATHS = {
  a: [[-0.78, -2.55], [0.78, -2.55], [0.58, -2.2], [-0.58, -2.2]],
  b: [[0.88, -2.42], [1.04, -2.24], [0.92, -0.18], [0.68, -0.34], [0.76, -2.14]],
  c: [[0.86, 0.18], [1.02, 0.34], [0.88, 2.26], [0.68, 2.42], [0.58, 2.12], [0.68, 0.36]],
  d: [[-0.86, 2.2], [0.64, 2.2], [0.8, 2.55], [-0.98, 2.55]],
  e: [[-1.08, 0.24], [-0.84, 0.4], [-0.94, 2.14], [-1.18, 2.34], [-1.24, 2.1]],
  f: [[-0.96, -2.38], [-0.74, -2.16], [-0.84, -0.34], [-1.06, -0.18], [-1.14, -0.36], [-1.04, -2.18]],
  g: [[-0.76, -0.18], [0.68, -0.18], [0.84, 0], [0.68, 0.18], [-0.76, 0.18], [-0.92, 0]],
};

export function fillPolygon(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
}
