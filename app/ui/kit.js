/* ==========================================================================
   BARQ | بَرْق — UI Kit Helpers & Interactive Controls
   Owner: A11 (Identity)
   Zero dependencies. Relative ES module only.
   Exports: icon, setTheme, getTheme, prefersReducedMotion, createSpring,
            toast, openMenu, closeMenus, openModal, attachTooltip,
            createKnob, createScrubInput, attachScrub, connectApp, ui
   ========================================================================== */

import { parseEng, formatEng } from '../model/units.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS_URL = new URL('./icons.svg', import.meta.url).href;

export function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* --------------------------------------------------------------------------
   1. Icons (Engraved 24px SVG Sprite)
   -------------------------------------------------------------------------- */

/**
 * Create an engraved SVG icon referencing app/ui/icons.svg.
 * @param {string} name - Icon id (with or without 'ico-' prefix)
 * @param {{ size?: 'sm'|'md'|'lg'|number, className?: string, label?: string }} [opts]
 */
export function icon(name, opts = {}) {
  const { size = 'md', className = '', label = '' } = opts;
  const id = name.startsWith('ico-') ? name : `ico-${name}`;

  const svg = document.createElementNS(SVG_NS, 'svg');
  const classes = ['bq-icon'];
  if (size === 'sm') classes.push('bq-icon--sm');
  else if (size === 'lg') classes.push('bq-icon--lg');
  if (className) classes.push(className);
  svg.setAttribute('class', classes.join(' '));

  if (typeof size === 'number') {
    svg.style.inlineSize = `${size}px`;
    svg.style.blockSize = `${size}px`;
  }

  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }

  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `${ICONS_URL}#${id}`);
  svg.appendChild(use);
  return svg;
}

/* --------------------------------------------------------------------------
   2. Theme Switching ("Sunrise" 600 ms Cross-Fade)
   -------------------------------------------------------------------------- */

let themeTimer = 0;

export function getTheme() {
  return document.documentElement.dataset.theme === 'day' ? 'day' : 'night';
}

export function setTheme(theme, { animate = true } = {}) {
  const next = theme === 'day' ? 'day' : 'night';
  const root = document.documentElement;
  if (root.dataset.theme === next) return next;

  if (animate && !prefersReducedMotion()) {
    clearTimeout(themeTimer);
    root.setAttribute('data-theme-switching', 'true');
    themeTimer = setTimeout(() => {
      root.removeAttribute('data-theme-switching');
    }, 640);
  }
  root.dataset.theme = next;
  return next;
}

/* --------------------------------------------------------------------------
   3. Interruptible Spring Physics (stiffness 260, damping 26)
   -------------------------------------------------------------------------- */

export function createSpring({
  stiffness = 260,
  damping = 26,
  mass = 1,
  value = 0,
  precision = 0.001,
  onUpdate = () => {},
  onRest = () => {},
} = {}) {
  let x = value;
  let target = value;
  let v = 0;
  let raf = 0;
  let lastTs = 0;

  function tick(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.032, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    // Semi-implicit Euler integration (sub-stepped twice for stability)
    const steps = 2;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const f = -stiffness * (x - target) - damping * v;
      v += (f / mass) * h;
      x += v * h;
    }

    onUpdate(x);

    if (Math.abs(target - x) < precision && Math.abs(v) < precision) {
      x = target;
      v = 0;
      raf = 0;
      lastTs = 0;
      onUpdate(x);
      onRest(x);
      return;
    }
    raf = requestAnimationFrame(tick);
  }

  return {
    get value() {
      return x;
    },
    get target() {
      return target;
    },
    set(nextTarget, { immediate = false } = {}) {
      target = nextTarget;
      if (immediate || prefersReducedMotion()) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        lastTs = 0;
        x = nextTarget;
        v = 0;
        onUpdate(x);
        onRest(x);
        return;
      }
      if (!raf) {
        lastTs = 0;
        raf = requestAnimationFrame(tick);
      }
    },
    stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      lastTs = 0;
      v = 0;
    },
  };
}

/* --------------------------------------------------------------------------
   4. Toasts
   -------------------------------------------------------------------------- */

let toastContainer = null;

function ensureToastContainer() {
  if (toastContainer && document.body.contains(toastContainer)) {
    return toastContainer;
  }
  const existing = document.getElementById('barq-toasts') || document.querySelector('.bq-toasts');
  if (existing) {
    toastContainer = existing;
    return toastContainer;
  }
  toastContainer = document.createElement('div');
  toastContainer.id = 'barq-toasts';
  toastContainer.className = 'bq-toasts';
  toastContainer.setAttribute('aria-live', 'polite');
  toastContainer.setAttribute('aria-relevant', 'additions removals');
  document.body.appendChild(toastContainer);
  return toastContainer;
}

/**
 * Show a non-intrusive toast notification.
 * @param {{ kind?: 'info'|'ok'|'warn'|'error', text: string, duration?: number, action?: { label: string, onClick: Function } } | string} opts
 */
export function toast(opts, maybeKind) {
  const cfg = typeof opts === 'string'
    ? { text: opts, kind: maybeKind || 'info' }
    : (opts || {});

  const { kind = 'info', text = '', duration = 3800, action = null } = cfg;
  const host = ensureToastContainer();

  const el = document.createElement('div');
  el.className = 'bq-toast';
  el.dataset.kind = kind;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');

  const dot = document.createElement('span');
  dot.className = 'bq-toast-dot';
  dot.setAttribute('aria-hidden', 'true');

  const msg = document.createElement('div');
  msg.style.flex = '1 1 auto';
  msg.textContent = text;

  el.append(dot, msg);

  if (action && action.label) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bq-btn bq-btn--sm bq-btn--ghost';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      action.onClick?.();
      close();
    });
    el.appendChild(btn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'bq-icon-btn bq-icon-btn--sm';
  closeBtn.setAttribute('aria-label', 'Dismiss');
  closeBtn.appendChild(icon('close', { size: 'sm' }));
  el.appendChild(closeBtn);

  let closed = false;
  let timer = 0;

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), prefersReducedMotion() ? 0 : 150);
  }

  closeBtn.addEventListener('click', close);
  if (duration > 0 && Number.isFinite(duration)) {
    timer = setTimeout(close, duration);
    el.addEventListener('mouseenter', () => clearTimeout(timer));
    el.addEventListener('mouseleave', () => {
      timer = setTimeout(close, Math.min(duration, 1800));
    });
  }

  host.appendChild(el);
  return { el, close };
}

export function clearToasts() {
  if (toastContainer) toastContainer.replaceChildren();
}

/* --------------------------------------------------------------------------
   5. Context / Dropdown Menus
   -------------------------------------------------------------------------- */

let activeMenuCleanup = null;

export function closeMenus() {
  if (activeMenuCleanup) {
    activeMenuCleanup();
    activeMenuCleanup = null;
  }
}

/**
 * Open a floating menu anchored to an element or { x, y } point.
 * @param {HTMLElement | { x: number, y: number }} anchor
 * @param {Array} items
 * @param {{ onSelect?: (item: any) => void, align?: 'start'|'end' }} [opts]
 */
export function openMenu(anchor, items = [], opts = {}) {
  closeMenus();

  const { onSelect = null, align = 'start' } = opts;
  const previousFocus = document.activeElement;
  const isRtl = getComputedStyle(document.documentElement).direction === 'rtl';

  const menu = document.createElement('div');
  menu.className = 'bq-menu';
  menu.setAttribute('role', 'menu');
  menu.tabIndex = -1;

  const focusables = [];

  for (const item of items) {
    if (!item) continue;
    if (item.separator) {
      const sep = document.createElement('div');
      sep.className = 'bq-menu-sep';
      sep.setAttribute('role', 'separator');
      menu.appendChild(sep);
      continue;
    }
    if (item.header) {
      const hdr = document.createElement('div');
      hdr.className = 'bq-menu-header';
      hdr.textContent = item.header;
      menu.appendChild(hdr);
      continue;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bq-menu-item' + (item.danger ? ' bq-menu-item--danger' : '');
    btn.setAttribute('role', 'menuitem');
    if (item.disabled) btn.disabled = true;

    const main = document.createElement('span');
    main.className = 'bq-menu-item-main';
    if (item.checked !== undefined) {
      const mark = item.checked ? icon('check', { size: 'sm' }) : document.createElement('span');
      if (!item.checked) mark.style.inlineSize = '15px';
      main.appendChild(mark);
    } else if (item.icon) {
      main.appendChild(icon(item.icon, { size: 'sm' }));
    }

    const lbl = document.createElement('span');
    lbl.textContent = item.label ?? '';
    main.appendChild(lbl);
    btn.appendChild(main);

    if (item.shortcut) {
      const kbd = document.createElement('kbd');
      kbd.className = 'bq-kbd';
      kbd.textContent = item.shortcut;
      btn.appendChild(kbd);
    }

    btn.addEventListener('click', () => {
      if (item.disabled) return;
      close(false);
      item.action?.(item);
      onSelect?.(item);
    });

    menu.appendChild(btn);
    if (!item.disabled) focusables.push(btn);
  }

  menu.style.visibility = 'hidden';
  document.body.appendChild(menu);

  // Compute safe viewport coordinates
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;

  let left = margin;
  let top = margin;

  if (anchor && typeof anchor.getBoundingClientRect === 'function') {
    const rect = anchor.getBoundingClientRect();
    const alignRight = (align === 'end' && !isRtl) || (align === 'start' && isRtl);
    left = alignRight ? rect.right - mw : rect.left;
    top = rect.bottom + 4;
    if (top + mh > vh - margin && rect.top - mh - 4 >= margin) {
      top = rect.top - mh - 4;
    }
  } else if (anchor && typeof anchor.x === 'number') {
    left = anchor.x;
    top = anchor.y;
  }

  left = Math.max(margin, Math.min(vw - mw - margin, left));
  top = Math.max(margin, Math.min(vh - mh - margin, top));

  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.visibility = 'visible';

  let closed = false;
  function close(restoreFocus = true) {
    if (closed) return;
    closed = true;
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    menu.remove();
    if (activeMenuCleanup === close) activeMenuCleanup = null;
    if (restoreFocus && previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus();
    }
  }

  function onOutside(e) {
    if (!menu.contains(e.target) && (!anchor?.contains || !anchor.contains(e.target))) {
      close(false);
    }
  }

  function onResize() {
    close(false);
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    }
    if (!focusables.length) return;
    const idx = focusables.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusables[(idx + 1) % focusables.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusables[(idx - 1 + focusables.length) % focusables.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusables[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      focusables[focusables.length - 1].focus();
    }
  }

  activeMenuCleanup = close;
  setTimeout(() => {
    if (closed) return;
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
  }, 0);

  (focusables[0] || menu).focus();
  return { el: menu, close };
}

/* --------------------------------------------------------------------------
   6. Modals (with Focus Trap & Escape Handling)
   -------------------------------------------------------------------------- */

function getFocusable(root) {
  return [...root.querySelectorAll(
    'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
  )].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/**
 * Open an accessible modal dialog.
 * @param {{ title?: string, body?: Node|string, footer?: Node|null, size?: 'md'|'lg', closeOnBackdrop?: boolean, onClose?: Function }} opts
 */
export function openModal(opts = {}) {
  const {
    title = '',
    body = '',
    footer = null,
    size = 'md',
    closeOnBackdrop = true,
    onClose = null,
  } = opts;

  const previousFocus = document.activeElement;

  const backdrop = document.createElement('div');
  backdrop.className = 'bq-backdrop';

  const modal = document.createElement('div');
  modal.className = 'bq-modal' + (size === 'lg' ? ' bq-modal--lg' : '');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  const titleId = `bq-modal-${Math.random().toString(36).slice(2, 8)}`;
  modal.setAttribute('aria-labelledby', titleId);

  const head = document.createElement('div');
  head.className = 'bq-modal-head';

  const titleEl = document.createElement('h2');
  titleEl.className = 'bq-modal-title';
  titleEl.id = titleId;
  titleEl.textContent = title;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'bq-icon-btn';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.appendChild(icon('close'));

  head.append(titleEl, closeBtn);
  modal.appendChild(head);

  const bodyEl = document.createElement('div');
  bodyEl.className = 'bq-modal-body';
  if (body instanceof Node) bodyEl.appendChild(body);
  else bodyEl.textContent = String(body ?? '');
  modal.appendChild(bodyEl);

  if (footer) {
    const footEl = document.createElement('div');
    footEl.className = 'bq-modal-foot';
    if (footer instanceof Node) footEl.appendChild(footer);
    modal.appendChild(footEl);
  }

  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    onClose?.();
    if (previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus();
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'Tab') {
      const list = getFocusable(modal);
      if (!list.length) {
        e.preventDefault();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('pointerdown', (e) => {
    if (closeOnBackdrop && e.target === backdrop) close();
  });
  document.addEventListener('keydown', onKey, true);

  const initialFocus = getFocusable(bodyEl)[0] || getFocusable(modal)[0] || closeBtn;
  initialFocus.focus();

  return {
    el: modal,
    bodyEl,
    backdrop,
    close,
    setTitle(nextTitle) {
      titleEl.textContent = nextTitle;
    },
  };
}

/* --------------------------------------------------------------------------
   7. Positioned Tooltips
   -------------------------------------------------------------------------- */

export function attachTooltip(target, textOrFn, { delay = 280 } = {}) {
  let tip = null;
  let timer = 0;

  function show() {
    const text = typeof textOrFn === 'function' ? textOrFn() : textOrFn;
    if (!text) return;
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'bq-tooltip';
      tip.setAttribute('role', 'tooltip');
      document.body.appendChild(tip);
    }
    tip.textContent = text;
    const rect = target.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = rect.left + rect.width / 2 - tw / 2;
    let top = rect.bottom + 6;
    if (top + th > window.innerHeight - 8) top = rect.top - th - 6;
    left = Math.max(8, Math.min(window.innerWidth - tw - 8, left));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    tip.classList.add('is-open');
  }

  function hide() {
    clearTimeout(timer);
    if (tip) {
      tip.remove();
      tip = null;
    }
  }

  function onEnter() {
    clearTimeout(timer);
    timer = setTimeout(show, delay);
  }

  target.addEventListener('mouseenter', onEnter);
  target.addEventListener('mouseleave', hide);
  target.addEventListener('focus', show);
  target.addEventListener('blur', hide);
  target.addEventListener('pointerdown', hide);

  return function detach() {
    hide();
    target.removeEventListener('mouseenter', onEnter);
    target.removeEventListener('mouseleave', hide);
    target.removeEventListener('focus', show);
    target.removeEventListener('blur', hide);
    target.removeEventListener('pointerdown', hide);
  };
}

/* --------------------------------------------------------------------------
   8. Astrolabe Rotary Knob (Spring Physics + Keyboard + Wheel + Pointer Drag)
   -------------------------------------------------------------------------- */

function polarToXY(cx, cy, r, deg) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function describeArc(cx, cy, r, startDeg, endDeg) {
  if (Math.abs(endDeg - startDeg) < 0.1) return '';
  const [x1, y1] = polarToXY(cx, cy, r, startDeg);
  const [x2, y2] = polarToXY(cx, cy, r, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  const sweep = endDeg > startDeg ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/**
 * Create an engraved astrolabe rotary knob with spring physics.
 * @param {object} opts
 */
export function createKnob(opts = {}) {
  let {
    value = 1,
    defaultValue = value,
    min = 0,
    max = 100,
    step = 0,
    log = false,
    size = 36,
    label = '',
    showValue = true,
    format = (v) => String(Math.round(v * 100) / 100),
    onChange = null,
    onCommit = null,
  } = opts;

  const START_DEG = -135;
  const END_DEG = 135;
  const SPAN_DEG = END_DEG - START_DEG;

  function clamp(v) {
    let n = Math.max(min, Math.min(max, v));
    if (step > 0 && !log) {
      n = min + Math.round((n - min) / step) * step;
      n = Math.max(min, Math.min(max, n));
    }
    return n;
  }

  function valueToNorm(v) {
    if (max <= min) return 0;
    if (log && min > 0) {
      return Math.log(v / min) / Math.log(max / min);
    }
    return (v - min) / (max - min);
  }

  function normToValue(t) {
    const tc = Math.max(0, Math.min(1, t));
    if (log && min > 0) {
      return clamp(min * Math.pow(max / min, tc));
    }
    return clamp(min + tc * (max - min));
  }

  value = clamp(value);

  const root = document.createElement('div');
  root.className = 'bq-knob';
  root.style.setProperty('--knob-size', `${size}px`);

  const dial = document.createElement('div');
  dial.className = 'bq-knob-dial';
  dial.tabIndex = 0;
  dial.setAttribute('role', 'slider');
  dial.setAttribute('aria-valuemin', String(min));
  dial.setAttribute('aria-valuemax', String(max));
  if (label) dial.setAttribute('aria-label', label);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'bq-knob-svg');
  svg.setAttribute('viewBox', '0 0 44 44');

  // Outer engraved tick marks (9 radial ticks along the 270° arc)
  const ticksGroup = document.createElementNS(SVG_NS, 'g');
  ticksGroup.setAttribute('stroke', 'var(--line-2)');
  ticksGroup.setAttribute('stroke-width', '1');
  ticksGroup.setAttribute('stroke-linecap', 'round');
  for (let i = 0; i <= 8; i++) {
    const deg = START_DEG + (i / 8) * SPAN_DEG;
    const rIn = i % 2 === 0 ? 18.2 : 19.0;
    const [x1, y1] = polarToXY(22, 22, rIn, deg);
    const [x2, y2] = polarToXY(22, 22, 20.6, deg);
    const tick = document.createElementNS(SVG_NS, 'line');
    tick.setAttribute('x1', x1.toFixed(2));
    tick.setAttribute('y1', y1.toFixed(2));
    tick.setAttribute('x2', x2.toFixed(2));
    tick.setAttribute('y2', y2.toFixed(2));
    ticksGroup.appendChild(tick);
  }

  // Track background arc
  const trackArc = document.createElementNS(SVG_NS, 'path');
  trackArc.setAttribute('d', describeArc(22, 22, 15.5, START_DEG, END_DEG));
  trackArc.setAttribute('fill', 'none');
  trackArc.setAttribute('stroke', 'var(--line-2)');
  trackArc.setAttribute('stroke-width', '1.8');
  trackArc.setAttribute('stroke-linecap', 'round');

  // Active brass arc
  const activeArc = document.createElementNS(SVG_NS, 'path');
  activeArc.setAttribute('fill', 'none');
  activeArc.setAttribute('stroke', 'var(--brass)');
  activeArc.setAttribute('stroke-width', '2');
  activeArc.setAttribute('stroke-linecap', 'round');

  // Inner astrolabe bezel
  const body = document.createElementNS(SVG_NS, 'circle');
  body.setAttribute('cx', '22');
  body.setAttribute('cy', '22');
  body.setAttribute('r', '11.5');
  body.setAttribute('fill', 'var(--sky-2)');
  body.setAttribute('stroke', 'var(--line-brass)');
  body.setAttribute('stroke-width', '1.2');

  // Indicator needle
  const needle = document.createElementNS(SVG_NS, 'line');
  needle.setAttribute('x1', '22');
  needle.setAttribute('y1', '22');
  needle.setAttribute('x2', '22');
  needle.setAttribute('y2', '12.5');
  needle.setAttribute('stroke', 'var(--brass-2)');
  needle.setAttribute('stroke-width', '1.8');
  needle.setAttribute('stroke-linecap', 'round');

  const center = document.createElementNS(SVG_NS, 'circle');
  center.setAttribute('cx', '22');
  center.setAttribute('cy', '22');
  center.setAttribute('r', '2');
  center.setAttribute('fill', 'var(--brass)');

  svg.append(ticksGroup, trackArc, activeArc, body, needle, center);
  dial.appendChild(svg);
  root.appendChild(dial);

  let readOut = null;
  if (showValue) {
    readOut = document.createElement('span');
    readOut.className = 'bq-knob-value';
    root.appendChild(readOut);
  }

  function renderAtNorm(norm) {
    const deg = START_DEG + Math.max(0, Math.min(1, norm)) * SPAN_DEG;
    activeArc.setAttribute('d', describeArc(22, 22, 15.5, START_DEG, deg));
    needle.setAttribute('transform', `rotate(${deg.toFixed(2)} 22 22)`);
  }

  const spring = createSpring({
    stiffness: 260,
    damping: 26,
    value: valueToNorm(value),
    precision: 0.0008,
    onUpdate: renderAtNorm,
  });

  function syncText() {
    const formatted = format(value);
    dial.setAttribute('aria-valuenow', String(value));
    dial.setAttribute('aria-valuetext', formatted);
    if (readOut) readOut.textContent = formatted;
  }

  function applyValue(next, { emit = true, immediate = false } = {}) {
    const clamped = clamp(next);
    const changed = clamped !== value;
    value = clamped;
    spring.set(valueToNorm(value), { immediate });
    syncText();
    if (emit && changed) onChange?.(value);
  }

  renderAtNorm(valueToNorm(value));
  syncText();

  // Pointer vertical/horizontal drag
  let dragging = false;
  let startY = 0;
  let startX = 0;
  let startNorm = 0;

  dial.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dial.focus();
    dragging = true;
    startY = e.clientY;
    startX = e.clientX;
    startNorm = valueToNorm(value);
    dial.setPointerCapture(e.pointerId);
  });

  dial.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const fine = e.shiftKey ? 0.2 : 1;
    const deltaPx = (startY - e.clientY) + (e.clientX - startX) * 0.5;
    const nextNorm = Math.max(0, Math.min(1, startNorm + (deltaPx / 140) * fine));
    applyValue(normToValue(nextNorm), { emit: true });
  });

  function endDrag(e) {
    if (!dragging) return;
    dragging = false;
    try { dial.releasePointerCapture(e.pointerId); } catch {}
    onCommit?.(value);
  }
  dial.addEventListener('pointerup', endDrag);
  dial.addEventListener('pointercancel', endDrag);

  dial.addEventListener('dblclick', () => {
    applyValue(defaultValue, { emit: true });
    onCommit?.(value);
  });

  dial.addEventListener('wheel', (e) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const deltaNorm = dir * (e.shiftKey ? 0.01 : 0.04);
    applyValue(normToValue(valueToNorm(value) + deltaNorm), { emit: true });
    onCommit?.(value);
  }, { passive: false });

  dial.addEventListener('keydown', (e) => {
    let deltaNorm = 0;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') deltaNorm = e.shiftKey ? 0.01 : 0.04;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') deltaNorm = -(e.shiftKey ? 0.01 : 0.04);
    else if (e.key === 'PageUp') deltaNorm = 0.12;
    else if (e.key === 'PageDown') deltaNorm = -0.12;
    else if (e.key === 'Home') { applyValue(min); onCommit?.(value); e.preventDefault(); return; }
    else if (e.key === 'End') { applyValue(max); onCommit?.(value); e.preventDefault(); return; }
    else return;

    e.preventDefault();
    applyValue(normToValue(valueToNorm(value) + deltaNorm), { emit: true });
    onCommit?.(value);
  });

  return {
    el: root,
    getValue: () => value,
    setValue: (v, opts2 = {}) => applyValue(v, { emit: false, ...opts2 }),
    destroy: () => spring.stop(),
  };
}

/* --------------------------------------------------------------------------
   9. Drag-Scrub Number Input (uses app/model/units.js)
   -------------------------------------------------------------------------- */

/**
 * Attach horizontal drag-scrub behavior to any handle element (e.g., parameter label or unit pill).
 */
export function attachScrub(handleEl, {
  getValue,
  setValue,
  min = -Infinity,
  max = Infinity,
  log = false,
  step = 0,
  sensitivity = 110,
  onStart = null,
  onCommit = null,
} = {}) {
  handleEl.classList.add('bq-scrub-handle');
  let active = false;
  let moved = false;
  let startX = 0;
  let startVal = 0;

  function clamp(v) {
    let n = Math.max(min, Math.min(max, v));
    if (step > 0 && !log) n = Math.round(n / step) * step;
    return Math.max(min, Math.min(max, n));
  }

  function onDown(e) {
    if (e.button !== 0) return;
    active = true;
    moved = false;
    startX = e.clientX;
    startVal = Number(getValue());
    if (!Number.isFinite(startVal)) startVal = min > 0 && Number.isFinite(min) ? min : 1;
    handleEl.setPointerCapture(e.pointerId);
  }

  function onMove(e) {
    if (!active) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) < 3) return;
    if (!moved) {
      moved = true;
      onStart?.();
    }
    const fine = e.shiftKey ? 0.15 : 1;
    let next;
    if (log || (Math.abs(startVal) > 0 && !step)) {
      const base = startVal === 0 ? (min > 0 && Number.isFinite(min) ? min : 1e-3) : startVal;
      const factor = Math.pow(10, (dx * fine) / sensitivity);
      next = base >= 0 ? base * factor : base / factor;
    } else {
      const inc = step > 0 ? step : 1;
      next = startVal + (dx / 8) * inc * fine;
    }
    setValue(clamp(next));
  }

  function onUp(e) {
    if (!active) return;
    active = false;
    try { handleEl.releasePointerCapture(e.pointerId); } catch {}
    if (moved) onCommit?.(Number(getValue()));
  }

  handleEl.addEventListener('pointerdown', onDown);
  handleEl.addEventListener('pointermove', onMove);
  handleEl.addEventListener('pointerup', onUp);
  handleEl.addEventListener('pointercancel', onUp);

  return () => {
    handleEl.removeEventListener('pointerdown', onDown);
    handleEl.removeEventListener('pointermove', onMove);
    handleEl.removeEventListener('pointerup', onUp);
    handleEl.removeEventListener('pointercancel', onUp);
  };
}

/**
 * Create a precision input with unit suffix and logarithmic/linear drag-scrubbing.
 */
export function createScrubInput(opts = {}) {
  const {
    value = 1000,
    unit = '',
    min = -Infinity,
    max = Infinity,
    step = 0,
    log = false,
    label = '',
    parse = parseEng,
    format = (v) => formatEng(v, ''),
    onChange = null,
    onCommit = null,
  } = opts;

  let current = Number(value);

  const wrap = document.createElement('div');
  wrap.className = 'bq-unit-input';

  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.spellcheck = false;
  if (label) input.setAttribute('aria-label', label);
  input.value = format(current);
  wrap.appendChild(input);

  let suffix = null;
  if (unit) {
    suffix = document.createElement('span');
    suffix.className = 'bq-unit-suffix';
    suffix.textContent = unit;
    suffix.title = 'Drag to adjust';
    wrap.appendChild(suffix);
  }

  function clamp(v) {
    let n = Math.max(min, Math.min(max, v));
    if (step > 0 && !log) n = Math.round(n / step) * step;
    return Math.max(min, Math.min(max, n));
  }

  function setValue(v, { emit = false, formatInput = true } = {}) {
    if (!Number.isFinite(v)) return;
    const next = clamp(v);
    const changed = next !== current;
    current = next;
    wrap.classList.remove('is-invalid');
    if (formatInput) input.value = format(current);
    if (emit && changed) onChange?.(current);
  }

  function commitFromText() {
    const parsed = parse(input.value);
    if (!Number.isFinite(parsed)) {
      wrap.classList.add('is-invalid');
      return false;
    }
    const next = clamp(parsed);
    current = next;
    wrap.classList.remove('is-invalid');
    input.value = format(current);
    onChange?.(current);
    onCommit?.(current);
    return true;
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (commitFromText()) input.select();
    } else if (e.key === 'Escape') {
      wrap.classList.remove('is-invalid');
      input.value = format(current);
      input.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const dir = e.key === 'ArrowUp' ? 1 : -1;
      const pct = e.shiftKey ? 0.01 : 0.1;
      const next = step > 0 && !log
        ? current + dir * step * (e.shiftKey ? 0.1 : 1)
        : (current === 0 ? dir * 1e-3 : current * (1 + dir * pct));
      setValue(next, { emit: true });
      onCommit?.(current);
    }
  });

  input.addEventListener('blur', () => {
    if (!wrap.classList.contains('is-invalid')) commitFromText();
    else {
      wrap.classList.remove('is-invalid');
      input.value = format(current);
    }
  });

  input.addEventListener('focus', () => input.select());

  const detachSuffix = suffix ? attachScrub(suffix, {
    getValue: () => current,
    setValue: (v) => setValue(v, { emit: true }),
    min,
    max,
    log,
    step,
    onStart: () => wrap.classList.add('is-scrubbing'),
    onCommit: (v) => {
      wrap.classList.remove('is-scrubbing');
      onCommit?.(v);
    },
  }) : () => {};

  return {
    el: wrap,
    input,
    getValue: () => current,
    setValue: (v) => setValue(v, { emit: false }),
    destroy: detachSuffix,
  };
}

/* --------------------------------------------------------------------------
   10. App Shell Integration (CONTRACT §7)
   -------------------------------------------------------------------------- */

export const ui = {
  icon,
  setTheme,
  getTheme,
  prefersReducedMotion,
  createSpring,
  toast,
  clearToasts,
  openMenu,
  closeMenus,
  openModal,
  attachTooltip,
  createKnob,
  createScrubInput,
  attachScrub,
};

export function mount(_el, app) {
  if (app?.bus) {
    app.bus.on('ui:toast', (payload) => toast(payload));
  }
  if (app?.store) {
    setTheme(app.store.get('theme') || 'night', { animate: false });
    app.store.sub('theme', (theme) => setTheme(theme, { animate: true }));
  }
  return ui;
}
