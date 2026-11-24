/**
 * @fileoverview Analytic AC filter, resonance Q, op-amp gain/GBW, and transformer cases.
 */

import { buildBarqDoc, resolveNet } from './builder.mjs';
import { checkPoints } from './metrics.mjs';

function runAc(env, spec, acOpts) {
  const doc = buildBarqDoc(spec, env.catalog);
  const compiled = env.compile(doc);
  if (!compiled.ok) {
    throw new Error(`Compile failed: ${JSON.stringify(compiled.errors)}`);
  }
  const ckt = env.analog.createCircuit(compiled.analog, { devices: env.devices.devices });
  const ac = ckt.ac(acOpts);
  if (!ac.ok) {
    throw new Error(`AC failed: ${JSON.stringify(ac)}`);
  }
  return { compiled, ac };
}

function cdiv(ar, ai, br, bi) {
  const d = br * br + bi * bi;
  return [(ar * br + ai * bi) / d, (ai * br - ar * bi) / d];
}

function unwrapDeg(angles) {
  const out = [...angles];
  for (let i = 1; i < out.length; i++) {
    while (out[i] - out[i - 1] > 180) out[i] -= 360;
    while (out[i] - out[i - 1] < -180) out[i] += 360;
  }
  return out;
}

function magDb(mag) {
  return 20 * Math.log10(Math.max(mag, 1e-15));
}

export const acCases = [
  {
    id: 'ac-rc-lowpass',
    category: 'ac',
    title: { ar: 'مرشح الترددات المنخفضة RC (المقدار والطور)', en: '1st-Order RC Low-Pass Filter (Mag & Phase)' },
    description: {
      ar: 'التحقق من منحنى بود (المقدار والطور) عبر عدة عقود ترددية وتردد القطع عند -3 dB و -45°.',
      en: 'Verifies magnitude and phase across 4 frequency decades including -3.01 dB and -45° at f_c.',
    },
    formula: 'H(j\\omega) = \\frac{1}{1 + j\\omega R C},\\quad f_c = \\frac{1}{2\\pi R C}',
    metric: '|H(f_c)|',
    unit: 'V/V',
    tolerance: { relPct: 0.2, abs: 1e-4 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const R = 1000;
      const fc = 1000;
      const C = 1 / (2 * Math.PI * R * fc); // ~159.155 nF

      const spec = {
        title: { ar: 'مرشح RC', en: 'RC Low-Pass' },
        parts: [
          { id: 'V1', type: 'VSIN', params: { VO: 0, VA: 1, f: fc, phase: 0, td: 0, acmag: 1 } },
          { id: 'R1', type: 'R', params: { R } },
          { id: 'C1', type: 'C', params: { C } },
        ],
        nets: {
          '0': ['V1.n', 'C1.b'],
          VIN: ['V1.p', 'R1.a'],
          VOUT: ['R1.b', 'C1.a'],
        },
      };

      const { compiled, ac } = runAc(env, spec, { fstart: 10, fstop: 100000, points: 10, sweep: 'dec' });
      const nIn = resolveNet(compiled, 'R1.a', 'VIN');
      const nOut = resolveNet(compiled, 'C1.a', 'VOUT');
      const vin = ac.v[nIn];
      const vout = ac.v[nOut];

      const gotPhases = [];
      const expPhases = [];
      const gotMags = [];
      const expMags = [];
      const freqs = Array.from(ac.f);

      for (let i = 0; i < freqs.length; i++) {
        const w = 2 * Math.PI * freqs[i];
        const [hr, hi] = cdiv(vout.re[i], vout.im[i], vin.re[i], vin.im[i]);
        gotMags.push(Math.hypot(hr, hi));
        gotPhases.push((Math.atan2(hi, hr) * 180) / Math.PI);

        const x = w * R * C;
        expMags.push(1 / Math.sqrt(1 + x * x));
        expPhases.push((-Math.atan(x) * 180) / Math.PI);
      }

      const items = [];
      for (let i = 0; i < freqs.length; i++) {
        if (i % 4 === 0 || Math.abs(freqs[i] - fc) / fc < 0.05) {
          const fLabel = freqs[i].toFixed(1) + 'Hz';
          items.push({
            label: `mag@${fLabel}`,
            expected: expMags[i],
            got: gotMags[i],
            unit: 'V/V',
            tolerance: { relPct: 0.2, abs: 1e-4 },
          });
          items.push({
            label: `phase@${fLabel}`,
            expected: expPhases[i],
            got: gotPhases[i],
            unit: 'deg',
            tolerance: { abs: 0.2 },
          });
        }
      }

      const summary = checkPoints(items);
      return {
        ...summary,
        curve: {
          title: { ar: 'استجابة التردد لمرشح RC', en: 'RC Low-Pass Bode Response' },
          xLabel: { ar: 'التردد (Hz)', en: 'Frequency (Hz)' },
          yLabel: { ar: 'الكسب (dB)', en: 'Magnitude (dB)' },
          y2Label: { ar: 'الطور (°)', en: 'Phase (°)' },
          xUnit: 'Hz',
          yUnit: 'dB',
          y2Unit: '°',
          xScale: 'log',
          x: freqs,
          expected: expMags.map(magDb),
          got: gotMags.map(magDb),
          expected2: expPhases,
          got2: gotPhases,
        },
      };
    },
  },

  {
    id: 'ac-sallen-key-butterworth',
    category: 'ac',
    title: { ar: 'مرشح سالن-كي باتروورث من الدرجة الثانية', en: '2nd-Order Sallen–Key Butterworth LPF' },
    description: {
      ar: 'التحقق من الاستجابة المسطحة العظمى (Q = 1/√2) والمقدار والطور عند الترددات حول f_0.',
      en: 'Verifies maximally flat Q=1/√2 2nd-order Sallen–Key Butterworth magnitude (-40 dB/dec) and phase.',
    },
    formula: 'H(s) = \\frac{\\omega_0^2}{s^2 + \\sqrt{2}\\omega_0 s + \\omega_0^2},\\quad |H(j\\omega)| = \\frac{1}{\\sqrt{1+(\\omega/\\omega_0)^4}}',
    metric: '|H(f_0)|',
    unit: 'V/V',
    tolerance: { relPct: 0.5, abs: 1e-4 },
    requiredModules: ['A05', 'A02', 'A03'],
    requiredDevices: ['VSIN', 'R', 'C', 'OPAMP'],
    async run(env) {
      const f0 = 1000;
      const w0 = 2 * Math.PI * f0;
      const R = 10000;
      // Unity-gain Sallen-Key Butterworth: R1=R2=R, C1 = sqrt(2)/(w0*R), C2 = 1/(sqrt(2)*w0*R)
      const C1 = Math.SQRT2 / (w0 * R);
      const C2 = 1 / (Math.SQRT2 * w0 * R);

      const spec = {
        title: { ar: 'سالن-كي باتروورث', en: 'Sallen–Key Butterworth LPF' },
        parts: [
          { id: 'V1', type: 'VSIN', params: { VO: 0, VA: 1, f: f0, phase: 0, td: 0, acmag: 1 } },
          { id: 'R1', type: 'R', params: { R } },
          { id: 'R2', type: 'R', params: { R } },
          { id: 'C1', type: 'C', params: { C: C1 } },
          { id: 'C2', type: 'C', params: { C: C2 } },
          { id: 'U1', type: 'OPAMP', params: { model: 'ideal' } },
        ],
        nets: {
          '0': ['V1.n', 'C2.b'],
          VIN: ['V1.p', 'R1.a'],
          N1: ['R1.b', 'R2.a', 'C1.a'],
          N2: ['R2.b', 'C2.a', 'U1.inp'],
          VOUT: ['U1.out', 'U1.inn', 'C1.b'],
        },
      };

      const { compiled, ac } = runAc(env, spec, { fstart: 50, fstop: 20000, points: 12, sweep: 'dec' });
      const nIn = resolveNet(compiled, 'R1.a', 'VIN');
      const nOut = resolveNet(compiled, 'U1.out', 'VOUT');
      const vin = ac.v[nIn];
      const vout = ac.v[nOut];

      const freqs = Array.from(ac.f);
      const gotMags = [], rawGotPh = [], expMags = [], expPh = [];

      for (let i = 0; i < freqs.length; i++) {
        const u = freqs[i] / f0;
        const [hr, hi] = cdiv(vout.re[i], vout.im[i], vin.re[i], vin.im[i]);
        gotMags.push(Math.hypot(hr, hi));
        rawGotPh.push((Math.atan2(hi, hr) * 180) / Math.PI);

        // H(ju) = 1 / ((1 - u^2) + j * sqrt(2) * u)
        const re = 1 - u * u;
        const im = Math.SQRT2 * u;
        expMags.push(1 / Math.hypot(re, im));
        expPh.push((-Math.atan2(im, re) * 180) / Math.PI);
      }

      const gotPh = unwrapDeg(rawGotPh);
      const items = [];
      for (let i = 0; i < freqs.length; i++) {
        if (i % 4 === 0 || Math.abs(freqs[i] - f0) / f0 < 0.08) {
          const fl = freqs[i].toFixed(1) + 'Hz';
          items.push({
            label: `mag@${fl}`,
            expected: expMags[i],
            got: gotMags[i],
            unit: 'V/V',
            tolerance: { relPct: 0.5, abs: 1e-4 },
          });
          items.push({
            label: `phase@${fl}`,
            expected: expPh[i],
            got: gotPh[i],
            unit: 'deg',
            tolerance: { abs: 0.5 },
          });
        }
      }

      const summary = checkPoints(items);
      return {
        ...summary,
        curve: {
          title: { ar: 'مرشح سالن-كي باتروورث', en: 'Sallen–Key Butterworth 2nd-Order Bode' },
          xLabel: { ar: 'التردد (Hz)', en: 'Frequency (Hz)' },
          yLabel: { ar: 'الكسب (dB)', en: 'Magnitude (dB)' },
          y2Label: { ar: 'الطور (°)', en: 'Phase (°)' },
          xUnit: 'Hz',
          yUnit: 'dB',
          y2Unit: '°',
          xScale: 'log',
          x: freqs,
          expected: expMags.map(magDb),
          got: gotMags.map(magDb),
          expected2: expPh,
          got2: gotPh,
        },
      };
    },
  },

  {
    id: 'ac-rlc-resonance-q',
    category: 'ac',
    title: { ar: 'الرنين وعامل الجودة Q في دائرة RLC', en: 'Series RLC Resonance & Quality Factor Q' },
    description: {
      ar: 'التحقق من تردد الرنين f_0، وتضخيم الجهد عبر المكثف Q·V_in عند الرنين، وعرض النطاق Δf = f_0/Q.',
      en: 'Verifies resonant frequency f_0, capacitor voltage magnification |V_C(f_0)|/|V_in| = Q, and -3 dB bandwidth.',
    },
    formula: 'f_0 = \\frac{1}{2\\pi\\sqrt{LC}},\\quad Q = \\frac{1}{R}\\sqrt{\\frac{L}{C}},\\quad \\Delta f = \\frac{f_0}{Q}',
    metric: 'Q_factor',
    unit: '-',
    tolerance: { relPct: 1.0, abs: 0.05 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const R = 10, L = 10e-3, C = 100e-9;
      const f0 = 1 / (2 * Math.PI * Math.sqrt(L * C)); // ~5032.92 Hz
      const Q = (1 / R) * Math.sqrt(L / C); // ~31.6228
      const bw = f0 / Q; // ~159.155 Hz

      const spec = {
        title: { ar: 'رنين RLC', en: 'Series RLC Resonance' },
        parts: [
          { id: 'V1', type: 'VSIN', params: { VO: 0, VA: 1, f: f0, phase: 0, td: 0, acmag: 1 } },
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

      const { compiled, ac } = runAc(env, spec, {
        fstart: f0 * 0.8,
        fstop: f0 * 1.2,
        points: 201,
        sweep: 'lin',
      });
      const nIn = resolveNet(compiled, 'R1.a', 'VIN');
      const nVC = resolveNet(compiled, 'C1.a', 'VC');
      const nVR = resolveNet(compiled, 'R1.b', 'N1');
      const freqs = Array.from(ac.f);
      const vcMags = [];
      const vrMags = [];
      const expVcMags = [];

      for (let i = 0; i < freqs.length; i++) {
        const w = 2 * Math.PI * freqs[i];
        const [vcr, vci] = cdiv(ac.v[nVC].re[i], ac.v[nVC].im[i], ac.v[nIn].re[i], ac.v[nIn].im[i]);
        const [vrr, vri] = cdiv(ac.v[nVR].re[i], ac.v[nVR].im[i], ac.v[nIn].re[i], ac.v[nIn].im[i]);
        vcMags.push(Math.hypot(vcr, vci));
        // Current = (Vin - V_N1) / R
        const ir = (1 - vrr) / R;
        const ii = (0 - vri) / R;
        vrMags.push(Math.hypot(ir * R, ii * R));

        // Analytic |V_C / V_in| = 1 / |1 - w^2 LC + j w R C|
        const re = 1 - w * w * L * C;
        const im = w * R * C;
        expVcMags.push(1 / Math.hypot(re, im));
      }

      // Peak current (|I*R|) gives exact f0; peak |VC| is slightly below f0 for finite Q
      let maxIIdx = 0;
      for (let i = 1; i < vrMags.length; i++) {
        if (vrMags[i] > vrMags[maxIIdx]) maxIIdx = i;
      }
      const gotF0 = freqs[maxIIdx];
      const gotQ = vcMags[maxIIdx];

      // Estimate -3dB bandwidth from vrMags >= 1/sqrt(2)
      const halfPower = Math.SQRT1_2;
      let fLo = freqs[0], fHi = freqs[freqs.length - 1];
      for (let i = 1; i <= maxIIdx; i++) {
        if (vrMags[i] >= halfPower && vrMags[i - 1] < halfPower) {
          const frac = (halfPower - vrMags[i - 1]) / (vrMags[i] - vrMags[i - 1]);
          fLo = freqs[i - 1] + frac * (freqs[i] - freqs[i - 1]);
          break;
        }
      }
      for (let i = maxIIdx + 1; i < vrMags.length; i++) {
        if (vrMags[i] <= halfPower && vrMags[i - 1] > halfPower) {
          const frac = (halfPower - vrMags[i - 1]) / (vrMags[i] - vrMags[i - 1]);
          fHi = freqs[i - 1] + frac * (freqs[i] - freqs[i - 1]);
          break;
        }
      }
      const gotBW = fHi - fLo;

      const summary = checkPoints([
        { label: 'f_0', expected: f0, got: gotF0, unit: 'Hz', tolerance: { relPct: 0.5 } },
        { label: 'Q_mag', expected: Q, got: gotQ, unit: '-', tolerance: { relPct: 1.0 } },
        { label: 'bandwidth', expected: bw, got: gotBW, unit: 'Hz', tolerance: { relPct: 2.5 } },
      ]);

      return {
        ...summary,
        curve: {
          title: { ar: 'منحنى الرنين وتضخيم Q', en: 'RLC Resonance Peak |V_C / V_in|' },
          xLabel: { ar: 'التردد (Hz)', en: 'Frequency (Hz)' },
          yLabel: { ar: 'التضخيم (V/V)', en: 'Gain |V_C/V_in|' },
          xUnit: 'Hz',
          yUnit: 'V/V',
          xScale: 'linear',
          x: freqs,
          expected: expVcMags,
          got: vcMags,
        },
      };
    },
  },

  {
    id: 'ac-opamp-gains',
    category: 'ac',
    title: { ar: 'كسب مضخّم العمليات العاكس وغير العاكس', en: 'Op-Amp Inverting & Non-Inverting Gains' },
    description: {
      ar: 'التحقق من الكسب المغلق للعاكس (-Rf/Rin) وغير العاكس (1 + Rf/Rg) بمضخّم عمليات مثالي.',
      en: 'Verifies closed-loop inverting (-Rf/Rin) and non-inverting (1 + Rf/Rg) op-amp voltage gains.',
    },
    formula: 'A_{\\text{inv}} = -\\frac{R_f}{R_{\\text{in}}},\\quad A_{\\text{noninv}} = 1 + \\frac{R_f}{R_g}',
    metric: 'A_v',
    unit: 'V/V',
    tolerance: { relPct: 0.1, abs: 1e-4 },
    requiredModules: ['A05', 'A02', 'A03'],
    requiredDevices: ['VDC', 'R', 'OPAMP'],
    async run(env) {
      // Inverting: Rin=1k, Rf=10k -> Av = -10
      const specInv = {
        title: { ar: 'عاكس', en: 'Inverting Op-Amp' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: 0.5 } },
          { id: 'Rin', type: 'R', params: { R: 1000 } },
          { id: 'Rf', type: 'R', params: { R: 10000 } },
          { id: 'U1', type: 'OPAMP', params: { model: 'ideal' } },
        ],
        nets: {
          '0': ['V1.n', 'U1.inp'],
          VIN: ['V1.p', 'Rin.a'],
          SUM: ['Rin.b', 'Rf.a', 'U1.inn'],
          VOUT: ['Rf.b', 'U1.out'],
        },
      };

      // Non-inverting: Rg=1k, Rf=9k -> Av = +10
      const specNonInv = {
        title: { ar: 'غير عاكس', en: 'Non-Inverting Op-Amp' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: 0.5 } },
          { id: 'Rg', type: 'R', params: { R: 1000 } },
          { id: 'Rf', type: 'R', params: { R: 9000 } },
          { id: 'U1', type: 'OPAMP', params: { model: 'ideal' } },
        ],
        nets: {
          '0': ['V1.n', 'Rg.a'],
          VIN: ['V1.p', 'U1.inp'],
          FB: ['Rg.b', 'Rf.a', 'U1.inn'],
          VOUT: ['Rf.b', 'U1.out'],
        },
      };

      const runOne = (spec) => {
        const doc = buildBarqDoc(spec, env.catalog);
        const compiled = env.compile(doc);
        if (!compiled.ok) throw new Error(JSON.stringify(compiled.errors));
        const ckt = env.analog.createCircuit(compiled.analog, { devices: env.devices.devices });
        const op = ckt.op();
        if (!op.ok) throw new Error(JSON.stringify(op));
        return { compiled, op };
      };

      const r1 = runOne(specInv);
      const r2 = runOne(specNonInv);
      const vOutInv = r1.op.v[resolveNet(r1.compiled, 'U1.out', 'VOUT')];
      const vOutNonInv = r2.op.v[resolveNet(r2.compiled, 'U1.out', 'VOUT')];

      return checkPoints([
        { label: 'inverting_Vout', expected: -5.0, got: vOutInv, unit: 'V' },
        { label: 'noninverting_Vout', expected: 5.0, got: vOutNonInv, unit: 'V' },
      ], { relPct: 0.1, abs: 1e-4 });
    },
  },

  {
    id: 'ac-opamp-gbw',
    category: 'ac',
    title: { ar: 'انحدار الكسب-النطاق لمضخّم العمليات (GBW)', en: 'Op-Amp GBW Bandwidth Roll-Off' },
    description: {
      ar: 'التحقق من تردد القطع المغلق f_{-3dB} = GBW / A_v وانحدار -20 dB/dec باستخدام LM741.',
      en: 'Verifies finite-GBW closed-loop -3 dB cutoff f_c = GBW / G_0 and roll-off using LM741 model.',
    },
    formula: 'f_{-3\\text{dB}} = \\frac{\\text{GBW}}{1 + R_f/R_g},\\quad A_{cl}(s) = \\frac{A_0}{1 + s/\\omega_p + A_0\\beta}',
    metric: '|A_cl(f_c)|',
    unit: 'V/V',
    tolerance: { relPct: 2.0, abs: 1e-3 },
    requiredModules: ['A05', 'A02', 'A03'],
    requiredDevices: ['VSIN', 'R', 'OPAMP'],
    async run(env) {
      const lm741 = env.devices.models?.LM741 || {};
      const gbw = lm741.GBW ?? lm741.gbw ?? 1e6;
      const aol = lm741.AOL ?? lm741.aol ?? 2e5;
      const Rg = 1000, Rf = 9000;
      const G0 = 1 + Rf / Rg; // 10
      const beta = 1 / G0;
      const fc = gbw / G0; // ~100 kHz for 1 MHz GBW
      const wp = (2 * Math.PI * gbw) / aol;

      const spec = {
        title: { ar: 'انحدار GBW', en: 'Op-Amp GBW Roll-Off' },
        parts: [
          { id: 'V1', type: 'VSIN', params: { VO: 0, VA: 1, f: 1000, phase: 0, td: 0, acmag: 1 } },
          { id: 'Rg', type: 'R', params: { R: Rg } },
          { id: 'Rf', type: 'R', params: { R: Rf } },
          { id: 'U1', type: 'OPAMP', params: { model: 'LM741' } },
        ],
        nets: {
          '0': ['V1.n', 'Rg.a'],
          VIN: ['V1.p', 'U1.inp'],
          FB: ['Rg.b', 'Rf.a', 'U1.inn'],
          VOUT: ['Rf.b', 'U1.out'],
        },
      };

      const { compiled, ac } = runAc(env, spec, { fstart: 1e3, fstop: 1e7, points: 10, sweep: 'dec' });
      const nIn = resolveNet(compiled, 'V1.p', 'VIN');
      const nOut = resolveNet(compiled, 'U1.out', 'VOUT');
      const freqs = Array.from(ac.f);
      const gotMags = [], expMags = [];

      for (let i = 0; i < freqs.length; i++) {
        const w = 2 * Math.PI * freqs[i];
        const [hr, hi] = cdiv(ac.v[nOut].re[i], ac.v[nOut].im[i], ac.v[nIn].re[i], ac.v[nIn].im[i]);
        gotMags.push(Math.hypot(hr, hi));

        // Single-pole open-loop A(jw) = aol / (1 + j w / wp) -> Acl = A / (1 + beta * A) = aol / (1 + aol*beta + j w/wp)
        const re = 1 + aol * beta;
        const im = w / wp;
        expMags.push(aol / Math.hypot(re, im));
      }

      const items = [];
      for (let i = 0; i < freqs.length; i += 5) {
        items.push({
          label: `gain@${Math.round(freqs[i])}Hz`,
          expected: expMags[i],
          got: gotMags[i],
          unit: 'V/V',
        });
      }

      const summary = checkPoints(items, { relPct: 2.0, abs: 1e-3 });
      return {
        ...summary,
        curve: {
          title: { ar: 'استجابة التردد لمضخّم LM741 (G=10)', en: 'LM741 Closed-Loop Gain Roll-Off (G=10)' },
          xLabel: { ar: 'التردد (Hz)', en: 'Frequency (Hz)' },
          yLabel: { ar: 'الكسب (dB)', en: 'Gain (dB)' },
          xUnit: 'Hz',
          yUnit: 'dB',
          xScale: 'log',
          x: freqs,
          expected: expMags.map(magDb),
          got: gotMags.map(magDb),
        },
      };
    },
  },

  {
    id: 'ac-transformer-ratio',
    category: 'ac',
    title: { ar: 'نسبة التحويل في المحوّل الكهربائي', en: 'Transformer Voltage & Impedance Ratio' },
    description: {
      ar: 'التحقق من نسبة الجهد بين الابتدائي والثانوي لمحوّل مثالي الاقتران عند تردد 1 kHz.',
      en: 'Verifies primary-to-secondary voltage ratio of a tightly coupled transformer at 1 kHz.',
    },
    formula: '\\frac{V_s}{V_p} = n \\quad (k \\approx 1,\\; \\omega L_p \\gg R_{\\text{src}})',
    metric: 'V_s / V_p',
    unit: 'V/V',
    tolerance: { relPct: 1.5, abs: 1e-3 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      // Turns ratio n = 2 (Ns/Np = 2); verify whether A03 XFMR uses Ns/Np or Np/Ns once implemented.
      const n = 2;
      const Lp = 1.0; // 1 H -> j*2*pi*1000*1 = j*6283 Ohm >> RL reflected
      const f = 1000;
      const RL = 10000;

      const spec = {
        title: { ar: 'نسبة المحول', en: 'Transformer Turns Ratio' },
        parts: [
          { id: 'V1', type: 'VSIN', params: { VO: 0, VA: 10, f, phase: 0, td: 0, acmag: 10 } },
          { id: 'Rsrc', type: 'R', params: { R: 1 } },
          { id: 'T1', type: 'XFMR', params: { Lp, n, k: 0.9999 } },
          { id: 'RL', type: 'R', params: { R: RL } },
        ],
        nets: {
          '0': ['V1.n', 'T1.p2', 'T1.s2', 'RL.b'],
          VIN: ['V1.p', 'Rsrc.a'],
          VP: ['Rsrc.b', 'T1.p1'],
          VS: ['T1.s1', 'RL.a'],
        },
      };

      const { compiled, ac } = runAc(env, spec, { fstart: f, fstop: f, points: 1, sweep: 'lin' });
      const nP = resolveNet(compiled, 'T1.p1', 'VP');
      const nS = resolveNet(compiled, 'T1.s1', 'VS');
      const vp = Math.hypot(ac.v[nP].re[0], ac.v[nP].im[0]);
      const vs = Math.hypot(ac.v[nS].re[0], ac.v[nS].im[0]);
      const ratio = vs / vp;

      return checkPoints([
        { label: 'Vs/Vp', expected: n, got: ratio, unit: 'V/V' },
        { label: 'Vs_mag', expected: vp * n, got: vs, unit: 'V' },
      ], { relPct: 1.5, abs: 1e-3 });
    },
  },
];
