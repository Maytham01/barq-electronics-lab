/**
 * Full 4-channel Observatory Deck Oscilloscope panel:
 * Y-T, Roll mode, XY Lissajous, FFT (Hann/Flat-Top/Rect), Math A-B,
 * Edge/Level/Holdoff Trigger (Auto/Normal/Single), Draggable Cursors (dV, dt, 1/dt),
 * Auto-Set, Live Measurements, Phosphor persistence (Night) / Crisp Ink (Day).
 */

import { VOLTS_DIV_STEPS, TIME_DIV_STEPS, formatEng, formatReadout } from './units.js';
import {
  findTrigger,
  measureWaveform,
  resampleUniform,
  computeMath,
  computeFFT,
  autoSetScope,
} from './dsp.js';
import {
  getThemeTokens,
  channelColor,
  syncCanvasSize,
  clearScopeSurface,
  strokeTrace,
  createKnob,
  svgIcon,
} from './render.js';

export function createScopePanel(inst, ctxObj) {
  const { i18n, getAvailableNets, onTargetChange, onStateChange } = ctxObj;
  const st = inst.state;

  const root = document.createElement('div');
  root.className = 'bi-scope-panel';

  root.innerHTML = `
    <div class="bi-scope-main">
      <div class="bi-scope-topbar">
        <div class="bi-seg" role="group" aria-label="${i18n.t('scope.viewMode')}">
          <button type="button" class="bi-seg-btn" data-view="yt">${i18n.t('scope.viewYT')}</button>
          <button type="button" class="bi-seg-btn" data-view="xy">${i18n.t('scope.viewXY')}</button>
          <button type="button" class="bi-seg-btn" data-view="fft">${i18n.t('scope.viewFFT')}</button>
        </div>
        <button type="button" class="bi-btn bi-roll-btn" data-act="roll">${i18n.t('scope.roll')}</button>
        <button type="button" class="bi-btn bi-math-btn" data-act="math">${i18n.t('scope.math')}</button>
        <button type="button" class="bi-btn bi-phos-btn" data-act="phosphor">${i18n.t('scope.phosphor')}</button>
        <select class="bi-select bi-fft-win" aria-label="${i18n.t('scope.window')}">
          <option value="hann">${i18n.t('scope.winHann')}</option>
          <option value="flattop">${i18n.t('scope.winFlat')}</option>
          <option value="rect">${i18n.t('scope.winRect')}</option>
        </select>
        <div class="bi-seg bi-cur-seg" role="group" aria-label="${i18n.t('scope.cursors')}">
          <button type="button" class="bi-seg-btn" data-cur="off">${i18n.t('scope.curOff')}</button>
          <button type="button" class="bi-seg-btn" data-cur="v">${i18n.t('scope.curV')}</button>
          <button type="button" class="bi-seg-btn" data-cur="t">${i18n.t('scope.curT')}</button>
          <button type="button" class="bi-seg-btn" data-cur="both">${i18n.t('scope.curBoth')}</button>
        </div>
        <button type="button" class="bi-btn bi-btn--brass bi-autoset-btn" data-act="autoset">
          ${svgIcon('autoset', 'bq-icon--sm')} <span>${i18n.t('scope.autoset')}</span>
        </button>
        <span class="bi-trig-badge bq-mono" data-trig-status>AUTO</span>
      </div>

      <div class="bi-scope-screen-wrap">
        <canvas class="bi-scope-canvas"></canvas>
        <div class="bi-cursor-hud bq-mono bq-num"></div>
      </div>

      <div class="bi-meas-strip bq-mono bq-num" aria-label="${i18n.t('scope.meas')}"></div>
    </div>

    <aside class="bi-scope-side">
      <div class="bi-ch-tabs">
        ${[0, 1, 2, 3].map((idx) => `
          <button type="button" class="bi-ch-tab" data-ch="${idx}">
            <span class="bi-ch-dot" style="background:var(--ch-${idx + 1})"></span>
            <span class="bq-mono">CH${idx + 1}</span>
          </button>`).join('')}
      </div>

      <div class="bi-ch-config">
        <div class="bi-row bi-row--tight">
          <label class="bi-field-label" data-k="scope.net">${i18n.t('scope.net')}</label>
          <select class="bi-select bi-ch-net"></select>
          <select class="bi-select bi-ch-coup" aria-label="${i18n.t('scope.coupling')}">
            <option value="DC">DC</option>
            <option value="AC">AC</option>
            <option value="GND">GND</option>
          </select>
          <button type="button" class="bi-btn bi-ch-en"></button>
        </div>
      </div>

      <div class="bi-trig-box">
        <div class="bi-row bi-row--tight">
          <span class="bi-section-hdr" data-k="scope.trigger">${i18n.t('scope.trigger')}</span>
          <select class="bi-select bi-trig-src" aria-label="${i18n.t('scope.trigSrc')}">
            <option value="0">CH1</option>
            <option value="1">CH2</option>
            <option value="2">CH3</option>
            <option value="3">CH4</option>
          </select>
          <select class="bi-select bi-trig-slope" aria-label="${i18n.t('scope.trigEdge')}">
            <option value="rise">${i18n.t('scope.trigRise')}</option>
            <option value="fall">${i18n.t('scope.trigFall')}</option>
          </select>
          <select class="bi-select bi-trig-mode" aria-label="${i18n.t('scope.trigMode')}">
            <option value="auto">${i18n.t('scope.modeAuto')}</option>
            <option value="normal">${i18n.t('scope.modeNormal')}</option>
            <option value="single">${i18n.t('scope.modeSingle')}</option>
          </select>
          <button type="button" class="bi-btn bi-rearm-btn" data-act="rearm">${i18n.t('scope.rearm')}</button>
        </div>
      </div>

      <div class="bi-scope-knobs-strip">
        <div class="bi-knobs-pair bi-ch-knobs"></div>
        <div class="bi-knobs-divider" aria-hidden="true"></div>
        <div class="bi-knobs-row bi-time-trig-knobs"></div>
      </div>
    </aside>
  `;

  const canvas = root.querySelector('.bi-scope-canvas');
  const screenWrap = root.querySelector('.bi-scope-screen-wrap');
  const curHud = root.querySelector('.bi-cursor-hud');
  const measStrip = root.querySelector('.bi-meas-strip');
  const trigBadge = root.querySelector('[data-trig-status]');
  const chNetSel = root.querySelector('.bi-ch-net');
  const chEnBtn = root.querySelector('.bi-ch-en');
  const chCoupSel = root.querySelector('.bi-ch-coup');
  const chKnobsBox = root.querySelector('.bi-ch-knobs');
  const timeTrigBox = root.querySelector('.bi-time-trig-knobs');
  const fftWinSel = root.querySelector('.bi-fft-win');
  const trigSrcSel = root.querySelector('.bi-trig-src');
  const trigSlopeSel = root.querySelector('.bi-trig-slope');
  const trigModeSel = root.querySelector('.bi-trig-mode');
  const rearmBtn = root.querySelector('.bi-rearm-btn');

  let activeCh = 0;
  let dragCursor = null; // { axis: 'v'|'t', idx: 0|1 } | 'trig'

  const vdivKnob = createKnob({
    label: i18n.t('scope.vdiv'),
    value: st.channels[0].voltsPerDiv,
    steps: VOLTS_DIV_STEPS,
    unit: 'V',
    size: 34,
    onChange(v) {
      st.channels[activeCh].voltsPerDiv = v;
      onStateChange?.();
    },
  });

  const posKnob = createKnob({
    label: i18n.t('scope.pos'),
    value: st.channels[0].offset,
    min: -20,
    max: 20,
    step: 0.1,
    unit: 'V',
    size: 34,
    onChange(v) {
      st.channels[activeCh].offset = v;
      onStateChange?.();
    },
  });
  chKnobsBox.append(vdivKnob.el, posKnob.el);

  const tdivKnob = createKnob({
    label: i18n.t('scope.tdiv'),
    value: st.timePerDiv,
    steps: TIME_DIV_STEPS,
    unit: 's',
    size: 34,
    onChange(v) {
      st.timePerDiv = v;
      onStateChange?.();
    },
  });

  const trigLvlKnob = createKnob({
    label: i18n.t('scope.trigLevel'),
    value: st.trigger.level,
    min: -15,
    max: 15,
    step: 0.05,
    unit: 'V',
    size: 34,
    onChange(v) {
      st.trigger.level = v;
      onStateChange?.();
    },
  });

  const holdoffKnob = createKnob({
    label: i18n.t('scope.holdoff'),
    value: st.trigger.holdoff,
    steps: [0, 1e-6, 5e-6, 20e-6, 100e-6, 500e-6, 1e-3, 5e-3, 20e-3],
    unit: 's',
    size: 34,
    onChange(v) {
      st.trigger.holdoff = v;
      onStateChange?.();
    },
  });
  timeTrigBox.append(tdivKnob.el, trigLvlKnob.el, holdoffKnob.el);

  function syncNetOptions() {
    const nets = getAvailableNets?.() || ['0', 'VIN', 'VOUT', 'VCC', 'N_CAP', 'N_OUT', 'N_RECT'];
    chNetSel.innerHTML = '';
    for (const n of nets) {
      const opt = document.createElement('option');
      opt.value = n;
      opt.textContent = n;
      chNetSel.appendChild(opt);
    }
    const curNet = st.channels[activeCh].net || 'VIN';
    if (!nets.includes(curNet)) {
      const opt = document.createElement('option');
      opt.value = curNet;
      opt.textContent = curNet;
      chNetSel.appendChild(opt);
    }
    chNetSel.value = curNet;
  }

  function syncControls() {
    root.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('is-active', b.dataset.view === st.viewMode));
    root.querySelectorAll('[data-cur]').forEach((b) => b.classList.toggle('is-active', b.dataset.cur === st.cursors.mode));
    root.querySelector('[data-act="roll"]').classList.toggle('is-active', Boolean(st.roll));
    root.querySelector('[data-act="math"]').classList.toggle('is-active', Boolean(st.math.enabled));
    root.querySelector('[data-act="phosphor"]').classList.toggle('is-active', st.phosphor > 0.1);
    fftWinSel.style.display = st.viewMode === 'fft' ? '' : 'none';
    fftWinSel.value = st.fftWindow;

    root.querySelectorAll('.bi-ch-tab').forEach((tab) => {
      const idx = Number(tab.dataset.ch);
      tab.classList.toggle('is-active', idx === activeCh);
      tab.classList.toggle('is-disabled', !st.channels[idx].enabled);
    });

    const ch = st.channels[activeCh];
    syncNetOptions();
    chEnBtn.textContent = ch.enabled ? 'ON' : 'OFF';
    chEnBtn.classList.toggle('is-active', ch.enabled);
    chCoupSel.value = ch.coupling;
    vdivKnob.setValue(ch.voltsPerDiv);
    posKnob.setValue(ch.offset);
    tdivKnob.setValue(st.timePerDiv);
    trigLvlKnob.setValue(st.trigger.level);
    holdoffKnob.setValue(st.trigger.holdoff);
    trigSrcSel.value = String(st.trigger.source);
    trigSlopeSel.value = st.trigger.slope;
    trigModeSel.value = st.trigger.mode;
    rearmBtn.style.display = st.trigger.mode === 'single' ? '' : 'none';
  }

  // Event bindings
  root.querySelectorAll('[data-view]').forEach((b) => {
    b.addEventListener('click', () => { st.viewMode = b.dataset.view; syncControls(); onStateChange?.(); });
  });
  root.querySelectorAll('[data-cur]').forEach((b) => {
    b.addEventListener('click', () => { st.cursors.mode = b.dataset.cur; syncControls(); onStateChange?.(); });
  });
  root.querySelector('[data-act="roll"]').addEventListener('click', () => { st.roll = !st.roll; syncControls(); onStateChange?.(); });
  root.querySelector('[data-act="math"]').addEventListener('click', () => {
    st.math.enabled = !st.math.enabled;
    if (st.math.enabled && !st.channels[1].enabled) {
      st.channels[1].enabled = true;
    }
    syncControls();
    onStateChange?.();
  });
  root.querySelector('[data-act="phosphor"]').addEventListener('click', () => { st.phosphor = st.phosphor > 0.1 ? 0 : 0.72; syncControls(); onStateChange?.(); });
  root.querySelector('[data-act="rearm"]').addEventListener('click', () => { st.singleArmed = true; st.singleFrozen = null; syncControls(); });
  root.querySelector('[data-act="autoset"]').addEventListener('click', () => {
    const activeData = st.channels.map((ch, idx) => (ch.enabled ? inst.buffers[idx].toArrays() : null)).filter(Boolean);
    const auto = autoSetScope(activeData);
    let k = 0;
    for (let i = 0; i < 4; i++) {
      if (st.channels[i].enabled && auto.perChannel[k]) {
        st.channels[i].voltsPerDiv = auto.perChannel[k].voltsPerDiv;
        st.channels[i].offset = Math.round(auto.perChannel[k].offset * 20) / 20;
        k++;
      }
    }
    st.timePerDiv = auto.timePerDiv;
    st.trigger.level = Math.round(auto.triggerLevel * 50) / 50;
    syncControls();
    onStateChange?.();
  });

  root.querySelectorAll('.bi-ch-tab').forEach((tab) => {
    tab.addEventListener('click', () => { activeCh = Number(tab.dataset.ch); syncControls(); });
  });
  chNetSel.addEventListener('change', () => {
    st.channels[activeCh].net = chNetSel.value;
    if (activeCh === 0) onTargetChange?.({ ...inst.target, net: chNetSel.value });
    else onStateChange?.();
  });
  chEnBtn.addEventListener('click', () => {
    st.channels[activeCh].enabled = !st.channels[activeCh].enabled;
    syncControls();
    onStateChange?.();
  });
  chCoupSel.addEventListener('change', () => {
    st.channels[activeCh].coupling = chCoupSel.value;
    onStateChange?.();
  });
  fftWinSel.addEventListener('change', () => { st.fftWindow = fftWinSel.value; onStateChange?.(); });
  trigSrcSel.addEventListener('change', () => { st.trigger.source = Number(trigSrcSel.value); onStateChange?.(); });
  trigSlopeSel.addEventListener('change', () => { st.trigger.slope = trigSlopeSel.value; onStateChange?.(); });
  trigModeSel.addEventListener('change', () => {
    st.trigger.mode = trigModeSel.value;
    if (st.trigger.mode === 'single') { st.singleArmed = true; st.singleFrozen = null; }
    syncControls();
    onStateChange?.();
  });

  // Canvas draggable cursors (V1/V2 & T1/T2)
  canvas.addEventListener('pointerdown', (e) => {
    if (st.cursors.mode === 'off') return;
    const rect = canvas.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const fy = (e.clientY - rect.top) / Math.max(1, rect.height);
    const cm = st.cursors.mode;
    let best = null;
    let bd = 0.08;
    if (cm === 'v' || cm === 'both') {
      if (Math.abs(fy - st.cursors.y1) < bd) { bd = Math.abs(fy - st.cursors.y1); best = { axis: 'v', idx: 1 }; }
      if (Math.abs(fy - st.cursors.y2) < bd) { bd = Math.abs(fy - st.cursors.y2); best = { axis: 'v', idx: 2 }; }
    }
    if (cm === 't' || cm === 'both') {
      if (Math.abs(fx - st.cursors.x1) < bd) { bd = Math.abs(fx - st.cursors.x1); best = { axis: 't', idx: 1 }; }
      if (Math.abs(fx - st.cursors.x2) < bd) { bd = Math.abs(fx - st.cursors.x2); best = { axis: 't', idx: 2 }; }
    }
    if (!best) return;
    dragCursor = best;
    canvas.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      if (!dragCursor) return;
      const r = canvas.getBoundingClientRect();
      if (dragCursor.axis === 'v') {
        const val = Math.max(0.02, Math.min(0.98, (ev.clientY - r.top) / Math.max(1, r.height)));
        if (dragCursor.idx === 1) st.cursors.y1 = val; else st.cursors.y2 = val;
      } else {
        const val = Math.max(0.02, Math.min(0.98, (ev.clientX - r.left) / Math.max(1, r.width)));
        if (dragCursor.idx === 1) st.cursors.x1 = val; else st.cursors.x2 = val;
      }
    };
    const onUp = () => {
      dragCursor = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  function applyCoupling(t, y, coupling) {
    if (coupling === 'GND') return new Float64Array(y.length);
    if (coupling === 'AC') {
      const m = t.length >= 2 ? measureWaveform(t, y) : null;
      let dc = m && Number.isFinite(m.vavg) ? m.vavg : NaN;
      if (!Number.isFinite(dc)) {
        let sum = 0;
        for (let i = 0; i < y.length; i++) sum += y[i];
        dc = y.length ? sum / y.length : 0;
      }
      const out = new Float64Array(y.length);
      for (let i = 0; i < y.length; i++) out[i] = y[i] - dc;
      return out;
    }
    return y;
  }

  let measTick = 0;
  function renderFrame() {
    const rect = screenWrap.getBoundingClientRect();
    const cw = Math.max(260, rect.width || 560);
    const chH = Math.max(150, rect.height || 180);
    const { w, h, ctx } = syncCanvasSize(canvas, cw, chH);
    if (!ctx) return;

    const tokens = getThemeTokens();
    clearScopeSurface(ctx, w, h, tokens, st.viewMode === 'fft' ? 0 : st.phosphor);

    // 10 x 8 graticule with center-axis sub-ticks
    ctx.save();
    ctx.strokeStyle = tokens.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 10; i++) {
      const x = (i / 10) * w;
      ctx.moveTo(x, 0); ctx.lineTo(x, h);
    }
    for (let j = 1; j < 8; j++) {
      const y = (j / 8) * h;
      ctx.moveTo(0, y); ctx.lineTo(w, y);
    }
    ctx.stroke();

    ctx.strokeStyle = tokens.line2;
    ctx.beginPath();
    ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
    ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
    for (let s = 1; s < 40; s++) {
      const x = (s / 40) * w;
      ctx.moveTo(x, h / 2 - 2.5); ctx.lineTo(x, h / 2 + 2.5);
    }
    for (let s = 1; s < 32; s++) {
      const y = (s / 32) * h;
      ctx.moveTo(w / 2 - 2.5, y); ctx.lineTo(w / 2 + 2.5, y);
    }
    ctx.stroke();
    ctx.restore();

    const chData = [0, 1, 2, 3].map((idx) => {
      if (!st.channels[idx].enabled) return null;
      const raw = inst.buffers[idx].toArrays();
      if (raw.t.length < 2) return null;
      return { t: raw.t, y: applyCoupling(raw.t, raw.y, st.channels[idx].coupling) };
    });

    const span = 10 * st.timePerDiv;
    const isRoll = st.roll || st.timePerDiv >= 0.1;

    if (st.viewMode === 'fft') {
      const primary = chData[activeCh] || chData.find(Boolean);
      if (primary) {
        const N = 1024;
        const tEnd = primary.t[primary.t.length - 1];
        const tStart = Math.max(primary.t[0], tEnd - span);
        const dt = Math.max(1e-9, (tEnd - tStart) / (N - 1));
        const uni = resampleUniform(primary.t, primary.y, tStart, tEnd, N);
        const fft = computeFFT(uni, 1 / dt, { window: st.fftWindow, removeDc: true });
        if (fft.freqs.length > 2) {
          const maxF = fft.freqs[fft.freqs.length - 1];
          const dbTop = 20;
          const dbBot = -80;
          const xs = new Float32Array(fft.freqs.length);
          const ys = new Float32Array(fft.freqs.length);
          for (let i = 0; i < fft.freqs.length; i++) {
            xs[i] = (fft.freqs[i] / maxF) * w;
            const normDb = (fft.magDb[i] - dbBot) / (dbTop - dbBot);
            ys[i] = h - Math.max(0, Math.min(1, normDb)) * h;
          }
          strokeTrace(ctx, xs, ys, fft.freqs.length, channelColor(activeCh, tokens), tokens.day, 1.8);

          // Peak marker & THD readout
          const px = (fft.peakFreq / maxF) * w;
          ctx.save();
          ctx.strokeStyle = tokens.brass;
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
          ctx.fillStyle = tokens.ink;
          ctx.font = '11px "JetBrains Mono", monospace';
          ctx.fillText(`f₀ ${formatEng(fft.peakFreq, 'Hz', 3)}  ${fft.peakDb.toFixed(1)} dBV`, Math.min(w - 170, px + 6), 16);
          ctx.restore();
          measStrip.innerHTML = `
            <span>${i18n.t('scope.peakFreq')}: <b>${formatEng(fft.peakFreq, 'Hz', 4)}</b></span>
            <span>dBV: <b>${fft.peakDb.toFixed(1)} dBV</b></span>
            <span>${i18n.t('scope.thd')}: <b>${Number.isFinite(fft.thd) ? (fft.thd * 100).toFixed(2) + ' %' : '—'}</b></span>
            <span>Span: <b>${formatEng(maxF, 'Hz', 3)}</b></span>
          `;
        }
      }
      curHud.textContent = '';
      return;
    }

    if (st.viewMode === 'xy') {
      const c1 = chData[0];
      const c2 = chData[1];
      if (c1 && c2) {
        const tEnd = Math.min(c1.t[c1.t.length - 1], c2.t[c2.t.length - 1]);
        const tStart = Math.max(c1.t[0], c2.t[0], tEnd - span);
        const N = 512;
        const xS = resampleUniform(c1.t, c1.y, tStart, tEnd, N);
        const yS = resampleUniform(c2.t, c2.y, tStart, tEnd, N);
        const pxX = (w / 10) / Math.max(1e-6, st.channels[0].voltsPerDiv);
        const pxY = (h / 8) / Math.max(1e-6, st.channels[1].voltsPerDiv);
        const xs = new Float32Array(N);
        const ys = new Float32Array(N);
        for (let i = 0; i < N; i++) {
          xs[i] = w * 0.5 + (xS[i] + st.channels[0].offset) * pxX;
          ys[i] = h * 0.5 - (yS[i] + st.channels[1].offset) * pxY;
        }
        strokeTrace(ctx, xs, ys, N, tokens.ch1, tokens.day, 1.9);
        if ((measTick++ % 6) === 0) {
          const m1 = measureWaveform(c1.t, c1.y);
          const m2 = measureWaveform(c2.t, c2.y);
          const fs1 = 8 * Math.max(1e-6, st.channels[0].voltsPerDiv);
          const fs2 = 8 * Math.max(1e-6, st.channels[1].voltsPerDiv);
          measStrip.innerHTML = `
            <span>X (CH1) Vpp: <b>${formatReadout(m1.vpp, 'V', { sig: 3, fullScale: fs1 })}</b></span>
            <span>Y (CH2) Vpp: <b>${formatReadout(m2.vpp, 'V', { sig: 3, fullScale: fs2 })}</b></span>
            <span>${i18n.t('scope.freq')}: <b>${Number.isFinite(m1.freq) ? formatEng(m1.freq, 'Hz', 4) : '—'}</b></span>
          `;
        }
      }
      curHud.textContent = 'X: CH1 · Y: CH2';
      return;
    }

    // Y-T Mode (Triggered or Roll)
    const trigSrcIdx = st.trigger.source;
    const trigSig = chData[trigSrcIdx] || chData.find(Boolean);
    let tEnd = trigSig ? trigSig.t[trigSig.t.length - 1] : 0;
    let trigStateLabel = i18n.t('scope.freerun');
    let trigBadgeClass = 'is-auto';

    let displayChData = chData;
    if (!isRoll && trigSig) {
      if (st.trigger.mode === 'single' && st.singleFrozen) {
        tEnd = st.singleFrozen.tEnd;
        if (st.singleFrozen.traces) displayChData = st.singleFrozen.traces;
        trigStateLabel = i18n.t('scope.stopped');
        trigBadgeClass = 'is-stop';
      } else {
        const trig = findTrigger(trigSig.t, trigSig.y, {
          slope: st.trigger.slope,
          level: st.trigger.level,
          hysteresis: st.channels[trigSrcIdx]?.voltsPerDiv * 0.06 || 0.05,
          holdoff: st.trigger.holdoff,
          mode: st.trigger.mode,
          spanTime: span,
          preTriggerFrac: 0.5,
        });
        if (trig.triggered && Number.isFinite(trig.tTrig)) {
          tEnd = trig.tTrig + 0.5 * span;
          trigStateLabel = i18n.t('scope.triggered');
          trigBadgeClass = 'is-trig';
          if (st.trigger.mode === 'single' && st.singleArmed) {
            st.singleFrozen = {
              tEnd,
              traces: chData.map((c) => (c ? { t: Float64Array.from(c.t), y: Float64Array.from(c.y) } : null)),
            };
            st.singleArmed = false;
          }
        } else if (st.trigger.mode !== 'auto') {
          trigStateLabel = i18n.t('scope.waiting');
          trigBadgeClass = 'is-wait';
        }
      }
    }

    trigBadge.textContent = trigStateLabel;
    trigBadge.className = `bi-trig-badge ${trigBadgeClass}`;

    const tStart = tEnd - span;
    const N = Math.min(640, Math.max(240, Math.round(w)));
    const xs = new Float32Array(N);
    const ys = new Float32Array(N);
    for (let i = 0; i < N; i++) xs[i] = (i / (N - 1)) * w;

    for (let idx = 0; idx < 4; idx++) {
      const sig = displayChData[idx];
      if (!sig) continue;
      const chCfg = st.channels[idx];
      const samples = resampleUniform(sig.t, sig.y, tStart, tEnd, N);
      const pxPerV = (h / 8) / Math.max(1e-6, chCfg.voltsPerDiv);
      for (let i = 0; i < N; i++) {
        ys[i] = h * 0.5 - (samples[i] + chCfg.offset) * pxPerV;
      }
      strokeTrace(ctx, xs, ys, N, channelColor(idx, tokens), tokens.day, idx === activeCh ? 2.1 : 1.5);
    }

    // Channel Math (A - B)
    if (st.math.enabled && displayChData[0] && displayChData[1]) {
      const diff = computeMath(displayChData[0], displayChData[1], st.math.op || 'A-B');
      const samples = resampleUniform(diff.t, diff.y, tStart, tEnd, N);
      const pxPerV = (h / 8) / Math.max(1e-6, st.channels[0].voltsPerDiv);
      for (let i = 0; i < N; i++) ys[i] = h * 0.5 - samples[i] * pxPerV;
      strokeTrace(ctx, xs, ys, N, tokens.brass2, tokens.day, 1.7);
    }

    // Trigger level indicator line on right edge
    const trigCh = st.channels[trigSrcIdx] || st.channels[0];
    const trigY = h * 0.5 - (st.trigger.level + trigCh.offset) * ((h / 8) / Math.max(1e-6, trigCh.voltsPerDiv));
    if (trigY >= 0 && trigY <= h) {
      ctx.save();
      ctx.strokeStyle = tokens.brass;
      ctx.globalAlpha = 0.65;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(0, trigY); ctx.lineTo(w, trigY); ctx.stroke();
      ctx.fillStyle = tokens.brass;
      ctx.beginPath(); ctx.moveTo(w, trigY); ctx.lineTo(w - 8, trigY - 4); ctx.lineTo(w - 8, trigY + 4); ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    // Draggable Cursors + Delta HUD
    const cm = st.cursors.mode;
    const hudParts = [];
    if (cm !== 'off') {
      ctx.save();
      ctx.strokeStyle = tokens.brass2;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 3]);
      if (cm === 'v' || cm === 'both') {
        const y1 = st.cursors.y1 * h;
        const y2 = st.cursors.y2 * h;
        ctx.beginPath(); ctx.moveTo(0, y1); ctx.lineTo(w, y1); ctx.moveTo(0, y2); ctx.lineTo(w, y2); ctx.stroke();
        const chRef = st.channels[activeCh];
        const chFullScale = 8 * Math.max(1e-6, chRef.voltsPerDiv);
        const v1 = (0.5 - st.cursors.y1) * 8 * chRef.voltsPerDiv - chRef.offset;
        const v2 = (0.5 - st.cursors.y2) * 8 * chRef.voltsPerDiv - chRef.offset;
        hudParts.push(
          `V1 ${formatReadout(v1, 'V', { sig: 3, fullScale: chFullScale, signed: true })}`,
          `V2 ${formatReadout(v2, 'V', { sig: 3, fullScale: chFullScale, signed: true })}`,
          `ΔV ${formatReadout(Math.abs(v2 - v1), 'V', { sig: 3, fullScale: chFullScale })}`,
        );
      }
      if (cm === 't' || cm === 'both') {
        const x1 = st.cursors.x1 * w;
        const x2 = st.cursors.x2 * w;
        ctx.beginPath(); ctx.moveTo(x1, 0); ctx.lineTo(x1, h); ctx.moveTo(x2, 0); ctx.lineTo(x2, h); ctx.stroke();
        const dt = Math.abs(st.cursors.x2 - st.cursors.x1) * span;
        hudParts.push(`Δt ${formatEng(dt, 's', 3)}`, `1/Δt ${dt > 1e-12 ? formatEng(1 / dt, 'Hz', 3) : '—'}`);
      }
      ctx.restore();
    }
    curHud.textContent = hudParts.join(' · ');

    // Measurements strip (throttled ~10 Hz)
    if ((measTick++ % 6) === 0) {
      const measIdx = chData[activeCh] ? activeCh : chData.findIndex(Boolean);
      const activeSig = measIdx >= 0 ? chData[measIdx] : null;
      if (activeSig) {
        const m = measureWaveform(activeSig.t, activeSig.y);
        inst.lastMeas = m;
        const chCfg = st.channels[measIdx];
        const chFs = 8 * Math.max(1e-6, chCfg.voltsPerDiv);
        measStrip.innerHTML = `
          <span>${i18n.t('scope.vpp')}: <b>${formatReadout(m.vpp, 'V', { sig: 3, fullScale: chFs })}</b></span>
          <span>${i18n.t('scope.vrms')}: <b>${formatReadout(m.vrms, 'V', { sig: 3, fullScale: chFs })}</b></span>
          <span>${i18n.t('scope.vavg')}: <b>${formatReadout(m.vavg, 'V', { sig: 3, fullScale: chFs, signed: true })}</b></span>
          <span>${i18n.t('scope.freq')}: <b>${Number.isFinite(m.freq) ? formatEng(m.freq, 'Hz', 4) : '—'}</b></span>
          <span>${i18n.t('scope.period')}: <b>${Number.isFinite(m.period) ? formatEng(m.period, 's', 3) : '—'}</b></span>
          <span>${i18n.t('scope.duty')}: <b>${Number.isFinite(m.dutyPct) ? m.dutyPct.toFixed(1) + ' %' : '—'}</b></span>
          <span>${i18n.t('scope.rise')}: <b>${Number.isFinite(m.rise) ? formatEng(m.rise, 's', 3) : '—'}</b></span>
          <span>${i18n.t('scope.fall')}: <b>${Number.isFinite(m.fall) ? formatEng(m.fall, 's', 3) : '—'}</b></span>
        `;
      }
    }
  }

  syncControls();

  return {
    el: root,
    renderFrame,
    syncControls,
    updateLanguage() {
      root.querySelector('[data-view="yt"]').textContent = i18n.t('scope.viewYT');
      root.querySelector('[data-view="xy"]').textContent = i18n.t('scope.viewXY');
      root.querySelector('[data-view="fft"]').textContent = i18n.t('scope.viewFFT');
      root.querySelector('[data-act="roll"]').textContent = i18n.t('scope.roll');
      root.querySelector('[data-act="math"]').textContent = i18n.t('scope.math');
      root.querySelector('[data-act="phosphor"]').textContent = i18n.t('scope.phosphor');
      root.querySelector('[data-act="autoset"] span').textContent = i18n.t('scope.autoset');
      vdivKnob.setLabel(i18n.t('scope.vdiv'));
      posKnob.setLabel(i18n.t('scope.pos'));
      tdivKnob.setLabel(i18n.t('scope.tdiv'));
      trigLvlKnob.setLabel(i18n.t('scope.trigLevel'));
      holdoffKnob.setLabel(i18n.t('scope.holdoff'));
      root.querySelector('[data-k="scope.net"]').textContent = i18n.t('scope.net');
      root.querySelector('[data-k="scope.trigger"]').textContent = i18n.t('scope.trigger');
      measTick = 0;
    },
    destroy() { root.remove(); },
  };
}
