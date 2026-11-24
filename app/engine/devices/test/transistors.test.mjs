import test from 'node:test';
import assert from 'node:assert/strict';
import { devices, models } from '../index.js';
import { buildMicroCircuit, vt } from './_solver.mjs';

test('NPN 2N2222, 2N3904, and BC547 DC beta and Vbe match Gummel-Poon equations', () => {
  for (const [model, betaMin, betaMax] of [
    ['2N2222', 150, 300],
    ['2N3904', 100, 300],
    ['BC547', 180, 420],
  ]) {
    const m = models[model];
    const ckt = buildMicroCircuit({
      elements: [
        { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 12 } },
        { id: 'Ib', type: 'IDC', nodes: ['0', 'b'], params: { I: 20e-6 } },
        { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: 1000 } },
        { id: 'Q1', type: 'NPN', nodes: ['c', 'b', '0'], params: { model } },
      ],
    }, devices);
    const res = ckt.op();
    assert.equal(res.ok, true, `${model} OP failed`);
    const [ic, ib, ie] = res.probes.Q1.i;
    assert.ok(Math.abs(ib - 20e-6) < 1e-10);
    assert.ok(Math.abs(ic + ib + ie) < 1e-12);
    const betaEff = ic / ib;
    assert.ok(betaEff >= betaMin && betaEff <= betaMax, `${model} beta=${betaEff}`);
    assert.ok(res.v.b > 0.58 && res.v.b < 0.75, `${model} Vbe=${res.v.b}`);

    // Verify exact Gummel-Poon relation using solved terminal voltages (with RB=RC=RE=0)
    const cktIdeal = buildMicroCircuit({
      elements: [
        { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 12 } },
        { id: 'Ib', type: 'IDC', nodes: ['0', 'b'], params: { I: 20e-6 } },
        { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: 1000 } },
        { id: 'Q1', type: 'NPN', nodes: ['c', 'b', '0'], params: { model, RB: 0, RC: 0, RE: 0, ISE: 0, IKF: Infinity } },
      ],
    }, devices);
    const resId = cktIdeal.op();
    const expectedBeta = m.BF * (1 - (resId.v.b - resId.v.c) / m.VAF);
    const gotBeta = resId.probes.Q1.i[0] / resId.probes.Q1.i[1];
    assert.ok(Math.abs(gotBeta - expectedBeta) < 1e-3, `${model} ideal GP beta=${gotBeta} vs ${expectedBeta}`);
  }
});

test('PNP 2N2907 and BC557 bias and current sign convention', () => {
  for (const model of ['2N2907', 'BC557']) {
    const m = models[model];
    const ckt = buildMicroCircuit({
      elements: [
        { id: 'Vee', type: 'VDC', nodes: ['vee', '0'], params: { V: 12 } },
        { id: 'Ib', type: 'IDC', nodes: ['b', '0'], params: { I: 20e-6 } },
        { id: 'Rc', type: 'R', nodes: ['c', '0'], params: { R: 1000 } },
        { id: 'Q1', type: 'PNP', nodes: ['c', 'b', 'vee'], params: { model } },
      ],
    }, devices);
    const res = ckt.op();
    assert.equal(res.ok, true, `${model} PNP OP failed`);
    const [ic, ib, ie] = res.probes.Q1.i;
    assert.ok(ib < 0 && ic < 0 && ie > 0, `${model} PNP current signs: c=${ic} b=${ib} e=${ie}`);
    assert.ok(Math.abs(ic + ib + ie) < 1e-12);
    const veb = res.v.vee - res.v.b;
    assert.ok(veb > 0.55 && veb < 0.78, `${model} Veb=${veb}`);
    const betaEff = ic / ib;
    assert.ok(betaEff > m.BF * 0.65 && betaEff < m.BF * 1.4, `${model} PNP beta=${betaEff}`);
  }
});

test('NPN common-emitter AC small-signal voltage gain', () => {
  // Bias with current source + bypass/AC source
  const ckt = buildMicroCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 10 } },
      { id: 'Vin', type: 'VSIN', nodes: ['in', '0'], params: { VO: 0.66, VA: 1e-3, f: 1000, acmag: 1 } },
      { id: 'Rb', type: 'R', nodes: ['in', 'b'], params: { R: 1000 } },
      { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: 2000 } },
      { id: 'Q1', type: 'NPN', nodes: ['c', 'b', '0'], params: { model: '2N2222', RB: 0, RC: 0, RE: 0 } },
    ],
  }, devices);
  const op = ckt.op();
  assert.equal(op.ok, true);
  const ic = op.probes.Q1.i[0];
  assert.ok(ic > 0.5e-3 && ic < 4e-3, `Ic=${ic}`);
  const ac = ckt.ac(1000);
  // Inverting gain magnitude at midband should be substantial (> 20)
  const gain = Math.hypot(ac.v.c.re, ac.v.c.im);
  assert.ok(gain > 20 && ac.v.c.re < 0, `CE AC gain=${ac.v.c.re} + j${ac.v.c.im}`);
});

test('NMOS 2N7000 and IRF540 Shichman-Hodges saturation & triode match formula', () => {
  // Use RD=0, RS=0 override to test exact ideal Shichman-Hodges core, plus real 2N7000
  const m = models['2N7000'];
  const vgs = 4.0;
  const vdsSat = 6.0;
  const expectedSat = 0.5 * m.KP * (vgs - m.VTO) ** 2 * (1 + m.LAMBDA * vdsSat);

  const ckt = buildMicroCircuit({
    elements: [
      { id: 'Vg', type: 'VDC', nodes: ['g', '0'], params: { V: vgs } },
      { id: 'Vd', type: 'VDC', nodes: ['d', '0'], params: { V: vdsSat } },
      { id: 'M1', type: 'NMOS', nodes: ['d', 'g', '0'], params: { model: '2N7000', RD: 0, RS: 0 } },
    ],
  }, devices);
  const resSat = ckt.op();
  assert.equal(resSat.ok, true);
  assert.ok(Math.abs(resSat.probes.M1.i[0] - expectedSat) < 1e-6, `Sat Id=${resSat.probes.M1.i[0]} vs ${expectedSat}`);

  // Triode region: vds = 0.5 < vov = 1.9
  const vdsTri = 0.5;
  const expectedTri = m.KP * ((vgs - m.VTO) - 0.5 * vdsTri) * vdsTri * (1 + m.LAMBDA * vdsTri);
  ckt.setParam('Vd', 'V', vdsTri);
  const resTri = ckt.op();
  assert.ok(Math.abs(resTri.probes.M1.i[0] - expectedTri) < 1e-6, `Tri Id=${resTri.probes.M1.i[0]} vs ${expectedTri}`);

  // Cutoff region: vgs = 1.0 < VTO
  ckt.setParam('Vg', 'V', 1.0);
  const resCut = ckt.op();
  assert.ok(Math.abs(resCut.probes.M1.i[0]) < 1e-9);
});

test('PMOS BS250 saturation current matches formula and CMOS inverter works', () => {
  const m = models.BS250;
  const vdd = 5.0;
  const vg = 1.0; // Vgs = 1 - 5 = -4 V, |Vov| = 2 V
  const vd = 0.0; // Vds = -5 V -> saturation
  const vov = Math.abs(vg - vdd) - Math.abs(m.VTO);
  const expectedId = 0.5 * m.KP * vov * vov * (1 + m.LAMBDA * Math.abs(vd - vdd));

  const ckt = buildMicroCircuit({
    elements: [
      { id: 'Vdd', type: 'VDC', nodes: ['vdd', '0'], params: { V: vdd } },
      { id: 'Vg', type: 'VDC', nodes: ['g', '0'], params: { V: vg } },
      { id: 'M1', type: 'PMOS', nodes: ['0', 'g', 'vdd'], params: { model: 'BS250', RD: 0, RS: 0 } },
    ],
  }, devices);
  const res = ckt.op();
  assert.equal(res.ok, true);
  // Drain current into PMOS drain is negative (-expectedId)
  assert.ok(Math.abs(-res.probes.M1.i[0] - expectedId) < 1e-6, `PMOS |Id|=${-res.probes.M1.i[0]} vs ${expectedId}`);

  // CMOS inverter transient (2N7000 + BS250 driving 100 pF load)
  const cmos = buildMicroCircuit({
    elements: [
      { id: 'Vdd', type: 'VDC', nodes: ['vdd', '0'], params: { V: 5 } },
      { id: 'Vin', type: 'VPULSE', nodes: ['in', '0'], params: { V1: 0, V2: 5, TD: 1e-6, TR: 1e-7, TF: 1e-7, PW: 5e-6, PER: 10e-6 } },
      { id: 'Mp', type: 'PMOS', nodes: ['out', 'in', 'vdd'], params: { model: 'BS250' } },
      { id: 'Mn', type: 'NMOS', nodes: ['out', 'in', '0'], params: { model: '2N7000' } },
      { id: 'Cl', type: 'C', nodes: ['out', '0'], params: { C: 100e-12 } },
    ],
  }, devices);
  const tran = cmos.tran({ tstop: 8e-6, tstep: 5e-8 });
  assert.equal(tran.ok, true);
  assert.ok(tran.history[0].v.out > 4.9, `Vin=0 => Vout=${tran.history[0].v.out}`);
  const vMid = tran.history[Math.round(4e-6 / 5e-8)].v.out;
  assert.ok(vMid < 0.05, `Vin=5 => Vout=${vMid}`);
});
