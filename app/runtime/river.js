/**
 * BARQ | بَرْق — The Time River (`app/runtime/river.js`)
 *
 * A slim timeline ribbon along the bottom edge (`#barq-river`) showing the circuit's
 * history as a flowing band whose thickness tracks total dissipated power and whose
 * colour tracks dominant node voltage via the perceptual Oklab voltage-light palette.
 *
 * Dragging/clicking/keyboard-stepping rewinds the entire observatory (flow comets,
 * glows, probe lenses, readouts) to any recorded instant via `session.scrubToTime`
 * or a local `HistoryStore` fallback emitting `sim:status` + `sim:frame`.
 *
 * Named export only: `mount(el, app) -> api` (CONTRACT §7).
 */

import { HistoryStore } from './history.js';
import { RUNTIME_STRINGS, registerRuntimeStrings } from './strings.js';
import { sampleVoltageSrgb, srgbToHex } from '../flow/palette.js';
import { formatEng } from '../model/units.js';

const STYLE_ID = 'barq-river-styles';

/** Pure helper: map simulation time `t` into normalized [0, 1] across [tMin, tMax]. */
export function timeToRatio(t, tMin, tMax) {
  const span = tMax - tMin;
  if (!Number.isFinite(span) || span <= 1e-12) return 1;
  return Math.max(0, Math.min(1, (t - tMin) / span));
}

/** Pure helper: map normalized ratio [0, 1] back into simulation time. */
export function ratioToTime(ratio, tMin, tMax) {
  const u = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return tMin + u * Math.max(0, tMax - tMin);
}

/**
 * Pure helper: compute smooth symmetric ribbon envelope coordinates & colors
 * from `HistoryStore.getRibbonSummary` bins.
 */
export function buildRibbonSamples(summary, width, height, theme = 'night', maxAbsVOverride = null) {
  const bins = summary?.bins || [];
  if (bins.length === 0 || width <= 4 || height <= 4) return [];

  const maxP = Math.max(1e-9, summary.maxPower || 1e-9);
  const scaleV = Math.max(0.25, maxAbsVOverride || summary.maxAbsV || 5);
  const maxHalf = Math.max(4, height * 0.36);
  const minHalf = 1.6;
  const n = bins.length;
  const out = new Array(n);

  for (let i = 0; i < n; i++) {
    const b = bins[i];
    const u = n === 1 ? 0.5 : i / (n - 1);
    const x = u * width;
    const pNorm = Math.max(0, Math.min(1, (b.power || 0) / maxP));
    const halfH = minHalf + (maxHalf - minHalf) * Math.pow(pNorm, 0.55);
    const vNorm = Math.max(-1, Math.min(1, (b.voltage || 0) / scaleV));
    const rgb = sampleVoltageSrgb(vNorm, theme);
    out[i] = {
      x,
      t: b.t,
      halfH,
      power: b.power || 0,
      voltage: b.voltage || 0,
      vNorm,
      color: srgbToHex(rgb),
      rgb,
    };
  }
  return out;
}

/** Format engineering value safely using `app/model/units.js`. */
function fmtEng(val, unit) {
  if (!Number.isFinite(val)) return `0 ${unit}`;
  return formatEng(val, unit, 3);
}

function getText(app, key, fallback = '') {
  if (app?.i18n && typeof app.i18n.t === 'function') {
    const res = app.i18n.t(`runtime:${key}`);
    if (res && res !== `runtime:${key}`) return res;
  }
  const lang = app?.i18n?.lang === 'ar' || app?.store?.get?.('lang') === 'ar' ? 'ar' : 'en';
  const parts = key.split('.');
  let cur = RUNTIME_STRINGS[lang] || RUNTIME_STRINGS.en;
  for (const p of parts) cur = cur?.[p];
  return typeof cur === 'string' ? cur : fallback;
}

function injectRiverStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.bq-river-root {
  display: flex;
  align-items: center;
  gap: 10px;
  inline-size: 100%;
  block-size: 100%;
  padding-inline: 10px;
  user-select: none;
  font-size: 12px;
  color: var(--ink-2, #A9A69C);
  position: relative;
}
.bq-river-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.bq-river-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  block-size: 24px;
  padding-inline: 8px;
  border-radius: 999px;
  border: 1px solid var(--line, rgba(233,228,216,0.12));
  background: var(--sky-0, #070A12);
  color: var(--ink-2, #A9A69C);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
[dir="rtl"] .bq-river-pill,
:lang(ar) .bq-river-pill {
  letter-spacing: 0;
}
.bq-river-pill[data-mode="running"] {
  border-color: rgba(87, 217, 163, 0.35);
  color: var(--ok, #57D9A3);
}
.bq-river-pill[data-mode="replay"] {
  border-color: var(--line-brass, rgba(200,161,90,0.4));
  color: var(--brass-2, #E6C887);
  background: var(--active-tint, rgba(200,161,90,0.14));
}
.bq-river-dot {
  inline-size: 7px;
  block-size: 7px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}
.bq-river-pill[data-mode="running"] .bq-river-dot {
  animation: bq-river-pulse 1.8s ease-in-out infinite;
}
@keyframes bq-river-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.82); }
}
@media (prefers-reduced-motion: reduce) {
  .bq-river-pill[data-mode="running"] .bq-river-dot {
    animation: none;
  }
}
.bq-river-live-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  block-size: 24px;
  padding-inline: 9px;
  border-radius: 999px;
  border: 1px solid var(--brass, #C8A15A);
  background: var(--brass-glow, rgba(200,161,90,0.14));
  color: var(--brass-2, #E6C887);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.bq-river-live-btn:hover {
  background: var(--active-tint, rgba(200,161,90,0.22));
  border-color: var(--brass-2, #E6C887);
}
.bq-river-live-btn[hidden] {
  display: none;
}
.bq-river-track {
  position: relative;
  flex: 1 1 auto;
  min-inline-size: 120px;
  block-size: 100%;
  direction: ltr;
  cursor: ew-resize;
  touch-action: none;
  outline: none;
}
.bq-river-track:focus-visible {
  box-shadow: inset 0 0 0 1.5px var(--brass, #C8A15A);
  border-radius: 6px;
}
.bq-river-canvas {
  display: block;
  inline-size: 100%;
  block-size: 100%;
}
.bq-river-tip {
  position: fixed;
  z-index: 75;
  pointer-events: none;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--line-brass, rgba(200,161,90,0.34));
  background: var(--sky-2, #141B2E);
  color: var(--ink, #E9E4D8);
  font-size: 11px;
  white-space: nowrap;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
  transform: translate(-50%, -100%);
}
.bq-river-tip[hidden] {
  display: none;
}
.bq-river-readout {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  font-family: var(--font-mono, monospace);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--ink-2, #A9A69C);
  direction: ltr;
  unicode-bidi: isolate;
}
.bq-river-stat {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.bq-river-stat strong {
  color: var(--ink, #E9E4D8);
  font-weight: 500;
}
.bq-river-swatch {
  inline-size: 7px;
  block-size: 7px;
  border-radius: 50%;
  background: #2B3A67;
  border: 1px solid rgba(255, 255, 255, 0.18);
  flex-shrink: 0;
}
`;
  document.head.appendChild(style);
}

/**
 * Mount the Time River bar into `#barq-river`.
 * @param {HTMLElement} el
 * @param {object} [app]
 */
export function mount(el, app = {}) {
  if (!el) throw new Error('river.mount(el, app): target element is required');
  registerRuntimeStrings(app.i18n);
  injectRiverStyles();

  const bus = app.bus || null;
  const store = app.store || null;
  const hasSession = Boolean(app.session && typeof app.session.scrubToTime === 'function');
  const fallbackHistory = hasSession ? null : new HistoryStore({ maxBytes: 4 * 1024 * 1024 });

  const getHistory = () => app.session?.history || fallbackHistory;
  const getTheme = () => (store?.get?.('theme') === 'day' || document.documentElement.dataset.theme === 'day') ? 'day' : 'night';
  const getLang = () => (app.i18n?.lang === 'ar' || store?.get?.('lang') === 'ar' || document.documentElement.lang === 'ar') ? 'ar' : 'en';

  // DOM structure inside #barq-river
  const root = document.createElement('div');
  root.className = 'bq-river-root';

  const statusWrap = document.createElement('div');
  statusWrap.className = 'bq-river-status';

  const statusPill = document.createElement('span');
  statusPill.className = 'bq-river-pill';
  statusPill.dataset.mode = 'idle';
  const statusDot = document.createElement('span');
  statusDot.className = 'bq-river-dot';
  const statusLbl = document.createElement('span');
  statusPill.append(statusDot, statusLbl);

  const liveBtn = document.createElement('button');
  liveBtn.type = 'button';
  liveBtn.className = 'bq-river-live-btn';
  liveBtn.hidden = true;
  statusWrap.append(statusPill, liveBtn);

  const track = document.createElement('div');
  track.className = 'bq-river-track';
  track.tabIndex = 0;
  track.setAttribute('role', 'slider');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', '100');

  const canvas = document.createElement('canvas');
  canvas.className = 'bq-river-canvas';
  track.appendChild(canvas);

  const tip = document.createElement('div');
  tip.className = 'bq-river-tip';
  tip.hidden = true;
  root.appendChild(tip);

  const readout = document.createElement('div');
  readout.className = 'bq-river-readout';

  const timeStat = document.createElement('span');
  timeStat.className = 'bq-river-stat';
  const timeVal = document.createElement('strong');
  timeVal.textContent = '0 s';
  timeStat.appendChild(timeVal);

  const powerStat = document.createElement('span');
  powerStat.className = 'bq-river-stat';
  const powerVal = document.createElement('strong');
  powerVal.textContent = '0 W';
  powerStat.appendChild(powerVal);

  const voltStat = document.createElement('span');
  voltStat.className = 'bq-river-stat';
  const voltSwatch = document.createElement('span');
  voltSwatch.className = 'bq-river-swatch';
  const voltVal = document.createElement('strong');
  voltVal.textContent = '0 V';
  voltStat.append(voltSwatch, voltVal);

  readout.append(timeStat, powerStat, voltStat);
  root.append(statusWrap, track, readout);
  el.replaceChildren(root);

  const ctx = canvas.getContext('2d', { alpha: true });

  // State
  let simStatus = store?.get?.('sim')?.status || app.session?.status || 'idle';
  let localReplaying = false;
  let localReplayTime = 0;
  let currentTopology = app.session?.topology || { nets: [], parts: [], pins: [] };
  let latestSummary = null;
  let latestSamples = [];
  let hoveredX = null;
  let hoveredMarker = null;
  let dragging = false;
  let needsRedraw = true;
  let rafId = 0;
  let cssW = 320;
  let cssH = 40;
  let dpr = 1;

  const isReplaying = () => Boolean(app.session?.isReplaying || localReplaying || simStatus === 'replay');

  const markerColor = (kind, theme) => {
    const day = theme === 'day';
    switch (kind) {
      case 'switch': return day ? '#8A6424' : '#E6C887';
      case 'lab': return day ? '#178257' : '#57D9A3';
      case 'error': return day ? '#C72D44' : '#FF5D73';
      case 'compile': return day ? '#0D8E86' : '#2FD3C6';
      default: return day ? '#5B574D' : '#A9A69C';
    }
  };

  const syncLabels = () => {
    track.setAttribute('aria-label', getText(app, 'river.ariaLabel', 'Time River'));
    liveBtn.textContent = `↻ ${getText(app, 'river.returnLiveShort', 'Live')}`;
    liveBtn.title = getText(app, 'river.returnLive', 'Return to Live');
    timeStat.title = getText(app, 'river.title', 'Time River');
    powerStat.title = getText(app, 'river.powerLabel', 'Total Power');
    voltStat.title = getText(app, 'river.voltageLabel', 'Dominant Voltage');

    const replay = isReplaying();
    const mode = replay ? 'replay' : (simStatus === 'running' ? 'running' : (simStatus === 'paused' ? 'paused' : 'idle'));
    statusPill.dataset.mode = mode;
    const textKey = mode === 'running' ? 'river.live' : `river.${mode}`;
    statusLbl.textContent = getText(app, textKey, mode.toUpperCase());
    liveBtn.hidden = !replay;
  };

  const syncSize = () => {
    const rect = track.getBoundingClientRect();
    cssW = Math.max(80, Math.round(rect.width || track.clientWidth || 320));
    cssH = Math.max(24, Math.round(rect.height || track.clientHeight || 40));
    dpr = Math.min(2, typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1);
    const bw = Math.max(1, Math.round(cssW * dpr));
    const bh = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    needsRedraw = true;
  };

  const getCursorMetrics = (hist, summary) => {
    const tMin = summary.tMin;
    const tMax = summary.tMax;
    const replay = isReplaying();
    const curT = replay
      ? (app.session?.isReplaying ? app.session.t : localReplayTime)
      : tMax;
    const ratio = timeToRatio(curT, tMin, tMax);
    const frame = hist.length > 0 ? hist.frameAtTime(curT) : null;
    const curPower = frame?.totalPower ?? (summary.bins[summary.bins.length - 1]?.power || 0);
    const curVolt = frame?.domVoltage ?? (summary.bins[summary.bins.length - 1]?.voltage || 0);
    return { tMin, tMax, curT, ratio, curPower, curVolt };
  };

  const drawRibbonPath = (samples, startIdx, endIdx, cy, scaleH = 1) => {
    if (endIdx < startIdx) return;
    ctx.beginPath();
    ctx.moveTo(samples[startIdx].x, cy - samples[startIdx].halfH * scaleH);
    for (let i = startIdx + 1; i <= endIdx; i++) {
      const p0 = samples[i - 1];
      const p1 = samples[i];
      const mx = 0.5 * (p0.x + p1.x);
      const my = cy - 0.5 * (p0.halfH + p1.halfH) * scaleH;
      ctx.quadraticCurveTo(p0.x, cy - p0.halfH * scaleH, mx, my);
    }
    ctx.lineTo(samples[endIdx].x, cy - samples[endIdx].halfH * scaleH);
    ctx.lineTo(samples[endIdx].x, cy + samples[endIdx].halfH * scaleH);
    for (let i = endIdx; i > startIdx; i--) {
      const p0 = samples[i];
      const p1 = samples[i - 1];
      const mx = 0.5 * (p0.x + p1.x);
      const my = cy + 0.5 * (p0.halfH + p1.halfH) * scaleH;
      ctx.quadraticCurveTo(p0.x, cy + p0.halfH * scaleH, mx, my);
    }
    ctx.lineTo(samples[startIdx].x, cy + samples[startIdx].halfH * scaleH);
    ctx.closePath();
  };

  const render = () => {
    needsRedraw = false;
    syncLabels();

    const hist = getHistory();
    const theme = getTheme();
    const isDay = theme === 'day';
    const lang = getLang();
    const maxBins = Math.max(48, Math.min(320, Math.floor(cssW / 3)));
    const summary = hist ? hist.getRibbonSummary(maxBins) : { tMin: 0, tMax: 0, maxPower: 0, maxAbsV: 5, bins: [], markers: [] };
    latestSummary = summary;

    const flowScale = app.flow?.legend?.()?.scale;
    const scaleV = Math.max(0.25, flowScale || summary.maxAbsV || 5);
    const padX = 8;
    const plotW = Math.max(20, cssW - padX * 2);
    const cy = cssH * 0.5;
    const samples = buildRibbonSamples(summary, plotW, cssH, theme, scaleV);
    for (let i = 0; i < samples.length; i++) samples[i].x += padX;
    latestSamples = samples;

    const { tMin, tMax, curT, ratio, curPower, curVolt } = getCursorMetrics(hist, summary);
    const cursorX = padX + ratio * plotW;
    const replay = isReplaying();

    // Update readouts & ARIA
    timeVal.textContent = fmtEng(curT, 's');
    powerVal.textContent = fmtEng(curPower, 'W');
    voltVal.textContent = fmtEng(curVolt, 'V');
    const curVHex = srgbToHex(sampleVoltageSrgb(Math.max(-1, Math.min(1, curVolt / scaleV)), theme));
    voltSwatch.style.backgroundColor = curVHex;
    track.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    track.setAttribute('aria-valuetext', `${fmtEng(curT, 's')} · ${fmtEng(curPower, 'W')} · ${fmtEng(curVolt, 'V')}`);

    if (!ctx) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Subtle baseline hairline
    ctx.strokeStyle = isDay ? 'rgba(27,26,23,0.12)' : 'rgba(233,228,216,0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, cy);
    ctx.lineTo(cssW - padX, cy);
    ctx.stroke();

    // Empty / idle hint when no history recorded yet
    if (samples.length === 0) {
      hoveredMarker = null;
      if (!tip.hidden) tip.hidden = true;
      ctx.fillStyle = isDay ? 'rgba(91,87,77,0.75)' : 'rgba(169,166,156,0.72)';
      ctx.font = '11px "IBM Plex Sans Arabic", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(getText(app, 'river.empty', 'Run the simulation to watch the Time River'), cssW * 0.5, cy);
      ctx.restore();
      return;
    }

    if (hoveredX !== null && !tip.hidden) {
      refreshHoverTip(hoveredX, summary, samples, plotW, padX);
    }

    // Single stepped frame: render crisp node capsule at cursor before stream grows
    if (samples.length === 1) {
      const s0 = samples[0];
      ctx.save();
      ctx.fillStyle = s0.color;
      ctx.globalAlpha = isDay ? 0.8 : 0.9;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(padX, cy - s0.halfH, plotW, s0.halfH * 2, s0.halfH) : ctx.rect(padX, cy - s0.halfH, plotW, s0.halfH * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
      return;
    }

    // Build horizontal multi-stop voltage gradient across samples
    const grad = ctx.createLinearGradient(padX, 0, padX + plotW, 0);
    const step = Math.max(1, Math.floor(samples.length / 40));
    for (let i = 0; i < samples.length; i += step) {
      const stopU = Math.max(0, Math.min(1, (samples[i].x - padX) / plotW));
      grad.addColorStop(stopU, samples[i].color);
    }
    grad.addColorStop(1, samples[samples.length - 1].color);

    // Draw past (<= cursor) at full richness and future (> cursor during replay) softly dimmed
    const drawSegment = (startIdx, endIdx, dimFuture) => {
      if (endIdx <= startIdx) return;
      const mult = dimFuture ? 0.32 : 1.0;

      // Soft outer aura in Night theme
      if (!isDay) {
        ctx.save();
        ctx.globalAlpha = 0.24 * mult;
        ctx.fillStyle = grad;
        drawRibbonPath(samples, startIdx, endIdx, cy, 1.32);
        ctx.fill();
        ctx.restore();
      }

      // Main power-thickness voltage-colored ribbon
      ctx.save();
      ctx.globalAlpha = (isDay ? 0.72 : 0.86) * mult;
      ctx.fillStyle = grad;
      drawRibbonPath(samples, startIdx, endIdx, cy, 1.0);
      ctx.fill();

      // Engraved contour edge (day: dark brass/ink hairline; night: crisp tinted edge)
      ctx.globalAlpha = (isDay ? 0.55 : 0.72) * mult;
      ctx.strokeStyle = isDay ? 'rgba(27,26,23,0.45)' : grad;
      ctx.lineWidth = isDay ? 1.0 : 1.15;
      ctx.stroke();

      // Luminous inner core thread along spine
      ctx.globalAlpha = (isDay ? 0.22 : 0.34) * mult;
      ctx.fillStyle = isDay ? '#FFFDF6' : '#FFF6E0';
      drawRibbonPath(samples, startIdx, endIdx, cy, 0.22);
      ctx.fill();
      ctx.restore();
    };

    if (replay && ratio < 0.995) {
      let split = Math.max(1, Math.min(samples.length - 1, Math.round(ratio * (samples.length - 1))));
      drawSegment(0, split, false);
      drawSegment(split, samples.length - 1, true);
    } else {
      drawSegment(0, samples.length - 1, false);
    }

    // Event markers along the river
    const markers = summary.markers || [];
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const mx = padX + timeToRatio(m.t, tMin, tMax) * plotW;
      const col = markerColor(m.kind, theme);
      const isHov = hoveredMarker && hoveredMarker.id === m.id;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.globalAlpha = isHov ? 0.95 : 0.65;
      ctx.lineWidth = isHov ? 1.6 : 1.0;
      ctx.beginPath();
      ctx.moveTo(mx, 4);
      ctx.lineTo(mx, cssH - 4);
      ctx.stroke();

      // Top diamond glyph
      const r = isHov ? 4.2 : 3.2;
      ctx.fillStyle = col;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(mx, 5 - r);
      ctx.lineTo(mx + r, 5);
      ctx.lineTo(mx, 5 + r);
      ctx.lineTo(mx - r, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Hover preview hairline
    if (hoveredX !== null && !dragging) {
      const hx = Math.max(padX, Math.min(cssW - padX, hoveredX));
      ctx.save();
      ctx.strokeStyle = isDay ? 'rgba(27,26,23,0.35)' : 'rgba(233,228,216,0.35)';
      ctx.setLineDash([2, 2]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, 3);
      ctx.lineTo(hx, cssH - 3);
      ctx.stroke();
      ctx.restore();
    }

    // Brass Astrolabe Cursor needle + caps
    const brass = isDay ? '#8A6424' : '#E6C887';
    ctx.save();
    if (!isDay) {
      ctx.shadowColor = 'rgba(230, 200, 135, 0.75)';
      ctx.shadowBlur = 8;
    }
    ctx.strokeStyle = brass;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cursorX, 2);
    ctx.lineTo(cursorX, cssH - 2);
    ctx.stroke();

    ctx.fillStyle = brass;
    ctx.beginPath();
    ctx.moveTo(cursorX, 1);
    ctx.lineTo(cursorX + 4, 5.5);
    ctx.lineTo(cursorX - 4, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cursorX, cssH - 1);
    ctx.lineTo(cursorX + 4, cssH - 5.5);
    ctx.lineTo(cursorX - 4, cssH - 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    void lang;
    ctx.restore();
  };

  const scheduleDraw = () => {
    needsRedraw = true;
    if (!rafId) {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (needsRedraw) render();
      });
    }
  };

  const scrubToTime = (tQuery) => {
    const hist = getHistory();
    if (!hist || hist.length === 0) return null;
    if (hasSession) {
      const f = app.session.scrubToTime(tQuery);
      simStatus = app.session.status;
      scheduleDraw();
      return f;
    }
    const f = hist.frameAtTime(tQuery);
    if (!f) return null;
    localReplaying = true;
    localReplayTime = f.t;
    simStatus = 'replay';
    const framePayload = {
      t: f.t,
      v: f.v,
      pinI: f.pinI,
      p: f.p,
      dig: f.dig,
      display: f.display,
    };
    store?.patch?.('sim', { status: 'replay', t: f.t });
    bus?.emit('sim:status', { status: 'replay', t: f.t });
    bus?.emit('sim:frame', framePayload);
    scheduleDraw();
    return framePayload;
  };

  const returnToLive = () => {
    if (hasSession) {
      app.session.returnToLive();
      simStatus = app.session.status;
      scheduleDraw();
      return;
    }
    if (!localReplaying) return;
    localReplaying = false;
    simStatus = 'paused';
    const hist = getHistory();
    const last = hist && hist.length > 0 ? hist.frameAt(hist.length - 1) : null;
    store?.patch?.('sim', { status: simStatus, t: last?.t ?? 0 });
    bus?.emit('sim:status', { status: simStatus, t: last?.t ?? 0 });
    if (last) {
      bus?.emit('sim:frame', {
        t: last.t, v: last.v, pinI: last.pinI, p: last.p, dig: last.dig, display: last.display,
      });
    }
    scheduleDraw();
  };

  const scrubAtClientX = (clientX) => {
    const hist = getHistory();
    if (!hist || hist.length === 0) return;
    const rect = track.getBoundingClientRect();
    const padX = 8;
    const plotW = Math.max(20, rect.width - padX * 2);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left - padX) / plotW));
    const tTarget = ratioToTime(ratio, hist.tMin, hist.tMax);
    scrubToTime(tTarget);
  };

  function refreshHoverTip(localX, summary, samples, plotW, padX) {
    const ratio = Math.max(0, Math.min(1, (localX - padX) / plotW));
    const tHover = ratioToTime(ratio, summary.tMin, summary.tMax);

    let nearM = null;
    let bestPx = 9;
    for (const m of summary.markers || []) {
      const mx = padX + timeToRatio(m.t, summary.tMin, summary.tMax) * plotW;
      const dist = Math.abs(mx - localX);
      if (dist <= bestPx) {
        bestPx = dist;
        nearM = m;
      }
    }
    hoveredMarker = nearM;

    const sampleIdx = samples.length > 0
      ? Math.max(0, Math.min(samples.length - 1, Math.round(ratio * (samples.length - 1))))
      : -1;
    const smp = sampleIdx >= 0 ? samples[sampleIdx] : null;
    const lang = getLang();
    const markerText = nearM
      ? ` · ${nearM.label?.[lang] || nearM.label?.en || getText(app, `river.markerKind.${nearM.kind}`, nearM.kind)}`
      : '';

    tip.textContent = `${fmtEng(tHover, 's')} · ${fmtEng(smp?.power ?? 0, 'W')} · ${fmtEng(smp?.voltage ?? 0, 'V')}${markerText}`;
  }

  const updateHoverTip = (clientX) => {
    const hist = getHistory();
    if (!hist || hist.length === 0 || !latestSummary) {
      tip.hidden = true;
      hoveredX = null;
      hoveredMarker = null;
      return;
    }
    const rect = track.getBoundingClientRect();
    const padX = 8;
    const plotW = Math.max(20, rect.width - padX * 2);
    const localX = clientX - rect.left;
    hoveredX = localX;
    refreshHoverTip(localX, latestSummary, latestSamples, plotW, padX);

    const maxClientX = typeof window !== 'undefined' ? window.innerWidth - 70 : 1200;
    tip.style.left = `${Math.max(70, Math.min(maxClientX, clientX))}px`;
    tip.style.top = `${Math.max(36, rect.top - 6)}px`;
    tip.hidden = false;
    scheduleDraw();
  };

  // Pointer scrubbing
  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    dragging = true;
    track.setPointerCapture?.(e.pointerId);
    scrubAtClientX(e.clientX);
    updateHoverTip(e.clientX);
  };
  const onPointerMove = (e) => {
    if (dragging) scrubAtClientX(e.clientX);
    updateHoverTip(e.clientX);
  };
  const onPointerUp = (e) => {
    if (dragging) {
      dragging = false;
      track.releasePointerCapture?.(e.pointerId);
      scheduleDraw();
    }
  };
  const onPointerLeave = () => {
    if (!dragging) {
      hoveredX = null;
      hoveredMarker = null;
      tip.hidden = true;
      scheduleDraw();
    }
  };

  // Keyboard scrubbing for accessibility
  const onKeyDown = (e) => {
    const hist = getHistory();
    if (!hist || hist.length === 0) return;
    const span = Math.max(1e-12, hist.tMax - hist.tMin);
    const step = (e.shiftKey ? 0.10 : 0.02) * span;
    const curT = isReplaying() ? (app.session?.isReplaying ? app.session.t : localReplayTime) : hist.tMax;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      scrubToTime(Math.max(hist.tMin, curT - step));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      scrubToTime(Math.min(hist.tMax, curT + step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      scrubToTime(hist.tMin);
    } else if (e.key === 'End' || e.key === 'Escape') {
      e.preventDefault();
      returnToLive();
    }
  };

  liveBtn.addEventListener('click', returnToLive);
  track.addEventListener('pointerdown', onPointerDown);
  track.addEventListener('pointermove', onPointerMove);
  track.addEventListener('pointerup', onPointerUp);
  track.addEventListener('pointerleave', onPointerLeave);
  track.addEventListener('keydown', onKeyDown);

  const unsubs = [];
  if (bus?.on) {
    unsubs.push(bus.on('sim:topology', (topo) => {
      currentTopology = topo || currentTopology;
      scheduleDraw();
    }));
    unsubs.push(bus.on('sim:frame', (frame) => {
      if (fallbackHistory && frame && !localReplaying) {
        fallbackHistory.pushFrame(frame, currentTopology);
      }
      scheduleDraw();
    }));
    unsubs.push(bus.on('sim:status', (s) => {
      if (!s) return;
      simStatus = s.status || simStatus;
      if (simStatus === 'idle') {
        localReplaying = false;
        fallbackHistory?.clear();
      }
      scheduleDraw();
    }));
    unsubs.push(bus.on('theme:changed', scheduleDraw));
    unsubs.push(bus.on('lang:changed', scheduleDraw));
  }
  if (store?.sub) {
    unsubs.push(store.sub('theme', scheduleDraw));
    unsubs.push(store.sub('lang', scheduleDraw));
    unsubs.push(store.sub('sim', (s) => {
      if (s?.status) {
        simStatus = s.status;
        if (simStatus === 'idle') localReplaying = false;
        scheduleDraw();
      }
    }));
  }
  if (app.i18n?.on) {
    unsubs.push(app.i18n.on(scheduleDraw));
  }

  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => {
      syncSize();
      scheduleDraw();
    });
    ro.observe(track);
  }
  const onWinResize = () => { syncSize(); scheduleDraw(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onWinResize);
  }

  syncSize();
  render();

  return {
    scrubToTime,
    returnToLive,
    redraw: scheduleDraw,
    stats() {
      const hist = getHistory();
      return {
        frameCount: hist?.length || 0,
        replaying: isReplaying(),
        tMin: hist?.tMin || 0,
        tMax: hist?.tMax || 0,
        markers: hist?.markers?.length || 0,
      };
    },
    destroy() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      for (const off of unsubs) off?.();
      ro?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onWinResize);
      }
      liveBtn.removeEventListener('click', returnToLive);
      track.removeEventListener('pointerdown', onPointerDown);
      track.removeEventListener('pointermove', onPointerMove);
      track.removeEventListener('pointerup', onPointerUp);
      track.removeEventListener('pointerleave', onPointerLeave);
      track.removeEventListener('keydown', onKeyDown);
      el.replaceChildren();
    },
  };
}
