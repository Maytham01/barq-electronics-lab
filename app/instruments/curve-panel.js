/**
 * I-V Curve Tracer panel using `session.analyze('dc')` on an isolated device copy.
 * Supports Diodes, Zeners, LEDs, and BJT / MOSFET multi-curve parameter families.
 */

import { formatEng, formatReadout } from './units.js';
import { getThemeTokens, channelColor, syncCanvasSize, strokeTrace } from './render.js';
import { buildCurveCopyDoc } from './probes.js';

const SEMI_TYPES = new Set(['D', 'ZD', 'LED', 'NPN', 'PNP', 'NMOS', 'PMOS']);

export function createCurvePanel(inst, ctxObj) {
  const { app, i18n, getAvailableParts } = ctxObj;
  const root = document.createElement('div');
  root.className = 'bi-curve-panel';

  root.innerHTML = `
    <div class="bi-curve-controls">
      <div class="bi-field">
        <label class="bi-field-label" data-k="curve.part">${i18n.t('curve.part')}</label>
        <select class="bi-select bi-curve-part bq-mono"></select>
      </div>
      <div class="bi-row bi-row--2col">
        <div class="bi-field">
          <label class="bi-field-label" data-k="curve.vstart">${i18n.t('curve.vstart')}</label>
          <input type="number" step="0.5" class="bi-input bq-mono bq-num bi-curve-vs" value="-1"/>
        </div>
        <div class="bi-field">
          <label class="bi-field-label" data-k="curve.vstop">${i18n.t('curve.vstop')}</label>
          <input type="number" step="0.5" class="bi-input bq-mono bq-num bi-curve-ve" value="1.05"/>
        </div>
      </div>
      <button type="button" class="bi-btn bi-btn--brass bi-curve-run">${i18n.t('curve.run')}</button>
      <div class="bi-curve-metrics">
        <div><span data-cm-lbl="m1">${i18n.t('curve.vf')}:</span> <b class="bq-mono bq-num" data-cm="vf">—</b></div>
        <div><span data-cm-lbl="m2">${i18n.t('curve.ron')}:</span> <b class="bq-mono bq-num" data-cm="ron">—</b></div>
        <div><span data-k="curve.cursor">${i18n.t('curve.cursor')}:</span> <b class="bq-mono bq-num" data-cm="cursor">—</b></div>
      </div>
    </div>

    <div class="bi-curve-plot-wrap">
      <canvas class="bi-curve-canvas"></canvas>
    </div>
  `;

  const partSel = root.querySelector('.bi-curve-part');
  const vsIn = root.querySelector('.bi-curve-vs');
  const veIn = root.querySelector('.bi-curve-ve');
  const runBtn = root.querySelector('.bi-curve-run');
  const wrap = root.querySelector('.bi-curve-plot-wrap');
  const canvas = root.querySelector('.bi-curve-canvas');

  let curves = []; // [{ label, x:Float64Array, i:Float64Array, stepVal?:number }]
  let cursorFrac = 0.72;

  function populateParts() {
    const prevVal = partSel.value;
    const parts = (getAvailableParts?.() || []).filter((p) => SEMI_TYPES.has(p.type));
    partSel.innerHTML = '';
    if (!parts.length) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = i18n.t('curve.noParts');
      partSel.appendChild(o);
    } else {
      for (const p of parts) {
        const o = document.createElement('option');
        o.value = p.id;
        o.textContent = `${p.id} · ${p.type} (${p.params?.model || ''})`;
        partSel.appendChild(o);
      }
      if (inst.target?.part && parts.some((p) => p.id === inst.target.part)) {
        partSel.value = inst.target.part;
      } else if (prevVal && parts.some((p) => p.id === prevVal)) {
        partSel.value = prevVal;
      }
    }
    syncDefaultLimits();
  }

  function currentPart() {
    const parts = (getAvailableParts?.() || []).filter((p) => SEMI_TYPES.has(p.type));
    return parts.find((p) => p.id === partSel.value) || parts[0] || { id: 'D1', type: 'D', params: { model: '1N4148' } };
  }

  function syncDefaultLimits() {
    const p = currentPart();
    if (p.type === 'ZD') { vsIn.value = '-6.5'; veIn.value = '1.2'; }
    else if (p.type === 'LED') { vsIn.value = '-1'; veIn.value = '2.8'; }
    else if (p.type === 'D') { vsIn.value = '-1'; veIn.value = '1.05'; }
    else if (p.type === 'PNP' || p.type === 'PMOS') { vsIn.value = '-8'; veIn.value = '0'; }
    else { vsIn.value = '0'; veIn.value = '8'; }
  }

  async function runSweep() {
    if (!app?.session?.analyze) return;
    const part = currentPart();
    const rawStart = Number(vsIn.value);
    const rawStop = Number(veIn.value);
    const start = Number.isFinite(rawStart) ? Math.min(rawStart, rawStop) : -2;
    const stop = Number.isFinite(rawStop) ? Math.max(rawStart, rawStop) : 5;
    const step = Math.max(0.01, Math.abs(stop - start) / 140);

    let stepList = [{ val: 0, label: part.params?.model || part.type }];
    if (part.type === 'NPN') {
      stepList = [10e-6, 25e-6, 40e-6, 60e-6].map((ib) => ({ val: ib, label: `Ib=${formatEng(ib, 'A', 2)}` }));
    } else if (part.type === 'PNP') {
      stepList = [-10e-6, -25e-6, -40e-6, -60e-6].map((ib) => ({ val: ib, label: `Ib=${formatEng(ib, 'A', 2)}` }));
    } else if (part.type === 'NMOS') {
      stepList = [2.2, 3.0, 3.8, 4.6].map((vgs) => ({ val: vgs, label: `Vgs=${vgs.toFixed(1)}V` }));
    } else if (part.type === 'PMOS') {
      stepList = [-2.2, -3.0, -3.8, -4.6].map((vgs) => ({ val: vgs, label: `Vgs=${vgs.toFixed(1)}V` }));
    }

    runBtn.disabled = true;
    try {
      const nextCurves = [];
      for (const sItem of stepList) {
        const copyDoc = buildCurveCopyDoc(part, sItem.val);
        const res = await app.session.analyze('dc', {
          doc: copyDoc,
          source: '__CURVE_V',
          start,
          stop,
          step,
          partType: part.type,
          stepParamValue: sItem.val,
        });
        if (res?.ok && res.x?.length) {
          // Prefer exact DUT terminal current (collector/drain/anode), fallback to negated source branch current
          const pinI = res.pinI?.DUT;
          const dutPinI = pinI?.c || pinI?.d || pinI?.a;
          const rawI = dutPinI || res.i?.DUT || res.i?.__DUT_V || res.i?.__CURVE_V;
          if (rawI) {
            const iArr = new Float64Array(rawI.length);
            const flip = (!dutPinI && !res.i?.DUT && !res.i?.__DUT_V && res.i?.__CURVE_V) ? -1 : 1;
            for (let k = 0; k < rawI.length; k++) iArr[k] = rawI[k] * flip;
            nextCurves.push({ label: sItem.label, stepVal: sItem.val, x: Float64Array.from(res.x), i: iArr });
          }
        }
      }
      curves = nextCurves;
      inst.lastCurves = curves;
      extractMetrics();
      drawPlot();
    } finally {
      runBtn.disabled = false;
    }
  }

  function extractMetrics() {
    const m1Lbl = root.querySelector('[data-cm-lbl="m1"]');
    const m2Lbl = root.querySelector('[data-cm-lbl="m2"]');
    const m1Val = root.querySelector('[data-cm="vf"]');
    const m2Val = root.querySelector('[data-cm="ron"]');
    if (!curves.length) {
      m1Val.textContent = '—';
      m2Val.textContent = '—';
      return;
    }
    const part = currentPart();
    const top = curves[curves.length - 1];
    const { x, i } = top;

    if (part.type === 'NPN' || part.type === 'PNP') {
      const icEnd = i[part.type === 'PNP' ? 0 : i.length - 1];
      const beta = top.stepVal ? Math.abs(icEnd / top.stepVal) : NaN;
      if (m1Lbl) m1Lbl.textContent = `${i18n.t('curve.icmax')}:`;
      if (m2Lbl) m2Lbl.textContent = `${i18n.t('curve.beta')}:`;
      m1Val.textContent = formatReadout(icEnd, 'A', { sig: 3, fullScale: Math.max(1e-3, Math.abs(icEnd)) });
      m2Val.textContent = Number.isFinite(beta) ? beta.toFixed(1) : '—';
      return;
    }

    if (part.type === 'NMOS' || part.type === 'PMOS') {
      const idEnd = i[part.type === 'PMOS' ? 0 : i.length - 1];
      let rds = NaN;
      for (let k = 1; k < x.length; k++) {
        if (Math.abs(x[k]) >= 0.1 && Math.abs(i[k]) > 1e-4 && Math.abs(x[k]) < 1.0) {
          const dv = x[k] - x[k - 1];
          const di = i[k] - i[k - 1];
          if (Math.abs(di) > 1e-9) { rds = Math.abs(dv / di); break; }
        }
      }
      if (m1Lbl) m1Lbl.textContent = `${i18n.t('curve.idmax')}:`;
      if (m2Lbl) m2Lbl.textContent = `${i18n.t('curve.rds')}:`;
      m1Val.textContent = formatReadout(idEnd, 'A', { sig: 3, fullScale: Math.max(1e-3, Math.abs(idEnd)) });
      m2Val.textContent = Number.isFinite(rds) ? formatEng(rds, 'Ω', 3) : '—';
      return;
    }

    let vf = NaN;
    let vz = NaN;
    let ron = NaN;
    let rz = NaN;
    const iThresh = 0.01;
    for (let k = 1; k < x.length; k++) {
      if (!Number.isFinite(vf) && i[k - 1] < iThresh && i[k] >= iThresh) {
        const u = (iThresh - i[k - 1]) / (i[k] - i[k - 1] || 1e-12);
        vf = x[k - 1] + u * (x[k] - x[k - 1]);
        const di = i[k] - i[k - 1];
        const dv = x[k] - x[k - 1];
        if (di > 1e-9) ron = dv / di;
      }
      if (!Number.isFinite(vz) && i[k - 1] <= -0.005 && i[k] > -0.005) {
        const u = (-0.005 - i[k - 1]) / (i[k] - i[k - 1] || 1e-12);
        vz = Math.abs(x[k - 1] + u * (x[k] - x[k - 1]));
        const di = Math.abs(i[k] - i[k - 1]);
        const dv = Math.abs(x[k] - x[k - 1]);
        if (di > 1e-9) rz = dv / di;
      }
    }
    if (part.type === 'ZD' && Number.isFinite(vz)) {
      if (m1Lbl) m1Lbl.textContent = `${i18n.t('curve.vz')}:`;
      if (m2Lbl) m2Lbl.textContent = `${i18n.t('curve.rz')}:`;
      m1Val.textContent = `${vz.toFixed(2)} V`;
      m2Val.textContent = Number.isFinite(rz) ? formatEng(rz, 'Ω', 3) : '—';
    } else {
      if (m1Lbl) m1Lbl.textContent = `${i18n.t('curve.vf')}:`;
      if (m2Lbl) m2Lbl.textContent = `${i18n.t('curve.ron')}:`;
      m1Val.textContent = Number.isFinite(vf) ? `${vf.toFixed(3)} V` : '—';
      m2Val.textContent = Number.isFinite(ron) ? formatEng(ron, 'Ω', 3) : '—';
    }
  }

  function drawPlot() {
    const rect = wrap.getBoundingClientRect();
    const { w, h, ctx } = syncCanvasSize(canvas, Math.max(240, rect.width || 440), Math.max(140, rect.height || 170));
    if (!ctx) return;

    const tokens = getThemeTokens();
    ctx.fillStyle = tokens.sky0;
    ctx.fillRect(0, 0, w, h);

    if (!curves.length) return;

    let xMin = Infinity, xMax = -Infinity, iMin = 0, iMax = 0;
    for (const c of curves) {
      for (let k = 0; k < c.x.length; k++) {
        if (c.x[k] < xMin) xMin = c.x[k];
        if (c.x[k] > xMax) xMax = c.x[k];
        if (c.i[k] < iMin) iMin = c.i[k];
        if (c.i[k] > iMax) iMax = c.i[k];
      }
    }
    if (iMax - iMin < 1e-6) iMax = iMin + 0.01;
    const padL = 48, padR = 14, padT = 12, padB = 20;
    const pw = Math.max(40, w - padL - padR);
    const ph = Math.max(40, h - padT - padB);
    const mapX = (vx) => padL + ((vx - xMin) / Math.max(1e-9, xMax - xMin)) * pw;
    const mapY = (iy) => padT + ((iMax - iy) / (iMax - iMin)) * ph;

    // Axes & zero lines
    ctx.strokeStyle = tokens.line;
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const gx = padL + (g / 4) * pw;
      const gy = padT + (g / 4) * ph;
      ctx.beginPath(); ctx.moveTo(gx, padT); ctx.lineTo(gx, padT + ph); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + pw, gy); ctx.stroke();
    }
    ctx.strokeStyle = tokens.line2;
    if (xMin <= 0 && xMax >= 0) {
      const zx = mapX(0);
      ctx.beginPath(); ctx.moveTo(zx, padT); ctx.lineTo(zx, padT + ph); ctx.stroke();
    }
    if (iMin <= 0 && iMax >= 0) {
      const zy = mapY(0);
      ctx.beginPath(); ctx.moveTo(padL, zy); ctx.lineTo(padL + pw, zy); ctx.stroke();
    }

    const iFs = Math.max(1e-3, iMax - iMin);
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = tokens.ink2;
    ctx.fillText(formatReadout(iMax, 'A', { sig: 2, fullScale: iFs }), 4, padT + 9);
    ctx.fillText(formatReadout(iMin, 'A', { sig: 2, fullScale: iFs }), 4, padT + ph);
    ctx.fillText(`${xMin.toFixed(1)}V`, padL, h - 5);
    ctx.fillText(`${xMax.toFixed(1)}V`, padL + pw - 28, h - 5);

    curves.forEach((c, cIdx) => {
      const n = c.x.length;
      const xs = new Float32Array(n);
      const ys = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        xs[k] = mapX(c.x[k]);
        ys[k] = mapY(c.i[k]);
      }
      const col = channelColor(cIdx % 4, tokens);
      strokeTrace(ctx, xs, ys, n, col, tokens.day, 1.9);
      if (curves.length > 1) {
        ctx.fillStyle = col;
        ctx.fillText(c.label, padL + 8, padT + 14 + cIdx * 13);
      }
    });

    // Crosshair cursor on top curve
    const topC = curves[curves.length - 1];
    const idx = Math.min(topC.x.length - 1, Math.max(0, Math.round(cursorFrac * (topC.x.length - 1))));
    const cx = mapX(topC.x[idx]);
    const cy = mapY(topC.i[idx]);
    ctx.save();
    ctx.strokeStyle = tokens.brass;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + ph); ctx.stroke();
    ctx.fillStyle = tokens.brass2;
    ctx.beginPath(); ctx.arc(cx, cy, 3.8, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    root.querySelector('[data-cm="cursor"]').textContent = `${topC.x[idx].toFixed(2)} V, ${formatReadout(topC.i[idx], 'A', { sig: 3, fullScale: iFs, signed: true })}`;
  }

  canvas.addEventListener('pointerdown', (e) => {
    const updateCur = (ev) => {
      const r = canvas.getBoundingClientRect();
      cursorFrac = Math.max(0, Math.min(1, (ev.clientX - r.left - 48) / Math.max(40, r.width - 62)));
      drawPlot();
    };
    updateCur(e);
    canvas.setPointerCapture(e.pointerId);
    const onUp = () => {
      window.removeEventListener('pointermove', updateCur);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', updateCur);
    window.addEventListener('pointerup', onUp);
  });

  partSel.addEventListener('change', () => { syncDefaultLimits(); runSweep(); });
  runBtn.addEventListener('click', runSweep);

  populateParts();
  setTimeout(runSweep, 50);

  return {
    el: root,
    renderFrame() { if (curves.length) drawPlot(); },
    refreshTargets() {
      populateParts();
      runSweep();
    },
    runSweep,
    updateLanguage() {
      root.querySelector('[data-k="curve.part"]').textContent = i18n.t('curve.part');
      root.querySelector('[data-k="curve.vstart"]').textContent = i18n.t('curve.vstart');
      root.querySelector('[data-k="curve.vstop"]').textContent = i18n.t('curve.vstop');
      root.querySelector('[data-k="curve.cursor"]').textContent = `${i18n.t('curve.cursor')}:`;
      runBtn.textContent = i18n.t('curve.run');
      if (!partSel.value) {
        const opt = partSel.querySelector('option');
        if (opt) opt.textContent = i18n.t('curve.noParts');
      }
      extractMetrics();
    },
    destroy() { root.remove(); },
  };
}
