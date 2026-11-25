/**
 * Event-driven 4-state digital logic simulator (CONTRACT §8.3).
 * Pure ES module; runs in Node 22 and Web Workers with zero DOM/external deps.
 */
import { ZERO, ONE, X, Z, parseLogic, resolveDrivers } from './values.js';
import { EventQueue } from './queue.js';
import { parts as defaultParts, PIN_SPECS } from './parts.js';
import { VcdRecorder } from './vcd.js';

const DEFAULT_TPD = 10e-9;
const DEFAULT_MAX_DELTA = 100000;
const EXTRA_INPUT_LETTERS = ['c', 'd', 'e', 'f', 'g', 'h'];

/**
 * Create a 4-state event-driven digital simulation instance.
 * @param {{ signals?: string[], gates?: Array<object> }} digitalNetlist
 * @param {{ parts?: Record<string, object>, maxDeltaCycles?: number, recordVcd?: boolean }} [options]
 */
export function createDigital(digitalNetlist = {}, options = {}) {
  const partRegistry = options.parts || defaultParts;
  const maxDeltaCycles = options.maxDeltaCycles ?? DEFAULT_MAX_DELTA;
  const recordVcd = options.recordVcd !== false;

  const signalOrder = [];
  const signalMap = new Map();
  const signalsObj = Object.create(null);

  function ensureSignal(name) {
    let id = signalMap.get(name);
    if (id !== undefined) return id;
    id = signalOrder.length;
    signalOrder.push(name);
    signalMap.set(name, id);
    signalsObj[name] = Z;
    return id;
  }

  const rawSignals = Array.isArray(digitalNetlist.signals) ? digitalNetlist.signals : [];
  for (let i = 0; i < rawSignals.length; i++) {
    ensureSignal(rawSignals[i]);
  }

  const rawGates = Array.isArray(digitalNetlist.gates) ? digitalNetlist.gates : [];
  const gateContexts = new Array(rawGates.length);
  const gateById = new Map();

  // Temporary adjacency builders
  const driverSigList = [];
  const driverInitList = [];
  const driverGateList = [];
  const sigDriversBuild = [];
  const sigFanoutBuild = [];

  function ensureBuildSlots(sigId) {
    while (sigDriversBuild.length <= sigId) {
      sigDriversBuild.push([]);
      sigFanoutBuild.push([]);
    }
  }
  ensureBuildSlots(Math.max(0, signalOrder.length - 1));

  for (let gIdx = 0; gIdx < rawGates.length; gIdx++) {
    const g = rawGates[gIdx];
    const type = g.type === 'SR' ? 'SRLATCH' : g.type;
    const behaviour = partRegistry[type];
    if (!behaviour) {
      throw new Error(`Unknown digital part type: ${g.type}`);
    }
    const spec = PIN_SPECS[type] || { inputs: [], outputs: [] };
    const params = { ...(g.params || {}) };

    let inNames;
    let outNames;
    let totalInSlots;

    if (g.pins && typeof g.pins === 'object') {
      if (spec.variadicInputs) {
        let count = Math.max(2, Math.min(8, Number(params.inputs || 2)));
        for (let k = 0; k < EXTRA_INPUT_LETTERS.length; k++) {
          if (g.pins[EXTRA_INPUT_LETTERS[k]] !== undefined) {
            count = Math.max(count, k + 3);
          }
        }
        totalInSlots = count;
        inNames = new Array(count);
        inNames[0] = g.pins.a ?? null;
        inNames[1] = g.pins.b ?? null;
        for (let k = 2; k < count; k++) {
          inNames[k] = g.pins[EXTRA_INPUT_LETTERS[k - 2]] ?? null;
        }
      } else {
        const req = spec.inputs || [];
        const opt = spec.optionalInputs || [];
        totalInSlots = req.length + opt.length;
        inNames = new Array(totalInSlots);
        for (let i = 0; i < req.length; i++) inNames[i] = g.pins[req[i]] ?? null;
        for (let i = 0; i < opt.length; i++) inNames[req.length + i] = g.pins[opt[i]] ?? null;
      }
      const outs = spec.outputs || [];
      outNames = outs.map((p) => g.pins[p] ?? null);
    } else {
      const givenIn = Array.isArray(g.inputs) ? g.inputs : [];
      const opt = spec.optionalInputs || [];
      const minTotal = spec.variadicInputs ? givenIn.length : (spec.inputs?.length || 0) + opt.length;
      totalInSlots = Math.max(givenIn.length, minTotal);
      inNames = new Array(totalInSlots);
      for (let i = 0; i < totalInSlots; i++) {
        inNames[i] = i < givenIn.length ? (givenIn[i] ?? null) : null;
      }
      const givenOut = Array.isArray(g.outputs) ? g.outputs : [];
      const minOut = spec.outputs?.length || 0;
      const totalOut = Math.max(givenOut.length, minOut);
      outNames = new Array(totalOut);
      for (let i = 0; i < totalOut; i++) {
        outNames[i] = i < givenOut.length ? (givenOut[i] ?? null) : null;
      }
    }

    const inSigs = new Int32Array(totalInSlots);
    const inDefaults = new Uint8Array(totalInSlots);
    const inHasDefault = new Uint8Array(totalInSlots);
    const reqCount = spec.inputs ? spec.inputs.length : 0;
    const optList = spec.optionalInputs || [];

    for (let i = 0; i < totalInSlots; i++) {
      const optIdx = i - reqCount;
      const hasDef = Boolean(i >= reqCount && optIdx < optList.length && spec.defaults && spec.defaults[optList[optIdx]] !== undefined);
      const defVal = hasDef ? spec.defaults[optList[optIdx]] : X;
      inDefaults[i] = defVal;
      inHasDefault[i] = hasDef ? 1 : 0;

      const sigName = inNames[i];
      if (sigName !== null && sigName !== undefined && sigName !== '') {
        const sId = ensureSignal(sigName);
        ensureBuildSlots(sId);
        inSigs[i] = sId;
        if (!sigFanoutBuild[sId].includes(gIdx)) {
          sigFanoutBuild[sId].push(gIdx);
        }
      } else {
        inSigs[i] = -1;
      }
    }

    const outDrivers = new Int32Array(outNames.length);
    for (let j = 0; j < outNames.length; j++) {
      const sigName = outNames[j];
      if (sigName !== null && sigName !== undefined && sigName !== '') {
        const sId = ensureSignal(sigName);
        ensureBuildSlots(sId);
        const drvId = driverSigList.length;
        driverSigList.push(sId);
        driverInitList.push(X);
        driverGateList.push(gIdx);
        sigDriversBuild[sId].push(drvId);
        outDrivers[j] = drvId;
      } else {
        outDrivers[j] = -1;
      }
    }

    const rawTpd = params.tpd !== undefined ? Number(params.tpd) : DEFAULT_TPD;
    const tpd = Number.isFinite(rawTpd) && rawTpd >= 0 ? rawTpd : DEFAULT_TPD;
    const transport = params.delayMode === 'transport' || Boolean(params.transport);

    const ctx = {
      id: g.id,
      gIdx,
      type,
      behaviour,
      params,
      tpd,
      transport,
      inCount: totalInSlots,
      inSigs,
      inDefaults,
      inHasDefault,
      outDrivers,
      state: null,
      _sigVal: null, // linked once signal arrays are allocated
      readIn(i) {
        const s = this.inSigs[i];
        if (s < 0) return this.inDefaults[i];
        const v = this._sigVal[s];
        return (v === Z && this.inHasDefault[i] && sigDrivers[s].length === 0) ? this.inDefaults[i] : v;
      },
      initDrive(outIdx, val) {
        const drvId = this.outDrivers[outIdx];
        if (drvId >= 0) drvCurrent[drvId] = val;
      },
      drive(outIdx, val, delay = this.tpd) {
        const drvId = this.outDrivers[outIdx];
        if (drvId < 0) return;
        scheduleDriver(drvId, val, simTime + (delay >= 0 ? delay : 0), this.transport);
      },
      scheduleSelf(targetTime, val) {
        let gen = (gateGen[this.gIdx] + 1) >>> 0;
        if (gen === 0) gen = 1;
        gateGen[this.gIdx] = gen;
        queue.push(targetTime, 2, this.gIdx, val, gen);
        stats.eventsScheduled++;
      },
      cancelSelf() {
        gateGen[this.gIdx] = ((gateGen[this.gIdx] + 1) >>> 0) || 1;
      },
      recordSetupViolation(t) {
        stats.setupViolations++;
        stats.lastSetupViolationTime = t;
      },
    };

    gateContexts[gIdx] = ctx;
    if (g.id !== undefined) gateById.set(g.id, ctx);
  }

  let numSignals = signalOrder.length;
  let sigVal = new Uint8Array(numSignals);
  let sigExtVal = new Uint8Array(numSignals);
  let sigDrivers = sigDriversBuild.map((arr) => Int32Array.from(arr));
  let sigFanout = sigFanoutBuild.map((arr) => Int32Array.from(arr));

  const numDrivers = driverSigList.length;
  const drvSig = Int32Array.from(driverSigList);
  const drvCurrent = new Uint8Array(numDrivers);
  const drvHasPending = new Uint8Array(numDrivers);
  const drvPendingVal = new Uint8Array(numDrivers);
  const drvLastScheduled = new Uint8Array(numDrivers);
  const drvGen = new Uint32Array(numDrivers);
  const gateGen = new Uint32Array(rawGates.length);

  for (let i = 0; i < gateContexts.length; i++) {
    gateContexts[i]._sigVal = sigVal;
  }

  const queue = new EventQueue(Math.max(1024, numSignals * 4));
  const vcd = new VcdRecorder(numSignals);

  let simTime = 0;
  let lastDeltaTime = -1;
  let deltaCyclesAtTime = 0;

  const stats = {
    time: 0,
    eventsProcessed: 0,
    eventsScheduled: 0,
    eventsCancelled: 0,
    signalChanges: 0,
    gateEvaluations: 0,
    setupViolations: 0,
    lastSetupViolationTime: null,
    maxDeltaCycles: 0,
  };

  function ensureRuntimeSignalCapacity(name) {
    const existing = signalMap.get(name);
    if (existing !== undefined) return existing;
    const id = ensureSignal(name);
    numSignals = signalOrder.length;

    const nextVal = new Uint8Array(numSignals);
    nextVal.set(sigVal);
    nextVal[id] = Z;
    sigVal = nextVal;

    const nextExt = new Uint8Array(numSignals);
    nextExt.set(sigExtVal);
    nextExt[id] = Z;
    sigExtVal = nextExt;

    sigDrivers.push(new Int32Array(0));
    sigFanout.push(new Int32Array(0));
    for (let i = 0; i < gateContexts.length; i++) {
      gateContexts[i]._sigVal = sigVal;
    }
    vcd.resizeSignals(numSignals);
    return id;
  }

  function resolveSignal(sId) {
    const ext = sigExtVal[sId];
    const drvs = sigDrivers[sId];
    const n = drvs.length;
    if (n === 0) return ext;
    if (n === 1 && ext === Z) return drvCurrent[drvs[0]];

    let acc = ext;
    for (let i = 0; i < n; i++) {
      const v = drvCurrent[drvs[i]];
      if (v === Z) continue;
      if (acc === Z) acc = v;
      else if (acc !== v) return X;
      if (acc === X) return X;
    }
    return acc;
  }

  function scheduleDriver(drvId, val, targetTime, transport) {
    if (!transport) {
      if (drvHasPending[drvId]) {
        if (drvPendingVal[drvId] === val) return;
        drvGen[drvId] = ((drvGen[drvId] + 1) >>> 0) || 1;
        drvHasPending[drvId] = 0;
        stats.eventsCancelled++;
      }
      if (val === drvCurrent[drvId]) return;
      drvHasPending[drvId] = 1;
      drvPendingVal[drvId] = val;
      const gen = ((drvGen[drvId] + 1) >>> 0) || 1;
      drvGen[drvId] = gen;
      queue.push(targetTime, 0, drvId, val, gen);
      stats.eventsScheduled++;
    } else {
      if (val === drvLastScheduled[drvId]) return;
      drvLastScheduled[drvId] = val;
      queue.push(targetTime, 0, drvId, val, 0);
      stats.eventsScheduled++;
    }
  }

  function applySignalResolution(sId, t, outEvents) {
    const newVal = resolveSignal(sId);
    const oldVal = sigVal[sId];
    if (newVal === oldVal) return;

    sigVal[sId] = newVal;
    const name = signalOrder[sId];
    signalsObj[name] = newVal;
    stats.signalChanges++;
    if (recordVcd) vcd.record(t, sId, newVal);
    if (outEvents !== null) outEvents.push({ t, signal: name, value: newVal });

    const fanout = sigFanout[sId];
    for (let i = 0; i < fanout.length; i++) {
      const ctx = gateContexts[fanout[i]];
      stats.gateEvaluations++;
      ctx.behaviour.eval(ctx, t);
    }
  }

  function reset() {
    simTime = 0;
    lastDeltaTime = -1;
    deltaCyclesAtTime = 0;
    queue.clear();

    stats.time = 0;
    stats.eventsProcessed = 0;
    stats.eventsScheduled = 0;
    stats.eventsCancelled = 0;
    stats.signalChanges = 0;
    stats.gateEvaluations = 0;
    stats.setupViolations = 0;
    stats.lastSetupViolationTime = null;
    stats.maxDeltaCycles = 0;

    sigExtVal.fill(Z);
    sigVal.fill(Z);
    for (let i = 0; i < numSignals; i++) {
      signalsObj[signalOrder[i]] = Z;
    }

    drvCurrent.fill(X);
    drvHasPending.fill(0);
    drvPendingVal.fill(X);
    drvLastScheduled.fill(X);
    drvGen.fill(0);
    gateGen.fill(0);

    // Phase 1: initialize sources & sequential elements
    for (let i = 0; i < gateContexts.length; i++) {
      gateContexts[i].behaviour.init?.(gateContexts[i]);
    }

    // Sync transport initial tracking to drvCurrent
    for (let d = 0; d < numDrivers; d++) {
      drvLastScheduled[d] = drvCurrent[d];
    }

    // Phase 2: resolve initial signal values
    for (let s = 0; s < numSignals; s++) {
      const v = resolveSignal(s);
      sigVal[s] = v;
      signalsObj[signalOrder[s]] = v;
    }

    // Phase 3: sync edge detectors to resolved initial clock/data
    for (let i = 0; i < gateContexts.length; i++) {
      gateContexts[i].behaviour.sync?.(gateContexts[i]);
    }

    // Phase 4: snapshot initial values in VCD
    if (recordVcd) vcd.reset(sigVal);

    // Phase 5: schedule initial combinational evaluations at t = 0
    for (let i = 0; i < gateContexts.length; i++) {
      const ctx = gateContexts[i];
      if (ctx.type !== 'CLOCK' && ctx.type !== 'LOGICIN') {
        stats.gateEvaluations++;
        ctx.behaviour.eval(ctx, 0);
      }
    }
  }

  reset();

  const evScratch = { t: 0, seq: 0, kind: 0, target: 0, val: 0, gen: 0 };

  function nextEventTime() {
    return queue.peekTime(drvGen, gateGen);
  }

  function advanceTo(targetTime, opts) {
    const collect = opts?.collect !== false;
    const outEvents = collect ? [] : null;
    if (typeof targetTime !== 'number' || Number.isNaN(targetTime) || targetTime < simTime) return outEvents || [];

    while (true) {
      const nextT = queue.peekTime(drvGen, gateGen);
      if (nextT === Infinity || nextT > targetTime) break;

      queue.popInto(evScratch);
      const t = evScratch.t;
      simTime = t;

      if (t === lastDeltaTime) {
        deltaCyclesAtTime++;
        if (deltaCyclesAtTime > stats.maxDeltaCycles) stats.maxDeltaCycles = deltaCyclesAtTime;
        if (deltaCyclesAtTime > maxDeltaCycles) {
          throw new Error(`Digital zero-delay oscillation exceeded maxDeltaCycles (${maxDeltaCycles}) at t=${t}`);
        }
      } else {
        lastDeltaTime = t;
        deltaCyclesAtTime = 1;
        if (stats.maxDeltaCycles === 0) stats.maxDeltaCycles = 1;
      }

      stats.eventsProcessed++;
      const kind = evScratch.kind;
      const target = evScratch.target;
      const val = evScratch.val;

      if (kind === 0) {
        if (evScratch.gen !== 0) {
          drvHasPending[target] = 0;
        }
        drvCurrent[target] = val;
        applySignalResolution(drvSig[target], t, outEvents);
      } else if (kind === 1) {
        sigExtVal[target] = val;
        applySignalResolution(target, t, outEvents);
      } else if (kind === 2) {
        const ctx = gateContexts[target];
        ctx.behaviour.onSelf(ctx, val, t);
      }
    }

    if (Number.isFinite(targetTime)) {
      simTime = targetTime;
    }
    stats.time = simTime;
    return outEvents || [];
  }

  function set(signal, value, t) {
    const sId = ensureRuntimeSignalCapacity(signal);
    const v = parseLogic(value);
    const parsedT = (t === undefined || t === null) ? simTime : Number(t);
    const eventTime = Number.isFinite(parsedT) ? Math.max(simTime, parsedT) : simTime;
    queue.push(eventTime, 1, sId, v, 0);
    stats.eventsScheduled++;
  }

  function get(signal) {
    const sId = signalMap.get(signal);
    return sId !== undefined ? sigVal[sId] : Z;
  }

  function setParam(gateId, key, v) {
    const ctx = gateById.get(gateId);
    if (!ctx) return false;
    ctx.params[key] = v;
    if (key === 'tpd') {
      const num = Number(v);
      ctx.tpd = Number.isFinite(num) && num >= 0 ? num : DEFAULT_TPD;
    } else if (key === 'delayMode' || key === 'transport') {
      const wasTransport = ctx.transport;
      ctx.transport = ctx.params.delayMode === 'transport' || Boolean(ctx.params.transport);
      if (wasTransport !== ctx.transport) {
        const outs = ctx.outDrivers;
        for (let i = 0; i < outs.length; i++) {
          const drvId = outs[i];
          if (drvId < 0) continue;
          if (ctx.transport) {
            drvLastScheduled[drvId] = drvHasPending[drvId] ? drvPendingVal[drvId] : drvCurrent[drvId];
          } else {
            drvHasPending[drvId] = 0;
          }
        }
      }
    }
    ctx.behaviour.onParam?.(ctx, key, v, simTime);
    return true;
  }

  function display(gateId) {
    const ctx = gateById.get(gateId);
    if (!ctx || !ctx.behaviour.display) return null;
    return ctx.behaviour.display(ctx);
  }

  function toVCD(vcdOpts) {
    return vcd.format(signalOrder, vcdOpts);
  }

  function getStats() {
    stats.time = simTime;
    return { ...stats };
  }

  return {
    set,
    get,
    advanceTo,
    nextEventTime,
    setParam,
    signals: signalsObj,
    signalOrder,
    reset,
    display,
    stats: getStats,
    toVCD,
    get time() {
      return simTime;
    },
  };
}
