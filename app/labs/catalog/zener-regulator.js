import { buildCircuit } from './_builder.js';

export default {
  id: 'zener-regulator',
  course: { ar: 'الإلكترونيات ١', en: 'Electronics I' },
  courseId: 'electronics1',
  level: 2,
  minutes: 40,
  title: {
    ar: 'منظّم الجهد بثنائي زينر (Zener Regulator)',
    en: 'Zener Diode Voltage Regulator',
  },
  summary: {
    ar: 'تصميم وتحليل دائرة تنظيم جهد مستمر عند 5.1 V باستخدام ثنائي زينر 1N4733A وحساب تيارات السلسلة والحمل.',
    en: 'Analyze a 5.1 V shunt voltage regulator using a 1N4733A Zener diode and compute series, load, and Zener currents.',
  },
  objectives: {
    ar: [
      'فهم تشغيل ثنائي زينر في منطقة الانهيار العكسي (توصيل الكاثود بالقطب الموجب).',
      'قياس الجهد المنظّم عبر الحمل $V_L \\approx V_Z = 5.1\\,\\text{V}$.',
      'حساب تيار المقاومة التسلسلية وتيار الحمل وتيار زينر والقدرة المبددة فيه.',
    ],
    en: [
      'Operate a Zener diode in reverse breakdown (cathode to positive supply).',
      'Measure the regulated load voltage $V_L \\approx V_Z = 5.1\\,\\text{V}$.',
      'Compute series current $I_S$, load current $I_L$, Zener current $I_Z$, and Zener power dissipation.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر دخل غير منظّم 12 V', en: 'Unregulated DC Input 12 V' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة تحديد 220 Ω ومقاومة حمل 1 kΩ', en: 'Resistors 220 Ω & 1 kΩ' }, qty: 2 },
    { type: 'ZD', label: { ar: 'ثنائي زينر 1N4733A (5.1 V)', en: 'Zener Diode 1N4733A (5.1 V)' }, qty: 1 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `يعمل **ثنائي زينر** في الانحياز العكسي (الكاثود متصل بالعقدة الموجبة والأنود بالأرضي) ليحافظ على جهد ثابت تقريباً $V_Z = 5.1\\,\\text{V}$ عبر الحمل $R_L$:
$$I_S = \\frac{V_{\\text{in}} - V_Z}{R_s} = \\frac{12 - 5.1}{220\\,\\Omega} \\approx 31.36\\,\\text{mA}$$

يتفرّع هذا التيار إلى الحمل وزينر وفقاً لقانون KCL:
$$I_L = \\frac{V_Z}{R_L} = \\frac{5.1\\,\\text{V}}{1\\,\\text{k}\\Omega} = 5.1\\,\\text{mA}, \\qquad I_Z = I_S - I_L \\approx 26.26\\,\\text{mA}$$`,
    en: `A **Zener diode** is reverse-biased (cathode to the positive rail, anode to ground) to clamp the load voltage near $V_Z = 5.1\\,\\text{V}$:
$$I_S = \\frac{V_{\\text{in}} - V_Z}{R_s} = \\frac{12 - 5.1}{220\\,\\Omega} \\approx 31.36\\,\\text{mA}$$

By KCL, this supply current splits between the load and the Zener diode:
$$I_L = \\frac{V_Z}{R_L} = \\frac{5.1\\,\\text{V}}{1\\,\\text{k}\\Omega} = 5.1\\,\\text{mA}, \\qquad I_Z = I_S - I_L \\approx 26.26\\,\\text{mA}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'منظم الجهد بزينر', en: 'Zener Voltage Regulator' },
    tags: ['electronics1', 'zener', 'regulator'],
    parts: [
      { id: 'V1', type: 'VDC', x: 4, y: 8, params: { V: 12 } },
      { id: 'Rs', type: 'R', x: 10, y: 4, params: { R: 220 } },
      // ZD rotated 270 so k (originally +2,0) points UP (0,-2) and a (originally -2,0) points DOWN (0,+2)
      { id: 'ZD1', type: 'ZD', x: 15, y: 8, rot: 270, params: { model: '1N4733A' } },
      { id: 'RL', type: 'R', x: 21, y: 8, rot: 90, params: { R: 1000 } },
      { id: 'GND1', type: 'GND', x: 15, y: 12 },
    ],
    connect: [
      ['V1.p', 'Rs.a', 4],
      ['Rs.b', 'ZD1.k', 4],
      ['ZD1.k', 'RL.a', 4],
      ['V1.n', 'GND1.g', 12],
      ['ZD1.a', 'GND1.g'],
      ['RL.b', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vreg', pin: 'ZD1.k' },
    ],
    probes: [
      { id: 'P1', kind: 'dmm', target: { net: 'vreg' }, ui: {} },
    ],
    sim: { mode: 'realtime', speed: 1 },
  }),
  steps: [
    {
      id: 'measure-vreg',
      text: {
        ar: 'قس الجهد المنظّم عبر الحمل $V_L$ عند العقدة `vreg`.',
        en: 'Measure the regulated output voltage $V_L$ at node `vreg`.',
      },
      hints: {
        ar: 'ثنائي زينر `1N4733A` يثبّت الجهد عند حوالي $5.1\\,\\text{V}$.',
        en: 'The `1N4733A` Zener regulates near $5.1\\,\\text{V}$.',
      },
      do: { highlight: ['ZD1', 'RL'], open: { kind: 'dmm', target: { net: 'vreg' } } },
      check: { kind: 'measure', target: 'v:vreg', expect: 5.1, tol: { abs: 0.25 }, unit: 'V' },
    },
    {
      id: 'measure-is',
      text: {
        ar: 'قس التيار الكلي $I_S$ المارّ في المقاومة التسلسلية `Rs`.',
        en: 'Measure the total supply current $I_S$ flowing through series resistor `Rs`.',
      },
      hints: {
        ar: '$I_S = (12 - 5.1) / 220 \\approx 31.4\\,\\text{mA}$.',
        en: '$I_S = (12 - 5.1) / 220 \\approx 31.4\\,\\text{mA}$.',
      },
      do: { highlight: ['Rs'] },
      check: { kind: 'measure', target: 'i:Rs', expect: 0.0314, tol: { rel: 0.08 }, unit: 'A' },
    },
    {
      id: 'measure-il',
      text: {
        ar: 'قس تيار الحمل $I_L$ المارّ في `RL`.',
        en: 'Measure the load current $I_L$ through `RL`.',
      },
      hints: {
        ar: '$I_L = 5.1\\,\\text{V} / 1\\,\\text{k}\\Omega = 5.1\\,\\text{mA}$.',
        en: '$I_L = 5.1\\,\\text{V} / 1\\,\\text{k}\\Omega = 5.1\\,\\text{mA}$.',
      },
      do: { highlight: ['RL'] },
      check: { kind: 'analyze', target: 'i:RL', expect: 0.0051, tol: { rel: 0.06 }, unit: 'A' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما قيمة تيار زينر $I_Z = I_S - I_L$؟',
        en: 'What is the Zener diode current $I_Z = I_S - I_L$?',
      },
      answer: 0.0263,
      tol: { rel: 0.1 },
      unit: 'A',
    },
    {
      q: {
        ar: 'ما أقل قيمة لمقاومة الحمل $R_{L,\\min}$ يستطيع المنظّم عندها الحفاظ على التنظيم قبل انقطاع زينر ($I_Z \\approx 0$) عند $V_{\\text{in}} = 12\\,\\text{V}$؟',
        en: 'What is the minimum load resistance $R_{L,\\min}$ before the Zener drops out of regulation ($I_Z \\approx 0$) at $V_{\\text{in}} = 12\\,\\text{V}$?',
      },
      answer: 162.6,
      tol: { rel: 0.08 },
      unit: 'Ω',
    },
  ],
};
