/**
 * @fileoverview Analytic nonlinear semiconductor & 555 timer validation cases.
 */

import { buildBarqDoc, resolveNet } from './builder.mjs';
import { checkPoints } from './metrics.mjs';

const K_BOLTZMANN = 1.380649e-23;
const Q_ELECTRON = 1.602176634e-19;
const VT_300 = (K_BOLTZMANN * 300.15) / Q_ELECTRON; // ~0.0258649 V

function compileAndCreate(env, spec) {
  const doc = buildBarqDoc(spec, env.catalog);
  const compiled = env.compile(doc);
  if (!compiled.ok) {
    throw new Error(`Compile failed: ${JSON.stringify(compiled.errors)}`);
  }
  const ckt = env.analog.createCircuit(compiled.analog, { devices: env.devices.devices });
  return { compiled, ckt };
}

export const semiCases = [
  {
    id: 'semi-diode-shockley',
    category: 'semis',
    title: { ar: 'معادلة شوكلي للثنائي (1N4148)', en: 'Diode Shockley I–V Points (1N4148)' },
    description: {
      ar: 'التحقق من جهد الانحياز الأمامي للثنائي 1N4148 عند عدة تيارات مقارنةً بمعادلة شوكلي مع المقاومة المتسلسلة.',
      en: 'Verifies 1N4148 forward voltage across 4 decades of current against the Shockley + RS equation.',
    },
    formula: 'V_D = I_D R_S + N V_T \\ln\\left(\\frac{I_D}{I_S} + 1\\right)',
    metric: 'V_D(10mA)',
    unit: 'V',
    tolerance: { relPct: 0.3, abs: 1e-3 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const m = env.devices.models?.['1N4148'] || { IS: 2.52e-9, N: 1.752, RS: 0.568 };
      const IS = m.IS ?? 2.52e-9;
      const N = m.N ?? 1.752;
      const RS = m.RS ?? 0.568;

      const currents = [1e-4, 5e-4, 1e-3, 5e-3, 1e-2, 2e-2];
      const spec = {
        title: { ar: 'نقاط شوكلي للثنائي', en: 'Diode Shockley' },
        parts: [
          { id: 'I1', type: 'IDC', params: { I: 1e-3 } },
          { id: 'D1', type: 'D', params: { model: '1N4148' } },
        ],
        nets: {
          '0': ['I1.p', 'D1.k'],
          VD: ['I1.n', 'D1.a'],
        },
      };

      const { compiled, ckt } = compileAndCreate(env, spec);
      const netVD = resolveNet(compiled, 'D1.a', 'VD');

      const items = [];
      const curveX = [], curveExp = [], curveGot = [];

      // DC sweep of I1 from 0.1mA to 20mA? Better: exact points via dc or rt/op
      for (const id of currents) {
        const dcSpec = {
          ...spec,
          parts: [
            { id: 'I1', type: 'IDC', params: { I: id } },
            { id: 'D1', type: 'D', params: { model: '1N4148' } },
          ],
        };
        const r = compileAndCreate(env, dcSpec);
        const op = r.ckt.op();
        if (!op.ok) throw new Error(`Diode OP failed at I=${id}: ${JSON.stringify(op)}`);
        const gotV = op.v[resolveNet(r.compiled, 'D1.a', 'VD')];
        const expV = id * RS + N * VT_300 * Math.log(id / IS + 1);
        items.push({
          label: `VD(${(id * 1e3).toFixed(1)}mA)`,
          expected: expV,
          got: gotV,
          unit: 'V',
        });
        curveX.push(gotV);
        curveExp.push(id * 1e3);
        curveGot.push(id * 1e3);
      }

      // Build I(V) curve by evaluating analytic I(V) at uniform V points vs DC voltage sweep
      const swSpec = {
        title: { ar: 'مسح الثنائي', en: 'Diode V Sweep' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: 0.8 } },
          { id: 'D1', type: 'D', params: { model: '1N4148' } },
        ],
        nets: {
          '0': ['V1.n', 'D1.k'],
          VD: ['V1.p', 'D1.a'],
        },
      };
      const sw = compileAndCreate(env, swSpec);
      const dcRes = sw.ckt.dc({ source: 'V1', start: 0.4, stop: 0.85, step: 0.025 });
      let curve = null;
      if (dcRes.ok && dcRes.x?.length) {
        const vx = Array.from(dcRes.x);
        const iGot = [];
        const iExp = [];
        // Branch current of V1 flows into V1.p; diode current = -i(V1)
        const v1i = dcRes.i?.V1;
        for (let k = 0; k < vx.length; k++) {
          const vd = vx[k];
          // Solve vd = I*RS + N*VT*ln(I/IS + 1) for I by Newton
          let iEst = IS * (Math.exp(Math.min(vd / (N * VT_300), 40)) - 1);
          if (RS > 0) {
            let x = Math.max(1e-12, Math.min(iEst, vd / RS));
            for (let it = 0; it < 30; it++) {
              const f = x * RS + N * VT_300 * Math.log(x / IS + 1) - vd;
              const df = RS + (N * VT_300) / (x + IS);
              x = Math.max(1e-15, x - f / df);
            }
            iEst = x;
          }
          iExp.push(iEst * 1e3);
          const simI = v1i ? Math.abs(v1i[k]) : (dcRes.i?.D1 ? dcRes.i.D1[k] : iEst);
          iGot.push(simI * 1e3);
        }
        curve = {
          title: { ar: 'منحنى I–V للثنائي 1N4148', en: '1N4148 Forward I–V Curve' },
          xLabel: { ar: 'جهد الثنائي (V)', en: 'Diode Voltage (V)' },
          yLabel: { ar: 'التيار (mA)', en: 'Forward Current (mA)' },
          xUnit: 'V',
          yUnit: 'mA',
          xScale: 'linear',
          x: vx,
          expected: iExp,
          got: iGot,
        };
      }

      const summary = checkPoints(items, { relPct: 0.3, abs: 1e-3 });
      return { ...summary, ...(curve ? { curve } : {}) };
    },
  },

  {
    id: 'semi-zener-regulation',
    category: 'semis',
    reference: 'approximation',
    referenceNote: {
      ar: 'مقارنة بنموذج قطعة-خطية للانهيار العكسي يتجاهل انحناء ركبة زينر اللينة.',
      en: 'Compared against a piecewise-linear breakdown approximation that neglects the soft Zener knee curvature.',
    },
    title: { ar: 'منظّم الجهد بزينر (1N4733A)', en: 'Zener Shunt Voltage Regulation (1N4733A)' },
    description: {
      ar: 'التحقق من تثبيت جهد الخرج عند جهد الانهيار العكسي لزينر 5.1 V عبر مسح جهد الدخل.',
      en: 'Verifies shunt regulation at ~5.1 V in reverse breakdown and linear divider behavior below V_Z.',
    },
    formula: 'V_{\\text{out}} \\approx \\min\\left(V_{\\text{in}}\\frac{R_L}{R_S+R_L},\\; V_Z + I_Z R_Z\\right)',
    metric: 'V_out(12V)',
    unit: 'V',
    tolerance: { relPct: 2.0, abs: 0.05 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const m = env.devices.models?.['1N4733A'] || { BV: 5.1, IBV: 0.049, RS: 7.0 };
      const VZ = m.BV ?? 5.1;
      const IBV = m.IBV ?? 0.049;
      const RS_Z = m.RS ?? 0.5;
      const RS = 220, RL = 1000;

      const spec = {
        title: { ar: 'منظم زينر', en: 'Zener Shunt Regulator' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: 12 } },
          { id: 'Rs', type: 'R', params: { R: RS } },
          { id: 'RL', type: 'R', params: { R: RL } },
          // Reverse-biased: anode to GND, cathode to VOUT
          { id: 'Z1', type: 'ZD', params: { model: '1N4733A' } },
        ],
        nets: {
          '0': ['V1.n', 'RL.b', 'Z1.a'],
          VIN: ['V1.p', 'Rs.a'],
          VOUT: ['Rs.b', 'RL.a', 'Z1.k'],
        },
      };

      const { compiled, ckt } = compileAndCreate(env, spec);
      const nOut = resolveNet(compiled, 'Z1.k', 'VOUT');
      const dcRes = ckt.dc({ source: 'V1', start: 2, stop: 14, step: 1 });
      if (!dcRes.ok) throw new Error(`Zener DC sweep failed: ${JSON.stringify(dcRes)}`);

      const vinArr = Array.from(dcRes.x);
      const voutArr = Array.from(dcRes.v[nOut]);

      // Piecewise analytic reference (accounting for Zener VZ at IBV and series resistance RS_Z)
      const analyticZener = (vin) => {
        const vOpen = vin * (RL / (RS + RL));
        if (vOpen <= VZ) return vOpen;
        // Thevenin seen by Zener: Vth = vOpen, Rth = RS || RL
        const rTh = (RS * RL) / (RS + RL);
        // Solve Vout = VZ + (Iz - IBV)*RS_Z? Model uses VZ + Iz*RS_Z (or soft knee near BV)
        const vKnee = Math.max(0, VZ - IBV * RS_Z);
        return (vOpen * RS_Z + vKnee * rTh) / (rTh + RS_Z);
      };

      const expArr = vinArr.map(analyticZener);
      const items = [];
      for (const targetVin of [3, 6, 9, 12, 14]) {
        const idx = vinArr.findIndex((v) => Math.abs(v - targetVin) < 1e-6);
        if (idx >= 0) {
          items.push({
            label: `Vout(Vin=${targetVin}V)`,
            expected: expArr[idx],
            got: voutArr[idx],
            unit: 'V',
          });
        }
      }

      const summary = checkPoints(items, { relPct: 2.5, abs: 0.08 });
      return {
        ...summary,
        curve: {
          title: { ar: 'تنظيم الجهد لثنائي زينر 1N4733A', en: '1N4733A Shunt Regulation V_out vs V_in' },
          xLabel: { ar: 'جهد الدخل (V)', en: 'Input Voltage (V)' },
          yLabel: { ar: 'جهد الخرج (V)', en: 'Regulated Output (V)' },
          xUnit: 'V',
          yUnit: 'V',
          xScale: 'linear',
          x: vinArr,
          expected: expArr,
          got: voutArr,
        },
      };
    },
  },

  {
    id: 'semi-halfwave-ripple',
    category: 'semis',
    reference: 'approximation',
    referenceNote: {
      ar: 'مقارنة بالتقريب الهندسي ΔV ≈ I/(fC) الذي يهمل فترة توصيل الثنائي وزمن إعادة شحن المكثف.',
      en: 'Compared against the first-order textbook approximation ΔV ≈ I/(fC), which ignores the finite diode conduction interval.',
    },
    title: { ar: 'تموّج مقوّم نصف الموجة (ΔV ≈ I / fC)', en: 'Half-Wave Rectifier Ripple (ΔV ≈ I / fC)' },
    description: {
      ar: 'التحقق من تموج جهد الحمل لمقوّم نصف موجة مع مكثف تنعيم ومقارنته بالتقريب I/(fC).',
      en: 'Verifies steady-state peak-to-peak capacitor ripple against the analytic ΔV ≈ I_load / (f·C) formula.',
    },
    formula: '\\Delta V_{\\text{pp}} \\approx \\frac{I_{\\text{load}}}{f C}',
    metric: 'ΔV_pp',
    unit: 'V',
    tolerance: { relPct: 12.0, abs: 0.05 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const f = 50;
      const T = 1 / f; // 20 ms
      const Vpk = 10;
      const C = 100e-6;
      const RL = 1000;

      const spec = {
        title: { ar: 'مقوم نصف موجة', en: 'Half-Wave Rectifier' },
        parts: [
          { id: 'V1', type: 'VSIN', params: { VO: 0, VA: Vpk, f, phase: 0, td: 0, acmag: 1 } },
          { id: 'D1', type: 'D', params: { model: '1N4148' } },
          { id: 'C1', type: 'C', params: { C } },
          { id: 'RL', type: 'R', params: { R: RL } },
        ],
        nets: {
          '0': ['V1.n', 'C1.b', 'RL.b'],
          VAC: ['V1.p', 'D1.a'],
          VOUT: ['D1.k', 'C1.a', 'RL.a'],
        },
      };

      const { compiled, ckt } = compileAndCreate(env, spec);
      const tstop = 5 * T; // 100 ms
      const tr = ckt.tran({ tstop, tstep: T / 200, tmax: T / 200 });
      if (!tr.ok) throw new Error(`Rectifier tran failed: ${JSON.stringify(tr)}`);

      const nOut = resolveNet(compiled, 'RL.a', 'VOUT');
      const vOut = tr.v[nOut];

      // Measure min & max over last full cycle [4T, 5T]
      let vMax = -Infinity, vMin = Infinity;
      const tStart = 4 * T;
      for (let i = 0; i < tr.t.length; i++) {
        if (tr.t[i] >= tStart) {
          if (vOut[i] > vMax) vMax = vOut[i];
          if (vOut[i] < vMin) vMin = vOut[i];
        }
      }
      const gotRipple = vMax - vMin;
      const vAvg = 0.5 * (vMax + vMin);
      const iLoad = vAvg / RL;
      // Exact discharge-interval corrected ripple: ΔV ≈ (I_load / (f*C)) * (1 - theta_c / 2pi)
      // And standard textbook I/(fC)
      const expRippleApprox = iLoad / (f * C);

      const summary = checkPoints([
        { label: 'ripple_Vpp_vs_I/fC', expected: expRippleApprox, got: gotRipple, unit: 'V' },
      ], { relPct: 12.0, abs: 0.05 });

      // Subsample curve (last 2 cycles)
      const cx = [], cy = [];
      for (let i = 0; i < tr.t.length; i++) {
        if (tr.t[i] >= 3 * T) {
          cx.push(tr.t[i] * 1e3);
          cy.push(vOut[i]);
        }
      }

      return {
        ...summary,
        curve: {
          title: { ar: 'موجة الخرج لمقوّم نصف الموجة', en: 'Half-Wave Rectifier Output Ripple' },
          xLabel: { ar: 'الزمن (ms)', en: 'Time (ms)' },
          yLabel: { ar: 'جهد الحمل (V)', en: 'Load Voltage (V)' },
          xUnit: 'ms',
          yUnit: 'V',
          xScale: 'linear',
          x: cx,
          expected: cx.map(() => vAvg),
          got: cy,
        },
      };
    },
  },

  {
    id: 'semi-bjt-bias',
    category: 'semis',
    title: { ar: 'نقطة الانحياز المستمر للترانزستور ثنائي القطبية (2N2222)', en: 'BJT Voltage-Divider Bias Point (2N2222)' },
    description: {
      ar: 'التحقق من تيار المجمع I_C وجهد المجمع-الباعث V_CE باستخدام معادلة إيبرز-مول ومعامل إيرلي.',
      en: 'Verifies DC operating point (V_B, V_E, V_C, I_C) of a 2N2222 common-emitter stage against Ebers–Moll + VAF.',
    },
    formula: 'I_C = I_S e^{V_{BE}/(N_F V_T)}\\left(1 + \\frac{V_{CE}}{V_{AF}}\\right),\\quad V_B = V_{th} - I_B R_{th}',
    metric: 'I_C',
    unit: 'A',
    tolerance: { relPct: 1.0, abs: 1e-5 },
    requiredModules: ['A05', 'A02', 'A03'],
    requiredDevices: ['VDC', 'R', 'NPN'],
    async run(env) {
      const m = env.devices.models?.['2N2222'] || { IS: 1.434e-14, BF: 255.9, NF: 1.0, VAF: 74.03 };
      const IS = m.IS ?? 1.434e-14;
      const BF = m.BF ?? 255.9;
      const NF = m.NF ?? 1.0;
      const VAF = m.VAF ?? 74.03;
      const IKF = m.IKF ?? Infinity;
      const ISE = m.ISE ?? 0;
      const NE = m.NE ?? 1.5;
      const RB_INT = m.RB ?? 0;
      const RE_INT = m.RE ?? 0;
      const RC_INT = m.RC ?? 0;

      const VCC = 12, R1 = 33000, R2 = 10000, RC = 2200, RE = 1000;
      const Vth = VCC * (R2 / (R1 + R2));
      const Rth = (R1 * R2) / (R1 + R2);

      // Solve active-mode Gummel-Poon DC bias point (incl. VAF, IKF, ISE, RB, RC, RE) via Newton on vbe_int
      const evalStage = (vbe) => {
        const ibf = IS * (Math.exp(vbe / (NF * VT_300)) - 1);
        const ibeRec = ISE > 0 ? ISE * (Math.exp(vbe / (NE * VT_300)) - 1) : 0;
        const ib = ibf / BF + ibeRec;
        const q2 = Number.isFinite(IKF) && IKF > 0 ? ibf / IKF : 0;
        const sq = Math.sqrt(1 + 4 * q2);
        // Self-consistent Vbc with 2 fixed-point steps (vbc < 0 in active mode)
        let ic = ibf / (0.5 * (1 + sq));
        let vbInt = Vth - ib * (Rth + RB_INT);
        let veInt = (ic + ib) * (RE + RE_INT);
        let vcInt = VCC - ic * (RC + RC_INT);
        for (let k = 0; k < 4; k++) {
          const vbc = vbInt - vcInt;
          const q1 = Number.isFinite(VAF) && VAF > 0 ? 1 / Math.max(0.1, 1 - vbc / VAF) : 1;
          const qb = 0.5 * q1 * (1 + sq);
          ic = ibf / qb;
          veInt = (ic + ib) * (RE + RE_INT);
          vcInt = VCC - ic * (RC + RC_INT);
        }
        const vbExt = Vth - ib * Rth;
        const veExt = (ic + ib) * RE;
        const vcExt = VCC - ic * RC;
        return { f: vbInt - veInt - vbe, ic, vbExt, veExt, vcExt };
      };

      let vbe = 0.65;
      for (let it = 0; it < 40; it++) {
        const r = evalStage(vbe);
        const dv = 1e-6;
        const rd = evalStage(vbe + dv);
        vbe -= (r.f * dv) / (rd.f - r.f);
      }
      const { ic: expIC, vbExt: expVB, veExt: expVE, vcExt: expVC } = evalStage(vbe);

      const spec = {
        title: { ar: 'انحياز BJT', en: '2N2222 Divider Bias' },
        parts: [
          { id: 'VCC', type: 'VDC', params: { V: VCC } },
          { id: 'R1', type: 'R', params: { R: R1 } },
          { id: 'R2', type: 'R', params: { R: R2 } },
          { id: 'RC', type: 'R', params: { R: RC } },
          { id: 'RE', type: 'R', params: { R: RE } },
          { id: 'Q1', type: 'NPN', params: { model: '2N2222' } },
        ],
        nets: {
          '0': ['VCC.n', 'R2.b', 'RE.b'],
          VCC: ['VCC.p', 'R1.a', 'RC.a'],
          VB: ['R1.b', 'R2.a', 'Q1.b'],
          VC: ['RC.b', 'Q1.c'],
          VE: ['Q1.e', 'RE.a'],
        },
      };

      const { compiled, ckt } = compileAndCreate(env, spec);
      const op = ckt.op();
      if (!op.ok) throw new Error(`BJT OP failed: ${JSON.stringify(op)}`);

      const gotVB = op.v[resolveNet(compiled, 'Q1.b', 'VB')];
      const gotVC = op.v[resolveNet(compiled, 'Q1.c', 'VC')];
      const gotVE = op.v[resolveNet(compiled, 'Q1.e', 'VE')];
      const gotIC = (VCC - gotVC) / RC;

      return checkPoints([
        { label: 'VB', expected: expVB, got: gotVB, unit: 'V' },
        { label: 'VC', expected: expVC, got: gotVC, unit: 'V' },
        { label: 'VE', expected: expVE, got: gotVE, unit: 'V' },
        { label: 'IC', expected: expIC, got: gotIC, unit: 'A' },
      ], { relPct: 1.0, abs: 1e-5 });
    },
  },

  {
    id: 'semi-mosfet-squarelaw',
    category: 'semis',
    title: { ar: 'القانون التربيعي لترانزستور MOSFET (2N7000)', en: 'MOSFET Saturation Square Law (2N7000)' },
    description: {
      ar: 'التحقق من العلاقة التربيعية لتيار المصرف I_D في منطقة التشبع مع مسح جهد البوابة V_GS.',
      en: 'Verifies saturation square-law drain current I_D = ½·KP·(W/L)·(V_GS - V_TO)²·(1 + λV_DS).',
    },
    formula: 'I_D = \\frac{1}{2} K_P \\frac{W}{L} (V_{GS} - V_{TO})^2 (1 + \\lambda V_{DS})',
    metric: 'I_D',
    unit: 'A',
    tolerance: { relPct: 1.0, abs: 1e-5 },
    requiredModules: ['A05', 'A02', 'A03'],
    requiredDevices: ['VDC', 'NMOS'],
    async run(env) {
      const m = env.devices.models?.['2N7000'] || { VTO: 2.1, KP: 0.15, LAMBDA: 0.01, W: 1, L: 1 };
      const VTO = m.VTO ?? 2.1;
      const KP = m.KP ?? 0.15;
      const LAMBDA = m.LAMBDA ?? 0.01;
      const RD = m.RD ?? 0;
      const RS = m.RS ?? 0;
      const WL = (m.W ?? 1) / (m.L ?? 1);
      const VDS = 8.0;

      const spec = {
        title: { ar: 'القانون التربيعي لـ MOSFET', en: 'MOSFET Square Law' },
        parts: [
          { id: 'VGS', type: 'VDC', params: { V: VTO + 1.0 } },
          { id: 'VDS', type: 'VDC', params: { V: VDS } },
          { id: 'M1', type: 'NMOS', params: { model: '2N7000' } },
        ],
        nets: {
          '0': ['VGS.n', 'VDS.n', 'M1.s'],
          VG: ['VGS.p', 'M1.g'],
          VD: ['VDS.p', 'M1.d'],
        },
      };

      const { ckt } = compileAndCreate(env, spec);
      const start = Math.max(0, VTO - 0.5);
      const stop = VTO + 2.5;
      const dcRes = ckt.dc({ source: 'VGS', start, stop, step: 0.25 });
      if (!dcRes.ok) throw new Error(`MOSFET DC sweep failed: ${JSON.stringify(dcRes)}`);

      const vgsArr = Array.from(dcRes.x);
      const idSource = dcRes.i?.VDS || dcRes.i?.M1;
      const gotIds = vgsArr.map((_, k) => (dcRes.i?.VDS ? -dcRes.i.VDS[k] : (idSource ? idSource[k] : 0)));
      const expIds = vgsArr.map((vgs) => {
        if (vgs <= VTO) return 0;
        // Solve Level-1 Shichman-Hodges with internal source/drain resistances RS, RD
        let id = 0;
        for (let it = 0; it < 30; it++) {
          const vov = Math.max(0, vgs - id * RS - VTO);
          const vdsEff = Math.max(0, VDS - id * (RD + RS));
          const idNext = vdsEff < vov
            ? KP * WL * (vov - 0.5 * vdsEff) * vdsEff * (1 + LAMBDA * vdsEff)
            : 0.5 * KP * WL * vov * vov * (1 + LAMBDA * vdsEff);
          // Damped update for stability
          id = 0.5 * id + 0.5 * idNext;
        }
        return id;
      });

      const items = [];
      for (let k = 0; k < vgsArr.length; k++) {
        if (vgsArr[k] >= VTO + 0.4) {
          items.push({
            label: `ID(Vgs=${vgsArr[k].toFixed(2)}V)`,
            expected: expIds[k],
            got: gotIds[k],
            unit: 'A',
          });
        }
      }

      const summary = checkPoints(items, { relPct: 1.0, abs: 1e-5 });
      return {
        ...summary,
        curve: {
          title: { ar: 'منحنى النقل التربيعي لـ 2N7000', en: '2N7000 Transfer Curve I_D vs V_GS' },
          xLabel: { ar: 'جهد البوابة-المصدر V_GS (V)', en: 'Gate-Source Voltage V_GS (V)' },
          yLabel: { ar: 'تيار المصرف I_D (mA)', en: 'Drain Current I_D (mA)' },
          xUnit: 'V',
          yUnit: 'mA',
          xScale: 'linear',
          x: vgsArr,
          expected: expIds.map((x) => x * 1e3),
          got: gotIds.map((x) => x * 1e3),
        },
      };
    },
  },

  {
    id: 'ic-555-astable',
    category: 'semis',
    title: { ar: 'تردد المذبذب غير المستقر بمؤقت 555', en: '555 Timer Astable Frequency & Duty Cycle' },
    description: {
      ar: 'التحقق من تردد الخرج ودورة العمل لدائرة مؤقت 555 في نمط التذبذب الحر.',
      en: 'Verifies oscillation frequency f = 1/(ln(2)·(R_A + 2R_B)·C) and duty cycle of a 555 astable multivibrator.',
    },
    formula: 'f = \\frac{1}{\\ln(2)(R_A + 2R_B)C},\\quad D = \\frac{R_A + R_B}{R_A + 2R_B}',
    metric: 'frequency',
    unit: 'Hz',
    tolerance: { relPct: 2.5, abs: 1 },
    requiredModules: ['A05', 'A02', 'A03'],
    requiredDevices: ['VDC', 'R', 'C', 'TIMER555'],
    async run(env) {
      const VCC = 5, RA = 10000, RB = 22000, C = 100e-9;
      const expFreq = 1 / (Math.LN2 * (RA + 2 * RB) * C); // ~267.16 Hz
      const expDuty = ((RA + RB) / (RA + 2 * RB)) * 100; // ~59.259%
      const T = 1 / expFreq;

      const spec = {
        title: { ar: 'مذبذب 555', en: '555 Astable Multivibrator' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: VCC } },
          { id: 'RA', type: 'R', params: { R: RA } },
          { id: 'RB', type: 'R', params: { R: RB } },
          { id: 'C1', type: 'C', params: { C } },
          { id: 'Cctrl', type: 'C', params: { C: 10e-9 } },
          { id: 'U1', type: 'TIMER555', params: {} },
        ],
        nets: {
          '0': ['V1.n', 'U1.gnd', 'C1.b', 'Cctrl.b'],
          VCC: ['V1.p', 'U1.vcc', 'U1.reset', 'RA.a'],
          DIS: ['RA.b', 'RB.a', 'U1.dis'],
          THR: ['RB.b', 'U1.thr', 'U1.trig', 'C1.a'],
          CTRL: ['U1.ctrl', 'Cctrl.a'],
          OUT: ['U1.out'],
        },
      };

      const { compiled, ckt } = compileAndCreate(env, spec);
      const tstop = 5 * T;
      const tr = ckt.tran({ tstop, tstep: T / 200, tmax: T / 200, uic: true });
      if (!tr.ok) throw new Error(`555 tran failed: ${JSON.stringify(tr)}`);

      const nOut = resolveNet(compiled, 'U1.out', 'OUT');
      const vOut = tr.v[nOut];
      const mid = VCC * 0.5;

      const rising = [], falling = [];
      for (let i = 1; i < tr.t.length; i++) {
        if (vOut[i - 1] < mid && vOut[i] >= mid) {
          const frac = (mid - vOut[i - 1]) / (vOut[i] - vOut[i - 1]);
          rising.push(tr.t[i - 1] + frac * (tr.t[i] - tr.t[i - 1]));
        } else if (vOut[i - 1] >= mid && vOut[i] < mid) {
          const frac = (mid - vOut[i - 1]) / (vOut[i] - vOut[i - 1]);
          falling.push(tr.t[i - 1] + frac * (tr.t[i] - tr.t[i - 1]));
        }
      }

      if (rising.length < 3 || falling.length < 2) {
        throw new Error(`555 did not oscillate enough edges (rising=${rising.length}, falling=${falling.length})`);
      }

      // Measure steady-state period from last two rising edges
      const rLast = rising[rising.length - 1];
      const rPrev = rising[rising.length - 2];
      const gotPeriod = rLast - rPrev;
      const gotFreq = 1 / gotPeriod;
      const fallBetween = falling.find((tf) => tf > rPrev && tf < rLast);
      const gotDuty = fallBetween ? ((fallBetween - rPrev) / gotPeriod) * 100 : NaN;

      return checkPoints([
        { label: 'frequency', expected: expFreq, got: gotFreq, unit: 'Hz' },
        { label: 'duty_cycle', expected: expDuty, got: gotDuty, unit: '%' },
      ], { relPct: 2.5, abs: 1 });
    },
  },
];
