/**
 * BARQ Simulation Module Worker (CONTRACT §8.4).
 * Runs compilation, mixed-signal co-simulation, stream decimation, and isolated
 * analyses off the main thread. Messages are versioned and frames/streams use
 * transferable typed arrays for zero-copy transfer.
 */

import { createScheduler, PROTOCOL_VERSION } from './scheduler.js';
import { makeBilingualError } from './strings.js';

function collectTransferables(obj, out = [], seen = new Set()) {
  if (!obj || typeof obj !== 'object') return out;
  if (ArrayBuffer.isView(obj)) {
    const buf = obj.buffer;
    if (buf && buf.byteLength > 0 && !seen.has(buf)) {
      seen.add(buf);
      out.push(buf);
    }
    return out;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectTransferables(item, out, seen);
    return out;
  }
  for (const val of Object.values(obj)) {
    collectTransferables(val, out, seen);
  }
  return out;
}

export function attachWorkerRuntime(port, schedulerOpts = {}) {
  const scheduler = createScheduler(schedulerOpts);

  let status = 'idle'; // 'idle' | 'running' | 'paused' | 'error'
  let speedSetting = 'auto';
  let timer = null;
  let lastTickMs = 0;
  let lastEmitMs = 0;
  let seqOut = 0;
  let ackedSeq = 0;

  function effectiveSpeed() {
    if (speedSetting === 'auto' || !Number.isFinite(Number(speedSetting)) || Number(speedSetting) <= 0) {
      return scheduler.autoSpeed || 1;
    }
    return Number(speedSetting);
  }

  function post(type, payload = {}, transfer = []) {
    const msg = { v: PROTOCOL_VERSION, type, ...payload };
    if (transfer.length > 0) port.postMessage(msg, transfer);
    else port.postMessage(msg);
  }

  function postStatus() {
    post('status', {
      status,
      t: scheduler.t,
      speed: speedSetting,
      effectiveSpeed: effectiveSpeed(),
    });
  }

  function emitFrame(frame, wallNowMs, force = false) {
    if (!frame) return;
    const inFlight = seqOut - ackedSeq;
    if (!force && inFlight >= 4) {
      return; // Back-pressure: skip UI frame post until main thread acknowledges
    }
    if (!force && wallNowMs - lastEmitMs < 15.5) {
      return; // Cap emission at <= 60 Hz
    }

    lastEmitMs = wallNowMs;
    const seq = ++seqOut;
    const v = new Float32Array(frame.v);
    const pinI = new Float32Array(frame.pinI);
    const p = new Float32Array(frame.p);
    const dig = new Uint8Array(frame.dig);

    const streamBatches = scheduler.streams.flush(wallNowMs, inFlight);
    const transfer = [v.buffer, pinI.buffer, p.buffer, dig.buffer];
    for (const b of streamBatches) {
      transfer.push(b.t.buffer, b.y.buffer);
    }

    post(
      'frame',
      {
        seq,
        frame: {
          t: frame.t,
          v,
          pinI,
          p,
          dig,
          display: frame.display,
        },
        streams: streamBatches,
      },
      transfer
    );
  }

  function stopLoop() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function scheduleLoop() {
    stopLoop();
    if (status !== 'running') return;
    timer = setTimeout(tick, 16);
  }

  function tick() {
    timer = null;
    if (status !== 'running') return;

    const now = performance.now();
    // Clamp wall-time step to <= 50ms to prevent spiral of death after tab throttling
    const dtWall = lastTickMs > 0 ? Math.min(0.05, Math.max(0.001, (now - lastTickMs) / 1000)) : 1 / 60;
    lastTickMs = now;

    const spd = effectiveSpeed();
    const dtSim = dtWall * spd;
    const deadlineMs = now + 12; // 12 ms frame compute budget

    const res = scheduler.advance(dtSim, { deadlineMs });
    if (!res.ok) {
      status = 'error';
      stopLoop();
      post('error', { error: res.error });
      postStatus();
      return;
    }

    const endNow = performance.now();
    emitFrame(res.frame, endNow, false);
    postStatus();

    if (status === 'running') {
      const elapsed = endNow - now;
      const delay = Math.max(1, Math.round(16.666 - elapsed));
      timer = setTimeout(tick, delay);
    }
  }

  let queue = Promise.resolve();

  function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return Promise.resolve();
    if (msg.type === 'ack') {
      if (typeof msg.seq === 'number' && msg.seq > ackedSeq) {
        ackedSeq = msg.seq;
      }
      return Promise.resolve();
    }
    queue = queue.then(() => processMessage(msg)).catch((err) => {
      status = 'error';
      stopLoop();
      post('error', {
        error: makeBilingualError('E_WORKER', {
          ar: `خطأ غير متوقّع في المحاكي: ${err?.message || err}`,
          en: `Unexpected worker failure: ${err?.message || err}`,
        }),
      });
      postStatus();
    });
    return queue;
  }

  async function processMessage(msg) {
    if (msg.v !== undefined && msg.v !== PROTOCOL_VERSION) {
      post('error', {
        error: makeBilingualError('E_WORKER', {
          ar: `عدم تطابق إصدار بروتوكول العامل (${msg.v})`,
          en: `Worker protocol version mismatch (${msg.v})`,
        }),
      });
      return;
    }

    try {
      switch (msg.type) {
        case 'init': {
          await scheduler.init();
          post('ready', { usingReal: scheduler.usingReal });
          break;
        }

        case 'ack': {
          break;
        }

        case 'load': {
          const wasRunning = status === 'running';
          stopLoop();
          const res = await scheduler.load(msg.doc, { preserveState: Boolean(msg.preserveState) });
          if (!res.ok) {
            status = 'error';
            const firstErr = res.errors?.[0] || makeBilingualError('E_COMPILE');
            post('error', { error: firstErr, errors: res.errors || [firstErr] });
            postStatus();
            return;
          }
          if (!res.preserved) {
            ackedSeq = seqOut;
          }
          post('topology', {
            topology: res.topology,
            preserved: res.preserved,
            autoSpeed: res.autoSpeed,
            warnings: res.warnings || [],
            usingReal: scheduler.usingReal,
          });
          emitFrame(res.frame, performance.now(), true);
          if (wasRunning && msg.preserveState) {
            status = 'running';
            lastTickMs = performance.now();
            postStatus();
            scheduleLoop();
          } else {
            status = wasRunning ? 'running' : 'paused';
            postStatus();
            if (status === 'running') {
              lastTickMs = performance.now();
              scheduleLoop();
            }
          }
          break;
        }

        case 'play': {
          if (!scheduler.frame) {
            postStatus();
            return;
          }
          status = 'running';
          lastTickMs = performance.now();
          postStatus();
          scheduleLoop();
          break;
        }

        case 'pause': {
          status = 'paused';
          stopLoop();
          postStatus();
          break;
        }

        case 'step': {
          stopLoop();
          if (!scheduler.frame) return;
          status = 'paused';
          const dtStep = Number(msg.dt) > 0 ? Number(msg.dt) : (1 / 60) * effectiveSpeed();
          const res = scheduler.advance(dtStep);
          if (!res.ok) {
            status = 'error';
            post('error', { error: res.error });
            postStatus();
            return;
          }
          emitFrame(res.frame, performance.now(), true);
          postStatus();
          break;
        }

        case 'reset': {
          stopLoop();
          const res = await scheduler.reset();
          if (!res.ok) {
            status = 'error';
            post('error', { error: res.errors?.[0] || makeBilingualError('E_COMPILE') });
            postStatus();
            return;
          }
          status = 'paused';
          ackedSeq = seqOut;
          post('topology', {
            topology: res.topology,
            preserved: false,
            autoSpeed: res.autoSpeed,
            warnings: res.warnings || [],
            usingReal: scheduler.usingReal,
          });
          emitFrame(res.frame, performance.now(), true);
          postStatus();
          break;
        }

        case 'setSpeed': {
          speedSetting = msg.speed === 'auto' ? 'auto' : Number(msg.speed) || 1;
          postStatus();
          break;
        }

        case 'setParam': {
          const ok = scheduler.setParam(msg.partId, msg.key, msg.value);
          if (ok && scheduler.frame) {
            emitFrame(scheduler.frame, performance.now(), true);
            postStatus();
          }
          break;
        }

        case 'subscribe': {
          scheduler.subscribe(msg.subId, msg.target, msg.opts);
          break;
        }

        case 'unsubscribe': {
          scheduler.unsubscribe(msg.subId);
          break;
        }

        case 'analyze': {
          const res = await scheduler.analyze(msg.kind, msg.opts);
          const xfer = collectTransferables(res);
          post('analyze:result', { reqId: msg.reqId, result: res }, xfer);
          break;
        }

        default:
          break;
      }
    } catch (err) {
      status = 'error';
      stopLoop();
      post('error', {
        error: makeBilingualError('E_WORKER', {
          ar: `خطأ غير متوقّع في المحاكي: ${err?.message || err}`,
          en: `Unexpected worker failure: ${err?.message || err}`,
        }),
      });
      postStatus();
    }
  }

  return {
    handleMessage,
    dispose: stopLoop,
    get scheduler() { return scheduler; },
  };
}

// Auto-bind when running inside a real Web Worker global scope
if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof self.window === 'undefined') {
  const runtime = attachWorkerRuntime(self);
  self.onmessage = (ev) => {
    runtime.handleMessage(ev.data);
  };
  // Pre-warm engines and announce readiness
  runtime.handleMessage({ v: PROTOCOL_VERSION, type: 'init' });
}
