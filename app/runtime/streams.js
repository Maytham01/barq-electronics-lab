/**
 * Subscription ring buffers, min/max-preserving decimation, and back-pressure control.
 * Pure ES module — runs in Node 22, Web Workers, and main thread with zero DOM access.
 */

const DEFAULT_RING_CAPACITY = 8192;
const DEFAULT_MAX_FLUSH_POINTS = 1024;
const DEFAULT_MAX_IN_FLIGHT = 4;

/**
 * Fixed-capacity typed-array circular buffer with min/max-preserving decimation.
 */
export class RingStream {
  /**
   * @param {number} [capacity=8192]
   */
  constructor(capacity = DEFAULT_RING_CAPACITY) {
    this.capacity = Math.max(16, Math.floor(capacity));
    this.tBuf = new Float64Array(this.capacity);
    this.yBuf = new Float32Array(this.capacity);
    this.head = 0; // oldest unread index
    this.count = 0; // unread items count
    this.dropped = 0;
  }

  /**
   * Push one (t, y) sample in O(1). Overwrites oldest unread sample when full.
   * @param {number} t
   * @param {number} y
   */
  push(t, y) {
    if (this.count >= this.capacity) {
      this.head = (this.head + 1) % this.capacity;
      this.count -= 1;
      this.dropped += 1;
    }
    const writeIdx = (this.head + this.count) % this.capacity;
    this.tBuf[writeIdx] = t;
    this.yBuf[writeIdx] = y;
    this.count += 1;
  }

  clear() {
    this.head = 0;
    this.count = 0;
    this.dropped = 0;
  }

  /**
   * Drain unread samples, applying min/max-preserving decimation if count > maxOutPoints.
   * Preserves exact time monotonicity and signal peaks/glitches for oscilloscopes.
   * @param {number} [maxOutPoints=1024]
   * @returns {{ t: Float64Array, y: Float32Array, dropped: number } | null}
   */
  drainDecimated(maxOutPoints = DEFAULT_MAX_FLUSH_POINTS) {
    const n = this.count;
    if (n === 0) return null;

    const cap = this.capacity;
    const head = this.head;
    const dropped = this.dropped;
    this.head = 0;
    this.count = 0;
    this.dropped = 0;

    if (n <= maxOutPoints || maxOutPoints < 4) {
      const t = new Float64Array(n);
      const y = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const idx = (head + i) % cap;
        t[i] = this.tBuf[idx];
        y[i] = this.yBuf[idx];
      }
      return { t, y, dropped };
    }

    const buckets = Math.max(1, Math.floor(maxOutPoints / 2));
    const tOut = new Float64Array(buckets * 2);
    const yOut = new Float32Array(buckets * 2);
    let outLen = 0;

    for (let b = 0; b < buckets; b++) {
      const start = Math.floor((b * n) / buckets);
      const end = Math.floor(((b + 1) * n) / buckets);
      if (end <= start) continue;

      let minI = start;
      let maxI = start;
      let minY = Infinity;
      let maxY = -Infinity;
      let firstFiniteI = start;

      for (let i = start; i < end; i++) {
        const idx = (head + i) % cap;
        const val = this.yBuf[idx];
        if (!Number.isFinite(val)) continue;
        if (minY === Infinity) firstFiniteI = i;
        if (val < minY) { minY = val; minI = i; }
        if (val > maxY) { maxY = val; maxI = i; }
      }

      if (minY === Infinity) {
        // All NaN/Inf in bucket: emit first sample as placeholder
        const idx = (head + firstFiniteI) % cap;
        tOut[outLen] = this.tBuf[idx];
        yOut[outLen] = this.yBuf[idx];
        outLen += 1;
        continue;
      }

      if (minI === maxI) {
        const idx = (head + minI) % cap;
        tOut[outLen] = this.tBuf[idx];
        yOut[outLen] = this.yBuf[idx];
        outLen += 1;
      } else if (minI < maxI) {
        const idxMin = (head + minI) % cap;
        const idxMax = (head + maxI) % cap;
        tOut[outLen] = this.tBuf[idxMin];
        yOut[outLen] = this.yBuf[idxMin];
        outLen += 1;
        tOut[outLen] = this.tBuf[idxMax];
        yOut[outLen] = this.yBuf[idxMax];
        outLen += 1;
      } else {
        const idxMax = (head + maxI) % cap;
        const idxMin = (head + minI) % cap;
        tOut[outLen] = this.tBuf[idxMax];
        yOut[outLen] = this.yBuf[idxMax];
        outLen += 1;
        tOut[outLen] = this.tBuf[idxMin];
        yOut[outLen] = this.yBuf[idxMin];
        outLen += 1;
      }
    }

    return {
      t: outLen === tOut.length ? tOut : tOut.slice(0, outLen),
      y: outLen === yOut.length ? yOut : yOut.slice(0, outLen),
      dropped,
    };
  }
}

/**
 * Manages active stream subscriptions, index binding, sampling, and back-pressure flushing.
 */
export class StreamManager {
  /**
   * @param {{ maxInFlight?: number }} [opts]
   */
  constructor(opts = {}) {
    this.maxInFlight = opts.maxInFlight ?? DEFAULT_MAX_IN_FLIGHT;
    /** @type {Map<string, object>} */
    this.subs = new Map();
    this.topology = null;
  }

  /**
   * Register a subscription.
   * @param {string} subId
   * @param {{ kind:'v'|'vd'|'i'|'p'|'d', net?:string, netB?:string, part?:string, pin?:string }} target
   * @param {{ maxRate?:number, maxPoints?:number, capacity?:number }} [opts]
   */
  subscribe(subId, target, opts = {}) {
    const rawRate = Number(opts?.maxRate);
    // Rates <= 120 are treated as flush frequency (Hz), higher rates cap maxPoints per 60Hz flush
    let flushHz = 60;
    let maxOutPoints = Number(opts?.maxPoints) || DEFAULT_MAX_FLUSH_POINTS;
    if (Number.isFinite(rawRate) && rawRate > 0) {
      if (rawRate <= 120) {
        flushHz = rawRate;
      } else {
        flushHz = 60;
        maxOutPoints = Math.max(16, Math.min(maxOutPoints, Math.ceil(rawRate / 30)));
      }
    }

    const entry = {
      subId,
      target: { ...target },
      flushIntervalMs: 1000 / Math.max(1, flushHz),
      maxOutPoints,
      lastFlushMs: -Infinity,
      ring: new RingStream(opts?.capacity || DEFAULT_RING_CAPACITY),
      // Bound topology offsets
      valid: false,
      kind: target?.kind || 'v',
      idxA: -1,
      idxB: -1,
    };
    this.subs.set(subId, entry);
    if (this.topology) this._bindEntry(entry, this.topology);
    return entry;
  }

  unsubscribe(subId) {
    return this.subs.delete(subId);
  }

  clearBuffers() {
    for (const entry of this.subs.values()) {
      entry.ring.clear();
      entry.lastFlushMs = -Infinity;
    }
  }

  bindTopology(topology) {
    this.topology = topology;
    for (const entry of this.subs.values()) {
      this._bindEntry(entry, topology);
    }
  }

  _bindEntry(entry, topo) {
    entry.valid = false;
    entry.idxA = -1;
    entry.idxB = -1;
    if (!topo) return;

    const { kind, net, netB, part, pin } = entry.target;
    if (kind === 'v' || kind === 'd') {
      const idx = topo.netIndex.get(net);
      if (idx !== undefined) {
        entry.idxA = idx;
        entry.valid = true;
      }
    } else if (kind === 'vd') {
      const idxA = topo.netIndex.get(net);
      const idxB = netB === undefined || netB === null || netB === '0' ? -2 : topo.netIndex.get(netB);
      if (idxA !== undefined && idxB !== undefined) {
        entry.idxA = idxA;
        entry.idxB = idxB;
        entry.valid = true;
      }
    } else if (kind === 'p') {
      const idx = topo.partIndex.get(part);
      if (idx !== undefined) {
        entry.idxA = idx;
        entry.valid = true;
      }
    } else if (kind === 'i') {
      if (pin !== undefined && pin !== null) {
        const pIdx = topo.pinIndex.get(`${part}.${pin}`);
        if (pIdx !== undefined) {
          entry.idxA = pIdx;
          entry.valid = true;
        }
      } else {
        // Default to first pin of part
        const firstPinIdx = topo.partFirstPinIndex.get(part);
        if (firstPinIdx !== undefined) {
          entry.idxA = firstPinIdx;
          entry.valid = true;
        }
      }
    }
  }

  /**
   * Push one simulation instant into every active subscription buffer.
   */
  recordSample(t, v, pinI, p, dig) {
    if (this.subs.size === 0) return;
    for (const entry of this.subs.values()) {
      if (!entry.valid) continue;
      let val = 0;
      const k = entry.kind;
      if (k === 'v') {
        val = entry.idxA >= 0 ? v[entry.idxA] : 0;
      } else if (k === 'vd') {
        const va = entry.idxA >= 0 ? v[entry.idxA] : 0;
        const vb = entry.idxB >= 0 ? v[entry.idxB] : 0;
        val = va - vb;
      } else if (k === 'i') {
        val = entry.idxA >= 0 ? pinI[entry.idxA] : 0;
      } else if (k === 'p') {
        val = entry.idxA >= 0 ? p[entry.idxA] : 0;
      } else if (k === 'd') {
        val = entry.idxA >= 0 ? dig[entry.idxA] : 255;
      }
      entry.ring.push(t, val);
    }
  }

  /**
   * Drain ready subscription batches, respecting maxRate throttling and back-pressure.
   * @param {number} wallNowMs
   * @param {number} [inFlightCount=0]
   * @returns {Array<{ subId: string, t: Float64Array, y: Float32Array, dropped: number }>}
   */
  flush(wallNowMs, inFlightCount = 0) {
    if (this.subs.size === 0 || inFlightCount >= this.maxInFlight) {
      return [];
    }
    const batches = [];
    for (const entry of this.subs.values()) {
      if (entry.ring.count === 0) continue;
      if (wallNowMs - entry.lastFlushMs < entry.flushIntervalMs) continue;
      const chunk = entry.ring.drainDecimated(entry.maxOutPoints);
      if (chunk && chunk.t.length > 0) {
        entry.lastFlushMs = wallNowMs;
        batches.push({
          subId: entry.subId,
          t: chunk.t,
          y: chunk.y,
          dropped: chunk.dropped,
        });
      }
    }
    return batches;
  }
}
