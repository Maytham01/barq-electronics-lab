import { buildCircuit } from './_builder.js';

export default {
  id: 'opamp-integrator',
  course: { ar: 'الإلكترونيات ٢', en: 'Electronics II' },
  courseId: 'electronics2',
  level: 3,
  minutes: 45,
  title: {
    ar: 'دائرة المكامل بمضخّم العمليات',
    en: 'Op-Amp Active Integrator Circuit',
  },
  summary: {
    ar: 'تحويل الموجة المربّعة إلى موجة مثلثية باستخدام مكامل RC فعّال وحساب ميل التكامل $-V_{\\text{in}}/(R_1 C_1)$.',
    en: 'Convert a bipolar square wave into a linear triangle wave using an active op-amp integrator and verify output amplitude.',
  },
  objectives: {
    ar: [
      'فهم العلاقة التفاضلية والتكاملية للمكامل العاكس $v_{\\text{out}}(t) = -\\frac{1}{RC}\\int v_{\\text{in}}\\,dt$.',
      'تفسير دور مقاومة التغذية الراجعة $R_f$ في منع تشبّع الانحراف المستمر (DC drift).',
      'قياس سعة الموجة المثلثية الخارجة $V_{\\text{pp}}$ ومقارنتها بالنظرية.',
    ],
    en: [
      'Apply the inverting integrator law $v_{\\text{out}}(t) = -\\frac{1}{RC}\\int v_{\\text{in}}\\,dt$.',
      'Understand why feedback resistor $R_f$ prevents DC offset saturation.',
      'Measure the peak-to-peak amplitude $V_{\\text{pp}}$ and frequency of the resulting triangle wave.',
    ],
  },
  equipment: [
    { type: 'VPULSE', label: { ar: 'مولّد موجة مربعة ±1 V, 1 kHz', en: 'Square Wave ±1 V, 1 kHz' }, qty: 1 },
    { type: 'OPAMP', label: { ar: 'مضخّم عمليات', en: 'Op-Amp' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة 10 kΩ ومقاومة تثبيت 1 MΩ', en: 'Resistors 10 kΩ & 1 MΩ' }, qty: 2 },
    { type: 'C', label: { ar: 'مكثّف تكامل 100 nF', en: 'Integrating Capacitor 100 nF' }, qty: 1 },
    { type: 'SCOPE', label: { ar: 'راسم إشارة', en: 'Oscilloscope' }, qty: 1 },
  ],
  theory: {
    ar: `عند وضع مكثّف $C_1 = 100\\,\\text{nF}$ في مسار التغذية الراجعة السالبة مع مقاومة دخل $R_1 = 10\\,\\text{k}\\Omega$، يصبح تيار المكثّف مساوياً لتيار الدخل:
$$i_C = \\frac{v_{\\text{in}}}{R_1} = -C_1 \\frac{dv_{\\text{out}}}{dt} \\implies v_{\\text{out}}(t) = -\\frac{1}{R_1 C_1} \\int v_{\\text{in}}(t)\\,dt$$

لإشارة دخل مربّعة متماثلة ($\\pm 1\\,\\text{V}$ بتردد $1\\,\\text{kHz}$، أي نصف دورة $\\Delta t = 0.5\\,\\text{ms}$)، يتغيّر الخرج خطياً بمقدار:
$$\\Delta V_{\\text{pp}} = \\frac{V_{\\text{in}}}{R_1 C_1} \\Delta t = \\frac{1\\,\\text{V}}{10\\,\\text{k}\\Omega \\times 100\\,\\text{nF}} \\times 0.5\\,\\text{ms} = 0.5\\,\\text{V}_{\\text{pp}}$$`,
    en: `Placing capacitor $C_1 = 100\\,\\text{nF}$ in negative feedback with input resistor $R_1 = 10\\,\\text{k}\\Omega$ forces capacitor current to equal input current:
$$i_C = \\frac{v_{\\text{in}}}{R_1} = -C_1 \\frac{dv_{\\text{out}}}{dt} \\implies v_{\\text{out}}(t) = -\\frac{1}{R_1 C_1} \\int v_{\\text{in}}(t)\\,dt$$

For a symmetrical $\\pm 1\\,\\text{V}$, $1\\,\\text{kHz}$ square wave (half-period $\\Delta t = 0.5\\,\\text{ms}$), the output ramps linearly into a triangle wave of amplitude:
$$V_{\\text{pp}} = \\frac{V_{\\text{in}}}{R_1 C_1} \\Delta t = \\frac{1\\,\\text{V}}{10\\,\\text{k}\\Omega \\times 100\\,\\text{nF}} \\times 0.5\\,\\text{ms} = 0.5\\,\\text{V}_{\\text{pp}}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مكامل مضخّم العمليات', en: 'Op-Amp Integrator' },
    tags: ['electronics2', 'opamp', 'integrator'],
    parts: [
      { id: 'V1', type: 'VPULSE', x: 4, y: 8, params: { V1: -1, V2: 1, TD: 0, TR: 1e-6, TF: 1e-6, PW: 5e-4, PER: 1e-3 } },
      { id: 'R1', type: 'R', x: 10, y: 6, params: { R: 10000 } },
      { id: 'OA1', type: 'OPAMP', x: 18, y: 5, params: { model: 'ideal', vpos: 15, vneg: -15 } },
      { id: 'C1', type: 'C', x: 18, y: 1, params: { C: 100e-9, ic: 0.25 } },
      { id: 'Rf', type: 'R', x: 18, y: -2, params: { R: 1e6 } },
      { id: 'GND1', type: 'GND', x: 4, y: 12 },
    ],
    connect: [
      ['V1.p', 'R1.a', 6],
      ['R1.b', 'OA1.inn'],
      [[13, 6], 'C1.a', 1],
      ['C1.b', 'OA1.out', 1],
      ['C1.a', 'Rf.a', -2],
      ['Rf.b', 'C1.b', -2],
      ['V1.n', 'GND1.g'],
      ['OA1.inp', [14, 4]],
      [[14, 4], 'GND1.g', 12],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vsum', pin: 'OA1.inn' },
      { net: 'vout', pin: 'OA1.out' },
    ],
    probes: [
      { id: 'P1', kind: 'scope', target: { net: 'vout' }, ui: {} },
    ],
    sim: { mode: 'tran', tstop: 0.005, tstep: 5e-6, uic: true },
  }),
  steps: [
    {
      id: 'calc-rc',
      text: {
        ar: 'احسب الثابت الزمني للمكامل $\\tau = R_1 C_1$ بالثواني (أو ملي ثانية مثل `1m`).',
        en: 'Compute the integrator time constant $\\tau = R_1 C_1$ (e.g. `1m` or `0.001`).',
      },
      hints: {
        ar: '$10\\,\\text{k}\\Omega \\times 100\\,\\text{nF} = 1\\,\\text{ms}$.',
        en: '$10\\,\\text{k}\\Omega \\times 100\\,\\text{nF} = 1\\,\\text{ms}$.',
      },
      do: { highlight: ['R1', 'C1'] },
      check: { kind: 'answer', target: 'tau', expect: 0.001, tol: { rel: 0.02 }, unit: 's' },
    },
    {
      id: 'measure-vout-pp',
      text: {
        ar: 'افتح راسم الإشارة على الخرج المثلثي `vout` وقس السعة من القمّة إلى القمّة $V_{\\text{pp}}$ في حالة الاستقرار ($t \\ge 2\\,\\text{ms}$).',
        en: 'Open the oscilloscope on the triangle output `vout` and measure peak-to-peak amplitude $V_{\\text{pp}}$ ($t \\ge 2\\,\\text{ms}$).',
      },
      hints: {
        ar: '$V_{\\text{pp}} = (1\\,\\text{V} / 1\\,\\text{ms}) \\times 0.5\\,\\text{ms} = 0.5\\,\\text{V}_{\\text{pp}}$.',
        en: '$V_{\\text{pp}} = (1\\,\\text{V} / 1\\,\\text{ms}) \\times 0.5\\,\\text{ms} = 0.5\\,\\text{V}_{\\text{pp}}$.',
      },
      do: { highlight: ['OA1', 'C1'], open: { kind: 'scope', target: { net: 'vout' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vout', metric: 'vpp', tStart: 0.002 }, expect: 0.5, tol: { rel: 0.08 }, unit: 'V' },
    },
    {
      id: 'measure-freq',
      text: {
        ar: 'قس تردد الموجة المثلثية الخارجة `vout`.',
        en: 'Measure the frequency of the output triangle wave `vout`.',
      },
      hints: {
        ar: 'يحفظ المكامل تردد إشارة الدخل وهو $1\\,\\text{kHz}$.',
        en: 'Integration preserves the fundamental input frequency of $1\\,\\text{kHz}$.',
      },
      do: { highlight: ['OA1'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vout', metric: 'freq', tStart: 0.001 }, expect: 1000, tol: { rel: 0.05 }, unit: 'Hz' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما قيمة معدل تغيّر خرج المكامل $|dv_{\\text{out}}/dt|$ (بالفولت في الثانية) خلال كل نصف دورة؟',
        en: 'What is the output slew rate magnitude $|dv_{\\text{out}}/dt|$ in V/s during each half-cycle?',
      },
      answer: 1000,
      tol: { rel: 0.05 },
      unit: 'V/s',
    },
    {
      q: {
        ar: 'ما تردد الزاوية السفلي $f_c = \\frac{1}{2\\pi R_f C_1}$ الذي تعمل فوقه الدائرة كمكامل مثالي؟',
        en: 'Above what corner frequency $f_c = \\frac{1}{2\\pi R_f C_1}$ does the circuit behave as an integrator?',
      },
      answer: 1.59,
      tol: { abs: 0.1 },
      unit: 'Hz',
    },
  ],
};
