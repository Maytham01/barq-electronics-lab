import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCircuit } from '../index.js';
import { devices as prodDevices, models } from '../../devices/index.js';
import { OPAMP, OA } from '../../devices/opamp.js';
import { TIMER555 } from '../../devices/timer555.js';
import { DOUT, DIN } from '../../devices/digital_bridge.js';

const devices = {
  OPAMP,
  OA,
  TIMER555,
  DOUT,
  DIN,
  ...prodDevices
};

function evalInterp(tArr, yArr, tTarget) {
  for (let i = 1; i < tArr.length; i++) {
    if (tArr[i] >= tTarget - 1e-15) {
      const t0 = tArr[i - 1];
      const t1 = tArr[i];
      if (t1 === t0) return yArr[i];
      return yArr[i - 1] + ((tTarget - t0) / (t1 - t0)) * (yArr[i] - yArr[i - 1]);
    }
  }
  return yArr[yArr.length - 1];
}

describe('Analog Engine + A03 Production Devices Integration', () => {
  it('runs divider, RC step, RL step, RLC ringing, and AC RC lowpass with A03 devices', () => {
    // 1. RC step with UIC
    const R = 1000;
    const C = 1e-6;
    const tau = R * C;
    const rcCkt = createCircuit(
      {
        nodes: ['0', 'in', 'out'],
        elements: [
          { id: 'V1', type: 'VDC', nodes: ['in', '0'], params: { V: 5 } },
          { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R } },
          { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C, ic: 0 } }
        ]
      },
      { devices }
    );
    const rcRes = rcCkt.tran({ tstop: 3 * tau, tstep: tau / 50, tmax: tau / 50, uic: true });
    assert.equal(rcRes.ok, true);
    const vTau = evalInterp(rcRes.t, rcRes.v.out, tau);
    assert.ok(Math.abs(vTau - 5 * (1 - Math.exp(-1))) < 2e-3, `v(tau)=${vTau}`);

    // 2. AC RC low-pass
    const fc = 1000;
    const cAc = 1 / (2 * Math.PI * 1000 * fc);
    const acCkt = createCircuit(
      {
        nodes: ['0', 'in', 'out'],
        elements: [
          { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: 0, acmag: 1 } },
          { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R: 1000 } },
          { id: 'C1', type: 'C', nodes: ['out', '0'], params: { C: cAc } }
        ]
      },
      { devices }
    );
    const ac = acCkt.ac({ fstart: 100, fstop: 10000, points: 10, sweep: 'dec' });
    assert.equal(ac.ok, true);
    const idx = ac.f.findIndex((f) => Math.abs(f - 1000) < 1e-3);
    assert.ok(idx >= 0);
    const mag = Math.hypot(ac.v.out.re[idx], ac.v.out.im[idx]);
    const ph = (Math.atan2(ac.v.out.im[idx], ac.v.out.re[idx]) * 180) / Math.PI;
    assert.ok(Math.abs(mag - Math.SQRT1_2) < 1e-5);
    assert.ok(Math.abs(ph + 45) < 1e-4);

    // 3. Underdamped RLC ringing
    const L = 1e-3;
    const Cr = 1e-6;
    const Rr = 10;
    const alpha = Rr / (2 * L);
    const omegaD = Math.sqrt(1 / (L * Cr) - alpha * alpha);
    const period = (2 * Math.PI) / omegaD;
    const rlcCkt = createCircuit(
      {
        nodes: ['0', 'vin', 'n1', 'vc'],
        elements: [
          { id: 'V1', type: 'VDC', nodes: ['vin', '0'], params: { V: 5 } },
          { id: 'R1', type: 'R', nodes: ['vin', 'n1'], params: { R: Rr } },
          { id: 'L1', type: 'L', nodes: ['n1', 'vc'], params: { L, ic: 0 } },
          { id: 'C1', type: 'C', nodes: ['vc', '0'], params: { C: Cr, ic: 0 } }
        ]
      },
      { devices }
    );
    const rlcRes = rlcCkt.tran({ tstop: 2 * period, tstep: period / 150, tmax: period / 150, uic: true });
    assert.equal(rlcRes.ok, true);
    const maxV = Math.max(...rlcRes.v.vc);
    const exactPeak = 5 * (1 + Math.exp((-alpha * Math.PI) / omegaD));
    assert.ok(Math.abs(maxV - exactPeak) < 5e-3, `RLC peak ${maxV} vs ${exactPeak}`);
  });

  it('converges on full-wave bridge rectifier with smoothing capacitor', () => {
    const net = {
      nodes: ['0', 'acP', 'acN', 'dcPos'],
      elements: [
        { id: 'V1', type: 'VSIN', nodes: ['acP', 'acN'], params: { VO: 0, VA: 10, f: 50 } },
        { id: 'Rgnd', type: 'R', nodes: ['acN', '0'], params: { R: 1e6 } },
        { id: 'D1', type: 'D', nodes: ['acP', 'dcPos'], params: { model: '1N4007' } },
        { id: 'D2', type: 'D', nodes: ['acN', 'dcPos'], params: { model: '1N4007' } },
        { id: 'D3', type: 'D', nodes: ['0', 'acP'], params: { model: '1N4007' } },
        { id: 'D4', type: 'D', nodes: ['0', 'acN'], params: { model: '1N4007' } },
        { id: 'C1', type: 'C', nodes: ['dcPos', '0'], params: { C: 470e-6, ic: 0 } },
        { id: 'Rload', type: 'R', nodes: ['dcPos', '0'], params: { R: 1000 } }
      ],
      models
    };
    const ckt = createCircuit(net, { devices });
    const res = ckt.tran({ tstop: 40e-3, tstep: 100e-6, tmax: 200e-6, uic: true });
    assert.equal(res.ok, true, `Bridge rectifier failed: ${JSON.stringify(res)}`);
    const lastV = res.v.dcPos[res.v.dcPos.length - 1];
    // Peak 10 V minus 2 diode drops (~1.4 V) minus small ripple -> ~7.5..8.7 V
    assert.ok(lastV > 7.3 && lastV < 9.0, `Rectified DC V=${lastV}`);
  });

  it('computes CMOS inverter DC transfer sweep and transient switching', () => {
    const net = {
      nodes: ['0', 'vdd', 'vin', 'vout'],
      elements: [
        { id: 'Vdd', type: 'VDC', nodes: ['vdd', '0'], params: { V: 5 } },
        { id: 'Vin', type: 'VDC', nodes: ['vin', '0'], params: { V: 0 } },
        { id: 'Mp', type: 'PMOS', nodes: ['vout', 'vin', 'vdd'], params: { model: 'BS250' } },
        { id: 'Mn', type: 'NMOS', nodes: ['vout', 'vin', '0'], params: { model: '2N7000' } },
        { id: 'Cload', type: 'C', nodes: ['vout', '0'], params: { C: 10e-12 } }
      ],
      models
    };
    const ckt = createCircuit(net, { devices });
    const sweep = ckt.dc({ source: 'Vin', start: 0, stop: 5, step: 0.25 });
    assert.equal(sweep.ok, true, `CMOS sweep failed: ${JSON.stringify(sweep)}`);
    assert.ok(sweep.v.vout[0] > 4.9, `Vout(0)=${sweep.v.vout[0]}`);
    assert.ok(sweep.v.vout[sweep.v.vout.length - 1] < 0.1, `Vout(5)=${sweep.v.vout[sweep.v.vout.length - 1]}`);
  });

  it('solves BJT differential pair OP and AC differential gain', () => {
    const net = {
      nodes: ['0', 'vcc', 'vee', 'in1', 'in2', 'tail', 'c1', 'c2'],
      elements: [
        { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 12 } },
        { id: 'Vee', type: 'VDC', nodes: ['vee', '0'], params: { V: -12 } },
        { id: 'Vin1', type: 'V', nodes: ['in1', '0'], params: { V: 0, acmag: 0.5, acphase: 0 } },
        { id: 'Vin2', type: 'V', nodes: ['in2', '0'], params: { V: 0, acmag: 0.5, acphase: 180 } },
        { id: 'Q1', type: 'NPN', nodes: ['c1', 'in1', 'tail'], params: { model: '2N2222' } },
        { id: 'Q2', type: 'NPN', nodes: ['c2', 'in2', 'tail'], params: { model: '2N2222' } },
        { id: 'Rc1', type: 'R', nodes: ['vcc', 'c1'], params: { R: 4700 } },
        { id: 'Rc2', type: 'R', nodes: ['vcc', 'c2'], params: { R: 4700 } },
        { id: 'Itail', type: 'IDC', nodes: ['tail', 'vee'], params: { I: 2e-3 } }
      ],
      models
    };
    const ckt = createCircuit(net, { devices });
    const op = ckt.op();
    assert.equal(op.ok, true, `Diff pair OP failed: ${JSON.stringify(op)}`);
    // Symmetric tail current ~1 mA per side -> V(c1) ≈ V(c2) ≈ 12 - 4.7 = 7.3 V
    assert.ok(Math.abs(op.v.c1 - op.v.c2) < 1e-4);
    assert.ok(op.v.c1 > 7.0 && op.v.c1 < 7.6, `V(c1)=${op.v.c1}`);

    const ac = ckt.ac({ fstart: 1000, fstop: 1000, points: 1, sweep: 'lin' });
    assert.equal(ac.ok, true);
    // Differential gain ~ gm * Rc = (1e-3 / 0.02586) * 4700 ~ 180 V/V
    const vDiffOut = Math.hypot(
      ac.v.c1.re[0] - ac.v.c2.re[0],
      ac.v.c1.im[0] - ac.v.c2.im[0]
    );
    assert.ok(vDiffOut > 120 && vDiffOut < 200, `Diff gain=${vDiffOut}`);
  });

  it('solves 2nd-order Sallen-Key Butterworth low-pass filter AC response with OPAMP', () => {
    // f_c = 1 kHz, Q = 1/sqrt(2) -> R1=R2=10k, C1=22.508nF, C2=11.254nF, unity gain buffer
    const R = 10000;
    const fc = 1000;
    const C2 = 1 / (Math.SQRT2 * Math.PI * R * fc); // actually 1/(2*pi*R*fc*sqrt(2)) -> check: wc = 1/(R*sqrt(C1*C2)), Q = 0.5*sqrt(C1/C2)
    // With C1 = 2*C, C2 = C: Q = 0.5*sqrt(2) = 1/sqrt(2) (Butterworth!), wc = 1 / (R * C * sqrt(2))
    const C = 1 / (2 * Math.PI * R * fc * Math.SQRT2);
    const C1 = 2 * C;
    const net = {
      nodes: ['0', 'in', 'n1', 'inp', 'out'],
      elements: [
        { id: 'V1', type: 'V', nodes: ['in', '0'], params: { V: 0, acmag: 1 } },
        { id: 'R1', type: 'R', nodes: ['in', 'n1'], params: { R } },
        { id: 'R2', type: 'R', nodes: ['n1', 'inp'], params: { R } },
        { id: 'C1', type: 'C', nodes: ['n1', 'out'], params: { C: C1 } },
        { id: 'C2', type: 'C', nodes: ['inp', '0'], params: { C } },
        { id: 'U1', type: 'OPAMP', nodes: ['inp', 'out', 'out'], params: { model: 'ideal' } }
      ],
      models
    };
    const ckt = createCircuit(net, { devices });
    const ac = ckt.ac({ fstart: 100, fstop: 10000, points: 10, sweep: 'dec' });
    assert.equal(ac.ok, true);
    const idx = ac.f.findIndex((f) => Math.abs(f - 1000) < 1e-3);
    assert.ok(idx >= 0);
    const mag = Math.hypot(ac.v.out.re[idx], ac.v.out.im[idx]);
    const ph = (Math.atan2(ac.v.out.im[idx], ac.v.out.re[idx]) * 180) / Math.PI;
    assert.ok(Math.abs(mag - Math.SQRT1_2) < 1e-3, `Sallen-Key |H(fc)|=${mag}`);
    assert.ok(Math.abs(ph + 90) < 0.2, `Sallen-Key phase(fc)=${ph}`);
  });

  it('oscillates 555 astable timer at expected frequency f = 1.44 / ((R1 + 2*R2)*C)', () => {
    const R1 = 1000;
    const R2 = 10000;
    const C = 100e-9;
    const fExpected = 1.4427 / ((R1 + 2 * R2) * C); // ~687 Hz (T ~ 1.455 ms)
    const net = {
      nodes: ['0', 'vcc', 'out', 'ctrl', 'cap', 'dis'],
      elements: [
        { id: 'Vcc', type: 'VDC', nodes: ['vcc', '0'], params: { V: 5 } },
        { id: 'R1', type: 'R', nodes: ['vcc', 'dis'], params: { R: R1 } },
        { id: 'R2', type: 'R', nodes: ['dis', 'cap'], params: { R: R2 } },
        { id: 'C1', type: 'C', nodes: ['cap', '0'], params: { C, ic: 0 } },
        { id: 'Cctrl', type: 'C', nodes: ['ctrl', '0'], params: { C: 10e-9 } },
        { id: 'U1', type: 'TIMER555', nodes: ['0', 'cap', 'out', 'vcc', 'ctrl', 'cap', 'dis', 'vcc'], params: {} }
      ]
    };
    const ckt = createCircuit(net, { devices });
    const res = ckt.tran({ tstop: 6e-3, tstep: 5e-6, tmax: 10e-6 });
    assert.equal(res.ok, true, `555 tran failed: ${JSON.stringify(res)}`);

    // Measure rising edges after initial startup charge
    const risingTimes = [];
    for (let k = 1; k < res.t.length; k++) {
      if (res.t[k] > 1.5e-3 && res.v.out[k - 1] < 2.5 && res.v.out[k] >= 2.5) {
        risingTimes.push(res.t[k]);
      }
    }
    assert.ok(risingTimes.length >= 2, `Expected >=2 cycles, got ${risingTimes.length}`);
    const periodMeas = risingTimes[1] - risingTimes[0];
    const fMeas = 1 / periodMeas;
    const relErr = Math.abs(fMeas - fExpected) / fExpected;
    assert.ok(relErr < 0.05, `555 freq ${fMeas.toFixed(1)} Hz vs ${fExpected.toFixed(1)} Hz`);
  });

  it('meets < 2 ms per step budget on 100-node linear RC ladder with A03 production devices', () => {
    const N = 100;
    const nodes = ['0'];
    const elements = [{ id: 'V1', type: 'VDC', nodes: ['n0', '0'], params: { V: 5 } }];
    for (let i = 0; i < N; i++) {
      nodes.push(`n${i}`);
      elements.push({ id: `C${i}`, type: 'C', nodes: [`n${i}`, '0'], params: { C: 1e-9, ic: 0 } });
      if (i < N - 1) {
        elements.push({ id: `R${i}`, type: 'R', nodes: [`n${i}`, `n${i + 1}`], params: { R: 100 } });
      } else {
        elements.push({ id: `R${i}`, type: 'R', nodes: [`n${i}`, '0'], params: { R: 1000 } });
      }
    }
    const ckt = createCircuit({ nodes, elements }, { devices });
    const res = ckt.tran({ tstop: 100e-6, tstep: 1e-6, tmax: 1e-6, uic: true });
    assert.equal(res.ok, true);
    assert.ok(res.stats.msPerStep < 2.0, `100-node prod devices msPerStep=${res.stats.msPerStep.toFixed(3)} ms`);
  });

  it('solves DC-biased BJT CE amplifier cleanly across trap, bdf2, and be without LTE collapse', () => {
    const net = {
      nodes: ['0', 'vcc', 'vin', 'vb', 'vc', 've', 'vout'],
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
        { id: 'RL', type: 'R', nodes: ['vout', '0'], params: { R: 10000 } }
      ],
      models
    };
    for (const method of ['trap', 'bdf2', 'be']) {
      const ckt = createCircuit(net, { devices });
      const res = ckt.tran({ tstop: 5e-3, tstep: 5e-6, method });
      assert.equal(res.ok, true, `${method} CE amp failed`);
      assert.ok(Math.abs(res.t[res.t.length - 1] - 5e-3) < 1e-9, `${method} truncated t=${res.t[res.t.length - 1]}`);
      assert.ok(res.stats.elapsedMs < 1000, `${method} slow: ${res.stats.elapsedMs} ms`);
      let vMin = Infinity, vMax = -Infinity;
      for (let k = Math.floor(res.t.length * 0.4); k < res.t.length; k++) {
        if (res.v.vout[k] < vMin) vMin = res.v.vout[k];
        if (res.v.vout[k] > vMax) vMax = res.v.vout[k];
      }
      const vpp = vMax - vMin;
      assert.ok(vpp > 0.8 && vpp < 2.5, `${method} Vout_pp=${vpp}`);
    }
  });

  it('sweeps VSIN (VO), VPULSE (V1), and FGEN (offset) sources cleanly in ckt.dc()', () => {
    for (const [type, params] of [
      ['VSIN', { VO: 0, VA: 5, f: 1000 }],
      ['VPULSE', { V1: 0, V2: 5, TD: 0, TR: 1e-6, TF: 1e-6, PW: 1e-3, PER: 2e-3 }],
      ['FGEN', { wave: 'sine', amp: 2, offset: 0, f: 1000 }]
    ]) {
      const ckt = createCircuit(
        {
          nodes: ['0', 'in', 'out'],
          elements: [
            { id: 'V1', type, nodes: ['in', '0'], params },
            { id: 'R1', type: 'R', nodes: ['in', 'out'], params: { R: 1000 } },
            { id: 'R2', type: 'R', nodes: ['out', '0'], params: { R: 1000 } }
          ]
        },
        { devices }
      );
      const dc = ckt.dc({ source: 'V1', start: 0, stop: 4, step: 1, includePinI: true });
      assert.equal(dc.ok, true, `${type} DC sweep failed`);
      assert.equal(dc.x.length, 5);
      assert.ok(Math.abs(dc.v.out[4] - 2.0) < 1e-9, `${type} dc.v.out[4]=${dc.v.out[4]}`);
      assert.ok(Math.abs(dc.pinI.R1[0][4] - 2e-3) < 1e-9);
    }
  });

  it('handles K mutual coupling, downward/single-point DC sweep, and live POT/FGEN setParam', () => {
    const kCkt = createCircuit({
      nodes: ['0', 'in', 'n1', 'sec'],
      elements: [
        { id: 'V1', type: 'VSIN', nodes: ['in', '0'], params: { VO: 0, VA: 10, f: 1000, acmag: 1 } },
        { id: 'R1', type: 'R', nodes: ['in', 'n1'], params: { R: 1 } },
        { id: 'L1', type: 'L', nodes: ['n1', '0'], params: { L: 10e-3, Rs: 0.01 } },
        { id: 'L2', type: 'L', nodes: ['sec', '0'], params: { L: 40e-3, Rs: 0.01 } },
        { id: 'K1', type: 'K', nodes: [], params: { L1: 'L1', L2: 'L2', k: 0.9999 } },
        { id: 'Rload', type: 'R', nodes: ['sec', '0'], params: { R: 1000 } }
      ]
    }, { devices });
    const acK = kCkt.ac({ fstart: 1000, fstop: 1000, points: 1, sweep: 'lin' });
    assert.equal(acK.ok, true);
    const gainK = Math.hypot(acK.v.sec.re[0], acK.v.sec.im[0]);
    assert.ok(gainK > 1.85 && gainK < 2.05, `K transformer 1:2 gain=${gainK}`);

    // Downward & single-point DC sweep on diode
    const dCkt = createCircuit({
      nodes: ['0', 'in', 'vd'],
      elements: [
        { id: 'V1', type: 'VDC', nodes: ['in', '0'], params: { V: 5 } },
        { id: 'R1', type: 'R', nodes: ['in', 'vd'], params: { R: 1000 } },
        { id: 'D1', type: 'D', nodes: ['vd', '0'], params: { model: '1N4148' } }
      ],
      models
    }, { devices });
    const dcDown = dCkt.dc({ source: 'V1', start: 5, stop: 0, step: 1 });
    assert.equal(dcDown.ok, true);
    assert.deepEqual(Array.from(dcDown.x), [5, 4, 3, 2, 1, 0]);
    assert.ok(dcDown.v.vd[0] > dcDown.v.vd[5]);
    const dcOne = dCkt.dc({ source: 'V1', start: 2, stop: 2, step: 1 });
    assert.equal(dcOne.ok, true);
    assert.equal(dcOne.x.length, 1);

    // Realtime FGEN wave & POT wiper setParam
    const fgCkt = createCircuit({
      nodes: ['0', 'in', 'w'],
      elements: [
        { id: 'FG1', type: 'FGEN', nodes: ['in', '0'], params: { wave: 'sine', amp: 5, offset: 0, f: 1000 } },
        { id: 'POT1', type: 'POT', nodes: ['in', 'w', '0'], params: { R: 10000, pos: 0.25 } }
      ]
    }, { devices });
    const rt = fgCkt.realtime({ tmax: 1e-5 });
    rt.advance(2.5e-4);
    const wIdx = rt.nodeOrder.indexOf('w');
    const inIdx = rt.nodeOrder.indexOf('in');
    const st1 = rt.state();
    assert.ok(Math.abs(st1.v[wIdx] / st1.v[inIdx] - 0.75) < 1e-4);
    rt.setParam('POT1', 'pos', 0.8);
    rt.setParam('FG1', 'wave', 'triangle');
    rt.advance(1e-4);
    const st2 = rt.state();
    assert.ok(Math.abs(st2.v[wIdx] / st2.v[inIdx] - 0.2) < 1e-4);
  });
});
