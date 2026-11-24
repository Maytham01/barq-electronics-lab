/**
 * @fileoverview Analytic DC network validation cases.
 */

import { buildBarqDoc, resolveNet } from './builder.mjs';
import { checkPoints } from './metrics.mjs';

function solve2x2(a11, a12, b1, a21, a22, b2) {
  const det = a11 * a22 - a12 * a21;
  return [
    (b1 * a22 - b2 * a12) / det,
    (a11 * b2 - a21 * b1) / det,
  ];
}

function runOp(env, spec) {
  const doc = buildBarqDoc(spec, env.catalog);
  const compiled = env.compile(doc);
  if (!compiled.ok) {
    throw new Error(`Compile failed: ${JSON.stringify(compiled.errors)}`);
  }
  const ckt = env.analog.createCircuit(compiled.analog, { devices: env.devices.devices });
  const op = ckt.op();
  if (!op.ok) {
    throw new Error(`DC OP failed: ${JSON.stringify(op)}`);
  }
  return { compiled, op };
}

export const dcCases = [
  {
    id: 'dc-wheatstone-balanced',
    category: 'dc',
    title: { ar: 'جسر ويتستون المتزن', en: 'Balanced Wheatstone Bridge' },
    description: {
      ar: 'التحقق من اتزان جسر المقاومات وتلاشي فرق الجهد والتيار عبر مقاومة الجلفانومتر.',
      en: 'Verifies zero differential voltage and zero galvanometer current in a balanced resistive bridge.',
    },
    formula: 'V_{AB} = V_S \\left(\\frac{R_2}{R_1+R_2} - \\frac{R_4}{R_3+R_4}\\right) = 0',
    metric: 'V_AB',
    unit: 'V',
    tolerance: { abs: 1e-9 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const spec = {
        title: { ar: 'جسر ويتستون متزن', en: 'Balanced Wheatstone Bridge' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: 10 } },
          { id: 'R1', type: 'R', params: { R: 1000 } },
          { id: 'R2', type: 'R', params: { R: 2000 } },
          { id: 'R3', type: 'R', params: { R: 1500 } },
          { id: 'R4', type: 'R', params: { R: 3000 } },
          { id: 'RG', type: 'R', params: { R: 100 } },
        ],
        nets: {
          '0': ['V1.n', 'R2.b', 'R4.b'],
          VS: ['V1.p', 'R1.a', 'R3.a'],
          VA: ['R1.b', 'R2.a', 'RG.a'],
          VB: ['R3.b', 'R4.a', 'RG.b'],
        },
      };
      const { compiled, op } = runOp(env, spec);
      const netA = resolveNet(compiled, 'R1.b', 'VA');
      const netB = resolveNet(compiled, 'R3.b', 'VB');
      const vA = op.v[netA];
      const vB = op.v[netB];
      const vAB = vA - vB;
      const iRG = op.i?.RG ?? vAB / 100;
      return {
        ...checkPoints([
          { label: 'VA', expected: 10 * (2000 / 3000), got: vA, unit: 'V', tolerance: { relPct: 0.001, abs: 1e-9 } },
          { label: 'VB', expected: 10 * (3000 / 4500), got: vB, unit: 'V', tolerance: { relPct: 0.001, abs: 1e-9 } },
          { label: 'V_AB', expected: 0, got: vAB, unit: 'V', tolerance: { abs: 1e-9 } },
          { label: 'I_RG', expected: 0, got: iRG, unit: 'A', tolerance: { abs: 1e-11 } },
        ]),
      };
    },
  },

  {
    id: 'dc-wheatstone-unbalanced',
    category: 'dc',
    title: { ar: 'جسر ويتستون غير المتزن', en: 'Unbalanced Wheatstone Bridge' },
    description: {
      ar: 'حل عقدي تحليلي كامل لجسر مقاومات غير متزن مع مقاومة حمل وسطية.',
      en: 'Full nodal closed-form solution for an unbalanced Wheatstone bridge with bridge load RG.',
    },
    formula: 'G_{AA} V_A - G_G V_B = \\frac{V_S}{R_1},\\quad -G_G V_A + G_{BB} V_B = \\frac{V_S}{R_3}',
    metric: 'V_AB',
    unit: 'V',
    tolerance: { relPct: 0.01, abs: 1e-9 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const Vs = 12, R1 = 1000, R2 = 2000, R3 = 3000, R4 = 4000, RG = 1500;
      const gAA = 1 / R1 + 1 / R2 + 1 / RG;
      const gBB = 1 / R3 + 1 / R4 + 1 / RG;
      const gAB = -1 / RG;
      const [expVA, expVB] = solve2x2(gAA, gAB, Vs / R1, gAB, gBB, Vs / R3);
      const expVAB = expVA - expVB;
      const expIRG = expVAB / RG;

      const spec = {
        title: { ar: 'جسر غير متزن', en: 'Unbalanced Bridge' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: Vs } },
          { id: 'R1', type: 'R', params: { R: R1 } },
          { id: 'R2', type: 'R', params: { R: R2 } },
          { id: 'R3', type: 'R', params: { R: R3 } },
          { id: 'R4', type: 'R', params: { R: R4 } },
          { id: 'RG', type: 'R', params: { R: RG } },
        ],
        nets: {
          '0': ['V1.n', 'R2.b', 'R4.b'],
          VS: ['V1.p', 'R1.a', 'R3.a'],
          VA: ['R1.b', 'R2.a', 'RG.a'],
          VB: ['R3.b', 'R4.a', 'RG.b'],
        },
      };
      const { compiled, op } = runOp(env, spec);
      const vA = op.v[resolveNet(compiled, 'R1.b', 'VA')];
      const vB = op.v[resolveNet(compiled, 'R3.b', 'VB')];
      const vAB = vA - vB;
      const iRG = op.i?.RG ?? vAB / RG;

      return checkPoints([
        { label: 'VA', expected: expVA, got: vA, unit: 'V' },
        { label: 'VB', expected: expVB, got: vB, unit: 'V' },
        { label: 'V_AB', expected: expVAB, got: vAB, unit: 'V' },
        { label: 'I_RG', expected: expIRG, got: iRG, unit: 'A' },
      ], { relPct: 0.01, abs: 1e-9 });
    },
  },

  {
    id: 'dc-r2r-ladder',
    category: 'dc',
    title: { ar: 'سُلّم المقاومات R-2R رباعي البتّات', en: '4-Bit R-2R Ladder Network' },
    description: {
      ar: 'التحقق من الجهد الخرجي الموزون ثنائياً لشبكة سُلّم R-2R عند عدة تراكيب ثنائية.',
      en: 'Verifies exact binary-weighted output voltage of a 4-bit R-2R ladder across multiple input codes.',
    },
    formula: 'V_{\\text{out}} = V_{\\text{ref}} \\sum_{k=0}^{3} b_k 2^{k-4}',
    metric: 'V_out',
    unit: 'V',
    tolerance: { relPct: 0.01, abs: 1e-9 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const Vref = 5;
      const R = 10000;
      const R2 = 20000;
      const codes = [0b0001, 0b0101, 0b1011, 0b1111];
      const items = [];

      for (const code of codes) {
        const b0 = (code >> 0) & 1;
        const b1 = (code >> 1) & 1;
        const b2 = (code >> 2) & 1;
        const b3 = (code >> 3) & 1;
        const expected = Vref * (code / 16);

        const spec = {
          title: { ar: 'سلم R-2R', en: '4-Bit R-2R Ladder' },
          parts: [
            { id: 'VB0', type: 'VDC', params: { V: b0 * Vref } },
            { id: 'VB1', type: 'VDC', params: { V: b1 * Vref } },
            { id: 'VB2', type: 'VDC', params: { V: b2 * Vref } },
            { id: 'VB3', type: 'VDC', params: { V: b3 * Vref } },
            { id: 'RT', type: 'R', params: { R: R2 } },
            { id: 'R2_0', type: 'R', params: { R: R2 } },
            { id: 'R2_1', type: 'R', params: { R: R2 } },
            { id: 'R2_2', type: 'R', params: { R: R2 } },
            { id: 'R2_3', type: 'R', params: { R: R2 } },
            { id: 'RS_0', type: 'R', params: { R } },
            { id: 'RS_1', type: 'R', params: { R } },
            { id: 'RS_2', type: 'R', params: { R } },
          ],
          nets: {
            '0': ['VB0.n', 'VB1.n', 'VB2.n', 'VB3.n', 'RT.b'],
            B0: ['VB0.p', 'R2_0.a'],
            B1: ['VB1.p', 'R2_1.a'],
            B2: ['VB2.p', 'R2_2.a'],
            B3: ['VB3.p', 'R2_3.a'],
            N0: ['RT.a', 'R2_0.b', 'RS_0.a'],
            N1: ['RS_0.b', 'R2_1.b', 'RS_1.a'],
            N2: ['RS_1.b', 'R2_2.b', 'RS_2.a'],
            VOUT: ['RS_2.b', 'R2_3.b'],
          },
        };
        const { compiled, op } = runOp(env, spec);
        const vOut = op.v[resolveNet(compiled, 'R2_3.b', 'VOUT')];
        items.push({
          label: `code_${code.toString(2).padStart(4, '0')}`,
          expected,
          got: vOut,
          unit: 'V',
        });
      }

      return checkPoints(items, { relPct: 0.01, abs: 1e-9 });
    },
  },

  {
    id: 'dc-superposition',
    category: 'dc',
    title: { ar: 'مبدأ التراكب في الشبكات الخطية', en: 'Linear Network Superposition' },
    description: {
      ar: 'مقارنة الحل التحليلي الكامل لدائرة متعددة المصادر مع مجموع مساهمات كل مصدر على حدة.',
      en: 'Verifies multi-source DC node voltages against closed-form nodal analysis and single-source superposition.',
    },
    formula: 'V_{\\text{total}} = V^{(V_1)} + V^{(V_2)} + V^{(I_1)}',
    metric: 'V_B',
    unit: 'V',
    tolerance: { relPct: 0.01, abs: 1e-9 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      const V1 = 12, V2 = 6, I1 = 4e-3;
      const R1 = 1000, R2 = 2000, R3 = 1500, R4 = 3000;
      const g11 = 1 / R1 + 1 / R2 + 1 / R3;
      const g22 = 1 / R3 + 1 / R4;
      const g12 = -1 / R3;
      const [expVA, expVB] = solve2x2(g11, g12, V1 / R1, g12, g22, I1 + V2 / R4);

      const makeSpec = (v1, v2, i1) => ({
        title: { ar: 'التراكب', en: 'Superposition' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: v1 } },
          { id: 'V2', type: 'VDC', params: { V: v2 } },
          { id: 'I1', type: 'IDC', params: { I: i1 } },
          { id: 'R1', type: 'R', params: { R: R1 } },
          { id: 'R2', type: 'R', params: { R: R2 } },
          { id: 'R3', type: 'R', params: { R: R3 } },
          { id: 'R4', type: 'R', params: { R: R4 } },
        ],
        nets: {
          '0': ['V1.n', 'V2.n', 'R2.b', 'I1.p'],
          N1: ['V1.p', 'R1.a'],
          N2: ['V2.p', 'R4.b'],
          VA: ['R1.b', 'R2.a', 'R3.a'],
          VB: ['R3.b', 'R4.a', 'I1.n'],
        },
      });

      const full = runOp(env, makeSpec(V1, V2, I1));
      const c1 = runOp(env, makeSpec(V1, 0, 0));
      const c2 = runOp(env, makeSpec(0, V2, 0));
      const c3 = runOp(env, makeSpec(0, 0, I1));

      const readAB = (r) => ({
        va: r.op.v[resolveNet(r.compiled, 'R1.b', 'VA')],
        vb: r.op.v[resolveNet(r.compiled, 'R3.b', 'VB')],
      });
      const f = readAB(full), p1 = readAB(c1), p2 = readAB(c2), p3 = readAB(c3);
      const sumVA = p1.va + p2.va + p3.va;
      const sumVB = p1.vb + p2.vb + p3.vb;

      return checkPoints([
        { label: 'VA_analytic', expected: expVA, got: f.va, unit: 'V' },
        { label: 'VB_analytic', expected: expVB, got: f.vb, unit: 'V' },
        { label: 'VA_superposition', expected: sumVA, got: f.va, unit: 'V' },
        { label: 'VB_superposition', expected: sumVB, got: f.vb, unit: 'V' },
      ], { relPct: 0.01, abs: 1e-9 });
    },
  },

  {
    id: 'dc-dependent-sources',
    category: 'dc',
    title: { ar: 'المصادر المعتمدة VCVS و VCCS', en: 'Dependent Sources (VCVS & VCCS)' },
    description: {
      ar: 'التحقق من استجابة مضخّم الجهد المعتمد (E) ومضخّم الموصلية التحويلية (G).',
      en: 'Verifies voltage-controlled voltage source (E) and voltage-controlled current source (G) stamps.',
    },
    formula: 'V_E = A_v V_{\\text{in}},\\quad V_G = g_m V_{\\text{in}} R_L',
    metric: 'V_out',
    unit: 'V',
    tolerance: { relPct: 0.01, abs: 1e-9 },
    requiredModules: ['A05', 'A02', 'A03'],
    async run(env) {
      // Vin = 2V via divider R1=1k, R2=1k -> Vctrl = 1V.
      // E1 gain=4 -> VE = 4V; G1 gain=2e-3 S into RL=2k (G1 p->n from 0 to VG) -> VG = 2e-3 * 1 * 2000 = 4V.
      const Vin = 2, R1 = 1000, R2 = 1000, Av = 4, gm = 2e-3, RL = 2000;
      const Vctrl = Vin * (R2 / (R1 + R2));
      const expVE = Av * Vctrl;
      const expVG = gm * Vctrl * RL;

      const spec = {
        title: { ar: 'مصادر معتمدة', en: 'Dependent Sources' },
        parts: [
          { id: 'V1', type: 'VDC', params: { V: Vin } },
          { id: 'R1', type: 'R', params: { R: R1 } },
          { id: 'R2', type: 'R', params: { R: R2 } },
          { id: 'E1', type: 'E', params: { gain: Av } },
          { id: 'RE', type: 'R', params: { R: 1000 } },
          { id: 'G1', type: 'G', params: { gain: gm } },
          { id: 'RL', type: 'R', params: { R: RL } },
        ],
        nets: {
          '0': ['V1.n', 'R2.b', 'E1.n', 'E1.cn', 'RE.b', 'G1.p', 'G1.cn', 'RL.b'],
          VIN: ['V1.p', 'R1.a'],
          VCTRL: ['R1.b', 'R2.a', 'E1.cp', 'G1.cp'],
          VE: ['E1.p', 'RE.a'],
          VG: ['G1.n', 'RL.a'],
        },
      };
      const { compiled, op } = runOp(env, spec);
      const gotVE = op.v[resolveNet(compiled, 'E1.p', 'VE')];
      const gotVG = op.v[resolveNet(compiled, 'RL.a', 'VG')];

      return checkPoints([
        { label: 'VE_VCVS', expected: expVE, got: gotVE, unit: 'V' },
        { label: 'VG_VCCS', expected: expVG, got: gotVG, unit: 'V' },
      ], { relPct: 0.01, abs: 1e-9 });
    },
  },
];
