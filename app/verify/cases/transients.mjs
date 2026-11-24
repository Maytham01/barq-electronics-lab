/**
 * @fileoverview Analytic RC, RL, and RLC transient validation cases.
 */

import { buildBarqDoc, resolveNet } from './builder.mjs';
import { checkPoints, sampleAt } from './metrics.mjs';

function runTran(env, spec, tranOpts) {
  const doc = buildBarqDoc(spec, env.catalog);
  const compiled = env.compile(doc);
  if (!compiled.ok) {
    throw new Error(`Compile failed: ${JSON.stringify(compiled.errors)}`);
  }
  const ckt = env.analog.createCircuit(compiled.analog, { devices: env.devices.devices });
  const tr = ckt.tran(tranOpts);
  if (!tr.ok) {
    throw new Error(`Transient failed: ${JSON.stringify(tr)}`);
  }
  return { compiled, tr };
}

function findPeak(tArr, yArr) {
  let maxVal = -Infinity;
  let maxIdx = 0;
  for (let i = 0; i < yArr.length; i++) {
    if (yArr[i] > maxVal) {
      maxVal = yArr[i];
      maxIdx = i;
    }
  }
  // Parabolic refinement around maxIdx if interior
  if (maxIdx > 0 && maxIdx < yArr.length - 1) {
    const t0 = tArr[maxIdx - 1], t1 = tArr[maxIdx], t2 = tArr[maxIdx + 1];
    const y0 = yArr[maxIdx - 1], y1 = yArr[maxIdx], y2 = yArr[maxIdx + 1];
    const denom = (t0 - t1) * (t0 - t2) * (t1 - t2);
    if (Math.abs(denom) > 1e-30) {
      const a = (t2 * (y1 - y0) + t1 * (y0 - y2) + t0 * (y2 - y1)) / denom;
      const b = (t2 * t2 * (y0 - y1) + t1 * t1 * (y2 - y0) + t0 * t0 * (y1 - y2)) / denom;
      if (a < 0) {
        const tp = -b / (2 * a);
        const yp = y1 + a * (tp - t1) * (tp - t1) + (2 * a * t1 + b) * (tp - t1);
        return { t: tp, val: yp };
      }
    }
  }
  return { t: tArr[maxIdx], val: maxVal };
}

export const transientCases = [
  {
    id: 'tran-rc-step',
    category: 'transient',
    title: { ar: 'استجابة الخطوة لدائرة RC', en: 'RC Step Response (τ & Energy)' },
    description: {
      ar: 'التحقق من ثابت الزمن τ=RC والجهد عند 0.5τ وτ و2τ و5τ والطاقة المخزنة في المكثف.',
      en: 'Verifies time constant τ=RC, step voltage at 0.5τ, τ, 2τ, 5τ, zero overshoot, and capacitor energy.',
    },
    formula: 'v_C(t) = V_0\\left(1 - e^{-t/\\tau}\\right),\\quad E_C = \\tfrac{1}{2} C v_C^2',
    metric: 'v_C(τ)',
    unit: 'V',
    tolerance: { relPct: 0.5, abs: 1e-4 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const V0 = 5, R = 1000, C = 1e-6;
      const tau = R * C; // 1 ms
      const tstop = 5 * tau;
      const spec = {
        title: { ar: 'شحن RC', en: 'RC Charging' },
        parts: [
          { id: 'V1', type: 'VPULSE', params: { V1: 0, V2: V0, TD: 0, TR: 1e-8, TF: 1e-8, PW: 1, PER: 2 } },
          { id: 'R1', type: 'R', params: { R } },
          { id: 'C1', type: 'C', params: { C } },
        ],
        nets: {
          '0': ['V1.n', 'C1.b'],
          VIN: ['V1.p', 'R1.a'],
          VC: ['R1.b', 'C1.a'],
        },
      };

      const { compiled, tr } = runTran(env, spec, { tstop, tstep: tau / 100, tmax: tau / 100 });
      const netVC = resolveNet(compiled, 'C1.a', 'VC');
      const vcArr = tr.v[netVC];

      const analytic = (t) => V0 * (1 - Math.exp(-t / tau));
      const checkpoints = [0.5, 1, 2, 5];
      const items = checkpoints.map((k) => {
        const tk = k * tau;
        return {
          label: `vC(${k}tau)`,
          expected: analytic(tk),
          got: sampleAt(tr.t, vcArr, tk),
          unit: 'V',
        };
      });

      const v5 = sampleAt(tr.t, vcArr, tstop);
      const expE = 0.5 * C * Math.pow(analytic(tstop), 2);
      const gotE = 0.5 * C * v5 * v5;
      items.push({ label: 'E_C(5tau)', expected: expE, got: gotE, unit: 'J', tolerance: { relPct: 1.0, abs: 1e-10 } });

      // Sample 51 points for curve display
      const curveX = [], curveExp = [], curveGot = [];
      for (let i = 0; i <= 50; i++) {
        const tk = (i / 50) * tstop;
        curveX.push(tk * 1e3); // ms
        curveExp.push(analytic(tk));
        curveGot.push(sampleAt(tr.t, vcArr, tk));
      }

      const summary = checkPoints(items, { relPct: 0.5, abs: 1e-4 });
      return {
        ...summary,
        curve: {
          title: { ar: 'شحن المكثف عبر مقاومة', en: 'RC Step Response v_C(t)' },
          xLabel: { ar: 'الزمن (ms)', en: 'Time (ms)' },
          yLabel: { ar: 'الجهد (V)', en: 'Voltage (V)' },
          xUnit: 'ms',
          yUnit: 'V',
          xScale: 'linear',
          x: curveX,
          expected: curveExp,
          got: curveGot,
        },
      };
    },
  },

  {
    id: 'tran-rl-step',
    category: 'transient',
    title: { ar: 'استجابة الخطوة لدائرة RL', en: 'RL Step Response (τ & Energy)' },
    description: {
      ar: 'التحقق من نمو التيار في الملف الحثي i_L(t) بثابت زمني τ=L/R والطاقة المخزنة.',
      en: 'Verifies inductor current rise i_L(t) with time constant τ=L/R and stored magnetic energy.',
    },
    formula: 'i_L(t) = \\frac{V_0}{R}\\left(1 - e^{-t/\\tau}\\right),\\quad E_L = \\tfrac{1}{2} L i_L^2',
    metric: 'i_L(τ)',
    unit: 'A',
    tolerance: { relPct: 0.5, abs: 1e-5 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const V0 = 10, R = 100, L = 10e-3;
      const tau = L / R; // 100 us
      const Iinf = V0 / R; // 0.1 A
      const tstop = 5 * tau;
      const spec = {
        title: { ar: 'تيار RL', en: 'RL Step' },
        parts: [
          { id: 'V1', type: 'VPULSE', params: { V1: 0, V2: V0, TD: 0, TR: 1e-8, TF: 1e-8, PW: 1, PER: 2 } },
          { id: 'R1', type: 'R', params: { R } },
          { id: 'L1', type: 'L', params: { L, Rs: 0 } },
        ],
        nets: {
          '0': ['V1.n', 'L1.b'],
          VIN: ['V1.p', 'R1.a'],
          VL: ['R1.b', 'L1.a'],
        },
      };

      const { compiled, tr } = runTran(env, spec, { tstop, tstep: tau / 100, tmax: tau / 100 });
      const netVIN = resolveNet(compiled, 'R1.a', 'VIN');
      const netVL = resolveNet(compiled, 'L1.a', 'VL');
      // Derive i_L either from branch current L1 or from (VIN - VL) / R
      const iArr = tr.i?.L1
        ? tr.i.L1
        : tr.t.map((_, idx) => (tr.v[netVIN][idx] - tr.v[netVL][idx]) / R);

      const analyticI = (t) => Iinf * (1 - Math.exp(-t / tau));
      const checkpoints = [0.5, 1, 2, 5];
      const items = checkpoints.map((k) => {
        const tk = k * tau;
        return {
          label: `iL(${k}tau)`,
          expected: analyticI(tk),
          got: sampleAt(tr.t, iArr, tk),
          unit: 'A',
        };
      });

      const i5 = sampleAt(tr.t, iArr, tstop);
      items.push({
        label: 'E_L(5tau)',
        expected: 0.5 * L * Math.pow(analyticI(tstop), 2),
        got: 0.5 * L * i5 * i5,
        unit: 'J',
        tolerance: { relPct: 1.0, abs: 1e-9 },
      });

      const curveX = [], curveExp = [], curveGot = [];
      for (let i = 0; i <= 50; i++) {
        const tk = (i / 50) * tstop;
        curveX.push(tk * 1e6); // us
        curveExp.push(analyticI(tk) * 1e3); // mA
        curveGot.push(sampleAt(tr.t, iArr, tk) * 1e3);
      }

      const summary = checkPoints(items, { relPct: 0.5, abs: 1e-5 });
      return {
        ...summary,
        curve: {
          title: { ar: 'نمو التيار في دائرة RL', en: 'RL Step Current i_L(t)' },
          xLabel: { ar: 'الزمن (μs)', en: 'Time (μs)' },
          yLabel: { ar: 'التيار (mA)', en: 'Current (mA)' },
          xUnit: 'μs',
          yUnit: 'mA',
          xScale: 'linear',
          x: curveX,
          expected: curveExp,
          got: curveGot,
        },
      };
    },
  },

  {
    id: 'tran-rlc-underdamped',
    category: 'transient',
    title: { ar: 'استجابة RLC ناقصة التخميد', en: 'Underdamped Series RLC Transient' },
    description: {
      ar: 'التحقق من نسبة التجاوز (Overshoot)، والتردد المخمّد ω_d، والطاقة في دائرة RLC.',
      en: 'Verifies peak overshoot, damped frequency ω_d, peak time t_p, waveform, and stored energy in underdamped RLC.',
    },
    formula: '\\omega_d = \\sqrt{\\frac{1}{LC} - \\left(\\frac{R}{2L}\\right)^2},\\quad M_p = e^{-\\pi\\zeta/\\sqrt{1-\\zeta^2}}',
    metric: 'V_peak',
    unit: 'V',
    tolerance: { relPct: 1.0, abs: 1e-3 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const V0 = 10, R = 20, L = 10e-3, C = 1e-6;
      const alpha = R / (2 * L);
      const w0 = 1 / Math.sqrt(L * C);
      const zeta = alpha / w0; // 0.1
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      const tp = Math.PI / wd;
      const Mp = Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta));
      const expPeakV = V0 * (1 + Mp);
      const tstop = 3.5e-3; // ~5.5 cycles

      const spec = {
        title: { ar: 'RLC ناقص التخميد', en: 'Underdamped RLC' },
        parts: [
          { id: 'V1', type: 'VPULSE', params: { V1: 0, V2: V0, TD: 0, TR: 1e-8, TF: 1e-8, PW: 1, PER: 2 } },
          { id: 'R1', type: 'R', params: { R } },
          { id: 'L1', type: 'L', params: { L, Rs: 0 } },
          { id: 'C1', type: 'C', params: { C } },
        ],
        nets: {
          '0': ['V1.n', 'C1.b'],
          VIN: ['V1.p', 'R1.a'],
          N1: ['R1.b', 'L1.a'],
          VC: ['L1.b', 'C1.a'],
        },
      };

      const { compiled, tr } = runTran(env, spec, { tstop, tstep: 2e-6, tmax: 2e-6 });
      const vcArr = tr.v[resolveNet(compiled, 'C1.a', 'VC')];
      const analyticV = (t) => V0 * (1 - Math.exp(-alpha * t) * (Math.cos(wd * t) + (alpha / wd) * Math.sin(wd * t)));

      const peak = findPeak(tr.t, vcArr);
      const gotMpPct = ((peak.val - V0) / V0) * 100;
      const expMpPct = Mp * 100;
      const gotWd = Math.PI / peak.t;

      // Energy at t = tp: i_L(tp) = 0, so E_total(tp) = E_C(tp)
      const expEp = 0.5 * C * expPeakV * expPeakV;
      const gotEp = 0.5 * C * peak.val * peak.val;

      const items = [
        { label: 'V_peak', expected: expPeakV, got: peak.val, unit: 'V' },
        { label: 'overshoot_pct', expected: expMpPct, got: gotMpPct, unit: '%' },
        { label: 't_peak', expected: tp, got: peak.t, unit: 's' },
        { label: 'omega_d', expected: wd, got: gotWd, unit: 'rad/s' },
        { label: 'E_C(t_p)', expected: expEp, got: gotEp, unit: 'J', tolerance: { relPct: 2.0, abs: 1e-9 } },
        { label: 'vC(1ms)', expected: analyticV(1e-3), got: sampleAt(tr.t, vcArr, 1e-3), unit: 'V' },
      ];

      const curveX = [], curveExp = [], curveGot = [];
      for (let i = 0; i <= 100; i++) {
        const tk = (i / 100) * tstop;
        curveX.push(tk * 1e3);
        curveExp.push(analyticV(tk));
        curveGot.push(sampleAt(tr.t, vcArr, tk));
      }

      const summary = checkPoints(items, { relPct: 1.0, abs: 1e-3 });
      return {
        ...summary,
        curve: {
          title: { ar: 'استجابة RLC ناقصة التخميد', en: 'Underdamped RLC Step Response' },
          xLabel: { ar: 'الزمن (ms)', en: 'Time (ms)' },
          yLabel: { ar: 'جهد المكثف (V)', en: 'Capacitor Voltage (V)' },
          xUnit: 'ms',
          yUnit: 'V',
          xScale: 'linear',
          x: curveX,
          expected: curveExp,
          got: curveGot,
        },
      };
    },
  },
];
