/**
 * BARQ Main-Thread Simulation Session Host (CONTRACT §8.4).
 * Bridges the document, module Worker, event bus, reactive store,
 * subscription streams, isolated analyses, and Time River history.
 */

import { part as getCatalogPart } from '../catalog/catalog.js';
import { HistoryStore } from './history.js';
import { PROTOCOL_VERSION } from './scheduler.js';
import { makeBilingualError, registerRuntimeStrings } from './strings.js';
import { attachWorkerRuntime } from './worker.js';

const SWITCH_TYPES = new Set(['SW', 'PB', 'SPDT', 'LOGICIN']);

function cloneSimple(val) {
  try {
    return structuredClone(val);
  } catch {
    return JSON.parse(JSON.stringify(val));
  }
}

function stableStringify(val) {
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(',')}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(val[k])}`).join(',')}}`;
}

/**
 * Compare two circuit documents to decide whether a doc:changed event requires:
 *   - 'none': only view / meta / probes / labels changed
 *   - 'live': only live:true parameters changed on existing parts
 *   - 'recompile': parts/wires/non-live params changed
 */
export function classifyDocDiff(prevDoc, nextDoc) {
  if (!prevDoc || !nextDoc) return { action: 'recompile' };

  const prevWires = stableStringify(prevDoc.wires || []);
  const nextWires = stableStringify(nextDoc.wires || []);
  if (prevWires !== nextWires) return { action: 'recompile' };

  const prevParts = prevDoc.parts || [];
  const nextParts = nextDoc.parts || [];
  if (prevParts.length !== nextParts.length) return { action: 'recompile' };

  const liveUpdates = [];
  for (let i = 0; i < nextParts.length; i++) {
    const a = prevParts[i];
    const b = nextParts[i];
    if (!a || !b || a.id !== b.id || a.type !== b.type) {
      return { action: 'recompile' };
    }
    if ((a.x ?? 0) !== (b.x ?? 0) || (a.y ?? 0) !== (b.y ?? 0) ||
        (a.rot ?? 0) !== (b.rot ?? 0) || Boolean(a.mirror) !== Boolean(b.mirror)) {
      return { action: 'recompile' };
    }

    const ap = a.params || {};
    const bp = b.params || {};
    const allKeys = new Set([...Object.keys(ap), ...Object.keys(bp)]);
    const def = getCatalogPart(b.type);
    const paramMeta = new Map((def?.params || []).map((pd) => [pd.key, pd]));

    for (const k of allKeys) {
      if (stableStringify(ap[k]) === stableStringify(bp[k])) continue;
      const meta = paramMeta.get(k);
      if (meta?.live) {
        liveUpdates.push({ partId: b.id, key: k, value: bp[k], type: b.type });
      } else {
        return { action: 'recompile' };
      }
    }
  }

  if (liveUpdates.length > 0) {
    return { action: 'live', updates: liveUpdates };
  }
  return { action: 'none' };
}

function createWorkerTransport(opts) {
  const useInProcess = opts.inProcess === true || typeof Worker === 'undefined';
  if (!useInProcess) {
    try {
      const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      return {
        isWorker: true,
        post(msg, transfer) {
          if (transfer?.length) worker.postMessage(msg, transfer);
          else worker.postMessage(msg);
        },
        onMessage(fn) {
          worker.onmessage = (ev) => fn(ev.data);
          worker.onerror = (err) => {
            fn({
              v: PROTOCOL_VERSION,
              type: 'error',
              error: makeBilingualError('E_WORKER', {
                ar: `خطأ في عامل المحاكاة: ${err?.message || 'غير معروف'}`,
                en: `Simulation worker error: ${err?.message || 'Unknown'}`,
              }),
            });
          };
        },
        terminate() {
          worker.terminate();
        },
      };
    } catch {
      // Fall back to in-process runtime below
    }
  }

  // Pure in-process fallback (Node tests or worker-restricted environments)
  let handler = () => {};
  const mockPort = {
    postMessage(msg) {
      // Deliver asynchronously like a real Worker to preserve protocol semantics
      queueMicrotask(() => handler(msg));
    },
  };
  const runtime = attachWorkerRuntime(mockPort, opts.schedulerOpts);
  queueMicrotask(() => {
    runtime.handleMessage({ v: PROTOCOL_VERSION, type: 'init' });
  });

  return {
    isWorker: false,
    post(msg) {
      runtime.handleMessage(msg);
    },
    onMessage(fn) {
      handler = fn;
    },
    terminate() {
      runtime.dispose();
    },
  };
}

/**
 * Create the main-thread BARQ simulation session (CONTRACT §8.4).
 * @param {object} [app] Application object ({ bus, store, i18n, ... })
 * @param {object} [opts]
 */
export function createSession(app = {}, opts = {}) {
  const bus = app?.bus || null;
  const store = app?.store || null;
  const i18n = app?.i18n || null;
  registerRuntimeStrings(i18n);

  const history = new HistoryStore({
    maxBytes: opts.historyMaxBytes ?? 8 * 1024 * 1024,
    keyframeInterval: opts.keyframeInterval ?? 30,
  });

  const transport = createWorkerTransport(opts);

  let status = 'idle'; // 'idle' | 'running' | 'paused' | 'error' | 'replay'
  let liveStatus = 'idle';
  let speedSetting = 'auto';
  let effectiveSpeed = 1;
  let simTime = 0;
  let currentTopology = { nets: [], parts: [], pins: [] };
  let liveFrame = null;
  let replayFrame = null;
  let isReplaying = false;
  let lastDocSnapshot = null;
  let usingReal = { compile: false, analog: false, devices: false, digital: false };
  let lastError = null;

  let nextSubId = 1;
  let nextReqId = 1;
  let debounceTimer = null;
  const debounceMs = opts.debounceMs ?? 120;

  /** @type {Map<string, { target:object, opts:object, listeners:Set<Function> }>} */
  const subscriptions = new Map();
  /** @type {Map<number, { resolve:Function, reject:Function }>} */
  const pendingAnalyses = new Map();
  /** @type {Array<{ resolve:Function, reject:Function }>} */
  const pendingLoads = [];

  function syncStore() {
    if (!store) return;
    const simState = {
      status: isReplaying ? 'replay' : status,
      t: isReplaying && replayFrame ? replayFrame.t : simTime,
      speed: speedSetting,
      effectiveSpeed,
      ...(lastError ? { error: lastError } : {}),
    };
    store.set('sim', simState);
  }

  function emitStatus() {
    syncStore();
    if (bus) {
      bus.emit('sim:status', {
        status: isReplaying ? 'replay' : status,
        liveStatus,
        t: isReplaying && replayFrame ? replayFrame.t : simTime,
        speed: speedSetting,
        effectiveSpeed,
      });
    }
  }

  function emitFrame(frame) {
    if (!frame || !bus) return;
    bus.emit('sim:frame', frame);
  }

  function resolvePendingLoads(result) {
    while (pendingLoads.length > 0) {
      const p = pendingLoads.shift();
      p.resolve(result);
    }
  }

  transport.onMessage((msg) => {
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'ready': {
        usingReal = msg.usingReal || usingReal;
        break;
      }

      case 'topology': {
        currentTopology = msg.topology || { nets: [], parts: [], pins: [] };
        effectiveSpeed = msg.autoSpeed || effectiveSpeed;
        usingReal = msg.usingReal || usingReal;
        lastError = null;
        if (!msg.preserved) {
          history.clear();
          history.addMarker({
            t: 0,
            kind: 'compile',
            label: { ar: 'تهيئة الدارة', en: 'Circuit initialized' },
          });
        } else {
          history.addMarker({
            t: simTime,
            kind: 'compile',
            label: { ar: 'تحديث مع حفظ الحالة', en: 'Recompiled (state preserved)' },
          });
        }
        if (bus) bus.emit('sim:topology', currentTopology);
        resolvePendingLoads({ ok: true, topology: currentTopology, preserved: msg.preserved });
        break;
      }

      case 'frame': {
        if (typeof msg.seq === 'number') {
          transport.post({ v: PROTOCOL_VERSION, type: 'ack', seq: msg.seq });
        }
        const f = msg.frame;
        if (f) {
          liveFrame = f;
          simTime = f.t;
          history.pushFrame(f, currentTopology);
          if (!isReplaying) {
            emitFrame(f);
          }
        }
        if (Array.isArray(msg.streams)) {
          for (const batch of msg.streams) {
            const sub = subscriptions.get(batch.subId);
            if (!sub) continue;
            const payload = { t: batch.t, y: batch.y };
            for (const fn of [...sub.listeners]) {
              try {
                fn(payload);
              } catch (err) {
                console.error('[session] subscribe listener error:', err);
              }
            }
          }
        }
        break;
      }

      case 'status': {
        liveStatus = msg.status || liveStatus;
        if (!isReplaying) status = liveStatus;
        simTime = typeof msg.t === 'number' ? msg.t : simTime;
        if (msg.speed !== undefined) speedSetting = msg.speed;
        if (msg.effectiveSpeed !== undefined) effectiveSpeed = msg.effectiveSpeed;
        emitStatus();
        break;
      }

      case 'error': {
        const errObj = msg.error || makeBilingualError('E_UNKNOWN');
        lastError = errObj;
        liveStatus = 'error';
        if (!isReplaying) status = 'error';
        history.addMarker({
          t: simTime,
          kind: 'error',
          label: errObj.msg,
          partId: errObj.parts?.[0] || null,
          detail: errObj,
        });
        emitStatus();
        if (bus) bus.emit('sim:error', errObj);
        resolvePendingLoads({ ok: false, error: errObj, errors: msg.errors || [errObj] });
        break;
      }

      case 'analyze:result': {
        const req = pendingAnalyses.get(msg.reqId);
        if (req) {
          pendingAnalyses.delete(msg.reqId);
          req.resolve(msg.result);
        }
        break;
      }

      default:
        break;
    }
  });

  function send(type, payload = {}) {
    transport.post({ v: PROTOCOL_VERSION, type, ...payload });
  }

  function load(doc, loadOpts = {}) {
    if (!doc) return Promise.resolve({ ok: false });
    isReplaying = false;
    replayFrame = null;
    lastDocSnapshot = cloneSimple(doc);
    return new Promise((resolve, reject) => {
      pendingLoads.push({ resolve, reject });
      send('load', { doc: lastDocSnapshot, preserveState: Boolean(loadOpts.preserveState) });
    });
  }

  function play() {
    if (isReplaying) {
      isReplaying = false;
      replayFrame = null;
      if (liveFrame) emitFrame(liveFrame);
    }
    status = 'running';
    send('play');
  }

  function pause() {
    isReplaying = false;
    replayFrame = null;
    status = 'paused';
    send('pause');
  }

  function step(dt) {
    if (isReplaying) {
      isReplaying = false;
      replayFrame = null;
    }
    send('step', dt !== undefined ? { dt } : {});
  }

  function reset() {
    isReplaying = false;
    replayFrame = null;
    history.clear();
    return new Promise((resolve, reject) => {
      pendingLoads.push({ resolve, reject });
      send('reset');
    });
  }

  function setParam(partId, key, value) {
    if (lastDocSnapshot?.parts) {
      const p = lastDocSnapshot.parts.find((item) => item.id === partId);
      if (p) {
        p.params = { ...(p.params || {}), [key]: value };
      }
      const kind = p && SWITCH_TYPES.has(p.type) ? 'switch' : 'param';
      history.addMarker({
        t: simTime,
        kind,
        partId,
        label: {
          ar: `${partId}: ${key} ← ${value}`,
          en: `${partId}: ${key} = ${value}`,
        },
        detail: { partId, key, value },
      });
    }
    send('setParam', { partId, key, value });
  }

  function subscribe(target, subOpts = {}) {
    const subId = `sub_${nextSubId++}`;
    const entry = {
      target: { ...target },
      opts: { ...subOpts },
      listeners: new Set(),
    };
    subscriptions.set(subId, entry);
    send('subscribe', { subId, target: entry.target, opts: entry.opts });

    let active = true;
    return {
      on(fn) {
        if (typeof fn !== 'function') throw new TypeError('subscribe().on: listener must be a function');
        if (!active) return () => {};
        entry.listeners.add(fn);
        return () => entry.listeners.delete(fn);
      },
      off() {
        if (!active) return;
        active = false;
        entry.listeners.clear();
        subscriptions.delete(subId);
        send('unsubscribe', { subId });
      },
    };
  }

  function analyze(kind, analyzeOpts = {}) {
    const reqId = nextReqId++;
    const payloadOpts = analyzeOpts ? { ...analyzeOpts } : {};
    if (payloadOpts.doc) {
      payloadOpts.doc = cloneSimple(payloadOpts.doc);
    }
    return new Promise((resolve, reject) => {
      pendingAnalyses.set(reqId, { resolve, reject });
      send('analyze', { reqId, kind, opts: payloadOpts });
    });
  }

  function scrubToTime(tQuery) {
    const histFrame = history.frameAtTime(tQuery);
    if (!histFrame) return null;
    if (liveStatus === 'running') {
      send('pause');
    }
    isReplaying = true;
    status = 'replay';
    replayFrame = {
      t: histFrame.t,
      v: histFrame.v,
      pinI: histFrame.pinI,
      p: histFrame.p,
      dig: histFrame.dig,
      display: histFrame.display,
    };
    if (histFrame.topology && bus &&
        (histFrame.topology.nets.length !== currentTopology.nets.length ||
         histFrame.topology.parts.length !== currentTopology.parts.length)) {
      bus.emit('sim:topology', histFrame.topology);
    }
    emitStatus();
    emitFrame(replayFrame);
    return replayFrame;
  }

  function scrubToIndex(idx) {
    const histFrame = history.frameAt(idx);
    if (!histFrame) return null;
    return scrubToTime(histFrame.t);
  }

  function returnToLive() {
    if (!isReplaying) return;
    isReplaying = false;
    replayFrame = null;
    status = liveStatus;
    if (bus && currentTopology) {
      bus.emit('sim:topology', currentTopology);
    }
    emitStatus();
    if (liveFrame) emitFrame(liveFrame);
  }

  // Subscribe to application bus events
  const busOffs = [];
  if (bus) {
    busOffs.push(
      bus.on('doc:loaded', (payload) => {
        if (debounceTimer) {
          clearTimeout(debounceTimer);
          debounceTimer = null;
        }
        const doc = payload?.doc ?? payload;
        if (doc) load(doc, { preserveState: false });
      })
    );

    busOffs.push(
      bus.on('doc:changed', (payload) => {
        const doc = payload?.doc ?? payload;
        if (!doc) return;
        const diff = classifyDocDiff(lastDocSnapshot, doc);
        if (diff.action === 'none') {
          lastDocSnapshot = cloneSimple(doc);
          return;
        }
        if (diff.action === 'live') {
          for (const upd of diff.updates) {
            setParam(upd.partId, upd.key, upd.value);
          }
          lastDocSnapshot = cloneSimple(doc);
          return;
        }
        if (debounceTimer) clearTimeout(debounceTimer);
        const snap = cloneSimple(doc);
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          load(snap, { preserveState: true });
        }, debounceMs);
      })
    );

    busOffs.push(
      bus.on('lab:step', (payload) => {
        history.addMarker({
          t: simTime,
          kind: 'lab',
          label: {
            ar: `إنجاز خطوة تجربة${payload?.step ? `: ${payload.step}` : ''}`,
            en: `Lab step reached${payload?.step ? `: ${payload.step}` : ''}`,
          },
          detail: payload,
        });
      })
    );

    busOffs.push(
      bus.on('lab:complete', (payload) => {
        history.addMarker({
          t: simTime,
          kind: 'lab',
          label: { ar: 'اكتملت التجربة بنجاح', en: 'Lab completed' },
          detail: payload,
        });
      })
    );
  }

  function destroy() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    for (const off of busOffs) off();
    busOffs.length = 0;
    for (const sub of subscriptions.values()) sub.listeners.clear();
    subscriptions.clear();
    for (const req of pendingAnalyses.values()) {
      req.resolve({ ok: false, ...makeBilingualError('E_WORKER') });
    }
    pendingAnalyses.clear();
    resolvePendingLoads({ ok: false });
    transport.terminate();
  }

  return {
    load,
    play,
    pause,
    step,
    reset,
    setParam,
    subscribe,
    analyze,
    scrub: scrubToTime,
    scrubToTime,
    scrubToIndex,
    returnToLive,
    destroy,
    get speed() { return speedSetting; },
    set speed(val) {
      if (val === 'auto') {
        speedSetting = 'auto';
      } else {
        const n = Number(val);
        speedSetting = Number.isFinite(n) && n > 0 ? n : 1;
      }
      send('setSpeed', { speed: speedSetting });
      emitStatus();
    },
    get effectiveSpeed() { return effectiveSpeed; },
    get topology() { return currentTopology; },
    get frame() { return isReplaying && replayFrame ? replayFrame : liveFrame; },
    get history() { return history; },
    get status() { return isReplaying ? 'replay' : status; },
    get t() { return isReplaying && replayFrame ? replayFrame.t : simTime; },
    get isReplaying() { return isReplaying; },
    get usingReal() { return usingReal; },
  };
}
