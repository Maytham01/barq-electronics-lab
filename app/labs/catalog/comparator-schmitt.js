import { buildCircuit } from './_builder.js';

export default {
  id: 'comparator-schmitt',
  course: { ar: 'الإلكترونيات ٢', en: 'Electronics II' },
  courseId: 'electronics2',
  level: 3,
  minutes: 40,
  title: {
    ar: 'المقارن ومقداح شميت (Schmitt Trigger)',
    en: 'Op-Amp Comparator & Schmitt Trigger Hysteresis',
  },
  summary: {
    ar: 'دراسة التغذية الراجعة الموجبة في مقداح شميت العاكس لإنشاء عتبتَي تبديل علويّة وسفليّة ومناعة ضد الضجيج.',
    en: 'Use positive feedback in an inverting Schmitt trigger to establish upper/lower hysteresis thresholds and reject input noise.',
  },
  objectives: {
    ar: [
      'حساب عتبتي التبديل العليا $V_{\\text{UTP}}$ والدنيا $V_{\\text{LTP}}$ من مقسّم التغذية الراجعة الموجبة.',
      'قياس عرض نافذة الهسترة $V_H = V_{\\text{UTP}} - V_{\\text{LTP}}$.',
      'تحويل موجة جيبية بطيئة إلى موجة مربعة حادّة الحواف.',
    ],
    en: [
      'Calculate upper and lower trigger thresholds $V_{\\text{UTP}}$ and $V_{\\text{LTP}}$ from positive feedback.',
      'Determine the hysteresis window width $V_H = V_{\\text{UTP}} - V_{\\text{LTP}}$.',
      'Convert a sinusoidal input into a crisp square wave output.',
    ],
  },
  equipment: [
    { type: 'VSIN', label: { ar: 'مصدر جيبي 8 Vp, 100 Hz', en: 'Sine Source 8 Vp, 100 Hz' }, qty: 1 },
    { type: 'OPAMP', label: { ar: 'مضخّم عمليات (±12 V)', en: 'Op-Amp (±12 V rails)' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومات 10 kΩ و 20 kΩ', en: 'Resistors 10 kΩ & 20 kΩ' }, qty: 2 },
    { type: 'SCOPE', label: { ar: 'راسم إشارة', en: 'Oscilloscope' }, qty: 1 },
  ],
  theory: {
    ar: `يستخدم **مقداح شميت العاكس** تغذية راجعة موجبة من الخرج $V_{\\text{out}} \\in \\{+12\\,\\text{V}, -12\\,\\text{V}\\}$ إلى المدخل غير العاكس عبر مقسّم الجهد $(R_1 = 10\\,\\text{k}\\Omega, R_2 = 20\\,\\text{k}\\Omega)$:
$$\\beta = \\frac{R_1}{R_1 + R_2} = \\frac{10}{10 + 20} = \\frac{1}{3}$$

وبذلك تنقسم عتبتا التبديل إلى:
$$V_{\\text{UTP}} = +\\beta V_{\\text{sat}} = +4\\,\\text{V}, \\qquad V_{\\text{LTP}} = -\\beta V_{\\text{sat}} = -4\\,\\text{V}$$
ويبلغ عرض **نافذة الهسترة**:
$$V_H = V_{\\text{UTP}} - V_{\\text{LTP}} = 8\\,\\text{V}$$`,
    en: `An **inverting Schmitt trigger** applies positive feedback from the saturated output $V_{\\text{out}} \\in \\{+12\\,\\text{V}, -12\\,\\text{V}\\}$ to $v_+$ through divider $(R_1 = 10\\,\\text{k}\\Omega, R_2 = 20\\,\\text{k}\\Omega)$:
$$\\beta = \\frac{R_1}{R_1 + R_2} = \\frac{10}{10 + 20} = \\frac{1}{3}$$

This creates two distinct switching thresholds:
$$V_{\\text{UTP}} = +\\beta V_{\\text{sat}} = +4\\,\\text{V}, \\qquad V_{\\text{LTP}} = -\\beta V_{\\text{sat}} = -4\\,\\text{V}$$
yielding a **hysteresis width** of:
$$V_H = V_{\\text{UTP}} - V_{\\text{LTP}} = 8\\,\\text{V}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مقداح شميت', en: 'Schmitt Trigger' },
    tags: ['electronics2', 'opamp', 'schmitt'],
    parts: [
      { id: 'V1', type: 'VSIN', x: 4, y: 10, params: { VO: 0, VA: 8, f: 100 } },
      { id: 'OA1', type: 'OPAMP', x: 14, y: 8, params: { model: 'ideal', vpos: 12, vneg: -12 } },
      { id: 'R1', type: 'R', x: 10, y: 14, rot: 90, params: { R: 10000 } },
      { id: 'R2', type: 'R', x: 15, y: 14, params: { R: 20000 } },
      { id: 'GND1', type: 'GND', x: 4, y: 18 },
    ],
    connect: [
      ['V1.p', 'OA1.inn', 9],
      ['OA1.inp', 'R1.a', 7],
      ['R1.a', 'R2.a', 14],
      ['R2.b', 'OA1.out', 14],
      ['V1.n', 'GND1.g'],
      ['R1.b', 'GND1.g', 18],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vth', pin: 'OA1.inp' },
      { net: 'vout', pin: 'OA1.out' },
    ],
    probes: [
      { id: 'P1', kind: 'scope', target: { net: 'vout' }, ui: {} },
    ],
    sim: { mode: 'tran', tstop: 0.03, tstep: 2e-5 },
  }),
  steps: [
    {
      id: 'calc-vutp',
      text: {
        ar: 'احسب جهد العتبة العليا $V_{\\text{UTP}}$ (عندما يكون الخرج $+12\\,\\text{V}$).',
        en: 'Calculate the upper trigger point $V_{\\text{UTP}}$ (when $V_{\\text{out}} = +12\\,\\text{V}$).',
      },
      hints: {
        ar: '$V_{\\text{UTP}} = 12 \\times \\frac{10}{10 + 20} = +4\\,\\text{V}$.',
        en: '$V_{\\text{UTP}} = 12 \\times \\frac{10}{10 + 20} = +4\\,\\text{V}$.',
      },
      do: { highlight: ['R1', 'R2'] },
      check: { kind: 'answer', target: 'vutp', expect: 4.0, tol: { abs: 0.1 }, unit: 'V' },
    },
    {
      id: 'measure-vth-pp',
      text: {
        ar: 'افتح راسم الإشارة على عقدة العتبة `vth` وقس عرض الهسترة الكلي $V_H = V_{\\text{th,pp}}$.',
        en: 'Open the oscilloscope on threshold node `vth` and measure the hysteresis span $V_H = V_{\\text{th,pp}}$.',
      },
      hints: {
        ar: 'تتبدّل العتبة بين $+4\\,\\text{V}$ و $-4\\,\\text{V}$ فيكون المدى $8\\,\\text{V}_{\\text{pp}}$.',
        en: 'The threshold jumps between $+4\\,\\text{V}$ and $-4\\,\\text{V}$, giving $8\\,\\text{V}_{\\text{pp}}$.',
      },
      do: { highlight: ['OA1', 'R1', 'R2'], open: { kind: 'scope', target: { net: 'vth' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vth', metric: 'vpp', tStart: 0.005 }, expect: 8.0, tol: { abs: 0.5 }, unit: 'V' },
    },
    {
      id: 'measure-vout-pp',
      text: {
        ar: 'قس السعة من القمّة إلى القمّة لموجة الخرج المربعة `vout` ($V_{\\text{out,pp}}$).',
        en: 'Measure the peak-to-peak amplitude of the square output `vout` ($V_{\\text{out,pp}}$).',
      },
      hints: {
        ar: 'يتأرجح الخرج بين $+12\\,\\text{V}$ و $-12\\,\\text{V}$ أي $24\\,\\text{V}_{\\text{pp}}$.',
        en: 'The output swings between $+12\\,\\text{V}$ and $-12\\,\\text{V}$, giving $24\\,\\text{V}_{\\text{pp}}$.',
      },
      do: { highlight: ['OA1'], open: { kind: 'scope', target: { net: 'vout' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vout', metric: 'vpp', tStart: 0.005 }, expect: 24.0, tol: { abs: 1.0 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما تردد الموجة المربعة الخارجة `vout` بالهرتز؟',
        en: 'What is the frequency of the square wave output `vout` in Hz?',
      },
      answer: 100,
      tol: { rel: 0.05 },
      unit: 'Hz',
    },
    {
      q: {
        ar: 'لو خفضنا سعة الدخل الجيبي $V_A$ إلى $3\\,\\text{V}$ ($< V_{\\text{UTP}}$)، فكم مرة سيتبدّل الخرج (أدخل `0` لانعدام التبديل)؟',
        en: 'If the input sine amplitude $V_A$ is reduced to $3\\,\\text{V}$ ($< V_{\\text{UTP}}$), how many output transitions occur per cycle?',
      },
      answer: 0,
      tol: { abs: 0.01 },
      unit: '',
    },
  ],
};
