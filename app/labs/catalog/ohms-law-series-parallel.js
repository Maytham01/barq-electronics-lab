import { buildCircuit } from './_builder.js';

export default {
  id: 'ohms-law-series-parallel',
  course: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
  courseId: 'circuits1',
  level: 1,
  minutes: 35,
  title: {
    ar: 'قانون أوم والدوائر التوالي والتوازي',
    en: "Ohm's Law and Series–Parallel Circuits",
  },
  summary: {
    ar: 'التحقّق العملي من العلاقة الخطية بين الجهد والتيار والمقاومة وحساب المقاومة المكافئة في دوائر التوالي والتوازي.',
    en: 'Verify the linear V–I relationship and compute equivalent resistance in combined series–parallel networks.',
  },
  objectives: {
    ar: [
      'التحقّق من قانون أوم $V = I \\cdot R$ عملياً بواسطة مقياس الجهد والأميتر.',
      'حساب المقاومة المكافئة لفرع موصول على التوازي مع مقاومة على التوالي.',
      'مقارنة توزيع الجهد والتيار والقدرة المستهلكة مع القيم النظرية.',
    ],
    en: [
      'Verify Ohm’s law $V = I \\cdot R$ using voltmeter and ammeter measurements.',
      'Calculate the equivalent resistance of a series–parallel resistor network.',
      'Compare measured branch currents, node voltages, and dissipated power against theory.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر جهد مستمر (12 V)', en: 'DC Voltage Source (12 V)' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة 1 kΩ (توالي)', en: 'Resistor 1 kΩ (Series)' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة 2 kΩ (توازي)', en: 'Resistor 2 kΩ (Parallel)' }, qty: 2 },
    { type: 'AMMETER', label: { ar: 'أميتر رقمي', en: 'Digital Ammeter' }, qty: 1 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي (DMM)', en: 'Digital Multimeter (DMM)' }, qty: 1 },
  ],
  theory: {
    ar: `ينصّ **قانون أوم** على أنّ التيار المارّ في موصل خطّي يتناسب طردياً مع فرق الجهد بين طرفيه وعكسياً مع مقاومته:
$$I = \\frac{V}{R} \\quad \\text{و} \\quad P = V \\cdot I = I^2 R$$

في هذه الدائرة، تتصل المقاومتان $R_2$ و $R_3$ على **التوازي** وتكافئان:
$$R_{23} = \\frac{R_2 \\cdot R_3}{R_2 + R_3} = \\frac{2\\,\\text{k}\\Omega \\times 2\\,\\text{k}\\Omega}{2\\,\\text{k}\\Omega + 2\\,\\text{k}\\Omega} = 1\\,\\text{k}\\Omega$$

وتتصل $R_1$ على **التوالي** مع $R_{23}$ فتكون المقاومة الكلية للدائرة:
$$R_{\\text{eq}} = R_1 + R_{23} = 1\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega = 2\\,\\text{k}\\Omega$$`,
    en: `**Ohm’s Law** states that the current through an ideal linear resistor is directly proportional to the applied voltage and inversely proportional to its resistance:
$$I = \\frac{V}{R}, \\qquad P = V \\cdot I = I^2 R$$

In this circuit, $R_2$ and $R_3$ are connected in **parallel**, yielding an equivalent resistance:
$$R_{23} = \\frac{R_2 \\cdot R_3}{R_2 + R_3} = \\frac{2\\,\\text{k}\\Omega \\times 2\\,\\text{k}\\Omega}{2\\,\\text{k}\\Omega + 2\\,\\text{k}\\Omega} = 1\\,\\text{k}\\Omega$$

Resistor $R_1$ is in **series** with $R_{23}$, giving a total equivalent resistance of:
$$R_{\\text{eq}} = R_1 + R_{23} = 1\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega = 2\\,\\text{k}\\Omega$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'قانون أوم والدوائر المختلطة', en: "Ohm's Law Series-Parallel" },
    tags: ['circuits1', 'ohms-law'],
    parts: [
      { id: 'V1', type: 'VDC', x: 4, y: 8, params: { V: 12 } },
      { id: 'A1', type: 'AMMETER', x: 8, y: 4, params: {} },
      { id: 'R1', type: 'R', x: 14, y: 4, params: { R: 1000 } },
      { id: 'R2', type: 'R', x: 20, y: 8, rot: 90, params: { R: 2000 } },
      { id: 'R3', type: 'R', x: 26, y: 8, rot: 90, params: { R: 2000 } },
      { id: 'GND1', type: 'GND', x: 4, y: 12 },
    ],
    connect: [
      ['V1.p', 'A1.a', 4],
      ['A1.b', 'R1.a'],
      ['R1.b', 'R2.a', 4],
      ['R2.a', 'R3.a', 4],
      ['V1.n', 'GND1.g'],
      ['R2.b', 'GND1.g', 12],
      ['R3.b', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vn', pin: 'R2.a' },
    ],
    probes: [
      { id: 'P1', kind: 'dmm', target: { net: 'vn' }, ui: {} },
    ],
    sim: { mode: 'realtime', speed: 1 },
  }),
  steps: [
    {
      id: 'calc-req',
      text: {
        ar: 'احسب المقاومة المكافئة الكلية للدائرة $R_{\\text{eq}}$ بالأوم (علماً أن $R_1 = 1\\,\\text{k}\\Omega$ و $R_2 = R_3 = 2\\,\\text{k}\\Omega$).',
        en: 'Compute the total equivalent resistance $R_{\\text{eq}}$ seen by $V_1$ ($R_1 = 1\\,\\text{k}\\Omega$, $R_2 = R_3 = 2\\,\\text{k}\\Omega$).',
      },
      hints: {
        ar: 'اجمع التوازي $R_2 \\parallel R_3 = 1\\,\\text{k}\\Omega$ ثم أضف $R_1$ على التوالي.',
        en: 'Combine $R_2 \\parallel R_3 = 1\\,\\text{k}\\Omega$, then add $R_1$ in series.',
      },
      do: { highlight: ['R1', 'R2', 'R3'] },
      check: { kind: 'answer', target: 'req', expect: 2000, tol: { rel: 0.02 }, unit: 'Ω' },
    },
    {
      id: 'measure-itotal',
      text: {
        ar: 'قس التيار الكلي $I_{\\text{total}}$ المارّ في الأميتر `A1` (والمقاومة `R1`) عندما يكون جهد المصدر $V_1 = 12\\,\\text{V}$.',
        en: 'Measure the total circuit current $I_{\\text{total}}$ through ammeter `A1` (and `R1`) with $V_1 = 12\\,\\text{V}$.',
      },
      hints: {
        ar: '$I_{\\text{total}} = V_1 / R_{\\text{eq}} = 12 / 2000 = 6\\,\\text{mA}$.',
        en: '$I_{\\text{total}} = V_1 / R_{\\text{eq}} = 12 / 2000 = 6\\,\\text{mA}$.',
      },
      do: { highlight: ['A1', 'R1'], open: { kind: 'dmm', target: { part: 'A1' } } },
      check: { kind: 'measure', target: 'i:R1', expect: 0.006, tol: { rel: 0.03 }, unit: 'A' },
    },
    {
      id: 'measure-vn',
      text: {
        ar: 'قس فرق الجهد عند العقدة المشتركة `vn` (جهد الفرع المتوازي $R_2 \\parallel R_3$).',
        en: 'Measure the node voltage `vn` across the parallel combination $R_2 \\parallel R_3$.',
      },
      hints: {
        ar: 'بما أن $R_1 = R_{23} = 1\\,\\text{k}\\Omega$ فإن الجهد ينقسم بالتساوي: $6\\,\\text{V}$.',
        en: 'Since $R_1 = R_{23} = 1\\,\\text{k}\\Omega$, the 12 V supply splits equally to 6 V.',
      },
      do: { highlight: ['R2', 'R3'], open: { kind: 'dmm', target: { net: 'vn' } } },
      check: { kind: 'measure', target: 'v:vn', expect: 6.0, tol: { rel: 0.02 }, unit: 'V' },
    },
    {
      id: 'measure-ir2',
      text: {
        ar: 'قس أو احسب التيار المارّ في الفرع `R2` ($I_{R2}$).',
        en: 'Measure or determine the branch current through `R2` ($I_{R2}$).',
      },
      hints: {
        ar: '$I_{R2} = V_n / R_2 = 6\\,\\text{V} / 2\\,\\text{k}\\Omega = 3\\,\\text{mA}$.',
        en: '$I_{R2} = V_n / R_2 = 6\\,\\text{V} / 2\\,\\text{k}\\Omega = 3\\,\\text{mA}$.',
      },
      do: { highlight: ['R2'] },
      check: { kind: 'analyze', target: 'i:R2', expect: 0.003, tol: { rel: 0.03 }, unit: 'A' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما القدرة الحرارية المستهلكة في المقاومة $R_1$ بالواط (أو ملي واط) عند $V_1 = 12\\,\\text{V}$؟',
        en: 'What is the power dissipated in resistor $R_1$ at $V_1 = 12\\,\\text{V}$?',
      },
      answer: 0.036,
      tol: { rel: 0.03 },
      unit: 'W',
    },
    {
      q: {
        ar: 'إذا رُفع جهد المصدر $V_1$ إلى $18\\,\\text{V}$، فكم سيصبح التيار الكلي $I_{\\text{total}}$؟',
        en: 'If the source voltage $V_1$ is increased to $18\\,\\text{V}$, what is the new total current $I_{\\text{total}}$?',
      },
      answer: 0.009,
      tol: { rel: 0.03 },
      unit: 'A',
    },
  ],
};
