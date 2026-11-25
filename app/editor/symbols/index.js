/**
 * BARQ Symbol Renderer & Cache Entry Point.
 * Renders all IEC (default) and ANSI schematic symbols with HiDPI bitmap caching,
 * open/closed pin circles, JetBrains Mono designator + value labels,
 * and live simulation overlays (LED bloom, LAMP glow, SEG7, LOGICOUT).
 */

import { allPinsWorld, partWorldBBox, normalizeRot } from '../geometry.js';
import { formatEng } from '../adapter.js';
import { IEC_DRAWERS } from './iec.js';
import { ANSI_DRAWERS } from './ansi.js';
import { SymbolBitmapCache } from './cache.js';
import { SEG7_PATHS, fillPolygon } from './primitives.js';

export const globalSymbolCache = new SymbolBitmapCache(480);

export function clearSymbolCache() {
  globalSymbolCache.clear();
}

export function getSymbolCacheStats() {
  return globalSymbolCache.stats();
}

export function hasSymbolDrawer(type, standard = 'iec') {
  const table = standard === 'ansi' ? ANSI_DRAWERS : IEC_DRAWERS;
  return typeof table[type] === 'function';
}

const LED_COLORS = {
  red: '#FF5D73',
  green: '#57D9A3',
  blue: '#5BA8FF',
  yellow: '#F2C14E',
  white: '#FFF6E0',
};

export function resolveCanvasColors(theme = 'night', styleSource = null) {
  const isDay = theme === 'day';
  const readVar = (name, fallback) => {
    if (!styleSource) return fallback;
    const v = styleSource.getPropertyValue(name)?.trim();
    return v || fallback;
  };
  return {
    themeKey: isDay ? 'day' : 'night',
    bg: readVar('--sky-0', isDay ? '#F4EFE4' : '#070A12'),
    panel: readVar('--sky-1', isDay ? '#EDE6D6' : '#0C1120'),
    stroke: readVar('--brass', isDay ? '#8A6424' : '#C8A15A'),
    strokeBright: readVar('--brass-2', isDay ? '#6B4B16' : '#E6C887'),
    ink: readVar('--ink', isDay ? '#1B1A17' : '#E9E4D8'),
    ink2: readVar('--ink-2', isDay ? '#5B574D' : '#A9A69C'),
    line: readVar('--line', isDay ? 'rgba(27,26,23,0.12)' : 'rgba(233,228,216,0.10)'),
    bodyFill: isDay ? 'rgba(237, 230, 214, 0.72)' : 'rgba(12, 17, 32, 0.85)',
    hairline: isDay ? 'rgba(138, 100, 36, 0.34)' : 'rgba(200, 161, 90, 0.36)',
    labelMuted: isDay ? 'rgba(91, 87, 77, 0.9)' : 'rgba(233, 228, 216, 0.72)',
    activeFill: isDay ? 'rgba(15, 155, 142, 0.18)' : 'rgba(47, 211, 198, 0.20)',
    activeText: isDay ? '#0D8C80' : '#2FD3C6',
    segOff: isDay ? 'rgba(27, 26, 23, 0.09)' : 'rgba(233, 228, 216, 0.08)',
    segOn: isDay ? '#D94D22' : '#FF7B4A',
    ok: readVar('--ok', isDay ? '#178257' : '#57D9A3'),
    warn: readVar('--warn', isDay ? '#A87308' : '#F2C14E'),
    error: readVar('--error', isDay ? '#C72D44' : '#FF5D73'),
    info: readVar('--info', isDay ? '#2864BA' : '#7FB3FF'),
    vTeal: readVar('--v-teal', isDay ? '#0F9B8E' : '#2FD3C6'),
    vGold: readVar('--v-gold', isDay ? '#C2860A' : '#F2C14E'),
    vPos: readVar('--v-pos', isDay ? '#D94D22' : '#FF6A3D'),
    vNeg: readVar('--v-neg', isDay ? '#6A48E8' : '#8C6BFF'),
    vZero: readVar('--v-zero', isDay ? '#546080' : '#2B3A67'),
  };
}

/**
 * Format the primary engineering value label shown next to a part on the schematic.
 */
export function primaryValueText(part, def) {
  if (!part || !def) return '';
  const p = part.params || {};
  switch (part.type) {
    case 'R':
    case 'POT':
      return formatEng(Number(p.R ?? 1000), 'Ω');
    case 'C':
    case 'CPOL':
      return formatEng(Number(p.C ?? 1e-6), 'F');
    case 'L':
      return formatEng(Number(p.L ?? 1e-3), 'H');
    case 'XFMR':
      return `1:${formatEng(Number(p.n ?? 1), '')}`;
    case 'VDC':
    case 'BAT':
    case 'VCC':
      return formatEng(Number(p.V ?? 5), 'V');
    case 'IDC':
      return formatEng(Number(p.I ?? 0.01), 'A');
    case 'VSIN':
      return `${formatEng(Number(p.VA ?? 5), 'V')} ${formatEng(Number(p.f ?? 1000), 'Hz')}`;
    case 'FGEN':
      return `${p.wave ?? 'sine'} ${formatEng(Number(p.f ?? 1000), 'Hz')}`;
    case 'VPULSE':
      return `${formatEng(Number(p.V2 ?? 5), 'V')} ${formatEng(Number(p.PER ?? 1e-3), 's')}`;
    case 'CLOCK':
      return formatEng(Number(p.f ?? 1), 'Hz');
    case 'D':
    case 'ZD':
    case 'NPN':
    case 'PNP':
    case 'NMOS':
    case 'PMOS':
    case 'OPAMP':
      return String(p.model ?? '');
    case 'LED':
      return String(p.color ?? 'red');
    case 'E':
    case 'G':
    case 'F':
    case 'H':
      return `×${formatEng(Number(p.gain ?? 1), '')}`;
    case 'LAMP':
      return `${formatEng(Number(p.Vr ?? 12), 'V')}`;
    case 'GND':
    case 'LABEL':
    case 'TIMER555':
    case 'AMMETER':
    case 'SW':
    case 'PB':
    case 'SPDT':
    case 'LOGICIN':
    case 'LOGICOUT':
    case 'SEG7':
      return '';
    default:
      return '';
  }
}

/**
 * Draw dynamic simulation overlays (LED glow, LAMP glow, SEG7 segments, LOGICOUT indicator,
 * interactive POT knob dot) on top of cached symbol artwork.
 */
function drawDynamicOverlay(ctx, part, colors, opts) {
  const { displayVal, netDigitalVal, interactiveActive, zoom = 1 } = opts;
  const rot = normalizeRot(part.rot || 0);

  if (part.type === 'LED') {
    const level = typeof displayVal === 'number' ? displayVal : (displayVal?.brightness ?? 0);
    if (level > 0.02) {
      const col = LED_COLORS[part.params?.color] || LED_COLORS.red;
      ctx.save();
      ctx.translate(part.x, part.y);
      ctx.globalAlpha = Math.min(0.85, 0.25 + level * 0.65);
      const grad = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1.85);
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 1.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (part.type === 'LAMP') {
    const level = typeof displayVal === 'number' ? displayVal : (displayVal?.brightness ?? 0);
    if (level > 0.02) {
      ctx.save();
      ctx.translate(part.x, part.y);
      ctx.globalAlpha = Math.min(0.9, 0.25 + level * 0.7);
      const grad = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1.75);
      grad.addColorStop(0, '#FFF6E0');
      grad.addColorStop(0.45, '#FFB36B');
      grad.addColorStop(1, 'rgba(255,179,107,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 1.75, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (part.type === 'SEG7') {
    const activeSegs = extractSeg7Active(displayVal);
    if (activeSegs.size > 0) {
      ctx.save();
      ctx.translate(part.x, part.y);
      if (rot) ctx.rotate((rot * Math.PI) / 180);
      if (part.mirror) ctx.scale(-1, 1);
      ctx.fillStyle = colors.segOn;
      for (const seg of activeSegs) {
        if (SEG7_PATHS[seg]) fillPolygon(ctx, SEG7_PATHS[seg]);
      }
      ctx.restore();
    }
  } else if (part.type === 'LOGICOUT') {
    const dVal = displayVal !== undefined ? displayVal : netDigitalVal;
    let fill = null;
    let glyph = '';
    if (dVal === 1 || dVal === '1') {
      fill = colors.vTeal;
      glyph = '1';
    } else if (dVal === 0 || dVal === '0') {
      fill = colors.vZero;
      glyph = '0';
    } else if (dVal === 2 || dVal === 'X') {
      fill = colors.warn;
      glyph = 'X';
    } else if (dVal === 3 || dVal === 'Z') {
      fill = colors.ink2;
      glyph = 'Z';
    }
    if (fill) {
      ctx.save();
      ctx.translate(part.x, part.y);
      if (rot) ctx.rotate((rot * Math.PI) / 180);
      if (part.mirror) ctx.scale(-1, 1);
      ctx.beginPath();
      ctx.arc(0.15, 0, 0.56, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.globalAlpha = 0.85;
      ctx.fill();
      if (part.mirror) ctx.scale(-1, 1);
      if (rot) ctx.rotate((-rot * Math.PI) / 180);
      ctx.scale(1 / 20, 1 / 20);
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillStyle = colors.bg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(glyph, 0, 0.5);
      ctx.restore();
    }
  } else if (part.type === 'POT') {
    // Tactile brass wiper slider knob indicator
    const pos = Math.max(0, Math.min(1, Number(part.params?.pos ?? 0.5)));
    const lx = (pos - 0.5) * 1.4;
    const ly = -1.15;
    ctx.save();
    ctx.translate(part.x, part.y);
    if (rot) ctx.rotate((rot * Math.PI) / 180);
    if (part.mirror) ctx.scale(-1, 1);
    ctx.beginPath();
    ctx.arc(lx, ly, interactiveActive ? 0.25 : 0.18, 0, Math.PI * 2);
    ctx.fillStyle = interactiveActive ? colors.strokeBright : colors.stroke;
    ctx.fill();
    ctx.restore();
  }

  // Subtle brass hover/active halo for interactive controls during sim
  if (interactiveActive && zoom >= 0.45) {
    ctx.save();
    ctx.translate(part.x, part.y);
    ctx.strokeStyle = colors.strokeBright;
    ctx.lineWidth = 1.2 / (20 * zoom);
    ctx.setLineDash([0.16, 0.14]);
    ctx.beginPath();
    ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function extractSeg7Active(displayVal) {
  const out = new Set();
  if (!displayVal) return out;
  const order = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  if (typeof displayVal === 'string') {
    for (let i = 0; i < 7; i++) if (displayVal[i] === '1') out.add(order[i]);
    return out;
  }
  if (Array.isArray(displayVal)) {
    for (let i = 0; i < 7; i++) if (displayVal[i]) out.add(order[i]);
    return out;
  }
  if (typeof displayVal === 'object') {
    for (const k of order) if (displayVal[k]) out.add(k);
    if (Array.isArray(displayVal.segments)) {
      for (let i = 0; i < 7; i++) if (displayVal.segments[i]) out.add(order[i]);
    }
  }
  return out;
}

/**
 * Draw pin end circles: open circle (--sky-0 core + brass ring) when floating,
 * solid filled brass dot when connected to another pin or wire.
 */
function drawPartPins(ctx, part, def, colors, opts) {
  const { connectedPinKeys, hoverPin, zoom = 1, ghost = false } = opts;
  const pins = allPinsWorld(part, def);
  if (pins.length === 0) return;

  const r = Math.max(0.14, 3.1 / (20 * zoom));
  const strokeW = Math.max(0.055, 1.25 / (20 * zoom));

  ctx.save();
  if (ghost) ctx.globalAlpha *= 0.7;
  ctx.lineWidth = strokeW;

  for (const pin of pins) {
    const isConnected = connectedPinKeys?.has(`${part.id}.${pin.id}`);
    const isHovered = hoverPin && hoverPin.id === part.id && hoverPin.pin === pin.id;
    ctx.beginPath();
    ctx.arc(pin.x, pin.y, isHovered ? r * 1.4 : r, 0, Math.PI * 2);
    if (isHovered) {
      ctx.fillStyle = colors.strokeBright;
      ctx.fill();
      ctx.strokeStyle = colors.bg;
      ctx.stroke();
    } else if (isConnected) {
      ctx.fillStyle = colors.stroke;
      ctx.fill();
    } else {
      ctx.fillStyle = colors.bg;
      ctx.fill();
      ctx.strokeStyle = colors.stroke;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Draw crisp reference designator (`R1`) and primary value (`1 kΩ`) in JetBrains Mono.
 * Font size is clamped to 11–15 CSS px on screen regardless of zoom level.
 */
function drawPartLabels(ctx, part, def, colors, opts) {
  const { zoom = 1, selected = false, ghost = false } = opts;
  if (zoom < 0.42 || ghost) return;
  if (part.type === 'LABEL') return; // LABEL renders its net name inside its flag

  const box = partWorldBBox(part, def);
  const valStr = primaryValueText(part, def);
  const showId = part.type !== 'GND' && part.type !== 'VCC';

  if (!showId && !valStr) return;

  const offX = part.label?.dx ?? 0;
  const offY = part.label?.dy ?? 0;

  // Smart placement: horizontal parts get text centered above; tall/vertical parts get text to right
  const isTall = box.h > box.w * 1.15;
  let anchorX = box.x + box.w / 2 + offX;
  let anchorY = box.y - 0.25 + offY;
  let align = 'center';
  let baseline = 'bottom';

  if (part.type === 'VCC') {
    anchorX = box.x + box.w / 2 + offX;
    anchorY = box.y + 0.55 + offY;
    baseline = 'bottom';
  } else if (isTall) {
    anchorX = box.x + box.w + 0.28 + offX;
    anchorY = box.y + box.h / 2 + offY;
    align = 'left';
    baseline = 'middle';
  }

  ctx.save();
  ctx.translate(anchorX, anchorY);
  // Cancel world transform (zoom * 20) so label typography renders in fixed CSS pixels (11–15 px)
  const invScale = 1 / (20 * zoom);
  ctx.scale(invScale, invScale);

  const idPx = Math.max(11, Math.min(15, Math.round(10.5 + zoom * 1.5)));
  const valPx = Math.max(11, Math.min(14, idPx - 1));
  ctx.textAlign = align;
  ctx.textBaseline = baseline;

  if (isTall) {
    if (showId && valStr) {
      ctx.font = `600 ${idPx}px "JetBrains Mono", monospace`;
      ctx.fillStyle = selected ? colors.strokeBright : colors.ink;
      ctx.fillText(part.id, 0, -Math.round(idPx * 0.62));
      ctx.font = `400 ${valPx}px "JetBrains Mono", monospace`;
      ctx.fillStyle = colors.ink2;
      ctx.fillText(valStr, 0, Math.round(valPx * 0.65));
    } else {
      ctx.font = `600 ${idPx}px "JetBrains Mono", monospace`;
      ctx.fillStyle = selected ? colors.strokeBright : colors.ink2;
      ctx.fillText(showId ? part.id : valStr, 0, 0);
    }
  } else if (showId && valStr) {
    ctx.font = `600 ${idPx}px "JetBrains Mono", monospace`;
    const idW = ctx.measureText(part.id).width;
    ctx.font = `400 ${valPx}px "JetBrains Mono", monospace`;
    const valW = ctx.measureText(valStr).width;
    const gap = 6;
    const totalW = idW + gap + valW;
    const startX = -totalW / 2;

    ctx.textAlign = 'left';
    ctx.font = `600 ${idPx}px "JetBrains Mono", monospace`;
    ctx.fillStyle = selected ? colors.strokeBright : colors.ink;
    ctx.fillText(part.id, startX, 0);

    ctx.font = `400 ${valPx}px "JetBrains Mono", monospace`;
    ctx.fillStyle = colors.ink2;
    ctx.fillText(valStr, startX + idW + gap, 0);
  } else {
    ctx.font = `600 ${idPx}px "JetBrains Mono", monospace`;
    ctx.fillStyle = selected ? colors.strokeBright : colors.ink2;
    ctx.fillText(showId ? part.id : valStr, 0, 0);
  }

  ctx.restore();
}

/**
 * Draw a complete schematic part (bitmap-cached artwork + live overlays + pins + labels).
 */
export function drawPartSymbol(ctx, part, def, opts = {}) {
  const {
    standard = 'iec',
    colors,
    zoom = 1,
    dpr = 1,
    ghost = false,
    selected = false,
  } = opts;

  if (!def) return;
  globalSymbolCache.drawCached(ctx, part, def, {
    standard,
    themeKey: colors.themeKey,
    colors,
    zoom,
    dpr,
    ghost,
  });

  if (!ghost) {
    drawDynamicOverlay(ctx, part, colors, opts);
  }
  drawPartPins(ctx, part, def, colors, opts);
  drawPartLabels(ctx, part, def, colors, { zoom, selected, ghost });
}

/**
 * Render an engraved mini-glyph preview into a palette tile `<canvas>`.
 */
export function renderPaletteGlyph(canvas, def, opts = {}) {
  if (!canvas || !def) return;
  const standard = opts.standard || 'iec';
  const colors = opts.colors || resolveCanvasColors(opts.theme || 'night');
  const dpr = opts.dpr || (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const cssW = opts.width || 44;
  const cssH = opts.height || 34;

  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const drawers = standard === 'ansi' ? ANSI_DRAWERS : IEC_DRAWERS;
  const drawer = drawers[def.type];
  if (!drawer) return;

  const fakePart = {
    id: def.prefix,
    type: def.type,
    x: 0,
    y: 0,
    rot: 0,
    mirror: false,
    params: Object.fromEntries((def.params || []).map((p) => [p.key, p.default])),
  };

  const b = def.bbox || { x: -2, y: -1, w: 4, h: 2 };
  const pad = 0.8;
  const bw = b.w + pad * 2;
  const bh = b.h + pad * 2;
  const scale = Math.min((cssW - 6) / bw, (cssH - 6) / bh) * dpr;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(scale, scale);
  ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));

  ctx.strokeStyle = colors.stroke;
  ctx.fillStyle = colors.stroke;
  ctx.lineWidth = Math.max(1.25 * dpr, 1.2) / scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  drawer(ctx, fakePart, colors);
  ctx.restore();
}
