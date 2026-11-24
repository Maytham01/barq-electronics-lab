/**
 * Full Observatory Deck Multimeter (DMM) panel:
 * DC/AC-True-RMS voltage & current, resistance (via OP test-current injection on copy),
 * diode check, auto/manual range, hold, min/max/avg, bargraph & sparkline.
 */

import { formatEng, formatSignedEng } from './units.js';
import { getThemeTokens, syncCanvasSize, strokeTrace } from './render.js';
import { measureResistanceOnCopy } from './probes.js';

const RANGES = [
  { id: 'auto', label: 'Auto' },
  { id: '0.06', limit: 0.06, label: '60 m' },
  { id: '0.6', limit: 0.6, label: '600 m' },
  { id: '6', limit: 6, label: '6' },
  { id: '60', limit: 60, label: '60' },
  { id: '600', limit: 600, label: '600' },
];

export function createDmmPanel(inst, ctxObj) {
  const { app, i18n, getAvailableNets, getAvailableParts, onTargetChange, onStateChange } = ctxObj;
  const st = inst.state;

  const root = document.createElement('div');
  root.className = 'bi-dmm-panel';

  root.innerHTML = `
    <div class="bi-dmm-readout-col">
      <div class="bi-dmm-modes" role="group">
        ${['vdc', 'vac', 'idc', 'iac', 'res', 'diode'].map((m) => `
          <button type="button" class="bi-btn bi-dmm-mode" data-mode="${m}">${i18n.t(`dmm.${m}`)}</button>
        `).join('')}
      </div>

      <div class="bi-dmm-screen">
        <div class="bi-dmm-flags bq-mono">
          <span class="bi-flag-mode">DC V</span>
          <span class="bi-flag-range">AUTO</span>
          <span class="bi-flag-hold" style="display:none">HOLD</span>
        </div>
        <div class="bi-dmm-digits bq-mono bq-num">+0.000 V</div>
        <div class="bi-dmm-bargraph">
          <div class="bi-dmm-bar-fill"></div>
        </div>
        <div class="bi-dmm-stats bq-mono bq-num">
          <span>${i18n.t('dmm.min')}: <b data-stat="min">—</b></span>
          <span>${i18n.t('dmm.max')}: <b data-stat="max">—</b></span>
          <span>${i18n.t('dmm.avg')}: <b data-stat="avg">—</b></span>
        </div>
      </div>
    </div>

    <div class="bi-dmm-ctrl-col">
      <div class="bi-dmm-inputs">
        <div class="bi-field">
          <label class="bi-field-label" data-k="dmm.target">${i18n.t('dmm.target')}</label>
          <select class="bi-select bi-dmm-target"></select>
        </div>
        <div class="bi-field">
          <label class="bi-field-label" data-k="dmm.refNode">${i18n.t('dmm.refNode')}</label>
          <select class="bi-select bi-dmm-ref"></select>
        </div>
        <div class="bi-field">
          <label class="bi-field-label" data-k="dmm.range">${i18n.t('dmm.range')}</label>
          <select class="bi-select bi-dmm-range">
            ${RANGES.map((r) => `<option value="${r.id}">${r.id === 'auto' ? i18n.t('dmm.autoRange') : r.label}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="bi-dmm-actions">
        <button type="button" class="bi-btn bi-dmm-hold">${i18n.t('dmm.hold')}</button>
        <button type="button" class="bi-btn bi-dmm-reset">${i18n.t('dmm.reset')}</button>
        <button type="button" class="bi-btn bi-btn--brass bi-dmm-meas-r" style="display:none">${i18n.t('dmm.res')}</button>
      </div>

      <div class="bi-dmm-spark-wrap">
        <canvas class="bi-dmm-spark"></canvas>
      </div>
    </div>
  `;

  const digitsEl = root.querySelector('.bi-dmm-digits');
  const flagMode = root.querySelector('.bi-flag-mode');
  const flagRange = root.querySelector('.bi-flag-range');
  const flagHold = root.querySelector('.bi-flag-hold');
  const barFill = root.querySelector('.bi-dmm-bar-fill');
  const statMin = root.querySelector('[data-stat="min"]');
  const statMax = root.querySelector('[data-stat="max"]');
  const statAvg = root.querySelector('[data-stat="avg"]');
  const targetSel = root.querySelector('.bi-dmm-target');
  const refSel = root.querySelector('.bi-dmm-ref');
  const rangeSel = root.querySelector('.bi-dmm-range');
  const holdBtn = root.querySelector('.bi-dmm-hold');
  const resetBtn = root.querySelector('.bi-dmm-reset');
  const measRBtn = root.querySelector('.bi-dmm-meas-r');
  const sparkCanvas = root.querySelector('.bi-dmm-spark');
  const sparkWrap = root.querySelector('.bi-dmm-spark-wrap');

  let rPending = false;
  let lastResSampleAt = 0;

  function populateTargets() {
    const nets = getAvailableNets?.() || ['0', 'VIN', 'VOUT', 'VCC'];
    const parts = getAvailableParts?.() || [];
    targetSel.innerHTML = '';
    for (const n of nets) {
      if (n === '0') continue;
      const o = document.createElement('option');
      o.value = `net:${n}`;
      o.textContent = `Net ${n}`;
      targetSel.appendChild(o);
    }
    for (const p of parts) {
      const o = document.createElement('option');
      o.value = `part:${p.id}`;
      o.textContent = `${p.id} (${p.type})`;
      targetSel.appendChild(o);
    }
    refSel.innerHTML = '';
    for (const n of nets) {
      const o = document.createElement('option');
      o.value = n;
      o.textContent = n === '0' ? '0 (GND)' : n;
      refSel.appendChild(o);
    }
    const curVal = inst.target?.part ? `part:${inst.target.part}` : `net:${inst.target?.net || 'VOUT'}`;
    if ([...targetSel.options].some((o) => o.value === curVal)) targetSel.value = curVal;
    refSel.value = inst.target?.netB || '0';
  }

  async function triggerResistanceRead() {
    if (rPending) return;
    rPending = true;
    try {
      const res = await measureResistanceOnCopy(app, inst.target);
      if (res.ok) {
        const reading = inst.tracker.update(res.r, 'Ω');
        inst.lastReading = reading;
      }
    } finally {
      rPending = false;
    }
  }

  function syncUi() {
    root.querySelectorAll('.bi-dmm-mode').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mode === st.mode);
    });
    holdBtn.classList.toggle('is-active', inst.tracker.hold);
    flagHold.style.display = inst.tracker.hold ? '' : 'none';
    measRBtn.style.display = (st.mode === 'res' || st.mode === 'diode') ? '' : 'none';
    flagMode.textContent = i18n.t(`dmm.${st.mode}`);
    rangeSel.value = st.manualRange || 'auto';
  }

  root.querySelectorAll('.bi-dmm-mode').forEach((b) => {
    b.addEventListener('click', () => {
      st.mode = b.dataset.mode;
      inst.tracker.resetStats();
      syncUi();
      onStateChange?.();
      if (st.mode === 'res' || st.mode === 'diode') triggerResistanceRead();
    });
  });

  targetSel.addEventListener('change', () => {
    const val = targetSel.value;
    if (val.startsWith('part:')) {
      onTargetChange?.({ ...inst.target, part: val.slice(5), net: undefined });
    } else {
      onTargetChange?.({ ...inst.target, net: val.slice(4), part: undefined });
    }
  });

  refSel.addEventListener('change', () => {
    onTargetChange?.({ ...inst.target, netB: refSel.value });
  });

  rangeSel.addEventListener('change', () => {
    st.manualRange = rangeSel.value;
    onStateChange?.();
  });

  holdBtn.addEventListener('click', () => {
    inst.tracker.setHold(!inst.tracker.hold);
    syncUi();
  });

  resetBtn.addEventListener('click', () => {
    inst.tracker.resetStats();
    inst.tracker.history.length = 0;
  });

  measRBtn.addEventListener('click', () => triggerResistanceRead());

  function renderFrame() {
    if ((st.mode === 'res' || st.mode === 'diode') && Date.now() - lastResSampleAt > 600) {
      lastResSampleAt = Date.now();
      triggerResistanceRead();
    }

    const r = inst.lastReading;
    if (r) {
      const signed = st.mode === 'vdc' || st.mode === 'idc';
      digitsEl.textContent = Number.isFinite(r.value)
        ? (signed ? formatSignedEng(r.value, r.unit, 4) : formatEng(r.value, r.unit, 4))
        : i18n.t('dmm.openCircuit');

      const man = RANGES.find((x) => x.id === st.manualRange);
      const lim = man?.limit || r.rangeLimit || 10;
      flagRange.textContent = man?.limit
        ? `${formatEng(man.limit, r.unit, 2)} MAN`
        : `${r.rangeLabel || 'Auto'} AUTO`;

      const ratio = Number.isFinite(r.value) ? Math.min(1, Math.abs(r.value) / lim) : 1;
      barFill.style.width = `${(ratio * 100).toFixed(1)}%`;

      statMin.textContent = Number.isFinite(r.min) ? formatEng(r.min, r.unit, 4) : '—';
      statMax.textContent = Number.isFinite(r.max) ? formatEng(r.max, r.unit, 4) : '—';
      statAvg.textContent = Number.isFinite(r.avg) ? formatEng(r.avg, r.unit, 4) : '—';
    }

    // Sparkline
    const hist = inst.tracker.history;
    const rect = sparkWrap.getBoundingClientRect();
    const cw = Math.max(180, rect.width || 240);
    const ch = Math.max(48, rect.height || 64);
    const { w, h, ctx } = syncCanvasSize(sparkCanvas, cw, ch);
    if (ctx) {
      const tokens = getThemeTokens();
      ctx.fillStyle = tokens.sky0;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = tokens.line;
      ctx.beginPath();
      ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
      ctx.stroke();
      if (hist.length >= 2) {
        let mn = Infinity, mx = -Infinity;
        for (const v of hist) { if (v < mn) mn = v; if (v > mx) mx = v; }
        const span = Math.max(1e-6, mx - mn);
        const xs = new Float32Array(hist.length);
        const ys = new Float32Array(hist.length);
        for (let i = 0; i < hist.length; i++) {
          xs[i] = (i / (hist.length - 1)) * w;
          ys[i] = h - 6 - ((hist[i] - mn) / span) * (h - 12);
        }
        strokeTrace(ctx, xs, ys, hist.length, tokens.ch1, tokens.day, 1.5);
      }
    }
  }

  populateTargets();
  syncUi();

  return {
    el: root,
    renderFrame,
    refreshTargets: populateTargets,
    updateLanguage() {
      root.querySelectorAll('.bi-dmm-mode').forEach((b) => { b.textContent = i18n.t(`dmm.${b.dataset.mode}`); });
      root.querySelector('[data-k="dmm.target"]').textContent = i18n.t('dmm.target');
      root.querySelector('[data-k="dmm.refNode"]').textContent = i18n.t('dmm.refNode');
      root.querySelector('[data-k="dmm.range"]').textContent = i18n.t('dmm.range');
      holdBtn.textContent = i18n.t('dmm.hold');
      resetBtn.textContent = i18n.t('dmm.reset');
      syncUi();
    },
    destroy() { root.remove(); },
  };
}
