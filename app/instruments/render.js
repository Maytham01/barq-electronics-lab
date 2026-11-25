/**
 * Shared Canvas2D waveform renderer, phosphor persistence, theme token reader,
 * engraved brass rotary knob widget, and geometric SVG icons (zero emoji).
 */

import { formatStepEng, formatEng } from './units.js';

export function isDayTheme() {
  if (typeof document === 'undefined') return false;
  return document.documentElement?.dataset?.theme === 'day';
}

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getThemeTokens() {
  const day = isDayTheme();
  const defaults = day
    ? {
        sky0: '#F4EFE4', sky1: '#EDE6D6', sky2: '#E3DAC6',
        ink: '#1B1A17', ink2: '#5B574D', ink3: '#847E71',
        brass: '#8A6424', brass2: '#6B4B16',
        line: 'rgba(27, 26, 23, 0.14)', line2: 'rgba(27, 26, 23, 0.24)',
        ch1: '#0D8C80', ch2: '#B57A09', ch3: '#6644E0', ch4: '#D4471E',
        ok: '#178257', warn: '#A87308', error: '#C72D44', info: '#2864BA',
      }
    : {
        sky0: '#070A12', sky1: '#0C1120', sky2: '#141B2E',
        ink: '#E9E4D8', ink2: '#A9A69C', ink3: '#6E6B64',
        brass: '#C8A15A', brass2: '#E6C887',
        line: 'rgba(233, 228, 216, 0.11)', line2: 'rgba(233, 228, 216, 0.20)',
        ch1: '#2FD3C6', ch2: '#F2C14E', ch3: '#8C6BFF', ch4: '#FF6A3D',
        ok: '#57D9A3', warn: '#F2C14E', error: '#FF5D73', info: '#7FB3FF',
      };

  if (typeof getComputedStyle === 'undefined' || typeof document === 'undefined') {
    return { ...defaults, day };
  }
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fb) => cs.getPropertyValue(name).trim() || fb;
  return {
    day,
    sky0: v('--sky-0', defaults.sky0),
    sky1: v('--sky-1', defaults.sky1),
    sky2: v('--sky-2', defaults.sky2),
    ink: v('--ink', defaults.ink),
    ink2: v('--ink-2', defaults.ink2),
    ink3: v('--ink-3', defaults.ink3),
    brass: v('--brass', defaults.brass),
    brass2: v('--brass-2', defaults.brass2),
    line: v('--line', defaults.line),
    line2: v('--line-2', defaults.line2),
    ch1: v('--ch-1', defaults.ch1),
    ch2: v('--ch-2', defaults.ch2),
    ch3: v('--ch-3', defaults.ch3),
    ch4: v('--ch-4', defaults.ch4),
    ok: v('--ok', defaults.ok),
    warn: v('--warn', defaults.warn),
    error: v('--error', defaults.error),
    info: v('--info', defaults.info),
  };
}

export function channelColor(idx, tokens) {
  if (idx === 0) return tokens.ch1;
  if (idx === 1) return tokens.ch2;
  if (idx === 2) return tokens.ch3;
  if (idx === 3) return tokens.ch4;
  return tokens.brass2;
}

/**
 * Resize canvas backing store to HiDPI CSS size only when dimensions or DPR change.
 */
export function syncCanvasSize(canvas, cssW, cssH) {
  const dpr = typeof window !== 'undefined' ? Math.min(2.5, window.devicePixelRatio || 1) : 1;
  const w = Math.max(1, Math.round(cssW));
  const h = Math.max(1, Math.round(cssH));
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  const changed = canvas.width !== bw || canvas.height !== bh;
  if (changed) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Keep engineering canvas axis/unit strings strictly LTR even when document is RTL
    ctx.direction = 'ltr';
  }
  return { w, h, dpr, changed, ctx };
}

/**
 * Draw phosphor decay veil (night) or crisp paper clear (day).
 */
export function clearScopeSurface(ctx, w, h, tokens, phosphor = 0.72) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  if (!tokens.day && phosphor > 0.05) {
    const alpha = Math.max(0.14, Math.min(1, 1 - phosphor * 0.8));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = tokens.sky0;
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.globalAlpha = 1;
    ctx.fillStyle = tokens.sky0;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

/**
 * Render a polyline trace with phosphor bloom on night theme or archival ink on day theme.
 */
export function strokeTrace(ctx, xs, ys, n, color, day, lineW = 1.8) {
  if (n < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);
  for (let i = 1; i < n; i++) ctx.lineTo(xs[i], ys[i]);

  if (!day) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = lineW + 3.2;
    ctx.stroke();
    ctx.globalAlpha = 0.96;
    ctx.lineWidth = lineW;
    ctx.stroke();
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = lineW;
    ctx.stroke();
  }
  ctx.restore();
}

const ICONS = {
  scope: '<path d="M2 12h3l2-6 3 12 3-8 2 2h5"/><rect x="1.5" y="3" width="21" height="18" rx="3" opacity=".35"/>',
  dmm: '<circle cx="12" cy="12" r="9"/><path d="M8 14a5 5 0 0 1 8 0"/><path d="M12 12l3-4"/>',
  fgen: '<path d="M2 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/><circle cx="12" cy="12" r="10" opacity=".28"/>',
  psu: '<path d="M4 8h16M7 12h10M4 16h16"/><circle cx="17" cy="12" r="1.5" fill="currentColor"/>',
  bode: '<path d="M3 18V4M3 18h18"/><path d="M4 7h6c4 0 6 4 10 9"/>',
  logic: '<path d="M3 8h4V5h5v3h4V5h5M3 17h6v-3h4v3h8"/>',
  curve: '<path d="M4 19V4M4 19h16"/><path d="M5 18c5 0 8-1 10-5s2-6 4-8"/>',
  pin: '<path d="M12 17v5M9 10V5l-1-2h8l-1 2v5l3 3v2H6v-2z"/>',
  unpin: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/><path d="M12 5V2M12 22v-3"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<polygon points="7,5 19,12 7,19" fill="currentColor"/>',
  pause: '<rect x="6" y="5" width="4" height="14" fill="currentColor"/><rect x="14" y="5" width="4" height="14" fill="currentColor"/>',
  autoset: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
  export: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

export function svgIcon(name, cls = '') {
  const body = ICONS[name] || ICONS.scope;
  return `<svg class="bq-icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

/**
 * Create an accessible engraved brass rotary knob control.
 * Supports discrete `steps` or continuous `min`/`max` (linear or `log`).
 */
export function createKnob(opts) {
  const {
    label = '',
    value: initVal = 1,
    steps = null,
    min = 0,
    max = 10,
    step = 0.1,
    log = false,
    unit = '',
    color = 'var(--brass)',
    size = 44,
    formatValue = null,
    onChange = () => {},
  } = opts;

  let val = initVal;
  const root = document.createElement('div');
  root.className = 'bi-knob-wrap';

  const dial = document.createElement('div');
  dial.className = 'bi-knob';
  dial.tabIndex = 0;
  dial.setAttribute('role', 'slider');
  dial.setAttribute('aria-label', label);
  dial.style.setProperty('--knob-accent', color);
  dial.style.width = `${size}px`;
  dial.style.height = `${size}px`;

  // 11 radial brass tick marks from -135° to +135°
  let ticksSvg = '';
  for (let i = 0; i <= 10; i++) {
    const a = ((-135 + i * 27) - 90) * (Math.PI / 180);
    const r1 = 19;
    const r2 = i % 5 === 0 ? 22.5 : 21;
    const x1 = 24 + r1 * Math.cos(a);
    const y1 = 24 + r1 * Math.sin(a);
    const x2 = 24 + r2 * Math.cos(a);
    const y2 = 24 + r2 * Math.sin(a);
    ticksSvg += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="bi-knob-tick"/>`;
  }

  dial.innerHTML = `
    <svg viewBox="0 0 48 48" class="bi-knob-svg" aria-hidden="true">
      ${ticksSvg}
      <circle cx="24" cy="24" r="15.5" class="bi-knob-body"/>
      <circle cx="24" cy="24" r="12.5" class="bi-knob-inner"/>
      <g class="bi-knob-rotor">
        <line x1="24" y1="24" x2="24" y2="11" class="bi-knob-needle"/>
        <circle cx="24" cy="12.5" r="1.6" class="bi-knob-pip"/>
      </g>
    </svg>
  `;

  const lblEl = document.createElement('div');
  lblEl.className = 'bi-knob-label';
  lblEl.textContent = label;

  const valEl = document.createElement('div');
  valEl.className = 'bi-knob-val bq-mono bq-num';

  root.append(dial, valEl, lblEl);

  const rotor = dial.querySelector('.bi-knob-rotor');

  function getNorm(v) {
    if (steps?.length) {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < steps.length; i++) {
        const d = Math.abs(steps[i] - v);
        if (d < bd) { bd = d; best = i; }
      }
      return steps.length > 1 ? best / (steps.length - 1) : 0.5;
    }
    if (log && min > 0 && max > min) {
      return Math.max(0, Math.min(1, Math.log(v / min) / Math.log(max / min)));
    }
    return max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0;
  }

  function fromNorm(t) {
    const c = Math.max(0, Math.min(1, t));
    if (steps?.length) {
      const idx = Math.round(c * (steps.length - 1));
      return steps[idx];
    }
    if (log && min > 0 && max > min) {
      return min * Math.pow(max / min, c);
    }
    const raw = min + c * (max - min);
    return step > 0 ? Math.round(raw / step) * step : raw;
  }

  function render() {
    const norm = getNorm(val);
    const deg = -135 + norm * 270;
    if (rotor) rotor.setAttribute('transform', `rotate(${deg.toFixed(1)} 24 24)`);
    const txt = formatValue
      ? formatValue(val)
      : (steps ? formatStepEng(val, unit) : formatEng(val, unit, 3));
    valEl.textContent = txt;
    dial.setAttribute('aria-valuemin', String(steps ? steps[0] : min));
    dial.setAttribute('aria-valuemax', String(steps ? steps[steps.length - 1] : max));
    dial.setAttribute('aria-valuenow', String(val));
    dial.setAttribute('aria-valuetext', txt);
  }

  function commit(next) {
    if (next === val) return;
    val = next;
    render();
    onChange(val);
  }

  function nudge(dir, mult = 1) {
    if (steps?.length) {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < steps.length; i++) {
        const d = Math.abs(steps[i] - val);
        if (d < bd) { bd = d; best = i; }
      }
      const nextIdx = Math.max(0, Math.min(steps.length - 1, best + dir * mult));
      commit(steps[nextIdx]);
      return;
    }
    const norm = getNorm(val);
    const delta = (log ? 0.03 : (step / Math.max(1e-9, max - min) || 0.02)) * dir * mult;
    commit(fromNorm(norm + delta));
  }

  dial.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dial.focus();
    dial.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startX = e.clientX;
    const startNorm = getNorm(val);

    const onMove = (ev) => {
      const dy = startY - ev.clientY;
      const dx = ev.clientX - startX;
      const delta = (dy + dx * 0.4) / (ev.shiftKey ? 450 : 140);
      commit(fromNorm(startNorm + delta));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  dial.addEventListener('wheel', (e) => {
    e.preventDefault();
    nudge(e.deltaY < 0 ? 1 : -1, e.shiftKey ? 2 : 1);
  }, { passive: false });

  dial.addEventListener('dblclick', () => commit(initVal));

  dial.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); nudge(1, 1); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); nudge(-1, 1); }
    else if (e.key === 'PageUp') { e.preventDefault(); nudge(1, 3); }
    else if (e.key === 'PageDown') { e.preventDefault(); nudge(-1, 3); }
    else if (e.key === 'Home') { e.preventDefault(); commit(fromNorm(0)); }
    else if (e.key === 'End') { e.preventDefault(); commit(fromNorm(1)); }
  });

  render();

  return {
    el: root,
    get value() { return val; },
    setValue(v) {
      if (Number.isFinite(v)) {
        val = v;
        render();
      }
    },
    setLabel(txt) {
      lblEl.textContent = txt;
      dial.setAttribute('aria-label', txt);
    },
  };
}
