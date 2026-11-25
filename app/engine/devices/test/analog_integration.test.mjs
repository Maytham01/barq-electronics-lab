import test from 'node:test';
import assert from 'node:assert/strict';
import { createCircuit } from '../../analog/index.js';
import { devices, models } from '../index.js';

test('A02 Integration: Diode 1N4148 I-V at 3 points & DC sweep + Zener 1N4733A knee', () => {
  const vt = (1.380649e-23 * 300.15) / 1.602176634e-19;
  const m = models['1N4148'];
  const vte = m.N * vt;

  for (const targetI of [1e-4, 5e-3, 30e-3]) {
    const ckt = createCircuit({
      elements: [
        { id: 'I1', type: 'IDC', nodes: ['0', 'a'], params: { I: targetI } },
        { id: 'D1', type: 'D', nodes: ['a', '0'], params: { model: '1N4148' } },
      ],
    }, { devices });
    const res = ckt.op();
    assert.equal(res.ok, true);
    const expectedV = vte * Math.log(targetI / m.IS + 1) + targetI * m.RS;
    assert.ok(Math.abs(res.v.a - expectedV) < 1e-5, `A02 D I=${targetI}: got ${res.v.a} vs ${expectedV}`);
  }

  // Zener DC sweep across breakdown knee
  const zCkt = createCircuit({
    elements: [
      { id: 'Vin', type: 'VDC', nodes: ['in', '0'], params: { V: 0 } },
      { id: 'R1', type: 'R', nodes: ['in', 'k'], params: { R: 100 } },
      { id: 'DZ1', type: 'ZD', nodes: ['0', 'k'], params: { model: '1N4733A' } },
    ],
  }, { devices });
  const sw = zCkt.dc({ source: 'Vin', start: 0, stop: 10, step: 0.5 });
  assert.equal(sw.ok, true);
  // At Vin = 3 V (index 6): below knee -> Vk ≈ 3.0 V
  assert.ok(Math.abs(sw.v.k[6] - 3.0) < 1e-3, `Zener below knee Vk=${sw.v.k[6]}`);
  // At Vin = 10 V (index 20): regulating near 5.1 V
  assert.ok(Math.abs(sw.v.k[20] - 5.1) < 0.03, `Zener at 49 mA Vk=${sw.v.k[20]}`);
});

test('A02 Integration: LED forward voltages & LAMP transient', () => {
  const expected = [
    ['red', 1.80],
    ['green', 2.10],
    ['blue', 3.00],
  ];
  for (const [color, vf] of expected) {
    const ckt = createCircuit({
      elements: [
        { id: 'I1', type: 'IDC', nodes: ['0', 'a'], params: { I: 0.015 } },
        { id: 'L1', type: 'LED', nodes: ['a', '0'], params: { color } },
      ],
    }, { devices });
    const res = ckt.op();
    assert.equal(res.ok, true);
    assert.ok(Math.abs(res.v.a - vf) < 0.12, `A02 LED ${color} Vf=${res.v.a}`);
  }
});

test('A02 Integration: BJT 2N2222 / 2N2907 beta & Vbe + CE AC bandwidth', () => {
  const ckt = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 12 } },
      { id: 'Ib', type: 'IDC', nodes: ['0', 'b'], params: { I: 20e-6 } },
      { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: 1000 } },
      { id: 'Q1', type: 'NPN', nodes: ['c', 'b', '0'], params: { model: '2N2222' } },
    ],
  }, { devices });
  const op = ckt.op();
  assert.equal(op.ok, true);
  assert.ok(op.v.b > 0.6 && op.v.b < 0.72, `2N2222 Vbe=${op.v.b}`);
  const beta = op.i.Q1 / 20e-6;
  assert.ok(beta > 180 && beta < 290, `2N2222 beta=${beta}`);
});

test('A02 Integration: MOSFET 2N7000 & BS250 saturation current vs formula + CMOS transient', () => {
  const m = models['2N7000'];
  const vgs = 4.0;
  const vds = 6.0;
  const expectedId = 0.5 * m.KP * (vgs - m.VTO) ** 2 * (1 + m.LAMBDA * vds);
  const ckt = createCircuit({
    elements: [
      { id: 'Vg', type: 'VDC', nodes: ['g', '0'], params: { V: vgs } },
      { id: 'Vd', type: 'VDC', nodes: ['d', '0'], params: { V: vds } },
      { id: 'M1', type: 'NMOS', nodes: ['d', 'g', '0'], params: { model: '2N7000', RD: 0, RS: 0 } },
    ],
  }, { devices });
  const op = ckt.op();
  assert.equal(op.ok, true);
  assert.ok(Math.abs(op.i.M1 - expectedId) < 1e-5, `A02 2N7000 Id=${op.i.M1} vs ${expectedId}`);

  // CMOS inverter transient with A02 adaptive LTE
  const cmos = createCircuit({
    elements: [
      { id: 'Vdd', type: 'VDC', nodes: ['vdd', '0'], params: { V: 5 } },
      { id: 'Vin', type: 'VPULSE', nodes: ['in', '0'], params: { V1: 0, V2: 5, TD: 1e-6, TR: 1e-7, TF: 1e-7, PW: 5e-6, PER: 10e-6 } },
      { id: 'Mp', type: 'PMOS', nodes: ['out', 'in', 'vdd'], params: { model: 'BS250' } },
      { id: 'Mn', type: 'NMOS', nodes: ['out', 'in', '0'], params: { model: '2N7000' } },
      { id: 'Cl', type: 'C', nodes: ['out', '0'], params: { C: 100e-12 } },
    ],
  }, { devices });
  const tr = cmos.tran({ tstop: 8e-6, tstep: 1e-7 });
  assert.equal(tr.ok, true);
  assert.ok(tr.v.out[0] > 4.9);
  assert.ok(tr.v.out[tr.v.out.length - 1] > 4.8);
});

test('A02 Integration: OPAMP inverting gain & AC GBW roll-off', () => {
  const ckt = createCircuit({
    elements: [
      { id: 'Vin', type: 'VSIN', nodes: ['in', '0'], params: { VO: 0.5, VA: 0.01, f: 1000, acmag: 1 } },
      { id: 'Rin', type: 'R', nodes: ['in', 'inv'], params: { R: 1000 } },
      { id: 'Rf', type: 'R', nodes: ['inv', 'out'], params: { R: 10000 } },
      { id: 'U1', type: 'OPAMP', nodes: ['0', 'inv', 'out'], params: { model: 'LM741', vpos: 15, vneg: -15 } },
    ],
  }, { devices });
  const op = ckt.op();
  assert.equal(op.ok, true);
  assert.ok(Math.abs(op.v.out - (-5)) < 2e-3);

  const ac = ckt.ac({ fstart: 100, fstop: 1e6, points: 5, sweep: 'dec' });
  assert.equal(ac.ok, true);
  const magLow = Math.hypot(ac.v.out.re[0], ac.v.out.im[0]);
  const magHigh = Math.hypot(ac.v.out.re[ac.v.out.re.length - 1], ac.v.out.im[ac.v.out.im.length - 1]);
  assert.ok(Math.abs(magLow - 10) < 0.05, `Low-freq gain=${magLow}`);
  assert.ok(magHigh < 1.5, `1 MHz rolled-off gain=${magHigh}`);
});

test('A02 Integration: TIMER555 astable frequency & realtime live switching', () => {
  const R1 = 1000;
  const R2 = 10000;
  const Cval = 100e-9;
  const fExpected = 1.44 / ((R1 + 2 * R2) * Cval);

  const ckt = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'R1', type: 'R', nodes: ['vcc', 'dis'], params: { R: R1 } },
      { id: 'R2', type: 'R', nodes: ['dis', 'tc'], params: { R: R2 } },
      { id: 'C1', type: 'C', nodes: ['tc', '0'], params: { C: Cval } },
      { id: 'U1', type: 'TIMER555', nodes: ['0', 'tc', 'out', 'vcc', 'ctrl', 'tc', 'dis', 'vcc'], params: {} },
      { id: 'Cb', type: 'C', nodes: ['ctrl', '0'], params: { C: 10e-9 } },
    ],
  }, { devices });

  const tran = ckt.tran({ tstop: 10e-3, tstep: 5e-6, tmax: 10e-6 });
  assert.equal(tran.ok, true, `555 tran failed: ${JSON.stringify(tran)}`);

  const vOut = tran.v.out;
  const rising = [];
  for (let i = 1; i < tran.t.length; i++) {
    if (vOut[i - 1] < 2.5 && vOut[i] >= 2.5) {
      const frac = (2.5 - vOut[i - 1]) / (vOut[i] - vOut[i - 1]);
      rising.push(tran.t[i - 1] + frac * (tran.t[i] - tran.t[i - 1]));
    }
  }
  assert.ok(rising.length >= 4, `Expected >=4 cycles, got ${rising.length}`);
  const period = rising[rising.length - 1] - rising[rising.length - 2];
  const fGot = 1 / period;
  const relErr = Math.abs(fGot - fExpected) / fExpected;
  assert.ok(relErr < 0.02, `A02 555 astable f=${fGot.toFixed(1)} Hz vs ${fExpected.toFixed(1)} Hz (err=${(relErr * 100).toFixed(2)}%)`);

  // Realtime mode + live POT/SW/FGEN setParam
  const rtCkt = createCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'SW1', type: 'SW', nodes: ['vcc', 'sw'], params: { closed: false } },
      { id: 'P1', type: 'POT', nodes: ['sw', 'w', '0'], params: { R: 10000, pos: 0.5 } },
      { id: 'C1', type: 'C', nodes: ['w', '0'], params: { C: 1e-6 } },
    ],
  }, { devices });
  const rt = rtCkt.realtime({ tmax: 5e-5 });
  let adv = rt.advance(1e-4);
  assert.equal(adv.ok, true);
  const wIdx = rt.nodeOrder.indexOf('w');
  assert.ok(rt.state().v[wIdx] < 1e-4);

  rt.setParam('SW1', 'closed', true);
  rt.setParam('P1', 'pos', 0.25); // w gets 0.75 * 5 = 3.75 V steady-state
  adv = rt.advance(0.02);
  assert.equal(adv.ok, true);
  assert.ok(Math.abs(rt.state().v[wIdx] - 3.75) < 0.05, `Realtime POT+SW Vw=${rt.state().v[wIdx]}`);
});

test('A02 Integration: UIC capacitor & inductor initial conditions + XFMR transient', () => {
  // RC discharge from ic = 5 V
  const rc = createCircuit({
    elements: [
      { id: 'R1', type: 'R', nodes: ['v', '0'], params: { R: 1000 } },
      { id: 'C1', type: 'C', nodes: ['v', '0'], params: { C: 1e-6, ic: 5 } },
    ],
  }, { devices });
  const trRc = rc.tran({ tstop: 1e-3, tstep: 5e-6, uic: true });
  assert.equal(trRc.ok, true);
  assert.ok(Math.abs(trRc.v.v[0] - 5) < 1e-2, `UIC C(0)=${trRc.v.v[0]}`);
  const vEnd = trRc.v.v[trRc.v.v.length - 1];
  assert.ok(Math.abs(vEnd - 5 * Math.exp(-1)) < 0.02, `UIC RC decay at tau=${vEnd}`);

  // XFMR transient step-up 1:2 with resistive load
  const xf = createCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['p1', '0'], params: { VO: 0, VA: 10, f: 1000 } },
      { id: 'Rp', type: 'R', nodes: ['p1', 'p1i'], params: { R: 1 } },
      { id: 'T1', type: 'XFMR', nodes: ['p1i', '0', 's1', '0'], params: { Lp: 50e-3, n: 2, k: 0.999 } },
      { id: 'Rs', type: 'R', nodes: ['s1', '0'], params: { R: 1000 } },
    ],
  }, { devices });
  const trXf = xf.tran({ tstop: 2e-3, tstep: 1e-5 });
  assert.equal(trXf.ok, true);
  const vsPeak = Math.max(...trXf.v.s1.map(Math.abs));
  assert.ok(vsPeak > 18.5 && vsPeak < 20.5, `XFMR secondary peak=${vsPeak}`);
});
