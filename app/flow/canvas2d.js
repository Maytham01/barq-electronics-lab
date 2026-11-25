/**
 * Graceful Canvas2D fallback renderer for BARQ Flow when WebGL2 is unavailable.
 * Shares palette, solver, comets, and scene state with the WebGL2 backend.
 */

import { sampleVoltageSrgb, srgbToHex } from './palette.js';
import { FLOATS_PER_COMET } from './comets.js';
import { EFFECT_TYPE, FLOATS_PER_EFFECT, FLOATS_PER_STAR } from './scene.js';

export function createCanvas2DRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return null;

  let cssWidth = 1;
  let cssHeight = 1;
  let effDpr = 1;
  let wirePolylines = [];

  const colorCache = new Map();
  const cachedColor = (vNorm, theme) => {
    const key = `${theme}:${Math.round(vNorm * 120)}`;
    let entry = colorCache.get(key);
    if (!entry) {
      const srgb = sampleVoltageSrgb(vNorm, theme);
      const hex = srgbToHex(srgb);
      const r = Math.round(srgb[0] * 255);
      const g = Math.round(srgb[1] * 255);
      const b = Math.round(srgb[2] * 255);
      entry = { hex, r, g, b };
      if (colorCache.size > 512) colorCache.clear();
      colorCache.set(key, entry);
    }
    return entry;
  };

  return {
    backend: 'canvas2d',

    resize(w, h, dpr = 1, quality = 1) {
      effDpr = quality >= 0.9 ? Math.min(dpr, 2.0) : 1.0;
      cssWidth = Math.max(1, w);
      cssHeight = Math.max(1, h);
      const bw = Math.max(1, Math.round(cssWidth * effDpr));
      const bh = Math.max(1, Math.round(cssHeight * effDpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
    },

    uploadWireGeometry(_vertices, _indices, wires, netToIndex) {
      wirePolylines = (wires || []).map((w) => ({
        points: w.points || [],
        netIdx: netToIndex?.get(w.net || 'N000') ?? 0,
      }));
    },

    render({
      view,
      themeMix,
      time,
      reducedMotion,
      globalAlpha,
      netStateData,
      netCount,
      starData,
      starCount,
      effectData,
      effectCount,
      cometData,
      cometCount,
      showStars = true,
      showComets = true,
      showEffects = true,
    }) {
      const theme = themeMix >= 0.5 ? 'day' : 'night';
      const isNight = theme === 'night';
      const vx = view.x || 0;
      const vy = view.y || 0;
      const zoom = view.zoom || 1;
      const pxPerWorld = zoom * 20;

      ctx.save();
      ctx.setTransform(effDpr, 0, 0, effDpr, 0, 0);
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      ctx.globalCompositeOperation = isNight ? 'lighter' : 'source-over';

      const toSx = (wx) => (wx - vx) * pxPerWorld;
      const toSy = (wy) => (wy - vy) * pxPerWorld;

      // 1. Grid stars
      if (showStars && starCount > 0 && starData && zoom >= 0.35) {
        const zoomFade = Math.min(1, Math.max(0, (zoom - 0.32) / 0.36));
        for (let i = 0; i < starCount; i++) {
          const base = i * FLOATS_PER_STAR;
          const sx = toSx(starData[base]);
          const sy = toSy(starData[base + 1]);
          if (sx < -12 || sy < -12 || sx > cssWidth + 12 || sy > cssHeight + 12) continue;
          const inten = starData[base + 3] * zoomFade;
          if (inten <= 0.01) continue;
          const col = cachedColor(starData[base + 2], theme).hex;
          ctx.globalAlpha = Math.min(0.65, inten * (isNight ? 0.55 : 0.42));
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.3 + inten * 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (globalAlpha <= 0.004) {
        ctx.restore();
        return;
      }

      // 2. Voltage-light wires
      if (wirePolylines.length > 0 && netStateData) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const zoomScale = Math.max(0.72, Math.min(1.48, Math.sqrt(zoom)));

        for (let i = 0; i < wirePolylines.length; i++) {
          const w = wirePolylines[i];
          if (w.points.length < 2) continue;
          const ni = Math.min(Math.max(0, w.netIdx), Math.max(0, netCount - 1));
          const vNorm = netStateData[ni * 4] || 0;
          const energy = netStateData[ni * 4 + 1] || 0;
          const hover = netStateData[ni * 4 + 2] || 0;
          if (energy <= 0.005) continue;

          const c = cachedColor(vNorm, theme);
          const vMag = Math.abs(vNorm);
          let strokeCol = c.hex;
          if (!isNight) {
            const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
            const dr = Math.round((c.r * 0.70 + lum * 0.82 * 0.30) * 0.86);
            const dg = Math.round((c.g * 0.70 + lum * 0.82 * 0.30) * 0.86);
            const db = Math.round((c.b * 0.70 + lum * 0.82 * 0.30) * 0.86);
            strokeCol = `rgb(${dr}, ${dg}, ${db})`;
          }

          ctx.beginPath();
          ctx.moveTo(toSx(w.points[0][0]), toSy(w.points[0][1]));
          for (let k = 1; k < w.points.length; k++) {
            ctx.lineTo(toSx(w.points[k][0]), toSy(w.points[k][1]));
          }

          ctx.strokeStyle = strokeCol;
          if (isNight) {
            ctx.globalAlpha = (0.14 + 0.24 * vMag) * energy * globalAlpha;
            ctx.lineWidth = (7.5 + 3.0 * vMag + 2.0 * hover) * zoomScale;
            ctx.stroke();

            ctx.globalAlpha = (0.55 + 0.40 * vMag) * energy * globalAlpha;
            ctx.lineWidth = (2.6 + 0.8 * hover) * zoomScale;
            ctx.stroke();
          } else {
            ctx.globalAlpha = (0.76 + 0.19 * vMag) * energy * globalAlpha;
            ctx.lineWidth = (1.75 + 0.75 * hover) * zoomScale;
            ctx.stroke();
          }
        }
      }

      // 3. Part effects
      if (showEffects && effectCount > 0 && effectData) {
        for (let i = 0; i < effectCount; i++) {
          const b = i * FLOATS_PER_EFFECT;
          const sx = toSx(effectData[b]);
          const sy = toSy(effectData[b + 1]);
          const rot = effectData[b + 2];
          const rx = effectData[b + 3] * pxPerWorld;
          const ry = effectData[b + 4] * pxPerWorld;
          const type = Math.round(effectData[b + 5]);
          const inten = effectData[b + 6] * globalAlpha;
          const aux0 = effectData[b + 7];
          const aux1 = effectData[b + 8];
          const cr = Math.round(effectData[b + 9] * 255);
          const cg = Math.round(effectData[b + 10] * 255);
          const cb = Math.round(effectData[b + 11] * 255);
          if (inten <= 0.01) continue;

          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(rot);

          if (type === EFFECT_TYPE.RESISTOR_HEAT) {
            const g = ctx.createRadialGradient(0, 0, 2, 0, 0, Math.max(rx, ry));
            g.addColorStop(0, `rgba(255, 179, 107, ${Math.min(0.7, inten * 0.55)})`);
            g.addColorStop(0.5, `rgba(255, 106, 61, ${Math.min(0.5, inten * 0.35)})`);
            g.addColorStop(1, 'rgba(255, 106, 61, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
          } else if (type === EFFECT_TYPE.CAP_PLATES) {
            ctx.globalAlpha = Math.min(0.8, inten * 0.7);
            ctx.fillStyle = cachedColor(aux0, theme).hex;
            ctx.fillRect(-rx * 0.28, -ry * 0.6, rx * 0.12, ry * 1.2);
            ctx.fillStyle = cachedColor(aux1, theme).hex;
            ctx.fillRect(rx * 0.16, -ry * 0.6, rx * 0.12, ry * 1.2);
          } else if (type === EFFECT_TYPE.INDUCTOR_RINGS) {
            ctx.strokeStyle = isNight ? '#47C9D6' : '#1C7894';
            ctx.lineWidth = 1.4;
            for (let k = 0; k < 3; k++) {
              const ph = reducedMotion ? (0.38 + k * 0.25) : ((k * 0.333 + time * 0.35) % 1);
              ctx.globalAlpha = Math.sin(ph * Math.PI) * inten * 0.48;
              ctx.beginPath();
              ctx.ellipse(0, 0, rx * (0.28 + 0.62 * ph), ry * (0.28 + 0.62 * ph), 0, 0, Math.PI * 2);
              ctx.stroke();
            }
          } else if (type === EFFECT_TYPE.LED_BLOOM || type === EFFECT_TYPE.LAMP_WARMTH || type === EFFECT_TYPE.LOGIC_GLOW) {
            const rad = Math.max(rx, ry);
            const g = ctx.createRadialGradient(0, 0, 1, 0, 0, rad);
            g.addColorStop(0, `rgba(255, 246, 224, ${Math.min(0.95, inten * 0.85)})`);
            g.addColorStop(0.28, `rgba(${cr}, ${cg}, ${cb}, ${Math.min(0.75, inten * 0.6)})`);
            g.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(0, 0, rad, 0, Math.PI * 2);
            ctx.fill();
          } else if (type === EFFECT_TYPE.JUNCTION_PULSE) {
            const pulse = reducedMotion ? 1 : 0.84 + 0.16 * Math.sin(time * 4.5 + aux1);
            ctx.globalAlpha = Math.min(0.60, inten * 0.50);
            ctx.fillStyle = cachedColor(aux0, theme).hex;
            ctx.beginPath();
            ctx.arc(0, 0, rx * 0.34 * pulse, 0, Math.PI * 2);
            ctx.fill();
          } else if (type === EFFECT_TYPE.FAULT_HALO) {
            const flick = reducedMotion ? 0.85 : 0.6 + 0.4 * Math.sin(time * 13 + aux0);
            ctx.strokeStyle = isNight ? '#FF5D73' : '#C72D44';
            ctx.lineWidth = 2.2;
            ctx.globalAlpha = flick * 0.88;
            ctx.beginPath();
            ctx.ellipse(0, 0, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
            ctx.stroke();
          } else if (type === EFFECT_TYPE.SWITCH_SPARK) {
            const prog = 1 - Math.max(0, Math.min(1, inten));
            ctx.strokeStyle = '#FFF6E0';
            ctx.lineWidth = 1.5;
            ctx.globalAlpha = inten;
            for (let k = 0; k < 6; k++) {
              const a = aux0 + (k * Math.PI) / 3;
              const r0 = rx * prog * 0.25;
              const r1 = rx * (0.25 + 0.65 * prog);
              ctx.beginPath();
              ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
              ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
              ctx.stroke();
            }
          }

          ctx.restore();
        }
      }

      // 4. Current comets (packed as x, y, size, vNorm, dx, dy, tailLen, alpha)
      if (showComets && cometCount > 0 && cometData) {
        const zoomScale = Math.max(0.72, Math.min(1.48, Math.sqrt(zoom)));
        for (let i = 0; i < cometCount; i++) {
          const b = i * FLOATS_PER_COMET;
          const sx = toSx(cometData[b]);
          const sy = toSy(cometData[b + 1]);
          const size = cometData[b + 2];
          const vNorm = cometData[b + 3];
          const dx = cometData[b + 4];
          const dy = cometData[b + 5];
          const tailPx = Math.max(6, cometData[b + 6] * pxPerWorld);
          const alpha = cometData[b + 7];
          if (alpha <= 0.01) continue;
          if (sx < -tailPx - 8 || sy < -tailPx - 8 || sx > cssWidth + tailPx + 8 || sy > cssHeight + tailPx + 8) continue;

          const headR = 1.85 * zoomScale * size;
          const tx = sx - dx * tailPx;
          const ty = sy - dy * tailPx;
          const px = -dy;
          const py = dx;
          const c = cachedColor(vNorm, theme);

          // Tapered teardrop wake (avoids RGBA(0,0,0,0) mud on Day paper)
          const grad = ctx.createLinearGradient(sx, sy, tx, ty);
          if (isNight) {
            grad.addColorStop(0, `rgba(255, 246, 224, ${alpha * 0.95})`);
            grad.addColorStop(0.28, `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha * 0.82})`);
            grad.addColorStop(1, `rgba(${c.r}, ${c.g}, ${c.b}, 0)`);
          } else {
            grad.addColorStop(0, `rgba(107, 75, 22, ${alpha * 0.92})`);
            grad.addColorStop(0.35, `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha * 0.72})`);
            grad.addColorStop(1, `rgba(${c.r}, ${c.g}, ${c.b}, 0)`);
          }

          ctx.fillStyle = grad;
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.moveTo(sx + px * headR * 0.9, sy + py * headR * 0.9);
          ctx.arc(sx, sy, headR * 0.9, Math.atan2(py, px), Math.atan2(-py, -px), true);
          ctx.lineTo(tx, ty);
          ctx.closePath();
          ctx.fill();

          // Bright pinpoint head core
          ctx.fillStyle = isNight ? '#FFF6E0' : '#FFFDF6';
          ctx.globalAlpha = isNight ? alpha * 0.96 : alpha * 0.85;
          ctx.beginPath();
          ctx.arc(sx, sy, headR * (isNight ? 0.85 : 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    },

    dispose() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}
