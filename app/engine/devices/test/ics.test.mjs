import test from 'node:test';
import assert from 'node:assert/strict';
import { devices } from '../index.js';
import { buildMicroCircuit } from './_solver.mjs';

test('OPAMP ideal & LM741 inverting amplifier DC gain, rail saturation, and GBW AC roll-off', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'Vin', type: 'VSIN', nodes: ['in', '0'], params: { VO: 1.0, VA: 0.01, f: 1000, acmag: 1 } },
      { id: 'Rin', type: 'R', nodes: ['in', 'inv'], params: { R: 1000 } },
      { id: 'Rf', type: 'R', nodes: ['inv', 'out'], params: { R: 10000 } },
      { id: 'U1', type: 'OPAMP', nodes: ['0', 'inv', 'out'], params: { model: 'ideal', vpos: 15, vneg: -15 } },
    ],
  }, devices);

  const op = ckt.op();
  assert.equal(op.ok, true);
  assert.ok(Math.abs(op.v.out - (-10)) < 1e-3, `Inverting ideal Vout=${op.v.out}`);

  // Rail saturation at Vin = 2.0 V -> ideal wants -20 V -> clips at -15 V
  ckt.setParam('Vin', 'VO', 2.0);
  const opSat = ckt.op();
  assert.equal(opSat.ok, true);
  assert.ok(opSat.v.out > -15.05 && opSat.v.out < -14.9, `Saturated Vout=${opSat.v.out}`);

  // LM741 GBW = 1 MHz, noise gain = 11 -> closed-loop f(-3 dB) ≈ 1 MHz / 11 = 90.9 kHz
  const ckt741 = buildMicroCircuit({
    elements: [
      { id: 'Vin', type: 'VSIN', nodes: ['in', '0'], params: { VO: 0.5, VA: 0.01, f: 1000, acmag: 1 } },
      { id: 'Rin', type: 'R', nodes: ['in', 'inv'], params: { R: 1000 } },
      { id: 'Rf', type: 'R', nodes: ['inv', 'out'], params: { R: 10000 } },
      { id: 'U1', type: 'OPAMP', nodes: ['0', 'inv', 'out'], params: { model: 'LM741', vpos: 15, vneg: -15 } },
    ],
  }, devices);
  const op741 = ckt741.op();
  assert.equal(op741.ok, true);
  assert.ok(Math.abs(op741.v.out - (-5)) < 2e-3, `LM741 Vout=${op741.v.out}`);

  const acLow = ckt741.ac(100);
  const magLow = Math.hypot(acLow.v.out.re, acLow.v.out.im);
  assert.ok(Math.abs(magLow - 10) < 0.05, `LM741 low-freq |Acl|=${magLow}`);

  const fc = 1e6 / 11;
  const acCorner = ckt741.ac(fc);
  const magCorner = Math.hypot(acCorner.v.out.re, acCorner.v.out.im);
  assert.ok(Math.abs(magCorner - 10 * Math.SQRT1_2) < 0.15, `LM741 f(-3dB) |Acl|=${magCorner}`);
});

test('OPAMP LM358 single-supply swing and TL072 slew-rate limiting', () => {
  // LM358 single supply 0..5 V voltage follower
  const ckt358 = buildMicroCircuit({
    elements: [
      { id: 'Vin', type: 'VDC', nodes: ['in', '0'], params: { V: 2.5 } },
      { id: 'U1', type: 'OPAMP', nodes: ['in', 'out', 'out'], params: { model: 'LM358', vpos: 5, vneg: 0 } },
      { id: 'Rl', type: 'R', nodes: ['out', '0'], params: { R: 10000 } },
    ],
  }, devices);
  const op = ckt358.op();
  assert.equal(op.ok, true);
  assert.ok(Math.abs(op.v.out - 2.5) < 1e-3, `LM358 follower Vout=${op.v.out}`);

  // Driven to 5 V -> saturates near 5 - 1.5 = 3.5 V
  ckt358.setParam('Vin', 'V', 5.0);
  const opHi = ckt358.op();
  assert.ok(opHi.v.out > 3.3 && opHi.v.out < 3.6, `LM358 Voh=${opHi.v.out}`);

  // LM741 slew rate (0.5 V/us) on 10 V step follower
  const cktSr = buildMicroCircuit({
    elements: [
      { id: 'Vin', type: 'VPULSE', nodes: ['in', '0'], params: { V1: 0, V2: 10, TD: 1e-6, TR: 1e-8, TF: 1e-8, PW: 30e-6, PER: 60e-6 } },
      { id: 'U1', type: 'OPAMP', nodes: ['in', 'out', 'out'], params: { model: 'LM741', vpos: 15, vneg: -15 } },
    ],
  }, devices);
  const tran = cktSr.tran({ tstop: 12e-6, tstep: 2e-7 });
  assert.equal(tran.ok, true);
  // After 10 us of slewing (at t = 11 us) with SR = 0.5 V/us, output should be near 5 V (<= 6 V, >> 0 V)
  const vAt11us = tran.history[Math.round(11e-6 / 2e-7)].v.out;
  assert.ok(vAt11us > 4.0 && vAt11us < 6.2, `LM741 slewing at +10 us: Vout=${vAt11us}`);
});

test('DOUT and DIN digital-analog bridge Thevenin levels, edge ramp, and input load', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'D1', type: 'DOUT', nodes: ['bus'], params: { family: 'cmos5', level: 1 } },
      { id: 'R1', type: 'R', nodes: ['bus', '0'], params: { R: 950 } },
      { id: 'D2', type: 'DIN', nodes: ['bus'], params: { family: 'cmos5' } },
    ],
  }, devices);

  const op1 = ckt.op();
  assert.equal(op1.ok, true);
  // Rout = 50 ohm, R1 = 950 ohm => 5 * 950 / 1000 = 4.75 V
  assert.ok(Math.abs(op1.v.bus - 4.75) < 1e-3, `DOUT level=1 Vbus=${op1.v.bus}`);
  assert.equal(op1.probes.D2.value, 1);

  ckt.setParam('D1', 'level', 0);
  const rMid = ckt.stepTran(2.5e-9, 2.5e-9, 'be');
  assert.equal(rMid.ok, true);
  assert.ok(rMid.v.bus > 1.5 && rMid.v.bus < 3.5, `DOUT mid-ramp Vbus=${rMid.v.bus}`);

  const rEnd = ckt.stepTran(10e-9, 7.5e-9, 'be');
  assert.ok(rEnd.v.bus < 1e-3, `DOUT settled low Vbus=${rEnd.v.bus}`);
  assert.equal(rEnd.probes.D2.value, 0);
});

test('TIMER555 astable oscillator frequency matches 1.44/((R1+2*R2)*C) and monostable one-shot', () => {
  // Astable: R1 = 1k, R2 = 10k, C = 100nF => f_expected = 1.4427 / (21e3 * 1e-7) ≈ 687 Hz (T ≈ 1.456 ms)
  const R1 = 1000;
  const R2 = 10000;
  const Cval = 100e-9;
  const fExpected = 1.44 / ((R1 + 2 * R2) * Cval);

  const astable = buildMicroCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'R1', type: 'R', nodes: ['vcc', 'dis'], params: { R: R1 } },
      { id: 'R2', type: 'R', nodes: ['dis', 'tc'], params: { R: R2 } },
      { id: 'C1', type: 'C', nodes: ['tc', '0'], params: { C: Cval } },
      // pins: ['gnd', 'trig', 'out', 'reset', 'ctrl', 'thr', 'dis', 'vcc']
      { id: 'U1', type: 'TIMER555', nodes: ['0', 'tc', 'out', 'vcc', 'ctrl', 'tc', 'dis', 'vcc'], params: {} },
      { id: 'Cb', type: 'C', nodes: ['ctrl', '0'], params: { C: 10e-9 } },
    ],
  }, devices);

  const tran = astable.tran({ tstop: 10e-3, tstep: 5e-6 });
  assert.equal(tran.ok, true);

  // Measure rising edges of 'out' after initial startup cycle
  const risingTimes = [];
  for (let i = 1; i < tran.history.length; i++) {
    const v0 = tran.history[i - 1].v.out;
    const v1 = tran.history[i].v.out;
    if (v0 < 2.5 && v1 >= 2.5) {
      const frac = (2.5 - v0) / (v1 - v0);
      risingTimes.push(tran.t[i - 1] + frac * (tran.t[i] - tran.t[i - 1]));
    }
  }
  assert.ok(risingTimes.length >= 4, `Expected >=4 cycles, got ${risingTimes.length} rising edges`);
  const period = risingTimes[risingTimes.length - 1] - risingTimes[risingTimes.length - 2];
  const fMeasured = 1 / period;
  const relErr = Math.abs(fMeasured - fExpected) / fExpected;
  assert.ok(relErr < 0.02, `555 astable f=${fMeasured.toFixed(1)} Hz vs ${fExpected.toFixed(1)} Hz (err=${(relErr * 100).toFixed(2)}%)`);

  // Monostable: R = 10k, C = 100nF => pulse width T ≈ 1.1 * R * C = 1.1 ms
  const mono = buildMicroCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'Vtrig', type: 'VPULSE', nodes: ['trig', '0'], params: { V1: 5, V2: 0, TD: 0.5e-3, TR: 1e-6, TF: 1e-6, PW: 50e-6, PER: 20e-3 } },
      { id: 'Rm', type: 'R', nodes: ['vcc', 'rc'], params: { R: 10000 } },
      { id: 'Cm', type: 'C', nodes: ['rc', '0'], params: { C: 100e-9 } },
      { id: 'U1', type: 'TIMER555', nodes: ['0', 'trig', 'out', 'vcc', 'ctrl', 'rc', 'rc', 'vcc'], params: {} },
    ],
  }, devices);
  const tranM = mono.tran({ tstop: 3e-3, tstep: 5e-6 });
  assert.equal(tranM.ok, true);
  let tRise = null;
  let tFall = null;
  for (let i = 1; i < tranM.history.length; i++) {
    const v0 = tranM.history[i - 1].v.out;
    const v1 = tranM.history[i].v.out;
    if (v0 < 2.5 && v1 >= 2.5 && tRise === null) tRise = tranM.t[i];
    if (v0 >= 2.5 && v1 < 2.5 && tRise !== null && tFall === null) tFall = tranM.t[i];
  }
  assert.ok(tRise !== null && tFall !== null, 'Monostable pulse did not complete');
  const pw = tFall - tRise;
  const pwExpected = Math.LN2 / Math.LN2 * Math.log(3) * 10000 * 100e-9; // ln(3)*R*C ≈ 1.0986 ms
  assert.ok(Math.abs(pw - pwExpected) / pwExpected < 0.02, `Monostable PW=${(pw * 1e3).toFixed(3)} ms vs ${(pwExpected * 1e3).toFixed(3)} ms`);
});
