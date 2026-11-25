/**
 * VCD (Value Change Dump, IEEE 1364) recorder and exporter.
 * Stores transitions in growable typed arrays for minimal overhead.
 */
import { parseLogic, toVcdChar, X } from './values.js';

const TIMESCALE_SECONDS = Object.freeze({
  '1s': 1,
  '100ms': 1e-1,
  '10ms': 1e-2,
  '1ms': 1e-3,
  '100us': 1e-4,
  '10us': 1e-5,
  '1us': 1e-6,
  '100ns': 1e-7,
  '10ns': 1e-8,
  '1ns': 1e-9,
  '100ps': 1e-10,
  '10ps': 1e-11,
  '1ps': 1e-12,
  '100fs': 1e-13,
  '10fs': 1e-14,
  '1fs': 1e-15,
});

/**
 * Encode a 0-based signal index into a compact printable ASCII VCD identifier (! .. ~).
 * @param {number} idx
 * @returns {string}
 */
export function encodeVcdId(idx) {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode(33 + (n % 94)) + out;
    n = Math.floor(n / 94);
  }
  return out;
}

/**
 * Sanitize a signal name to a valid VCD wire identifier (no whitespace).
 * @param {string} name
 * @returns {string}
 */
function sanitizeVcdName(name, fallbackIdx) {
  const cleaned = String(name ?? '').replace(/\s+/g, '_');
  return cleaned || (fallbackIdx !== undefined ? `sig_${fallbackIdx}` : 'barq');
}

export class VcdRecorder {
  constructor(numSignals, initialCap = 1024) {
    this._numSignals = numSignals;
    this._initial = new Uint8Array(numSignals);
    this._cap = Math.max(64, initialCap | 0);
    this._len = 0;
    this._t = new Float64Array(this._cap);
    this._sig = new Int32Array(this._cap);
    this._val = new Uint8Array(this._cap);
  }

  resizeSignals(numSignals) {
    if (numSignals <= this._numSignals) return;
    const next = new Uint8Array(numSignals);
    next.set(this._initial);
    this._initial = next;
    this._numSignals = numSignals;
  }

  reset(initialValues) {
    this._len = 0;
    this._initial.set(initialValues);
  }

  record(t, sigId, val) {
    if (this._len === this._cap) {
      const nextCap = this._cap * 2;
      const tArr = new Float64Array(nextCap);
      const sArr = new Int32Array(nextCap);
      const vArr = new Uint8Array(nextCap);
      tArr.set(this._t);
      sArr.set(this._sig);
      vArr.set(this._val);
      this._t = tArr;
      this._sig = sArr;
      this._val = vArr;
      this._cap = nextCap;
    }
    const idx = this._len++;
    this._t[idx] = t;
    this._sig[idx] = sigId;
    this._val[idx] = val;
  }

  /**
   * Format recorded transitions as an IEEE 1364 VCD string.
   * @param {string[]} signalOrder
   * @param {{ timescale?: string, module?: string, date?: string, version?: string }} [opts]
   * @returns {string}
   */
  format(signalOrder, opts = {}) {
    const timescale = opts.timescale && TIMESCALE_SECONDS[opts.timescale] ? opts.timescale : '1ps';
    const unitSec = TIMESCALE_SECONDS[timescale];
    const modName = sanitizeVcdName(opts.module || 'barq');
    const version = opts.version || 'BARQ Digital Engine 1.0';
    const dateStr = opts.date || new Date().toISOString();

    const lines = [
      `$date\n  ${dateStr}\n$end`,
      `$version\n  ${version}\n$end`,
      `$timescale ${timescale} $end`,
      `$scope module ${modName} $end`,
    ];

    const ids = new Array(signalOrder.length);
    for (let i = 0; i < signalOrder.length; i++) {
      const id = encodeVcdId(i);
      ids[i] = id;
      lines.push(`$var wire 1 ${id} ${sanitizeVcdName(signalOrder[i], i)} $end`);
    }

    lines.push('$upscope $end');
    lines.push('$enddefinitions $end');
    lines.push('$dumpvars');
    for (let i = 0; i < signalOrder.length; i++) {
      lines.push(`${toVcdChar(this._initial[i])}${ids[i]}`);
    }
    lines.push('$end');

    let lastTick = 0;
    let firstChange = true;
    for (let i = 0; i < this._len; i++) {
      const tick = Math.max(0, Math.round(this._t[i] / unitSec));
      if (firstChange || tick !== lastTick) {
        lines.push(`#${tick}`);
        lastTick = tick;
        firstChange = false;
      }
      lines.push(`${toVcdChar(this._val[i])}${ids[this._sig[i]]}`);
    }

    return lines.join('\n') + '\n';
  }
}

function isWaveformObj(obj) {
  return Boolean(obj && typeof obj === 'object' && obj.t !== undefined && (obj.y !== undefined || obj.values !== undefined));
}

/**
 * Standalone IEEE 1364 VCD exporter for A04 digital instances and A08 Logic Analyzer captures.
 *
 * Supported signatures:
 *   1. `toVCD(digitalInstance, opts)` -> delegates to `digitalInstance.toVCD(opts)`
 *   2. `toVCD({ signals, timescale?, moduleName?, module?, date?, version? }, opts?)`
 *   3. `toVCD(signalsMap, opts?)` where `signalsMap` is `{ [name]: { t, y } }` or `Map<string, { t, y }>`
 *   4. `toVCD(transitionsArray, opts?)` where elements are `{ t, signal, value }`
 *
 * @param {object|Array|Map} source
 * @param {{ timescale?: string, module?: string, moduleName?: string, date?: string, version?: string }} [opts]
 * @returns {string}
 */
export function toVCD(source, opts = {}) {
  if (source && typeof source.toVCD === 'function') {
    return source.toVCD(opts);
  }

  let mergedOpts = opts;
  let sigSource = source;

  if (
    source &&
    typeof source === 'object' &&
    !Array.isArray(source) &&
    !(source instanceof Map) &&
    source.signals &&
    typeof source.signals === 'object' &&
    !isWaveformObj(source.signals)
  ) {
    sigSource = source.signals;
    mergedOpts = {
      timescale: source.timescale,
      module: source.moduleName || source.module,
      date: source.date,
      version: source.version,
      ...opts,
    };
  }

  const fmtOpts = {
    ...mergedOpts,
    module: mergedOpts?.moduleName || mergedOpts?.module || 'barq',
  };

  // Array of transition records: [{ t, signal, value }]
  if (Array.isArray(sigSource)) {
    const names = [];
    const nameToIdx = new Map();
    for (let i = 0; i < sigSource.length; i++) {
      const s = sigSource[i]?.signal;
      if (s !== undefined && !nameToIdx.has(s)) {
        nameToIdx.set(s, names.length);
        names.push(s);
      }
    }
    const rec = new VcdRecorder(names.length, Math.max(64, sigSource.length));
    const initial = new Uint8Array(names.length);
    initial.fill(X);
    rec.reset(initial);

    const events = [];
    for (let i = 0; i < sigSource.length; i++) {
      const item = sigSource[i];
      if (!item || item.signal === undefined) continue;
      const t = Number(item.t);
      if (!Number.isFinite(t)) continue;
      events.push({ t, sIdx: nameToIdx.get(item.signal), val: parseLogic(item.value), seq: i });
    }
    events.sort((a, b) => (a.t - b.t) || (a.seq - b.seq));
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      rec.record(e.t, e.sIdx, e.val);
    }
    return rec.format(names, fmtOpts);
  }

  const entries = sigSource instanceof Map
    ? Array.from(sigSource.entries())
    : (sigSource && typeof sigSource === 'object' ? Object.entries(sigSource) : []);

  const names = [];
  const initial = new Uint8Array(entries.length);
  const events = [];

  for (let sIdx = 0; sIdx < entries.length; sIdx++) {
    const [name, wf] = entries[sIdx];
    names.push(name);
    const tArr = wf?.t;
    const yArr = wf?.y ?? wf?.values;
    const len = Math.min(tArr?.length ?? 0, yArr?.length ?? 0);
    if (len === 0) {
      initial[sIdx] = X;
      continue;
    }

    let curVal = parseLogic(yArr[0]);
    initial[sIdx] = curVal;

    for (let k = 1; k < len; k++) {
      const tk = Number(tArr[k]);
      if (!Number.isFinite(tk)) continue;
      const v = parseLogic(yArr[k]);
      if (v !== curVal) {
        curVal = v;
        events.push({ t: tk, sIdx, val: v, seq: events.length });
      }
    }
  }

  events.sort((a, b) => (a.t - b.t) || (a.seq - b.seq));
  const rec = new VcdRecorder(names.length, Math.max(64, events.length));
  rec.reset(initial);
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    rec.record(e.t, e.sIdx, e.val);
  }
  return rec.format(names, fmtOpts);
}
