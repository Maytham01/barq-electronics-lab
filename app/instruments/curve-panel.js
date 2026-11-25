/**
 * I-V Curve Tracer panel using `session.analyze('dc')` on an isolated device copy.
 * Supports Diodes, Zeners, LEDs, and BJT / MOSFET multi-curve parameter families.
 */

import { formatEng } from './units.js';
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
        <select class="bi-select bi-curve-part"></select>
      </div>
      <div class="bi-row bi-row--2col">
        <div class="bi-field">
          <label class="bi-field-label" data-k="curve.vstart">${i18n.t('curve.vstart')}</label>
          <input type="number" step="0.5" class="bi-input bq-mono bq-num bi-curve-vs" value="-2"/>
        </div>
        <div class="bi-field">
          <label class="bi-field-label" data-k="curve.vstop">${i18n.t('curve.vstop')}</label>
          <input type="number" step="0.5" class="bi-input bq-mono bq-num bi-curve-ve" value="5"/>
        </div>
      </div>
      <button type="button" class="bi-btn bi-btn--brass bi-curve-run">${i18n.t('curve.run')}</button>
      <div class="bi-curve-metrics bq-mono bq-num">
        <div><span>${i18n.t('curve.vf')}:</span> <b data-cm="vf">—</b></div>
        <div><span>${i18n.t('curve.ron')}:</span> <b data-cm="ron">—</b></div>
        <div><span>Cursor:</span> <b data-cm="cursor">—</b></div>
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

  let curves = []; // [{ label, x:Float64Array, i:Float64Array }]
  let cursorFrac = 0.72;

  function populateParts() {
    const parts = (getAvailableParts?.() || []).filter((p) => SEMI_TYPES.has(p.type));
    partSel.innerHTML = '';
    if (!parts.length) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = i18n.t('curve.noParts');
      partSel.appendChild(o);
      return;
    }
    for (const p of parts) {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = `${p.id} · ${p.type} (${p.params?.model || ''})`;
      partSel.appendChild(o);
    }
    if (inst.target?.part && parts.some((p) => p.id === inst.target.part)) {
      partSel.value = inst.target.part;
    }
    syncDefaultLimits();
  }

  function currentPart() {
    const parts = (getAvailableParts?.() || []).filter((p) => SEMI_TYPES.has(p.type));
    return parts.find((p) => p.id === partSel.value) || parts[0] || { id: 'D1', type: 'D', params: { model: '1N4148' } };
  }

  function syncDefaultLimits() {
    const p = currentPart();
    if (p.type === 'ZD') { vsIn.value = '-7'; veIn.value = '1.5'; }
    else if (p.type === 'D' || p.type === 'LED') { vsIn.value = '-1'; veIn.value = p.type === 'LED' ? '3.2' : '1.5'; }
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
            nextCurves.push({ label: sItem.label, x: Float64Array.from(res.x), i: iArr });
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
    if (!curves.length) return;
    const part = currentPart();
    const { x, i } = curves[curves.length - 1];
    let vf = NaN;
    let vz = NaN;
    let ron = NaN;
    for (let k = 1; k < x.length; k++) {
      if (!Number.isFinite(vf) && i[k - 1] < 0.01 && i[k] >= 0.01) {
        const u = (0.01 - i[k - 1]) / (i[k] - i[k - 1] || 1e-12);
        vf = x[k - 1] + u * (x[k] - x[k - 1]);
        const di = i[k] - i[k - 1];
        const dv = x[k] - x[k - 1];
        if (di > 1e-9) ron = dv / di;
      }
      if (!Number.isFinite(vz) && i[k - 1] <= -0.005 && i[k] > -0.005) {
        const u = (-0.005 - i[k - 1]) / (i[k] - i[k - 1] || 1e-12);
        vz = Math.abs(x[k - 1] + u * (x[k] - x[k - 1]));
      }
    }
    const vfLbl = root.querySelector('[data-cm="vf"]').previousElementSibling;
    if (part.type === 'ZD' && Number.isFinite(vz)) {
      if (vfLbl) vfLbl.textContent = `${i18n.t('curve.vz')}:`;
      root.querySelector('[data-cm="vf"]').textContent = `${vz.toFixed(2)} V`;
    } else {
      if (vfLbl) vfLbl.textContent = `${i18n.t('curve.vf')}:`;
      root.querySelector('[data-cm="vf"]').textContent = Number.isFinite(vf) ? `${vf.toFixed(3)} V` : '—';
    }
    root.querySelector('[data-cm="ron"]').textContent = Number.isFinite(ron) ? formatEng(ron, 'Ω', 3) : '—';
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

    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = tokens.ink2;
    ctx.fillText(formatEng(iMax, 'A', 2), 4, padT + 9);
    ctx.fillText(formatEng(iMin, 'A', 2), 4, padT + ph);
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
    root.querySelector('[data-cm="cursor"]').textContent = `${topC.x[idx].toFixed(2)} V, ${formatEng(topC.i[idx], 'A', 3)}`;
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
    refreshTargets: populateParts,
    runSweep,
    updateLanguage() {
      root.querySelector('[data-k="curve.part"]').textContent = i18n.t('curve.part');
      root.querySelector('[data-k="curve.vstart"]').textContent = i18n.t('curve.vstart');
      root.querySelector('[data-k="curve.vstop"]').textContent = i18n.t('curve.vstop');
      runBtn.textContent = i18n.t('curve.run');
      root.querySelector('[data-cm="vf"]').previousElementSibling.textContent = `${i18n.t('curve.vf')}:`;
      root.querySelector('[data-cm="ron"]').previousElementSibling.textContent = `${i18n.t('curve.ron')}:`;
    },
    destroy() { root.remove(); },
  };
}
