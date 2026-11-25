/**
 * Canvas Probe Lenses (Astrolabe Dual-Bezel Scope Lens + Crescent DMM Gauge)
 * and 450 ms curved spring flight animation to the Observatory Deck (DESIGN.md §3).
 */

import {
  VOLTS_DIV_STEPS,
  TIME_DIV_STEPS,
  nextScaleStep,
  formatStepEng,
  formatEng,
  formatReadout,
} from './units.js';
import {
  findTrigger,
  measureWaveform,
  resampleUniform,
} from './dsp.js';
import {
  getThemeTokens,
  channelColor,
  syncCanvasSize,
  clearScopeSurface,
  strokeTrace,
  svgIcon,
  prefersReducedMotion,
} from './render.js';
import { resolveTargetWorld, worldToScreen, screenToWorld } from './probes.js';

function stepIndex(steps, val) {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < steps.length; i++) {
    const d = Math.abs(Math.log(steps[i]) - Math.log(Math.max(1e-12, val)));
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/**
 * Animate a lens flying along a curved parabolic path with spring easing (450 ms)
 * into the Observatory Deck.
 */
export function flyLensToDeck(lensEl, deckEl, onLand) {
  if (!lensEl || !deckEl || prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') {
    onLand?.();
    return;
  }

  const from = lensEl.getBoundingClientRect();
  const to = deckEl.getBoundingClientRect();
  if (from.width <= 0 || to.width <= 0) {
    onLand?.();
    return;
  }

  const startX = from.left + from.width * 0.5;
  const startY = from.top + from.height * 0.5;
  const endX = to.left + Math.min(to.width * 0.3, 180);
  const endY = to.top + Math.min(to.height * 0.45, 72);
  // Arc sideways & upward slightly before descending into the deck
  const ctrlX = (startX + endX) * 0.5 + (startX > endX ? 70 : -70);
  const ctrlY = Math.min(startY, endY) - 65;

  const ghost = document.createElement('div');
  ghost.className = 'bi-fly-ghost';
  ghost.style.left = `${startX}px`;
  ghost.style.top = `${startY}px`;
  document.body.appendChild(ghost);

  const dur = 450;
  const t0 = performance.now();
  // Spring curve (critically/slightly underdamped ~260 stiffness / 26 damping feel)
  const springEase = (u) => 1 - Math.exp(-7.2 * u) * Math.cos(4.2 * u);

  function frame(now) {
    const u = Math.min(1, (now - t0) / dur);
    const e = u >= 1 ? 1 : springEase(u);
    const inv = 1 - e;
    const x = inv * inv * startX + 2 * inv * e * ctrlX + e * e * endX;
    const y = inv * inv * startY + 2 * inv * e * ctrlY + e * e * endY;
    const scale = 1 - 0.38 * e;
    const radius = 50 - 38 * e;
    ghost.style.left = `${x}px`;
    ghost.style.top = `${y}px`;
    ghost.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    ghost.style.borderRadius = `${radius.toFixed(1)}%`;
    ghost.style.opacity = String(1 - 0.65 * Math.pow(u, 2));

    if (u < 1) {
      requestAnimationFrame(frame);
    } else {
      ghost.remove();
      onLand?.();
    }
  }

  requestAnimationFrame(frame);
}

/**
 * Compute stage-relative screen coordinates of an instrument's world anchor,
 * falling back cleanly if editor isn't mounted.
 */
function getAnchorScreen(inst, app, lensesEl) {
  const view = app?.store?.get?.('view') || { x: 0, y: 0, zoom: 1 };
  const world = resolveTargetWorld(inst.target, app);
  if (world) {
    if (app?.editor?.worldToScreen) {
      return app.editor.worldToScreen(world);
    }
    return worldToScreen(world, view);
  }
  const rect = lensesEl?.getBoundingClientRect?.();
  const w = rect?.width || 800;
  const h = rect?.height || 500;
  return [inst.ui.fallbackX ?? w * 0.45, inst.ui.fallbackY ?? h * 0.35];
}

function targetKey(t) {
  return `${t?.net || ''}:${t?.netB || ''}:${t?.part || ''}:${t?.pin || ''}`;
}

function attachNeedleRebind(reticleEl, inst, app, lensesEl, onRetarget, onCommit) {
  reticleEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    reticleEl.setPointerCapture(e.pointerId);
    let lastBound = targetKey(inst.target);

    const onMove = (ev) => {
      const box = lensesEl.getBoundingClientRect();
      const sx = ev.clientX - box.left;
      const sy = ev.clientY - box.top;
      if (app?.editor?.hitTest) {
        const hit = app.editor.hitTest(sx, sy);
        if (hit && hit.kind !== 'empty') {
          const prevNetB = inst.target?.netB;
          const next = {};
          if (prevNetB) next.netB = prevNetB;
          if (hit.kind === 'wire') {
            if (hit.net) next.net = hit.net;
          } else if (hit.kind === 'pin') {
            if (hit.net) next.net = hit.net;
            if (hit.id) next.part = hit.id;
            if (hit.pin) next.pin = hit.pin;
          } else if (hit.kind === 'part') {
            if (hit.net) next.net = hit.net;
            if (hit.id) next.part = hit.id;
          }
          const pt = hit.pinPos || hit.world;
          if (Array.isArray(pt) && pt.length >= 2) next.world = [pt[0], pt[1]];
          inst.target = next;
          const nextKey = targetKey(next);
          const changed = nextKey !== lastBound;
          if (changed) lastBound = nextKey;
          onRetarget?.(inst.target, changed);
          return;
        }
      }
      const view = app?.store?.get?.('view') || { x: 0, y: 0, zoom: 1 };
      const wPt = app?.editor?.screenToWorld
        ? app.editor.screenToWorld([sx, sy])
        : screenToWorld([sx, sy], view);
      inst.target.world = [Math.round(wPt[0]), Math.round(wPt[1])];
      onRetarget?.(inst.target, false);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onCommit?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}

function buildRingTicks(cx, cy, r1, r2, count, cls) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const a = (-135 + (i / (count - 1)) * 270 - 90) * (Math.PI / 180);
    const x1 = cx + r1 * Math.cos(a);
    const y1 = cy + r1 * Math.sin(a);
    const x2 = cx + r2 * Math.cos(a);
    const y2 = cy + r2 * Math.sin(a);
    const major = i % 3 === 0 ? ' major' : '';
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="${cls}${major}"/>`;
  }
  return out;
}

/**
 * Create the Astrolabe Scope Probe Lens element + 60fps Canvas2D renderer.
 */
export function createScopeLens(inst, ctxObj) {
  const { app, lensesEl, i18n, onPin, onClose, onTargetChange, onStateChange } = ctxObj;
  const SIZE = 196;
  const CX = SIZE / 2;
  const CY = SIZE / 2;

  const wrap = document.createElement('div');
  wrap.className = 'bi-lens-anchor';
  wrap.dataset.probeId = inst.id;

  // Needle SVG connecting reticle to disc
  const needleSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  needleSvg.setAttribute('class', 'bi-lens-leader');
  needleSvg.innerHTML = `<line class="bi-leader-line"/><circle class="bi-leader-joint" r="3"/>`;

  const reticle = document.createElement('button');
  reticle.type = 'button';
  reticle.className = 'bi-reticle';
  reticle.setAttribute('aria-label', i18n.t('lens.dragNeedle'));
  reticle.title = i18n.t('lens.dragNeedle');

  const disc = document.createElement('div');
  disc.className = 'bi-scope-lens';
  disc.tabIndex = 0;
  disc.setAttribute('role', 'region');
  disc.setAttribute('aria-label', `${i18n.t('lens.scope')} ${inst.target?.net || ''}`);

  const outerTicks = buildRingTicks(CX, CY, 89, 95, VOLTS_DIV_STEPS.length, 'bi-bezel-tick-v');
  const innerTicks = buildRingTicks(CX, CY, 74, 79, TIME_DIV_STEPS.length, 'bi-bezel-tick-t');

  disc.innerHTML = `
    <canvas class="bi-lens-canvas" width="136" height="136"></canvas>
    <svg class="bi-bezel-svg" viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true">
      <circle cx="${CX}" cy="${CY}" r="96" class="bi-bezel-rim"/>
      <circle cx="${CX}" cy="${CY}" r="82" class="bi-bezel-mid"/>
      <circle cx="${CX}" cy="${CY}" r="68" class="bi-bezel-aperture"/>
      ${outerTicks}
      ${innerTicks}
      <g class="bi-bezel-pip-v"><polygon points="${CX},3 ${CX - 3.5},10 ${CX + 3.5},10"/></g>
      <g class="bi-bezel-pip-t"><polygon points="${CX},18 ${CX - 3},24 ${CX + 3},24"/></g>
    </svg>
    <div class="bi-ring-hit bi-ring-outer" tabindex="0" role="slider" aria-label="${i18n.t('lens.outerRing')}"></div>
    <div class="bi-ring-hit bi-ring-inner" tabindex="0" role="slider" aria-label="${i18n.t('lens.innerRing')}"></div>
    <div class="bi-lens-face" aria-hidden="true"></div>
    <div class="bi-lens-hud-top bq-mono bq-num">
      <span class="bi-lens-net"></span>
    </div>
    <div class="bi-lens-hud-bot bq-mono bq-num">
      <span class="bi-lens-scale"></span>
      <span class="bi-lens-meas"></span>
    </div>
    <div class="bi-lens-actions">
      <button type="button" class="bi-lens-btn bi-pin-btn" title="${i18n.t('deck.pin')}" aria-label="${i18n.t('deck.pin')}">${svgIcon('pin', 'bq-icon--sm')}</button>
      <button type="button" class="bi-lens-btn bi-close-btn" title="${i18n.t('deck.close')}" aria-label="${i18n.t('deck.close')}">${svgIcon('close', 'bq-icon--sm')}</button>
    </div>
  `;

  wrap.append(needleSvg, reticle, disc);

  const canvas = disc.querySelector('.bi-lens-canvas');
  const netEl = disc.querySelector('.bi-lens-net');
  const scaleEl = disc.querySelector('.bi-lens-scale');
  const measEl = disc.querySelector('.bi-lens-meas');
  const pipV = disc.querySelector('.bi-bezel-pip-v');
  const pipT = disc.querySelector('.bi-bezel-pip-t');
  const outerHit = disc.querySelector('.bi-ring-outer');
  const innerHit = disc.querySelector('.bi-ring-inner');
  const leaderLine = needleSvg.querySelector('.bi-leader-line');
  const leaderJoint = needleSvg.querySelector('.bi-leader-joint');

  const chState = inst.state.channels[0];
  let offsetX = inst.ui.lensDx ?? 82;
  let offsetY = inst.ui.lensDy ?? -108;

  function syncRings() {
    const vIdx = stepIndex(VOLTS_DIV_STEPS, chState.voltsPerDiv);
    const tIdx = stepIndex(TIME_DIV_STEPS, inst.state.timePerDiv);
    const degV = -135 + (vIdx / Math.max(1, VOLTS_DIV_STEPS.length - 1)) * 270;
    const degT = -135 + (tIdx / Math.max(1, TIME_DIV_STEPS.length - 1)) * 270;
    pipV?.setAttribute('transform', `rotate(${degV.toFixed(1)} ${CX} ${CY})`);
    pipT?.setAttribute('transform', `rotate(${degT.toFixed(1)} ${CX} ${CY})`);

    outerHit.setAttribute('aria-valuemin', String(VOLTS_DIV_STEPS[0]));
    outerHit.setAttribute('aria-valuemax', String(VOLTS_DIV_STEPS[VOLTS_DIV_STEPS.length - 1]));
    outerHit.setAttribute('aria-valuenow', String(chState.voltsPerDiv));
    outerHit.setAttribute('aria-valuetext', `${formatStepEng(chState.voltsPerDiv, 'V')}/div`);
    innerHit.setAttribute('aria-valuemin', String(TIME_DIV_STEPS[0]));
    innerHit.setAttribute('aria-valuemax', String(TIME_DIV_STEPS[TIME_DIV_STEPS.length - 1]));
    innerHit.setAttribute('aria-valuenow', String(inst.state.timePerDiv));
    innerHit.setAttribute('aria-valuetext', `${formatStepEng(inst.state.timePerDiv, 's')}/div`);

    netEl.textContent = inst.target?.net || inst.target?.part || 'CH1';
    scaleEl.textContent = `${formatStepEng(chState.voltsPerDiv, 'V')} · ${formatStepEng(inst.state.timePerDiv, 's')}`;
  }

  function bindRingControl(el, isOuter) {
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const dir = e.deltaY < 0 ? 1 : -1;
      if (isOuter) {
        chState.voltsPerDiv = nextScaleStep(VOLTS_DIV_STEPS, chState.voltsPerDiv, dir);
      } else {
        inst.state.timePerDiv = nextScaleStep(TIME_DIV_STEPS, inst.state.timePerDiv, dir);
      }
      syncRings();
      onStateChange?.();
    }, { passive: false });

    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      el.focus();
      el.setPointerCapture(e.pointerId);
      const box = disc.getBoundingClientRect();
      const cx = box.left + box.width * 0.5;
      const cy = box.top + box.height * 0.5;
      let prevAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
      let accum = 0;

      const onMove = (ev) => {
        const ang = Math.atan2(ev.clientY - cy, ev.clientX - cx);
        let d = ang - prevAngle;
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        prevAngle = ang;
        accum += d;
        const stepRad = 0.24;
        while (Math.abs(accum) >= stepRad) {
          const dir = accum > 0 ? 1 : -1;
          accum -= dir * stepRad;
          if (isOuter) chState.voltsPerDiv = nextScaleStep(VOLTS_DIV_STEPS, chState.voltsPerDiv, dir);
          else inst.state.timePerDiv = nextScaleStep(TIME_DIV_STEPS, inst.state.timePerDiv, dir);
          syncRings();
          onStateChange?.();
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    el.addEventListener('keydown', (e) => {
      let dir = 0;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') dir = 1;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') dir = -1;
      if (dir !== 0) {
        e.preventDefault();
        if (isOuter) chState.voltsPerDiv = nextScaleStep(VOLTS_DIV_STEPS, chState.voltsPerDiv, dir);
        else inst.state.timePerDiv = nextScaleStep(TIME_DIV_STEPS, inst.state.timePerDiv, dir);
        syncRings();
        onStateChange?.();
      }
    });
  }

  bindRingControl(outerHit, true);
  bindRingControl(innerHit, false);

  // Drag lens body to reposition relative to needle anchor
  disc.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.target.closest('.bi-ring-hit')) return;
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const origDx = offsetX;
    const origDy = offsetY;

    const onMove = (ev) => {
      offsetX = origDx + (ev.clientX - sx);
      offsetY = origDy + (ev.clientY - sy);
      inst.ui.lensDx = Math.round(offsetX);
      inst.ui.lensDy = Math.round(offsetY);
      updatePosition();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onStateChange?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  // Double-click or keyboard Enter/P to pin & fly to Observatory Deck; Delete/Esc to close
  disc.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    onPin?.(disc);
  });
  disc.addEventListener('keydown', (e) => {
    if (e.target !== disc) return;
    if (e.key === 'Enter' || e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      onPin?.(disc);
    } else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Escape') {
      e.preventDefault();
      onClose?.();
    }
  });
  disc.querySelector('.bi-pin-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    onPin?.(disc);
  });
  disc.querySelector('.bi-close-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    onClose?.();
  });

  attachNeedleRebind(reticle, inst, app, lensesEl, (nextTarget, boundChanged) => {
    if (boundChanged && inst.kind === 'scope' && nextTarget?.net) {
      chState.net = nextTarget.net;
    }
    syncRings();
    updatePosition();
    if (boundChanged) onTargetChange?.(nextTarget);
  }, () => onStateChange?.());

  function updatePosition() {
    const [ax, ay] = getAnchorScreen(inst, app, lensesEl);
    const cx = ax + offsetX;
    const cy = ay + offsetY;
    disc.style.left = `${cx}px`;
    disc.style.top = `${cy}px`;
    reticle.style.left = `${ax}px`;
    reticle.style.top = `${ay}px`;

    const dx = cx - ax;
    const dy = cy - ay;
    const dist = Math.hypot(dx, dy) || 1;
    const rimR = SIZE * 0.5;
    const jx = cx - (dx / dist) * rimR;
    const jy = cy - (dy / dist) * rimR;
    leaderLine.setAttribute('x1', ax.toFixed(1));
    leaderLine.setAttribute('y1', ay.toFixed(1));
    leaderLine.setAttribute('x2', jx.toFixed(1));
    leaderLine.setAttribute('y2', jy.toFixed(1));
    leaderJoint.setAttribute('cx', jx.toFixed(1));
    leaderJoint.setAttribute('cy', jy.toFixed(1));
  }

  let measTick = 0;
  function renderFrame() {
    const tokens = getThemeTokens();
    const { w, h, ctx } = syncCanvasSize(canvas, 136, 136);
    if (!ctx) return;

    clearScopeSurface(ctx, w, h, tokens, inst.state.phosphor);

    // Circular graticule
    const r = w * 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r - 1, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = tokens.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, r); ctx.lineTo(w, r);
    ctx.moveTo(r, 0); ctx.lineTo(r, h);
    const stepPx = w / 6;
    for (let k = -2; k <= 2; k++) {
      if (k === 0) continue;
      ctx.moveTo(r + k * stepPx, r - 3); ctx.lineTo(r + k * stepPx, r + 3);
      ctx.moveTo(r - 3, r + k * stepPx); ctx.lineTo(r + 3, r + k * stepPx);
    }
    ctx.stroke();

    const buf = inst.buffers[0];
    const { t, y } = buf.toArrays();
    if (t.length >= 2) {
      const span = 6 * inst.state.timePerDiv;
      const isRoll = inst.state.roll || inst.state.timePerDiv >= 0.1;
      let tEnd = t[t.length - 1];
      if (!isRoll) {
        const trig = findTrigger(t, y, {
          slope: inst.state.trigger.slope,
          level: inst.state.trigger.level,
          hysteresis: chState.voltsPerDiv * 0.08,
          mode: 'auto',
          spanTime: span,
          preTriggerFrac: 0.5,
        });
        if (Number.isFinite(trig.tTrig)) tEnd = trig.tTrig + span * 0.5;
      }
      const tStart = tEnd - span;
      const N = 136;
      const samples = resampleUniform(t, y, tStart, tEnd, N);
      const pxPerV = (h / 6) / Math.max(1e-6, chState.voltsPerDiv);
      const xs = new Float32Array(N);
      const ys = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        xs[i] = (i / (N - 1)) * w;
        ys[i] = r - (samples[i] + chState.offset) * pxPerV;
      }
      strokeTrace(ctx, xs, ys, N, channelColor(0, tokens), tokens.day, 1.8);

      if ((measTick++ % 6) === 0) {
        const m = measureWaveform(t, y);
        const lensFs = 6 * chState.voltsPerDiv;
        const vppStr = formatReadout(m.vpp, 'V', { sig: 2, fullScale: lensFs });
        const fStr = Number.isFinite(m.freq)
          ? formatEng(m.freq, 'Hz', 3)
          : formatReadout(m.vavg, 'V', { sig: 3, fullScale: lensFs });
        measEl.textContent = `${vppStr} · ${fStr}`;
      }
    }
    ctx.restore();
  }

  function updateLanguage() {
    reticle.setAttribute('aria-label', i18n.t('lens.dragNeedle'));
    reticle.title = i18n.t('lens.dragNeedle');
    outerHit.setAttribute('aria-label', i18n.t('lens.outerRing'));
    innerHit.setAttribute('aria-label', i18n.t('lens.innerRing'));
    disc.querySelector('.bi-pin-btn').title = i18n.t('deck.pin');
    disc.querySelector('.bi-close-btn').title = i18n.t('deck.close');
    syncRings();
  }

  syncRings();
  updatePosition();

  return {
    el: wrap,
    discEl: disc,
    updatePosition,
    renderFrame,
    updateLanguage,
    destroy() { wrap.remove(); },
  };
}

/**
 * Create the Crescent DMM Lens gauge with sweeping arc needle & large JetBrains Mono digits.
 */
export function createDmmLens(inst, ctxObj) {
  const { app, lensesEl, i18n, onPin, onClose, onTargetChange, onStateChange } = ctxObj;
  const MODES = ['vdc', 'vac', 'idc', 'iac', 'res', 'diode'];

  const wrap = document.createElement('div');
  wrap.className = 'bi-lens-anchor';
  wrap.dataset.probeId = inst.id;

  const needleSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  needleSvg.setAttribute('class', 'bi-lens-leader');
  needleSvg.innerHTML = `<line class="bi-leader-line"/><circle class="bi-leader-joint" r="3"/>`;

  const reticle = document.createElement('button');
  reticle.type = 'button';
  reticle.className = 'bi-reticle bi-reticle--dmm';
  reticle.setAttribute('aria-label', i18n.t('lens.dragNeedle'));

  const card = document.createElement('div');
  card.className = 'bi-dmm-crescent';
  card.tabIndex = 0;
  card.setAttribute('role', 'region');
  card.setAttribute('aria-label', i18n.t('lens.dmm'));

  // Build 21 radial ticks along a 140° crescent arc centered at (110, 108) radius 86
  let arcTicks = '';
  for (let i = 0; i <= 20; i++) {
    const deg = -70 + i * 7;
    const rad = (deg - 90) * (Math.PI / 180);
    const rOut = 92;
    const rIn = i % 5 === 0 ? 81 : 85.5;
    const x1 = 110 + rIn * Math.cos(rad);
    const y1 = 108 + rIn * Math.sin(rad);
    const x2 = 110 + rOut * Math.cos(rad);
    const y2 = 108 + rOut * Math.sin(rad);
    arcTicks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="bi-crescent-tick${i % 5 === 0 ? ' major' : ''}"/>`;
  }

  card.innerHTML = `
    <svg class="bi-crescent-svg" viewBox="0 0 220 128" aria-hidden="true">
      <path d="M 16 98 A 104 104 0 0 1 204 98 L 178 112 A 76 76 0 0 0 42 112 Z" class="bi-crescent-shell"/>
      <path d="M 28 84 A 92 92 0 0 1 192 84" class="bi-crescent-track"/>
      ${arcTicks}
      <g class="bi-crescent-needle" transform="rotate(0 110 108)">
        <line x1="110" y1="108" x2="110" y2="20" class="bi-needle-shaft"/>
        <circle cx="110" cy="23" r="2.6" class="bi-needle-tip"/>
      </g>
      <circle cx="110" cy="108" r="5" class="bi-crescent-pivot"/>
    </svg>
    <div class="bi-crescent-body">
      <div class="bi-crescent-head">
        <button type="button" class="bi-crescent-mode bq-mono"></button>
        <span class="bi-crescent-target bq-mono bq-num"></span>
        <div class="bi-crescent-btns">
          <button type="button" class="bi-lens-btn bi-hold-btn bq-mono" title="${i18n.t('dmm.hold')}">H</button>
          <button type="button" class="bi-lens-btn bi-pin-btn" title="${i18n.t('deck.pin')}">${svgIcon('pin', 'bq-icon--sm')}</button>
          <button type="button" class="bi-lens-btn bi-close-btn" title="${i18n.t('deck.close')}">${svgIcon('close', 'bq-icon--sm')}</button>
        </div>
      </div>
      <div class="bi-crescent-val bq-mono bq-num">0.000 V</div>
    </div>
  `;

  wrap.append(needleSvg, reticle, card);

  const needleG = card.querySelector('.bi-crescent-needle');
  const valEl = card.querySelector('.bi-crescent-val');
  const modeBtn = card.querySelector('.bi-crescent-mode');
  const targetEl = card.querySelector('.bi-crescent-target');
  const holdBtn = card.querySelector('.bi-hold-btn');
  const leaderLine = needleSvg.querySelector('.bi-leader-line');
  const leaderJoint = needleSvg.querySelector('.bi-leader-joint');

  let offsetX = inst.ui.lensDx ?? 0;
  let offsetY = inst.ui.lensDy ?? -96;
  let smoothAngle = 0;

  modeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const cur = MODES.indexOf(inst.state.mode);
    inst.state.mode = MODES[(cur + 1) % MODES.length];
    inst.tracker.resetStats();
    updateLabels();
    onStateChange?.();
  });

  holdBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    inst.tracker.setHold(!inst.tracker.hold);
    holdBtn.classList.toggle('is-active', inst.tracker.hold);
  });

  card.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    onPin?.(card);
  });
  card.addEventListener('keydown', (e) => {
    if (e.target !== card) return;
    if (e.key === 'Enter' || e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      onPin?.(card);
    } else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Escape') {
      e.preventDefault();
      onClose?.();
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      modeBtn.click();
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      holdBtn.click();
    }
  });
  card.querySelector('.bi-pin-btn').addEventListener('click', (e) => { e.stopPropagation(); onPin?.(card); });
  card.querySelector('.bi-close-btn').addEventListener('click', (e) => { e.stopPropagation(); onClose?.(); });

  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = offsetX;
    const oy = offsetY;
    const onMove = (ev) => {
      offsetX = ox + (ev.clientX - sx);
      offsetY = oy + (ev.clientY - sy);
      inst.ui.lensDx = Math.round(offsetX);
      inst.ui.lensDy = Math.round(offsetY);
      updatePosition();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onStateChange?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  attachNeedleRebind(reticle, inst, app, lensesEl, (nextTarget, boundChanged) => {
    updateLabels();
    updatePosition();
    if (boundChanged) onTargetChange?.(nextTarget);
  }, () => onStateChange?.());

  function updateLabels() {
    modeBtn.textContent = i18n.t(`dmm.${inst.state.mode}`);
    targetEl.textContent = inst.target?.part || inst.target?.net || 'VIN';
  }

  function updatePosition() {
    const [ax, ay] = getAnchorScreen(inst, app, lensesEl);
    const cx = ax + offsetX;
    const cy = ay + offsetY;
    card.style.left = `${cx}px`;
    card.style.top = `${cy}px`;
    reticle.style.left = `${ax}px`;
    reticle.style.top = `${ay}px`;
    leaderLine.setAttribute('x1', ax.toFixed(1));
    leaderLine.setAttribute('y1', ay.toFixed(1));
    leaderLine.setAttribute('x2', cx.toFixed(1));
    leaderLine.setAttribute('y2', (cy + 36).toFixed(1));
    leaderJoint.setAttribute('cx', cx.toFixed(1));
    leaderJoint.setAttribute('cy', (cy + 36).toFixed(1));
  }

  function renderFrame() {
    const r = inst.lastReading;
    if (!r) return;
    const fs = r.rangeLimit || 6;
    const signed = inst.state.mode === 'vdc' || inst.state.mode === 'idc';
    if (!Number.isFinite(r.value)) {
      valEl.classList.add('is-ol');
      valEl.textContent = i18n.t('dmm.openCircuit');
    } else {
      valEl.classList.remove('is-ol');
      valEl.textContent = formatReadout(r.value, r.unit, {
        sig: 4,
        fullScale: fs,
        signed,
        fixedDecimals: 3,
      });
    }

    // Needle sweep angle in [-65°, +65°]
    const lim = r.rangeLimit || 10;
    const bipolar = inst.state.mode === 'vdc' || inst.state.mode === 'idc';
    const norm = Number.isFinite(r.value)
      ? (bipolar ? Math.max(-1, Math.min(1, r.value / lim)) : Math.max(0, Math.min(1, Math.abs(r.value) / lim)))
      : 1;
    const targetAngle = bipolar ? norm * 65 : (-65 + norm * 130);
    smoothAngle += (targetAngle - smoothAngle) * 0.25;
    needleG.setAttribute('transform', `rotate(${smoothAngle.toFixed(1)} 110 108)`);
  }

  updateLabels();
  updatePosition();

  return {
    el: wrap,
    discEl: card,
    updatePosition,
    renderFrame,
    updateLanguage() {
      updateLabels();
      holdBtn.title = i18n.t('dmm.hold');
      card.querySelector('.bi-pin-btn').title = i18n.t('deck.pin');
      card.querySelector('.bi-close-btn').title = i18n.t('deck.close');
    },
    destroy() { wrap.remove(); },
  };
}
