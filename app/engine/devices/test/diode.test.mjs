import test from 'node:test';
import assert from 'node:assert/strict';
import { devices, models } from '../index.js';
import { buildMicroCircuit, vt } from './_solver.mjs';

test('1N4148 Shockley I-V matches analytic curve at 3 current points', () => {
  const m = models['1N4148'];
  const vte = m.N * vt();
  const currents = [1e-4, 5e-3, 30e-3];

  for (const targetI of currents) {
    const ckt = buildMicroCircuit({
      elements: [
        { id: 'I1', type: 'IDC', nodes: ['0', 'a'], params: { I: targetI } },
        { id: 'D1', type: 'D', nodes: ['a', '0'], params: { model: '1N4148' } },
      ],
    }, devices);
    const res = ckt.op();
    assert.equal(res.ok, true);
    const expectedV = vte * Math.log(targetI / m.IS + 1) + targetI * m.RS;
    assert.ok(Math.abs(res.v.a - expectedV) < 1e-6, `I=${targetI}: got ${res.v.a} vs ${expectedV}`);
    assert.ok(Math.abs(res.probes.D1.i[0] - targetI) < 1e-9);
  }
});

test('1N4007 half-wave rectifier with junction capacitance and AC', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['in', '0'], params: { VO: 0, VA: 12, f: 50 } },
      { id: 'D1', type: 'D', nodes: ['in', 'out'], params: { model: '1N4007' } },
      { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C: 100e-6 } },
      { id: 'R1', type: 'R', nodes: ['out', '0'], params: { R: 1000 } },
    ],
  }, devices);
  const tran = ckt.tran({ tstop: 25e-3, tstep: 0.2e-3 });
  assert.equal(tran.ok, true);
  const vPeak = Math.max(...tran.history.map((h) => h.v.out));
  assert.ok(vPeak > 10.5 && vPeak < 11.4, `Rectified peak=${vPeak}`);
});

test('1N4733A Zener knee and 5.1 V regulation', () => {
  // Check regulation at Izt = 49 mA: Vin = 10 V, R = (10 - 5.1) / 0.049 = 100 ohm
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['in', '0'], params: { V: 10 } },
      { id: 'R1', type: 'R', nodes: ['in', 'k'], params: { R: 100 } },
      { id: 'DZ1', type: 'ZD', nodes: ['0', 'k'], params: { model: '1N4733A' } },
    ],
  }, devices);
  const res = ckt.op();
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.v.k - 5.1) < 0.03, `Zener Vz=${res.v.k}`);

  // Below knee (Vin = 3 V): almost zero Zener current, V(k) ~ 3 V
  ckt.setParam('V1', 'V', 3);
  const resLow = ckt.op();
  assert.equal(resLow.ok, true);
  assert.ok(Math.abs(resLow.v.k - 3.0) < 1e-4, `Below knee V(k)=${resLow.v.k}`);
});

test('LED color forward voltages, light output, and overcurrent warning', () => {
  const targets = [
    ['red', 1.80, 0.12],
    ['yellow', 2.00, 0.15],
    ['green', 2.10, 0.15],
    ['blue', 3.00, 0.15],
    ['white', 3.12, 0.20],
  ];
  for (const [color, vfNom, tol] of targets) {
    const ckt = buildMicroCircuit({
      elements: [
        { id: 'I1', type: 'IDC', nodes: ['0', 'a'], params: { I: 0.015 } },
        { id: 'L1', type: 'LED', nodes: ['a', '0'], params: { color } },
      ],
    }, devices);
    const res = ckt.op();
    assert.equal(res.ok, true);
    assert.ok(Math.abs(res.v.a - vfNom) < tol, `${color} Vf=${res.v.a}`);
    assert.ok(res.probes.L1.light > 0.85 && res.probes.L1.light <= 1.0, `${color} light=${res.probes.L1.light}`);
    assert.equal(res.probes.L1.over, undefined);
  }

  // Over-current LED (5 V directly across LED -> >30 mA)
  const cktOver = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['a', '0'], params: { V: 5 } },
      { id: 'L1', type: 'LED', nodes: ['a', '0'], params: { color: 'red' } },
    ],
  }, devices);
  const resOver = cktOver.op();
  assert.equal(resOver.ok, true);
  assert.equal(resOver.probes.L1.over?.code, 'OVER_CURRENT');
});

test('LAMP temperature-dependent resistance, rated power, and thermal warm-up', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['n1', '0'], params: { V: 12 } },
      { id: 'LMP1', type: 'LAMP', nodes: ['n1', '0'], params: { Vr: 12, Pr: 5 } },
    ],
  }, devices);

  const opRated = ckt.op();
  assert.equal(opRated.ok, true);
  assert.ok(Math.abs(opRated.probes.LMP1.p - 5.0) < 0.01, `Rated P=${opRated.probes.LMP1.p}`);
  assert.ok(Math.abs(opRated.probes.LMP1.light - 1.0) < 0.01);

  // Cold voltage (0.5 V): filament resistance is much lower than R_hot = 28.8 ohm
  ckt.setParam('V1', 'V', 0.5);
  const opCold = ckt.op();
  const rCold = 0.5 / opCold.probes.LMP1.i[0];
  assert.ok(rCold < 5, `Cold R=${rCold} should be << R_hot=28.8`);
  assert.equal(opCold.probes.LMP1.light, 0);

  // Transient thermal warm-up from cold at 12 V step
  const cktTran = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VPULSE', nodes: ['n1', '0'], params: { V1: 0, V2: 12, TD: 0, TR: 1e-6, TF: 1e-6, PW: 0.2, PER: 0.4 } },
      { id: 'LMP1', type: 'LAMP', nodes: ['n1', '0'], params: { Vr: 12, Pr: 5 } },
    ],
  }, devices);
  const tran = cktTran.tran({ tstop: 0.1, tstep: 2e-3 });
  assert.equal(tran.ok, true);
  const iEarly = tran.history[1].probes.LMP1.i[0];
  const iLate = tran.last.probes.LMP1.i[0];
  assert.ok(iEarly > iLate * 2, `Inrush iEarly=${iEarly} > 2*iLate=${iLate}`);
});
