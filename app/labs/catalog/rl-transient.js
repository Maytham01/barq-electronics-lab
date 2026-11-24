import { buildCircuit } from './_builder.js';

export default {
  id: 'rl-transient',
  course: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
  courseId: 'circuits1',
  level: 2,
  minutes: 40,
  title: {
    ar: 'الاستجابة العابرة لدائرة RL',
    en: 'RL Transient Step Response',
  },
  summary: {
    ar: 'دراسة نمو التيار في الملف الحثّي وقياس الثابت الزمني $\\tau = L/R$ عبر مقاومة استشعار مؤرضة.',
    en: 'Observe inductor current buildup and measure the time constant $\\tau = L/R$ using a ground-referenced sense resistor.',
  },
  objectives: {
    ar: [
      'حساب الثابت الزمني لدائرة الحثّ والمقاومة $\\tau = L / R$.',
      'رصد جهد المقاومة المتناسب مع التيار $v_R(t) = i_L(t) \\cdot R$.',
      'التحقّق من استمرارية تيار الملف ومن سلوك جهده لحظة التبديل.',
    ],
    en: [
      'Determine the inductive time constant $\\tau = L / R$.',
      'Observe the resistor voltage $v_R(t) = i_L(t) \\cdot R$ proportional to inductor current.',
      'Verify inductor current continuity and transient voltage decay.',
    ],
  },
  equipment: [
    { type: 'VPULSE', label: { ar: 'مولّد نبضات (0–10 V)', en: 'Pulse Source (0–10 V)' }, qty: 1 },
    { type: 'L', label: { ar: 'ملف حثّي 10 mH', en: 'Inductor 10 mH' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة 100 Ω', en: 'Resistor 100 Ω' }, qty: 1 },
    { type: 'SCOPE', label: { ar: 'راسم إشارة', en: 'Oscilloscope' }, qty: 1 },
  ],
  theory: {
    ar: `في دائرة $RL$ متوالية ($L = 10\\,\\text{mH}$ و $R = 100\\,\\Omega$) عند تطبيق خطوة جهد $V_s = 10\\,\\text{V}$، لا يمكن لتيار الملف أن يتغيّر لحظياً، بل ينمو أسّياً:
$$i_L(t) = \\frac{V_s}{R}\\left(1 - e^{-t/\\tau}\\right), \\qquad \\tau = \\frac{L}{R} = \\frac{10\\,\\text{mH}}{100\\,\\Omega} = 0.1\\,\\text{ms}$$

بقياس الجهد على المقاومة المؤرضة $v_R(t) = R \\cdot i_L(t) = 10(1 - e^{-t/\\tau})$ نحصل مباشرة على شكل موجة التيار، بينما يتناقص جهد الملف:
$$v_L(t) = V_s e^{-t/\\tau}$$`,
    en: `In a series $RL$ circuit ($L = 10\\,\\text{mH}$, $R = 100\\,\\Omega$) excited by a step $V_s = 10\\,\\text{V}$, the inductor current cannot jump instantaneously and rises exponentially:
$$i_L(t) = \\frac{V_s}{R}\\left(1 - e^{-t/\\tau}\\right), \\qquad \\tau = \\frac{L}{R} = \\frac{10\\,\\text{mH}}{100\\,\\Omega} = 0.1\\,\\text{ms}$$

Measuring the ground-referenced resistor voltage $v_R(t) = R \\cdot i_L(t) = 10(1 - e^{-t/\\tau})$ directly images the current waveform, while the inductor voltage decays as:
$$v_L(t) = V_s e^{-t/\\tau}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'الاستجابة العابرة RL', en: 'RL Step Response' },
    tags: ['circuits1', 'rl', 'transient'],
    parts: [
      { id: 'V1', type: 'VPULSE', x: 4, y: 8, params: { V1: 0, V2: 10, TD: 0, TR: 1e-6, TF: 1e-6, PW: 0.005, PER: 0.01 } },
      { id: 'L1', type: 'L', x: 10, y: 4, params: { L: 0.01, ic: 0, Rs: 0 } },
      { id: 'R1', type: 'R', x: 16, y: 8, rot: 90, params: { R: 100 } },
      { id: 'GND1', type: 'GND', x: 4, y: 12 },
    ],
    connect: [
      ['V1.p', 'L1.a', 4],
      ['L1.b', 'R1.a', 4],
      ['V1.n', 'GND1.g'],
      ['R1.b', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vr', pin: 'R1.a' },
    ],
    probes: [
      { id: 'P1', kind: 'scope', target: { net: 'vr' }, ui: {} },
    ],
    sim: { mode: 'tran', tstop: 0.001, tstep: 2e-6 },
  }),
  steps: [
    {
      id: 'calc-tau',
      text: {
        ar: 'احسب الثابت الزمني النظري $\\tau = L_1 / R_1$ (مثال: `0.1m` أو `100u`).',
        en: 'Compute the theoretical time constant $\\tau = L_1 / R_1$ (e.g. `0.1m` or `100u`).',
      },
      hints: {
        ar: '$\\tau = 10\\times 10^{-3} / 100 = 100\\,\\mu\\text{s} = 0.1\\,\\text{ms}$.',
        en: '$\\tau = 10\\times 10^{-3} / 100 = 100\\,\\mu\\text{s} = 0.1\\,\\text{ms}$.',
      },
      do: { highlight: ['L1', 'R1'] },
      check: { kind: 'answer', target: 'tau', expect: 1e-4, tol: { rel: 0.02 }, unit: 's' },
    },
    {
      id: 'measure-vr-tau',
      text: {
        ar: 'قس الجهد $v_R(\\tau)$ عبر `R1` عند اللحظة $t = 0.1\\,\\text{ms}$ على راسم الإشارة.',
        en: 'Measure $v_R(\\tau)$ across `R1` at $t = 0.1\\,\\text{ms}$ using the oscilloscope.',
      },
      hints: {
        ar: '$v_R(\\tau) = 10 \\times 0.6321 = 6.32\\,\\text{V}$.',
        en: '$v_R(\\tau) = 10 \\times 0.6321 = 6.32\\,\\text{V}$.',
      },
      do: { highlight: ['R1'], open: { kind: 'scope', target: { net: 'vr' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vr', metric: 'at_t', t: 1e-4 }, expect: 6.3212, tol: { rel: 0.05 }, unit: 'V' },
    },
    {
      id: 'measure-tau',
      text: {
        ar: 'تحقّق من قيمة $\\tau$ المستخرجة من موجة `vr` عند نسبة $63.2\\%$.',
        en: 'Verify the extracted time constant $\\tau$ from the `vr` waveform at $63.2\\%$.',
      },
      hints: {
        ar: 'يجب أن يكون الزمن المقاس قريباً من $100\\,\\mu\\text{s}$.',
        en: 'The measured time constant should be near $100\\,\\mu\\text{s}$.',
      },
      do: { highlight: ['L1'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vr', metric: 'tau', stepTarget: 10.0 }, expect: 1e-4, tol: { rel: 0.06 }, unit: 's' },
    },
    {
      id: 'measure-iss',
      text: {
        ar: 'قس التيار المستقر $I_{\\text{ss}}$ في الدائرة بعد $t \\ge 5\\tau$ (عند $t = 0.8\\,\\text{ms}$).',
        en: 'Measure the steady-state current $I_{\\text{ss}}$ after $t \\ge 5\\tau$ (at $t = 0.8\\,\\text{ms}$).',
      },
      hints: {
        ar: 'عند الاستقرار يتصرّف الملف كقَصْر مثالي: $I_{\\text{ss}} = 10\\,\\text{V} / 100\\,\\Omega = 100\\,\\text{mA}$.',
        en: 'In DC steady state the inductor acts as a short: $I_{\\text{ss}} = 10\\,\\text{V} / 100\\,\\Omega = 100\\,\\text{mA}$.',
      },
      do: { highlight: ['L1', 'R1'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'i', part: 'R1', metric: 'at_t', t: 8e-4 }, expect: 0.1, tol: { rel: 0.03 }, unit: 'A' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'كم تبلغ الطاقة المغناطيسية المخزونة في الملف $E = \\frac{1}{2} L I_{\\text{ss}}^2$ عند الاستقرار؟',
        en: 'What magnetic energy $E = \\frac{1}{2} L I_{\\text{ss}}^2$ is stored in the inductor at steady state?',
      },
      answer: 5e-5,
      tol: { rel: 0.03 },
      unit: 'J',
    },
    {
      q: {
        ar: 'ما جهد الملف $v_L$ لحظة تطبيق الخطوة $t = 0^+$؟',
        en: 'What is the inductor voltage $v_L$ immediately at $t = 0^+$?',
      },
      answer: 10,
      tol: { rel: 0.02 },
      unit: 'V',
    },
  ],
};
