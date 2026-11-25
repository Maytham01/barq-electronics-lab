/**
 * Pure lab auto-grader & measurement extractor for BARQ (A09).
 * Runs in Node 22, Web Workers, and browsers — NO window/document/DOM usage.
 */

import { parseEng, formatEng } from './units.js';

/** Normalize Arabic-Indic digits and decimal separators to ASCII Latin. */
export function normalizeDigits(str) {
  if (typeof str !== 'string') return String(str ?? '');
  return str
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/−/g, '-');
}

/**
 * Parse a student-entered or extracted lab reading into a normalized value.
 * Supports engineering notation (`4.7k`, `100uF`, `2.2M`, `1meg`), booleans/logic
 * levels (`HIGH`/`LOW`/`1`/`0`/`true`/`false`), and Arabic/Latin digits.
 * @param {unknown} input
 * @param {string} [expectedUnit]
 * @returns {number|boolean|string}
 */
export function parseLabValue(input, expectedUnit = '') {
  if (typeof input === 'number') return input;
  if (typeof input === 'boolean') return input;
  if (Array.isArray(input)) return input.map((v) => parseLabValue(v, expectedUnit));
  if (input == null) return NaN;

  const raw = normalizeDigits(String(input)).trim();
  if (!raw) return NaN;

  // Logic / boolean literals when unit is digital/logic or boolean expected
  const low = raw.toLowerCase();
  if (low === 'high' || low === 'true' || low === 'on' || low === 'عالي') return 1;
  if (low === 'low' || low === 'false' || low === 'off' || low === 'منخفض') return 0;

  // Percentage handling: if student wrote "50%" and expectedUnit is '' (ratio), keep 50 if unit is '%'
  if (raw.endsWith('%') && expectedUnit && expectedUnit !== '%') {
    const n = parseEng(raw.slice(0, -1));
    return Number.isFinite(n) ? n / 100 : NaN;
  }

  const parsed = parseEng(raw);
  if (Number.isFinite(parsed)) return parsed;
  return raw;
}

/**
 * Compute relative and absolute error between actual and expected numeric values.
 */
export function computeError(actual, expected) {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
    return { errorAbs: NaN, errorRel: NaN, errorPct: NaN };
  }
  const errorAbs = Math.abs(actual - expected);
  const denom = Math.abs(expected);
  const errorRel = denom > 1e-15 ? errorAbs / denom : (errorAbs <= 1e-12 ? 0 : Infinity);
  const errorPct = Number.isFinite(errorRel) ? errorRel * 100 : Infinity;
  return { errorAbs, errorRel, errorPct };
}

/**
 * Check a student or simulated reading against `expect` and `tol`.
 * @param {unknown} actual
 * @param {number|string|boolean|Array|{fn:Function}} expect
 * @param {{rel?:number, abs?:number}} [tol]
 * @param {object} [context]
 */
export function checkTolerance(actual, expect, tol = { rel: 0.05 }, context = {}) {
  // Custom predicate function
  if (expect && typeof expect === 'object' && !Array.isArray(expect) && typeof expect.fn === 'function') {
    const res = expect.fn(actual, context);
    if (typeof res === 'boolean') {
      return {
        ok: res,
        actual,
        expected: expect.label ?? 'custom',
        errorAbs: res ? 0 : NaN,
        errorRel: res ? 0 : NaN,
        errorPct: res ? 0 : NaN,
      };
    }
    return {
      ok: Boolean(res?.ok),
      actual,
      expected: res?.expected ?? expect.label ?? 'custom',
      errorAbs: res?.errorAbs ?? NaN,
      errorRel: res?.errorRel ?? NaN,
      errorPct: res?.errorPct ?? NaN,
      reason: res?.reason,
    };
  }

  // Array comparison (e.g., truth table output vector)
  if (Array.isArray(expect)) {
    if (!Array.isArray(actual) || actual.length !== expect.length) {
      return {
        ok: false,
        actual,
        expected: expect,
        errorAbs: NaN,
        errorRel: NaN,
        errorPct: NaN,
        reason: {
          ar: `عدد القيم المتوقع ${expect.length} لكن المستلم ${Array.isArray(actual) ? actual.length : 0}.`,
          en: `Expected ${expect.length} values, got ${Array.isArray(actual) ? actual.length : 0}.`,
        },
      };
    }
    const items = expect.map((exp, idx) => checkTolerance(actual[idx], exp, tol, context));
    const ok = items.every((r) => r.ok);
    return { ok, actual, expected: expect, items, errorAbs: 0, errorRel: 0, errorPct: 0 };
  }

  // Boolean / string exact match
  if (typeof expect === 'boolean' || typeof expect === 'string') {
    const aNorm = normalizeDigits(String(actual)).trim().toLowerCase();
    const eNorm = normalizeDigits(String(expect)).trim().toLowerCase();
    const ok = aNorm === eNorm || (typeof expect === 'boolean' && ((expect && aNorm === '1') || (!expect && aNorm === '0')));
    return { ok, actual, expected: expect, errorAbs: ok ? 0 : 1, errorRel: ok ? 0 : 1, errorPct: ok ? 0 : 100 };
  }

  // Numeric tolerance check
  const numActual = typeof actual === 'number' ? actual : parseLabValue(actual, context.unit);
  if (!Number.isFinite(numActual) || !Number.isFinite(expect)) {
    return {
      ok: false,
      actual,
      expected: expect,
      errorAbs: NaN,
      errorRel: NaN,
      errorPct: NaN,
      reason: {
        ar: 'قيمة غير رقمية أو غير صالحة.',
        en: 'Invalid or non-numeric value.',
      },
    };
  }

  const { errorAbs, errorRel, errorPct } = computeError(numActual, expect);
  const relLimit = tol?.rel !== undefined ? tol.rel : (tol?.abs !== undefined ? 0 : 0.05);
  const absLimit = tol?.abs !== undefined ? tol.abs : (expect === 0 ? 1e-6 : 0);
  const allowed = Math.max(absLimit, Math.abs(expect) * relLimit);
  const ok = errorAbs <= allowed + 1e-15;

  return {
    ok,
    actual: numActual,
    expected: expect,
    allowed,
    errorAbs,
    errorRel,
    errorPct,
    reason: ok
      ? undefined
      : {
          ar: `القيمة ${formatEng(numActual, context.unit)} خارج السماحية (المتوقع ${formatEng(expect, context.unit)}، الخطأ ${errorPct.toFixed(2)}%).`,
          en: `Value ${formatEng(numActual, context.unit)} out of tolerance (expected ${formatEng(expect, context.unit)}, error ${errorPct.toFixed(2)}%).`,
        },
  };
}

// ---------- Signal & Waveform Extraction Helpers ----------

/** Trapezoidal integral of y(t). */
function integrateTrap(t, y, startIdx = 0, endIdx = t.length - 1) {
  let sum = 0;
  for (let i = startIdx; i < endIdx; i++) {
    const dt = t[i + 1] - t[i];
    if (dt > 0) sum += 0.5 * (y[i] + y[i + 1]) * dt;
  }
  return sum;
}

/** Linear interpolation of y(t) at target time tq. */
export function interpAt(t, y, tq) {
  if (!t || !t.length) return NaN;
  if (tq <= t[0]) return y[0];
  if (tq >= t[t.length - 1]) return y[y.length - 1];
  let lo = 0;
  let hi = t.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t[mid] <= tq) lo = mid;
    else hi = mid;
  }
  const dt = t[hi] - t[lo];
  if (dt <= 0) return y[lo];
  const alpha = (tq - t[lo]) / dt;
  return y[lo] + alpha * (y[hi] - y[lo]);
}

/** Compute waveform metrics over [tStart, tEnd] from transient arrays. */
export function measureWaveform(t, y, opts = {}) {
  if (!t || !y || t.length < 2 || y.length < 2) {
    return { ok: false, error: 'Insufficient waveform samples' };
  }
  const tStart = opts.tStart ?? t[0];
  const tEnd = opts.tEnd ?? t[t.length - 1];

  let i0 = 0;
  while (i0 < t.length - 2 && t[i0] < tStart) i0++;
  let i1 = t.length - 1;
  while (i1 > i0 + 1 && t[i1] > tEnd) i1--;

  const span = t[i1] - t[i0];
  if (span <= 0) return { ok: false, error: 'Zero time span' };

  let vmin = Infinity;
  let vmax = -Infinity;
  for (let i = i0; i <= i1; i++) {
    if (y[i] < vmin) vmin = y[i];
    if (y[i] > vmax) vmax = y[i];
  }
  const vpp = vmax - vmin;
  const vavg = integrateTrap(t, y, i0, i1) / span;

  // RMS via trapezoidal integration of y^2
  let sumSq = 0;
  for (let i = i0; i < i1; i++) {
    const dt = t[i + 1] - t[i];
    if (dt > 0) sumSq += 0.5 * (y[i] * y[i] + y[i + 1] * y[i + 1]) * dt;
  }
  const vrms = Math.sqrt(Math.max(0, sumSq / span));
  const vrmsAc = Math.sqrt(Math.max(0, vrms * vrms - vavg * vavg));

  // Frequency & duty cycle via mid-level crossings with small hysteresis
  const mid = opts.threshold ?? (vmin + vmax) * 0.5;
  const hyst = Math.max(1e-6, vpp * 0.05);
  const risingTimes = [];
  const fallingTimes = [];
  let state = y[i0] >= mid ? 1 : 0;

  for (let i = i0 + 1; i <= i1; i++) {
    const prev = y[i - 1];
    const curr = y[i];
    if (state === 0 && curr >= mid + hyst) {
      // linear interp crossing at mid
      const frac = curr !== prev ? (mid - prev) / (curr - prev) : 0;
      const tc = t[i - 1] + Math.max(0, Math.min(1, frac)) * (t[i] - t[i - 1]);
      risingTimes.push(tc);
      state = 1;
    } else if (state === 1 && curr <= mid - hyst) {
      const frac = curr !== prev ? (mid - prev) / (curr - prev) : 0;
      const tc = t[i - 1] + Math.max(0, Math.min(1, frac)) * (t[i] - t[i - 1]);
      fallingTimes.push(tc);
      state = 0;
    }
  }

  let period = NaN;
  let freq = NaN;
  if (risingTimes.length >= 2) {
    const periods = [];
    for (let k = 1; k < risingTimes.length; k++) {
      periods.push(risingTimes[k] - risingTimes[k - 1]);
    }
    period = periods.reduce((a, b) => a + b, 0) / periods.length;
    freq = period > 0 ? 1 / period : NaN;
  }

  // Duty cycle: fraction of time above mid
  let highTime = 0;
  for (let i = i0; i < i1; i++) {
    const dt = t[i + 1] - t[i];
    if (0.5 * (y[i] + y[i + 1]) >= mid) highTime += dt;
  }
  const duty = highTime / span;

  // Rise time (10% to 90% on first clean rising transition)
  let rise = NaN;
  if (vpp > 1e-9) {
    const v10 = vmin + 0.1 * vpp;
    const v90 = vmin + 0.9 * vpp;
    let t10 = NaN;
    for (let i = i0 + 1; i <= i1; i++) {
      if (y[i - 1] < v10 && y[i] >= v10) {
        t10 = t[i - 1] + ((v10 - y[i - 1]) / (y[i] - y[i - 1])) * (t[i] - t[i - 1]);
      }
      if (!Number.isNaN(t10) && y[i - 1] < v90 && y[i] >= v90) {
        const t90 = t[i - 1] + ((v90 - y[i - 1]) / (y[i] - y[i - 1])) * (t[i] - t[i - 1]);
        rise = t90 - t10;
        break;
      }
    }
  }

  // Step time constant tau (time from t0 to reach 63.212% of final step)
  let tau = NaN;
  if (opts.stepTarget !== undefined || vpp > 1e-9) {
    const yStart = y[i0];
    const yEnd = opts.stepTarget ?? y[i1];
    const target63 = yStart + 0.6321205588 * (yEnd - yStart);
    const rising = yEnd >= yStart;
    for (let i = i0 + 1; i <= i1; i++) {
      if ((rising && y[i - 1] < target63 && y[i] >= target63) || (!rising && y[i - 1] > target63 && y[i] <= target63)) {
        const frac = (target63 - y[i - 1]) / (y[i] - y[i - 1]);
        tau = t[i - 1] + frac * (t[i] - t[i - 1]) - t[i0];
        break;
      }
    }
  }

  return {
    ok: true,
    vmin,
    vmax,
    vpp,
    vavg,
    vrms,
    vrms_ac: vrmsAc,
    ripple: vpp,
    freq,
    period,
    duty,
    dutyPct: duty * 100,
    rise,
    tau,
  };
}

/** Extract AC sweep metrics (magnitude, dB, phase, -3 dB cutoff, resonance f0, Q, BW). */
export function measureAC(acResult, net, refNet = null) {
  const f = acResult?.f;
  const node = acResult?.v?.[net];
  if (!f || !node || !f.length) return { ok: false, error: `Missing AC node ${net}` };

  const ref = refNet ? acResult?.v?.[refNet] : null;
  const mag = new Float64Array(f.length);
  const db = new Float64Array(f.length);
  const phaseDeg = new Float64Array(f.length);

  let maxMag = -Infinity;
  let maxIdx = 0;
  let minMag = Infinity;
  let minIdx = 0;

  for (let i = 0; i < f.length; i++) {
    const re = node.re[i];
    const im = node.im[i];
    let m = Math.hypot(re, im);
    let ph = Math.atan2(im, re);
    if (ref) {
      const rm = Math.hypot(ref.re[i], ref.im[i]);
      m = rm > 1e-18 ? m / rm : 0;
      ph -= Math.atan2(ref.im[i], ref.re[i]);
    }
    mag[i] = m;
    db[i] = 20 * Math.log10(Math.max(m, 1e-15));
    // wrap phase to (-180, 180]
    let deg = (ph * 180) / Math.PI;
    while (deg <= -180) deg += 360;
    while (deg > 180) deg -= 360;
    phaseDeg[i] = deg;

    if (m > maxMag) {
      maxMag = m;
      maxIdx = i;
    }
    if (m < minMag) {
      minMag = m;
      minIdx = i;
    }
  }

  let peakDb = db[maxIdx];
  let fPeak = f[maxIdx];
  const fValley = f[minIdx];

  // Quadratic peak refinement on log10(f) when interior maximum exists
  if (maxIdx > 0 && maxIdx < f.length - 1) {
    const y0 = db[maxIdx - 1];
    const y1 = db[maxIdx];
    const y2 = db[maxIdx + 1];
    const denom = y0 - 2 * y1 + y2;
    if (denom < -1e-12) {
      const delta = 0.5 * (y0 - y2) / denom;
      if (Math.abs(delta) <= 1) {
        const lf1 = Math.log10(f[maxIdx]);
        const stepLf = delta >= 0
          ? Math.log10(f[maxIdx + 1]) - lf1
          : lf1 - Math.log10(f[maxIdx - 1]);
        fPeak = 10 ** (lf1 + delta * stepLf);
        peakDb = y1 - 0.25 * (y0 - y2) * delta;
        maxMag = 10 ** (peakDb / 20);
      }
    }
  }

  // Find -3 dB frequencies around peak (supports lowpass, highpass, bandpass)
  const targetDb = peakDb - 3.0102999566;
  const crossings = [];
  for (let i = 1; i < f.length; i++) {
    const d0 = db[i - 1] - targetDb;
    const d1 = db[i] - targetDb;
    if ((d0 <= 0 && d1 >= 0) || (d0 >= 0 && d1 <= 0)) {
      if (d1 !== d0) {
        const alpha = (0 - d0) / (d1 - d0);
        // Log-frequency interpolation for Bode plots
        const logF = Math.log10(f[i - 1]) + alpha * (Math.log10(f[i]) - Math.log10(f[i - 1]));
        crossings.push(10 ** logF);
      } else {
        crossings.push(f[i]);
      }
    }
  }

  const fc = crossings.length === 1 ? crossings[0] : (crossings[0] ?? NaN);
  const bw = crossings.length >= 2 ? crossings[crossings.length - 1] - crossings[0] : NaN;
  const qFactor = Number.isFinite(bw) && bw > 0 ? fPeak / bw : NaN;

  return {
    ok: true,
    f,
    mag,
    db,
    phaseDeg,
    peakMag: maxMag,
    peakDb,
    fPeak,
    fValley,
    fc,
    fcLow: crossings[0] ?? NaN,
    fcHigh: crossings.length >= 2 ? crossings[crossings.length - 1] : NaN,
    bw,
    qFactor,
    atFreq(fq) {
      const idx = f.findIndex((fv) => fv >= fq);
      if (idx <= 0) return { mag: mag[0], db: db[0], phaseDeg: phaseDeg[0] };
      if (idx >= f.length) return { mag: mag[f.length - 1], db: db[f.length - 1], phaseDeg: phaseDeg[f.length - 1] };
      const lf0 = Math.log10(f[idx - 1]);
      const lf1 = Math.log10(f[idx]);
      const a = lf1 !== lf0 ? (Math.log10(fq) - lf0) / (lf1 - lf0) : 0;
      return {
        mag: mag[idx - 1] + a * (mag[idx] - mag[idx - 1]),
        db: db[idx - 1] + a * (db[idx] - db[idx - 1]),
        phaseDeg: phaseDeg[idx - 1] + a * (phaseDeg[idx] - phaseDeg[idx - 1]),
      };
    },
  };
}

/**
 * Extract a measurement from a simulation result (`op`, `tran`, `ac`, `dc`, `digital`, or `instruments`).
 * `target` can be a string like `"v:out"`, `"vd:a,b"`, `"i:R1"`, `"tran:out.vpp"`, `"ac:out.fc"`,
 * or a structured object `{ analysis, kind, net, netB, part, metric, t, f, tStart, tEnd, threshold }`.
 */
export function extractMeasurement(simResults, target) {
  if (!simResults) return NaN;
  const spec = typeof target === 'string' ? parseTargetString(target) : target;
  if (!spec) return NaN;

  // Instrument reading direct lookup if UI passed instrument snapshot
  if (simResults.instruments && spec.instrumentId && simResults.instruments[spec.instrumentId]) {
    const m = simResults.instruments[spec.instrumentId];
    return spec.metric ? m[spec.metric] : m.value;
  }

  // DC Operating point
  if (spec.analysis === 'op' || (!spec.analysis && simResults.op && ['v', 'vd', 'i', 'p'].includes(spec.kind))) {
    const op = simResults.op;
    if (!op) return NaN;
    if (spec.kind === 'v') return op.v?.[spec.net] ?? (spec.net === '0' ? 0 : NaN);
    if (spec.kind === 'vd') {
      const va = spec.net === '0' ? 0 : op.v?.[spec.net];
      const vb = spec.netB === '0' ? 0 : op.v?.[spec.netB];
      return Number.isFinite(va) && Number.isFinite(vb) ? va - vb : NaN;
    }
    if (spec.kind === 'i') return op.i?.[spec.part] ?? NaN;
    if (spec.kind === 'p') {
      if (op.p && op.p[spec.part] !== undefined) return op.p[spec.part];
      return NaN;
    }
  }

  // Transient
  if (spec.analysis === 'tran' || (!spec.analysis && simResults.tran && spec.metric)) {
    const tran = simResults.tran;
    if (!tran || !tran.t) return NaN;
    let y;
    if (spec.kind === 'i') {
      y = tran.i?.[spec.part];
    } else if (spec.kind === 'vd') {
      const va = tran.v?.[spec.net];
      const vb = tran.v?.[spec.netB];
      if (va && vb) {
        y = new Float64Array(va.length);
        for (let k = 0; k < va.length; k++) y[k] = va[k] - vb[k];
      }
    } else {
      y = tran.v?.[spec.net];
    }
    if (!y) return NaN;
    if (spec.metric === 'at_t' && Number.isFinite(spec.t)) {
      return interpAt(tran.t, y, spec.t);
    }
    const stats = measureWaveform(tran.t, y, spec);
    return stats.ok ? stats[spec.metric] : NaN;
  }

  // AC Sweep
  if (spec.analysis === 'ac') {
    const acStats = measureAC(simResults.ac, spec.net, spec.refNet);
    if (!acStats.ok) return NaN;
    if (spec.metric === 'mag_at_f' && Number.isFinite(spec.f)) return acStats.atFreq(spec.f).mag;
    if (spec.metric === 'db_at_f' && Number.isFinite(spec.f)) return acStats.atFreq(spec.f).db;
    if (spec.metric === 'phase_at_f' && Number.isFinite(spec.f)) return acStats.atFreq(spec.f).phaseDeg;
    return acStats[spec.metric];
  }

  // DC Sweep
  if (spec.analysis === 'dc') {
    const dc = simResults.dc;
    if (!dc || !dc.x) return NaN;
    const arr = spec.kind === 'i' ? dc.i?.[spec.part] : dc.v?.[spec.net];
    if (!arr) return NaN;
    if (spec.metric === 'at_x' && Number.isFinite(spec.x)) return interpAt(dc.x, arr, spec.x);
    if (spec.metric === 'max') return Math.max(...arr);
    if (spec.metric === 'min') return Math.min(...arr);
  }

  // Digital
  if (spec.analysis === 'digital' || spec.kind === 'd') {
    const dig = simResults.digital;
    if (!dig) return NaN;
    if (spec.kind === 'seg7') return dig.display?.[spec.part];
    return dig.signals?.[spec.net];
  }

  return NaN;
}

/** Parse shorthand target strings like "v:out", "vd:a,b", "i:R1", "tran:out.vpp", "ac:out.fc". */
export function parseTargetString(str) {
  if (typeof str !== 'string') return null;
  const s = str.trim();
  const [left, metric] = s.split('.');
  const parts = left.split(':');
  if (parts.length === 2) {
    const [head, body] = parts;
    if (head === 'v' || head === 'i' || head === 'p' || head === 'd' || head === 'seg7') {
      return {
        analysis: metric ? 'tran' : (head === 'd' || head === 'seg7' ? 'digital' : 'op'),
        kind: head,
        net: head === 'v' || head === 'd' ? body : undefined,
        part: head === 'i' || head === 'p' || head === 'seg7' ? body : undefined,
        metric,
      };
    }
    if (head === 'vd') {
      const [net, netB] = body.split(',');
      return { analysis: metric ? 'tran' : 'op', kind: 'vd', net, netB, metric };
    }
    if (head === 'tran' || head === 'ac' || head === 'dc') {
      return { analysis: head, kind: 'v', net: body, metric: metric || 'vavg' };
    }
  }
  return { analysis: 'op', kind: 'v', net: s };
}

/**
 * Grade a single lab step against student input and/or live simulation results.
 * @param {object} step - lab step object
 * @param {unknown} studentInput - student-typed answer or instrument reading
 * @param {object} [simResults] - optional simulation outputs { op, tran, ac, dc, digital, instruments }
 */
export function gradeStep(step, studentInput, simResults = null) {
  if (!step?.check) return { ok: true, skipped: true };
  const chk = step.check;

  // If check is 'answer' or 'param' or student supplied a manual reading for 'measure'
  let actual = studentInput;
  if (actual === undefined || actual === null || actual === '') {
    if (chk.kind === 'analyze' || chk.kind === 'measure') {
      actual = extractMeasurement(simResults, chk.target);
    }
  } else {
    actual = parseLabValue(actual, chk.unit);
  }

  let expected = chk.expect;
  if (expected && typeof expected === 'object' && !Array.isArray(expected) && typeof expected.fromSim === 'function') {
    expected = expected.fromSim(simResults);
  }

  return checkTolerance(actual, expected, chk.tol, {
    unit: chk.unit,
    step,
    simResults,
  });
}

/**
 * Grade a post-lab discussion question.
 * @param {{q:{ar,en}, answer:number|string|boolean|{fn:Function}, tol?:{rel?,abs?}, unit?:string}} question
 * @param {unknown} studentAnswer
 */
export function gradeQuestion(question, studentAnswer) {
  const actual = parseLabValue(studentAnswer, question.unit || '');
  return checkTolerance(actual, question.answer, question.tol ?? { rel: 0.05 }, {
    unit: question.unit || '',
    question,
  });
}

/**
 * Map a netlist compiled by A05 `compile(doc)` and run all analyses needed by a lab
 * headlessly in Node 22 using A02/A03/A04.
 *
 * @param {object} lab - lab module default export
 * @param {object} engines - { compile, createCircuit, devices, createDigital, parts }
 * @returns {{ ok:boolean, skipped?:boolean, reason?:string, steps:object[], questions:object[], simResults?:object }}
 */
export function gradeLabHeadless(lab, engines) {
  if (!engines || typeof engines.compile !== 'function') {
    return { ok: false, skipped: true, reason: 'A05 compile() not available yet', steps: [], questions: [] };
  }

  const compiled = engines.compile(lab.circuit);
  if (!compiled?.ok) {
    return {
      ok: false,
      reason: `Compile failed: ${JSON.stringify(compiled?.errors || [])}`,
      steps: [],
      questions: [],
    };
  }

  // Remap pin/net targets if needed via compiled.nets / compiled.partMap
  const simResults = {};
  const hasAnalog = (compiled.analog?.elements?.length ?? 0) > 0;
  const hasDigital = (compiled.digital?.gates?.length ?? 0) > 0;

  if (hasAnalog) {
    if (typeof engines.createCircuit !== 'function' || !engines.devices) {
      return { ok: false, skipped: true, reason: 'A02/A03 analog engines not available yet', steps: [], questions: [] };
    }
    const ckt = engines.createCircuit(compiled.analog, { devices: engines.devices });

    // Run OP
    const op = ckt.op?.();
    if (op?.ok) simResults.op = op;

    // Run requested analyses from lab.sim or step checks
    const simSpec = lab.circuit?.sim || {};
    if (simSpec.tstop) {
      const tran = ckt.tran?.({
        tstop: simSpec.tstop,
        tstep: simSpec.tstep ?? simSpec.tstop / 500,
        tmax: simSpec.tmax,
        uic: simSpec.uic,
        method: simSpec.method,
      });
      if (tran?.ok) simResults.tran = tran;
    }
    if (simSpec.ac) {
      const ac = ckt.ac?.(simSpec.ac);
      if (ac?.ok) simResults.ac = ac;
    }
    if (simSpec.dc) {
      const dc = ckt.dc?.(simSpec.dc);
      if (dc?.ok) simResults.dc = dc;
    }
  }

  if (hasDigital) {
    if (typeof engines.createDigital !== 'function') {
      return { ok: false, skipped: true, reason: 'A04 digital engine not available yet', steps: [], questions: [] };
    }
    const dig = engines.createDigital(compiled.digital, { parts: engines.parts });
    const tEnd = lab.circuit?.sim?.tstop ?? 1e-3;
    dig.advanceTo?.(tEnd);
    const signals = {};
    for (const sig of compiled.digital.signals || []) {
      signals[sig] = dig.get(sig);
    }
    simResults.digital = { signals, display: {}, instance: dig };
  }

  const stepResults = (lab.steps || [])
    .filter((s) => s.check)
    .map((step) => {
      // For headless verification of 'analyze' and 'measure' steps, evaluate extracted sim metric
      if (step.check.kind === 'analyze' || step.check.kind === 'measure') {
        const val = extractMeasurement(simResults, step.check.target);
        const res = checkTolerance(val, step.check.expect, step.check.tol, { unit: step.check.unit, step, simResults });
        return { id: step.id, ...res };
      }
      // For 'answer' or 'param', verify the expected answer passes its own check
      const res = checkTolerance(step.check.expect, step.check.expect, step.check.tol, { unit: step.check.unit });
      return { id: step.id, ...res };
    });

  const questionResults = (lab.questions || []).map((q, idx) => {
    const res = checkTolerance(q.answer, q.answer, q.tol ?? { rel: 0.05 }, { unit: q.unit || '' });
    return { index: idx, ...res };
  });

  const allOk = stepResults.every((r) => r.ok) && questionResults.every((r) => r.ok);
  return {
    ok: allOk,
    steps: stepResults,
    questions: questionResults,
    simResults,
  };
}
