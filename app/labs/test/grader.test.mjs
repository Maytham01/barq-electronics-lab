import test from 'node:test';
import assert from 'node:assert/strict';

import { parseEng, formatEng } from '../units.js';
import {
  normalizeDigits,
  parseLabValue,
  checkTolerance,
  measureWaveform,
  measureAC,
  extractMeasurement,
  gradeStep,
  gradeQuestion,
} from '../grader.js';

test('units: parseEng & formatEng follow CONTRACT §2', () => {
  assert.equal(parseEng('4.7k'), 4700);
  assert.equal(parseEng('4.7 kΩ'), 4700);
  assert.equal(parseEng('1meg'), 1e6);
  assert.equal(parseEng('2.2M'), 2.2e6);
  assert.equal(parseEng('100mA'), 0.1);
  assert.equal(parseEng('10uF'), 1e-5);
  assert.equal(parseEng('10µF'), 1e-5);
  assert.equal(parseEng('100n'), 1e-7);
  assert.equal(parseEng('47pF'), 47e-12);
  assert.equal(parseEng('1.5GHz'), 1.5e9);
  assert.equal(normalizeDigits('٤٫٧'), '4.7');
  assert.equal(parseLabValue('٤٫٧k'), 4700);
  assert.equal(formatEng(4700, 'Ω'), '4.7 kΩ');
  assert.equal(formatEng(0.005, 'A'), '5 mA');
});

test('grader: checkTolerance numeric, custom fn, array, boolean', () => {
  const r1 = checkTolerance('4.75k', 4700, { rel: 0.02 }, { unit: 'Ω' });
  assert.equal(r1.ok, true);
  assert.ok(r1.errorPct < 2);

  const r2 = checkTolerance(5200, 4700, { rel: 0.02 }, { unit: 'Ω' });
  assert.equal(r2.ok, false);
  assert.ok(r2.reason.ar && r2.reason.en);

  const r3 = checkTolerance(0.0001, 0, { abs: 0.005 }, { unit: 'V' });
  assert.equal(r3.ok, true);

  const r4 = checkTolerance(3.2, { label: '1..5', fn: (v) => v > 1 && v < 5 }, {});
  assert.equal(r4.ok, true);

  const r5 = checkTolerance([0, 1, 1], [0, 1, 1], { abs: 0 });
  assert.equal(r5.ok, true);

  const r6 = checkTolerance('false', false, {});
  assert.equal(r6.ok, true);
  assert.equal(parseLabValue('HIGH'), 1);
  assert.equal(parseLabValue('LOW'), 0);
});

test('grader: measureWaveform extracts vpp, vavg, vrms, freq, duty, tau', () => {
  // 1) Sine wave 5 V amplitude, 1 kHz over 10 ms
  const n = 2001;
  const t = new Float64Array(n);
  const y = new Float64Array(n);
  const f = 1000;
  for (let i = 0; i < n; i++) {
    t[i] = (i / (n - 1)) * 0.01;
    y[i] = 2 + 5 * Math.sin(2 * Math.PI * f * t[i]);
  }
  const s = measureWaveform(t, y);
  assert.equal(s.ok, true);
  assert.ok(Math.abs(s.vpp - 10) < 0.05);
  assert.ok(Math.abs(s.vavg - 2) < 0.05);
  assert.ok(Math.abs(s.vrms_ac - 5 / Math.SQRT2) < 0.1);
  assert.ok(Math.abs(s.freq - 1000) < 5);
  assert.ok(Math.abs(s.dutyPct - 50) < 2);

  // 2) RC step response V(t) = 5*(1 - exp(-t/1ms))
  const tStep = new Float64Array(1001);
  const yStep = new Float64Array(1001);
  for (let i = 0; i < 1001; i++) {
    tStep[i] = (i / 1000) * 0.006;
    yStep[i] = 5 * (1 - Math.exp(-tStep[i] / 0.001));
  }
  const rs = measureWaveform(tStep, yStep, { stepTarget: 5 });
  assert.ok(Math.abs(rs.tau - 0.001) < 2e-5);
});

test('grader: measureAC extracts cutoff fc, peak, resonance Q & BW', () => {
  // 1st-order LPF H(jw) = 1 / (1 + j*(f/fc)), fc = 1591.55 Hz
  const fcTrue = 1591.5494;
  const pts = 240;
  const f = new Float64Array(pts);
  const re = new Float64Array(pts);
  const im = new Float64Array(pts);
  for (let i = 0; i < pts; i++) {
    const fq = 20 * 10 ** ((i / (pts - 1)) * 4); // 20 Hz .. 200 kHz
    f[i] = fq;
    const u = fq / fcTrue;
    const denom = 1 + u * u;
    re[i] = 1 / denom;
    im[i] = -u / denom;
  }
  const ac = measureAC({ f, v: { vout: { re, im } } }, 'vout');
  assert.equal(ac.ok, true);
  assert.ok(Math.abs(ac.fc - fcTrue) / fcTrue < 0.02);
  const atFc = ac.atFreq(fcTrue);
  assert.ok(Math.abs(atFc.phaseDeg - -45) < 1);
  assert.ok(Math.abs(atFc.db - -3.01) < 0.15);

  // Series RLC bandpass H(jw) = 1 / (1 + j*Q*(f/f0 - f0/f)), f0=1591.55, Q=10
  const re2 = new Float64Array(pts);
  const im2 = new Float64Array(pts);
  const Q = 10;
  for (let i = 0; i < pts; i++) {
    const x = Q * (f[i] / fcTrue - fcTrue / f[i]);
    const denom = 1 + x * x;
    re2[i] = 1 / denom;
    im2[i] = -x / denom;
  }
  const rlc = measureAC({ f, v: { vr: { re: re2, im: im2 } } }, 'vr');
  assert.ok(Math.abs(rlc.fPeak - fcTrue) / fcTrue < 0.03);
  assert.ok(Math.abs(rlc.qFactor - 10) < 0.6);
});

test('grader: extractMeasurement, gradeStep, gradeQuestion', () => {
  const sim = {
    op: { v: { vn: 6.0, va: 12.0 }, i: { R1: 0.006 } },
    digital: { signals: { y_and: 0, y_xor: 1 } },
  };
  assert.equal(extractMeasurement(sim, 'v:vn'), 6.0);
  assert.equal(extractMeasurement(sim, 'vd:va,vn'), 6.0);
  assert.equal(extractMeasurement(sim, 'i:R1'), 0.006);
  assert.equal(extractMeasurement(sim, 'd:y_xor'), 1);

  const step = {
    id: 's1',
    check: { kind: 'measure', target: 'i:R1', expect: 0.006, tol: { rel: 0.03 }, unit: 'A' },
  };
  assert.equal(gradeStep(step, '6 mA', sim).ok, true);
  assert.equal(gradeStep(step, '', sim).ok, true);
  assert.equal(gradeStep(step, '8 mA', sim).ok, false);

  const q = { q: { ar: 'س', en: 'Q' }, answer: 0.036, tol: { rel: 0.03 }, unit: 'W' };
  assert.equal(gradeQuestion(q, '36 mW').ok, true);
  assert.equal(gradeQuestion(q, '50 mW').ok, false);
});
