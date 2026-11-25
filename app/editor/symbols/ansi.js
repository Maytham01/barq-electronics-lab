/**
 * IEEE / ANSI symbol drawers overriding IEC where standards differ:
 * zigzag R/POT, curved-plate CPOL, distinctive digital gates (AND/OR/NAND/NOR/XOR/XNOR/BUF/NOT).
 */

import { IEC_DRAWERS } from './iec.js';
import {
  line,
  polyline,
  drawArrowHead,
  drawPlusMinus,
  drawBubble,
  drawInductorCoils,
  drawUprightText,
} from './primitives.js';

function drawZigzag(ctx) {
  polyline(ctx, [
    [-2, 0],
    [-1.12, 0],
    [-0.93, -0.44],
    [-0.56, 0.44],
    [-0.19, -0.44],
    [0.19, 0.44],
    [0.56, -0.44],
    [0.93, 0.44],
    [1.12, 0],
    [2, 0],
  ]);
}

function drawAnsiAnd(ctx, colors, inverted = false) {
  line(ctx, -3, -1, -1.75, -1);
  line(ctx, -3, 1, -1.75, 1);

  ctx.beginPath();
  ctx.moveTo(-1.75, -1.5);
  ctx.lineTo(0.15, -1.5);
  ctx.arc(0.15, 0, 1.5, -Math.PI / 2, Math.PI / 2, false);
  ctx.lineTo(-1.75, 1.5);
  ctx.closePath();
  ctx.fillStyle = colors.bodyFill;
  ctx.fill();
  ctx.stroke();

  if (inverted) {
    drawBubble(ctx, 1.93, 0, 0.28, colors.bg);
    line(ctx, 2.21, 0, 3, 0);
  } else {
    line(ctx, 1.65, 0, 3, 0);
  }
}

function drawAnsiOr(ctx, colors, { inverted = false, xor = false } = {}) {
  const xBack = xor ? -1.42 : -1.8;
  const xCtrl = xor ? -0.68 : -1.0;
  // Exact curve intersection at y = ±1 for quadratic curve from -1.55 to 1.55
  const leadEnd = xor ? -2.0 : -1.56;
  line(ctx, -3, -1, leadEnd, -1);
  line(ctx, -3, 1, leadEnd, 1);

  if (xor) {
    ctx.beginPath();
    ctx.moveTo(-2.22, -1.55);
    ctx.quadraticCurveTo(-1.48, 0, -2.22, 1.55);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(xBack, -1.55);
  ctx.lineTo(-0.35, -1.55);
  ctx.quadraticCurveTo(0.95, -1.45, 1.72, 0);
  ctx.quadraticCurveTo(0.95, 1.45, -0.35, 1.55);
  ctx.lineTo(xBack, 1.55);
  ctx.quadraticCurveTo(xCtrl, 0, xBack, -1.55);
  ctx.closePath();
  ctx.fillStyle = colors.bodyFill;
  ctx.fill();
  ctx.stroke();

  if (inverted) {
    drawBubble(ctx, 2.0, 0, 0.28, colors.bg);
    line(ctx, 2.28, 0, 3, 0);
  } else {
    line(ctx, 1.72, 0, 3, 0);
  }
}

function drawAnsiBuf(ctx, colors, inverted = false) {
  line(ctx, -3, 0, -1.55, 0);
  ctx.beginPath();
  ctx.moveTo(-1.55, -1.35);
  ctx.lineTo(1.55, 0);
  ctx.lineTo(-1.55, 1.35);
  ctx.closePath();
  ctx.fillStyle = colors.bodyFill;
  ctx.fill();
  ctx.stroke();

  if (inverted) {
    drawBubble(ctx, 1.83, 0, 0.28, colors.bg);
    line(ctx, 2.11, 0, 3, 0);
  } else {
    line(ctx, 1.55, 0, 3, 0);
  }
}

export const ANSI_DRAWERS = {
  ...IEC_DRAWERS,

  R(ctx) {
    drawZigzag(ctx);
  },

  POT(ctx, part) {
    drawZigzag(ctx);
    const pos = Math.max(0, Math.min(1, Number(part?.params?.pos ?? 0.5)));
    const wx = (pos - 0.5) * 1.5;
    polyline(ctx, [[0, -2], [0, -1.18], [wx, -1.18], [wx, -0.52]]);
    drawArrowHead(ctx, wx, -1.12, wx, -0.46, 0.26, true);
  },

  CPOL(ctx) {
    line(ctx, -2, 0, -0.22, 0);
    line(ctx, 0.22, 0, 2, 0);
    ctx.save();
    ctx.lineWidth *= 1.35;
    line(ctx, -0.22, -0.78, -0.22, 0.78);
    ctx.beginPath();
    ctx.arc(0.95, 0, 1.05, Math.PI * 0.76, Math.PI * 1.24, false);
    ctx.stroke();
    ctx.restore();
    drawPlusMinus(ctx, -0.78, -0.6, true, 0.16);
  },

  L(ctx) {
    drawInductorCoils(ctx, -1.12, 1.12, 4, 0.54);
    // Subtle iron-free core underline accent distinguishing ANSI look slightly
    ctx.save();
    ctx.globalAlpha *= 0.45;
    line(ctx, -1.0, -0.58, 1.0, -0.58);
    ctx.restore();
  },

  AND:  (ctx, _p, colors) => drawAnsiAnd(ctx, colors, false),
  NAND: (ctx, _p, colors) => drawAnsiAnd(ctx, colors, true),
  OR:   (ctx, _p, colors) => drawAnsiOr(ctx, colors, { inverted: false, xor: false }),
  NOR:  (ctx, _p, colors) => drawAnsiOr(ctx, colors, { inverted: true, xor: false }),
  XOR:  (ctx, _p, colors) => drawAnsiOr(ctx, colors, { inverted: false, xor: true }),
  XNOR: (ctx, _p, colors) => drawAnsiOr(ctx, colors, { inverted: true, xor: true }),
  BUF:  (ctx, _p, colors) => drawAnsiBuf(ctx, colors, false),
  NOT:  (ctx, _p, colors) => drawAnsiBuf(ctx, colors, true),

  TRIBUF(ctx, part, colors) {
    drawAnsiBuf(ctx, colors, false);
    if (part?.params?.activeLow) {
      line(ctx, 0, -2, 0, -0.92);
      drawBubble(ctx, 0, -0.78, 0.2, colors.bg);
    } else {
      line(ctx, 0, -2, 0, -0.68);
    }
  },

  MUX2(ctx, part, colors) {
    line(ctx, -3, -2, -1.65, -2);
    line(ctx, -3, 0, -1.65, 0);
    line(ctx, -3, 2, -1.65, 2);
    line(ctx, 1.65, 0, 3, 0);
    ctx.beginPath();
    ctx.moveTo(-1.65, -2.55);
    ctx.lineTo(1.65, -1.35);
    ctx.lineTo(1.65, 1.35);
    ctx.lineTo(-1.65, 2.55);
    ctx.closePath();
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.36px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, 0, 'MUX', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.42px "JetBrains Mono", monospace' });
    drawUprightText(ctx, -1.15, -2, '0', lbl);
    drawUprightText(ctx, -1.15, 0, '1', lbl);
    drawUprightText(ctx, -1.15, 2, 'S', lbl);
  },

  MUX4(ctx, part, colors) {
    for (const iy of [-3, -1, 1, 3]) line(ctx, -3, iy, -1.65, iy);
    line(ctx, -1, 4, -1, 3.31);
    line(ctx, 1, 4, 1, 2.59);
    line(ctx, 1.65, 0, 3, 0);
    ctx.beginPath();
    ctx.moveTo(-1.65, -3.55);
    ctx.lineTo(1.65, -2.35);
    ctx.lineTo(1.65, 2.35);
    ctx.lineTo(-1.65, 3.55);
    ctx.closePath();
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.34px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0.1, 0, 'MUX4', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.4px "JetBrains Mono", monospace' });
    ['0', '1', '2', '3'].forEach((t, idx) => drawUprightText(ctx, -1.15, -3 + idx * 2, t, lbl));
    drawUprightText(ctx, -0.95, 2.65, 'S0', lbl);
    drawUprightText(ctx, 1.0, 2.0, 'S1', lbl);
  },
};
