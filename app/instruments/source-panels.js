/**
 * Live Function Generator (FGEN) and Power Supply (PSU for VDC / BAT) panels.
 * Controls circuit sources in real time via `app.session.setParam` and syncs doc params.
 */

import { formatEng, parseEng, formatReadout } from './units.js';
import { getThemeTokens, syncCanvasSize, strokeTrace, createKnob } from './render.js';

function getPartsByType(app, types) {
  const docParts = app?.history?.doc?.parts || [];
  const matches = docParts.filter((p) => types.includes(p.type));
  if (matches.length) return matches;
  // Also discover from topology if doc isn't synced
  const topoParts = app?.session?.topology?.parts || [];
  return topoParts
    .filter((id) => types.some((t) => id.toUpperCase().startsWith(t === 'FGEN' ? 'FG' : t)))
    .map((id) => ({ id, type: types[0], params: {} }));
}

function applyPartParam(app, partId, key, value) {
  app?.session?.setParam?.(partId, key, value);
  const doc = app?.history?.doc;
  const part = doc?.parts?.find((p) => p.id === partId);
  if (part) {
    part.params = part.params || {};
    part.params[key] = value;
  }
}

/**
 * Function Generator Panel (controls FGEN parts live).
 */
export function createFgenPanel(inst, ctxObj) {
  const { app, i18n } = ctxObj;
  const root = document.createElement('div');
  root.className = 'bi-fgen-panel';

  root.innerHTML = `
    <div class="bi-fgen-left">
      <div class="bi-row">
        <label class="bi-field-label" data-k="fgen.part">${i18n.t('fgen.part')}</label>
        <select class="bi-select bi-fgen-part"></select>
      </div>
      <div class="bi-seg bi-wave-seg" role="group" aria-label="${i18n.t('fgen.wave')}">
        <button type="button" class="bi-seg-btn" data-wave="sine">${i18n.t('fgen.sine')}</button>
        <button type="button" class="bi-seg-btn" data-wave="square">${i18n.t('fgen.square')}</button>
        <button type="button" class="bi-seg-btn" data-wave="triangle">${i18n.t('fgen.triangle')}</button>
        <button type="button" class="bi-seg-btn" data-wave="saw">${i18n.t('fgen.saw')}</button>
      </div>
      <div class="bi-fgen-preview-wrap">
        <canvas class="bi-fgen-canvas"></canvas>
      </div>
    </div>
    <div class="bi-fgen-knobs">
      <div class="bi-knobs-row bi-fgen-knob-grid"></div>
      <div class="bi-row bi-fgen-quick">
        <label class="bi-field-label" data-k="fgen.freq">${i18n.t('fgen.freq')}</label>
        <input type="text" class="bi-input bq-mono bq-num bi-fgen-f-input" value="1 kHz" />
        ${[100, 1000, 10000, 100000].map((f) => `<button type="button" class="bi-btn bi-f-preset bq-mono" data-f="${f}">${formatEng(f, 'Hz', 2)}</button>`).join('')}
      </div>
    </div>
  `;

  const partSel = root.querySelector('.bi-fgen-part');
  const knobGrid = root.querySelector('.bi-fgen-knob-grid');
  const fInput = root.querySelector('.bi-fgen-f-input');
  const canvas = root.querySelector('.bi-fgen-canvas');
  const previewWrap = root.querySelector('.bi-fgen-preview-wrap');

  let curPartId = inst.target?.part || 'FG1';
  const curParams = { wave: 'sine', f: 1000, amp: 4, offset: 0, duty: 0.5 };

  function loadPartParams() {
    const parts = getPartsByType(app, ['FGEN']);
    partSel.innerHTML = '';
    if (!parts.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = i18n.t('fgen.noParts');
      partSel.appendChild(opt);
      return;
    }
    for (const p of parts) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.id;
      partSel.appendChild(opt);
    }
    const chosen = parts.find((p) => p.id === curPartId) || parts[0];
    curPartId = chosen.id;
    partSel.value = curPartId;
    Object.assign(curParams, {
      wave: chosen.params?.wave || 'sine',
      f: Number(chosen.params?.f ?? 1000),
      amp: Number(chosen.params?.amp ?? 4),
      offset: Number(chosen.params?.offset ?? 0),
      duty: Number(chosen.params?.duty ?? 0.5),
    });
  }

  const freqKnob = createKnob({
    label: i18n.t('fgen.freq'),
    value: curParams.f,
    min: 1,
    max: 1e6,
    log: true,
    unit: 'Hz',
    size: 46,
    onChange(v) {
      curParams.f = v;
      fInput.value = formatEng(v, 'Hz', 3);
      if (curPartId) applyPartParam(app, curPartId, 'f', v);
    },
  });

  const ampKnob = createKnob({
    label: i18n.t('fgen.amp'),
    value: curParams.amp,
    min: 0,
    max: 24,
    step: 0.1,
    unit: 'V',
    size: 46,
    onChange(v) {
      curParams.amp = v;
      if (curPartId) applyPartParam(app, curPartId, 'amp', v);
    },
  });

  const offKnob = createKnob({
    label: i18n.t('fgen.offset'),
    value: curParams.offset,
    min: -12,
    max: 12,
    step: 0.1,
    unit: 'V',
    size: 46,
    onChange(v) {
      curParams.offset = v;
      if (curPartId) applyPartParam(app, curPartId, 'offset', v);
    },
  });

  const dutyKnob = createKnob({
    label: i18n.t('fgen.duty'),
    value: curParams.duty,
    min: 0.05,
    max: 0.95,
    step: 0.01,
    size: 46,
    formatValue: (v) => `${Math.round(v * 100)} %`,
    onChange(v) {
      curParams.duty = v;
      if (curPartId) applyPartParam(app, curPartId, 'duty', v);
    },
  });

  knobGrid.append(freqKnob.el, ampKnob.el, offKnob.el, dutyKnob.el);

  function syncControls() {
    root.querySelectorAll('[data-wave]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.wave === curParams.wave);
    });
    freqKnob.setValue(curParams.f);
    ampKnob.setValue(curParams.amp);
    offKnob.setValue(curParams.offset);
    dutyKnob.setValue(curParams.duty);
    fInput.value = formatEng(curParams.f, 'Hz', 3);
  }

  root.querySelectorAll('[data-wave]').forEach((b) => {
    b.addEventListener('click', () => {
      curParams.wave = b.dataset.wave;
      syncControls();
      if (curPartId) applyPartParam(app, curPartId, 'wave', curParams.wave);
    });
  });

  partSel.addEventListener('change', () => {
    curPartId = partSel.value;
    loadPartParams();
    syncControls();
  });

  fInput.addEventListener('change', () => {
    const parsed = parseEng(fInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      curParams.f = parsed;
      syncControls();
      if (curPartId) applyPartParam(app, curPartId, 'f', parsed);
    }
  });

  root.querySelectorAll('.bi-f-preset').forEach((b) => {
    b.addEventListener('click', () => {
      curParams.f = Number(b.dataset.f);
      syncControls();
      if (curPartId) applyPartParam(app, curPartId, 'f', curParams.f);
    });
  });

  function renderFrame() {
    const rect = previewWrap.getBoundingClientRect();
    const { w, h, ctx } = syncCanvasSize(canvas, Math.max(180, rect.width || 220), Math.max(58, rect.height || 66));
    if (!ctx) return;
    const tokens = getThemeTokens();
    ctx.fillStyle = tokens.sky0;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = tokens.line;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

    const N = 160;
    const xs = new Float32Array(N);
    const ys = new Float32Array(N);
    const scaleY = (h * 0.42) / Math.max(1, Math.abs(curParams.amp) + Math.abs(curParams.offset));
    for (let i = 0; i < N; i++) {
      const u = (i / (N - 1)) * 2;
      const ph = u % 1;
      let val = 0;
      if (curParams.wave === 'sine') val = Math.sin(2 * Math.PI * ph);
      else if (curParams.wave === 'square') val = ph < curParams.duty ? 1 : -1;
      else if (curParams.wave === 'triangle') val = ph < curParams.duty ? -1 + (2 * ph) / curParams.duty : 1 - (2 * (ph - curParams.duty)) / (1 - curParams.duty);
      else val = -1 + 2 * ph;
      const v = curParams.offset + curParams.amp * val;
      xs[i] = (i / (N - 1)) * w;
      ys[i] = h * 0.5 - v * scaleY;
    }
    strokeTrace(ctx, xs, ys, N, tokens.ch2, tokens.day, 1.7);
  }

  loadPartParams();
  syncControls();

  return {
    el: root,
    renderFrame,
    refreshTargets: () => { loadPartParams(); syncControls(); },
    updateLanguage() {
      root.querySelector('[data-k="fgen.part"]').textContent = i18n.t('fgen.part');
      root.querySelector('[data-k="fgen.freq"]').textContent = i18n.t('fgen.freq');
      ['sine', 'square', 'triangle', 'saw'].forEach((w) => {
        root.querySelector(`[data-wave="${w}"]`).textContent = i18n.t(`fgen.${w}`);
      });
      freqKnob.setLabel(i18n.t('fgen.freq'));
      ampKnob.setLabel(i18n.t('fgen.amp'));
      offKnob.setLabel(i18n.t('fgen.offset'));
      dutyKnob.setLabel(i18n.t('fgen.duty'));
    },
    destroy() { root.remove(); },
  };
}

/**
 * Power Supply (PSU) Panel controlling VDC and BAT parts live via `session.setParam`.
 */
export function createPsuPanel(inst, ctxObj) {
  const { app, i18n } = ctxObj;
  const root = document.createElement('div');
  root.className = 'bi-psu-panel';

  const channelsMap = new Map();

  function rebuildRails() {
    const parts = getPartsByType(app, ['VDC', 'BAT']);
    root.innerHTML = '';
    channelsMap.clear();

    if (!parts.length) {
      root.innerHTML = `<div class="bi-empty-inline bq-muted">${i18n.t('psu.noParts')}</div>`;
      return;
    }

    for (const part of parts) {
      const card = document.createElement('div');
      card.className = 'bi-psu-rail';
      const setV = Number(part.params?.V ?? (part.type === 'BAT' ? 9 : 5));
      let enabled = true;
      let savedV = setV;

      card.innerHTML = `
        <div class="bi-psu-head">
          <span class="bi-psu-id bq-mono">${part.id} <small>${part.type}</small></span>
          <button type="button" class="bi-btn bi-psu-toggle is-active">${i18n.t('psu.on')}</button>
        </div>
        <div class="bi-psu-body">
          <div class="bi-psu-knob-slot"></div>
          <div class="bi-psu-meters bq-mono bq-num">
            <div><span>${i18n.t('psu.voltage')}:</span> <b class="bi-psu-v">${formatEng(setV, 'V', 3)}</b></div>
            <div><span>${i18n.t('psu.current')}:</span> <b class="bi-psu-i">0.00 mA</b></div>
            <div><span>${i18n.t('psu.power')}:</span> <b class="bi-psu-p">0.00 mW</b></div>
          </div>
        </div>
        <div class="bi-psu-presets">
          ${[3.3, 5, 9, 12].map((pv) => `<button type="button" class="bi-btn bi-psu-pre bq-mono" data-v="${pv}">${pv} V</button>`).join('')}
        </div>
      `;

      const vKnob = createKnob({
        label: i18n.t('psu.voltage'),
        value: setV,
        min: part.type === 'BAT' ? 0 : -30,
        max: 30,
        step: 0.1,
        unit: 'V',
        size: 48,
        onChange(v) {
          savedV = v;
          if (enabled) applyPartParam(app, part.id, 'V', v);
        },
      });
      card.querySelector('.bi-psu-knob-slot').appendChild(vKnob.el);

      const toggleBtn = card.querySelector('.bi-psu-toggle');
      toggleBtn.addEventListener('click', () => {
        enabled = !enabled;
        toggleBtn.classList.toggle('is-active', enabled);
        toggleBtn.textContent = enabled ? i18n.t('psu.on') : i18n.t('psu.off');
        applyPartParam(app, part.id, 'V', enabled ? savedV : 0);
      });

      card.querySelectorAll('.bi-psu-pre').forEach((b) => {
        b.addEventListener('click', () => {
          const pv = Number(b.dataset.v);
          savedV = pv;
          vKnob.setValue(pv);
          if (enabled) applyPartParam(app, part.id, 'V', pv);
        });
      });

      root.appendChild(card);
      channelsMap.set(part.id, {
        part,
        vEl: card.querySelector('.bi-psu-v'),
        iEl: card.querySelector('.bi-psu-i'),
        pEl: card.querySelector('.bi-psu-p'),
        getEnabled: () => enabled,
        getSavedV: () => savedV,
        vKnob,
      });
    }
  }

  function renderFrame() {
    const frame = app?.session?.frame;
    const topo = app?.session?.topology;
    if (!frame || !topo) return;

    for (const [id, info] of channelsMap.entries()) {
      const pIdx = topo.parts?.indexOf(id) ?? -1;
      const pinIdx = topo.pins?.findIndex(([pid, pin]) => pid === id && pin === 'p') ?? -1;
      const cur = pinIdx >= 0 && frame.pinI ? -frame.pinI[pinIdx] : 0;
      const pwr = pIdx >= 0 && frame.p ? Math.abs(frame.p[pIdx]) : Math.abs(info.getSavedV() * cur);
      const dispV = info.getEnabled() ? Number(info.part.params?.V ?? info.getSavedV()) : 0;
      const fsV = Math.max(1, Math.abs(dispV));
      info.vEl.textContent = formatReadout(dispV, 'V', { sig: 3, fullScale: fsV });
      info.iEl.textContent = formatReadout(cur, 'A', { sig: 3, fullScale: 1 });
      info.pEl.textContent = formatReadout(pwr, 'W', { sig: 3, fullScale: 1 });
    }
  }

  rebuildRails();

  return {
    el: root,
    renderFrame,
    refreshTargets: rebuildRails,
    updateLanguage() { rebuildRails(); },
    destroy() { root.remove(); },
  };
}
