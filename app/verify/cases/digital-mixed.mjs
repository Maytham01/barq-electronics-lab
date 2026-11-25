/**
 * @fileoverview Analytic digital truth-table, sequential timing, and mixed-signal validation cases.
 */

import { buildBarqDoc, resolveNet } from './builder.mjs';
import { checkPoints } from './metrics.mjs';

const K_BOLTZMANN = 1.380649e-23;
const Q_ELECTRON = 1.602176634e-19;
const VT_300 = (K_BOLTZMANN * 300.15) / Q_ELECTRON;

function compileDigital(env, spec) {
  const doc = buildBarqDoc(spec, env.catalog);
  const compiled = env.compile(doc);
  if (!compiled.ok) {
    throw new Error(`Compile failed: ${JSON.stringify(compiled.errors)}`);
  }
  const d = env.digital.createDigital(compiled.digital, { parts: env.digital.parts });
  return { compiled, d };
}

export const digitalMixedCases = [
  {
    id: 'dig-truth-tables',
    category: 'digital',
    title: { ar: 'جداول الحقيقة للبوابات المنطقية وزمن الانتشار', en: 'Logic Gate Truth Tables & t_pd Timing' },
    description: {
      ar: 'التحقق من جداول الحقيقة الكاملة للبوابات (AND, OR, NAND, NOR, XOR, XNOR, NOT, BUF) وزمن الانتشار.',
      en: 'Verifies full 4-state truth tables for all 8 combinational gates plus exact propagation delay t_pd.',
    },
    formula: 'y(t + t_{pd}) = f_{\\text{gate}}(a(t), b(t))',
    metric: 'truth_matches',
    unit: 'bits',
    tolerance: { abs: 0 },
    requiredModules: ['A05', 'A04'],
    async run(env) {
      const tpd = 10e-9;
      const twoInput = {
        AND: (a, b) => a & b,
        OR: (a, b) => a | b,
        NAND: (a, b) => (a & b) ^ 1,
        NOR: (a, b) => (a | b) ^ 1,
        XOR: (a, b) => a ^ b,
        XNOR: (a, b) => (a ^ b) ^ 1,
      };
      const oneInput = {
        NOT: (a) => a ^ 1,
        BUF: (a) => a,
      };

      const items = [];
      let t = 0;

      for (const [type, fn] of Object.entries(twoInput)) {
        const spec = {
          title: { ar: `بوابة ${type}`, en: `${type} Gate` },
          parts: [
            { id: 'IA', type: 'LOGICIN', params: { value: 0 } },
            { id: 'IB', type: 'LOGICIN', params: { value: 0 } },
            { id: 'U1', type: type, params: { tpd, family: 'cmos5' } },
            { id: 'OUT', type: 'LOGICOUT', params: {} },
          ],
          nets: {
            A: ['IA.y', 'U1.a'],
            B: ['IB.y', 'U1.b'],
            Y: ['U1.y', 'OUT.a'],
          },
        };
        const { compiled, d } = compileDigital(env, spec);
        const sA = resolveNet(compiled, 'U1.a', 'A');
        const sB = resolveNet(compiled, 'U1.b', 'B');
        const sY = resolveNet(compiled, 'U1.y', 'Y');

        t = 0;
        for (const [va, vb] of [[0, 0], [0, 1], [1, 1], [1, 0]]) {
          d.advanceTo(t);
          d.setParam('IA', 'value', va);
          d.setParam('IB', 'value', vb);
          d.advanceTo(t + tpd * 1.5);
          const got = d.get(sY);
          const exp = fn(va, vb);
          items.push({ label: `${type}(${va},${vb})`, expected: exp, got, unit: 'bit', tolerance: { abs: 0 } });
          t += 50e-9;
        }
      }

      for (const [type, fn] of Object.entries(oneInput)) {
        const spec = {
          title: { ar: `بوابة ${type}`, en: `${type} Gate` },
          parts: [
            { id: 'IA', type: 'LOGICIN', params: { value: 0 } },
            { id: 'U1', type: type, params: { tpd, family: 'cmos5' } },
            { id: 'OUT', type: 'LOGICOUT', params: {} },
          ],
          nets: {
            A: ['IA.y', 'U1.a'],
            Y: ['U1.y', 'OUT.a'],
          },
        };
        const { compiled, d } = compileDigital(env, spec);
        const sY = resolveNet(compiled, 'U1.y', 'Y');

        t = 0;
        for (const va of [0, 1]) {
          d.advanceTo(t);
          d.setParam('IA', 'value', va);
          d.advanceTo(t + tpd * 1.5);
          const got = d.get(sY);
          const exp = fn(va);
          items.push({ label: `${type}(${va})`, expected: exp, got, unit: 'bit', tolerance: { abs: 0 } });
          t += 50e-9;
        }
      }

      const summary = checkPoints(items, { abs: 0 });
      if (summary.pass) {
        return {
          ...summary,
          expected: items.length,
          got: items.length,
          absError: 0,
          relErrorPct: 0,
        };
      }
      return summary;
    },
  },

  {
    id: 'dig-dff-timing',
    category: 'digital',
    title: { ar: 'توقيت القلاب D (الحافة الصاعدة)', en: 'D Flip-Flop Rising-Edge & t_pd Timing' },
    description: {
      ar: 'التحقق من التقاط البيانات على الحافة الصاعدة فقط ومن المخرج المتمم Q̅ وزمن الانتشار.',
      en: 'Verifies rising-edge data capture, hold on falling edge, complementary Q/QN, and t_pd delay.',
    },
    formula: 'Q(t_{\\uparrow} + t_{pd}) = D(t_{\\uparrow}),\\quad \\overline{Q} = \\neg Q',
    metric: 'Q_state',
    unit: 'bit',
    tolerance: { abs: 0 },
    requiredModules: ['A05', 'A04'],
    async run(env) {
      const tpd = 10e-9;
      const spec = {
        title: { ar: 'قلاب D', en: 'DFF Timing' },
        parts: [
          { id: 'ID', type: 'LOGICIN', params: { value: 0 } },
          { id: 'ICLK', type: 'LOGICIN', params: { value: 0 } },
          { id: 'FF1', type: 'DFF', params: { tpd } },
          { id: 'OQ', type: 'LOGICOUT', params: {} },
          { id: 'OQN', type: 'LOGICOUT', params: {} },
        ],
        nets: {
          D: ['ID.y', 'FF1.d'],
          CLK: ['ICLK.y', 'FF1.clk'],
          Q: ['FF1.q', 'OQ.a'],
          QN: ['FF1.qn', 'OQN.a'],
        },
      };
      const { compiled, d } = compileDigital(env, spec);
      const sD = resolveNet(compiled, 'FF1.d', 'D');
      const sCLK = resolveNet(compiled, 'FF1.clk', 'CLK');
      const sQ = resolveNet(compiled, 'FF1.q', 'Q');
      const sQN = resolveNet(compiled, 'FF1.qn', 'QN');

      const items = [];
      // Init D=0, CLK=0 -> rising edge at 20ns captures 0
      d.advanceTo(10e-9);
      d.advanceTo(20e-9);
      d.setParam('ICLK', 'value', 1);
      d.advanceTo(20e-9 + tpd * 1.5);
      items.push({ label: 'Q_capture_0', expected: 0, got: d.get(sQ), unit: 'bit' });
      items.push({ label: 'QN_capture_0', expected: 1, got: d.get(sQN), unit: 'bit' });

      // Change D=1 while CLK=1 -> Q must NOT change; falling edge at 50ns -> Q still 0
      d.advanceTo(40e-9);
      d.setParam('ID', 'value', 1);
      d.advanceTo(50e-9);
      d.setParam('ICLK', 'value', 0);
      d.advanceTo(70e-9);
      items.push({ label: 'Q_hold_on_fall', expected: 0, got: d.get(sQ), unit: 'bit' });

      // Rising edge at 80ns with D=1 -> before tpd (85ns) still 0, after tpd (95ns) becomes 1
      d.advanceTo(80e-9);
      d.setParam('ICLK', 'value', 1);
      d.advanceTo(80e-9 + tpd * 0.5);
      items.push({ label: 'Q_before_tpd', expected: 0, got: d.get(sQ), unit: 'bit' });
      d.advanceTo(80e-9 + tpd * 1.5);
      items.push({ label: 'Q_after_tpd', expected: 1, got: d.get(sQ), unit: 'bit' });
      items.push({ label: 'QN_after_tpd', expected: 0, got: d.get(sQN), unit: 'bit' });

      const summary = checkPoints(items, { abs: 0 });
      if (summary.pass) {
        return {
          ...summary,
          expected: items.length,
          got: items.length,
          absError: 0,
          relErrorPct: 0,
        };
      }
      return summary;
    },
  },

  {
    id: 'dig-counter4',
    category: 'digital',
    title: { ar: 'عدّاد ثنائي رباعي البتّات وتوقيته', en: '4-Bit Binary Counter Sequence & Timing' },
    description: {
      ar: 'التحقق من عدّ العداد COUNTER4 من 0 إلى 15 ثم الالتفاف إلى 0 وكذلك التصفير rst.',
      en: 'Verifies COUNTER4 binary count sequence 0→15→0 across 16 clock cycles plus reset behavior.',
    },
    formula: 'Q(n) = n \\bmod 16',
    metric: 'count_steps',
    unit: 'count',
    tolerance: { abs: 0 },
    requiredModules: ['A05', 'A04'],
    async run(env) {
      const tpd = 10e-9;
      const spec = {
        title: { ar: 'عداد 4 بت', en: '4-Bit Counter' },
        parts: [
          { id: 'ICLK', type: 'LOGICIN', params: { value: 0 } },
          { id: 'IRST', type: 'LOGICIN', params: { value: 0 } },
          { id: 'U1', type: 'COUNTER4', params: { tpd } },
          { id: 'O0', type: 'LOGICOUT', params: {} },
          { id: 'O1', type: 'LOGICOUT', params: {} },
          { id: 'O2', type: 'LOGICOUT', params: {} },
          { id: 'O3', type: 'LOGICOUT', params: {} },
        ],
        nets: {
          CLK: ['ICLK.y', 'U1.clk'],
          RST: ['IRST.y', 'U1.rst'],
          Q0: ['U1.q0', 'O0.a'],
          Q1: ['U1.q1', 'O1.a'],
          Q2: ['U1.q2', 'O2.a'],
          Q3: ['U1.q3', 'O3.a'],
        },
      };

      const { compiled, d } = compileDigital(env, spec);
      const sCLK = resolveNet(compiled, 'U1.clk', 'CLK');
      const sRST = resolveNet(compiled, 'U1.rst', 'RST');
      const qSigs = ['q0', 'q1', 'q2', 'q3'].map((p, i) => resolveNet(compiled, `U1.${p}`, `Q${i}`));

      const readCount = () => qSigs.reduce((acc, s, bit) => acc | ((d.get(s) === 1 ? 1 : 0) << bit), 0);

      // Pulse reset high then low
      d.setParam('ICLK', 'value', 0);
      d.setParam('IRST', 'value', 1);
      d.advanceTo(20e-9);
      d.setParam('IRST', 'value', 0);
      d.advanceTo(40e-9);

      const items = [{ label: 'after_reset', expected: 0, got: readCount(), unit: 'count' }];
      let t = 50e-9;
      for (let step = 1; step <= 16; step++) {
        d.advanceTo(t);
        d.setParam('ICLK', 'value', 1);
        d.advanceTo(t + tpd * 1.5);
        items.push({ label: `clk_${step}`, expected: step % 16, got: readCount(), unit: 'count' });
        d.advanceTo(t + 30e-9);
        d.setParam('ICLK', 'value', 0);
        d.advanceTo(t + 40e-9);
        t += 60e-9;
      }

      const summary = checkPoints(items, { abs: 0 });
      if (summary.pass) {
        return {
          ...summary,
          expected: items.length,
          got: items.length,
          absError: 0,
          relErrorPct: 0,
        };
      }
      return summary;
    },
  },

  {
    id: 'mixed-logic-led',
    category: 'mixed',
    title: { ar: 'دائرة هجينة: مخرج منطقي يقود ثنائياً باعثاً للضوء', en: 'Mixed-Signal: Logic Output Driving an LED' },
    description: {
      ar: 'التحقق من جسر d2a (DOUT) وتيار الثنائي LED عندما يكون الدخل المنطقي 1 (VOH=5V, Rout=50Ω) أو 0.',
      en: 'Verifies A05 mixed-signal bridge compilation and LED forward current under cmos5 logic high/low.',
    },
    formula: 'I_F = \\frac{V_{OH} - V_{\\text{LED}}(I_F)}{R + R_{\\text{out}}}',
    metric: 'I_LED(high)',
    unit: 'A',
    tolerance: { relPct: 2.0, abs: 1e-4 },
    requiredModules: ['A05', 'A02', 'A03', 'A04'],
    requiredDevices: ['DOUT', 'R', 'LED'],
    async run(env) {
      const R = 220;
      const VOH = 5.0;
      const ROUT = 50.0;

      const spec = {
        title: { ar: 'منطق يقود LED', en: 'Logic Driving LED' },
        parts: [
          { id: 'IN1', type: 'LOGICIN', params: { value: 1 } },
          { id: 'BUF1', type: 'BUF', params: { tpd: 10e-9, family: 'cmos5' } },
          { id: 'R1', type: 'R', params: { R } },
          { id: 'LED1', type: 'LED', params: { color: 'red' } },
        ],
        nets: {
          '0': ['LED1.k'],
          DIN: ['IN1.y', 'BUF1.a'],
          DRIVE: ['BUF1.y', 'R1.a'],
          ANODE: ['R1.b', 'LED1.a'],
        },
      };

      const doc = buildBarqDoc(spec, env.catalog);
      const compiled = env.compile(doc);
      if (!compiled.ok) throw new Error(`Compile failed: ${JSON.stringify(compiled.errors)}`);
      if (!compiled.bridges?.some((b) => b.kind === 'd2a')) {
        throw new Error(`Expected d2a bridge in compiled.bridges, got ${JSON.stringify(compiled.bridges)}`);
      }

      // Compute exact analytic LED current from LED model (or red LED default)
      const ledModel = env.devices.models?.LED_RED || env.devices.models?.LED || { IS: 1e-18, N: 1.8, RS: 2.0 };
      const IS = ledModel.IS ?? 1e-18;
      const N = ledModel.N ?? 1.8;
      const RS = ledModel.RS ?? 2.0;
      const Rtot = R + ROUT + RS;

      // Solve VOH - I*Rtot - N*VT*ln(I/IS + 1) = 0
      let expIHigh = (VOH - 1.8) / Rtot;
      for (let it = 0; it < 40; it++) {
        const f = VOH - expIHigh * Rtot - N * VT_300 * Math.log(expIHigh / IS + 1);
        const df = -Rtot - (N * VT_300) / (expIHigh + IS);
        expIHigh = Math.max(1e-12, expIHigh - f / df);
      }

      const ckt = env.analog.createCircuit(compiled.analog, { devices: env.devices.devices });
      const rt = ckt.realtime({ tmax: 1e-6 });

      // Find DOUT element id in analog netlist
      const doutElem = compiled.analog.elements.find((e) => e.type === 'DOUT');
      if (!doutElem) throw new Error('No DOUT element generated by compile() for d2a bridge');

      const nDrive = resolveNet(compiled, 'R1.a', 'DRIVE');
      const nAnode = resolveNet(compiled, 'LED1.a', 'ANODE');
      const idxDrive = rt.nodeOrder.indexOf(nDrive);
      const idxAnode = rt.nodeOrder.indexOf(nAnode);

      // Drive logic HIGH
      rt.setParam(doutElem.id, 'level', 1);
      const adv1 = rt.advance(1e-4);
      if (!adv1.ok) throw new Error(`Realtime advance failed (HIGH): ${JSON.stringify(adv1)}`);
      const stHigh = rt.state();
      const gotIHigh = (stHigh.v[idxDrive] - stHigh.v[idxAnode]) / R;

      // Drive logic LOW
      rt.setParam(doutElem.id, 'level', 0);
      const adv2 = rt.advance(1e-4);
      if (!adv2.ok) throw new Error(`Realtime advance failed (LOW): ${JSON.stringify(adv2)}`);
      const stLow = rt.state();
      const gotILow = (stLow.v[idxDrive] - stLow.v[idxAnode]) / R;

      const summary = checkPoints([
        { label: 'I_LED_high', expected: expIHigh, got: gotIHigh, unit: 'A', tolerance: { relPct: 2.0, abs: 1e-4 } },
        { label: 'I_LED_low', expected: 0, got: gotILow, unit: 'A', tolerance: { abs: 1e-6 } },
      ]);
      if (summary.pass) {
        const absError = Math.abs(gotIHigh - expIHigh);
        return {
          ...summary,
          expected: expIHigh,
          got: gotIHigh,
          absError,
          relErrorPct: (absError / expIHigh) * 100,
        };
      }
      return summary;
    },
  },
];
