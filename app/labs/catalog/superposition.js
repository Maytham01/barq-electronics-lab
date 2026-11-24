import { buildCircuit } from './_builder.js';

export default {
  id: 'superposition',
  course: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
  courseId: 'circuits1',
  level: 2,
  minutes: 40,
  title: {
    ar: 'مبرهنة التراكب (Superposition Theorem)',
    en: 'Superposition Theorem',
  },
  summary: {
    ar: 'إيجاد استجابة الدائرة الخطية بتحليل مساهمة كل مصدر مستقل على حدة ثم جمع الاستجابات جبرياً.',
    en: 'Analyze a linear two-source circuit by computing individual source contributions and summing algebraically.',
  },
  objectives: {
    ar: [
      'التحقّق من خطية الشبكات المقاومية ومبدأ التراكب.',
      'حساب مساهمة المصدر $V_1$ منفرداً (بعد تصفير $V_2$) ثم مساهمة $V_2$ منفرداً.',
      'مقارنة المجموع الجبري للجهود والتيارات مع القياس عند تشغيل المصدرين معاً.',
    ],
    en: [
      'Verify linearity and the superposition principle in resistive networks.',
      'Compute the partial response due to $V_1$ alone and due to $V_2$ alone.',
      'Confirm that the algebraic sum equals the total response with both sources active.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر جهد مستمر 12 V و 6 V', en: 'DC Sources 12 V & 6 V' }, qty: 2 },
    { type: 'R', label: { ar: 'مقاومة 2 kΩ', en: 'Resistor 2 kΩ' }, qty: 3 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `في أي دائرة خطية تحتوي على عدّة مصادر مستقلة، يساوي الجهد أو التيار في أي فرع **المجموع الجبري** للاستجابات الناتجة عن كل مصدر يعمل منفرداً مع إخماد بقية المصادر (قَصْر مصادر الجهد، وفتح مصادر التيار).

في شبكتنا ($R_1 = R_2 = R_3 = 2\\,\\text{k}\\Omega$، $V_1 = 12\\,\\text{V}$، $V_2 = 6\\,\\text{V}$):
- **بتشغيل $V_1$ وحده ($V_2 = 0$):** المقاومتان $R_2 \\parallel R_3 = 1\\,\\text{k}\\Omega$، لذا:
$$V_n^{(1)} = 12 \\cdot \\frac{1\\,\\text{k}\\Omega}{2\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega} = 4\\,\\text{V}$$
- **بتشغيل $V_2$ وحده ($V_1 = 0$):** المقاومتان $R_1 \\parallel R_2 = 1\\,\\text{k}\\Omega$، لذا:
$$V_n^{(2)} = 6 \\cdot \\frac{1\\,\\text{k}\\Omega}{2\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega} = 2\\,\\text{V}$$
- **الاستجابة الكلية:**
$$V_n = V_n^{(1)} + V_n^{(2)} = 4 + 2 = 6\\,\\text{V}, \\qquad I_{R2} = \\frac{6\\,\\text{V}}{2\\,\\text{k}\\Omega} = 3\\,\\text{mA}$$`,
    en: `In any linear circuit with multiple independent sources, the voltage across or current through any element is the **algebraic sum** of the responses caused by each independent source acting alone, with all other independent sources killed (voltage sources shorted, current sources opened).

For our symmetric T-network ($R_1 = R_2 = R_3 = 2\\,\\text{k}\\Omega$, $V_1 = 12\\,\\text{V}$, $V_2 = 6\\,\\text{V}$):
- **With $V_1$ alone ($V_2 = 0$):** $R_2 \\parallel R_3 = 1\\,\\text{k}\\Omega$, so:
$$V_n^{(1)} = 12 \\cdot \\frac{1\\,\\text{k}\\Omega}{2\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega} = 4\\,\\text{V}$$
- **With $V_2$ alone ($V_1 = 0$):** $R_1 \\parallel R_2 = 1\\,\\text{k}\\Omega$, so:
$$V_n^{(2)} = 6 \\cdot \\frac{1\\,\\text{k}\\Omega}{2\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega} = 2\\,\\text{V}$$
- **Total response:**
$$V_n = V_n^{(1)} + V_n^{(2)} = 4 + 2 = 6\\,\\text{V}, \\qquad I_{R2} = \\frac{6\\,\\text{V}}{2\\,\\text{k}\\Omega} = 3\\,\\text{mA}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مبرهنة التراكب', en: 'Superposition Network' },
    tags: ['circuits1', 'superposition'],
    parts: [
      { id: 'V1', type: 'VDC', x: 4, y: 8, params: { V: 12 } },
      { id: 'R1', type: 'R', x: 10, y: 4, params: { R: 2000 } },
      { id: 'R2', type: 'R', x: 15, y: 8, rot: 90, params: { R: 2000 } },
      { id: 'R3', type: 'R', x: 20, y: 4, params: { R: 2000 } },
      { id: 'V2', type: 'VDC', x: 26, y: 8, params: { V: 6 } },
      { id: 'GND1', type: 'GND', x: 15, y: 12 },
    ],
    connect: [
      ['V1.p', 'R1.a', 4],
      ['R1.b', 'R2.a', 4],
      ['R2.a', 'R3.a', 4],
      ['R3.b', 'V2.p', 4],
      ['V1.n', 'GND1.g', 12],
      ['R2.b', 'GND1.g'],
      ['V2.n', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vn', pin: 'R2.a' },
    ],
    sim: { mode: 'realtime', speed: 1 },
  }),
  steps: [
    {
      id: 'calc-v1-only',
      text: {
        ar: 'احسب مساهمة المصدر $V_1 = 12\\,\\text{V}$ وحده في جهد العقدة الوسطى $V_n^{(1)}$ (عند تصفير $V_2 = 0$).',
        en: 'Compute the contribution $V_n^{(1)}$ due to $V_1 = 12\\,\\text{V}$ alone (with $V_2 = 0$).',
      },
      hints: {
        ar: '$R_2 \\parallel R_3 = 1\\,\\text{k}\\Omega$، إذن $V_n^{(1)} = 12 \\times 1 / (2 + 1) = 4\\,\\text{V}$.',
        en: '$R_2 \\parallel R_3 = 1\\,\\text{k}\\Omega$, so $V_n^{(1)} = 12 \\times 1 / (2 + 1) = 4\\,\\text{V}$.',
      },
      do: { highlight: ['V1', 'R1', 'R2', 'R3'] },
      check: { kind: 'answer', target: 'vn1', expect: 4.0, tol: { rel: 0.02 }, unit: 'V' },
    },
    {
      id: 'calc-v2-only',
      text: {
        ar: 'احسب مساهمة المصدر $V_2 = 6\\,\\text{V}$ وحده في جهد العقدة الوسطى $V_n^{(2)}$ (عند تصفير $V_1 = 0$).',
        en: 'Compute the contribution $V_n^{(2)}$ due to $V_2 = 6\\,\\text{V}$ alone (with $V_1 = 0$).',
      },
      hints: {
        ar: '$R_1 \\parallel R_2 = 1\\,\\text{k}\\Omega$، إذن $V_n^{(2)} = 6 \\times 1 / (2 + 1) = 2\\,\\text{V}$.',
        en: '$R_1 \\parallel R_2 = 1\\,\\text{k}\\Omega$, so $V_n^{(2)} = 6 \\times 1 / (2 + 1) = 2\\,\\text{V}$.',
      },
      do: { highlight: ['V2', 'R1', 'R2', 'R3'] },
      check: { kind: 'answer', target: 'vn2', expect: 2.0, tol: { rel: 0.02 }, unit: 'V' },
    },
    {
      id: 'measure-vn-total',
      text: {
        ar: 'شغّل المصدرين معاً وقس الجهد الكلي $V_n$ عند العقدة `vn` وقارنه بالمجموع $V_n^{(1)} + V_n^{(2)}$.',
        en: 'With both sources active, measure total node voltage $V_n$ at `vn` and compare to $V_n^{(1)} + V_n^{(2)}$.',
      },
      hints: {
        ar: '$V_n = 4\\,\\text{V} + 2\\,\\text{V} = 6\\,\\text{V}$.',
        en: '$V_n = 4\\,\\text{V} + 2\\,\\text{V} = 6\\,\\text{V}$.',
      },
      do: { highlight: ['R2'], open: { kind: 'dmm', target: { net: 'vn' } } },
      check: { kind: 'measure', target: 'v:vn', expect: 6.0, tol: { rel: 0.02 }, unit: 'V' },
    },
    {
      id: 'measure-ir2',
      text: {
        ar: 'قس التيار الكلي المارّ في المقاومة الوسطى `R2`.',
        en: 'Measure the total current flowing through the middle resistor `R2`.',
      },
      hints: {
        ar: '$I_{R2} = 6\\,\\text{V} / 2\\,\\text{k}\\Omega = 3\\,\\text{mA}$.',
        en: '$I_{R2} = 6\\,\\text{V} / 2\\,\\text{k}\\Omega = 3\\,\\text{mA}$.',
      },
      do: { highlight: ['R2'] },
      check: { kind: 'analyze', target: 'i:R2', expect: 0.003, tol: { rel: 0.03 }, unit: 'A' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'هل تنطبق مبرهنة التراكب مباشرة لحساب القدرة الكلية $P = P_1 + P_2$ في `R2`؟ أجب بنعم أو لا (أو `true`/`false`) مع العلم أن القدرة دالة تربيعية.',
        en: 'Does superposition apply directly to total power $P = P_1 + P_2$ in `R2`? Answer `false` (no) or `true` (yes).',
      },
      answer: false,
      tol: {},
    },
    {
      q: {
        ar: 'ما قيمة التيار $I_{R1}$ الخارج من $V_1$ عند عمل المصدرين معاً؟',
        en: 'What is the current $I_{R1}$ leaving $V_1$ with both sources active?',
      },
      answer: 0.003,
      tol: { rel: 0.03 },
      unit: 'A',
    },
  ],
};
