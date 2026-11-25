/**
 * Pure SVG schematic renderer for BARQ lab previews & A4 printable reports.
 * Zero DOM dependencies (runs in Node 22 and browser).
 */

import { PIN_TABLE, pinPos } from './catalog/_builder.js';
import { formatEng } from './units.js';

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function primaryParamLabel(part) {
  const p = part.params || {};
  switch (part.type) {
    case 'R':
    case 'POT':
      return p.R !== undefined ? formatEng(p.R, 'Ω') : '';
    case 'C':
    case 'CPOL':
      return p.C !== undefined ? formatEng(p.C, 'F') : '';
    case 'L':
      return p.L !== undefined ? formatEng(p.L, 'H') : '';
    case 'VDC':
    case 'BAT':
      return p.V !== undefined ? formatEng(p.V, 'V') : '';
    case 'IDC':
      return p.I !== undefined ? formatEng(p.I, 'A') : '';
    case 'VSIN':
      return `${formatEng(p.VA ?? 1, 'V')} ${p.f ? formatEng(p.f, 'Hz') : ''}`.trim();
    case 'VPULSE':
      return `${p.V1 ?? 0}..${p.V2 ?? 5} V`;
    case 'CLOCK':
      return p.f !== undefined ? formatEng(p.f, 'Hz') : '';
    case 'D':
    case 'ZD':
    case 'NPN':
    case 'PNP':
    case 'NMOS':
    case 'PMOS':
    case 'OPAMP':
      return p.model || '';
    case 'LABEL':
      return p.name || '';
    default:
      return '';
  }
}

/**
 * Render a `.barq` circuit document into a crisp, theme-aware SVG string.
 * @param {object} doc
 * @param {{ theme?: 'night'|'day'|'print', width?: number, height?: number }} [opts]
 * @returns {string}
 */
export function renderCircuitSvg(doc, opts = {}) {
  const theme = opts.theme || 'night';
  const isLight = theme === 'day' || theme === 'print';
  const bg = theme === 'print' ? '#FFFFFF' : (isLight ? '#F4EFE4' : '#070A12');
  const wireCol = isLight ? '#1B1A17' : '#2FD3C6';
  const strokeCol = isLight ? '#8A6424' : '#C8A15A';
  const bodyFill = isLight ? '#EDE6D6' : '#0C1120';
  const textCol = isLight ? '#1B1A17' : '#E9E4D8';
  const subCol = isLight ? '#5B574D' : '#A9A69C';
  const gridCol = isLight ? 'rgba(27,26,23,0.12)' : 'rgba(233,228,216,0.12)';

  const parts = doc?.parts || [];
  const wires = doc?.wires || [];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const w of wires) {
    for (const [x, y] of w.points || []) expand(x, y);
  }
  for (const p of parts) {
    expand(p.x - 2, p.y - 2);
    expand(p.x + 2, p.y + 2);
    const tbl = PIN_TABLE[p.type] || {};
    for (const pid of Object.keys(tbl)) {
      const [px, py] = pinPos(p, pid);
      expand(px, py);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = -4; minY = -4; maxX = 4; maxY = 4;
  }

  const pad = 2.5;
  const vx = (minX - pad) * 20;
  const vy = (minY - pad) * 20;
  const vw = Math.max(160, (maxX - minX + pad * 2) * 20);
  const vh = Math.max(120, (maxY - minY + pad * 2) * 20);

  const svgParts = [];
  svgParts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="100%" height="${opts.height || 260}" role="img" aria-label="${esc(doc?.meta?.title?.en || 'Schematic')}" style="background:${bg};border-radius:8px;display:block">`
  );

  // Subtle dot grid pattern
  const patId = `grid_${Math.abs(Math.round(vx + vy))}`;
  svgParts.push(
    `<defs><pattern id="${patId}" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="0.9" fill="${gridCol}"/></pattern></defs>`,
    `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="url(#${patId})"/>`
  );

  // Wires & endpoint dots
  const ptCount = new Map();
  for (const w of wires) {
    const pts = w.points || [];
    if (pts.length < 2) continue;
    const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x * 20} ${y * 20}`).join(' ');
    svgParts.push(`<path d="${d}" fill="none" stroke="${wireCol}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"/>`);
    for (const [x, y] of [pts[0], pts[pts.length - 1]]) {
      const k = `${x},${y}`;
      ptCount.set(k, (ptCount.get(k) || 0) + 1);
    }
  }
  for (const [k, count] of ptCount.entries()) {
    if (count >= 3) {
      const [x, y] = k.split(',').map(Number);
      svgParts.push(`<circle cx="${x * 20}" cy="${y * 20}" r="3" fill="${wireCol}"/>`);
    }
  }

  // Parts
  for (const p of parts) {
    const cx = p.x * 20;
    const cy = p.y * 20;

    if (p.type === 'GND') {
      svgParts.push(
        `<g stroke="${strokeCol}" stroke-width="1.6" stroke-linecap="round">`,
        `<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy + 9}"/>`,
        `<line x1="${cx - 9}" y1="${cy + 9}" x2="${cx + 9}" y2="${cy + 9}"/>`,
        `<line x1="${cx - 5.5}" y1="${cy + 13}" x2="${cx + 5.5}" y2="${cy + 13}"/>`,
        `<line x1="${cx - 2.5}" y1="${cy + 17}" x2="${cx + 2.5}" y2="${cy + 17}"/>`,
        `</g>`
      );
      continue;
    }

    if (p.type === 'LABEL') {
      const lbl = p.params?.name || '';
      svgParts.push(
        `<circle cx="${cx}" cy="${cy}" r="2.6" fill="${strokeCol}"/>`,
        `<text x="${cx + 5}" y="${cy - 5}" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="600" fill="${wireCol}">${esc(lbl)}</text>`
      );
      continue;
    }

    const tbl = PIN_TABLE[p.type] || {};
    for (const pid of Object.keys(tbl)) {
      const [px, py] = pinPos(p, pid);
      svgParts.push(
        `<line x1="${cx}" y1="${cy}" x2="${px * 20}" y2="${py * 20}" stroke="${strokeCol}" stroke-width="1.2" opacity="0.65"/>`,
        `<circle cx="${px * 20}" cy="${py * 20}" r="2.4" fill="${bg}" stroke="${strokeCol}" stroke-width="1.3"/>`
      );
    }

    const isIc = p.type === 'TIMER555' || p.type === 'COUNTER4' || p.type === 'SEG7' || p.type === 'DFF' || p.type === 'JKFF';
    const bw = isIc ? 44 : 28;
    const bh = isIc ? 48 : 20;
    svgParts.push(
      `<rect x="${cx - bw / 2}" y="${cy - bh / 2}" width="${bw}" height="${bh}" rx="4" fill="${bodyFill}" stroke="${strokeCol}" stroke-width="1.5"/>`,
      `<text x="${cx}" y="${cy + 3.5}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700" fill="${textCol}">${esc(p.id)}</text>`
    );
    const valStr = primaryParamLabel(p);
    if (valStr) {
      svgParts.push(
        `<text x="${cx}" y="${cy + bh / 2 + 11}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="8.5" fill="${subCol}">${esc(valStr)}</text>`
      );
    }
  }

  svgParts.push('</svg>');
  return svgParts.join('\n');
}
