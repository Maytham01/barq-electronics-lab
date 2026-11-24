import { buildCircuit } from './_builder.js';

export default {
  id: 'kvl-kcl',
  course: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
  courseId: 'circuits1',
  level: 1,
  minutes: 40,
  title: {
    ar: 'قانونا كيرشوف للجهد والتيار (KVL و KCL)',
    en: "Kirchhoff's Voltage and Current Laws (KVL & KCL)",
  },
  summary: {
    ar: 'التحقّق العملي من قانون كيرشوف للتيار عند العقدة وقانون كيرشوف للجهد حول المسارات المغلقة في شبكة ثنائية المصدر.',
    en: 'Verify Kirchhoff’s Current Law at a principal node and Kirchhoff’s Voltage Law around closed loops in a two-source network.',
  },
  objectives: {
    ar: [
      'تطبيق قانون كيرشوف للتيار: المجموع الجبري للتيارات الداخلة والخارجة من العقدة يساوي صفراً.',
      'تطبيق قانون كيرشوف للجهد: المجموع الجبري لفروق الجهد في أي مسار مغلق يساوي صفراً.',
      'مقارنة التحليل العقدي (Nodal Analysis) بالقياسات المباشرة.',
    ],
    en: [
      'Verify KCL: the algebraic sum of currents entering and leaving a node is zero.',
      'Verify KVL: the algebraic sum of voltages around any closed loop equals zero.',
      'Compare nodal analysis predictions with simulated circuit measurements.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر جهد مستمر 10 V و 4 V', en: 'DC Sources 10 V & 4 V' }, qty: 2 },
    { type: 'R', label: { ar: 'مقاومة 1 kΩ', en: 'Resistor 1 kΩ' }, qty: 2 },
    { type: 'R', label: { ar: 'مقاومة 2 kΩ', en: 'Resistor 2 kΩ' }, qty: 1 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `**قانون كيرشوف للتيار (KCL):** عند أي عقدة كهربائية، فإنّ مجموع التيارات الداخلة يساوي مجموع التيارات الخارجة:
$$\\sum I_{\\text{in}} = \\sum I_{\\text{out}}$$

**قانون كيرشوف للجهد (KVL):** حول أي حلقة مغلقة، فإنّ المجموع الجبري لفروق الجهد يساوي صفراً:
$$\\sum_{\\text{loop}} V_k = 0$$

بتطبيق التحليل العقدي عند العقدة الوسطى $V_n$:
$$\\frac{V_n - 10}{1\\,\\text{k}\\Omega} + \\frac{V_n}{2\\,\\text{k}\\Omega} + \\frac{V_n - 4}{1\\,\\text{k}\\Omega} = 0 \\implies 2.5\\,V_n = 14 \\implies V_n = 5.6\\,\\text{V}$$`,
    en: `**Kirchhoff’s Current Law (KCL):** At any circuit node, the sum of currents entering equals the sum of currents leaving:
$$\\sum I_{\\text{in}} = \\sum I_{\\text{out}}$$

**Kirchhoff’s Voltage Law (KVL):** Around any closed loop, the algebraic sum of all potential rises and drops is zero:
$$\\sum_{\\text{loop}} V_k = 0$$

Applying nodal analysis at the central node $V_n$:
$$\\frac{V_n - 10}{1\\,\\text{k}\\Omega} + \\frac{V_n}{2\\,\\text{k}\\Omega} + \\frac{V_n - 4}{1\\,\\text{k}\\Omega} = 0 \\implies 2.5\\,V_n = 14 \\implies V_n = 5.6\\,\\text{V}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'قانونا كيرشوف KVL و KCL', en: 'KVL & KCL Two-Source Network' },
    tags: ['circuits1', 'kvl', 'kcl'],
    parts: [
      { id: 'V1', type: 'VDC', x: 4, y: 8, params: { V: 10 } },
      { id: 'R1', type: 'R', x: 10, y: 4, params: { R: 1000 } },
      { id: 'R2', type: 'R', x: 15, y: 8, rot: 90, params: { R: 2000 } },
      { id: 'R3', type: 'R', x: 20, y: 4, params: { R: 1000 } },
      { id: 'V2', type: 'VDC', x: 26, y: 8, params: { V: 4 } },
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
      { net: 'va', pin: 'V1.p' },
      { net: 'vn', pin: 'R2.a' },
      { net: 'vb', pin: 'V2.p' },
    ],
    sim: { mode: 'realtime', speed: 1 },
  }),
  steps: [
    {
      id: 'measure-vn',
      text: {
        ar: 'قس جهد العقدة الوسطى `vn` بالنسبة إلى المرجع الأرضي.',
        en: 'Measure the central node voltage `vn` with respect to ground.',
      },
      hints: {
        ar: 'من معادلة العقدة: $V_n = 14 / 2.5 = 5.6\\,\\text{V}$.',
        en: 'From nodal analysis: $V_n = 14 / 2.5 = 5.6\\,\\text{V}$.',
      },
      do: { highlight: ['R1', 'R2', 'R3'], open: { kind: 'dmm', target: { net: 'vn' } } },
      check: { kind: 'measure', target: 'v:vn', expect: 5.6, tol: { rel: 0.02 }, unit: 'V' },
    },
    {
      id: 'measure-i1',
      text: {
        ar: 'قس التيار $I_1$ المارّ عبر `R1` والداخل إلى العقدة `vn`.',
        en: 'Measure current $I_1$ flowing through `R1` into node `vn`.',
      },
      hints: {
        ar: '$I_1 = (10 - 5.6) / 1\\,\\text{k}\\Omega = 4.4\\,\\text{mA}$.',
        en: '$I_1 = (10 - 5.6) / 1\\,\\text{k}\\Omega = 4.4\\,\\text{mA}$.',
      },
      do: { highlight: ['R1'] },
      check: { kind: 'measure', target: 'i:R1', expect: 0.0044, tol: { rel: 0.03 }, unit: 'A' },
    },
    {
      id: 'measure-i2',
      text: {
        ar: 'قس التيار $I_2$ المتفرع نحو الأرضي عبر المقاومة `R2`.',
        en: 'Measure the branch current $I_2$ flowing down to ground through `R2`.',
      },
      hints: {
        ar: '$I_2 = 5.6\\,\\text{V} / 2\\,\\text{k}\\Omega = 2.8\\,\\text{mA}$.',
        en: '$I_2 = 5.6\\,\\text{V} / 2\\,\\text{k}\\Omega = 2.8\\,\\text{mA}$.',
      },
      do: { highlight: ['R2'] },
      check: { kind: 'measure', target: 'i:R2', expect: 0.0028, tol: { rel: 0.03 }, unit: 'A' },
    },
    {
      id: 'measure-i3',
      text: {
        ar: 'قس التيار $I_3$ المارّ عبر `R3` وتحقّق من أنّ $I_1 = I_2 + I_3$ (قانون KCL).',
        en: 'Measure current $I_3$ through `R3` and verify $I_1 = I_2 + I_3$ (KCL).',
      },
      hints: {
        ar: '$I_3 = (5.6 - 4) / 1\\,\\text{k}\\Omega = 1.6\\,\\text{mA}$، ومجموع $2.8 + 1.6 = 4.4\\,\\text{mA}$.',
        en: '$I_3 = (5.6 - 4) / 1\\,\\text{k}\\Omega = 1.6\\,\\text{mA}$, and $2.8 + 1.6 = 4.4\\,\\text{mA}$.',
      },
      do: { highlight: ['R3'] },
      check: { kind: 'measure', target: 'i:R3', expect: 0.0016, tol: { rel: 0.03 }, unit: 'A' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما قيمة فرق الجهد عبر المقاومة $R_1$ ($V_{R1} = V_a - V_n$) للتحقّق من معادلة KVL للحلقة اليسرى؟',
        en: 'What is the voltage drop across $R_1$ ($V_{R1} = V_a - V_n$) in the left-hand KVL loop?',
      },
      answer: 4.4,
      tol: { rel: 0.02 },
      unit: 'V',
    },
    {
      q: {
        ar: 'ما المجموع الجبري للتيارات $I_1 - I_2 - I_3$ عند العقدة `vn` نظرياً؟',
        en: 'What is the theoretical algebraic sum $I_1 - I_2 - I_3$ at node `vn`?',
      },
      answer: 0,
      tol: { abs: 1e-5 },
      unit: 'A',
    },
  ],
};
