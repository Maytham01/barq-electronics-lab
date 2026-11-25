import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCircuit } from '../index.js';
import { testDevices } from './doubles.js';

function evalLinearInterp(tArr, yArr, tTarget) {
  for (let i = 1; i < tArr.length; i++) {
    if (tArr[i] >= tTarget - 1e-15) {
      const t0 = tArr[i - 1];
      const t1 = tArr[i];
      if (t1 === t0) return yArr[i];
      const u = (tTarget - t0) / (t1 - t0);
      return yArr[i - 1] + u * (yArr[i] - yArr[i - 1]);
    }
  }
  return yArr[yArr.length - 1];
}

describe('Analog Engine — DC Operating Point & Convergence', () => {
  it('solves resistive divider with exact SPICE sign conventions and power conservation', () => {
    const net = {
      nodes: ['0', 'in', 'out'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: 12 } },
        { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R: 1000 } },
        { id: 'R2', type: 'R', nodes: ['out', '0'], params: { R: 2000 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const res = ckt.op();
    assert.equal(res.ok, true);
    assert.equal(res.method, 'newton');
    assert.ok(Math.abs(res.v.in - 12) < 1e-12);
    assert.ok(Math.abs(res.v.out - 8) < 1e-12);
    assert.ok(Math.abs(res.v['0']) === 0);
    // Current through R1/R2 is 4 mA; V1 current into p is -4 mA (supplying power)
    assert.ok(Math.abs(res.i.R1 - 4e-3) < 1e-12);
    assert.ok(Math.abs(res.i.R2 - 4e-3) < 1e-12);
    assert.ok(Math.abs(res.i.V1 + 4e-3) < 1e-12);
  });

  it('solves diode operating point matching Shockley equation', () => {
    const IS = 2.52e-9;
    const N = 1.752;
    const R = 1000;
    const V = 5.0;
    const net = {
      nodes: ['0', 'vs', 'vd'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['vs', '0'], params: { V } },
        { id: 'R1', type: 'R', nodes: ['vs', 'vd'], params: { R } },
        { id: 'D1', type: 'D', nodes: ['vd', '0'], params: { IS, N } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const res = ckt.op();
    assert.equal(res.ok, true);

    const vd = res.v.vd;
    const id = res.i.D1;
    const vt = (1.380649e-23 * 300.15) / 1.602176634e-19;
    const idShockley = IS * (Math.exp(vd / (N * vt)) - 1);
    const idKcl = (V - vd) / R;
    assert.ok(Math.abs(id - idShockley) < 1e-9, `Shockley mismatch: ${id} vs ${idShockley}`);
    assert.ok(Math.abs(id - idKcl) < 1e-9, `KCL mismatch: ${id} vs ${idKcl}`);
  });

  it('converges on high-voltage multi-diode chain via pnjlim limiting', () => {
    const net = {
      nodes: ['0', 'n0', 'n1', 'n2', 'n3', 'n4'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['n0', '0'], params: { V: 100 } },
        { id: 'R1', type: 'R', nodes: ['n0', 'n1'], params: { R: 1000 } },
        { id: 'D1', type: 'D', nodes: ['n1', 'n2'], params: { IS: 1e-14, N: 1 } },
        { id: 'D2', type: 'D', nodes: ['n2', 'n3'], params: { IS: 1e-14, N: 1 } },
        { id: 'D3', type: 'D', nodes: ['n3', 'n4'], params: { IS: 1e-14, N: 1 } },
        { id: 'D4', type: 'D', nodes: ['n4', '0'], params: { IS: 1e-14, N: 1 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const res = ckt.op();
    assert.equal(res.ok, true);
    assert.ok(res.v.n1 > 2.4 && res.v.n1 < 3.2);
    assert.ok(Math.abs(res.i.D1 - res.i.D4) < 1e-9);
  });

  it('recovers via gmin stepping or source stepping on convergence torture circuits', () => {
    // Steep tanh cliff where raw Newton overshoots from v=0 and fails direct Newton,
    // rescued cleanly by gmin stepping / source stepping.
    const net = {
      nodes: ['0', 'a', 'b'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['a', '0'], params: { V: 5.0 } },
        { id: 'R1', type: 'R', nodes: ['a', 'b'], params: { R: 200 } },
        { id: 'X1', type: 'TORTURE_LATCH', nodes: ['b', '0'], params: { mode: 'cliff', vth: 2.0, k: 25, amp: 0.02 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices, options: { itl: 20 } });
    const res = ckt.op();
    assert.equal(res.ok, true, `Fallback failed: ${JSON.stringify(res)}`);
    assert.ok(res.method === 'gmin' || res.method === 'source', `Expected fallback method, got ${res.method}`);
    const vb = res.v.b;
    const iX = 0.02 * (1 + Math.tanh(25 * (vb - 2.0))) + 1e-12 * vb;
    const iR = (5.0 - vb) / 200;
    assert.ok(Math.abs(iX - iR) < 1e-6, `KCL check failed: ${iX} vs ${iR}`);
  });

  it('reports bilingual E_SINGULAR on voltage-source loops and strict floating nodes, and auto-gmin warns on floating nodes', () => {
    // 1. Voltage source loop
    const vloop = createCircuit(
      {
        nodes: ['0', 'n1'],
        elements: [
          { id: 'V1', type: 'V', nodes: ['n1', '0'], params: { V: 5 } },
          { id: 'V2', type: 'V', nodes: ['n1', '0'], params: { V: 3 } }
        ]
      },
      { devices: testDevices }
    );
    const errLoop = vloop.op();
    assert.equal(errLoop.ok, false);
    assert.equal(errLoop.code, 'E_SINGULAR');
    assert.ok(errLoop.msg.ar.length > 5 && errLoop.msg.en.length > 5);
    assert.ok(errLoop.hint.ar.length > 5 && errLoop.hint.en.length > 5);
    assert.ok(errLoop.elements.includes('V1') || errLoop.elements.includes('V2'));

    // 2. Strict floating node -> E_SINGULAR naming floating node
    const floatNet = {
      nodes: ['0', 'a', 'floatNode'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['a', '0'], params: { V: 5 } },
        { id: 'C1', type: 'C', nodes: ['a', 'floatNode'], params: { C: 1e-6 } },
        { id: 'C2', type: 'C', nodes: ['floatNode', '0'], params: { C: 1e-6 } }
      ]
    };
    const strictCkt = createCircuit(floatNet, { devices: testDevices, options: { autoGmin: false } });
    const errFloat = strictCkt.op();
    assert.equal(errFloat.ok, false);
    assert.equal(errFloat.code, 'E_SINGULAR');
    assert.ok(errFloat.nodes.includes('floatNode'));
    assert.ok(errFloat.msg.en.includes('floatNode'));
    assert.ok(errFloat.msg.ar.includes('floatNode'));

    // 3. Default autoGmin -> succeeds with W_FLOATING_NODE warning
    const autoCkt = createCircuit(floatNet, { devices: testDevices });
    const okFloat = autoCkt.op();
    assert.equal(okFloat.ok, true);
    assert.ok(okFloat.warnings.some((w) => w.code === 'W_FLOATING_NODE' && w.nodes.includes('floatNode')));
  });
});

describe('Analog Engine — Transient (Trap, BDF2, BE, LTE, Breakpoints, UIC, Damping)', () => {
  it('matches exact RC step response across trap, bdf2, and be', () => {
    const V0 = 5.0;
    const R = 1000;
    const C = 1e-6;
    const tau = R * C; // 1 ms
    const net = {
      nodes: ['0', 'in', 'out'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: V0 } },
        { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R } },
        { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C, ic: 0 } }
      ]
    };

    for (const [method, tol] of [['trap', 2e-3], ['bdf2', 4e-3], ['be', 3e-2]]) {
      const ckt = createCircuit(net, { devices: testDevices });
      const res = ckt.tran({ tstop: 5 * tau, tstep: tau / 50, tmax: tau / 50, uic: true, method });
      assert.equal(res.ok, true, `${method} failed: ${JSON.stringify(res)}`);
      assert.ok(Math.abs(res.v.out[0]) < 1e-6);

      for (const mult of [0.5, 1, 2, 3, 5]) {
        const t = mult * tau;
        const sim = evalLinearInterp(res.t, res.v.out, t);
        const exact = V0 * (1 - Math.exp(-t / tau));
        const err = Math.abs(sim - exact);
        assert.ok(err < tol, `${method} RC error at t=${mult}tau: got ${sim}, exact ${exact}, err=${err}`);
      }
    }
  });

  it('matches exact RL step response (i_L = (V/R)*(1 - exp(-t*R/L)))', () => {
    const V0 = 10;
    const R = 100;
    const L = 10e-3;
    const tau = L / R; // 0.1 ms
    const net = {
      nodes: ['0', 'in', 'n1'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: V0 } },
        { id: 'R1', type: 'R', nodes: ['in', 'n1'], params: { R } },
        { id: 'L1', type: 'L', nodes: ['n1', '0'], params: { L, ic: 0 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const res = ckt.tran({ tstop: 5 * tau, tstep: tau / 40, tmax: tau / 40, uic: true, method: 'trap' });
    assert.equal(res.ok, true);
    for (const mult of [0.5, 1, 2, 4]) {
      const t = mult * tau;
      const sim = evalLinearInterp(res.t, res.i.L1, t);
      const exact = (V0 / R) * (1 - Math.exp(-t / tau));
      assert.ok(Math.abs(sim - exact) < 2e-4, `RL t=${mult}tau: sim=${sim}, exact=${exact}`);
    }
  });

  it('matches underdamped RLC ringing frequency omega_d and damping zeta', () => {
    const V0 = 5.0;
    const R = 10;
    const L = 1e-3;
    const C = 1e-6;
    const alpha = R / (2 * L);
    const omega0 = 1 / Math.sqrt(L * C);
    const zeta = alpha / omega0;
    const omegaD = Math.sqrt(omega0 * omega0 - alpha * alpha);
    const tPeak = Math.PI / omegaD;
    const vPeakExact = V0 * (1 + Math.exp(-alpha * tPeak));

    const net = {
      nodes: ['0', 'vin', 'n1', 'vc'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['vin', '0'], params: { V: V0 } },
        { id: 'R1', type: 'R', nodes: ['vin', 'n1'], params: { R } },
        { id: 'L1', type: 'L', nodes: ['n1', 'vc'], params: { L, ic: 0 } },
        { id: 'C1', type: 'C', nodes: ['vc', '0'], params: { C, ic: 0 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const period = (2 * Math.PI) / omegaD;
    const res = ckt.tran({ tstop: 4 * period, tstep: period / 160, tmax: period / 160, uic: true, method: 'trap' });
    assert.equal(res.ok, true);

    // Measure peak voltage and peak time
    let maxV = -Infinity;
    let maxIdx = 0;
    for (let k = 0; k < res.t.length; k++) {
      if (res.v.vc[k] > maxV) {
        maxV = res.v.vc[k];
        maxIdx = k;
      }
    }
    const simTPeak = res.t[maxIdx];
    assert.ok(Math.abs(maxV - vPeakExact) < 3e-3, `RLC peak V: got ${maxV}, exact ${vPeakExact}`);
    assert.ok(Math.abs(simTPeak - tPeak) / tPeak < 0.02, `RLC t_peak: got ${simTPeak}, exact ${tPeak}`);
    assert.ok(zeta > 0.15 && zeta < 0.16);

    // Check full waveform against analytic formula
    for (let k = 0; k < res.t.length; k += 10) {
      const t = res.t[k];
      const exact = V0 * (1 - Math.exp(-alpha * t) * (Math.cos(omegaD * t) + (alpha / omegaD) * Math.sin(omegaD * t)));
      assert.ok(Math.abs(res.v.vc[k] - exact) < 5e-3, `t=${t}: got ${res.v.vc[k]}, exact ${exact}`);
    }
  });

  it('honors UIC nonzero initial conditions on C and L', () => {
    const net = {
      nodes: ['0', 'vc'],
      elements: [
        { id: 'C1', type: 'C', nodes: ['vc', '0'], params: { C: 1e-6, ic: 8.0 } },
        { id: 'R1', type: 'R', nodes: ['vc', '0'], params: { R: 1000 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const res = ckt.tran({ tstop: 2e-3, tstep: 2e-5, tmax: 2e-5, uic: true });
    assert.equal(res.ok, true);
    assert.ok(Math.abs(res.v.vc[0] - 8.0) < 1e-4);
    const v1ms = evalLinearInterp(res.t, res.v.vc, 1e-3);
    const exact = 8.0 * Math.exp(-1);
    assert.ok(Math.abs(v1ms - exact) < 5e-3, `got ${v1ms}, exact ${exact}`);
  });

  it('hits source breakpoints accurately even with coarse tmax', () => {
    // Narrow 20 us pulse inside 2 ms window with coarse tmax = 200 us -> without breakpoints pulse is missed!
    const net = {
      nodes: ['0', 'in', 'out'],
      elements: [
        {
          id: 'V1',
          type: 'VPULSE',
          nodes: ['in', '0'],
          params: { V1: 0, V2: 5, TD: 500e-6, TR: 1e-6, TF: 1e-6, PW: 20e-6, PER: 5e-3 }
        },
        { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R: 100 } },
        { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C: 100e-9 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const res = ckt.tran({ tstop: 1e-3, tstep: 200e-6, tmax: 200e-6 });
    assert.equal(res.ok, true);
    let maxIn = 0;
    for (let k = 0; k < res.t.length; k++) maxIn = Math.max(maxIn, res.v.in[k]);
    assert.ok(Math.abs(maxIn - 5.0) < 1e-6, `Missed pulse without breakpoints: maxIn=${maxIn}`);
    assert.ok(res.v.out.some((v) => v > 2.5), 'Capacitor should charge during narrow pulse');
  });

  it('supports trapezoidal ringing damping option on stiff switch/capacitor step', () => {
    // Stiff step: V1 jumps 0->10V in 1 ns into R=1 Ohm + C=1 uF (tau=1 us) with dt=10 us >> tau
    const net = {
      nodes: ['0', 'in', 'out'],
      elements: [
        {
          id: 'V1',
          type: 'VPULSE',
          nodes: ['in', '0'],
          params: { V1: 0, V2: 10, TD: 10e-6, TR: 1e-9, TF: 1e-9, PW: 1e-3, PER: 2e-3 }
        },
        { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R: 1 } },
        { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C: 1e-6 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const damped = ckt.tran({ tstop: 100e-6, tstep: 5e-6, tmax: 5e-6, method: 'trap', trapDamping: true });
    assert.equal(damped.ok, true);
    const afterEdge = [];
    for (let k = 0; k < damped.t.length; k++) {
      if (damped.t[k] > 25e-6) afterEdge.push(damped.v.out[k]);
    }
    assert.ok(afterEdge.length >= 5);
    for (const v of afterEdge) {
      assert.ok(Math.abs(v - 10.0) < 1e-3, `Damped capacitor voltage oscillated: ${v}`);
    }
  });
});

describe('Analog Engine — AC Small-Signal & DC Sweep', () => {
  it('computes RC low-pass AC response (-3.01 dB and -45 deg at f_c = 1/(2*pi*RC))', () => {
    const R = 1000;
    const fc = 1000;
    const C = 1 / (2 * Math.PI * R * fc);
    const net = {
      nodes: ['0', 'in', 'out'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: 0, acmag: 1, acphase: 0 } },
        { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R } },
        { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const ac = ckt.ac({ fstart: 10, fstop: 100e3, points: 10, sweep: 'dec' });
    assert.equal(ac.ok, true);

    // Find exact index for f = 1000 Hz (10 * 10^(20/10) = 1000)
    let fcIdx = -1;
    for (let k = 0; k < ac.f.length; k++) {
      if (Math.abs(ac.f[k] - 1000) < 1e-6) fcIdx = k;
    }
    assert.ok(fcIdx !== -1, '1000 Hz point should be in 10 pts/dec sweep from 10 Hz');
    const re = ac.v.out.re[fcIdx];
    const im = ac.v.out.im[fcIdx];
    const magDb = 20 * Math.log10(Math.hypot(re, im));
    const phaseDeg = (Math.atan2(im, re) * 180) / Math.PI;
    assert.ok(Math.abs(magDb - (-3.0102999566)) < 1e-6, `magDb=${magDb}`);
    assert.ok(Math.abs(phaseDeg - (-45)) < 1e-6, `phaseDeg=${phaseDeg}`);

    // Verify octave and linear sweeps too
    const oct = ckt.ac({ fstart: 250, fstop: 4000, points: 4, sweep: 'oct' });
    assert.equal(oct.ok, true);
    assert.equal(oct.f.length, 17);
    const lin = ckt.ac({ fstart: 500, fstop: 1500, points: 3, sweep: 'lin' });
    assert.equal(lin.ok, true);
    assert.equal(lin.f[1], 1000);
  });

  it('performs DC sweep on diode circuit and restores original source parameter', () => {
    const net = {
      nodes: ['0', 'in', 'vd'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: 5 } },
        { id: 'R1', type: 'R', nodes: ['in', 'vd'], params: { R: 1000 } },
        { id: 'D1', type: 'D', nodes: ['vd', '0'], params: { IS: 1e-14, N: 1 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const sweep = ckt.dc({ source: 'V1', start: 0, stop: 2, step: 0.25 });
    assert.equal(sweep.ok, true);
    assert.equal(sweep.x.length, 9);
    assert.ok(Math.abs(sweep.v.vd[0]) < 1e-9);
    assert.ok(sweep.i.D1[8] > 1e-3);
    // Original V1=5 must still hold in OP
    const op = ckt.op();
    assert.ok(Math.abs(op.v.in - 5) < 1e-12);
  });
});

describe('Analog Engine — Realtime, Robustness & Performance', () => {
  it('supports realtime({tmax}) incremental stepping and live setParam without recompiling', () => {
    const net = {
      nodes: ['0', 'in', 'swOut', 'out'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: 10 } },
        { id: 'SW1', type: 'SW', nodes: ['in', 'swOut'], params: { closed: false, Ron: 1, Roff: 1e9 } },
        { id: 'R1', type: 'R', nodes: ['swOut', 'out'], params: { R: 1000 } },
        { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C: 1e-6 } },
        { id: 'Rbleed', type: 'R', nodes: ['out', '0'], params: { R: 100000 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const rt = ckt.realtime({ tmax: 20e-6 });
    assert.deepEqual(rt.nodeOrder, ['0', 'in', 'swOut', 'out']);
    assert.deepEqual(rt.elemOrder, ['V1', 'SW1', 'R1', 'C1', 'Rbleed']);
    assert.equal(rt.pinOrder.length, 10);

    const s0 = rt.state();
    const outIdx = rt.nodeOrder.indexOf('out');
    assert.ok(s0.v[outIdx] < 1e-3);

    // Close switch live without recompiling and advance 1 tau (1 ms)
    rt.setParam('SW1', 'closed', true);
    for (let k = 0; k < 10; k++) {
      const adv = rt.advance(100e-6);
      assert.equal(adv.ok, true);
    }
    const s1 = rt.state();
    assert.ok(Math.abs(s1.t - 1e-3) < 1e-9);
    // Capacitor charged toward ~10*(100k/101k) with tau ~ 1 ms -> ~6.27 V
    assert.ok(s1.v[outIdx] > 5.8 && s1.v[outIdx] < 6.6, `v(out)=${s1.v[outIdx]}`);
    // Power conservation: sum of absorbed power across all elements == 0
    let totalP = 0;
    for (let k = 0; k < s1.p.length; k++) totalP += s1.p[k];
    assert.ok(Math.abs(totalP) < 1e-6, `Power mismatch: ${totalP}`);
  });

  it('handles extreme component value ranges (1e-15..1e15) accurately', () => {
    const net = {
      nodes: ['0', 'in', 'mid1', 'mid2'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: 10 } },
        { id: 'Rhi1', type: 'R', nodes: ['in', 'mid1'], params: { R: 1e15 } },
        { id: 'Rhi2', type: 'R', nodes: ['mid1', '0'], params: { R: 1e15 } },
        { id: 'Rlo1', type: 'R', nodes: ['in', 'mid2'], params: { R: 1e-6 } },
        { id: 'Rlo2', type: 'R', nodes: ['mid2', '0'], params: { R: 1e-6 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });
    const res = ckt.op();
    assert.equal(res.ok, true);
    assert.ok(Math.abs(res.v.mid1 - 5.0) < 1e-6, `1e15 divider failed: ${res.v.mid1}`);
    assert.ok(Math.abs(res.v.mid2 - 5.0) < 1e-9, `1e-6 divider failed: ${res.v.mid2}`);

    // Femtofarad transient
    const fCkt = createCircuit(
      {
        nodes: ['0', 'in', 'out'],
        elements: [
          { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: 5 } },
          { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R: 1e6 } },
          { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C: 1e-15, ic: 0 } } // tau = 1 ns
        ]
      },
      { devices: testDevices }
    );
    const fRes = fCkt.tran({ tstop: 3e-9, tstep: 2e-11, tmax: 2e-11, uic: true });
    assert.equal(fRes.ok, true);
    const v1ns = evalLinearInterp(fRes.t, fRes.v.out, 1e-9);
    assert.ok(Math.abs(v1ns - 5 * (1 - Math.exp(-1))) < 5e-3);
  });

  it('solves 100-node linear RC transient step in < 2 ms per step (CONTRACT §0.10)', () => {
    const N = 100;
    const nodes = ['0'];
    const elements = [{ id: 'V1', type: 'V', nodes: ['n0', '0'], params: { V: 5 } }];
    for (let i = 0; i < N; i++) {
      nodes.push(`n${i}`);
      elements.push({ id: `C${i}`, type: 'C', nodes: [`n${i}`, '0'], params: { C: 1e-9, ic: 0 } });
      if (i < N - 1) {
        elements.push({ id: `R${i}`, type: 'R', nodes: [`n${i}`, `n${i + 1}`], params: { R: 100 } });
      } else {
        elements.push({ id: `R${i}`, type: 'R', nodes: [`n${i}`, '0'], params: { R: 1000 } });
      }
    }
    const ckt = createCircuit({ nodes, elements }, { devices: testDevices });
    const res = ckt.tran({ tstop: 100e-6, tstep: 1e-6, tmax: 1e-6, uic: true });
    assert.equal(res.ok, true);
    assert.ok(res.stats.steps >= 100);
    assert.ok(
      res.stats.msPerStep < 2.0,
      `100-node transient step took ${res.stats.msPerStep.toFixed(3)} ms (budget < 2 ms)`
    );
  });

  it('exercises source stepping fallback, E_NO_CONVERGE, E_TIMESTEP, E_UNKNOWN_DEVICE, E_INVALID_ARG, and empty circuits', () => {
    // 1. Source stepping device: diverges at full source / gmin stepping unless srcFactor ramps up from 0
    const srcDevs = {
      ...testDevices,
      SRC_ONLY: {
        type: 'SRC_ONLY',
        pins: ['a', 'b'],
        nonlinear: true,
        branches: 0,
        states: 0,
        setup(el, c) {
          el.n = el.nodes.map(c.node);
        },
        load(el, s) {
          const [a, b] = el.n;
          const v = s.x(a) - s.x(b);
          // For any high source (srcFactor ~ 1) from v=0, huge exponential/oscillatory kick without damping,
          // while tracking from v=0 as srcFactor grows converges cleanly!
          const th = Math.tanh(40 * (v - 1.5));
          const i = 1e-3 * v + 0.05 * (1 + th) + s.gmin * v;
          const g = 1e-3 + 2.0 * (1 - th * th) + s.gmin;
          // Force direct Newton and gmin stepping to fail by declaring noncon when jumping directly from 0 at high V
          if (s.srcFactor === 1 && s.gmin > 1e-11) s.noncon();
          const ieq = i - g * v;
          s.G(a, a, g);
          s.G(a, b, -g);
          s.G(b, a, -g);
          s.G(b, b, g);
          s.I(a, -ieq);
          s.I(b, ieq);
        },
        probe(el, s) {
          const [a, b] = el.n;
          const v = s.x(a) - s.x(b);
          const i = 1e-3 * v + 0.05 * (1 + Math.tanh(40 * (v - 1.5)));
          return { i: [i, -i], p: v * i };
        }
      },
      NEVER_CONVERGE: {
        type: 'NEVER_CONVERGE',
        pins: ['a', 'b'],
        nonlinear: true,
        branches: 0,
        states: 0,
        setup(el, c) {
          el.n = el.nodes.map(c.node);
        },
        load(el, s) {
          const [a, b] = el.n;
          s.G(a, a, 1e-3);
          s.G(a, b, -1e-3);
          s.G(b, a, -1e-3);
          s.G(b, b, 1e-3);
          s.noncon();
        },
        probe() {
          return { i: [0, 0], p: 0 };
        }
      },
      TRAN_STALL: {
        type: 'TRAN_STALL',
        pins: ['a', 'b'],
        nonlinear: true,
        branches: 0,
        states: 0,
        setup(el, c) {
          el.n = el.nodes.map(c.node);
        },
        load(el, s) {
          const [a, b] = el.n;
          s.G(a, a, 1e-3);
          s.G(a, b, -1e-3);
          s.G(b, a, -1e-3);
          s.G(b, b, 1e-3);
          if (s.mode === 'tran' && s.t > 0) s.noncon();
        },
        probe() {
          return { i: [0, 0], p: 0 };
        }
      }
    };

    const srcCkt = createCircuit(
      {
        nodes: ['0', 'a', 'b'],
        elements: [
          { id: 'V1', type: 'V', nodes: ['a', '0'], params: { V: 5 } },
          { id: 'R1', type: 'R', nodes: ['a', 'b'], params: { R: 100 } },
          { id: 'S1', type: 'SRC_ONLY', nodes: ['b', '0'], params: {} }
        ]
      },
      { devices: srcDevs, options: { itl: 5 } }
    );
    const srcOp = srcCkt.op();
    assert.equal(srcOp.ok, true);
    assert.equal(srcOp.method, 'source');

    // 2. E_NO_CONVERGE bilingual error
    const noConvCkt = createCircuit(
      {
        nodes: ['0', 'a'],
        elements: [
          { id: 'V1', type: 'V', nodes: ['a', '0'], params: { V: 5 } },
          { id: 'BAD1', type: 'NEVER_CONVERGE', nodes: ['a', '0'], params: {} }
        ]
      },
      { devices: srcDevs, options: { itl: 6 } }
    );
    const errNc = noConvCkt.op();
    assert.equal(errNc.ok, false);
    assert.equal(errNc.code, 'E_NO_CONVERGE');
    assert.ok(errNc.msg.ar.length > 5 && errNc.msg.en.length > 5);
    assert.ok(errNc.hint.ar.length > 5 && errNc.hint.en.length > 5);

    // 3. E_TIMESTEP bilingual error
    const stallCkt = createCircuit(
      {
        nodes: ['0', 'a'],
        elements: [
          { id: 'V1', type: 'V', nodes: ['a', '0'], params: { V: 5 } },
          { id: 'ST1', type: 'TRAN_STALL', nodes: ['a', '0'], params: {} }
        ]
      },
      { devices: srcDevs, options: { itl: 5, dtMin: 1e-6 } }
    );
    const errTs = stallCkt.tran({ tstop: 1e-3, tstep: 1e-4, tmax: 1e-4 });
    assert.equal(errTs.ok, false);
    assert.equal(errTs.code, 'E_TIMESTEP');
    assert.ok(errTs.msg.ar.length > 5 && errTs.msg.en.length > 5);

    // 4. E_UNKNOWN_DEVICE & E_INVALID_ARG never throw
    const unkCkt = createCircuit(
      { nodes: ['0', 'a'], elements: [{ id: 'X1', type: 'NOPE', nodes: ['a', '0'], params: {} }] },
      { devices: testDevices }
    );
    assert.equal(unkCkt.op().code, 'E_UNKNOWN_DEVICE');
    assert.equal(unkCkt.tran({ tstop: 1, tstep: 0.1 }).code, 'E_UNKNOWN_DEVICE');
    assert.equal(unkCkt.ac({ fstart: 1, fstop: 10, points: 2 }).code, 'E_UNKNOWN_DEVICE');
    assert.equal(unkCkt.dc({ source: 'V1', start: 0, stop: 1, step: 1 }).code, 'E_UNKNOWN_DEVICE');
    assert.equal(unkCkt.realtime({ tmax: 1e-4 }).advance(1e-4).code, 'E_UNKNOWN_DEVICE');

    const emptyCkt = createCircuit({ nodes: ['0'], elements: [] }, { devices: testDevices });
    assert.equal(emptyCkt.op().ok, true);
    assert.equal(emptyCkt.tran({ tstop: -1, tstep: 1 }).code, 'E_INVALID_ARG');
    assert.equal(emptyCkt.ac({ fstart: 100, fstop: 10, points: 5 }).code, 'E_INVALID_ARG');
    assert.equal(emptyCkt.dc({ source: 'MISSING', start: 0, stop: 1, step: 0.5 }).code, 'E_INVALID_ARG');
  });

  it('handles inductor/cap cut-sets and realtime probe/reset cleanly', () => {
    // Inductor cut-set: series L1 + L2 between V1 and R1
    const net = {
      nodes: ['0', 'vin', 'mid', 'out'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['vin', '0'], params: { V: 10 } },
        { id: 'L1', type: 'L', nodes: ['vin', 'mid'], params: { L: 1e-3, ic: 0 } },
        { id: 'L2', type: 'L', nodes: ['mid', 'out'], params: { L: 1e-3, ic: 0 } },
        { id: 'R1', type: 'R', nodes: ['out', '0'], params: { R: 200 } }
      ]
    };
    const ckt = createCircuit(net, { devices: testDevices });

    // 1. DC-OP initialized realtime -> steady state I_L = 10 / 200 = 0.05 A
    const rtDc = ckt.realtime({ tmax: 1e-6 });
    assert.equal(rtDc.advance(5e-6).ok, true);
    assert.ok(Math.abs(rtDc.probe('L1').i[0] - 0.05) < 1e-9);

    // 2. UIC initialized realtime -> starts at 0 A and ramps with tau = 2 mH / 200 = 10 us
    const rtUic = ckt.realtime({ tmax: 5e-7, uic: true });
    assert.equal(rtUic.advance(10e-6).ok, true);
    const pr = rtUic.probe('L1');
    assert.ok(Math.abs(pr.i[0] - rtUic.probe('L2').i[0]) < 1e-9);
    assert.ok(Math.abs(pr.i[0] - 0.05 * (1 - Math.exp(-1))) < 5e-4, `got ${pr.i[0]}`);
    assert.equal(rtUic.reset().ok, true);
    assert.equal(rtUic.state().t, 0);
  });

  it('never returns truncated ok:true when dt collapses at dtMin (returns E_TIMESTEP)', () => {
    const jitterDevs = {
      ...testDevices,
      LTE_BOMB: {
        type: 'LTE_BOMB',
        pins: ['a', 'b'],
        nonlinear: true,
        branches: 0,
        states: 1,
        setup(el, c) {
          el.n = el.nodes.map(c.node);
          el.s0 = c.state(el, 0);
        },
        load(el, s) {
          const [a, b] = el.n;
          const v = s.x(a) - s.x(b);
          // Discontinuous huge state jump when t > 1 us so LTE stays > 1 even at dtMin
          const q = (s.mode === 'tran' && s.t > 1e-6) ? 1e3 * Math.sin(s.t * 1e18) : 1e-9 * v;
          const { geq, ceq } = s.integrate(el, el.s0, q, 1e-9);
          const g = 1e-3 + geq;
          s.G(a, a, g); s.G(a, b, -g); s.G(b, a, -g); s.G(b, b, g);
          s.I(a, -ceq); s.I(b, ceq);
        },
        probe() { return { i: [0, 0], p: 0 }; }
      }
    };
    const ckt = createCircuit(
      {
        nodes: ['0', 'a'],
        elements: [
          { id: 'V1', type: 'V', nodes: ['a', '0'], params: { V: 5 } },
          { id: 'B1', type: 'LTE_BOMB', nodes: ['a', '0'], params: {} }
        ]
      },
      { devices: jitterDevs, options: { dtMin: 1e-9 } }
    );
    const res = ckt.tran({ tstop: 1e-3, tstep: 1e-6, tmax: 1e-6 });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'E_TIMESTEP');
  });
});
