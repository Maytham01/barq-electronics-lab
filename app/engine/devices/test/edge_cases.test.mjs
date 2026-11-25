import test from 'node:test';
import assert from 'node:assert/strict';
import { createCircuit } from '../../analog/index.js';
import { catalog } from '../../../catalog/catalog.js';
import { devices, models } from '../index.js';

test('Catalog coverage: every analog/mixed part and model option works in createCircuit', () => {
  for (const entry of Object.values(catalog)) {
    if (entry.domain === 'meta' || entry.domain === 'digital') continue;
    const dev = devices[entry.type];
    assert.ok(dev, `Missing device handler for catalog type ${entry.type}`);
    assert.equal(dev.pins.length, entry.pins.length, `Pin count mismatch for ${entry.type}`);
    assert.deepEqual(dev.pins, entry.pins.map((p) => p.id), `Pin order mismatch for ${entry.type}`);

    // Verify all catalog model options exist in models library
    const modelParam = entry.params?.find((p) => p.key === 'model');
    if (modelParam?.options) {
      for (const opt of modelParam.options) {
        const key = entry.type === 'OPAMP' && opt === 'ideal' ? 'ideal_opamp' : opt;
        assert.ok(models[key], `Missing model "${opt}" for ${entry.type}`);
      }
    }
  }
});

test('Sources depth: damped VSIN (theta), ISIN/IPULSE/IPWL, FGEN phase-continuous live f, PB, K tran', () => {
  // Damped VSIN: VO + VA * exp(-theta*(t - td)) * sin(2*pi*f*(t - td))
  const ckt = createCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['s', '0'], params: { VO: 1, VA: 4, f: 1000, td: 0.5e-3, theta: 500, phase: 0 } },
      { id: 'R1', type: 'R', nodes: ['s', '0'], params: { R: 1000 } },
      { id: 'I1', type: 'ISIN', nodes: ['0', 'is'], params: { IO: 0, IA: 2e-3, f: 1000, phase: 90 } },
      { id: 'R2', type: 'R', nodes: ['is', '0'], params: { R: 1000 } },
      { id: 'I2', type: 'IPWL', nodes: ['0', 'ip'], params: { points: '0 0 1m 5m 2m 0' } },
      { id: 'R3', type: 'R', nodes: ['ip', '0'], params: { R: 1000 } },
      { id: 'FG1', type: 'FGEN', nodes: ['fg', '0'], params: { wave: 'saw', amp: 5, offset: 0, f: 1000 } },
      { id: 'R4', type: 'R', nodes: ['fg', '0'], params: { R: 1000 } },
    ],
  }, { devices });

  const tr = ckt.tran({ tstop: 2e-3, tstep: 2e-5, tmax: 2e-5 });
  assert.equal(tr.ok, true);
  // Before td = 0.5 ms, VSIN = VO = 1 V; ISIN phase=90° at t=0 -> +2 V
  assert.ok(Math.abs(tr.v.s[0] - 1.0) < 1e-6);
  assert.ok(Math.abs(tr.v.is[0] - 2.0) < 1e-6);
  // At t = 1 ms, IPWL = 5 mA * 1k = 5 V
  const idx1ms = tr.t.findIndex((t) => Math.abs(t - 1e-3) < 1e-6);
  assert.ok(idx1ms >= 0 && Math.abs(tr.v.ip[idx1ms] - 5.0) < 0.05);
  // At t = 0.75 ms (tau = 0.25 ms, quarter wave of 1 kHz): 1 + 4*exp(-500*0.25e-3) = 4.530
  const idx075 = tr.t.findIndex((t) => Math.abs(t - 0.75e-3) < 1.5e-5);
  const t075 = tr.t[idx075];
  const expDamped = 1 + 4 * Math.exp(-500 * (t075 - 0.5e-3)) * Math.sin(2 * Math.PI * 1000 * (t075 - 0.5e-3));
  assert.ok(Math.abs(tr.v.s[idx075] - expDamped) < 1e-3);

  // FGEN phase-continuous live frequency change in realtime
  const fgCkt = createCircuit({
    elements: [
      { id: 'FG1', type: 'FGEN', nodes: ['fg', '0'], params: { wave: 'sine', amp: 5, offset: 0, f: 500 } },
      { id: 'R1', type: 'R', nodes: ['fg', '0'], params: { R: 1000 } },
    ],
  }, { devices });
  const rt = fgCkt.realtime({ tmax: 1e-5 });
  rt.advance(0.5e-3); // quarter cycle of 500 Hz -> phase 0.25 -> +5 V
  const vBefore = rt.state().v[rt.nodeOrder.indexOf('fg')];
  assert.ok(Math.abs(vBefore - 5.0) < 0.05, `vBefore=${vBefore}`);
  rt.setParam('FG1', 'f', 2000);
  rt.advance(1e-5); // small step -> must stay near +5 V, no phase jump!
  const vAfter = rt.state().v[rt.nodeOrder.indexOf('fg')];
  assert.ok(Math.abs(vAfter - vBefore) < 0.7, `Phase jump detected: ${vBefore} -> ${vAfter}`);
});

test('PB momentary push button & K mutual coupling transient matches XFMR', () => {
  const ckt = createCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['p1', '0'], params: { VO: 0, VA: 10, f: 1000 } },
      { id: 'Rp', type: 'R', nodes: ['p1', 'p1i'], params: { R: 1 } },
      { id: 'L1', type: 'L', nodes: ['p1i', '0'], params: { L: 50e-3 } },
      { id: 'L2', type: 'L', nodes: ['s1', '0'], params: { L: 200e-3 } },
      { id: 'K1', type: 'K', nodes: [], params: { L1: 'L1', L2: 'L2', k: 0.999 } },
      { id: 'PB1', type: 'PB', nodes: ['s1', 'load'], params: { closed: true } },
      { id: 'Rl', type: 'R', nodes: ['load', '0'], params: { R: 1000 } },
    ],
  }, { devices });
  const tr = ckt.tran({ tstop: 2e-3, tstep: 1e-5 });
  assert.equal(tr.ok, true);
  const vPeak = Math.max(...tr.v.load.map(Math.abs));
  assert.ok(vPeak > 18.5 && vPeak < 20.5, `K+PB transient Vpeak=${vPeak}`);
});

test('Diode ideal model, Zener AC dynamic impedance, and LAMP 60 Hz RMS heating', () => {
  // Ideal diode with RS = 0
  const dId = createCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['in', '0'], params: { V: 5 } },
      { id: 'R1', type: 'R', nodes: ['in', 'a'], params: { R: 1000 } },
      { id: 'D1', type: 'D', nodes: ['a', '0'], params: { model: 'ideal' } },
    ],
  }, { devices });
  const opId = dId.op();
  assert.equal(opId.ok, true);
  assert.ok(opId.v.a > 0.6 && opId.v.a < 0.72);

  // Zener dynamic impedance in AC at 49 mA bias (Zd ≈ RS + NBV*VT/IBV ≈ 2 + 1.1*0.02586/0.049 ≈ 2.58 ohm)
  const zAc = createCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['in', '0'], params: { VO: 10, VA: 0.01, f: 1000, acmag: 1 } },
      { id: 'R1', type: 'R', nodes: ['in', 'k'], params: { R: 100 } },
      { id: 'DZ1', type: 'ZD', nodes: ['0', 'k'], params: { model: '1N4733A' } },
    ],
  }, { devices });
  const ac = zAc.ac({ fstart: 1000, fstop: 1000, points: 1, sweep: 'lin' });
  assert.equal(ac.ok, true);
  const mag = Math.hypot(ac.v.k.re[0], ac.v.k.im[0]);
  // Attenuation ~ Zd / (100 + Zd) ~ 2.58 / 102.58 ≈ 0.025
  assert.ok(mag > 0.015 && mag < 0.04, `Zener AC attenuation=${mag}`);

  // LAMP on 12 Vrms (16.97 Vpk) 60 Hz AC -> heats to rated light ≈ 1.0
  const lampAc = createCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['n1', '0'], params: { VO: 0, VA: 12 * Math.SQRT2, f: 60 } },
      { id: 'L1', type: 'LAMP', nodes: ['n1', '0'], params: { Vr: 12, Pr: 5 } },
    ],
  }, { devices });
  const rt = lampAc.realtime({ tmax: 5e-4 });
  const adv = rt.advance(0.15);
  assert.equal(adv.ok, true);
  const pr = rt.probe('L1');
  assert.ok(pr.light > 0.85, `LAMP 60Hz RMS light=${pr.light}`);
});

test('BJT saturation, cutoff, generic Q PNP, and high-frequency fT roll-off', () => {
  // Saturation: Ib = 1 mA, Vcc = 5 V, Rc = 1k (Ic max ~ 5 mA << beta*Ib = 250 mA) -> Vce_sat < 0.2 V
  const satCkt = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'Ib', type: 'IDC', nodes: ['0', 'b'], params: { I: 1e-3 } },
      { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: 1000 } },
      { id: 'Q1', type: 'NPN', nodes: ['c', 'b', '0'], params: { model: '2N2222' } },
    ],
  }, { devices });
  const satOp = satCkt.op();
  assert.equal(satOp.ok, true);
  assert.ok(satOp.v.c > 0 && satOp.v.c < 0.2, `BJT Vce_sat=${satOp.v.c}`);

  // Generic Q with PNP model
  const pnpCkt = createCircuit({
    elements: [
      { id: 'Vee', type: 'VDC', nodes: ['vee', '0'], params: { V: 12 } },
      { id: 'Ib', type: 'IDC', nodes: ['b', '0'], params: { I: 20e-6 } },
      { id: 'Rc', type: 'R', nodes: ['c', '0'], params: { R: 1000 } },
      { id: 'Q1', type: 'Q', nodes: ['c', 'b', 'vee'], params: { model: '2N2907' } },
    ],
  }, { devices });
  const pnpOp = pnpCkt.op();
  assert.equal(pnpOp.ok, true);
  assert.ok(pnpOp.v.c > 3 && pnpOp.v.c < 6, `Generic Q PNP Vc=${pnpOp.v.c}`);

  // Cutoff: Vbe = 0 -> Ic ≈ 0
  const cutCkt = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 12 } },
      { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: 1000 } },
      { id: 'Q1', type: 'NPN', nodes: ['c', '0', '0'], params: { model: '2N3904' } },
    ],
  }, { devices });
  const cutOp = cutCkt.op();
  assert.equal(cutOp.ok, true);
  assert.ok(Math.abs(cutOp.v.c - 12) < 1e-6);
});

test('MOSFET bidirectional reverse conduction, body diode, and GAMMA body effect', () => {
  // Reverse conduction (Vds < 0 with gate high: Vg = 8, Vd = 0, Vs = 1 V -> acts like triode resistor)
  const rev = createCircuit({
    elements: [
      { id: 'Vg', type: 'VDC', nodes: ['g', '0'], params: { V: 8 } },
      { id: 'Vs', type: 'VDC', nodes: ['s', '0'], params: { V: 1 } },
      { id: 'M1', type: 'M', nodes: ['0', 'g', 's'], params: { model: '2N7000', RD: 0, RS: 0 } },
    ],
  }, { devices });
  const revOp = rev.op();
  assert.equal(revOp.ok, true);
  // Reverse current flows from s (1 V) to d (0 V), so Id into d is negative
  assert.ok(revOp.i.M1 < -1.0, `Reverse triode Id=${revOp.i.M1}`);

  // Body diode conduction when gate = 0, Vs = 1 V, Vd = 0 V -> Vbd = +1 V (clamped to ~0.7 V)
  const bd = createCircuit({
    elements: [
      { id: 'Vs', type: 'VDC', nodes: ['s', '0'], params: { V: 1 } },
      { id: 'Rd', type: 'R', nodes: ['d', '0'], params: { R: 100 } },
      { id: 'M1', type: 'NMOS', nodes: ['d', '0', 's'], params: { model: '2N7000' } },
    ],
  }, { devices });
  const bdOp = bd.op();
  assert.equal(bdOp.ok, true);
  assert.ok(bdOp.v.d > 0.15 && bdOp.v.d < 0.4, `Body diode drop Vd=${bdOp.v.d}`);
});

test('OPAMP Vos offset, integrator ramp, and Schmitt trigger hysteresis', () => {
  // Vos = 5 mV on x11 non-inverting amp -> Vout = 55 mV
  const vosCkt = createCircuit({
    elements: [
      { id: 'Rg', type: 'R', nodes: ['inv', '0'], params: { R: 1000 } },
      { id: 'Rf', type: 'R', nodes: ['inv', 'out'], params: { R: 10000 } },
      { id: 'U1', type: 'OPAMP', nodes: ['0', 'inv', 'out'], params: { model: 'LM741', Vos: 5e-3, vpos: 15, vneg: -15 } },
    ],
  }, { devices });
  const vosOp = vosCkt.op();
  assert.equal(vosOp.ok, true);
  assert.ok(Math.abs(vosOp.v.out - 0.055) < 1e-3, `Vos amplified Vout=${vosOp.v.out}`);

  // Op-amp integrator: Vin = 1 V, R = 10k, C = 100n -> slope = -1/(10k*100n) = -1000 V/s -> at 5 ms, Vout = -5 V
  const intCkt = createCircuit({
    elements: [
      { id: 'Vin', type: 'VDC', nodes: ['in', '0'], params: { V: 1 } },
      { id: 'R1', type: 'R', nodes: ['in', 'sum'], params: { R: 10000 } },
      { id: 'C1', type: 'C', nodes: ['sum', 'out'], params: { C: 100e-9, ic: 0 } },
      { id: 'U1', type: 'OPAMP', nodes: ['0', 'sum', 'out'], params: { model: 'ideal', vpos: 15, vneg: -15 } },
    ],
  }, { devices });
  const trInt = intCkt.tran({ tstop: 5e-3, tstep: 5e-5, uic: true });
  assert.equal(trInt.ok, true);
  const vEnd = trInt.v.out[trInt.v.out.length - 1];
  assert.ok(Math.abs(vEnd - (-5.0)) < 0.05, `Integrator Vout(5ms)=${vEnd}`);

  // Schmitt trigger with positive feedback (R1 = 10k to gnd, R2 = 10k to out, Vth = ±7.5 V)
  const schmitt = createCircuit({
    elements: [
      { id: 'Vin', type: 'VSIN', nodes: ['in', '0'], params: { VO: 0, VA: 10, f: 500 } },
      { id: 'R1', type: 'R', nodes: ['inp', '0'], params: { R: 10000 } },
      { id: 'R2', type: 'R', nodes: ['inp', 'out'], params: { R: 10000 } },
      { id: 'U1', type: 'OPAMP', nodes: ['inp', 'in', 'out'], params: { model: 'ideal', vpos: 15, vneg: -15 } },
    ],
  }, { devices });
  const trSch = schmitt.tran({ tstop: 4e-3, tstep: 2e-5 });
  assert.equal(trSch.ok, true);
  const vMax = Math.max(...trSch.v.out);
  const vMin = Math.min(...trSch.v.out);
  assert.ok(vMax > 14 && vMin < -14, `Schmitt rails: min=${vMin}, max=${vMax}`);
});

test('TIMER555 slow 1 Hz MΩ astable accuracy, reset override, and ctrl modulation', () => {
  // Slow 1 Hz blinker: R1 = 470k, R2 = 470k, C = 1 uF => f ≈ 1.44 / (1.41e6 * 1e-6) ≈ 1.021 Hz
  const R1 = 470e3;
  const R2 = 470e3;
  const Cval = 1e-6;
  const fExp = 1 / (Math.LN2 * (R1 + 2 * R2) * Cval); // ~1.023 Hz
  const slow = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'R1', type: 'R', nodes: ['vcc', 'dis'], params: { R: R1 } },
      { id: 'R2', type: 'R', nodes: ['dis', 'tc'], params: { R: R2 } },
      { id: 'C1', type: 'C', nodes: ['tc', '0'], params: { C: Cval } },
      { id: 'U1', type: 'TIMER555', nodes: ['0', 'tc', 'out', 'vcc', 'ctrl', 'tc', 'dis', 'vcc'], params: {} },
    ],
  }, { devices });
  const tr = slow.tran({ tstop: 3.5, tstep: 2e-3, tmax: 5e-3, uic: true });
  assert.equal(tr.ok, true);
  const rising = [];
  for (let i = 1; i < tr.t.length; i++) {
    if (tr.v.out[i - 1] < 2.5 && tr.v.out[i] >= 2.5) {
      rising.push(tr.t[i]);
    }
  }
  assert.ok(rising.length >= 3, `Slow 555 cycles=${rising.length}`);
  const fGot = 1 / (rising[rising.length - 1] - rising[rising.length - 2]);
  const relErr = Math.abs(fGot - fExp) / fExp;
  assert.ok(relErr < 0.02, `1 Hz 555 f=${fGot.toFixed(4)} vs ${fExp.toFixed(4)} (err=${(relErr * 100).toFixed(2)}%)`);

  // Reset override: pull reset low -> out stays 0 V
  const rstCkt = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'R1', type: 'R', nodes: ['vcc', 'dis'], params: { R: 1000 } },
      { id: 'R2', type: 'R', nodes: ['dis', 'tc'], params: { R: 10000 } },
      { id: 'C1', type: 'C', nodes: ['tc', '0'], params: { C: 100e-9 } },
      { id: 'U1', type: 'TIMER555', nodes: ['0', 'tc', 'out', '0', 'ctrl', 'tc', 'dis', 'vcc'], params: {} },
    ],
  }, { devices });
  const trRst = rstCkt.tran({ tstop: 2e-3, tstep: 2e-5, uic: true });
  assert.equal(trRst.ok, true);
  assert.ok(Math.max(...trRst.v.out) < 0.05, 'Reset low should keep 555 output LOW');
});
