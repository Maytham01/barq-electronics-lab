/**
 * Bounded-memory keyframe + delta simulation history store for Time River replay.
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 */

const DEFAULT_MAX_BYTES = 8 * 1024 * 1024; // 8 MB bounded history budget
const DEFAULT_KEYFRAME_INTERVAL = 30;      // ~0.5 s at 60 Hz
const EPS_FLOAT = 1e-6;
const FRAME_OVERHEAD_BYTES = 128;

function shallowDisplayEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    const va = a[k];
    const vb = b[k];
    if (va === vb) continue;
    if (va && vb && typeof va === 'object' && typeof vb === 'object') {
      if (
        va.brightness !== vb.brightness ||
        va.light !== vb.light ||
        va.state !== vb.state ||
        va.value !== vb.value ||
        va.segments !== vb.segments ||
        va.color !== vb.color ||
        Boolean(va.over) !== Boolean(vb.over)
      ) {
        return false;
      }
    } else {
      return false;
    }
  }
  return true;
}

function cloneDisplay(display) {
  if (!display || typeof display !== 'object') return {};
  const out = {};
  for (const [k, val] of Object.entries(display)) {
    out[k] = val && typeof val === 'object' ? (Array.isArray(val) ? [...val] : { ...val }) : val;
  }
  return out;
}

function estimateDisplayBytes(displayObj) {
  if (!displayObj) return 0;
  return Object.keys(displayObj).length * 48;
}

function computeFloatDelta(prevArr, currArr) {
  const n = currArr.length;
  const idxs = [];
  const vals = [];
  for (let i = 0; i < n; i++) {
    const c = currArr[i];
    const p = prevArr[i];
    if (Number.isNaN(c) && Number.isNaN(p)) continue;
    if (Math.abs(c - p) > EPS_FLOAT || Number.isNaN(c) !== Number.isNaN(p)) {
      idxs.push(i);
      vals.push(c);
    }
  }
  return {
    idx: Uint16Array.from(idxs),
    val: Float32Array.from(vals),
  };
}

function computeDigDelta(prevArr, currArr) {
  const n = currArr.length;
  const idxs = [];
  const vals = [];
  for (let i = 0; i < n; i++) {
    if (currArr[i] !== prevArr[i]) {
      idxs.push(i);
      vals.push(currArr[i]);
    }
  }
  return {
    idx: Uint16Array.from(idxs),
    val: Uint8Array.from(vals),
  };
}

/**
 * Compute total dissipated power and dominant signed voltage for Time River ribbon rendering.
 * Note: Sums positive (dissipated/absorbed) element powers so energy-conserving source/load pairs
 * don't cancel out to zero.
 */
export function summarizeFrame(frame, topology) {
  const p = frame?.p;
  let totalPower = 0;
  if (p) {
    for (let i = 0; i < p.length; i++) {
      const val = p[i];
      if (Number.isFinite(val) && val > 0) totalPower += val;
    }
  }

  const v = frame?.v;
  const nets = topology?.nets || [];
  let domVoltage = 0;
  let bestAbs = -1;
  if (v) {
    for (let i = 0; i < v.length; i++) {
      if (nets[i] === '0') continue;
      const val = v[i];
      if (!Number.isFinite(val)) continue;
      const av = Math.abs(val);
      if (av > bestAbs) {
        bestAbs = av;
        domVoltage = val;
      }
    }
  }

  return { totalPower, domVoltage };
}

export class HistoryStore {
  /**
   * @param {{ maxBytes?: number, keyframeInterval?: number }} [opts]
   */
  constructor(opts = {}) {
    this.maxBytes = Math.max(16 * 1024, Number(opts.maxBytes ?? DEFAULT_MAX_BYTES));
    this.keyframeInterval = Math.max(2, Number(opts.keyframeInterval ?? DEFAULT_KEYFRAME_INTERVAL));
    this._resetState();
  }

  _resetState() {
    this.frames = [];
    this.keyframeIndices = [];
    this.markers = [];
    this.epochs = [];
    this.usedBytes = 0;
    this._lastState = null; // Unpacked Float32/Uint8 buffers of latest frame
    this._lastEpochId = -1;
    this._framesSinceKeyframe = 0;
    this._nextMarkerId = 1;
  }

  clear() {
    this._resetState();
  }

  get length() {
    return this.frames.length;
  }

  get tMin() {
    return this.frames.length > 0 ? this.frames[0].t : 0;
  }

  get tMax() {
    return this.frames.length > 0 ? this.frames[this.frames.length - 1].t : 0;
  }

  _ensureEpoch(topology) {
    const nets = topology?.nets || [];
    const parts = topology?.parts || [];
    const pins = topology?.pins || [];
    const sig = `${nets.join(',')}|${parts.join(',')}|${pins.length}`;
    const last = this.epochs[this.epochs.length - 1];
    if (last && last.sig === sig) {
      return last.id;
    }
    const id = this.epochs.length;
    const epoch = {
      id,
      sig,
      topology: {
        nets: [...nets],
        parts: [...parts],
        pins: pins.map((p) => [...p]),
      },
    };
    this.epochs.push(epoch);
    return id;
  }

  /**
   * Append a frame snapshot (stored as keyframe or sparse delta).
   * @param {{ t:number, v:Float32Array, pinI:Float32Array, p:Float32Array, dig:Uint8Array, display?:object }} frame
   * @param {object} topology
   */
  pushFrame(frame, topology) {
    if (!frame || !frame.v || !frame.pinI || !frame.p || !frame.dig) return;

    const epochId = this._ensureEpoch(topology);
    const { totalPower, domVoltage } = summarizeFrame(frame, topology);
    const t = Number(frame.t || 0);

    const mustKeyframe =
      this.frames.length === 0 ||
      epochId !== this._lastEpochId ||
      (this._framesSinceKeyframe + 1) >= this.keyframeInterval ||
      !this._lastState ||
      this._lastState.v.length !== frame.v.length ||
      this._lastState.pinI.length !== frame.pinI.length ||
      this._lastState.p.length !== frame.p.length ||
      this._lastState.dig.length !== frame.dig.length;

    let record;
    if (mustKeyframe) {
      const vCopy = new Float32Array(frame.v);
      const pinICopy = new Float32Array(frame.pinI);
      const pCopy = new Float32Array(frame.p);
      const digCopy = new Uint8Array(frame.dig);
      const dispCopy = cloneDisplay(frame.display);
      const bytes =
        FRAME_OVERHEAD_BYTES +
        vCopy.byteLength +
        pinICopy.byteLength +
        pCopy.byteLength +
        digCopy.byteLength +
        estimateDisplayBytes(dispCopy);

      record = {
        kind: 'key',
        t,
        epochId,
        totalPower,
        domVoltage,
        v: vCopy,
        pinI: pinICopy,
        p: pCopy,
        dig: digCopy,
        display: dispCopy,
        bytes,
      };
      this.keyframeIndices.push(this.frames.length);
      this._framesSinceKeyframe = 0;
    } else {
      const dv = computeFloatDelta(this._lastState.v, frame.v);
      const dpin = computeFloatDelta(this._lastState.pinI, frame.pinI);
      const dp = computeFloatDelta(this._lastState.p, frame.p);
      const ddig = computeDigDelta(this._lastState.dig, frame.dig);

      let displayPatch = null;
      let displayRemoved = null;
      const currDisp = frame.display || {};
      const prevDisp = this._lastState.display || {};
      for (const k of Object.keys(currDisp)) {
        if (!shallowDisplayEqual({ v: currDisp[k] }, { v: prevDisp[k] })) {
          if (!displayPatch) displayPatch = {};
          const val = currDisp[k];
          displayPatch[k] = val && typeof val === 'object' ? (Array.isArray(val) ? [...val] : { ...val }) : val;
        }
      }
      for (const k of Object.keys(prevDisp)) {
        if (!(k in currDisp)) {
          if (!displayRemoved) displayRemoved = [];
          displayRemoved.push(k);
        }
      }

      const bytes =
        FRAME_OVERHEAD_BYTES +
        dv.idx.byteLength + dv.val.byteLength +
        dpin.idx.byteLength + dpin.val.byteLength +
        dp.idx.byteLength + dp.val.byteLength +
        ddig.idx.byteLength + ddig.val.byteLength +
        estimateDisplayBytes(displayPatch);

      record = {
        kind: 'delta',
        t,
        epochId,
        totalPower,
        domVoltage,
        dv,
        dpin,
        dp,
        ddig,
        displayPatch,
        displayRemoved,
        bytes,
      };
      this._framesSinceKeyframe += 1;
    }

    this.frames.push(record);
    this.usedBytes += record.bytes;
    this._lastEpochId = epochId;
    this._lastState = {
      v: new Float32Array(frame.v),
      pinI: new Float32Array(frame.pinI),
      p: new Float32Array(frame.p),
      dig: new Uint8Array(frame.dig),
      display: cloneDisplay(frame.display),
    };

    this._enforceBudget();
  }

  _enforceBudget() {
    while (this.usedBytes > this.maxBytes && this.keyframeIndices.length > 1) {
      // Drop oldest keyframe chunk up to the second keyframe
      const dropCount = this.keyframeIndices[1];
      if (dropCount <= 0 || dropCount >= this.frames.length) break;

      let freed = 0;
      for (let i = 0; i < dropCount; i++) {
        freed += this.frames[i].bytes;
      }
      this.frames.splice(0, dropCount);
      this.usedBytes = Math.max(0, this.usedBytes - freed);

      this.keyframeIndices.shift();
      for (let i = 0; i < this.keyframeIndices.length; i++) {
        this.keyframeIndices[i] -= dropCount;
      }

      // Drop markers strictly older than new tMin
      const newMinT = this.frames[0].t;
      while (this.markers.length > 0 && this.markers[0].t < newMinT) {
        const m = this.markers.shift();
        this.usedBytes = Math.max(0, this.usedBytes - (m.bytes || 64));
      }
    }
  }

  /**
   * Add an event marker (switch toggle, parameter edit, lab step, compile, error).
   * @param {{ t:number, kind:'switch'|'param'|'compile'|'lab'|'error', label?:{ar:string,en:string}|string, partId?:string, net?:string, detail?:any }} marker
   */
  addMarker(marker) {
    const item = {
      id: this._nextMarkerId++,
      t: Number(marker.t ?? this.tMax ?? 0),
      wallTime: Date.now(),
      kind: marker.kind || 'param',
      label: typeof marker.label === 'string'
        ? { ar: marker.label, en: marker.label }
        : (marker.label || { ar: '', en: '' }),
      partId: marker.partId || null,
      net: marker.net || null,
      detail: marker.detail ?? null,
      bytes: 96,
    };
    this.markers.push(item);
    this.usedBytes += item.bytes;
    // Keep markers bounded if history is empty
    if (this.markers.length > 512) {
      const removed = this.markers.shift();
      this.usedBytes = Math.max(0, this.usedBytes - (removed.bytes || 96));
    }
    return item;
  }

  /**
   * Reconstruct complete frame at index in [0, length - 1].
   * @param {number} targetIdx
   */
  frameAt(targetIdx) {
    const n = this.frames.length;
    if (n === 0) return null;
    const idx = Math.max(0, Math.min(n - 1, Math.floor(targetIdx)));

    // Binary search nearest keyframe <= idx
    let lo = 0;
    let hi = this.keyframeIndices.length - 1;
    let keyPos = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const fIdx = this.keyframeIndices[mid];
      if (fIdx <= idx) {
        keyPos = fIdx;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    const key = this.frames[keyPos];
    const v = new Float32Array(key.v);
    const pinI = new Float32Array(key.pinI);
    const p = new Float32Array(key.p);
    const dig = new Uint8Array(key.dig);
    const display = cloneDisplay(key.display);

    for (let i = keyPos + 1; i <= idx; i++) {
      const d = this.frames[i];
      if (d.kind === 'key') {
        v.set(d.v);
        pinI.set(d.pinI);
        p.set(d.p);
        dig.set(d.dig);
        for (const k of Object.keys(display)) delete display[k];
        Object.assign(display, cloneDisplay(d.display));
        continue;
      }
      for (let j = 0; j < d.dv.idx.length; j++) v[d.dv.idx[j]] = d.dv.val[j];
      for (let j = 0; j < d.dpin.idx.length; j++) pinI[d.dpin.idx[j]] = d.dpin.val[j];
      for (let j = 0; j < d.dp.idx.length; j++) p[d.dp.idx[j]] = d.dp.val[j];
      for (let j = 0; j < d.ddig.idx.length; j++) dig[d.ddig.idx[j]] = d.ddig.val[j];
      if (d.displayRemoved) {
        for (const k of d.displayRemoved) delete display[k];
      }
      if (d.displayPatch) {
        for (const [k, val] of Object.entries(d.displayPatch)) {
          display[k] = val && typeof val === 'object' ? (Array.isArray(val) ? [...val] : { ...val }) : val;
        }
      }
    }

    const target = this.frames[idx];
    const epoch = this.epochs[target.epochId];
    return {
      index: idx,
      t: target.t,
      v,
      pinI,
      p,
      dig,
      display,
      topology: epoch ? epoch.topology : null,
      totalPower: target.totalPower,
      domVoltage: target.domVoltage,
    };
  }

  /**
   * Binary-search nearest frame at or before simulation time tQuery.
   * @param {number} tQuery
   */
  frameAtTime(tQuery) {
    const n = this.frames.length;
    if (n === 0) return null;
    if (tQuery <= this.frames[0].t) return this.frameAt(0);
    if (tQuery >= this.frames[n - 1].t) return this.frameAt(n - 1);

    let lo = 0;
    let hi = n - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const tm = this.frames[mid].t;
      if (tm <= tQuery) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    // Check if next frame is closer
    if (best + 1 < n && Math.abs(this.frames[best + 1].t - tQuery) < Math.abs(this.frames[best].t - tQuery)) {
      best += 1;
    }
    return this.frameAt(best);
  }

  /**
   * Fast downsampled summary bins for Time River canvas rendering.
   * @param {number} [maxBins=240]
   */
  getRibbonSummary(maxBins = 240) {
    const n = this.frames.length;
    if (n === 0) {
      return {
        tMin: 0,
        tMax: 0,
        maxPower: 0,
        maxAbsV: 5,
        bins: [],
        markers: [...this.markers],
      };
    }

    const tMin = this.frames[0].t;
    const tMax = this.frames[n - 1].t;
    let maxPower = 1e-6;
    let maxAbsV = 1.0;
    for (let i = 0; i < n; i++) {
      const f = this.frames[i];
      if (f.totalPower > maxPower) maxPower = f.totalPower;
      const av = Math.abs(f.domVoltage);
      if (av > maxAbsV) maxAbsV = av;
    }

    const count = Math.min(n, Math.max(8, Math.floor(maxBins)));
    const bins = new Array(count);
    for (let b = 0; b < count; b++) {
      const start = Math.floor((b * n) / count);
      const end = Math.max(start + 1, Math.floor(((b + 1) * n) / count));
      let pPeak = 0;
      let pSum = 0;
      let vWeighted = 0;
      let weightSum = 0;
      let vDom = this.frames[start].domVoltage;
      let bestAbs = -1;
      for (let i = start; i < end; i++) {
        const f = this.frames[i];
        pSum += f.totalPower;
        if (f.totalPower > pPeak) pPeak = f.totalPower;
        const av = Math.abs(f.domVoltage);
        if (av > bestAbs) {
          bestAbs = av;
          vDom = f.domVoltage;
        }
        vWeighted += f.domVoltage;
        weightSum += 1;
      }
      const midIdx = (start + end - 1) >> 1;
      bins[b] = {
        t: this.frames[midIdx].t,
        power: 0.5 * (pPeak + pSum / (end - start)),
        voltage: weightSum > 0 ? (0.5 * vDom + 0.5 * (vWeighted / weightSum)) : vDom,
      };
    }

    return {
      tMin,
      tMax,
      maxPower,
      maxAbsV,
      bins,
      markers: this.markers.filter((m) => m.t >= tMin - 1e-12 && m.t <= tMax + 1e-12),
    };
  }

  stats() {
    return {
      frameCount: this.frames.length,
      keyframeCount: this.keyframeIndices.length,
      markerCount: this.markers.length,
      usedBytes: this.usedBytes,
      maxBytes: this.maxBytes,
      tMin: this.tMin,
      tMax: this.tMax,
    };
  }
}
