/**
 * Offscreen bitmap symbol cache per zoom/DPR/theme/standard.
 * Enables smooth 60 fps rendering of 500+ components by rasterizing static
 * engraved vector glyphs once per zoom bucket and blitting with drawImage.
 */

import { partWorldBBox, normalizeRot } from '../geometry.js';
import { IEC_DRAWERS } from './iec.js';
import { ANSI_DRAWERS } from './ansi.js';

function createOffscreen(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  return null;
}

export class SymbolBitmapCache {
  constructor(maxEntries = 480) {
    this.maxEntries = maxEntries;
    /** @type {Map<string, { canvas: HTMLCanvasElement|OffscreenCanvas, minX: number, minY: number, wUnits: number, hUnits: number, pxPerUnit: number }>} */
    this.map = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  clear() {
    this.map.clear();
  }

  stats() {
    return { size: this.map.size, hits: this.hits, misses: this.misses };
  }

  stateKeyForPart(part, opts = {}) {
    if (!part) return '';
    switch (part.type) {
      case 'SW':
      case 'PB':
        return part.params?.closed ? '1' : '0';
      case 'SPDT':
        return part.params?.pos === 'b' ? 'b' : 'a';
      case 'LOGICIN':
        return Number(part.params?.value) ? '1' : '0';
      case 'POT':
        return String(Math.round(Number(part.params?.pos ?? 0.5) * 50));
      case 'LABEL':
        return `${String(part.params?.name || 'NET')}|${opts.labelLift ? 1 : 0}`;
      default:
        return '';
    }
  }

  drawCached(ctx, part, def, { standard = 'iec', themeKey = 'night', colors, zoom = 1, dpr = 1, ghost = false, labelLift = false }) {
    const drawers = standard === 'ansi' ? ANSI_DRAWERS : IEC_DRAWERS;
    const drawer = drawers[part.type];
    if (!drawer) return false;

    const rot = normalizeRot(part.rot || 0);
    const mirror = Boolean(part.mirror);
    const rawPxPerUnit = zoom * 20 * dpr;

    // Quantize zoom scale cleanly: step by 2 px/unit when zoomed far or dragging, exact near 1x
    const bucketPx = rawPxPerUnit <= 32
      ? Math.max(8, Math.round(rawPxPerUnit))
      : Math.min(160, Math.round(rawPxPerUnit / 2) * 2);

    const sKey = this.stateKeyForPart(part, { labelLift });
    const cacheKey = `${standard}|${themeKey}|${part.type}|${rot}|${mirror ? 1 : 0}|${sKey}|${bucketPx}`;

    let entry = this.map.get(cacheKey);
    if (entry) {
      // Refresh LRU order
      this.map.delete(cacheKey);
      this.map.set(cacheKey, entry);
      this.hits++;
    } else {
      this.misses++;
      // Compute world-space bbox centered at (0,0)
      const relPart = { ...part, x: 0, y: 0 };
      const box = partWorldBBox(relPart, def);
      // Extra margin for rotated LABEL flags or photon arrows
      const pad = part.type === 'LABEL' ? 2.6 : 0.7;
      const minX = box.x - pad;
      const minY = box.y - pad;
      const wUnits = box.w + pad * 2;
      const hUnits = box.h + pad * 2;

      const cw = Math.max(4, Math.ceil(wUnits * bucketPx));
      const ch = Math.max(4, Math.ceil(hUnits * bucketPx));
      const off = createOffscreen(cw, ch);

      if (!off) {
        // Fallback direct vector render when no offscreen canvas is available
        this.drawVectorDirect(ctx, relPart, part, drawer, colors, zoom, { labelLift });
        return true;
      }

      const octx = off.getContext('2d');
      octx.save();
      octx.scale(bucketPx, bucketPx);
      octx.translate(-minX, -minY);
      if (rot) octx.rotate((rot * Math.PI) / 180);
      if (mirror) octx.scale(-1, 1);

      octx.strokeStyle = colors.stroke;
      octx.fillStyle = colors.stroke;
      // 1.5 CSS px at zoom 1 -> 1.5 / 20 = 0.075 grid units, clamping slight thickening when zoomed out
      const strokeUnits = Math.max(1.2, 1.5 * Math.pow(zoom, -0.15)) / 20;
      octx.lineWidth = strokeUnits;
      octx.lineCap = 'round';
      octx.lineJoin = 'round';

      drawer(octx, part, colors, { labelLift });
      octx.restore();

      entry = { canvas: off, minX, minY, wUnits, hUnits, pxPerUnit: bucketPx };
      this.map.set(cacheKey, entry);
      if (this.map.size > this.maxEntries) {
        const oldestKey = this.map.keys().next().value;
        this.map.delete(oldestKey);
      }
    }

    ctx.save();
    if (ghost) ctx.globalAlpha *= 0.62;
    ctx.drawImage(
      entry.canvas,
      part.x + entry.minX,
      part.y + entry.minY,
      entry.wUnits,
      entry.hUnits,
    );
    ctx.restore();
    return true;
  }

  drawVectorDirect(ctx, _relPart, part, drawer, colors, zoom = 1, opts = {}) {
    const rot = normalizeRot(part.rot || 0);
    ctx.save();
    ctx.translate(part.x, part.y);
    if (rot) ctx.rotate((rot * Math.PI) / 180);
    if (part.mirror) ctx.scale(-1, 1);
    ctx.strokeStyle = colors.stroke;
    ctx.fillStyle = colors.stroke;
    ctx.lineWidth = 1.5 / (20 * zoom);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawer(ctx, part, colors, opts);
    ctx.restore();
  }
}
