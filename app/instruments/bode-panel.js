/**
 * Bode Plotter panel using `session.analyze('ac')`:
 * Magnitude (dB) + Phase (deg) log-frequency plots, interactive Markers M1/M2,
 * and automatic -3 dB cutoff, Unity-Gain, Phase Margin & Gain Margin readouts.
 */

import { formatEng, parseEng } from './units.js';
import { analyzeBode } from './dsp.js';
import { inferCircuitSignalNets, resolveNetMatch } from './probes.js';
import { getThemeTokens, syncCanvasSize, strokeTrace } from './render.js';

function formatBodeMetricLabel(text) {
  return String(text).replace(/(−3 dB|I–V|dB)/g, '<span class="bq-ltr">$1</span>');
}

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
          <select class="bi-select bi-bode-in bq-mono"></select>
        </div>
        <div class="bi-field">
          <label class="bi-field-label" data-k="bode.outNet">${i18n.t('bode.outNet')}</label>
          <select class="bi-select bi-bode-out bq-mono"></select>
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

      <div class="bi-bode-metrics bi-metrics-grid">
        <div><span data-lbl="f3db">${formatBodeMetricLabel(i18n.t('bode.f3db'))}:</span> <b class="bq-mono bq-num" data-m="f3db">—</b></div>
        <div><span data-lbl="phase3db">${formatBodeMetricLabel(i18n.t('bode.phase3db'))}:</span> <b class="bq-mono bq-num" data-m="phase3db">—</b></div>
        <div><span data-lbl="pm">${i18n.t('bode.pm')}:</span> <b class="bq-mono bq-num" data-m="pm">—</b></div>
        <div><span data-lbl="ugf">${i18n.t('bode.ugf')}:</span> <b class="bq-mono bq-num" data-m="ugf">—</b></div>
        <div><span data-lbl="gm">${i18n.t('bode.gm')}:</span> <b class="bq-mono bq-num" data-m="gm">—</b></div>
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
  let userMovedM1 = false;
  const markersFrac = [0.42, 0.72];

  function populateNets() {
    const nets = getAvailableNets?.() || ['0', 'VIN', 'VOUT', 'VCC'];
    const nonGnd = nets.filter((n) => n !== '0');
    inSel.innerHTML = '';
    outSel.innerHTML = '';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = i18n.t('bode.ref1v');
    inSel.appendChild(noneOpt);
    for (const n of nonGnd) {
      const o1 = document.createElement('option'); o1.value = n; o1.textContent = n;
      const o2 = document.createElement('option'); o2.value = n; o2.textContent = n;
      inSel.appendChild(o1);
      outSel.appendChild(o2);
    }
    const inferred = inferCircuitSignalNets(app, nets);
    const resolvedIn = st.inNet === '' ? '' : (resolveNetMatch(nonGnd, st.inNet) || inferred.inNet);
    const resolvedOut = resolveNetMatch(nonGnd, st.outNet) || inferred.outNet;
    st.inNet = resolvedIn;
    st.outNet = resolvedOut;
    inSel.value = resolvedIn;
    outSel.value = resolvedOut;
  }

  function buildAcCopyWithExcitation(inNet) {
    const doc = app?.history?.doc;
    if (!doc) return null;
    const copy = JSON.parse(JSON.stringify(doc));
    let pinNet = app?.session?.topology?.pinNet || null;
    if (!pinNet && app?.model?.connectivity) {
      try { pinNet = app.model.connectivity(copy).pinNet; } catch { /* ignore */ }
    }
    let patched = false;
    for (const p of copy.parts || []) {
      if (['VSIN', 'FGEN', 'VPULSE', 'VPWL', 'VDC', 'BAT'].includes(p.type)) {
        const netP = pinNet?.[`${p.id}.p`];
        if (!inNet || netP === inNet) {
          p.params = p.params || {};
          if (!Number(p.params.acmag)) {
            p.params.acmag = 1;
            patched = true;
          }
        }
      }
    }
    return patched ? copy : null;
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
      let res = await app.session.analyze('ac', { fstart, fstop, points: 30, sweep: 'dec' });
      // If circuit source (e.g. FGEN) had acmag=0, stamp acmag=1 onto an isolated copy
      if (res?.ok && st.inNet && res.v?.[st.inNet]) {
        const refV = res.v[st.inNet];
        let maxRef = 0;
        for (let k = 0; k < refV.re.length; k++) {
          const m = Math.hypot(refV.re[k], refV.im[k]);
          if (m > maxRef) maxRef = m;
        }
        if (maxRef < 1e-12) {
          const copyDoc = buildAcCopyWithExcitation(st.inNet);
          if (copyDoc) {
            const retry = await app.session.analyze('ac', { doc: copyDoc, fstart, fstop, points: 30, sweep: 'dec' });
            if (retry?.ok) res = retry;
          }
        }
      }
      if (res?.ok) {
        bodeData = analyzeBode(res, st.outNet, st.inNet || null);
        inst.lastBode = bodeData;
        if (!userMovedM1 && Number.isFinite(bodeData.f3db) && bodeData.f?.length >= 2) {
          const f0 = bodeData.f[0];
          const f1 = bodeData.f[bodeData.f.length - 1];
          if (f1 > f0 && bodeData.f3db >= f0 && bodeData.f3db <= f1) {
            markersFrac[0] = Math.log(bodeData.f3db / f0) / Math.log(f1 / f0);
          }
        }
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
    root.querySelector('[data-m="phase3db"]').textContent = Number.isFinite(b?.phaseAt3db) ? `${b.phaseAt3db.toFixed(1)}°` : '—';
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

    // Magnitude & Phase horizontal grids (auto-expand for high-gain amps or deep roll-off)
    let magTop = 20;
    let magBot = -60;
    let phTopVal = 45;
    let phBotVal = -180;
    if (bodeData?.ok && bodeData.magDb?.length) {
      let mxDb = -Infinity, mnDb = Infinity, mxPh = -Infinity, mnPh = Infinity;
      for (let i = 0; i < bodeData.magDb.length; i++) {
        const d = bodeData.magDb[i];
        const p = bodeData.phaseDeg[i];
        if (d > mxDb) mxDb = d;
        if (d < mnDb) mnDb = d;
        if (p > mxPh) mxPh = p;
        if (p < mnPh) mnPh = p;
      }
      if (mxDb > 15) magTop = Math.ceil((mxDb + 5) / 20) * 20;
      if (mnDb < -55) magBot = Math.max(-120, Math.floor((mnDb - 5) / 20) * 20);
      if (mxPh > 40) phTopVal = Math.min(225, Math.ceil((mxPh + 10) / 45) * 45);
      if (mnPh < -175) phBotVal = Math.max(-360, Math.floor((mnPh - 10) / 45) * 45);
    }
    const mapMagY = (db) => padT + ((magTop - db) / (magTop - magBot)) * magH;
    const mapPhY = (deg) => phTop + ((phTopVal - deg) / (phTopVal - phBotVal)) * phH;

    ctx.strokeStyle = tokens.line;
    for (let db = magTop; db >= magBot; db -= 20) {
      const y = mapMagY(db);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      ctx.fillText(`${db}`, 4, y + 3);
    }
    for (let deg = Math.min(180, Math.floor(phTopVal / 45) * 45); deg >= phBotVal; deg -= 45) {
      const y = mapPhY(deg);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      if (deg % 90 === 0) ctx.fillText(`${deg}°`, 4, y + 3);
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

      // -3 dB marker dot on magnitude + phase
      if (Number.isFinite(bodeData.f3db)) {
        const fx = padL + ((Math.log10(bodeData.f3db) - logMin) / (logMax - logMin)) * pw;
        const fy = mapMagY(bodeData.gainPassbandDb - 3.0103);
        ctx.fillStyle = tokens.brass2;
        ctx.beginPath(); ctx.arc(fx, fy, 4, 0, Math.PI * 2); ctx.fill();
        if (Number.isFinite(bodeData.phaseAt3db)) {
          const py = Math.max(phTop, Math.min(phTop + phH, mapPhY(bodeData.phaseAt3db)));
          ctx.beginPath(); ctx.arc(fx, py, 3.5, 0, Math.PI * 2); ctx.fill();
        }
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
    if (activeMarker === 0) userMovedM1 = true;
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

  inSel.addEventListener('change', runSweep);
  outSel.addEventListener('change', runSweep);
  runBtn.addEventListener('click', runSweep);

  populateNets();
  setTimeout(runSweep, 50);

  return {
    el: root,
    renderFrame() {
      // Only redraw if canvas size changed or first paint
      if (bodeData) drawPlot();
    },
    refreshTargets() {
      populateNets();
      runSweep();
    },
    runSweep,
    updateLanguage() {
      root.querySelector('[data-k="bode.inNet"]').textContent = i18n.t('bode.inNet');
      root.querySelector('[data-k="bode.outNet"]').textContent = i18n.t('bode.outNet');
      root.querySelector('[data-k="bode.fstart"]').textContent = i18n.t('bode.fstart');
      root.querySelector('[data-k="bode.fstop"]').textContent = i18n.t('bode.fstop');
      const noneOpt = inSel.querySelector('option[value=""]');
      if (noneOpt) noneOpt.textContent = i18n.t('bode.ref1v');
      root.querySelector('[data-lbl="f3db"]').innerHTML = `${formatBodeMetricLabel(i18n.t('bode.f3db'))}:`;
      root.querySelector('[data-lbl="phase3db"]').innerHTML = `${formatBodeMetricLabel(i18n.t('bode.phase3db'))}:`;
      root.querySelector('[data-lbl="pm"]').textContent = `${i18n.t('bode.pm')}:`;
      root.querySelector('[data-lbl="ugf"]').textContent = `${i18n.t('bode.ugf')}:`;
      root.querySelector('[data-lbl="gm"]').textContent = `${i18n.t('bode.gm')}:`;
      runBtn.textContent = i18n.t('bode.run');
    },
    destroy() { root.remove(); },
  };
}
