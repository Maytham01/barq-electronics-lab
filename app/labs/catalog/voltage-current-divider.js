import { buildCircuit } from './_builder.js';

export default {
  id: 'voltage-current-divider',
  course: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
  courseId: 'circuits1',
  level: 1,
  minutes: 35,
  title: {
    ar: 'مجزّئ الجهد ومجزّئ التيار',
    en: 'Voltage Divider and Current Divider',
  },
  summary: {
    ar: 'دراسة تقسيم الجهد في الدائرة المتوالية وتقسيم التيار في الأفرع المتوازية وتأثير التحميل.',
    en: 'Investigate series voltage division, parallel current division, and loading effects.',
  },
  objectives: {
    ar: [
      'استنتاج قانون مجزّئ الجهد $V_{\\text{out}} = V_{\\text{in}} \\frac{R_2}{R_1 + R_2}$ والتحقّق منه.',
      'استنتاج قانون مجزّئ التيار $I_3 = I_s \\frac{R_4}{R_3 + R_4}$ والتحقّق منه.',
      'قياس نسبة التوهين وتأثير تغيّر قيم المقاومات.',
    ],
    en: [
      'Verify the voltage divider formula $V_{\\text{out}} = V_{\\text{in}} \\frac{R_2}{R_1 + R_2}$.',
      'Verify the current divider formula $I_3 = I_s \\frac{R_4}{R_3 + R_4}$.',
      'Compare measured divider ratios against analytical predictions.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر جهد مستمر 15 V', en: 'DC Voltage Source 15 V' }, qty: 1 },
    { type: 'IDC', label: { ar: 'مصدر تيار مستمر 12 mA', en: 'DC Current Source 12 mA' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومات 2 kΩ، 3 kΩ، 6 kΩ', en: 'Resistors 2 kΩ, 3 kΩ, 6 kΩ' }, qty: 4 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `**مجزّئ الجهد:** عندما تمرّ نفس قيمة التيار في مقاومتين متواليتين $R_1$ و $R_2$:
$$V_{\\text{out}} = V_{\\text{in}} \\cdot \\frac{R_2}{R_1 + R_2}$$
وعند $V_{\\text{in}} = 15\\,\\text{V}$، $R_1 = 2\\,\\text{k}\\Omega$، $R_2 = 3\\,\\text{k}\\Omega$ نحصل على $V_{\\text{out}} = 9\\,\\text{V}$.

**مجزّئ التيار:** عندما يتفرّع تيار $I_s$ بين مقاومتين متوازيتين $R_3$ و $R_4$:
$$I_3 = I_s \\cdot \\frac{R_4}{R_3 + R_4}, \\qquad I_4 = I_s \\cdot \\frac{R_3}{R_3 + R_4}$$
المقاومة الأصغر تستقطب الجزء الأكبر من التيار.`,
    en: `**Voltage Divider:** For two series resistors $R_1$ and $R_2$ carrying the same current:
$$V_{\\text{out}} = V_{\\text{in}} \\cdot \\frac{R_2}{R_1 + R_2}$$
With $V_{\\text{in}} = 15\\,\\text{V}$, $R_1 = 2\\,\\text{k}\\Omega$, $R_2 = 3\\,\\text{k}\\Omega$, we obtain $V_{\\text{out}} = 9\\,\\text{V}$.

**Current Divider:** When source current $I_s$ splits between two parallel resistors $R_3$ and $R_4$:
$$I_3 = I_s \\cdot \\frac{R_4}{R_3 + R_4}, \\qquad I_4 = I_s \\cdot \\frac{R_3}{R_3 + R_4}$$
The smaller resistor carries the larger share of the current.`,
  },
  circuit: buildCircuit({
    title: { ar: 'مجزّئ الجهد والتيار', en: 'Voltage & Current Divider' },
    tags: ['circuits1', 'divider'],
    parts: [
      // Left: Voltage divider
      { id: 'V1', type: 'VDC', x: 4, y: 8, params: { V: 15 } },
      { id: 'R1', type: 'R', x: 10, y: 5, rot: 90, params: { R: 2000 } },
      { id: 'R2', type: 'R', x: 10, y: 11, rot: 90, params: { R: 3000 } },
      { id: 'GND1', type: 'GND', x: 4, y: 14 },
      // Right: Current divider (rot: 180 so current flows up out of n into R3/R4)
      { id: 'I1', type: 'IDC', x: 20, y: 8, rot: 180, params: { I: 0.012 } },
      { id: 'R3', type: 'R', x: 25, y: 8, rot: 90, params: { R: 3000 } },
      { id: 'R4', type: 'R', x: 30, y: 8, rot: 90, params: { R: 6000 } },
      { id: 'GND2', type: 'GND', x: 20, y: 14 },
    ],
    connect: [
      ['V1.p', 'R1.a', 2],
      ['R1.b', 'R2.a'],
      ['V1.n', 'GND1.g'],
      ['R2.b', 'GND1.g', 14],
      ['I1.n', 'R3.a', 4],
      ['R3.a', 'R4.a', 4],
      ['I1.p', 'GND2.g'],
      ['R3.b', 'GND2.g', 14],
      ['R4.b', 'GND2.g', 14],
    ],
    labels: [
      { net: 'vdiv', pin: 'R2.a' },
      { net: 'idiv_node', pin: 'R3.a' },
    ],
    sim: { mode: 'realtime', speed: 1 },
  }),
  steps: [
    {
      id: 'measure-vdiv',
      text: {
        ar: 'قس جهد الخرج لمجزّئ الجهد عند العقدة `vdiv` بين $R_1$ و $R_2$.',
        en: 'Measure the voltage divider output at node `vdiv` between $R_1$ and $R_2$.',
      },
      hints: {
        ar: '$V_{\\text{div}} = 15 \\times \\frac{3}{2 + 3} = 9\\,\\text{V}$.',
        en: '$V_{\\text{div}} = 15 \\times \\frac{3}{2 + 3} = 9\\,\\text{V}$.',
      },
      do: { highlight: ['R1', 'R2'], open: { kind: 'dmm', target: { net: 'vdiv' } } },
      check: { kind: 'measure', target: 'v:vdiv', expect: 9.0, tol: { rel: 0.02 }, unit: 'V' },
    },
    {
      id: 'measure-ir3',
      text: {
        ar: 'في دائرة مجزّئ التيار ($I_1 = 12\\,\\text{mA}$)، قس التيار $I_{R3}$ المارّ في `R3` ($3\\,\\text{k}\\Omega$).',
        en: 'In the current divider ($I_1 = 12\\,\\text{mA}$), measure current $I_{R3}$ through `R3` ($3\\,\\text{k}\\Omega$).',
      },
      hints: {
        ar: '$I_{R3} = 12\\,\\text{mA} \\times \\frac{6}{3 + 6} = 8\\,\\text{mA}$.',
        en: '$I_{R3} = 12\\,\\text{mA} \\times \\frac{6}{3 + 6} = 8\\,\\text{mA}$.',
      },
      do: { highlight: ['I1', 'R3', 'R4'] },
      check: { kind: 'measure', target: 'i:R3', expect: 0.008, tol: { rel: 0.03 }, unit: 'A' },
    },
    {
      id: 'measure-ir4',
      text: {
        ar: 'قس التيار $I_{R4}$ المارّ في المقاومة الأكبر `R4` ($6\\,\\text{k}\\Omega$).',
        en: 'Measure current $I_{R4}$ through the larger resistor `R4` ($6\\,\\text{k}\\Omega$).',
      },
      hints: {
        ar: '$I_{R4} = 12\\,\\text{mA} \\times \\frac{3}{3 + 6} = 4\\,\\text{mA}$.',
        en: '$I_{R4} = 12\\,\\text{mA} \\times \\frac{3}{3 + 6} = 4\\,\\text{mA}$.',
      },
      do: { highlight: ['R4'] },
      check: { kind: 'measure', target: 'i:R4', expect: 0.004, tol: { rel: 0.03 }, unit: 'A' },
    },
    {
      id: 'measure-idiv-node',
      text: {
        ar: 'قس الجهد عند العقدة المتوازية `idiv_node` للتحقّق من $V = I_s (R_3 \\parallel R_4)$.',
        en: 'Measure the voltage at parallel node `idiv_node` to verify $V = I_s (R_3 \\parallel R_4)$.',
      },
      hints: {
        ar: '$R_3 \\parallel R_4 = 2\\,\\text{k}\\Omega$, إذن $V = 12\\,\\text{mA} \\times 2\\,\\text{k}\\Omega = 24\\,\\text{V}$.',
        en: '$R_3 \\parallel R_4 = 2\\,\\text{k}\\Omega$, so $V = 12\\,\\text{mA} \\times 2\\,\\text{k}\\Omega = 24\\,\\text{V}$.',
      },
      do: { highlight: ['R3', 'R4'] },
      check: { kind: 'analyze', target: 'v:idiv_node', expect: 24.0, tol: { rel: 0.02 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'إذا أردنا خفض جهد مجزّئ الجهد إلى $5\\,\\text{V}$ مع بقاء $V_1 = 15\\,\\text{V}$ و $R_1 = 2\\,\\text{k}\\Omega$، فما قيمة $R_2$ المطلوبة؟',
        en: 'To obtain $5\\,\\text{V}$ from the voltage divider with $V_1 = 15\\,\\text{V}$ and $R_1 = 2\\,\\text{k}\\Omega$, what value of $R_2$ is required?',
      },
      answer: 1000,
      tol: { rel: 0.02 },
      unit: 'Ω',
    },
    {
      q: {
        ar: 'ما نسبة $I_{R3} / I_{R4}$ في مجزّئ التيار؟',
        en: 'What is the current ratio $I_{R3} / I_{R4}$ in the current divider?',
      },
      answer: 2,
      tol: { rel: 0.02 },
      unit: '',
    },
  ],
};
