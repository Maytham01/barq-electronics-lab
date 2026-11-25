/**
 * Bode Plotter panel using `session.analyze('ac')`:
 * Magnitude (dB) + Phase (deg) log-frequency plots, interactive Markers M1/M2,
 * and automatic -3 dB cutoff, Unity-Gain, Phase Margin & Gain Margin readouts.
 */

import { formatEng, parseEng } from './units.js';
import { analyzeBode } from './dsp.js';
import { getThemeTokens, syncCanvasSize, strokeTrace } from './render.js';

export function createBodePanel(inst, ctxObj) {
  const { app, i18n, getAvailableNets } = ctxObj;
  const st = inst.state;

  const root = document.createElement('div');
  root.className = 'bi-bode-panel';

  root.innerHTML = `
    <div class="bi-bode-controls">
      <div class="bi-row bi-row--2col">
        <div class="bi-field">
          <label class="bi-field-label" data-k="bode.inNet">${i18n.t('bode.inNet')}</label>
          <select class="bi-select bi-bode-in"></select>
        </div>
        <div class="bi-field">
          <label class="bi-field-label" data-k="bode.outNet">${i18n.t('bode.outNet')}</label>
          <select class="bi-select bi-bode-out"></select>
        </div>
      </div>
      <div class="bi-row bi-row--2col">
        <div class="bi-field">
          <label class="bi-field-label" data-k="bode.fstart">${i18n.t('bode.fstart')}</label>
          <input type="text" class="bi-input bq-mono bq-num bi-bode-fs" value="10 Hz"/>
        </div>
        <div class="bi-field">
          <label class="bi-field-label" data-k="bode.fstop">${i18n.t('bode.fstop')}</label>
          <input type="text" class="bi-input bq-mono bq-num bi-bode-fe" value="1 MHz"/>
        </div>
      </div>
      <button type="button" class="bi-btn bi-btn--brass bi-bode-run">${i18n.t('bode.run')}</button>

      <div class="bi-bode-metrics bi-metrics-grid bq-mono bq-num">
        <div><span>${i18n.t('bode.f3db')}:</span> <b data-m="f3db">—</b></div>
        <div><span>${i18n.t('bode.ugf')}:</span> <b data-m="ugf">—</b></div>
        <div><span>${i18n.t('bode.pm')}:</span> <b data-m="pm">—</b></div>
        <div><span>${i18n.t('bode.gm')}:</span> <b data-m="gm">—</b></div>
      </div>
    </div>

    <div class="bi-bode-plot-col">
      <div class="bi-bode-markers bq-mono bq-num">
        <span data-mk="1">M1: —</span>
        <span data-mk="2">M2: —</span>
        <span data-mk="delta">Δ: —</span>
      </div>
      <div class="bi-bode-canvas-wrap">
        <canvas class="bi-bode-canvas"></canvas>
      </div>
    </div>
  `;

  const inSel = root.querySelector('.bi-bode-in');
  const outSel = root.querySelector('.bi-bode-out');
  const fsIn = root.querySelector('.bi-bode-fs');
  const feIn = root.querySelector('.bi-bode-fe');
  const runBtn = root.querySelector('.bi-bode-run');
  const wrap = root.querySelector('.bi-bode-canvas-wrap');
  const canvas = root.querySelector('.bi-bode-canvas');

  let bodeData = null;
  let activeMarker = 0; // 0 for M1, 1 for M2 (shift-click or right half moves M2)
  const markersFrac = [0.42, 0.72];

  function populateNets() {
    const nets = getAvailableNets?.() || ['0', 'VIN', 'VOUT', 'VCC'];
    inSel.innerHTML = '';
    outSel.innerHTML = '';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = '1 V (Ref)';
    inSel.appendChild(noneOpt);
    for (const n of nets) {
      if (n === '0') continue;
      const o1 = document.createElement('option'); o1.value = n; o1.textContent = n;
      const o2 = document.createElement('option'); o2.value = n; o2.textContent = n;
      inSel.appendChild(o1);
      outSel.appendChild(o2);
    }
    inSel.value = st.inNet ?? (nets.includes('VIN') ? 'VIN' : '');
    outSel.value = st.outNet ?? (nets.includes('VOUT') ? 'VOUT' : (nets[1] || 'VOUT'));
  }

  async function runSweep() {
    if (!app?.session?.analyze) return;
    runBtn.disabled = true;
    runBtn.textContent = i18n.t('bode.running');
    try {
      const fstart = Math.max(0.01, parseEng(fsIn.value) || 10);
      const fstop = Math.max(fstart * 10, parseEng(feIn.value) || 1e6);
      st.inNet = inSel.value;
      st.outNet = outSel.value;
      const res = await app.session.analyze('ac', { fstart, fstop, points: 30, sweep: 'dec' });
      if (res?.ok) {
        bodeData = analyzeBode(res, st.outNet, st.inNet || null);
        inst.lastBode = bodeData;
        updateMetricBadges();
        drawPlot();
      }
    } finally {
      runBtn.disabled = false;
      runBtn.textContent = i18n.t('bode.run');
    }
  }

  function updateMetricBadges() {
    const b = bodeData;
    root.querySelector('[data-m="f3db"]').textContent = Number.isFinite(b?.f3db) ? formatEng(b.f3db, 'Hz', 3) : '—';
    root.querySelector('[data-m="ugf"]').textContent = Number.isFinite(b?.ugfHz) ? formatEng(b.ugfHz, 'Hz', 3) : '—';
    root.querySelector('[data-m="pm"]').textContent = Number.isFinite(b?.phaseMarginDeg) ? `${b.phaseMarginDeg.toFixed(1)}°` : '—';
    root.querySelector('[data-m="gm"]').textContent = Number.isFinite(b?.gainMarginDb) ? `${b.gainMarginDb.toFixed(1)} dB` : '—';
  }

  function sampleAtFrac(frac) {
    if (!bodeData?.ok || bodeData.f.length < 2) return null;
    const { f, magDb, phaseDeg } = bodeData;
    const fMin = f[0];
    const fMax = f[f.length - 1];
    const targetF = fMin * Math.pow(fMax / fMin, Math.max(0, Math.min(1, frac)));
    let idx = 0;
    while (idx < f.length - 2 && f[idx + 1] < targetF) idx++;
    const f0 = f[idx];
    const f1 = f[idx + 1];
    const u = f1 > f0 ? Math.log(targetF / f0) / Math.log(f1 / f0) : 0;
    return {
      f: targetF,
      mag: magDb[idx] + u * (magDb[idx + 1] - magDb[idx]),
      phase: phaseDeg[idx] + u * (phaseDeg[idx + 1] - phaseDeg[idx]),
    };
  }

  function drawPlot() {
    const rect = wrap.getBoundingClientRect();
    const { w, h, ctx } = syncCanvasSize(canvas, Math.max(260, rect.width || 460), Math.max(140, rect.height || 170));
    if (!ctx) return;

    const tokens = getThemeTokens();
    ctx.fillStyle = tokens.sky0;
    ctx.fillRect(0, 0, w, h);

    const padL = 42;
    const padR = 14;
    const padT = 10;
    const padB = 18;
    const pw = Math.max(40, w - padL - padR);
    const gap = 10;
    const magH = Math.floor((h - padT - padB - gap) * 0.54);
    const phTop = padT + magH + gap;
    const phH = Math.max(30, h - padB - phTop);

    const fArr = bodeData?.f;
    const fMin = fArr?.length ? fArr[0] : 10;
    const fMax = fArr?.length ? fArr[fArr.length - 1] : 1e6;
    const logMin = Math.log10(fMin);
    const logMax = Math.log10(fMax);

    // Log-frequency decade vertical grid
    ctx.strokeStyle = tokens.line;
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = tokens.ink2;

    const startDec = Math.floor(logMin);
    const endDec = Math.ceil(logMax);
    for (let d = startDec; d <= endDec; d++) {
      const fVal = Math.pow(10, d);
      if (fVal >= fMin * 0.99 && fVal <= fMax * 1.01) {
        const x = padL + ((Math.log10(fVal) - logMin) / (logMax - logMin)) * pw;
        ctx.beginPath();
        ctx.moveTo(x, padT); ctx.lineTo(x, padT + magH);
        ctx.moveTo(x, phTop); ctx.lineTo(x, phTop + phH);
        ctx.stroke();
        ctx.fillText(formatEng(fVal, '', 1).trim(), x - 10, h - 4);
      }
    }

    // Magnitude & Phase horizontal grids
    const magTop = 20, magBot = -60;
    const phTopVal = 45, phBotVal = -180;
    const mapMagY = (db) => padT + ((magTop - db) / (magTop - magBot)) * magH;
    const mapPhY = (deg) => phTop + ((phTopVal - deg) / (phTopVal - phBotVal)) * phH;

    ctx.strokeStyle = tokens.line;
    for (const db of [20, 0, -20, -40, -60]) {
      const y = mapMagY(db);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      ctx.fillText(`${db}`, 4, y + 3);
    }
    for (const deg of [0, -45, -90, -135, -180]) {
      const y = mapPhY(deg);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      if (deg === 0 || deg === -90 || deg === -180) ctx.fillText(`${deg}°`, 4, y + 3);
    }

    if (bodeData?.ok && bodeData.f.length >= 2) {
      const n = bodeData.f.length;
      const xs = new Float32Array(n);
      const yMag = new Float32Array(n);
      const yPh = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        xs[i] = padL + ((Math.log10(bodeData.f[i]) - logMin) / (logMax - logMin)) * pw;
        yMag[i] = Math.max(padT, Math.min(padT + magH, mapMagY(bodeData.magDb[i])));
        yPh[i] = Math.max(phTop, Math.min(phTop + phH, mapPhY(bodeData.phaseDeg[i])));
      }
      strokeTrace(ctx, xs, yMag, n, tokens.ch1, tokens.day, 2.0);
      strokeTrace(ctx, xs, yPh, n, tokens.ch2, tokens.day, 1.8);

      // -3 dB marker dot
      if (Number.isFinite(bodeData.f3db)) {
        const fx = padL + ((Math.log10(bodeData.f3db) - logMin) / (logMax - logMin)) * pw;
        const fy = mapMagY(bodeData.gainPassbandDb - 3.0103);
        ctx.fillStyle = tokens.brass2;
        ctx.beginPath(); ctx.arc(fx, fy, 4, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Markers M1 & M2
    const m1 = sampleAtFrac(markersFrac[0]);
    const m2 = sampleAtFrac(markersFrac[1]);
    markersFrac.forEach((mf, idx) => {
      const mx = padL + mf * pw;
      ctx.save();
      ctx.strokeStyle = idx === 0 ? tokens.brass2 : tokens.ch3;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(mx, padT); ctx.lineTo(mx, padT + magH);
      ctx.moveTo(mx, phTop); ctx.lineTo(mx, phTop + phH);
      ctx.stroke();
      ctx.restore();
    });

    if (m1 && m2) {
      root.querySelector('[data-mk="1"]').textContent = `M1: ${formatEng(m1.f, 'Hz', 3)} | ${m1.mag.toFixed(1)} dB | ${m1.phase.toFixed(1)}°`;
      root.querySelector('[data-mk="2"]').textContent = `M2: ${formatEng(m2.f, 'Hz', 3)} | ${m2.mag.toFixed(1)} dB | ${m2.phase.toFixed(1)}°`;
      root.querySelector('[data-mk="delta"]').textContent = `Δ: ${(m2.mag - m1.mag).toFixed(1)} dB | ${(m2.phase - m1.phase).toFixed(1)}°`;
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const pw = Math.max(40, rect.width - 56);
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - 42) / pw));
    activeMarker = e.shiftKey || Math.abs(frac - markersFrac[1]) < Math.abs(frac - markersFrac[0]) ? 1 : 0;
    markersFrac[activeMarker] = frac;
    drawPlot();
    canvas.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      const r = canvas.getBoundingClientRect();
      markersFrac[activeMarker] = Math.max(0, Math.min(1, (ev.clientX - r.left - 42) / Math.max(40, r.width - 56)));
      drawPlot();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  runBtn.addEventListener('click', runSweep);

  populateNets();
  setTimeout(runSweep, 50);

  return {
    el: root,
    renderFrame() {
      // Only redraw if canvas size changed or first paint
      if (bodeData) drawPlot();
    },
    refreshTargets: populateNets,
    runSweep,
    updateLanguage() {
      root.querySelector('[data-k="bode.inNet"]').textContent = i18n.t('bode.inNet');
      root.querySelector('[data-k="bode.outNet"]').textContent = i18n.t('bode.outNet');
      root.querySelector('[data-k="bode.fstart"]').textContent = i18n.t('bode.fstart');
      root.querySelector('[data-k="bode.fstop"]').textContent = i18n.t('bode.fstop');
      runBtn.textContent = i18n.t('bode.run');
    },
    destroy() { root.remove(); },
  };
}
