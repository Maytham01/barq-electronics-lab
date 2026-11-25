/**
 * Pure DSP, waveform measurements, triggering, FFT, Bode & DMM math.
 * Node 22 + Browser compatible, zero DOM dependencies.
 */

import { VOLTS_DIV_STEPS, TIME_DIV_STEPS, formatEng, formatReadout } from './units.js';
export { decodeUART, decodeI2C, decodeSPI, generateVCD, sampleLogicAt, estimateBaudRate } from './decoders.js';

/**
 * Circular time-series ring buffer storing simulation samples (t, y).
 * Automatically resets if timestamps move backwards (e.g., sim reset or Time River rewind).
 */
export class TimeSeriesBuffer {
  constructor(capacity = 8192) {
    this.capacity = Math.max(64, capacity | 0);
    this.t = new Float64Array(this.capacity);
    this.y = new Float64Array(this.capacity);
    this.head = 0;
    this.count = 0;
    this.lastT = -Infinity;
  }

  clear() {
    this.head = 0;
    this.count = 0;
    this.lastT = -Infinity;
  }

  push(tArr, yArr) {
    if (!tArr || !yArr) return;
    const n = Math.min(tArr.length, yArr.length);
    if (n === 0) return;

    // Detect simulation reset or rewind
    if (tArr[0] < this.lastT - 1e-15) {
      this.clear();
    }

    for (let i = 0; i < n; i++) {
      const ti = tArr[i];
      const yi = yArr[i];
      if (!Number.isFinite(ti) || !Number.isFinite(yi)) continue;
      if (this.count > 0 && ti < this.lastT - 1e-15) {
        this.clear();
      }
      // Deduplicate identical consecutive timestamps by overwriting latest sample
      if (this.count > 0 && Math.abs(ti - this.lastT) <= 1e-15) {
        const prevIdx = (this.head - 1 + this.capacity) % this.capacity;
        this.t[prevIdx] = ti;
        this.y[prevIdx] = yi;
      } else {
        this.t[this.head] = ti;
        this.y[this.head] = yi;
        this.head = (this.head + 1) % this.capacity;
        if (this.count < this.capacity) this.count++;
      }
      this.lastT = ti;
    }
  }

  toArrays() {
    const n = this.count;
    const t = new Float64Array(n);
    const y = new Float64Array(n);
    const start = (this.head - n + this.capacity) % this.capacity;
    for (let i = 0; i < n; i++) {
      const idx = (start + i) % this.capacity;
      t[i] = this.t[idx];
      y[i] = this.y[idx];
    }
    return { t, y };
  }

  latest() {
    if (this.count === 0) return null;
    const idx = (this.head - 1 + this.capacity) % this.capacity;
    return { t: this.t[idx], y: this.y[idx] };
  }
}

/**
 * Sample non-uniform or uniform (t, y) onto `n` uniformly spaced points over [tStart, tEnd].
 */
export function resampleUniform(t, y, tStart, tEnd, n, mode = 'linear') {
  const out = new Float64Array(n);
  const len = Math.min(t?.length ?? 0, y?.length ?? 0);
  if (len === 0 || n <= 0) return out;
  if (len === 1 || tEnd <= tStart) {
    out.fill(y[0]);
    return out;
  }

  const dt = n > 1 ? (tEnd - tStart) / (n - 1) : 0;
  let j = 0;
  for (let i = 0; i < n; i++) {
    const ts = tStart + i * dt;
    while (j < len - 1 && t[j + 1] < ts) j++;
    if (ts <= t[0]) {
      out[i] = y[0];
    } else if (ts >= t[len - 1]) {
      out[i] = y[len - 1];
    } else if (mode === 'hold') {
      out[i] = y[j];
    } else {
      const t0 = t[j];
      const t1 = t[j + 1];
      const frac = t1 > t0 ? (ts - t0) / (t1 - t0) : 0;
      out[i] = y[j] + frac * (y[j + 1] - y[j]);
    }
  }
  return out;
}

function interpCrossing(t0, y0, t1, y1, level) {
  const dy = y1 - y0;
  if (Math.abs(dy) < 1e-18) return 0.5 * (t0 + t1);
  const frac = Math.max(0, Math.min(1, (level - y0) / dy));
  return t0 + frac * (t1 - t0);
}

function integrateWindow(t, y, tA, tB) {
  const n = Math.min(t.length, y.length);
  if (n < 2 || tB <= tA) return { avg: n ? y[0] : 0, rms: n ? Math.abs(y[0]) : 0, acRms: 0 };

  let sumY = 0;
  let sumY2 = 0;
  let totalDt = 0;

  for (let i = 0; i < n - 1; i++) {
    const a0 = t[i];
    const b0 = t[i + 1];
    if (b0 <= tA || a0 >= tB || b0 <= a0) continue;

    const segA = Math.max(a0, tA);
    const segB = Math.min(b0, tB);
    const span = b0 - a0;
    const ya = y[i] + ((segA - a0) / span) * (y[i + 1] - y[i]);
    const yb = y[i] + ((segB - a0) / span) * (y[i + 1] - y[i]);
    const dt = segB - segA;

    sumY += 0.5 * (ya + yb) * dt;
    // Exact integral of linear segment squared: dt/3 * (ya^2 + ya*yb + yb^2)
    sumY2 += (dt / 3) * (ya * ya + ya * yb + yb * yb);
    totalDt += dt;
  }

  if (totalDt <= 0) return { avg: 0, rms: 0, acRms: 0 };
  const avg = sumY / totalDt;
  const meanSq = Math.max(0, sumY2 / totalDt);
  const rms = Math.sqrt(meanSq);
  const acRms = Math.sqrt(Math.max(0, meanSq - avg * avg));
  return { avg, rms, acRms };
}

/**
 * Compute automatic oscilloscope measurements for a waveform { t, y }.
 * Works accurately with non-uniform SPICE timesteps and fractional cycles.
 */
export function measureWaveform(t, y, opts = {}) {
  const n = Math.min(t?.length ?? 0, y?.length ?? 0);
  if (n < 2) {
    return {
      ok: false, vmin: NaN, vmax: NaN, vpp: NaN, vavg: NaN, vrms: NaN, vacRms: NaN,
      freq: NaN, period: NaN, duty: NaN, dutyPct: NaN, rise: NaN, fall: NaN,
    };
  }

  let vmin = Infinity;
  let vmax = -Infinity;
  for (let i = 0; i < n; i++) {
    if (y[i] < vmin) vmin = y[i];
    if (y[i] > vmax) vmax = y[i];
  }
  const vpp = vmax - vmin;

  // Flat / DC signal fast path
  if (vpp <= 1e-12) {
    const { avg, rms } = integrateWindow(t, y, t[0], t[n - 1]);
    return {
      ok: true, vmin, vmax, vpp: 0, vavg: avg, vrms: rms, vacRms: 0,
      freq: NaN, period: NaN, duty: NaN, dutyPct: NaN, rise: NaN, fall: NaN,
    };
  }

  const vMid = 0.5 * (vmin + vmax);
  const hyst = (opts.hysteresisFrac ?? 0.08) * vpp;
  const loArm = vMid - hyst;
  const hiArm = vMid + hyst;

  // Schmitt-trigger mid crossings
  const rises = [];
  const falls = [];
  let state = y[0] >= vMid ? 1 : 0;
  let candT = NaN;
  let candDir = 0;

  for (let i = 1; i < n; i++) {
    const prev = y[i - 1];
    const curr = y[i];
    if (state === 0) {
      if (prev < vMid && curr >= vMid) {
        candT = interpCrossing(t[i - 1], prev, t[i], curr, vMid);
        candDir = 1;
      }
      if (curr >= hiArm) {
        rises.push(candDir === 1 && Number.isFinite(candT) ? candT : interpCrossing(t[i - 1], prev, t[i], curr, vMid));
        state = 1;
        candDir = 0;
      } else if (curr <= loArm) {
        candDir = 0;
      }
    } else {
      if (prev > vMid && curr <= vMid) {
        candT = interpCrossing(t[i - 1], prev, t[i], curr, vMid);
        candDir = -1;
      }
      if (curr <= loArm) {
        falls.push(candDir === -1 && Number.isFinite(candT) ? candT : interpCrossing(t[i - 1], prev, t[i], curr, vMid));
        state = 0;
        candDir = 0;
      } else if (curr >= hiArm) {
        candDir = 0;
      }
    }
  }

  let period = NaN;
  let intStart = t[0];
  let intEnd = t[n - 1];
  if (rises.length >= 2) {
    period = (rises[rises.length - 1] - rises[0]) / (rises.length - 1);
    intStart = rises[0];
    intEnd = rises[rises.length - 1];
  } else if (falls.length >= 2) {
    period = (falls[falls.length - 1] - falls[0]) / (falls.length - 1);
    intStart = falls[0];
    intEnd = falls[falls.length - 1];
  }
  const freq = Number.isFinite(period) && period > 0 ? 1 / period : NaN;

  // Duty cycle: average high pulse duration divided by period
  let duty = NaN;
  if (rises.length >= 2 && falls.length >= 1) {
    let highSum = 0;
    let highCount = 0;
    let fIdx = 0;
    for (let r = 0; r < rises.length - 1; r++) {
      const tr = rises[r];
      const trNext = rises[r + 1];
      while (fIdx < falls.length && falls[fIdx] <= tr) fIdx++;
      if (fIdx < falls.length && falls[fIdx] < trNext) {
        highSum += (falls[fIdx] - tr) / (trNext - tr);
        highCount++;
      }
    }
    if (highCount > 0) duty = Math.max(0, Math.min(1, highSum / highCount));
  }

  // 10%-90% rise time & 90%-10% fall time
  const v10 = vmin + 0.1 * vpp;
  const v90 = vmin + 0.9 * vpp;
  const riseTimes = [];
  const fallTimes = [];
  let t10Up = NaN;
  let t90Dn = NaN;

  for (let i = 1; i < n; i++) {
    const p = y[i - 1];
    const c = y[i];
    if (p < v10 && c >= v10) t10Up = interpCrossing(t[i - 1], p, t[i], c, v10);
    if (Number.isFinite(t10Up) && p < v90 && c >= v90) {
      const t90Up = interpCrossing(t[i - 1], p, t[i], c, v90);
      if (t90Up >= t10Up) riseTimes.push(t90Up - t10Up);
      t10Up = NaN;
    }
    if (c < v10) t10Up = Number.isFinite(t10Up) ? t10Up : NaN;

    if (p > v90 && c <= v90) t90Dn = interpCrossing(t[i - 1], p, t[i], c, v90);
    if (Number.isFinite(t90Dn) && p > v10 && c <= v10) {
      const t10Dn = interpCrossing(t[i - 1], p, t[i], c, v10);
      if (t10Dn >= t90Dn) fallTimes.push(t10Dn - t90Dn);
      t90Dn = NaN;
    }
  }

  const rise = riseTimes.length ? riseTimes.reduce((a, b) => a + b, 0) / riseTimes.length : NaN;
  const fall = fallTimes.length ? fallTimes.reduce((a, b) => a + b, 0) / fallTimes.length : NaN;

  const { avg, rms, acRms } = integrateWindow(t, y, intStart, intEnd);
  const cleanAvg = Math.abs(avg) < 1e-11 * vpp ? 0 : avg;

  return {
    ok: true,
    vmin,
    vmax,
    vpp,
    vavg: cleanAvg,
    vrms: rms,
    vacRms: acRms,
    freq,
    period,
    duty,
    dutyPct: Number.isFinite(duty) ? duty * 100 : NaN,
    rise,
    fall,
  };
}

/**
 * Find trigger timestamp in (t, y) obeying edge slope, level, hysteresis, holdoff, and mode.
 */
export function findTrigger(t, y, cfg = {}) {
  const n = Math.min(t?.length ?? 0, y?.length ?? 0);
  const mode = cfg.mode || 'auto';
  if (n < 2) return { triggered: false, tTrig: n ? t[0] : 0, mode, crossings: [] };

  const slope = cfg.slope || 'rise';
  const level = cfg.level ?? 0;
  const hyst = Math.max(0, cfg.hysteresis ?? 0.02);
  const holdoff = Math.max(0, cfg.holdoff ?? 0);
  const spanTime = cfg.spanTime ?? (t[n - 1] - t[0]);
  const preFrac = cfg.preTriggerFrac ?? 0.5;
  const postNeeded = Math.max(0, (1 - preFrac) * spanTime);
  const tLatestAllowed = t[n - 1] - postNeeded * 0.85;

  const crossings = [];
  let riseArmed = y[0] <= level - hyst;
  let fallArmed = y[0] >= level + hyst;
  let riseCand = NaN;
  let fallCand = NaN;
  let nextArmTime = -Infinity;

  for (let i = 1; i < n; i++) {
    const ti = t[i];
    const prev = y[i - 1];
    const curr = y[i];

    if (ti < nextArmTime) {
      riseArmed = false;
      fallArmed = false;
      riseCand = NaN;
      fallCand = NaN;
      continue;
    }

    if (slope === 'rise' || slope === 'either') {
      if (!riseArmed && curr <= level - hyst) riseArmed = true;
      if (riseArmed) {
        if (prev < level && curr >= level) {
          riseCand = interpCrossing(t[i - 1], prev, ti, curr, level);
        }
        if (curr >= level + hyst) {
          const tc = Number.isFinite(riseCand) ? riseCand : interpCrossing(t[i - 1], prev, ti, curr, level);
          crossings.push(tc);
          riseArmed = false;
          riseCand = NaN;
          nextArmTime = tc + holdoff;
          continue;
        } else if (curr <= level - hyst) {
          riseCand = NaN;
        }
      }
    }

    if (slope === 'fall' || slope === 'either') {
      if (!fallArmed && curr >= level + hyst) fallArmed = true;
      if (fallArmed) {
        if (prev > level && curr <= level) {
          fallCand = interpCrossing(t[i - 1], prev, ti, curr, level);
        }
        if (curr <= level - hyst) {
          const tc = Number.isFinite(fallCand) ? fallCand : interpCrossing(t[i - 1], prev, ti, curr, level);
          crossings.push(tc);
          fallArmed = false;
          fallCand = NaN;
          nextArmTime = tc + holdoff;
        } else if (curr >= level + hyst) {
          fallCand = NaN;
        }
      }
    }
  }

  // Pick the most recent crossing that leaves post-trigger headroom, else most recent crossing
  let chosen = NaN;
  for (let i = crossings.length - 1; i >= 0; i--) {
    if (crossings[i] <= tLatestAllowed) {
      chosen = crossings[i];
      break;
    }
  }
  if (!Number.isFinite(chosen) && crossings.length > 0) {
    chosen = crossings[crossings.length - 1];
  }

  if (Number.isFinite(chosen)) {
    return { triggered: true, tTrig: chosen, mode, crossings };
  }

  // Auto mode free-runs anchored at end of buffer
  const freeAnchor = Math.max(t[0] + preFrac * spanTime, t[n - 1] - postNeeded);
  return {
    triggered: false,
    tTrig: mode === 'auto' ? freeAnchor : NaN,
    mode,
    crossings,
  };
}

/**
 * Compute optimal scope vertical/horizontal scales & trigger level for active channel data.
 */
export function autoSetScope(channelsData) {
  const valid = (channelsData || []).filter((c) => c && c.t?.length >= 2 && c.y?.length >= 2);
  if (!valid.length) {
    return { voltsPerDiv: 1, timePerDiv: 1e-3, offset: 0, triggerLevel: 0, perChannel: [] };
  }

  const perChannel = valid.map((c) => {
    const m = measureWaveform(c.t, c.y);
    const vpp = Math.max(m.vpp || 0, 0.02);
    const targetVdiv = vpp / 4.5; // occupy ~4.5 of 8 vertical divs
    const voltsPerDiv = VOLTS_DIV_STEPS.find((s) => s >= targetVdiv) || VOLTS_DIV_STEPS[VOLTS_DIV_STEPS.length - 1];
    const mid = Number.isFinite(m.vmin) && Number.isFinite(m.vmax) ? 0.5 * (m.vmin + m.vmax) : 0;
    return { voltsPerDiv, offset: -mid, triggerLevel: mid, meas: m };
  });

  const primary = perChannel[0];
  let timePerDiv = 1e-3;
  const freq = primary.meas.freq;
  if (Number.isFinite(freq) && freq > 0) {
    // Fit ~2.5 periods across 10 horizontal divisions
    const targetTdiv = (2.5 / freq) / 10;
    timePerDiv = TIME_DIV_STEPS.find((s) => s >= targetTdiv) || TIME_DIV_STEPS[TIME_DIV_STEPS.length - 1];
  } else {
    const span = valid[0].t[valid[0].t.length - 1] - valid[0].t[0];
    if (span > 0) {
      timePerDiv = TIME_DIV_STEPS.find((s) => s >= span / 10) || TIME_DIV_STEPS[TIME_DIV_STEPS.length - 1];
    }
  }

  return {
    voltsPerDiv: primary.voltsPerDiv,
    timePerDiv,
    offset: primary.offset,
    triggerLevel: primary.triggerLevel,
    perChannel,
  };
}

/**
 * Compute channel math (A-B, A+B, A*B, -A) aligning channel B timestamps onto channel A.
 */
export function computeMath(chA, chB, op = 'A-B') {
  if (!chA?.t?.length || !chA?.y?.length) return { t: new Float64Array(0), y: new Float64Array(0) };
  const t = new Float64Array(chA.t);
  const y = new Float64Array(t.length);
  if (op === '-A') {
    for (let i = 0; i < t.length; i++) y[i] = -chA.y[i];
    return { t, y };
  }
  if (!chB?.t?.length || !chB?.y?.length) return { t, y: new Float64Array(chA.y) };

  // Sample B at each timestamp of A
  let j = 0;
  const tb = chB.t;
  const yb = chB.y;
  const nb = tb.length;
  for (let i = 0; i < t.length; i++) {
    const ts = t[i];
    while (j < nb - 1 && tb[j + 1] < ts) j++;
    let vb;
    if (ts <= tb[0]) vb = yb[0];
    else if (ts >= tb[nb - 1]) vb = yb[nb - 1];
    else {
      const span = tb[j + 1] - tb[j];
      const frac = span > 0 ? (ts - tb[j]) / span : 0;
      vb = yb[j] + frac * (yb[j + 1] - yb[j]);
    }
    const va = chA.y[i];
    y[i] = op === 'A+B' ? va + vb : op === 'A*B' ? va * vb : va - vb;
  }
  return { t, y };
}

/**
 * In-place radix-2 Cooley-Tukey complex FFT.
 */
export function fftRadix2(re, im) {
  const N = re.length;
  if (N <= 1 || (N & (N - 1)) !== 0) {
    throw new RangeError(`FFT length must be power of 2, got ${N}`);
  }
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >>> 1;
    for (; j & bit; bit >>>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  // Butterfly stages
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const ang = (-2 * Math.PI) / len;
    const wCos = Math.cos(ang);
    const wSin = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let wr = 1;
      let wi = 0;
      for (let j = 0; j < half; j++) {
        const uR = re[i + j];
        const uI = im[i + j];
        const vR = re[i + j + half] * wr - im[i + j + half] * wi;
        const vI = re[i + j + half] * wi + im[i + j + half] * wr;
        re[i + j] = uR + vR;
        im[i + j] = uI + vI;
        re[i + j + half] = uR - vR;
        im[i + j + half] = uI - vI;
        const nextWr = wr * wCos - wi * wSin;
        wi = wr * wSin + wi * wCos;
        wr = nextWr;
      }
    }
  }
}

/**
 * Compute single-sided windowed FFT spectrum (Hann, Flat-top, or Rectangular).
 */
export function computeFFT(samples, sampleRate, opts = {}) {
  const winType = opts.window || 'hann';
  const removeDc = Boolean(opts.removeDc);
  const srcLen = samples?.length ?? 0;
  if (srcLen < 4 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return {
      freqs: new Float64Array(0), magPeak: new Float64Array(0), magRms: new Float64Array(0),
      magDb: new Float64Array(0), magDbPeak: new Float64Array(0), phaseRad: new Float64Array(0),
      peakFreq: NaN, peakDb: NaN, peakMag: NaN, thd: NaN, nfft: 0, binHz: 0,
    };
  }

  // Largest power of 2 <= srcLen (or explicit nfft if given)
  let N = opts.nfft || (1 << Math.floor(Math.log2(srcLen)));
  N = Math.max(8, N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);

  let mean = 0;
  const copyLen = Math.min(srcLen, N);
  if (removeDc) {
    for (let i = 0; i < copyLen; i++) mean += samples[i];
    mean /= copyLen;
  }

  // Window coherent gain & coefficients (ISO 18431-2 flat-top)
  let cg = 1;
  if (winType === 'hann') cg = 0.5;
  else if (winType === 'flattop') cg = 0.21557895;

  for (let i = 0; i < copyLen; i++) {
    let w = 1;
    const th = (2 * Math.PI * i) / N;
    if (winType === 'hann') {
      w = 0.5 * (1 - Math.cos(th));
    } else if (winType === 'flattop') {
      w = 0.21557895 - 0.41663158 * Math.cos(th) + 0.277263158 * Math.cos(2 * th)
        - 0.083578947 * Math.cos(3 * th) + 0.006947368 * Math.cos(4 * th);
    }
    re[i] = (samples[i] - mean) * w;
  }

  fftRadix2(re, im);

  const bins = (N >>> 1) + 1;
  const freqs = new Float64Array(bins);
  const magPeak = new Float64Array(bins);
  const magRms = new Float64Array(bins);
  const magDb = new Float64Array(bins);
  const magDbPeak = new Float64Array(bins);
  const phaseRad = new Float64Array(bins);
  const binHz = sampleRate / N;
  const normBase = N * cg;

  let peakBin = 1;
  let maxMag = -1;
  for (let k = 0; k < bins; k++) {
    freqs[k] = k * binHz;
    const rawMag = Math.hypot(re[k], im[k]);
    const scale = (k === 0 || k === N >>> 1) ? 1 / normBase : 2 / normBase;
    const pk = rawMag * scale;
    const rms = k === 0 ? pk : pk / Math.SQRT2;
    magPeak[k] = pk;
    magRms[k] = rms;
    magDb[k] = 20 * Math.log10(Math.max(rms, 1e-12));
    magDbPeak[k] = 20 * Math.log10(Math.max(pk, 1e-12));
    phaseRad[k] = Math.atan2(im[k], re[k]);
    if (k >= 1 && pk > maxMag) {
      maxMag = pk;
      peakBin = k;
    }
  }

  // Parabolic peak interpolation in dB for sub-bin frequency precision
  let peakFreq = freqs[peakBin] || 0;
  if (peakBin > 1 && peakBin < bins - 1) {
    const a = magDb[peakBin - 1];
    const b = magDb[peakBin];
    const c = magDb[peakBin + 1];
    const denom = a - 2 * b + c;
    if (Math.abs(denom) > 1e-12) {
      const delta = 0.5 * (a - c) / denom;
      if (Math.abs(delta) <= 1) peakFreq = (peakBin + delta) * binHz;
    }
  }

  // THD from harmonics 2..5 relative to fundamental
  let harmSq = 0;
  const f0 = peakBin;
  const fund = magPeak[f0];
  if (fund > 1e-9) {
    for (let h = 2; h <= 5; h++) {
      const hb = h * f0;
      if (hb < bins - 1) {
        const localMax = Math.max(magPeak[hb - 1], magPeak[hb], magPeak[hb + 1]);
        harmSq += localMax * localMax;
      }
    }
  }
  const thd = fund > 1e-9 ? Math.sqrt(harmSq) / fund : NaN;

  return {
    freqs,
    magPeak,
    magRms,
    magDb,
    magDbPeak,
    phaseRad,
    peakFreq,
    peakDb: magDb[peakBin] ?? NaN,
    peakMag: maxMag,
    thd,
    nfft: N,
    binHz,
  };
}

/**
 * Analyze AC sweep output from `session.analyze('ac')` into magnitude/phase,
 * -3 dB cutoff, unity gain frequency, phase margin, and gain margin.
 */
export function analyzeBode(acResult, netOut, netRef = null) {
  const f = acResult?.f;
  const outV = acResult?.v?.[netOut];
  if (!f?.length || !outV?.re?.length) {
    return {
      ok: false, f: new Float64Array(0), magDb: new Float64Array(0), phaseDeg: new Float64Array(0),
      gainPassbandDb: NaN, f3db: NaN, ugfHz: NaN, phaseMarginDeg: NaN, gainMarginDb: NaN,
    };
  }
  const refV = netRef ? acResult.v?.[netRef] : null;
  const n = f.length;
  const magDb = new Float64Array(n);
  const phaseDeg = new Float64Array(n);

  let prevWrapped = 0;
  let unwrapOffset = 0;
  for (let i = 0; i < n; i++) {
    let re = outV.re[i];
    let im = outV.im[i];
    if (refV) {
      const rRe = refV.re[i];
      const rIm = refV.im[i];
      const den = rRe * rRe + rIm * rIm || 1e-30;
      const nRe = (re * rRe + im * rIm) / den;
      const nIm = (im * rRe - re * rIm) / den;
      re = nRe;
      im = nIm;
    }
    const mag = Math.hypot(re, im);
    magDb[i] = 20 * Math.log10(Math.max(mag, 1e-12));
    const wrapped = (Math.atan2(im, re) * 180) / Math.PI;
    if (i > 0) {
      let diff = wrapped - prevWrapped;
      if (diff > 180) unwrapOffset -= 360;
      else if (diff < -180) unwrapOffset += 360;
    }
    prevWrapped = wrapped;
    phaseDeg[i] = wrapped + unwrapOffset;
  }

  // Normalize phase so small-lag systems start near 0 or -180 instead of +360
  if (phaseDeg[0] > 180) {
    for (let i = 0; i < n; i++) phaseDeg[i] -= 360;
  }

  let maxDb = -Infinity;
  for (let i = 0; i < n; i++) if (magDb[i] > maxDb) maxDb = magDb[i];
  const passbandDb = magDb[0] >= maxDb - 3 ? magDb[0] : maxDb;
  const target3db = passbandDb - 3.0103;

  // Find -3 dB crossing using log-frequency interpolation
  let f3db = NaN;
  let phaseAt3db = NaN;
  for (let i = 0; i < n - 1; i++) {
    const d0 = magDb[i] - target3db;
    const d1 = magDb[i + 1] - target3db;
    if ((d0 >= 0 && d1 <= 0) || (d0 <= 0 && d1 >= 0)) {
      const frac = Math.abs(d1 - d0) > 1e-12 ? Math.abs(d0) / Math.abs(d1 - d0) : 0.5;
      f3db = f[i] * Math.pow(f[i + 1] / f[i], frac);
      phaseAt3db = phaseDeg[i] + frac * (phaseDeg[i + 1] - phaseDeg[i]);
      break;
    }
  }

  // Unity-gain crossover (0 dB) and phase margin
  let ugfHz = NaN;
  let phaseMarginDeg = NaN;
  for (let i = 0; i < n - 1; i++) {
    if ((magDb[i] >= 0 && magDb[i + 1] <= 0) || (magDb[i] <= 0 && magDb[i + 1] >= 0)) {
      const frac = Math.abs(magDb[i + 1] - magDb[i]) > 1e-12
        ? Math.abs(magDb[i]) / Math.abs(magDb[i + 1] - magDb[i]) : 0.5;
      ugfHz = f[i] * Math.pow(f[i + 1] / f[i], frac);
      const phAtUgf = phaseDeg[i] + frac * (phaseDeg[i + 1] - phaseDeg[i]);
      phaseMarginDeg = 180 + phAtUgf;
      break;
    }
  }

  // Phase crossover (-180 deg) and gain margin
  let gainMarginDb = NaN;
  for (let i = 0; i < n - 1; i++) {
    if ((phaseDeg[i] >= -180 && phaseDeg[i + 1] <= -180) || (phaseDeg[i] <= -180 && phaseDeg[i + 1] >= -180)) {
      const frac = Math.abs(phaseDeg[i + 1] - phaseDeg[i]) > 1e-12
        ? Math.abs(phaseDeg[i] + 180) / Math.abs(phaseDeg[i + 1] - phaseDeg[i]) : 0.5;
      const magAt180 = magDb[i] + frac * (magDb[i + 1] - magDb[i]);
      gainMarginDb = -magAt180;
      break;
    }
  }

  return { ok: true, f, magDb, phaseDeg, gainPassbandDb: passbandDb, f3db, phaseAt3db, ugfHz, phaseMarginDeg, gainMarginDb };
}

/**
 * DMM auto-range, hold, min/max/avg tracker.
 */
export class DmmTracker {
  constructor() {
    this.hold = false;
    this.heldReading = null;
    this.heldUnit = null;
    this.min = Infinity;
    this.max = -Infinity;
    this.sum = 0;
    this.count = 0;
    this.last = NaN;
    this.lastUnit = 'V';
    this.history = [];
  }

  resetStats() {
    this.min = Infinity;
    this.max = -Infinity;
    this.sum = 0;
    this.count = 0;
  }

  setHold(flag) {
    this.hold = Boolean(flag);
    if (this.hold && Number.isFinite(this.last)) {
      this.heldReading = this.last;
      this.heldUnit = this.lastUnit;
    } else if (!this.hold) {
      this.heldReading = null;
      this.heldUnit = null;
    }
  }

  update(value, unit = 'V', manualRangeLimit = 0) {
    if (!Number.isFinite(value)) {
      const displayVal = this.hold && Number.isFinite(this.heldReading) ? this.heldReading : NaN;
      const displayUnit = this.hold && this.heldUnit ? this.heldUnit : unit;
      const fallbackScale = manualRangeLimit > 0 ? manualRangeLimit : 6;
      return {
        value: displayVal,
        unit: displayUnit,
        min: this.count ? this.min : NaN,
        max: this.count ? this.max : NaN,
        avg: this.count ? this.sum / this.count : NaN,
        rangeLimit: fallbackScale,
        rangeLabel: manualRangeLimit > 0 ? formatEng(manualRangeLimit, displayUnit, 2) : 'Auto',
        formatted: Number.isFinite(displayVal)
          ? formatReadout(displayVal, displayUnit, { sig: 4, fullScale: fallbackScale, fixedDecimals: 3 })
          : 'OL',
      };
    }

    this.last = value;
    this.lastUnit = unit;
    if (!this.hold) {
      if (value < this.min) this.min = value;
      if (value > this.max) this.max = value;
      this.sum += value;
      this.count++;
      this.history.push(value);
      if (this.history.length > 180) this.history.shift();
    }

    const active = this.hold && Number.isFinite(this.heldReading) ? this.heldReading : value;
    const activeUnit = this.hold && this.heldUnit ? this.heldUnit : unit;
    const abs = Math.abs(active);
    let rangeLimit = manualRangeLimit > 0 ? manualRangeLimit : 1000;
    if (!(manualRangeLimit > 0)) {
      if (abs < 0.06) rangeLimit = 0.06;
      else if (abs < 0.6) rangeLimit = 0.6;
      else if (abs < 6) rangeLimit = 6;
      else if (abs < 60) rangeLimit = 60;
      else if (abs < 600) rangeLimit = 600;
    }

    return {
      value: active,
      unit: activeUnit,
      min: this.count ? this.min : active,
      max: this.count ? this.max : active,
      avg: this.count ? this.sum / this.count : active,
      rangeLimit,
      rangeLabel: formatEng(rangeLimit, activeUnit, 2),
      formatted: formatReadout(active, activeUnit, { sig: 4, fullScale: rangeLimit, fixedDecimals: 3 }),
    };
  }
}
