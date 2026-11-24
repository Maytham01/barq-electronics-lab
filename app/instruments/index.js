/**
 * BARQ Instruments Module (A08) — Public entry point (CONTRACT §9).
 * Named export `mount(el, app) -> api` (no default export per CONTRACT §7).
 */

import { createI18nAdapter } from './strings.js';
import { TimeSeriesBuffer, measureWaveform, DmmTracker } from './dsp.js';
import {
  createProbeStore,
  normalizeTarget,
  measureResistanceOnCopy,
} from './probes.js';
import { createScopeLens, createDmmLens, flyLensToDeck } from './lenses.js';
import { createDeck } from './deck.js';

function createDefaultState(kind, target, ui = {}) {
  if (kind === 'scope') {
    const ch0Net = target.net || 'VIN';
    const ch1Net = target.netB || 'VOUT';
    return {
      timePerDiv: ui.timePerDiv ?? 500e-6,
      viewMode: ui.viewMode ?? 'yt',
      fftWindow: ui.fftWindow ?? 'hann',
      roll: Boolean(ui.roll),
      phosphor: ui.phosphor ?? 0.72,
      math: { enabled: Boolean(ui.mathEnabled), op: 'A-B' },
      trigger: {
        source: ui.trigSrc ?? 0,
        slope: ui.trigSlope ?? 'rise',
        level: ui.trigLevel ?? 0,
        mode: ui.trigMode ?? 'auto',
        holdoff: ui.trigHoldoff ?? 0,
      },
      cursors: { mode: ui.cursorMode ?? 'off', x1: 0.25, x2: 0.75, y1: 0.25, y2: 0.75 },
      singleArmed: true,
      singleFrozen: null,
      channels: [
        { enabled: true, net: ch0Net, voltsPerDiv: ui.vdiv0 ?? 2, offset: ui.off0 ?? 0, coupling: 'DC' },
        { enabled: Boolean(ui.ch1Enabled ?? (target.netB != null)), net: ch1Net, voltsPerDiv: ui.vdiv1 ?? 2, offset: ui.off1 ?? 0, coupling: 'DC' },
        { enabled: false, net: 'VCC', voltsPerDiv: 2, offset: 0, coupling: 'DC' },
        { enabled: false, net: '0', voltsPerDiv: 2, offset: 0, coupling: 'DC' },
      ],
    };
  }
  if (kind === 'dmm') {
    return {
      mode: ui.mode || (target.part ? 'idc' : 'vdc'),
      manualRange: ui.manualRange || 'auto',
    };
  }
  if (kind === 'bode') {
    return { inNet: target.netB || 'VIN', outNet: target.net || 'VOUT' };
  }
  if (kind === 'logic') {
    return { decoder: ui.decoder || 'uart', span: ui.span || 0.002 };
  }
  return { ...ui };
}

function serializeUi(inst) {
  const base = { ...inst.ui, mode: inst.mode };
  if (inst.kind === 'scope') {
    base.timePerDiv = inst.state.timePerDiv;
    base.viewMode = inst.state.viewMode;
    base.fftWindow = inst.state.fftWindow;
    base.roll = inst.state.roll;
    base.phosphor = inst.state.phosphor;
    base.vdiv0 = inst.state.channels[0].voltsPerDiv;
    base.off0 = inst.state.channels[0].offset;
    base.vdiv1 = inst.state.channels[1].voltsPerDiv;
    base.ch1Enabled = inst.state.channels[1].enabled;
    base.trigLevel = inst.state.trigger.level;
    base.trigSlope = inst.state.trigger.slope;
    base.trigMode = inst.state.trigger.mode;
  } else if (inst.kind === 'dmm') {
    base.dmmMode = inst.state.mode;
    base.manualRange = inst.state.manualRange;
  } else if (inst.kind === 'logic') {
    base.decoder = inst.state.decoder;
    base.span = inst.state.span;
  }
  return base;
}

export function mount(el, app = {}) {
  const i18n = createI18nAdapter(app);
  const probeStore = createProbeStore(app);
  const hasDom = typeof document !== 'undefined' && el;

  const deckEl = hasDom ? el : null;
  let lensesEl = null;
  if (typeof document !== 'undefined') {
    lensesEl = app.lensesEl || document.getElementById('barq-lenses') || null;
  }

  const instances = new Map(); // id -> inst
  const lensViews = new Map(); // id -> lens controller
  let nextSeq = 1;
  let rafId = 0;
  let destroyed = false;
  const cleanups = [];

  function allocId(kind) {
    const prefix = kind === 'scope' ? 'OSC' : kind === 'dmm' ? 'DMM' : kind.toUpperCase();
    let id = `${prefix}${nextSeq++}`;
    while (instances.has(id)) id = `${prefix}${nextSeq++}`;
    return id;
  }

  function getAvailableNets() {
    const topoNets = app?.session?.topology?.nets || [];
    if (topoNets.length) return topoNets;
    if (app?.history?.doc && app?.model?.connectivity) {
      try {
        return app.model.connectivity(app.history.doc).nets.map((n) => n.id);
      } catch {
        // ignore
      }
    }
    return ['0', 'VIN', 'VOUT', 'VCC'];
  }

  function getAvailableParts() {
    return app?.history?.doc?.parts || [];
  }

  const deck = deckEl
    ? createDeck(deckEl, {
        app,
        i18n,
        getAvailableNets,
        getAvailableParts,
        onOpenKind(kind) {
          const nets = getAvailableNets();
          const defaultNet = nets.find((n) => n !== '0') || 'VIN';
          const defaultNetB = nets.find((n) => n !== '0' && n !== defaultNet) || 'VOUT';
          const target = kind === 'bode'
            ? { net: defaultNetB, netB: defaultNet }
            : kind === 'scope'
              ? { net: defaultNet, netB: defaultNetB }
              : { net: defaultNet };
          open(kind, target, { mode: 'deck' });
        },
        onCloseInst: (id) => close(id),
        onUnpinInst: (id) => unpin(id),
        onTargetChange(nextTarget, inst) {
          if (!inst) return;
          inst.target = normalizeTarget(nextTarget);
          subscribeInstance(inst);
          persistInst(inst);
        },
        onStateChange(inst) {
          if (!inst) return;
          if (inst.kind === 'scope') {
            const key = inst.state.channels.map((c) => `${c.enabled ? 1 : 0}:${c.net}`).join('|');
            if (inst._subKey !== key) {
              inst._subKey = key;
              subscribeInstance(inst);
            }
          } else if (inst.kind === 'dmm') {
            const key = `${inst.state.mode}:${inst.target?.net || ''}:${inst.target?.netB || ''}:${inst.target?.part || ''}`;
            if (inst._subKey !== key) {
              inst._subKey = key;
              subscribeInstance(inst);
            }
          }
          persistInst(inst);
        },
      })
    : null;

  function persistInst(inst) {
    if (!inst.persist) return;
    probeStore.upsert({
      id: inst.id,
      kind: inst.kind,
      target: normalizeTarget(inst.target),
      ui: serializeUi(inst),
    });
  }

  function clearSubscriptions(inst) {
    for (const sub of inst.subs) {
      try { sub.off?.(); } catch { /* ignore */ }
    }
    inst.subs.length = 0;
  }

  function subscribeInstance(inst) {
    clearSubscriptions(inst);
    const session = app?.session;
    if (!session?.subscribe) return;

    if (inst.kind === 'scope') {
      inst._subKey = inst.state.channels.map((c) => `${c.enabled ? 1 : 0}:${c.net}`).join('|');
      inst.state.channels.forEach((ch, idx) => {
        if (!ch.enabled || !ch.net) return;
        const sub = session.subscribe({ kind: 'v', net: ch.net }, { maxRate: 60 });
        sub.on(({ t, y }) => {
          inst.buffers[idx].push(t, y);
        });
        inst.subs.push(sub);
      });
    } else if (inst.kind === 'dmm') {
      inst._subKey = `${inst.state.mode}:${inst.target?.net || ''}:${inst.target?.netB || ''}:${inst.target?.part || ''}`;
      const m = inst.state.mode;
      const spec = (m === 'idc' || m === 'iac')
        ? { kind: 'i', part: inst.target?.part || 'AM1', pin: inst.target?.pin || 'a' }
        : inst.target?.netB && inst.target.netB !== '0'
          ? { kind: 'vd', net: inst.target?.net || 'VOUT', netB: inst.target.netB }
          : { kind: 'v', net: inst.target?.net || 'VOUT' };
      const sub = session.subscribe(spec, { maxRate: 30 });
      sub.on(({ t, y }) => {
        inst.buffers[0].push(t, y);
        updateDmmFromBuffer(inst);
      });
      inst.subs.push(sub);
    } else if (inst.kind === 'logic') {
      const topoNets = app?.session?.topology?.nets || [];
      const digCandidates = topoNets.filter((n) =>
        ['CLK', 'UART_TX', 'I2C_SCL', 'I2C_SDA', 'SPI_CS', 'SPI_SCK', 'SPI_MOSI', 'SPI_MISO'].includes(n)
        || n.startsWith('D') || n.startsWith('Q') || n.startsWith('CLK')
      );
      const chans = inst.target?.channels?.length
        ? inst.target.channels.map((c) => c.net || c)
        : (digCandidates.length ? digCandidates.slice(0, 8) : ['CLK', 'UART_TX', 'I2C_SCL', 'I2C_SDA']);
      inst.logicChannels = chans;
      for (const net of chans) {
        if (!inst.logicBuffers.has(net)) inst.logicBuffers.set(net, new TimeSeriesBuffer(4096));
        const sub = session.subscribe({ kind: 'd', net }, { maxRate: 60 });
        sub.on(({ t, y }) => {
          inst.logicBuffers.get(net)?.push(t, y);
        });
        inst.subs.push(sub);
      }
    }
  }

  function updateDmmFromBuffer(inst) {
    const mode = inst.state.mode;
    if (mode === 'res' || mode === 'diode') return;
    const { t, y } = inst.buffers[0].toArrays();
    if (!y.length) return;
    const unit = mode.startsWith('i') ? 'A' : 'V';
    const meas = measureWaveform(t, y);
    let val;
    if (mode === 'vdc' || mode === 'idc') val = meas.vavg;
    else val = meas.vacRms > 1e-6 ? meas.vacRms : meas.vrms;
    inst.lastReading = inst.tracker.update(val, unit);
  }

  function updateDmmFromFrame(inst, frame) {
    if (!frame || inst.state.mode === 'res' || inst.state.mode === 'diode') return;
    const topo = app?.session?.topology;
    if (!topo) return;
    if (inst.state.mode === 'vdc') {
      const idx = topo.nets?.indexOf(inst.target?.net || 'VOUT') ?? -1;
      const idxB = inst.target?.netB && inst.target.netB !== '0' ? topo.nets?.indexOf(inst.target.netB) : -1;
      if (idx >= 0 && frame.v) {
        const val = frame.v[idx] - (idxB >= 0 ? frame.v[idxB] : 0);
        inst.lastReading = inst.tracker.update(val, 'V');
      }
    } else if (inst.state.mode === 'idc' && inst.target?.part) {
      const pIdx = topo.pins?.findIndex(([pid, pin]) => pid === inst.target.part && (!inst.target.pin || pin === inst.target.pin)) ?? -1;
      if (pIdx >= 0 && frame.pinI) {
        inst.lastReading = inst.tracker.update(frame.pinI[pIdx], 'A');
      }
    }
  }

  function attachLensView(inst) {
    if (!lensesEl || (inst.kind !== 'scope' && inst.kind !== 'dmm')) return;
    if (lensViews.has(inst.id)) return;

    const common = {
      app,
      lensesEl,
      i18n,
      onPin: (elToFly) => pin(inst.id, elToFly),
      onClose: () => close(inst.id),
      onTargetChange(nextTarget) {
        inst.target = normalizeTarget(nextTarget);
        if (inst.kind === 'scope') inst.state.channels[0].net = inst.target.net || 'VIN';
        subscribeInstance(inst);
        persistInst(inst);
      },
      onStateChange: () => persistInst(inst),
    };

    const view = inst.kind === 'dmm' ? createDmmLens(inst, common) : createScopeLens(inst, common);
    lensesEl.appendChild(view.el);
    lensViews.set(inst.id, view);
  }

  function attachDeckView(inst) {
    if (!deck) return;
    deck.addInstrument(inst);
  }

  function open(kind, target = {}, opts = {}) {
    const normKind = String(kind || 'scope').toLowerCase();
    const normTarget = normalizeTarget(target);
    const id = opts.id || allocId(normKind);

    if (instances.has(id)) {
      const ex = instances.get(id);
      if (opts.mode === 'deck') pin(id);
      else deck?.focusInstrument(id);
      return id;
    }

    const defaultMode = (normKind === 'scope' || normKind === 'dmm') && lensesEl ? 'lens' : 'deck';
    const mode = opts.mode || opts.ui?.mode || defaultMode;
    const ui = { ...(opts.ui || {}), mode };

    const inst = {
      id,
      kind: normKind,
      target: normTarget,
      mode,
      ui,
      persist: opts.persist !== false,
      state: createDefaultState(normKind, normTarget, ui),
      buffers: [
        new TimeSeriesBuffer(8192),
        new TimeSeriesBuffer(8192),
        new TimeSeriesBuffer(8192),
        new TimeSeriesBuffer(8192),
      ],
      logicChannels: [],
      logicBuffers: new Map(),
      tracker: new DmmTracker(),
      lastReading: null,
      lastMeas: null,
      lastBode: null,
      lastCurves: null,
      lastDecoded: [],
      lastVcd: '',
      subs: [],
    };

    instances.set(id, inst);
    subscribeInstance(inst);

    if (mode === 'lens' && lensesEl) {
      attachLensView(inst);
    } else {
      inst.mode = 'deck';
      attachDeckView(inst);
    }

    persistInst(inst);
    app?.bus?.emit?.('probe:attach', { id, kind: normKind, target: normTarget });
    return id;
  }

  function close(id) {
    const inst = instances.get(id);
    if (!inst) return false;
    clearSubscriptions(inst);
    lensViews.get(id)?.destroy?.();
    lensViews.delete(id);
    deck?.removeInstrument(id);
    instances.delete(id);
    probeStore.remove(id);
    app?.bus?.emit?.('probe:detach', { id });
    return true;
  }

  function pin(id, sourceEl = null) {
    const inst = instances.get(id);
    if (!inst) return false;
    const lens = lensViews.get(id);
    const flyEl = sourceEl || lens?.discEl;

    const land = () => {
      lens?.destroy?.();
      lensViews.delete(id);
      inst.mode = 'deck';
      inst.ui.mode = 'deck';
      attachDeckView(inst);
      deck?.focusInstrument(id);
      persistInst(inst);
    };

    if (flyEl && deckEl) {
      if (lens?.el) lens.el.style.visibility = 'hidden';
      flyLensToDeck(flyEl, deckEl, land);
    } else {
      land();
    }
    return true;
  }

  function unpin(id) {
    const inst = instances.get(id);
    if (!inst || (inst.kind !== 'scope' && inst.kind !== 'dmm') || !lensesEl) return false;
    deck?.removeInstrument(id);
    inst.mode = 'lens';
    inst.ui.mode = 'lens';
    attachLensView(inst);
    persistInst(inst);
    return true;
  }

  function list() {
    return [...instances.values()].map((inst) => ({
      id: inst.id,
      kind: inst.kind,
      mode: inst.mode,
      target: normalizeTarget(inst.target),
      ui: serializeUi(inst),
    }));
  }

  function measure(id) {
    const inst = instances.get(id);
    if (!inst) return null;

    if (inst.kind === 'scope') {
      const chMeas = inst.state.channels.map((ch, idx) => {
        if (!ch.enabled) return null;
        const arr = inst.buffers[idx].toArrays();
        return arr.t.length >= 2 ? measureWaveform(arr.t, arr.y) : null;
      });
      const primary = chMeas[0] || chMeas.find(Boolean) || inst.lastMeas || measureWaveform([], []);
      return {
        vpp: primary.vpp,
        vrms: primary.vrms,
        vavg: primary.vavg,
        vacRms: primary.vacRms,
        freq: primary.freq,
        period: primary.period,
        duty: primary.duty,
        dutyPct: primary.dutyPct,
        rise: primary.rise,
        fall: primary.fall,
        vmin: primary.vmin,
        vmax: primary.vmax,
        channels: chMeas,
      };
    }

    if (inst.kind === 'dmm') {
      updateDmmFromBuffer(inst);
      const r = inst.lastReading || { value: NaN, unit: inst.state.mode === 'res' ? 'Ω' : 'V' };
      return {
        value: r.value,
        unit: r.unit,
        mode: inst.state.mode,
        min: r.min,
        max: r.max,
        avg: r.avg,
        hold: inst.tracker.hold,
        formatted: r.formatted,
      };
    }

    if (inst.kind === 'bode') return inst.lastBode;
    if (inst.kind === 'logic') return { channels: inst.logicChannels, decoded: inst.lastDecoded, vcd: inst.lastVcd };
    if (inst.kind === 'curve') return { curves: inst.lastCurves };
    if (inst.kind === 'fgen' || inst.kind === 'psu') {
      const p = app?.history?.doc?.parts?.find((pt) => pt.id === inst.target?.part);
      return { partId: p?.id || inst.target?.part, params: p?.params || {} };
    }
    return null;
  }

  function restoreFromProbes(probes = []) {
    const targetIds = new Set(probes.map((p) => p.id));
    for (const id of [...instances.keys()]) {
      if (!targetIds.has(id)) close(id);
    }
    for (const p of probes) {
      if (!instances.has(p.id)) {
        open(p.kind, p.target, { id: p.id, mode: p.ui?.mode, ui: p.ui, persist: false });
      }
    }
  }

  // Event wiring
  if (app?.bus?.on) {
    cleanups.push(app.bus.on('view:changed', () => {
      for (const lv of lensViews.values()) lv.updatePosition();
    }));
    cleanups.push(app.bus.on('sim:frame', (frame) => {
      for (const inst of instances.values()) {
        if (inst.kind === 'dmm' && inst.buffers[0].count === 0) {
          updateDmmFromFrame(inst, frame);
        }
      }
    }));
    cleanups.push(app.bus.on('sim:topology', () => {
      for (const inst of instances.values()) subscribeInstance(inst);
      deck?.refreshAll();
    }));
    cleanups.push(app.bus.on('doc:loaded', ({ doc }) => {
      restoreFromProbes(doc?.probes || []);
      deck?.refreshAll();
    }));
    cleanups.push(app.bus.on('doc:changed', ({ doc }) => {
      if (!probeStore.isInternal && Array.isArray(doc?.probes)) {
        // Keep lenses aligned if parts moved
        for (const lv of lensViews.values()) lv.updatePosition();
      }
    }));
    cleanups.push(app.bus.on('theme:changed', () => {
      deck?.renderFrame();
      for (const lv of lensViews.values()) lv.renderFrame();
    }));
  }

  if (app?.store?.sub) {
    cleanups.push(app.store.sub('view', () => {
      for (const lv of lensViews.values()) lv.updatePosition();
    }));
    cleanups.push(app.store.sub('theme', () => {
      deck?.renderFrame();
      for (const lv of lensViews.values()) lv.renderFrame();
    }));
  }

  cleanups.push(i18n.onChange(() => {
    for (const lv of lensViews.values()) lv.updateLanguage?.();
    deck?.updateLanguage();
  }));

  // Stage click-to-probe when `store.tool === 'probe:<kind>'`
  if (lensesEl?.parentElement) {
    const stage = lensesEl.parentElement;
    const onStageDown = (e) => {
      const tool = app?.store?.get?.('tool') || '';
      if (!String(tool).startsWith('probe:')) return;
      const kind = String(tool).slice(6) || 'scope';
      const rect = lensesEl.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = app?.editor?.hitTest?.(sx, sy);
      if (hit && hit.kind !== 'empty') {
        open(kind, {
          net: hit.net,
          part: hit.kind === 'part' ? hit.id : undefined,
          pin: hit.pin,
          world: hit.world,
        });
      }
    };
    stage.addEventListener('pointerdown', onStageDown);
    cleanups.push(() => stage.removeEventListener('pointerdown', onStageDown));
  }

  // Register bilingual commands (CONTRACT §7)
  if (app?.commands?.register) {
    const cmds = [
      { id: 'instruments.scope', title: { ar: i18n.t('cmd.openScope'), en: 'Instruments: Open Oscilloscope' }, run: () => open('scope', { net: getAvailableNets().find((n) => n !== '0') || 'VIN' }) },
      { id: 'instruments.dmm', title: { ar: i18n.t('cmd.openDmm'), en: 'Instruments: Open Multimeter' }, run: () => open('dmm', { net: getAvailableNets().find((n) => n !== '0') || 'VOUT' }) },
      { id: 'instruments.fgen', title: { ar: i18n.t('cmd.openFgen'), en: 'Instruments: Open Function Generator' }, run: () => open('fgen', {}, { mode: 'deck' }) },
      { id: 'instruments.psu', title: { ar: i18n.t('cmd.openPsu'), en: 'Instruments: Open Power Supply' }, run: () => open('psu', {}, { mode: 'deck' }) },
      { id: 'instruments.bode', title: { ar: i18n.t('cmd.openBode'), en: 'Instruments: Open Bode Plotter' }, run: () => open('bode', { net: 'VOUT', netB: 'VIN' }, { mode: 'deck' }) },
      { id: 'instruments.logic', title: { ar: i18n.t('cmd.openLogic'), en: 'Instruments: Open Logic Analyzer' }, run: () => open('logic', {}, { mode: 'deck' }) },
      { id: 'instruments.curve', title: { ar: i18n.t('cmd.openCurve'), en: 'Instruments: Open I–V Tracer' }, run: () => open('curve', {}, { mode: 'deck' }) },
    ];
    for (const c of cmds) {
      try { app.commands.register(c); } catch { /* ignore duplicate */ }
    }
  }

  // Restore any probes already present on mounted doc
  const initialProbes = app?.history?.doc?.probes;
  if (Array.isArray(initialProbes) && initialProbes.length) {
    restoreFromProbes(initialProbes);
  }

  // 60 fps animation loop
  if (hasDom && typeof requestAnimationFrame !== 'undefined') {
    const tick = () => {
      if (destroyed) return;
      for (const lv of lensViews.values()) lv.renderFrame();
      deck?.renderFrame();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  return {
    open,
    close,
    list,
    measure,
    pin,
    unpin,
    measureResistance: (target) => measureResistanceOnCopy(app, target),
    unmount() {
      destroyed = true;
      if (rafId && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(rafId);
      for (const off of cleanups) {
        try { off(); } catch { /* ignore */ }
      }
      for (const id of [...instances.keys()]) {
        const inst = instances.get(id);
        clearSubscriptions(inst);
        lensViews.get(id)?.destroy?.();
      }
      lensViews.clear();
      instances.clear();
      deck?.destroy?.();
    },
  };
}
