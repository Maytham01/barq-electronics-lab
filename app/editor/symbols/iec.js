/**
 * IEC 60617 (default) vector symbol drawers for every BARQ catalog part.
 * Coordinates are in local world grid units (1 unit = 20 CSS px at zoom 1).
 */

import {
  line,
  polyline,
  drawArrowHead,
  drawPlusMinus,
  drawInductorCoils,
  drawSourceBody,
  drawDiodeBase,
  drawBubble,
  drawUprightText,
  SEG7_PATHS,
  fillPolygon,
} from './primitives.js';

function drawIecGateBox(ctx, part, colors, opts) {
  const { qualifier, inverted = false, singleInput = false } = opts;
  const x0 = -1.75;
  const y0 = -1.55;
  const w = 3.5;
  const h = 3.1;

  // Input leads
  if (singleInput) {
    line(ctx, -3, 0, x0, 0);
  } else {
    line(ctx, -3, -1, x0, -1);
    line(ctx, -3, 1, x0, 1);
  }

  // Body rectangle
  ctx.fillStyle = colors.bodyFill;
  ctx.fillRect(x0, y0, w, h);
  ctx.strokeRect(x0, y0, w, h);

  // Output lead + optional inversion bubble
  if (inverted) {
    drawBubble(ctx, x0 + w + 0.28, 0, 0.28, colors.bg);
    line(ctx, x0 + w + 0.56, 0, 3, 0);
  } else {
    line(ctx, x0 + w, 0, 3, 0);
  }

  drawUprightText(ctx, 0, -0.55, qualifier, {
    rot: part.rot,
    mirror: part.mirror,
    color: colors.stroke,
    font: '600 0.72px "JetBrains Mono", monospace',
  });
}

function drawBjt(ctx, part, colors, isPnp) {
  // Subtle astrolabe halo circle
  ctx.save();
  ctx.strokeStyle = colors.hairline;
  ctx.beginPath();
  ctx.arc(0.15, 0, 1.32, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Base lead and bar
  line(ctx, -2, 0, -0.45, 0);
  ctx.save();
  ctx.lineWidth *= 1.35;
  line(ctx, -0.45, -0.82, -0.45, 0.82);
  ctx.restore();

  // Collector & Emitter leads
  polyline(ctx, [[-0.45, -0.35], [1, -1.15], [1, -2]]);
  polyline(ctx, [[-0.45, 0.35], [1, 1.15], [1, 2]]);

  // Emitter arrow
  if (isPnp) {
    drawArrowHead(ctx, 1, 1.15, -0.15, 0.51, 0.3, true);
  } else {
    drawArrowHead(ctx, -0.45, 0.35, 0.82, 1.05, 0.3, true);
  }
}

function drawMosfet(ctx, part, colors, isPmos) {
  ctx.save();
  ctx.strokeStyle = colors.hairline;
  ctx.beginPath();
  ctx.arc(0.15, 0, 1.32, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Insulated gate
  polyline(ctx, [[-2, 0], [-0.65, 0]]);
  line(ctx, -0.65, -0.78, -0.65, 0.78);

  // 3 broken enhancement channel segments
  line(ctx, -0.3, -0.86, -0.3, -0.36);
  line(ctx, -0.3, -0.22, -0.3, 0.22);
  line(ctx, -0.3, 0.36, -0.3, 0.86);

  // Drain
  polyline(ctx, [[-0.3, -0.62], [1, -0.62], [1, -2]]);
  // Source & bulk tie
  polyline(ctx, [[-0.3, 0.62], [1, 0.62], [1, 2]]);
  polyline(ctx, [[-0.3, 0], [1, 0], [1, 0.62]]);

  // Channel substrate arrow
  if (isPmos) {
    drawArrowHead(ctx, -0.25, 0, 0.62, 0, 0.28, true);
  } else {
    drawArrowHead(ctx, 0.72, 0, -0.2, 0, 0.28, true);
  }
}

function drawClockTriangle(ctx, x, y) {
  ctx.beginPath();
  ctx.moveTo(x, y - 0.3);
  ctx.lineTo(x + 0.45, y);
  ctx.lineTo(x, y + 0.3);
  ctx.stroke();
}

export const IEC_DRAWERS = {
  GND(ctx) {
    line(ctx, 0, 0, 0, 0.68);
    line(ctx, -0.78, 0.68, 0.78, 0.68);
    line(ctx, -0.5, 1.04, 0.5, 1.04);
    line(ctx, -0.22, 1.4, 0.22, 1.4);
  },

  VCC(ctx, part, colors) {
    line(ctx, 0, 0, 0, -1.05);
    polyline(ctx, [[-0.55, -0.65], [0, -1.18], [0.55, -0.65]]);
    line(ctx, -0.62, -1.18, 0.62, -1.18);
  },

  LABEL(ctx, part, colors, opts = {}) {
    const labelText = String(part?.params?.name || 'NET');
    const w = Math.max(1.8, Math.min(4.2, 0.8 + labelText.length * 0.34));
    const lift = Boolean(opts.labelLift);
    const fy = lift ? -0.78 : 0;
    const fx = lift ? 0.55 : 0.45;
    polyline(ctx, [[0, 0], [fx * 0.55, fy], [fx, fy]]);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + 0.42, fy - 0.52);
    ctx.lineTo(fx + w, fy - 0.52);
    ctx.lineTo(fx + w, fy + 0.52);
    ctx.lineTo(fx + 0.42, fy + 0.52);
    ctx.closePath();
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();

    drawUprightText(ctx, fx + 0.2 + w / 2, fy + 0.02, labelText, {
      rot: part.rot,
      mirror: part.mirror,
      color: colors.stroke,
      font: '600 0.46px "JetBrains Mono", monospace',
    });
  },

  R(ctx, part, colors) {
    line(ctx, -2, 0, -1.02, 0);
    line(ctx, 1.02, 0, 2, 0);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(-1.02, -0.36, 2.04, 0.72);
    ctx.strokeRect(-1.02, -0.36, 2.04, 0.72);
  },

  POT(ctx, part, colors) {
    line(ctx, -2, 0, -1.02, 0);
    line(ctx, 1.02, 0, 2, 0);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(-1.02, -0.36, 2.04, 0.72);
    ctx.strokeRect(-1.02, -0.36, 2.04, 0.72);
    // Wiper shaft from (0, -2) to dynamic position along resistor body
    const pos = Math.max(0, Math.min(1, Number(part?.params?.pos ?? 0.5)));
    const wx = (pos - 0.5) * 1.4;
    polyline(ctx, [[0, -2], [0, -1.15], [wx, -1.15], [wx, -0.44]]);
    drawArrowHead(ctx, wx, -1.1, wx, -0.4, 0.26, true);
  },

  C(ctx) {
    line(ctx, -2, 0, -0.22, 0);
    line(ctx, 0.22, 0, 2, 0);
    ctx.save();
    ctx.lineWidth *= 1.35;
    line(ctx, -0.22, -0.78, -0.22, 0.78);
    line(ctx, 0.22, -0.78, 0.22, 0.78);
    ctx.restore();
  },

  CPOL(ctx, part, colors) {
    line(ctx, -2, 0, -0.25, 0);
    line(ctx, 0.25, 0, 2, 0);
    // IEC polarized: open + rectangle on left, solid filled - plate on right
    ctx.strokeRect(-0.42, -0.78, 0.22, 1.56);
    ctx.fillStyle = colors.stroke;
    ctx.fillRect(0.2, -0.78, 0.22, 1.56);
    drawPlusMinus(ctx, -0.82, -0.58, true, 0.16);
  },

  L(ctx) {
    drawInductorCoils(ctx, -1.12, 1.12, 4, 0.5);
  },

  XFMR(ctx, part, colors) {
    // Primary coil (left) vertical along x = -0.72
    polyline(ctx, [[-2, -1], [-0.72, -1]]);
    polyline(ctx, [[-2, 1], [-0.72, 1]]);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const cy = -0.75 + i * 0.5;
      ctx.arc(-0.72, cy, 0.25, -Math.PI / 2, Math.PI / 2, false);
    }
    ctx.stroke();

    // Secondary coil (right) vertical along x = 0.72
    polyline(ctx, [[2, -1], [0.72, -1]]);
    polyline(ctx, [[2, 1], [0.72, 1]]);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const cy = -0.75 + i * 0.5;
      ctx.arc(0.72, cy, 0.25, Math.PI / 2, -Math.PI / 2, false);
    }
    ctx.stroke();

    // Dual laminated core lines
    line(ctx, -0.14, -1.15, -0.14, 1.15);
    line(ctx, 0.14, -1.15, 0.14, 1.15);

    // Polarity dots
    ctx.fillStyle = colors.stroke;
    ctx.beginPath();
    ctx.arc(-1.15, -0.7, 0.12, 0, Math.PI * 2);
    ctx.arc(1.15, -0.7, 0.12, 0, Math.PI * 2);
    ctx.fill();
  },

  VDC(ctx) {
    drawSourceBody(ctx, 0.88);
    drawPlusMinus(ctx, 0, -0.4, true, 0.19);
    drawPlusMinus(ctx, 0, 0.44, false, 0.19);
  },

  BAT(ctx) {
    line(ctx, 0, -2, 0, -0.45);
    line(ctx, 0, 0.45, 0, 2);
    line(ctx, -0.72, -0.45, 0.72, -0.45);
    ctx.save();
    ctx.lineWidth *= 1.8;
    line(ctx, -0.36, -0.14, 0.36, -0.14);
    ctx.restore();
    line(ctx, -0.72, 0.16, 0.72, 0.16);
    ctx.save();
    ctx.lineWidth *= 1.8;
    line(ctx, -0.36, 0.45, 0.36, 0.45);
    ctx.restore();
    drawPlusMinus(ctx, -0.58, -0.82, true, 0.16);
  },

  IDC(ctx) {
    drawSourceBody(ctx, 0.88);
    line(ctx, 0, -0.48, 0, 0.48);
    drawArrowHead(ctx, 0, -0.48, 0, 0.54, 0.26, true);
  },

  VSIN(ctx) {
    drawSourceBody(ctx, 0.88);
    ctx.beginPath();
    ctx.moveTo(-0.52, 0);
    ctx.bezierCurveTo(-0.26, -0.58, 0, -0.58, 0, 0);
    ctx.bezierCurveTo(0, 0.58, 0.26, 0.58, 0.52, 0);
    ctx.stroke();
    drawPlusMinus(ctx, 0, -0.54, true, 0.13);
  },

  VPULSE(ctx) {
    drawSourceBody(ctx, 0.88);
    polyline(ctx, [
      [-0.56, 0.28],
      [-0.3, 0.28],
      [-0.3, -0.28],
      [0.2, -0.28],
      [0.2, 0.28],
      [0.56, 0.28],
    ]);
    drawPlusMinus(ctx, 0.36, -0.52, true, 0.12);
  },

  VPWL(ctx) {
    drawSourceBody(ctx, 0.88);
    polyline(ctx, [
      [-0.54, 0.3],
      [-0.18, -0.28],
      [0.18, 0.14],
      [0.54, -0.22],
    ]);
  },

  FGEN(ctx) {
    drawSourceBody(ctx, 0.88);
    // Upper crisp sine wave + lower crisp square step (readable at every scale)
    ctx.beginPath();
    ctx.moveTo(-0.46, -0.22);
    ctx.bezierCurveTo(-0.23, -0.62, 0, -0.62, 0, -0.22);
    ctx.bezierCurveTo(0, 0.18, 0.23, 0.18, 0.46, -0.22);
    ctx.stroke();
    polyline(ctx, [
      [-0.44, 0.44],
      [-0.22, 0.44],
      [-0.22, 0.16],
      [0.22, 0.16],
      [0.22, 0.44],
      [0.44, 0.44],
    ]);
  },

  E(ctx, part, colors) {
    // Pins: cp(-2,-1), cn(-2,1), p(2,-1), n(2,1)
    polyline(ctx, [[-2, -1], [-1.15, -1], [-0.6, -0.45]]);
    polyline(ctx, [[-2, 1], [-1.15, 1], [-0.6, 0.45]]);
    polyline(ctx, [[2, -1], [1.15, -1], [0.6, -0.45]]);
    polyline(ctx, [[2, 1], [1.15, 1], [0.6, 0.45]]);
    ctx.beginPath();
    ctx.moveTo(0, -1.15);
    ctx.lineTo(1.15, 0);
    ctx.lineTo(0, 1.15);
    ctx.lineTo(-1.15, 0);
    ctx.closePath();
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    drawPlusMinus(ctx, 0.3, -0.35, true, 0.14);
    drawPlusMinus(ctx, 0.3, 0.35, false, 0.14);
  },

  G(ctx, part, colors) {
    polyline(ctx, [[-2, -1], [-1.15, -1], [-0.6, -0.45]]);
    polyline(ctx, [[-2, 1], [-1.15, 1], [-0.6, 0.45]]);
    polyline(ctx, [[2, -1], [1.15, -1], [0.6, -0.45]]);
    polyline(ctx, [[2, 1], [1.15, 1], [0.6, 0.45]]);
    ctx.beginPath();
    ctx.moveTo(0, -1.15);
    ctx.lineTo(1.15, 0);
    ctx.lineTo(0, 1.15);
    ctx.lineTo(-1.15, 0);
    ctx.closePath();
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    line(ctx, 0, -0.45, 0, 0.45);
    drawArrowHead(ctx, 0, -0.45, 0, 0.5, 0.24, true);
  },

  F(ctx, part, colors) {
    line(ctx, 0, -2, 0, -1.05);
    line(ctx, 0, 1.05, 0, 2);
    ctx.beginPath();
    ctx.moveTo(0, -1.05);
    ctx.lineTo(0.95, 0);
    ctx.lineTo(0, 1.05);
    ctx.lineTo(-0.95, 0);
    ctx.closePath();
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    line(ctx, 0, -0.42, 0, 0.42);
    drawArrowHead(ctx, 0, -0.42, 0, 0.48, 0.22, true);
  },

  H(ctx, part, colors) {
    line(ctx, 0, -2, 0, -1.05);
    line(ctx, 0, 1.05, 0, 2);
    ctx.beginPath();
    ctx.moveTo(0, -1.05);
    ctx.lineTo(0.95, 0);
    ctx.lineTo(0, 1.05);
    ctx.lineTo(-0.95, 0);
    ctx.closePath();
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    drawPlusMinus(ctx, 0, -0.34, true, 0.14);
    drawPlusMinus(ctx, 0, 0.36, false, 0.14);
  },

  D(ctx) {
    drawDiodeBase(ctx, false, false);
  },

  ZD(ctx) {
    drawDiodeBase(ctx, true, false);
  },

  LED(ctx) {
    drawDiodeBase(ctx, false, true);
  },

  NPN(ctx, part, colors) {
    drawBjt(ctx, part, colors, false);
  },

  PNP(ctx, part, colors) {
    drawBjt(ctx, part, colors, true);
  },

  NMOS(ctx, part, colors) {
    drawMosfet(ctx, part, colors, false);
  },

  PMOS(ctx, part, colors) {
    drawMosfet(ctx, part, colors, true);
  },

  OPAMP(ctx, part, colors) {
    line(ctx, -3, -1, -1.75, -1);
    line(ctx, -3, 1, -1.75, 1);
    line(ctx, 1.85, 0, 3, 0);

    ctx.beginPath();
    ctx.moveTo(-1.75, -1.72);
    ctx.lineTo(1.85, 0);
    ctx.lineTo(-1.75, 1.72);
    ctx.closePath();
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();

    drawPlusMinus(ctx, -1.2, -1, true, 0.18);
    drawPlusMinus(ctx, -1.2, 1, false, 0.18);
  },

  TIMER555(ctx, part, colors) {
    const x0 = -2.05;
    const y0 = -3.05;
    const w = 4.1;
    const h = 6.1;

    // Leads
    line(ctx, 0, 4, 0, y0 + h);          // gnd
    line(ctx, -3, -2, x0, -2);           // trig
    line(ctx, 3, 0, x0 + w, 0);          // out
    line(ctx, 1, -4, 1, y0);             // reset
    line(ctx, -3, 2, x0, 2);             // ctrl
    line(ctx, -3, 0, x0, 0);             // thr
    line(ctx, 3, -2, x0 + w, -2);        // dis
    line(ctx, -1, -4, -1, y0);           // vcc

    // IC body + Pin-1 notch
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    ctx.beginPath();
    ctx.arc(0, y0, 0.42, 0, Math.PI, false);
    ctx.stroke();

    drawUprightText(ctx, 0, 1.35, '555', {
      rot: part.rot,
      mirror: part.mirror,
      color: colors.stroke,
      font: '700 0.62px "JetBrains Mono", monospace',
    });

    const lblOpts = {
      rot: part.rot,
      mirror: part.mirror,
      color: colors.labelMuted,
      font: '500 0.34px "JetBrains Mono", monospace',
    };
    drawUprightText(ctx, -1.35, -2, 'TRG', lblOpts);
    drawUprightText(ctx, -1.35, 0, 'THR', lblOpts);
    drawUprightText(ctx, -1.3, 2, 'CTL', lblOpts);
    drawUprightText(ctx, 1.35, -2, 'DIS', lblOpts);
    drawUprightText(ctx, 1.35, 0, 'OUT', lblOpts);
    drawUprightText(ctx, -1, -2.55, 'VCC', lblOpts);
    drawUprightText(ctx, 1, -2.55, 'RST', lblOpts);
    drawUprightText(ctx, 0, 2.6, 'GND', lblOpts);
  },

  SW(ctx, part, colors) {
    const closed = Boolean(part?.params?.closed);
    line(ctx, -2, 0, -0.82, 0);
    line(ctx, 0.82, 0, 2, 0);
    ctx.fillStyle = colors.bg;
    for (const cx of [-0.82, 0.82]) {
      ctx.beginPath();
      ctx.arc(cx, 0, 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.save();
    ctx.lineWidth *= 1.2;
    if (closed) {
      line(ctx, -0.82, 0, 0.82, 0);
    } else {
      line(ctx, -0.82, 0, 0.72, -0.78);
    }
    ctx.restore();
  },

  PB(ctx, part, colors) {
    const closed = Boolean(part?.params?.closed);
    line(ctx, -2, 0, -0.82, 0);
    line(ctx, 0.82, 0, 2, 0);
    ctx.fillStyle = colors.bg;
    for (const cx of [-0.82, 0.82]) {
      ctx.beginPath();
      ctx.arc(cx, 0, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const barY = closed ? -0.14 : -0.62;
    line(ctx, -0.92, barY, 0.92, barY);
    line(ctx, 0, barY, 0, barY - 0.36);
    line(ctx, -0.38, barY - 0.36, 0.38, barY - 0.36);
  },

  SPDT(ctx, part, colors) {
    const pos = part?.params?.pos === 'b' ? 'b' : 'a';
    line(ctx, -2, 0, -0.88, 0);
    line(ctx, 0.92, -1, 2, -1);
    line(ctx, 0.92, 1, 2, 1);
    ctx.fillStyle = colors.bg;
    for (const [cx, cy] of [[-0.88, 0], [0.92, -1], [0.92, 1]]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.save();
    ctx.lineWidth *= 1.2;
    line(ctx, -0.88, 0, 0.86, pos === 'b' ? 0.94 : -0.94);
    ctx.restore();
  },

  LAMP(ctx, part, colors) {
    line(ctx, -2, 0, -0.86, 0);
    line(ctx, 0.86, 0, 2, 0);
    ctx.beginPath();
    ctx.arc(0, 0, 0.86, 0, Math.PI * 2);
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    const r = 0.61;
    line(ctx, -r, -r, r, r);
    line(ctx, -r, r, r, -r);
  },

  AMMETER(ctx, part, colors) {
    line(ctx, -2, 0, -0.88, 0);
    line(ctx, 0.88, 0, 2, 0);
    ctx.beginPath();
    ctx.arc(0, 0, 0.88, 0, Math.PI * 2);
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    drawUprightText(ctx, 0, 0.04, 'A', {
      rot: part.rot,
      mirror: part.mirror,
      color: colors.stroke,
      font: '700 0.7px "JetBrains Mono", monospace',
    });
    drawPlusMinus(ctx, -1.25, -0.42, true, 0.13);
  },

  AND:  (ctx, part, colors) => drawIecGateBox(ctx, part, colors, { qualifier: '&' }),
  OR:   (ctx, part, colors) => drawIecGateBox(ctx, part, colors, { qualifier: '≥1' }),
  NAND: (ctx, part, colors) => drawIecGateBox(ctx, part, colors, { qualifier: '&', inverted: true }),
  NOR:  (ctx, part, colors) => drawIecGateBox(ctx, part, colors, { qualifier: '≥1', inverted: true }),
  XOR:  (ctx, part, colors) => drawIecGateBox(ctx, part, colors, { qualifier: '=1' }),
  XNOR: (ctx, part, colors) => drawIecGateBox(ctx, part, colors, { qualifier: '=1', inverted: true }),
  BUF:  (ctx, part, colors) => drawIecGateBox(ctx, part, colors, { qualifier: '1', singleInput: true }),
  NOT:  (ctx, part, colors) => drawIecGateBox(ctx, part, colors, { qualifier: '1', singleInput: true, inverted: true }),

  TRIBUF(ctx, part, colors) {
    const x0 = -1.75, y0 = -1.55, w = 3.5, h = 3.1;
    line(ctx, -3, 0, x0, 0);
    line(ctx, x0 + w, 0, 3, 0);
    if (part?.params?.activeLow) {
      line(ctx, 0, -2, 0, y0 - 0.24);
      drawBubble(ctx, 0, y0 - 0.14, 0.2, colors.bg);
    } else {
      line(ctx, 0, -2, 0, y0);
    }
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    drawUprightText(ctx, 0, -0.35, '1', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '600 0.72px "JetBrains Mono", monospace' });
    drawUprightText(ctx, 0, 0.7, '▽', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '600 0.56px "JetBrains Mono", monospace' });
  },

  TFF(ctx, part, colors) {
    const x0 = -1.95, y0 = -1.7, w = 3.9, h = 3.4;
    line(ctx, -3, -1, x0, -1);
    line(ctx, -3, 1, x0, 1);
    line(ctx, -1, -2, -1, y0);
    line(ctx, 1, -2, 1, y0);
    line(ctx, x0 + w, -1, 3, -1);
    line(ctx, x0 + w + 0.48, 1, 3, 1);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    drawBubble(ctx, x0 + w + 0.24, 1, 0.24, colors.bg);
    drawClockTriangle(ctx, x0, 1);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '600 0.44px "JetBrains Mono", monospace' };
    drawUprightText(ctx, -1.35, -1, 'T', lbl);
    drawUprightText(ctx, -1, -1.25, 'S', { ...lbl, font: '500 0.34px "JetBrains Mono", monospace', color: colors.labelMuted });
    drawUprightText(ctx, 1, -1.25, 'R', { ...lbl, font: '500 0.34px "JetBrains Mono", monospace', color: colors.labelMuted });
    drawUprightText(ctx, 1.35, -1, 'Q', lbl);
    drawUprightText(ctx, 1.3, 1, 'Q̅', lbl);
  },

  SRLATCH(ctx, part, colors) {
    const x0 = -1.95, y0 = -1.7, w = 3.9, h = 3.4;
    line(ctx, -3, -1, x0, -1);
    line(ctx, -3, 1, x0, 1);
    line(ctx, x0 + w, -1, 3, -1);
    line(ctx, x0 + w + 0.48, 1, 3, 1);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    drawBubble(ctx, x0 + w + 0.24, 1, 0.24, colors.bg);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '600 0.46px "JetBrains Mono", monospace' };
    drawUprightText(ctx, -1.35, -1, 'S', lbl);
    drawUprightText(ctx, -1.35, 1, 'R', lbl);
    drawUprightText(ctx, 1.35, -1, 'Q', lbl);
    drawUprightText(ctx, 1.3, 1, 'Q̅', lbl);
  },

  BCD7SEG(ctx, part, colors) {
    const x0 = -1.95, y0 = -3.72, w = 3.9, h = 7.44;
    for (const dy of [-3, -1, 1, 3]) line(ctx, -3, dy, x0, dy);
    line(ctx, -1, -4, -1, y0);
    line(ctx, 1, -4, 1, y0);
    for (let y = -3; y <= 3; y++) line(ctx, x0 + w, y, 3, y);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.31px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, -0.55, 'BCD', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.44px "JetBrains Mono", monospace' });
    drawUprightText(ctx, 0, 0.25, '7SEG', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '600 0.35px "JetBrains Mono", monospace' });
    drawUprightText(ctx, -0.82, -3.35, 'LT', lbl);
    drawUprightText(ctx, 0.82, -3.35, 'BI', lbl);
    ['D0', 'D1', 'D2', 'D3'].forEach((t, idx) => drawUprightText(ctx, -1.48, -3 + idx * 2, t, lbl));
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'].forEach((t, idx) => drawUprightText(ctx, 1.58, -3 + idx, t, lbl));
  },

  SHIFT8(ctx, part, colors) {
    const x0 = -1.95, y0 = -4.55, w = 3.9, h = 9.1;
    for (const iy of [-2, 0, 2]) line(ctx, -3, iy, x0, iy);
    for (const qy of [-4, -3, -2, -1, 1, 2, 3, 4]) line(ctx, x0 + w, qy, 3, qy);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    drawClockTriangle(ctx, x0, 0);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.34px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, -3.7, 'SHFT8', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.42px "JetBrains Mono", monospace' });
    drawUprightText(ctx, -1.25, -2, 'SIN', lbl);
    drawUprightText(ctx, -1.25, 2, 'RST', lbl);
    ['Q0', 'Q1', 'Q2', 'Q3'].forEach((t, idx) => drawUprightText(ctx, 1.35, -4 + idx, t, lbl));
    ['Q4', 'Q5', 'Q6', 'Q7'].forEach((t, idx) => drawUprightText(ctx, 1.35, 1 + idx, t, lbl));
  },

  MUX2(ctx, part, colors) {
    const x0 = -1.95, y0 = -2.55, w = 3.9, h = 5.1;
    for (const iy of [-2, 0, 2]) line(ctx, -3, iy, x0, iy);
    line(ctx, x0 + w, 0, 3, 0);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.36px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, -1.2, 'MUX', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.46px "JetBrains Mono", monospace' });
    drawUprightText(ctx, -1.3, -2, 'D0', lbl);
    drawUprightText(ctx, -1.3, 0, 'D1', lbl);
    drawUprightText(ctx, -1.3, 2, 'S', lbl);
    drawUprightText(ctx, 1.4, 0, 'Y', lbl);
  },

  MUX4(ctx, part, colors) {
    const x0 = -1.95, y0 = -3.55, w = 3.9, h = 7.1;
    for (const iy of [-3, -1, 1, 3]) line(ctx, -3, iy, x0, iy);
    line(ctx, -1, 4, -1, y0 + h);
    line(ctx, 1, 4, 1, y0 + h);
    line(ctx, x0 + w, 0, 3, 0);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.34px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, -2.0, 'MUX4', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.44px "JetBrains Mono", monospace' });
    ['D0', 'D1', 'D2', 'D3'].forEach((t, idx) => drawUprightText(ctx, -1.3, -3 + idx * 2, t, lbl));
    drawUprightText(ctx, -1, 2.9, 'S0', lbl);
    drawUprightText(ctx, 1, 2.9, 'S1', lbl);
    drawUprightText(ctx, 1.4, 0, 'Y', lbl);
  },

  DEC2TO4(ctx, part, colors) {
    const x0 = -1.95, y0 = -3.55, w = 3.9, h = 7.1;
    for (const iy of [-2, 0, 2]) line(ctx, -3, iy, x0, iy);
    for (const oy of [-3, -1, 1, 3]) line(ctx, x0 + w, oy, 3, oy);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.34px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, -2.3, 'DEC', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.44px "JetBrains Mono", monospace' });
    drawUprightText(ctx, -1.3, -2, 'A0', lbl);
    drawUprightText(ctx, -1.3, 0, 'A1', lbl);
    drawUprightText(ctx, -1.3, 2, 'EN', lbl);
    ['Y0', 'Y1', 'Y2', 'Y3'].forEach((t, idx) => drawUprightText(ctx, 1.35, -3 + idx * 2, t, lbl));
  },

  ADDER4(ctx, part, colors) {
    const x0 = -1.95, y0 = -4.55, w = 3.9, h = 9.1;
    for (const iy of [-4, -3, -2, -1, 1, 2, 3, 4]) line(ctx, -3, iy, x0, iy);
    line(ctx, 0, -5, 0, y0);
    for (const oy of [-3, -1, 1, 3, 4]) line(ctx, x0 + w, oy, 3, oy);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.32px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, -0.1, 'ADD4', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.44px "JetBrains Mono", monospace' });
    drawUprightText(ctx, 0, -3.9, 'CI', lbl);
    ['A0', 'A1', 'A2', 'A3'].forEach((t, idx) => drawUprightText(ctx, -1.35, -4 + idx, t, lbl));
    ['B0', 'B1', 'B2', 'B3'].forEach((t, idx) => drawUprightText(ctx, -1.35, 1 + idx, t, lbl));
    ['S0', 'S1', 'S2', 'S3'].forEach((t, idx) => drawUprightText(ctx, 1.35, -3 + idx * 2, t, lbl));
    drawUprightText(ctx, 1.35, 4, 'CO', lbl);
  },

  COMP4(ctx, part, colors) {
    const x0 = -1.95, y0 = -4.55, w = 3.9, h = 9.1;
    for (const iy of [-4, -3, -2, -1, 1, 2, 3, 4]) line(ctx, -3, iy, x0, iy);
    for (const oy of [-2, 0, 2]) line(ctx, x0 + w, oy, 3, oy);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.32px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, -3.5, 'CMP4', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.42px "JetBrains Mono", monospace' });
    ['A0', 'A1', 'A2', 'A3'].forEach((t, idx) => drawUprightText(ctx, -1.35, -4 + idx, t, lbl));
    ['B0', 'B1', 'B2', 'B3'].forEach((t, idx) => drawUprightText(ctx, -1.35, 1 + idx, t, lbl));
    drawUprightText(ctx, 1.35, -2, '>', lbl);
    drawUprightText(ctx, 1.35, 0, '=', lbl);
    drawUprightText(ctx, 1.35, 2, '<', lbl);
  },

  REG4(ctx, part, colors) {
    const x0 = -1.95, y0 = -3.55, w = 3.9, h = 7.1;
    for (const iy of [-3, -1, 1, 3]) line(ctx, -3, iy, x0, iy);
    line(ctx, -1, -4, -1, y0);
    line(ctx, 1, -4, 1, y0);
    line(ctx, -1, 4, -1, y0 + h);
    for (const oy of [-3, -1, 1, 3]) line(ctx, x0 + w, oy, 3, oy);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    // Upward clock triangle at bottom CLK edge
    ctx.beginPath();
    ctx.moveTo(-1.3, y0 + h);
    ctx.lineTo(-1, y0 + h - 0.45);
    ctx.lineTo(-0.7, y0 + h);
    ctx.stroke();
    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.32px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, 0, 'REG4', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.42px "JetBrains Mono", monospace' });
    ['D0', 'D1', 'D2', 'D3'].forEach((t, idx) => drawUprightText(ctx, -1.35, -3 + idx * 2, t, lbl));
    ['Q0', 'Q1', 'Q2', 'Q3'].forEach((t, idx) => drawUprightText(ctx, 1.35, -3 + idx * 2, t, lbl));
    drawUprightText(ctx, -1, -2.9, 'EN', lbl);
    drawUprightText(ctx, 1, -2.9, 'RST', lbl);
    drawUprightText(ctx, -1, 2.75, 'CLK', lbl);
  },

  DFF(ctx, part, colors) {
    const x0 = -1.95, y0 = -1.7, w = 3.9, h = 3.4;
    line(ctx, -3, -1, x0, -1);
    line(ctx, -3, 1, x0, 1);
    line(ctx, x0 + w, -1, 3, -1);
    line(ctx, x0 + w + 0.48, 1, 3, 1);

    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    drawBubble(ctx, x0 + w + 0.24, 1, 0.24, colors.bg);
    drawClockTriangle(ctx, x0, 1);

    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '600 0.48px "JetBrains Mono", monospace' };
    drawUprightText(ctx, -1.35, -1, 'D', lbl);
    drawUprightText(ctx, 1.35, -1, 'Q', lbl);
    drawUprightText(ctx, 1.3, 1, 'Q̅', lbl);
  },

  JKFF(ctx, part, colors) {
    const x0 = -1.95, y0 = -2.55, w = 3.9, h = 5.1;
    line(ctx, -3, -2, x0, -2);
    line(ctx, -3, 0, x0, 0);
    line(ctx, -3, 2, x0, 2);
    line(ctx, x0 + w, -1, 3, -1);
    line(ctx, x0 + w + 0.48, 1, 3, 1);

    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    drawBubble(ctx, x0 + w + 0.24, 1, 0.24, colors.bg);
    drawClockTriangle(ctx, x0, 0);

    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '600 0.48px "JetBrains Mono", monospace' };
    drawUprightText(ctx, -1.35, -2, 'J', lbl);
    drawUprightText(ctx, -1.35, 2, 'K', lbl);
    drawUprightText(ctx, 1.35, -1, 'Q', lbl);
    drawUprightText(ctx, 1.3, 1, 'Q̅', lbl);
  },

  COUNTER4(ctx, part, colors) {
    const x0 = -1.95, y0 = -3.5, w = 3.9, h = 7.0;
    line(ctx, -3, -1, x0, -1);
    line(ctx, -3, 1, x0, 1);
    for (const qy of [-3, -1, 1, 3]) line(ctx, x0 + w, qy, 3, qy);

    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);
    drawClockTriangle(ctx, x0, -1);

    const lbl = { rot: part.rot, mirror: part.mirror, color: colors.labelMuted, font: '500 0.36px "JetBrains Mono", monospace' };
    drawUprightText(ctx, 0, -2.55, 'CNT4', { rot: part.rot, mirror: part.mirror, color: colors.stroke, font: '700 0.48px "JetBrains Mono", monospace' });
    drawUprightText(ctx, -1.25, 1, 'RST', lbl);
    drawUprightText(ctx, 1.35, -3, 'Q0', lbl);
    drawUprightText(ctx, 1.35, -1, 'Q1', lbl);
    drawUprightText(ctx, 1.35, 1, 'Q2', lbl);
    drawUprightText(ctx, 1.35, 3, 'Q3', lbl);
  },

  CLOCK(ctx, part, colors) {
    line(ctx, 0.95, 0, 2, 0);
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(-1.45, -0.78, 2.4, 1.56);
    ctx.strokeRect(-1.45, -0.78, 2.4, 1.56);
    polyline(ctx, [
      [-1.05, 0.32],
      [-0.65, 0.32],
      [-0.65, -0.32],
      [-0.15, -0.32],
      [-0.15, 0.32],
      [0.35, 0.32],
      [0.35, -0.32],
      [0.6, -0.32],
    ]);
  },

  LOGICIN(ctx, part, colors) {
    const val = Number(part?.params?.value ?? 0) ? 1 : 0;
    line(ctx, 0.95, 0, 2, 0);
    ctx.fillStyle = val ? colors.activeFill : colors.bodyFill;
    ctx.fillRect(-1.45, -0.78, 2.4, 1.56);
    ctx.strokeRect(-1.45, -0.78, 2.4, 1.56);
    drawUprightText(ctx, -0.25, 0.04, String(val), {
      rot: part.rot,
      mirror: part.mirror,
      color: val ? colors.activeText : colors.stroke,
      font: '700 0.78px "JetBrains Mono", monospace',
    });
  },

  LOGICOUT(ctx, part, colors) {
    line(ctx, -2, 0, -0.82, 0);
    ctx.beginPath();
    ctx.arc(0.15, 0, 0.95, 0, Math.PI * 2);
    ctx.fillStyle = colors.bodyFill;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0.15, 0, 0.62, 0, Math.PI * 2);
    ctx.stroke();
  },

  SEG7(ctx, part, colors) {
    const x0 = -1.95, y0 = -3.5, w = 3.9, h = 7.0;
    for (let y = -3; y <= 3; y++) {
      line(ctx, -3, y, x0, y);
    }
    ctx.fillStyle = colors.bodyFill;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeRect(x0, y0, w, h);

    // Unlit engraved segment beds
    ctx.fillStyle = colors.segOff;
    for (const pts of Object.values(SEG7_PATHS)) {
      fillPolygon(ctx, pts);
    }
  },
};
