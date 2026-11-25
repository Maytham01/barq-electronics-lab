/**
 * Logic Analyzer Observatory Deck panel:
 * 4-state digital waveforms (0/1/X/Z), UART / I2C / SPI protocol decoding,
 * and IEEE-1364 VCD export (delegating to A04 `toVCD`/`VcdRecorder` when available).
 */

import { formatStepEng } from './units.js';
import { decodeUART, decodeI2C, decodeSPI, generateVCD, resampleUniform } from './dsp.js';
import { getThemeTokens, channelColor, syncCanvasSize, svgIcon } from './render.js';

export function createLogicPanel(inst, ctxObj) {
  const { app, i18n, onStateChange } = ctxObj;
  const st = inst.state;

  const root = document.createElement('div');
  root.className = 'bi-logic-panel';

  root.innerHTML = `
    <div class="bi-logic-toolbar">
      <div class="bi-field-inline">
        <label class="bi-field-label" data-k="logic.decoder">${i18n.t('logic.decoder')}</label>
        <select class="bi-select bi-logic-dec">
          <option value="none">${i18n.t('logic.none')}</option>
          <option value="uart">${i18n.t('logic.uart')}</option>
          <option value="i2c">${i18n.t('logic.i2c')}</option>
          <option value="spi">${i18n.t('logic.spi')}</option>
        </select>
      </div>
      <div class="bi-field-inline bi-logic-baud-wrap">
        <label class="bi-field-label" data-k="logic.baud">${i18n.t('logic.baud')}</label>
        <select class="bi-select bi-logic-baud">
          <option value="0">Auto</option>
          <option value="9600">9600</option>
          <option value="115200" selected>115200</option>
        </select>
      </div>
      <div class="bi-field-inline">
        <label class="bi-field-label" data-k="logic.sampleRate">${i18n.t('logic.sampleRate')}</label>
        <select class="bi-select bi-logic-span">
          <option value="0.0005">500 µs</option>
          <option value="0.001">1 ms</option>
          <option value="0.002" selected>2 ms</option>
          <option value="0.005">5 ms</option>
        </select>
      </div>
      <button type="button" class="bi-btn bi-btn--brass bi-logic-vcd">
        ${svgIcon('export', 'bq-icon--sm')} <span>${i18n.t('logic.exportVcd')}</span>
      </button>
    </div>

    <div class="bi-logic-main">
      <div class="bi-logic-canvas-wrap">
        <canvas class="bi-logic-canvas"></canvas>
      </div>
      <div class="bi-logic-decoded bq-mono bq-num" aria-label="${i18n.t('logic.decodedFrames')}"></div>
    </div>
  `;

  const decSel = root.querySelector('.bi-logic-dec');
  const baudSel = root.querySelector('.bi-logic-baud');
  const baudWrap = root.querySelector('.bi-logic-baud-wrap');
  const spanSel = root.querySelector('.bi-logic-span');
  const vcdBtn = root.querySelector('.bi-logic-vcd');
  const wrap = root.querySelector('.bi-logic-canvas-wrap');
  const canvas = root.querySelector('.bi-logic-canvas');
  const decodedBar = root.querySelector('.bi-logic-decoded');

  decSel.value = st.decoder || 'uart';
  spanSel.value = String(st.span || 0.002);

  function syncToolbar() {
    baudWrap.style.display = decSel.value === 'uart' ? '' : 'none';
  }

  decSel.addEventListener('change', () => {
    st.decoder = decSel.value;
    syncToolbar();
    onStateChange?.();
  });
  spanSel.addEventListener('change', () => {
    st.span = Number(spanSel.value) || 0.002;
    onStateChange?.();
  });

  async function buildVcdString() {
    const signals = {};
    for (let idx = 0; idx < inst.logicChannels.length; idx++) {
      const chName = inst.logicChannels[idx];
      const buf = inst.logicBuffers.get(chName);
      if (buf) {
        const arr = buf.toArrays();
        if (arr.t.length) signals[chName] = arr;
      }
    }

    // Attempt delegation to A04 digital module `toVCD` or `VcdRecorder` if loaded
    try {
      const digMod = app?.engine?.digital || await import('../engine/digital/index.js').catch(() => null);
      if (typeof digMod?.toVCD === 'function') {
        const res = digMod.toVCD(signals, { timescale: '1ns' });
        if (typeof res === 'string' && res.includes('$enddefinitions')) return res;
      }
      if (digMod?.VcdRecorder) {
        const names = Object.keys(signals);
        const rec = new digMod.VcdRecorder(names.length);
        const initial = new Uint8Array(names.length);
        const evs = [];
        names.forEach((nm, sIdx) => {
          const { t, y } = signals[nm];
          initial[sIdx] = y[0] ?? 2;
          for (let k = 1; k < t.length; k++) {
            if (y[k] !== y[k - 1]) evs.push({ t: t[k], sIdx, v: y[k] });
          }
        });
        rec.reset(initial);
        evs.sort((a, b) => a.t - b.t);
        for (const e of evs) rec.record(e.t, e.sIdx, e.v);
        return rec.format(names, { timescale: '1ns' });
      }
    } catch {
      // fall back cleanly to built-in IEEE-1364 VCD formatter
    }
    return generateVCD(signals, { timescale: '1ns', timescaleSec: 1e-9 });
  }

  vcdBtn.addEventListener('click', async () => {
    const vcdText = await buildVcdString();
    inst.lastVcd = vcdText;
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([vcdText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `barq-${inst.id}.vcd`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    app?.bus?.emit?.('ui:toast', { kind: 'ok', text: i18n.t('logic.exported') });
  });

  function decodeActiveProtocol(signalsMap, tStart, tEnd) {
    const mode = decSel.value;
    if (mode === 'none') return [];

    if (mode === 'uart') {
      const name = inst.logicChannels.find((c) => c.includes('UART')) || inst.logicChannels[0];
      const sig = signalsMap.get(name);
      if (!sig) return [];
      const baud = Number(baudSel.value) || 0;
      return decodeUART(sig, { baud }).map((f) => ({
        tStart: f.tStart,
        tEnd: f.tEnd,
        label: `'${f.char}' 0x${f.byte.toString(16).toUpperCase().padStart(2, '0')}`,
        ok: f.framingOk && f.parityOk,
      }));
    }

    if (mode === 'i2c') {
      const scl = signalsMap.get(inst.logicChannels.find((c) => c.includes('SCL')) || inst.logicChannels[0]);
      const sda = signalsMap.get(inst.logicChannels.find((c) => c.includes('SDA')) || inst.logicChannels[1]);
      if (!scl || !sda) return [];
      return decodeI2C(scl, sda).map((item) => {
        if (item.kind === 'start') return { tStart: item.tStart, tEnd: item.tStart + (tEnd - tStart) * 0.015, label: 'S', ok: true };
        if (item.kind === 'stop') return { tStart: item.tStart, tEnd: item.tStart + (tEnd - tStart) * 0.015, label: 'P', ok: true };
        if (item.kind === 'addr') return { tStart: item.tStart, tEnd: item.tEnd, label: `0x${item.value.toString(16).toUpperCase()} ${item.rw} ${item.ack ? 'A' : 'N'}`, ok: item.ack };
        return { tStart: item.tStart, tEnd: item.tEnd, label: `0x${item.value.toString(16).toUpperCase().padStart(2, '0')} ${item.ack ? 'A' : 'N'}`, ok: item.ack };
      });
    }

    if (mode === 'spi') {
      const sclk = signalsMap.get(inst.logicChannels.find((c) => c.includes('SCK') || c.includes('SCLK')));
      const mosi = signalsMap.get(inst.logicChannels.find((c) => c.includes('MOSI')));
      const miso = signalsMap.get(inst.logicChannels.find((c) => c.includes('MISO')));
      const cs = signalsMap.get(inst.logicChannels.find((c) => c.includes('CS')));
      if (!sclk) return [];
      return decodeSPI({ sclk, mosi, miso, cs }).map((f) => ({
        tStart: f.tStart,
        tEnd: f.tEnd,
        label: `M:${f.mosi.toString(16).toUpperCase().padStart(2, '0')} S:${f.miso.toString(16).toUpperCase().padStart(2, '0')}`,
        ok: true,
      }));
    }
    return [];
  }

  let decTick = 0;
  function renderFrame() {
    const rect = wrap.getBoundingClientRect();
    const { w, h, ctx } = syncCanvasSize(canvas, Math.max(260, rect.width || 540), Math.max(150, rect.height || 180));
    if (!ctx) return;

    const tokens = getThemeTokens();
    ctx.fillStyle = tokens.sky0;
    ctx.fillRect(0, 0, w, h);

    const chNames = inst.logicChannels;
    if (!chNames.length) return;

    const labelW = 92;
    const plotW = Math.max(40, w - labelW - 10);
    const span = st.span || 0.002;
    const signalsMap = new Map();
    let tEnd = 0;
    for (const nm of chNames) {
      const buf = inst.logicBuffers.get(nm);
      if (buf) {
        const arr = buf.toArrays();
        if (arr.t.length) {
          signalsMap.set(nm, arr);
          if (arr.t[arr.t.length - 1] > tEnd) tEnd = arr.t[arr.t.length - 1];
        }
      }
    }
    const tStart = tEnd - span;
    const rows = chNames.length + 1; // +1 bottom track for decoded protocol blocks
    const rowH = Math.max(18, (h - 10) / rows);

    ctx.font = '11px "JetBrains Mono", monospace';
    chNames.forEach((nm, idx) => {
      const yTop = 6 + idx * rowH;
      const yHi = yTop + 4;
      const yLo = yTop + rowH - 5;
      const yMid = (yHi + yLo) * 0.5;
      const col = channelColor(idx % 4, tokens);

      // Lane separator
      ctx.strokeStyle = tokens.line;
      ctx.beginPath(); ctx.moveTo(0, yTop + rowH); ctx.lineTo(w, yTop + rowH); ctx.stroke();

      // Label
      ctx.fillStyle = col;
      ctx.fillText(nm, 8, yMid + 4);

      const sig = signalsMap.get(nm);
      if (!sig) return;
      const N = Math.min(480, Math.round(plotW));
      const vals = resampleUniform(sig.t, sig.y, tStart, tEnd, N, 'hold');

      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const x = labelW + (i / (N - 1)) * plotW;
        const v = Math.round(vals[i]);
        const y = v === 1 ? yHi : v === 0 ? yLo : yMid;
        if (i === 0) ctx.moveTo(x, y);
        else {
          const prevV = Math.round(vals[i - 1]);
          if (prevV !== v) {
            const prevY = prevV === 1 ? yHi : prevV === 0 ? yLo : yMid;
            ctx.lineTo(x, prevY);
          }
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    });

    // Decoded protocol pills track on canvas + summary strip
    const decoded = decodeActiveProtocol(signalsMap, tStart, tEnd);
    inst.lastDecoded = decoded;
    const decY = 6 + chNames.length * rowH;
    ctx.fillStyle = tokens.brass;
    ctx.fillText(decSel.value.toUpperCase(), 8, decY + rowH * 0.65);

    for (const d of decoded) {
      if (d.tEnd < tStart || d.tStart > tEnd) continue;
      const x1 = labelW + Math.max(0, (d.tStart - tStart) / span) * plotW;
      const x2 = labelW + Math.min(1, (d.tEnd - tStart) / span) * plotW;
      const bw = Math.max(18, x2 - x1);
      ctx.strokeStyle = d.ok ? tokens.brass : tokens.error;
      ctx.fillStyle = tokens.sky2;
      ctx.beginPath();
      ctx.roundRect(x1, decY + 2, bw, rowH - 5, 4);
      ctx.fill();
      ctx.stroke();
      if (bw > 24) {
        ctx.fillStyle = tokens.ink;
        ctx.fillText(d.label, x1 + 4, decY + rowH * 0.65, bw - 8);
      }
    }

    if ((decTick++ % 10) === 0) {
      const recent = decoded.slice(-10);
      if (recent.length && decSel.value === 'uart') {
        const txt = recent.map((d) => d.label.match(/^'(.)'/)?.[1] ?? '?').join('');
        decodedBar.innerHTML = `<span class="bi-dec-summary">${i18n.t('logic.decodedFrames')}: <b>"${txt}"</b> (${decoded.length})</span>`;
      } else if (recent.length) {
        decodedBar.innerHTML = recent.map((d) => `<span class="bi-dec-pill ${d.ok ? '' : 'is-err'}">${d.label}</span>`).join('');
      } else {
        decodedBar.innerHTML = `<span class="bq-muted">${formatStepEng(span, 's')}</span>`;
      }
    }
  }

  syncToolbar();

  return {
    el: root,
    renderFrame,
    exportVcd: buildVcdString,
    updateLanguage() {
      root.querySelector('[data-k="logic.decoder"]').textContent = i18n.t('logic.decoder');
      root.querySelector('[data-k="logic.baud"]').textContent = i18n.t('logic.baud');
      root.querySelector('[data-k="logic.sampleRate"]').textContent = i18n.t('logic.sampleRate');
      vcdBtn.querySelector('span').textContent = i18n.t('logic.exportVcd');
    },
    destroy() { root.remove(); },
  };
}
