import test from 'node:test';
import assert from 'node:assert/strict';
import { devices } from '../index.js';
import { buildMicroCircuit } from './_solver.mjs';

test('Resistor, VDC, IDC, BAT, and power conservation', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['n1', '0'], params: { V: 10 } },
      { id: 'R1', type: 'R', nodes: ['n1', 'n2'], params: { R: 2000 } },
      { id: 'R2', type: 'R', nodes: ['n2', '0'], params: { R: 3000 } },
      { id: 'B1', type: 'BAT', nodes: ['n3', '0'], params: { V: 9, Rint: 1 } },
      { id: 'R3', type: 'R', nodes: ['n3', '0'], params: { R: 8 } },
    ],
  }, devices);

  const res = ckt.op();
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.v.n1 - 10) < 1e-9);
  assert.ok(Math.abs(res.v.n2 - 6) < 1e-9);
  assert.ok(Math.abs(res.v.n3 - 8) < 1e-9);
  assert.ok(Math.abs(res.probes.R1.i[0] - 0.002) < 1e-12);
  assert.ok(Math.abs(res.probes.R2.p - 0.012) < 1e-12);
  // Tellegen's theorem: sum of all absorbed powers = 0
  const pTot = Object.values(res.probes).reduce((acc, p) => acc + p.p, 0);
  assert.ok(Math.abs(pTot) < 1e-12);
});

test('IDC current source direction and AMMETER 0 V probe', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'I1', type: 'IDC', nodes: ['0', 'n1'], params: { I: 0.005 } },
      { id: 'AM1', type: 'AMMETER', nodes: ['n1', 'n2'], params: {} },
      { id: 'R1', type: 'R', nodes: ['n2', '0'], params: { R: 1000 } },
    ],
  }, devices);
  const res = ckt.op();
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.v.n1 - 5) < 1e-9);
  assert.ok(Math.abs(res.v.n2 - 5) < 1e-9);
  assert.ok(Math.abs(res.probes.AM1.i[0] - 0.005) < 1e-12);
});

test('POT live wiper position', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['vcc', '0'], params: { V: 10 } },
      { id: 'P1', type: 'POT', nodes: ['vcc', 'wiper', '0'], params: { R: 10000, pos: 0.25 } },
    ],
  }, devices);
  let res = ckt.op();
  assert.ok(Math.abs(res.v.wiper - 7.5) < 1e-6);

  ckt.setParam('P1', 'pos', 0.8);
  res = ckt.op();
  assert.ok(Math.abs(res.v.wiper - 2.0) < 1e-6);
});

test('RC transient step response and AC -3 dB corner', () => {
  const Rval = 1000;
  const Cval = 1e-6;
  const tau = Rval * Cval; // 1 ms
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VPULSE', nodes: ['in', '0'], params: { V1: 0, V2: 5, TD: 0, TR: 1e-9, TF: 1e-9, PW: 10e-3, PER: 20e-3, acmag: 1 } },
      { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R: Rval } },
      { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C: Cval } },
    ],
  }, devices);

  const tran = ckt.tran({ tstop: 3 * tau, tstep: 5e-6 });
  assert.equal(tran.ok, true);
  const vAtTau = tran.history[Math.round(tau / 5e-6)].v.out;
  const exactTau = 5 * (1 - Math.exp(-1));
  assert.ok(Math.abs(vAtTau - exactTau) < 2e-3, `vAtTau=${vAtTau} vs ${exactTau}`);

  const fc = 1 / (2 * Math.PI * tau);
  const ac = ckt.ac(fc);
  const mag = Math.hypot(ac.v.out.re, ac.v.out.im);
  const phaseDeg = (Math.atan2(ac.v.out.im, ac.v.out.re) * 180) / Math.PI;
  assert.ok(Math.abs(mag - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(phaseDeg - (-45)) < 1e-4);
});

test('CPOL warns on reverse polarity', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['n1', '0'], params: { V: 5 } },
      { id: 'C1', type: 'CPOL', nodes: ['0', 'n1'], params: { C: 10e-6, vmax: 25 } },
    ],
  }, devices);
  const res = ckt.op();
  assert.equal(res.probes.C1.over?.code, 'REVERSE_POLARITY');
});

test('Inductor RL transient and AC impedance', () => {
  const Rval = 100;
  const Lval = 10e-3;
  const tau = Lval / Rval; // 100 us
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VPULSE', nodes: ['in', '0'], params: { V1: 0, V2: 10, TD: 0, TR: 1e-9, TF: 1e-9, PW: 1e-3, PER: 2e-3, acmag: 1 } },
      { id: 'R1', type: 'R', nodes: ['in', 'n1'], params: { R: Rval } },
      { id: 'L1', type: 'L', nodes: ['n1', '0'], params: { L: Lval, Rs: 0 } },
    ],
  }, devices);

  const tran = ckt.tran({ tstop: 2 * tau, tstep: 1e-6 });
  assert.equal(tran.ok, true);
  const iAtTau = tran.history[Math.round(tau / 1e-6)].probes.L1.i[0];
  const exactI = (10 / Rval) * (1 - Math.exp(-1));
  assert.ok(Math.abs(iAtTau - exactI) < 5e-4, `iAtTau=${iAtTau} vs ${exactI}`);

  const f = Rval / (2 * Math.PI * Lval);
  const ac = ckt.ac(f);
  const mag = Math.hypot(ac.v.n1.re, ac.v.n1.im);
  assert.ok(Math.abs(mag - Math.SQRT1_2) < 1e-6);
});

test('XFMR and K mutual coupling turns ratio', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['p1', '0'], params: { VO: 0, VA: 10, f: 1000, acmag: 10 } },
      { id: 'T1', type: 'XFMR', nodes: ['p1', '0', 's1', '0'], params: { Lp: 0.1, n: 2, k: 0.9999 } },
      { id: 'R1', type: 'R', nodes: ['s1', '0'], params: { R: 1e6 } },
    ],
  }, devices);

  const ac = ckt.ac(1000);
  const vs = Math.hypot(ac.v.s1.re, ac.v.s1.im);
  assert.ok(Math.abs(vs - 20) < 0.01, `XFMR secondary AC=${vs}`);

  // Also test SPICE K coupling between L1 and L2
  const cktK = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['p1', '0'], params: { VO: 0, VA: 10, f: 1000, acmag: 10 } },
      { id: 'L1', type: 'L', nodes: ['p1', '0'], params: { L: 0.1 } },
      { id: 'L2', type: 'L', nodes: ['s1', '0'], params: { L: 0.4 } },
      { id: 'K1', type: 'K', nodes: [], params: { L1: 'L1', L2: 'L2', k: 0.9999 } },
      { id: 'R1', type: 'R', nodes: ['s1', '0'], params: { R: 1e6 } },
    ],
  }, devices);
  const acK = cktK.ac(1000);
  const vsK = Math.hypot(acK.v.s1.re, acK.v.s1.im);
  assert.ok(Math.abs(vsK - 20) < 0.01, `K secondary AC=${vsK}`);
});

test('Controlled sources E, G, F, H', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['in', '0'], params: { V: 2 } },
      { id: 'R1', type: 'R', nodes: ['in', '0'], params: { R: 1000 } }, // i(V1) = -2 mA
      { id: 'E1', type: 'E', nodes: ['ve', '0', 'in', '0'], params: { gain: 3 } },
      { id: 'G1', type: 'G', nodes: ['0', 'vg', 'in', '0'], params: { gain: 2e-3 } },
      { id: 'Rg', type: 'R', nodes: ['vg', '0'], params: { R: 1000 } }, // 4 mA * 1k = 4 V
      { id: 'F1', type: 'F', nodes: ['vf', '0'], params: { gain: 5, ctrl: 'V1' } }, // i_V1 = -2 mA -> i(0<-vf) = -10 mA -> vf = +10 V
      { id: 'Rf', type: 'R', nodes: ['vf', '0'], params: { R: 1000 } },
      { id: 'H1', type: 'H', nodes: ['vh', '0'], params: { gain: -2000, ctrl: 'V1' } }, // -2000 * (-2 mA) = +4 V
    ],
  }, devices);

  const res = ckt.op();
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.v.ve - 6) < 1e-9);
  assert.ok(Math.abs(res.v.vg - 4) < 1e-9);
  assert.ok(Math.abs(res.v.vf - 10) < 1e-9);
  assert.ok(Math.abs(res.v.vh - 4) < 1e-9);
});

test('VSIN, VPWL, FGEN live waveforms, and SW/PB/SPDT smooth live transitions', () => {
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'FG1', type: 'FGEN', nodes: ['fg', '0'], params: { wave: 'square', amp: 2.5, offset: 2.5, f: 1000, duty: 0.5 } },
      { id: 'PWL1', type: 'VPWL', nodes: ['pwl', '0'], params: { points: [[0, 0], [1e-3, 10]] } },
      { id: 'V1', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'SW1', type: 'SW', nodes: ['vcc', 'swout'], params: { closed: false } },
      { id: 'Rsw', type: 'R', nodes: ['swout', '0'], params: { R: 1000 } },
      { id: 'SP1', type: 'SPDT', nodes: ['sp_c', 'vcc', '0'], params: { pos: 'a' } },
      { id: 'Rsp', type: 'R', nodes: ['sp_c', '0'], params: { R: 10000 } },
    ],
  }, devices);

  const op0 = ckt.op();
  assert.ok(Math.abs(op0.v.fg - 5) < 1e-9);
  assert.ok(Math.abs(op0.v.pwl - 0) < 1e-9);
  assert.ok(op0.v.swout < 1e-5);
  assert.ok(Math.abs(op0.v.sp_c - 5) < 1e-4);

  // Step transient and toggle switch + FGEN live
  let r = ckt.stepTran(0.25e-3, 0.25e-3, 'be');
  assert.ok(Math.abs(r.v.fg - 5) < 1e-9);
  assert.ok(Math.abs(r.v.pwl - 2.5) < 1e-9);

  ckt.setParam('SW1', 'closed', true);
  ckt.setParam('SP1', 'pos', 'b');
  ckt.setParam('FG1', 'wave', 'triangle');
  ckt.setParam('FG1', 'f', 2000);
  r = ckt.stepTran(0.26e-3, 1e-5, 'trap');
  assert.equal(r.ok, true);
  assert.ok(r.v.swout > 4.9);
  assert.ok(r.v.sp_c < 0.01);
});
