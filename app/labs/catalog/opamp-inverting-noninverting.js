import { buildCircuit } from './_builder.js';

export default {
  id: 'opamp-inverting-noninverting',
  course: { ar: 'الإلكترونيات ٢', en: 'Electronics II' },
  courseId: 'electronics2',
  level: 3,
  minutes: 45,
  title: {
    ar: 'مكبّر العمليات العاكس وغير العاكس',
    en: 'Op-Amp Inverting & Non-Inverting Amplifiers',
  },
  summary: {
    ar: 'تحليل دائرتي مكبّر العمليات العاكس وغير العاكس، والتحقّق من مفهوم الأرضي الافتراضي وحساب كسب الحلقة المغلقة.',
    en: 'Verify virtual ground, closed-loop voltage gain, and polarity in inverting and non-inverting op-amp configurations.',
  },
  objectives: {
    ar: [
      'التحقّق من خاصية الأرضي الافتراضي ($v_- \\approx v_+ = 0\\,\\text{V}$) في المكبّر العاكس.',
      'قياس كسب الحلقة المغلقة للمكبّر العاكس $A_v = -R_f / R_{\\text{in}} = -2.2$.',
      'قياس كسب الحلقة المغلقة للمكبّر غير العاكس $A_v = 1 + R_2 / R_1 = +3.2$.',
    ],
    en: [
      'Verify the virtual ground principle ($v_- \\approx v_+ = 0\\,\\text{V}$) in the inverting amplifier.',
      'Measure closed-loop inverting gain $A_v = -R_f / R_{\\text{in}} = -2.2$.',
      'Measure closed-loop non-inverting gain $A_v = 1 + R_2 / R_1 = +3.2$.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر دخل مرجعي 1 V', en: 'Reference Input 1 V' }, qty: 1 },
    { type: 'OPAMP', label: { ar: 'مضخّم عمليات (TL072 / Ideal)', en: 'Operational Amplifier' }, qty: 2 },
    { type: 'R', label: { ar: 'مقاومات 10 kΩ و 22 kΩ', en: 'Resistors 10 kΩ & 22 kΩ' }, qty: 4 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `مع التغذية الراجعة السالبة ومضخّم عمليات عالي الكسب المفتوح ($A_{OL} \\to \\infty$)، ينعدم فرق الجهد بين المدخلين ($v_+ \\approx v_-$) ولا يدخلهما تيار:

1. **المكبّر العاكس (Inverting):** المدخل غير العاكس مؤرّض، لذا تصبح العقدة العاكسة أرضياً افتراضياً ($v_- = 0\\,\\text{V}$):
$$A_{v,\\text{inv}} = \\frac{V_{\\text{out1}}}{V_{\\text{in}}} = -\\frac{R_f}{R_{\\text{in}}} = -\\frac{22\\,\\text{k}\\Omega}{10\\,\\text{k}\\Omega} = -2.2$$

2. **المكبّر غير العاكس (Non-Inverting):** يدخل الجهد إلى المدخل غير العاكس فتتبعه العقدة العاكسة ($v_- = V_{\\text{in}}$):
$$A_{v,\\text{non}} = \\frac{V_{\\text{out2}}}{V_{\\text{in}}} = 1 + \\frac{R_2}{R_1} = 1 + \\frac{22\\,\\text{k}\\Omega}{10\\,\\text{k}\\Omega} = +3.2$$`,
    en: `With negative feedback and a high open-loop gain op-amp ($A_{OL} \\to \\infty$), the differential input drives toward zero ($v_+ \\approx v_-$) with zero input bias current:

1. **Inverting Amplifier:** With $v_+$ grounded, the inverting node acts as a **virtual ground** ($v_- = 0\\,\\text{V}$):
$$A_{v,\\text{inv}} = \\frac{V_{\\text{out1}}}{V_{\\text{in}}} = -\\frac{R_f}{R_{\\text{in}}} = -\\frac{22\\,\\text{k}\\Omega}{10\\,\\text{k}\\Omega} = -2.2$$

2. **Non-Inverting Amplifier:** Input enters $v_+$ and feedback forces $v_- = V_{\\text{in}}$:
$$A_{v,\\text{non}} = \\frac{V_{\\text{out2}}}{V_{\\text{in}}} = 1 + \\frac{R_2}{R_1} = 1 + \\frac{22\\,\\text{k}\\Omega}{10\\,\\text{k}\\Omega} = +3.2$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مكبّر العمليات العاكس وغير العاكس', en: 'Inverting & Non-Inverting Op-Amps' },
    tags: ['electronics2', 'opamp', 'amplifier'],
    parts: [
      { id: 'V1', type: 'VDC', x: 3, y: 10, params: { V: 1 } },
      // Top: Inverting stage
      { id: 'Rin', type: 'R', x: 9, y: 6, params: { R: 10000 } },
      { id: 'OA1', type: 'OPAMP', x: 16, y: 5, params: { model: 'ideal', vpos: 15, vneg: -15 } },
      { id: 'Rf', type: 'R', x: 16, y: 1, params: { R: 22000 } },
      // Bottom: Non-inverting stage
      { id: 'OA2', type: 'OPAMP', x: 16, y: 14, params: { model: 'ideal', vpos: 15, vneg: -15 } },
      { id: 'R1', type: 'R', x: 10, y: 18, rot: 90, params: { R: 10000 } },
      { id: 'R2', type: 'R', x: 16, y: 18, params: { R: 22000 } },
      { id: 'GND1', type: 'GND', x: 3, y: 21 },
      { id: 'GND2', type: 'GND', x: 11, y: 4 },
    ],
    connect: [
      ['V1.p', 'Rin.a', 6],
      ['Rin.b', 'OA1.inn'],
      ['OA1.inn', 'Rf.a', 1],
      ['Rf.b', 'OA1.out', 1],
      ['OA1.inp', 'GND2.g'],
      // Non-inverting
      ['Rin.a', [7, 13]],
      [[7, 13], 'OA2.inp'],
      ['OA2.inn', 'R1.a', 15],
      ['OA2.inn', 'R2.a', 18],
      ['R2.b', 'OA2.out', 18],
      ['V1.n', 'GND1.g'],
      ['R1.b', 'GND1.g', 21],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vsum', pin: 'OA1.inn' },
      { net: 'vout_inv', pin: 'OA1.out' },
      { net: 'vout_noninv', pin: 'OA2.out' },
    ],
    probes: [
      { id: 'P1', kind: 'dmm', target: { net: 'vout_inv' }, ui: {} },
    ],
    sim: { mode: 'realtime', speed: 1 },
  }),
  steps: [
    {
      id: 'measure-virtual-gnd',
      text: {
        ar: 'قس جهد العقدة العاكسة `vsum` للتحقّق من مبدأ الأرضي الافتراضي ($v_- \\approx 0\\,\\text{V}$).',
        en: 'Measure the inverting node voltage `vsum` to verify virtual ground ($v_- \\approx 0\\,\\text{V}$).',
      },
      hints: {
        ar: 'يجب أن يكون الجهد عند `vsum` مساوياً للصفر تقريباً ($< 1\\,\\text{mV}$).',
        en: 'The voltage at `vsum` should be nearly zero ($< 1\\,\\text{mV}$).',
      },
      do: { highlight: ['OA1', 'Rin', 'Rf'], open: { kind: 'dmm', target: { net: 'vsum' } } },
      check: { kind: 'measure', target: 'v:vsum', expect: 0, tol: { abs: 0.005 }, unit: 'V' },
    },
    {
      id: 'measure-vout-inv',
      text: {
        ar: 'قس جهد الخرج للمكبّر العاكس `vout_inv` عند دخل $V_{\\text{in}} = 1\\,\\text{V}$.',
        en: 'Measure the inverting amplifier output `vout_inv` with $V_{\\text{in}} = 1\\,\\text{V}$.',
      },
      hints: {
        ar: '$V_{\\text{out1}} = - (22\\,\\text{k}\\Omega / 10\\,\\text{k}\\Omega) \\times 1\\,\\text{V} = -2.2\\,\\text{V}$.',
        en: '$V_{\\text{out1}} = - (22\\,\\text{k}\\Omega / 10\\,\\text{k}\\Omega) \\times 1\\,\\text{V} = -2.2\\,\\text{V}$.',
      },
      do: { highlight: ['OA1', 'Rf'], open: { kind: 'dmm', target: { net: 'vout_inv' } } },
      check: { kind: 'measure', target: 'v:vout_inv', expect: -2.2, tol: { rel: 0.03 }, unit: 'V' },
    },
    {
      id: 'measure-vout-noninv',
      text: {
        ar: 'قس جهد الخرج للمكبّر غير العاكس `vout_noninv` وقارنه مع القانون $1 + R_2/R_1$.',
        en: 'Measure the non-inverting amplifier output `vout_noninv` and verify $1 + R_2/R_1$.',
      },
      hints: {
        ar: '$V_{\\text{out2}} = (1 + 2.2) \\times 1\\,\\text{V} = +3.2\\,\\text{V}$.',
        en: '$V_{\\text{out2}} = (1 + 2.2) \\times 1\\,\\text{V} = +3.2\\,\\text{V}$.',
      },
      do: { highlight: ['OA2', 'R1', 'R2'], open: { kind: 'dmm', target: { net: 'vout_noninv' } } },
      check: { kind: 'measure', target: 'v:vout_noninv', expect: 3.2, tol: { rel: 0.03 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما مقاومة الدخل المنظورة من المصدر $V_1$ نحو مرحلة المكبّر العاكس وحدها؟',
        en: 'What is the input resistance seen by $V_1$ looking into the inverting amplifier stage alone?',
      },
      answer: 10000,
      tol: { rel: 0.02 },
      unit: 'Ω',
    },
    {
      q: {
        ar: 'إذا أردنا كسباً غير عاكس يساوي $+1$ (تابع للجهد Voltage Follower) بوضع $R_2 = 0\\,\\Omega$، فكم يكون $V_{\\text{out2}}$ عند $V_{\\text{in}} = 1\\,\\text{V}$؟',
        en: 'If $R_2 = 0\\,\\Omega$ (unity-gain voltage follower), what is $V_{\\text{out2}}$ for $V_{\\text{in}} = 1\\,\\text{V}$?',
      },
      answer: 1.0,
      tol: { rel: 0.02 },
      unit: 'V',
    },
  ],
};
