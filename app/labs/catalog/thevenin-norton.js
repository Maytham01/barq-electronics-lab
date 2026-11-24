import { buildCircuit } from './_builder.js';

export default {
  id: 'thevenin-norton',
  course: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
  courseId: 'circuits1',
  level: 2,
  minutes: 45,
  title: {
    ar: 'مبرهنتا ثيفنن ونورتن',
    en: 'Thevenin and Norton Equivalent Circuits',
  },
  summary: {
    ar: 'إيجاد جهد ثيفنن $V_{\\text{th}}$ ومقاومة ثيفنن $R_{\\text{th}}$ وتيار نورتن $I_N$ عملياً ومقارنة استجابة الحمل مع الدائرة المكافئة.',
    en: 'Determine Thevenin voltage $V_{\\text{th}}$, resistance $R_{\\text{th}}$, and Norton current $I_N$, and verify load equivalence.',
  },
  objectives: {
    ar: [
      'قياس جهد الدائرة المفتوحة $V_{\\text{th}} = V_{\\text{oc}}$ بين طرفي الحمل.',
      'حساب مقاومة ثيفنن $R_{\\text{th}}$ وتيار الدائرة القصيرة $I_N = V_{\\text{th}} / R_{\\text{th}}$.',
      'التحقّق من تطابق تيار الحمل وجهده عند توصيل مقاومة حمل $R_L$.',
    ],
    en: [
      'Measure the open-circuit voltage $V_{\\text{th}} = V_{\\text{oc}}$ at the load terminals.',
      'Determine Thevenin resistance $R_{\\text{th}}$ and Norton short-circuit current $I_N = V_{\\text{th}} / R_{\\text{th}}$.',
      'Verify identical load voltage and current with $R_L$ connected.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر جهد مستمر 12 V', en: 'DC Voltage Source 12 V' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومات 3 kΩ و 6 kΩ و 2 kΩ و 4 kΩ', en: 'Resistors 3 kΩ, 6 kΩ, 2 kΩ, 4 kΩ' }, qty: 4 },
    { type: 'SW', label: { ar: 'مفتاح وصل الحمل', en: 'Load Switch' }, qty: 1 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `تنصّ **مبرهنة ثيفنن** على أنّه يمكن استبدال أي شبكة خطية ذات طرفين بمصدر جهد مثالي $V_{\\text{th}}$ على التوالي مع مقاومة $R_{\\text{th}}$.
في الدائرة المعطاة ($V_1 = 12\\,\\text{V}$، $R_1 = 3\\,\\text{k}\\Omega$، $R_2 = 6\\,\\text{k}\\Omega$، $R_3 = 2\\,\\text{k}\\Omega$):
$$V_{\\text{th}} = V_{\\text{oc}} = 12 \\cdot \\frac{6\\,\\text{k}\\Omega}{3\\,\\text{k}\\Omega + 6\\,\\text{k}\\Omega} = 8\\,\\text{V}$$
$$R_{\\text{th}} = (R_1 \\parallel R_2) + R_3 = \\frac{3 \\times 6}{3 + 6} + 2 = 4\\,\\text{k}\\Omega$$

وبحسب **مبرهنة نورتن**:
$$I_N = \\frac{V_{\\text{th}}}{R_{\\text{th}}} = \\frac{8\\,\\text{V}}{4\\,\\text{k}\\Omega} = 2\\,\\text{mA}$$

عند غلق المفتاح وتوصيل الحمل $R_L = 4\\,\\text{k}\\Omega$:
$$V_L = V_{\\text{th}} \\frac{R_L}{R_{\\text{th}} + R_L} = 4\\,\\text{V}, \\qquad I_L = 1\\,\\text{mA}$$`,
    en: `**Thevenin’s Theorem** states that any linear two-terminal network can be replaced by an independent voltage source $V_{\\text{th}}$ in series with a resistance $R_{\\text{th}}$.
For the given network ($V_1 = 12\\,\\text{V}$, $R_1 = 3\\,\\text{k}\\Omega$, $R_2 = 6\\,\\text{k}\\Omega$, $R_3 = 2\\,\\text{k}\\Omega$):
$$V_{\\text{th}} = V_{\\text{oc}} = 12 \\cdot \\frac{6\\,\\text{k}\\Omega}{3\\,\\text{k}\\Omega + 6\\,\\text{k}\\Omega} = 8\\,\\text{V}$$
$$R_{\\text{th}} = (R_1 \\parallel R_2) + R_3 = \\frac{3 \\times 6}{3 + 6} + 2 = 4\\,\\text{k}\\Omega$$

By **Norton’s Theorem**, the equivalent current source is:
$$I_N = \\frac{V_{\\text{th}}}{R_{\\text{th}}} = \\frac{8\\,\\text{V}}{4\\,\\text{k}\\Omega} = 2\\,\\text{mA}$$

When the switch closes across $R_L = 4\\,\\text{k}\\Omega$:
$$V_L = V_{\\text{th}} \\frac{R_L}{R_{\\text{th}} + R_L} = 4\\,\\text{V}, \\qquad I_L = 1\\,\\text{mA}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مكافئ ثيفنن ونورتن', en: 'Thevenin & Norton Equivalent' },
    tags: ['circuits1', 'thevenin', 'norton'],
    parts: [
      { id: 'V1', type: 'VDC', x: 4, y: 8, params: { V: 12 } },
      { id: 'R1', type: 'R', x: 10, y: 4, params: { R: 3000 } },
      { id: 'R2', type: 'R', x: 14, y: 8, rot: 90, params: { R: 6000 } },
      { id: 'R3', type: 'R', x: 19, y: 4, params: { R: 2000 } },
      { id: 'SW1', type: 'SW', x: 24, y: 4, params: { closed: false } },
      { id: 'RL', type: 'R', x: 28, y: 8, rot: 90, params: { R: 4000 } },
      { id: 'GND1', type: 'GND', x: 14, y: 12 },
    ],
    connect: [
      ['V1.p', 'R1.a', 4],
      ['R1.b', 'R2.a', 4],
      ['R2.a', 'R3.a', 4],
      ['R3.b', 'SW1.a'],
      ['SW1.b', 'RL.a', 4],
      ['V1.n', 'GND1.g', 12],
      ['R2.b', 'GND1.g'],
      ['RL.b', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vth_port', pin: 'R3.b' },
      { net: 'vload', pin: 'RL.a' },
    ],
    sim: { mode: 'realtime', speed: 1 },
  }),
  steps: [
    {
      id: 'measure-vth',
      text: {
        ar: 'تأكّد من أن المفتاح `SW1` مفتوح (دائرة مفتوحة)، ثم قس جهد ثيفنن $V_{\\text{th}}$ عند الطرف `vth_port`.',
        en: 'With switch `SW1` open (no load), measure the open-circuit Thevenin voltage $V_{\\text{th}}$ at `vth_port`.',
      },
      hints: {
        ar: 'لا يمر تيار في `R3` أثناء فتح المفتاح، لذا $V_{\\text{th}}$ يساوي الجهد على `R2` ($8\\,\\text{V}$).',
        en: 'No current flows through `R3` when open, so $V_{\\text{th}}$ equals the voltage across `R2` ($8\\,\\text{V}$).',
      },
      do: { highlight: ['SW1', 'R3'], set: { part: 'SW1', key: 'closed', value: false }, open: { kind: 'dmm', target: { net: 'vth_port' } } },
      check: { kind: 'measure', target: 'v:vth_port', expect: 8.0, tol: { rel: 0.02 }, unit: 'V' },
    },
    {
      id: 'calc-rth',
      text: {
        ar: 'احسب مقاومة ثيفنن $R_{\\text{th}}$ المنظورة من الطرف `vth_port` نحو المصادر بعد تصفير $V_1$.',
        en: 'Calculate the Thevenin resistance $R_{\\text{th}}$ looking into `vth_port` with $V_1$ shorted.',
      },
      hints: {
        ar: '$R_{\\text{th}} = (3\\,\\text{k}\\Omega \\parallel 6\\,\\text{k}\\Omega) + 2\\,\\text{k}\\Omega = 4\\,\\text{k}\\Omega$.',
        en: '$R_{\\text{th}} = (3\\,\\text{k}\\Omega \\parallel 6\\,\\text{k}\\Omega) + 2\\,\\text{k}\\Omega = 4\\,\\text{k}\\Omega$.',
      },
      do: { highlight: ['R1', 'R2', 'R3'] },
      check: { kind: 'answer', target: 'rth', expect: 4000, tol: { rel: 0.02 }, unit: 'Ω' },
    },
    {
      id: 'calc-in',
      text: {
        ar: 'احسب تيار نورتن المكافئ $I_N = V_{\\text{th}} / R_{\\text{th}}$.',
        en: 'Calculate the equivalent Norton current $I_N = V_{\\text{th}} / R_{\\text{th}}$.',
      },
      hints: {
        ar: '$I_N = 8\\,\\text{V} / 4\\,\\text{k}\\Omega = 2\\,\\text{mA}$.',
        en: '$I_N = 8\\,\\text{V} / 4\\,\\text{k}\\Omega = 2\\,\\text{mA}$.',
      },
      check: { kind: 'answer', target: 'inorton', expect: 0.002, tol: { rel: 0.02 }, unit: 'A' },
    },
    {
      id: 'close-load',
      text: {
        ar: 'أغلق المفتاح `SW1` لتوصيل مقاومة الحمل $R_L = 4\\,\\text{k}\\Omega$، وقس جهد الحمل $V_L$ عند `vload`.',
        en: 'Close switch `SW1` to connect load $R_L = 4\\,\\text{k}\\Omega$, and measure load voltage $V_L$ at `vload`.',
      },
      hints: {
        ar: 'بما أنّ $R_L = R_{\\text{th}} = 4\\,\\text{k}\\Omega$، فإنّ $V_L = V_{\\text{th}} / 2 = 4\\,\\text{V}$.',
        en: 'Because $R_L = R_{\\text{th}} = 4\\,\\text{k}\\Omega$, $V_L = V_{\\text{th}} / 2 = 4\\,\\text{V}$.',
      },
      do: { highlight: ['SW1', 'RL'], set: { part: 'SW1', key: 'closed', value: true } },
      check: { kind: 'answer', target: 'vload', expect: 4.0, tol: { rel: 0.03 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'كم يبلغ التيار المارّ في الحمل $I_L$ بعد غلق المفتاح `SW1`؟',
        en: 'What is the load current $I_L$ once switch `SW1` is closed?',
      },
      answer: 0.001,
      tol: { rel: 0.03 },
      unit: 'A',
    },
    {
      q: {
        ar: 'ما قيمة $R_L$ التي تحقق أعظم قدرة منقولة إلى الحمل من هذه الشبكة؟',
        en: 'What value of $R_L$ absorbs maximum power from this network?',
      },
      answer: 4000,
      tol: { rel: 0.02 },
      unit: 'Ω',
    },
  ],
};
