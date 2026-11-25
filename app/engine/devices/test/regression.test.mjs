import test from 'node:test';
import assert from 'node:assert/strict';
import { createCircuit } from '../../analog/index.js';
import { devices, models } from '../index.js';

test('Realtime breakpoints scale O(window) past 10,000 periods for VPULSE and FGEN (with live freq change)', () => {
  const ckt = createCircuit({
    elements: [
      { id: 'VP1', type: 'VPULSE', nodes: ['vp', '0'], params: { V1: 0, V2: 5, TD: 0, TR: 1e-8, TF: 1e-8, PW: 5e-6, PER: 10e-6 } },
      { id: 'R1', type: 'R', nodes: ['vp', '0'], params: { R: 1000 } },
      { id: 'FG1', type: 'FGEN', nodes: ['fg', '0'], params: { wave: 'square', amp: 2.5, offset: 2.5, f: 100e3, duty: 0.5 } },
      { id: 'R2', type: 'R', nodes: ['fg', '0'], params: { R: 1000 } },
    ],
  }, { devices });

  const rt = ckt.realtime({ tmax: 1e-4 });
  // Advance in 2 ms chunks past t = 0.2 s (> 20,000 periods at 100 kHz)
  for (let k = 0; k < 105; k++) {
    const r = rt.advance(2e-3);
    assert.equal(r.ok, true);
  }
  assert.ok(rt.state().t > 0.2);

  // At t = 0.21 s, breakpoints must still be generated in (0.21, 0.21 + 20e-6]
  const vpBps = devices.VPULSE.breakpoints(
    { params: { V1: 0, V2: 5, TD: 0, TR: 1e-8, TF: 1e-8, PW: 5e-6, PER: 10e-6 } },
    0.21 + 20e-6,
    0.21
  );
  const fgElMock = { params: { wave: 'square', amp: 2.5, offset: 2.5, f: 100e3, duty: 0.5 }, _tAccepted: 0.2, _phi: 0 };
  const fgBps = devices.FGEN.breakpoints(fgElMock, 0.21 + 20e-6, 0.21);
  assert.ok(vpBps.length >= 4 && vpBps.every((b) => b >= 0.21 && b <= 0.21 + 20e-6));
  assert.ok(fgBps.length >= 4 && fgBps.every((b) => b >= 0.21 && b <= 0.21 + 20e-6));

  // Live frequency change on FGEN must still emit phase-continuous breakpoints in the new period
  rt.setParam('FG1', 'f', 50e3);
  const adv = rt.advance(20e-6);
  assert.equal(adv.ok, true);
  const tNow = rt.state().t;
  const fgBpsNew = devices.FGEN.breakpoints(
    { params: { wave: 'square', amp: 2.5, offset: 2.5, f: 50e3, duty: 0.5 }, _tAccepted: tNow, _phi: 0.25 },
    tNow + 40e-6,
    tNow
  );
  assert.ok(fgBpsNew.length >= 4 && fgBpsNew.every((b) => b >= tNow && b <= tNow + 40e-6));
});

test('BJT CE AC-coupled amplifier initializes DC OP charges cleanly without timestep collapse', () => {
  const ckt = createCircuit({
    elements: [
      { id: 'VCC', type: 'VDC', nodes: ['vcc', '0'], params: { V: 12 } },
      { id: 'Vin', type: 'VSIN', nodes: ['vin', '0'], params: { VO: 0, VA: 0.005, f: 1000, acmag: 0.005 } },
      { id: 'Cin', type: 'C', nodes: ['vin', 'vb'], params: { C: 10e-6 } },
      { id: 'R1', type: 'R', nodes: ['vcc', 'vb'], params: { R: 47000 } },
      { id: 'R2', type: 'R', nodes: ['vb', '0'], params: { R: 10000 } },
      { id: 'Q1', type: 'NPN', nodes: ['vc', 'vb', 've'], params: { model: '2N2222' } },
      { id: 'Rc', type: 'R', nodes: ['vcc', 'vc'], params: { R: 2200 } },
      { id: 'Re', type: 'R', nodes: ['ve', '0'], params: { R: 470 } },
      { id: 'Ce', type: 'C', nodes: ['ve', '0'], params: { C: 100e-6 } },
      { id: 'Cout', type: 'C', nodes: ['vc', 'vout'], params: { C: 10e-6 } },
      { id: 'RL', type: 'R', nodes: ['vout', '0'], params: { R: 10000 } },
    ],
  }, { devices });

  const tr = ckt.tran({ tstop: 5e-3, tstep: 5e-6 });
  assert.equal(tr.ok, true);
  assert.ok(tr.stats.steps < 3000, `Expected <3000 steps, got ${tr.stats.steps}`);

  // Check zero spurious spike on step 1 (t ~ 5 us where vin ~ 0.16 mV -> |vout| < 0.06 V)
  assert.ok(Math.abs(tr.v.vout[1]) < 0.06, `Spurious step-1 jump vout[1]=${tr.v.vout[1]}`);

  // Steady-state output swing at 1 kHz (gain ~170 on 10 mVpp input -> ~1.7 Vpp)
  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = 0; i < tr.t.length; i++) {
    if (tr.t[i] >= 2e-3) {
      if (tr.v.vout[i] < vMin) vMin = tr.v.vout[i];
      if (tr.v.vout[i] > vMax) vMax = tr.v.vout[i];
    }
  }
  const vpp = vMax - vMin;
  assert.ok(vpp > 1.2 && vpp < 2.2, `CE amp Vout_pp=${vpp}`);
});

test('DC-biased Diode, MOSFET, XFMR, and K initialize integration states before transient step 1', () => {
  // Steady DC circuits with zero AC excitation must stay completely flat at t > 0
  const ckt = createCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['v5', '0'], params: { V: 5 } },
      { id: 'Rd', type: 'R', nodes: ['v5', 'da'], params: { R: 220 } },
      { id: 'D1', type: 'D', nodes: ['da', '0'], params: { model: '1N4148' } }, // has TT + CJO

      { id: 'Rm', type: 'R', nodes: ['v5', 'md'], params: { R: 1000 } },
      { id: 'M1', type: 'NMOS', nodes: ['md', 'v5', '0'], params: { model: '2N7000' } }, // has CGSO/CGDO/CBD

      { id: 'Rx1', type: 'R', nodes: ['v5', 'xp'], params: { R: 100 } },
      { id: 'T1', type: 'XFMR', nodes: ['xp', '0', 'xs', '0'], params: { Lp: 10e-3, n: 2, Rp: 10, Rs: 10 } },
      { id: 'Rx2', type: 'R', nodes: ['xs', '0'], params: { R: 1000 } },

      { id: 'Rk1', type: 'R', nodes: ['v5', 'kp'], params: { R: 100 } },
      { id: 'L1', type: 'L', nodes: ['kp', '0'], params: { L: 10e-3, Rs: 10 } },
      { id: 'L2', type: 'L', nodes: ['ks', '0'], params: { L: 40e-3, Rs: 10 } },
      { id: 'K1', type: 'K', nodes: [], params: { L1: 'L1', L2: 'L2', k: 0.99 } },
      { id: 'Rk2', type: 'R', nodes: ['ks', '0'], params: { R: 1000 } },
    ],
  }, { devices });

  const tr = ckt.tran({ tstop: 1e-4, tstep: 1e-6 });
  assert.equal(tr.ok, true);
  for (const node of ['da', 'md', 'xp', 'xs', 'kp', 'ks']) {
    const v0 = tr.v[node][0];
    for (let i = 1; i < tr.t.length; i++) {
      assert.ok(Math.abs(tr.v[node][i] - v0) < 1e-9, `${node} drifted from ${v0} to ${tr.v[node][i]} at step ${i}`);
    }
  }
});

test('MOSFET body-diode pnjlim convergence & LAMP UIC cold-start + AC thermal roll-off', () => {
  // Strong reverse drain drive turns on body diode (s=5V, d=0V through 1 ohm) -> needs pnjlim
  const mos = createCircuit({
    elements: [
      { id: 'Vs', type: 'VDC', nodes: ['s', '0'], params: { V: 5 } },
      { id: 'Rd', type: 'R', nodes: ['d', '0'], params: { R: 1 } },
      { id: 'M1', type: 'NMOS', nodes: ['d', '0', 's'], params: { model: '2N7000' } },
    ],
  }, { devices });
  const opM = mos.op();
  assert.equal(opM.ok, true);
  // With RD=0.8 ohm internal and Rd=1 ohm external, Vbd ~ 0.85 V => Vd = (5 - 0.85)*1/(1+0.8) ~ 2.30 V
  assert.ok(opM.v.d > 2.2 && opM.v.d < 2.4, `Body diode clamped Vd=${opM.v.d}`);

  // LAMP UIC cold-start at t=0 -> inrush current >> steady-state hot current
  const lamp = createCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['n1', '0'], params: { V: 12 } },
      { id: 'L1', type: 'LAMP', nodes: ['n1', '0'], params: { Vr: 12, Pr: 5 } },
    ],
  }, { devices });
  const tr = lamp.tran({ tstop: 0.15, tstep: 2e-3, uic: true });
  assert.equal(tr.ok, true);
  const iCold = tr.i.L1[0];
  const iHot = tr.i.L1[tr.i.L1.length - 1];
  assert.ok(iCold > iHot * 5, `UIC cold inrush i(0)=${iCold} vs hot=${iHot}`);

  // LAMP AC conductance transitions from low-freq thermal slope (< 1/rHot) to 1/rHot above thermal pole
  const lampAc = createCircuit({
    elements: [
      { id: 'V1', type: 'VSIN', nodes: ['n1', '0'], params: { VO: 12, VA: 0.01, f: 1, acmag: 1 } },
      { id: 'Rs', type: 'R', nodes: ['n1', 'l'], params: { R: 10 } },
      { id: 'L1', type: 'LAMP', nodes: ['l', '0'], params: { Vr: 12, Pr: 5 } },
    ],
  }, { devices });
  const ac = lampAc.ac({ fstart: 0.01, fstop: 1000, points: 2, sweep: 'dec' });
  assert.equal(ac.ok, true);
  const gLow = Math.hypot(ac.v.l.re[0], ac.v.l.im[0]);
  const gHigh = Math.hypot(ac.v.l.re[ac.f.length - 1], ac.v.l.im[ac.f.length - 1]);
  // At high freq filament resistance doesn't track AC ripple, so incremental impedance rT is LOWER than DC differential R => lower |Vl|
  assert.ok(gLow > gHigh + 0.05, `LAMP AC thermal attenuation low=${gLow} > high=${gHigh}`);
});

test('TIMER555 repeated tran(uic) determinism, non-UIC startup, and ctrl modulation', () => {
  const mk555 = (ctrlV = null) => {
    const elements = [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'R1', type: 'R', nodes: ['vcc', 'dis'], params: { R: 1000 } },
      { id: 'R2', type: 'R', nodes: ['dis', 'tc'], params: { R: 10000 } },
      { id: 'C1', type: 'C', nodes: ['tc', '0'], params: { C: 100e-9 } },
      { id: 'U1', type: 'TIMER555', nodes: ['0', 'tc', 'out', 'vcc', 'ctrl', 'tc', 'dis', 'vcc'], params: {} },
    ];
    if (ctrlV !== null) {
      elements.push({ id: 'Vctrl', type: 'VDC', nodes: ['ctrl', '0'], params: { V: ctrlV } });
    }
    return createCircuit({ elements }, { devices });
  };

  // Repeated tran({ uic: true }) on the same circuit instance must be bit-identical
  const c1 = mk555();
  const rA = c1.tran({ tstop: 6e-3, tstep: 5e-6, uic: true });
  const rB = c1.tran({ tstop: 6e-3, tstep: 5e-6, uic: true });
  assert.equal(rA.ok, true);
  assert.equal(rB.ok, true);
  assert.equal(rA.v.out.length, rB.v.out.length);
  for (let i = 0; i < rA.v.out.length; i++) {
    assert.equal(rA.v.out[i], rB.v.out[i]);
  }

  // Without uic (uic: false): starts from DC OP and still oscillates cleanly
  const cNoUic = mk555();
  const rNoUic = cNoUic.tran({ tstop: 6e-3, tstep: 5e-6 });
  assert.equal(rNoUic.ok, true);
  const vMax = Math.max(...rNoUic.v.out);
  const vMin = Math.min(...rNoUic.v.out);
  assert.ok(vMax > 4.8 && vMin < 0.2, `555 non-UIC swing [${vMin}, ${vMax}]`);

  // Lowering ctrl voltage to 2.0 V (from 3.33 V) speeds up astable oscillation significantly
  const cMod = mk555(2.0);
  const rMod = cMod.tran({ tstop: 6e-3, tstep: 5e-6, uic: true });
  assert.equal(rMod.ok, true);
  const countEdges = (tr) => {
    let n = 0;
    for (let i = 1; i < tr.v.out.length; i++) {
      if (tr.v.out[i - 1] < 2.5 && tr.v.out[i] >= 2.5) n++;
    }
    return n;
  };
  assert.ok(countEdges(rMod) > countEdges(rA), `CTRL=2V should oscillate faster (${countEdges(rMod)} vs ${countEdges(rA)} edges)`);
});

test('DOUT Z/X/ttl/cmos33, DIN Cin RC loading, engineering strings, and KCL pin conservation', () => {
  // DOUT families + DIN Cin transient
  const dig = createCircuit({
    elements: [
      { id: 'D_cmos33', type: 'DOUT', nodes: ['n33', '0'], params: { family: 'cmos33', level: 1 } },
      { id: 'I_cmos33', type: 'DIN', nodes: ['n33', '0'], params: { family: 'cmos33', Cin: 10e-9 } },
      { id: 'D_ttl', type: 'DOUT', nodes: ['nttl', '0'], params: { family: 'ttl', level: 1 } },
      { id: 'I_ttl', type: 'DIN', nodes: ['nttl', '0'], params: { family: 'ttl' } },
      { id: 'D_z', type: 'DOUT', nodes: ['nz', '0'], params: { family: 'cmos5', level: 'Z' } },
      { id: 'R_pull', type: 'R', nodes: ['nz', '0'], params: { R: '10k' } },
    ],
  }, { devices });

  const opD = dig.op();
  assert.equal(opD.ok, true);
  assert.ok(Math.abs(opD.v.n33 - 3.3) < 1e-4);
  assert.ok(Math.abs(opD.v.nttl - 3.4 * (50e3 / 50100)) < 1e-3);
  assert.ok(Math.abs(opD.v.nz) < 1e-6);

  // Engineering notation strings on R, POT, C, L
  const eng = createCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['vcc', '0'], params: { V: '10' } },
      { id: 'P1', type: 'POT', nodes: ['vcc', 'w', '0'], params: { R: '10k', pos: 0.4 } },
      { id: 'R1', type: 'R', nodes: ['w', 'c'], params: { R: '2.2k' } },
      { id: 'C1', type: 'C', nodes: ['c', '0'], params: { C: '100n' } },
      { id: 'L1', type: 'L', nodes: ['vcc', 'l'], params: { L: '10m', Rs: '100' } },
      { id: 'R2', type: 'R', nodes: ['l', '0'], params: { R: '900' } },
    ],
  }, { devices });
  const opE = eng.op();
  assert.equal(opE.ok, true);
  assert.ok(Math.abs(opE.v.w - 6.0) < 1e-6);
  assert.ok(Math.abs(opE.v.l - 9.0) < 1e-6);

  // KCL conservation on every multi-terminal device probe()
  const kclCkt = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 12 } },
      { id: 'P1', type: 'POT', nodes: ['vcc', 'w', '0'], params: { R: 10000, pos: 0.3 } },
      { id: 'R1', type: 'R', nodes: ['w', '0'], params: { R: 5000 } },
      { id: 'R2', type: 'R', nodes: ['vcc', 'b'], params: { R: 100e3 } },
      { id: 'R3', type: 'R', nodes: ['vcc', 'c'], params: { R: 2000 } },
      { id: 'Q1', type: 'NPN', nodes: ['c', 'b', 'e'], params: { model: '2N2222' } },
      { id: 'Re', type: 'R', nodes: ['e', '0'], params: { R: 470 } },
      { id: 'M1', type: 'NMOS', nodes: ['md', 'w', '0'], params: { model: '2N7000' } },
      { id: 'Rd', type: 'R', nodes: ['vcc', 'md'], params: { R: 1000 } },
      { id: 'U1', type: 'TIMER555', nodes: ['0', 'w', 'uout', 'vcc', 'uctrl', 'w', 'udis', 'vcc'], params: {} },
    ],
  }, { devices });
  const rtKcl = kclCkt.realtime({ tmax: 1e-5 });
  rtKcl.advance(2e-5);
  for (const id of ['P1', 'Q1', 'M1', 'U1']) {
    const pr = rtKcl.probe(id);
    const sumI = pr.i.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sumI) < 1e-12, `KCL violation on ${id}: sum(i)=${sumI}`);
  }
});

test('Custom netlist.models (c.model) override works for Diode, BJT, MOSFET, OPAMP, and DOUT', () => {
  const customModels = {
    MY_SCHOTTKY: { IS: 1e-5, N: 1.05, RS: 0.1, CJO: 1e-12, VJ: 0.5, M: 0.5, FC: 0.5, TT: 0, BV: 40, IBV: 1e-3, NBV: 1.05 },
    MY_NPN: { polarity: 'npn', IS: 1e-14, BF: 500, BR: 5, NF: 1, NR: 1, VAF: 100, IKF: 1, ISE: 0, NE: 1.5, RB: 0, RC: 0, RE: 0 },
    MY_NMOS: { polarity: 'nmos', VTO: 1.0, KP: 0.8, W: 1, L: 1, LAMBDA: 0, GAMMA: 0, PHI: 0.6, RD: 0, RS: 0 },
    MY_OPAMP: { A0: 1e5, GBW: 2e6, SR: 1e6, Rout: 10, Rin: 1e9, Vos: 0.01, VheadroomPos: 1, VheadroomNeg: 1 },
    myfam: { VOH: 1.8, VOL: 0.1, VIH: 1.2, VIL: 0.5, Rout: 20, Rin: 1e6, tr: 1e-9 },
  };
  const ckt = createCircuit({
    models: customModels,
    elements: [
      { id: 'Id', type: 'IDC', nodes: ['0', 'da'], params: { I: 10e-3 } },
      { id: 'D1', type: 'D', nodes: ['da', '0'], params: { model: 'MY_SCHOTTKY' } },

      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 10 } },
      { id: 'Ib', type: 'IDC', nodes: ['0', 'b'], params: { I: 10e-6 } },
      { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: 1000 } },
      { id: 'Q1', type: 'NPN', nodes: ['c', 'b', '0'], params: { model: 'MY_NPN' } },

      { id: 'Vg', type: 'VDC', nodes: ['g', '0'], params: { V: 2.0 } },
      { id: 'Vd', type: 'VDC', nodes: ['d', '0'], params: { V: 5.0 } },
      { id: 'M1', type: 'NMOS', nodes: ['d', 'g', '0'], params: { model: 'MY_NMOS' } },

      { id: 'U1', type: 'OPAMP', nodes: ['0', 'oa', 'oa'], params: { model: 'MY_OPAMP' } },
      { id: 'Do', type: 'DOUT', nodes: ['dnet', '0'], params: { family: 'myfam', level: 1 } },
      { id: 'Rl', type: 'R', nodes: ['dnet', '0'], params: { R: 180 } },
    ],
  }, { devices });

  const op = ckt.op();
  assert.equal(op.ok, true);
  assert.ok(op.v.da > 0.15 && op.v.da < 0.25, `Custom Schottky Vf=${op.v.da}`);
  // Q1 Ic = 500 * 10uA * (1 + Vc/100) ~ 5.25 mA -> Vc ~ 4.75 V
  assert.ok(op.v.c > 4.5 && op.v.c < 5.0, `Custom BJT Vc=${op.v.c}`);
  // M1 Id = 0.5 * 0.8 * (2 - 1)^2 = 0.4 A
  assert.ok(Math.abs(op.i.M1 - 0.4) < 1e-4, `Custom NMOS Id=${op.i.M1}`);
  // U1 follower with Vos=10mV -> Vout ~ +10 mV
  assert.ok(Math.abs(op.v.oa - 0.01) < 1e-4, `Custom OPAMP Vos follower=${op.v.oa}`);
  // DOUT myfam: 1.8 * 180 / (20 + 180) = 1.62 V
  assert.ok(Math.abs(op.v.dnet - 1.62) < 1e-4, `Custom DOUT family V=${op.v.dnet}`);
});

test('Repeated tran() runs (uic:false & uic:true) are bit-identical across FGEN, DOUT, D, Q, M, OPAMP, LAMP', () => {
  const ckt = createCircuit({
    elements: [
      { id: 'FG1', type: 'FGEN', nodes: ['fg', '0'], params: { wave: 'triangle', amp: 4, offset: 1, f: 1000, duty: 0.25 } },
      { id: 'Rf', type: 'R', nodes: ['fg', 'd1'], params: { R: '1k' } },
      { id: 'D1', type: 'D', nodes: ['d1', '0'], params: { model: '1N4148' } },
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 12 } },
      { id: 'Rb', type: 'R', nodes: ['fg', 'b'], params: { R: '10k' } },
      { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: '2.2k' } },
      { id: 'Q1', type: 'NPN', nodes: ['c', 'b', '0'], params: { model: '2N2222' } },
      { id: 'Rd', type: 'R', nodes: ['vcc', 'md'], params: { R: '1k' } },
      { id: 'M1', type: 'NMOS', nodes: ['md', 'fg', '0'], params: { model: '2N7000' } },
      { id: 'U1', type: 'OPAMP', nodes: ['fg', 'oa', 'oa'], params: { model: 'LM358', vpos: 12, vneg: 0 } },
      { id: 'L1', type: 'LAMP', nodes: ['fg', '0'], params: { Vr: '12V', Pr: '5W' } },
      { id: 'Do', type: 'DOUT', nodes: ['dout', '0'], params: { family: 'cmos5', level: 1 } },
      { id: 'Rdo', type: 'R', nodes: ['dout', '0'], params: { R: '1k' } },
    ],
  }, { devices });

  const runA = ckt.tran({ tstop: 3e-3, tstep: 5e-5, uic: false });
  const runB = ckt.tran({ tstop: 3e-3, tstep: 5e-5, uic: false });
  assert.equal(runA.ok, true);
  assert.equal(runB.ok, true);
  assert.equal(runA.t.length, runB.t.length);
  for (let i = 0; i < runA.t.length; i++) {
    assert.equal(runA.t[i], runB.t[i]);
    for (const node of ['fg', 'd1', 'c', 'md', 'oa', 'dout']) {
      assert.equal(runA.v[node][i], runB.v[node][i], `${node} diverged at i=${i}`);
    }
  }
  // Verify FGEN triangle at t=0.25 ms (duty=0.25 -> peak 1+4 = +5 V) on runB
  const idxPeak = runB.t.findIndex((t) => Math.abs(t - 0.25e-3) < 1e-6);
  assert.ok(idxPeak >= 0 && Math.abs(runB.v.fg[idxPeak] - 5.0) < 0.05, `FGEN frozen on run2: V=${runB.v.fg[idxPeak]}`);

  const uicA = ckt.tran({ tstop: 2e-3, tstep: 5e-5, uic: true });
  const uicB = ckt.tran({ tstop: 2e-3, tstep: 5e-5, uic: true });
  assert.equal(uicA.ok, true);
  assert.equal(uicB.ok, true);
  assert.equal(uicA.t.length, uicB.t.length);
  for (let i = 0; i < uicA.t.length; i++) {
    assert.equal(uicA.t[i], uicB.t[i]);
    for (const node of ['fg', 'c', 'md', 'oa']) {
      assert.equal(uicA.v[node][i], uicB.v[node][i], `UIC ${node} diverged at i=${i}`);
    }
  }
});

test('LM358 near-rail linear accuracy & power conservation + engineering setParam', () => {
  // Single supply 0..5 V: LM358 must maintain open-loop gain down to 0.05 V and up to 3.45 V
  for (const vin of [0.05, 0.2, 2.5, 3.3, 3.45]) {
    const ckt = createCircuit({
      elements: [
        { id: 'V1', type: 'VDC', nodes: ['in', '0'], params: { V: vin } },
        { id: 'U1', type: 'OPAMP', nodes: ['in', 'out', 'out'], params: { model: 'LM358', vpos: '5V', vneg: '0V' } },
        { id: 'Rl', type: 'R', nodes: ['out', '0'], params: { R: '10k' } },
      ],
    }, { devices });
    const op = ckt.op();
    assert.equal(op.ok, true);
    assert.ok(Math.abs(op.v.out - vin) < 1e-4, `LM358 follower at Vin=${vin}: got Vout=${op.v.out}`);
    assert.ok(op.p.U1 >= 0, `LM358 probe power must be >= 0, got ${op.p.U1}`);
  }

  // Engineering notation strings in live set() on POT, C, L, LAMP, SW
  const ckt2 = createCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['vcc', '0'], params: { V: '10V' } },
      { id: 'P1', type: 'POT', nodes: ['vcc', 'w', '0'], params: { R: '10k', pos: 0.5 } },
      { id: 'C1', type: 'C', nodes: ['w', '0'], params: { C: '1u' } },
      { id: 'L1', type: 'L', nodes: ['vcc', 'l'], params: { L: '1m', Rs: '100' } },
      { id: 'Rl', type: 'R', nodes: ['l', '0'], params: { R: '900' } },
      { id: 'SW1', type: 'SW', nodes: ['vcc', 'sw'], params: { closed: false } },
      { id: 'Rsw', type: 'R', nodes: ['sw', '0'], params: { R: '1k' } },
    ],
  }, { devices });
  const rt = ckt2.realtime({ tmax: 1e-3 });
  assert.equal(rt.setParam('P1', 'R', '4.7k'), true);
  assert.equal(rt.setParam('P1', 'pos', '0.25'), true);
  assert.equal(rt.setParam('C1', 'C', '470n'), true);
  assert.equal(rt.setParam('L1', 'L', '2.2m'), true);
  assert.equal(rt.setParam('SW1', 'closed', true), true);
  // Even with coarse tmax = 1 ms, SW breakpoints guide across the 5 us transition cleanly
  const adv = rt.advance(2e-3);
  assert.equal(adv.ok, true);
  const st = rt.state();
  const vW = st.v[rt.nodeOrder.indexOf('w')];
  const vSw = st.v[rt.nodeOrder.indexOf('sw')];
  assert.ok(Math.abs(vW - 7.5) < 0.2, `POT after eng setParam Vw=${vW}`);
  assert.ok(vSw > 9.99, `SW after coarse-tmax toggle Vsw=${vSw}`);
});

test('Order-independent K (before L1/L2) & AMMETER controlling F/H in OP and AC', () => {
  const ckt = createCircuit({
    elements: [
      { id: 'K1', type: 'K', nodes: [], params: { L1: 'L1', L2: 'L2', k: 0.9999 } },
      { id: 'V1', type: 'VSIN', nodes: ['p1', '0'], params: { VO: 0, VA: 10, f: 1000, acmag: 10 } },
      { id: 'L1', type: 'L', nodes: ['p1', '0'], params: { L: 0.1, Rs: 0.5 } },
      { id: 'L2', type: 'L', nodes: ['s1', '0'], params: { L: 0.4 } },
      { id: 'Rs', type: 'R', nodes: ['s1', '0'], params: { R: 1e6 } },

      { id: 'V2', type: 'VDC', nodes: ['vin', '0'], params: { V: 5, acmag: 2 } },
      { id: 'AM1', type: 'AMMETER', nodes: ['vin', 'rnode'], params: {} },
      { id: 'Rin', type: 'R', nodes: ['rnode', '0'], params: { R: 1000 } }, // i_AM1 = +5 mA DC, +2 mA AC
      { id: 'F1', type: 'F', nodes: ['0', 'vf'], params: { gain: 3, ctrl: 'AM1' } }, // pushes 15 mA into vf
      { id: 'Rf', type: 'R', nodes: ['vf', '0'], params: { R: 1000 } }, // vf = +15 V DC, +6 V AC
      { id: 'H1', type: 'H', nodes: ['vh', '0'], params: { gain: 2000, ctrl: 'AM1' } }, // vh = +10 V DC, +4 V AC
    ],
  }, { devices });

  const op = ckt.op();
  assert.equal(op.ok, true);
  assert.ok(Math.abs(op.i.AM1 - 5e-3) < 1e-9);
  assert.ok(Math.abs(op.v.vf - 15.0) < 1e-6);
  assert.ok(Math.abs(op.v.vh - 10.0) < 1e-6);

  const ac = ckt.ac({ fstart: 1000, fstop: 1000, points: 1, sweep: 'lin' });
  assert.equal(ac.ok, true);
  assert.ok(Math.abs(Math.hypot(ac.v.s1.re[0], ac.v.s1.im[0]) - 20) < 0.01);
  assert.ok(Math.abs(Math.hypot(ac.v.vf.re[0], ac.v.vf.im[0]) - 6) < 1e-6);
  assert.ok(Math.abs(Math.hypot(ac.v.vh.re[0], ac.v.vh.im[0]) - 4) < 1e-6);
});

test('Full sourced models library instantiates cleanly and has source citations', () => {
  const expectedModels = [
    'ideal', '1N4148', '1N4007', '1N5819', '1N4733A', '1N4728A', '1N4739A', '1N4742A',
    'LED_RED', 'LED_YELLOW', 'LED_GREEN', 'LED_BLUE', 'LED_WHITE',
    '2N2222', '2N3904', 'BC547', 'TIP31', '2N2907', '2N3906', 'BC557', 'TIP32',
    '2N7000', 'IRF540', 'BSS138', 'BS250', 'IRF9540', 'BSS84',
    'ideal_opamp', 'LM741', 'TL072', 'LM358', 'cmos5', 'ttl', 'cmos33',
  ];
  for (const name of expectedModels) {
    const m = models[name];
    assert.ok(m, `Missing model ${name}`);
    assert.ok(typeof m.source === 'string' && m.source.length > 5, `Model ${name} missing source citation`);
  }

  // Instantiate and solve OP for every semiconductor/opamp/digital family model
  for (const name of expectedModels) {
    const m = models[name];
    let elements;
    if (m.kind === 'D' || m.kind === 'LED') {
      elements = [
        { id: 'I1', type: 'IDC', nodes: ['0', 'a'], params: { I: 10e-3 } },
        { id: 'D1', type: m.kind === 'LED' ? 'LED' : 'D', nodes: ['a', '0'], params: { model: name } },
      ];
    } else if (m.kind === 'NPN') {
      elements = [
        { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 10 } },
        { id: 'Ib', type: 'IDC', nodes: ['0', 'b'], params: { I: 20e-6 } },
        { id: 'Rc', type: 'R', nodes: ['vcc', 'c'], params: { R: 1000 } },
        { id: 'Q1', type: 'NPN', nodes: ['c', 'b', '0'], params: { model: name } },
      ];
    } else if (m.kind === 'PNP') {
      elements = [
        { id: 'Vee', type: 'VDC', nodes: ['vee', '0'], params: { V: 10 } },
        { id: 'Ib', type: 'IDC', nodes: ['b', '0'], params: { I: 20e-6 } },
        { id: 'Rc', type: 'R', nodes: ['c', '0'], params: { R: 1000 } },
        { id: 'Q1', type: 'PNP', nodes: ['c', 'b', 'vee'], params: { model: name } },
      ];
    } else if (m.kind === 'NMOS') {
      elements = [
        { id: 'Vg', type: 'VDC', nodes: ['g', '0'], params: { V: 5 } },
        { id: 'Vd', type: 'VDC', nodes: ['d', '0'], params: { V: 5 } },
        { id: 'M1', type: 'NMOS', nodes: ['d', 'g', '0'], params: { model: name } },
      ];
    } else if (m.kind === 'PMOS') {
      elements = [
        { id: 'Vs', type: 'VDC', nodes: ['s', '0'], params: { V: 5 } },
        { id: 'M1', type: 'PMOS', nodes: ['0', '0', 's'], params: { model: name } },
      ];
    } else if (m.kind === 'OPAMP') {
      elements = [
        { id: 'Vin', type: 'VDC', nodes: ['in', '0'], params: { V: 1 } },
        { id: 'U1', type: 'OPAMP', nodes: ['in', 'out', 'out'], params: { model: name === 'ideal_opamp' ? 'ideal' : name } },
      ];
    } else {
      elements = [
        { id: 'D1', type: 'DOUT', nodes: ['y', '0'], params: { family: name, level: 1 } },
        { id: 'D2', type: 'DIN', nodes: ['y', '0'], params: { family: name } },
      ];
    }
    const ckt = createCircuit({ elements }, { devices });
    const op = ckt.op();
    assert.equal(op.ok, true, `OP failed for model ${name}: ${JSON.stringify(op)}`);
  }
});

test('BJT reverse-active BR, MOSFET GAMMA body effect, and LED live color switch', () => {
  // BJT reverse-active (emitter & collector swapped on 2N2222: BR = 6.092)
  const revBjt = createCircuit({
    elements: [
      { id: 'Ve', type: 'VDC', nodes: ['ve', '0'], params: { V: 5 } },
      { id: 'Ib', type: 'IDC', nodes: ['0', 'b'], params: { I: 100e-6 } },
      { id: 'Re', type: 'R', nodes: ['ve', 'e'], params: { R: 1000 } },
      { id: 'Q1', type: 'NPN', nodes: ['0', 'b', 'e'], params: { model: '2N2222', RB: 0, RC: 0, RE: 0, ISE: 0, IKF: Infinity, VAF: Infinity } },
    ],
  }, { devices });
  const opRev = revBjt.op();
  assert.equal(opRev.ok, true);
  // Reverse emitter current Ie = BR * Ib ≈ 6.092 * 0.1 mA = 0.6092 mA -> Ve ≈ 5 - 0.6092 = 4.391 V
  const ieRev = (5 - opRev.v.e) / 1000;
  assert.ok(Math.abs(ieRev / 100e-6 - models['2N2222'].BR) < 0.05, `Reverse beta=${ieRev / 100e-6}`);

  // MOSFET GAMMA body effect: with RS > 0, source rises above external body (s), making vbs < 0 and lowering Id
  const mkBody = (gamma) => createCircuit({
    elements: [
      { id: 'Vg', type: 'VDC', nodes: ['g', '0'], params: { V: 5 } },
      { id: 'Vd', type: 'VDC', nodes: ['d', '0'], params: { V: 8 } },
      { id: 'M1', type: 'NMOS', nodes: ['d', 'g', '0'], params: { model: '2N7000', RD: 0, RS: 2, GAMMA: gamma, PHI: 0.6 } },
    ],
  }, { devices }).op();
  const opG0 = mkBody(0);
  const opG1 = mkBody(0.8);
  assert.ok(opG0.ok && opG1.ok);
  assert.ok(opG1.i.M1 < opG0.i.M1 * 0.9, `Body effect should raise Vth and lower Id (${opG1.i.M1} vs ${opG0.i.M1})`);

  // LED live color change switches Vf from ~1.8 V (red) to ~3.0 V (blue)
  const ledCkt = createCircuit({
    elements: [
      { id: 'I1', type: 'IDC', nodes: ['0', 'a'], params: { I: 0.015 } },
      { id: 'L1', type: 'LED', nodes: ['a', '0'], params: { color: 'red' } },
    ],
  }, { devices });
  const rtLed = ledCkt.realtime({ tmax: 1e-4 });
  assert.ok(Math.abs(rtLed.state().v[rtLed.nodeOrder.indexOf('a')] - 1.8) < 0.1);
  rtLed.setParam('L1', 'color', 'blue');
  rtLed.advance(2e-4);
  const vfBlue = rtLed.state().v[rtLed.nodeOrder.indexOf('a')];
  assert.ok(Math.abs(vfBlue - 3.0) < 0.15, `LED live color->blue Vf=${vfBlue}`);
  assert.equal(rtLed.probe('L1').color, 'blue');
});

test('Nonlinear torture circuits converge cleanly (BJT astable, Class-AB, IRF540 flyback, precision rectifier, 555 ramp+LED)', () => {
  // 1. Cross-coupled BC547 astable multivibrator
  const astableBjt = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
      { id: 'Rc1', type: 'R', nodes: ['vcc', 'c1'], params: { R: 1000 } },
      { id: 'Rc2', type: 'R', nodes: ['vcc', 'c2'], params: { R: 1000 } },
      { id: 'Rb1', type: 'R', nodes: ['vcc', 'b1'], params: { R: 22000 } },
      { id: 'Rb2', type: 'R', nodes: ['vcc', 'b2'], params: { R: 20000 } },
      { id: 'C1', type: 'C', nodes: ['c1', 'b2'], params: { C: 10e-9, ic: 0 } },
      { id: 'C2', type: 'C', nodes: ['c2', 'b1'], params: { C: 10e-9, ic: 2 } },
      { id: 'Q1', type: 'NPN', nodes: ['c1', 'b1', '0'], params: { model: 'BC547' } },
      { id: 'Q2', type: 'NPN', nodes: ['c2', 'b2', '0'], params: { model: 'BC547' } },
    ],
  }, { devices });
  const trBjt = astableBjt.tran({ tstop: 2e-3, tstep: 2e-6, uic: true });
  assert.equal(trBjt.ok, true);
  assert.ok(Math.min(...trBjt.v.c1) < 0.3 && Math.max(...trBjt.v.c1) > 4.5);

  // 2. Class-AB push-pull TIP31/TIP32 with 1N4148 bias diodes
  const classAb = createCircuit({
    elements: [
      { id: 'Vp', type: 'VDC', nodes: ['vp', '0'], params: { V: 12 } },
      { id: 'Vn', type: 'VDC', nodes: ['vn', '0'], params: { V: -12 } },
      { id: 'Vin', type: 'VSIN', nodes: ['in', '0'], params: { VO: 0, VA: 5, f: 1000 } },
      { id: 'Rtop', type: 'R', nodes: ['vp', 'bn'], params: { R: 2200 } },
      { id: 'D1', type: 'D', nodes: ['bn', 'in'], params: { model: '1N4148' } },
      { id: 'D2', type: 'D', nodes: ['in', 'bp'], params: { model: '1N4148' } },
      { id: 'Rbot', type: 'R', nodes: ['bp', 'vn'], params: { R: 2200 } },
      { id: 'Q1', type: 'NPN', nodes: ['vp', 'bn', 'out'], params: { model: 'TIP31' } },
      { id: 'Q2', type: 'PNP', nodes: ['vn', 'bp', 'out'], params: { model: 'TIP32' } },
      { id: 'RL', type: 'R', nodes: ['out', '0'], params: { R: 8 } },
    ],
  }, { devices });
  assert.equal(classAb.op().ok, true);
  const trAb = classAb.tran({ tstop: 2e-3, tstep: 5e-6 });
  assert.equal(trAb.ok, true);
  assert.ok(Math.min(...trAb.v.out) < -1.5 && Math.max(...trAb.v.out) > 1.5);

  // 3. IRF540 inductive switching + 1N4007 flyback clamp
  const flyback = createCircuit({
    elements: [
      { id: 'Vdd', type: 'VDC', nodes: ['vdd', '0'], params: { V: 24 } },
      { id: 'Vg', type: 'VPULSE', nodes: ['g', '0'], params: { V1: 0, V2: 10, TD: 10e-6, TR: 1e-6, TF: 1e-6, PW: 100e-6, PER: 250e-6 } },
      { id: 'Rg', type: 'R', nodes: ['g', 'gate'], params: { R: 10 } },
      { id: 'L1', type: 'L', nodes: ['vdd', 'd'], params: { L: 1e-3, Rs: 2 } },
      { id: 'Df', type: 'D', nodes: ['d', 'vdd'], params: { model: '1N4007' } },
      { id: 'M1', type: 'NMOS', nodes: ['d', 'gate', '0'], params: { model: 'IRF540' } },
    ],
  }, { devices });
  const trFly = flyback.tran({ tstop: 200e-6, tstep: 1e-6 });
  assert.equal(trFly.ok, true);
  assert.ok(Math.min(...trFly.v.d) < 1.0 && Math.max(...trFly.v.d) > 24.5);

  // 4. Precision half-wave rectifier (TL072 + 1N4148)
  const prec = createCircuit({
    elements: [
      { id: 'Vin', type: 'VSIN', nodes: ['in', '0'], params: { VO: 0, VA: 2, f: 1000 } },
      { id: 'Rin', type: 'R', nodes: ['in', 'inv'], params: { R: 10000 } },
      { id: 'Rf', type: 'R', nodes: ['inv', 'out'], params: { R: 10000 } },
      { id: 'D1', type: 'D', nodes: ['oa', 'out'], params: { model: '1N4148' } },
      { id: 'D2', type: 'D', nodes: ['inv', 'oa'], params: { model: '1N4148' } },
      { id: 'U1', type: 'OPAMP', nodes: ['0', 'inv', 'oa'], params: { model: 'TL072', vpos: 15, vneg: -15 } },
      { id: 'RL', type: 'R', nodes: ['out', '0'], params: { R: 10000 } },
    ],
  }, { devices });
  const trPrec = prec.tran({ tstop: 2e-3, tstep: 5e-6 });
  assert.equal(trPrec.ok, true);
  assert.ok(Math.min(...trPrec.v.out) > -0.02 && Math.max(...trPrec.v.out) > 1.95);

  // 5. 555 slow Vcc ramp startup driving green LED
  const ramp555 = createCircuit({
    elements: [
      { id: 'Vcc', type: 'VPWL', nodes: ['vcc', '0'], params: { points: [[0, 0], [1e-3, 5], [8e-3, 5]] } },
      { id: 'R1', type: 'R', nodes: ['vcc', 'dis'], params: { R: 1000 } },
      { id: 'R2', type: 'R', nodes: ['dis', 'tc'], params: { R: 10000 } },
      { id: 'C1', type: 'C', nodes: ['tc', '0'], params: { C: 100e-9 } },
      { id: 'U1', type: 'TIMER555', nodes: ['0', 'tc', 'out', 'vcc', 'ctrl', 'tc', 'dis', 'vcc'], params: {} },
      { id: 'Rled', type: 'R', nodes: ['out', 'la'], params: { R: 220 } },
      { id: 'LED1', type: 'LED', nodes: ['la', '0'], params: { color: 'green' } },
    ],
  }, { devices });
  const tr555Led = ramp555.tran({ tstop: 5e-3, tstep: 5e-6 });
  assert.equal(tr555Led.ok, true);
  assert.ok(Math.max(...tr555Led.v.out) > 4.5 && Math.min(...tr555Led.v.out) < 0.1);
});

test('Switch string booleans, FGEN sin alias, custom MOSFET IS, OPAMP explicit SR, and all Zener ratings', () => {
  // SW string 'false' / '0' + FGEN 'sin' alias + OPAMP ideal with explicit SR override
  const ckt = createCircuit({
    elements: [
      { id: 'V1', type: 'VDC', nodes: ['vcc', '0'], params: { V: 10 } },
      { id: 'SW1', type: 'SW', nodes: ['vcc', 'sw'], params: { closed: 'false' } },
      { id: 'Rsw', type: 'R', nodes: ['sw', '0'], params: { R: 1000 } },
      { id: 'FG1', type: 'FGEN', nodes: ['fg', '0'], params: { wave: 'sin', amp: 5, offset: 0, f: 1000 } },
      { id: 'Rfg', type: 'R', nodes: ['fg', '0'], params: { R: 1000 } },
      { id: 'Vp', type: 'VPULSE', nodes: ['in', '0'], params: { V1: 0, V2: 10, TD: 1e-6, TR: 1e-8, TF: 1e-8, PW: 20e-6, PER: 40e-6 } },
      { id: 'U1', type: 'OPAMP', nodes: ['in', 'oa', 'oa'], params: { model: 'ideal', SR: 1e6, vpos: 15, vneg: -15 } },
    ],
  }, { devices });
  const op = ckt.op();
  assert.equal(op.ok, true);
  assert.ok(op.v.sw < 1e-5, `String closed='false' should stay open, got ${op.v.sw}`);
  assert.equal(devices.FGEN.breakpoints({ params: { wave: 'sin', f: 1000 } }, 1e-2, 0).length, 0);

  const rt = ckt.realtime({ tmax: 2e-7 });
  rt.setParam('SW1', 'closed', true);
  rt.advance(10e-6);
  assert.ok(rt.state().v[rt.nodeOrder.indexOf('sw')] > 9.9);
  rt.setParam('SW1', 'closed', '0');
  rt.advance(10e-6);
  assert.ok(rt.state().v[rt.nodeOrder.indexOf('sw')] < 1e-4);
  // Explicit SR=1 V/us on ideal opamp: at t = 11 us (10 us into 10 V step? Wait: at t=20us, ~10 V; at t=6us -> ~5 V)
  const rtSr = createCircuit({
    elements: [
      { id: 'Vp', type: 'VPULSE', nodes: ['in', '0'], params: { V1: 0, V2: 10, TD: 1e-6, TR: 1e-8, TF: 1e-8, PW: 20e-6, PER: 40e-6 } },
      { id: 'U1', type: 'OPAMP', nodes: ['in', 'oa', 'oa'], params: { model: 'ideal', SR: 1e6, vpos: 15, vneg: -15 } },
    ],
  }, { devices });
  const trSr = rtSr.tran({ tstop: 6e-6, tstep: 2e-7 });
  assert.equal(trSr.ok, true);
  const vEnd = trSr.v.oa[trSr.v.oa.length - 1];
  assert.ok(vEnd > 4.0 && vEnd < 6.0, `Ideal opamp with SR=1e6 at +5 us: ${vEnd}`);

  // All 4 Zeners regulate at their rated Vz @ Izt
  for (const [model, izt, vz] of [
    ['1N4728A', 0.076, 3.3],
    ['1N4733A', 0.049, 5.1],
    ['1N4739A', 0.0275, 9.1],
    ['1N4742A', 0.021, 12.0],
  ]) {
    const zCkt = createCircuit({
      elements: [
        { id: 'I1', type: 'IDC', nodes: ['0', 'k'], params: { I: izt } },
        { id: 'D1', type: 'ZD', nodes: ['0', 'k'], params: { model } },
      ],
    }, { devices });
    const zOp = zCkt.op();
    assert.equal(zOp.ok, true);
    assert.ok(Math.abs(zOp.v.k - vz) < 0.01, `${model} Vz=${zOp.v.k} vs ${vz}`);
  }

  // Custom MOSFET model IS override for body-drain diode (pull 1 mA out of drain to forward-bias body->drain diode)
  const mosBd = createCircuit({
    models: {
      MY_HIGH_IS_MOS: { polarity: 'nmos', VTO: 2.0, KP: 0.3, LAMBDA: 0, RD: 0, RS: 0, IS: 1e-9 },
    },
    elements: [
      { id: 'Id', type: 'IDC', nodes: ['d', '0'], params: { I: 1e-3 } },
      { id: 'M1', type: 'NMOS', nodes: ['d', '0', '0'], params: { model: 'MY_HIGH_IS_MOS' } },
    ],
  }, { devices });
  const opBd = mosBd.op();
  assert.equal(opBd.ok, true);
  const vt0 = (1.380649e-23 * 300.15) / 1.602176634e-19;
  const expectedVbd = vt0 * Math.log(1e-3 / 1e-9 + 1);
  assert.ok(Math.abs((-opBd.v.d) - expectedVbd) < 1e-4, `Custom MOSFET IS Vd=${opBd.v.d} vs -${expectedVbd}`);
});

