import { buildCircuit } from './_builder.js';

export default {
  id: 'timer-555-astable',
  course: { ar: 'الإلكترونيات ٢', en: 'Electronics II' },
  courseId: 'electronics2',
  level: 3,
  minutes: 50,
  title: {
    ar: 'المؤقّت 555 كمذبذب غير مستقر (Astable)',
    en: '555 Timer Astable Multivibrator',
  },
  summary: {
    ar: 'بناء مذبذب نبضات مربعة بالمؤقّت 555 وحساب تردد التذبذب ودورة التشغيل (Duty Cycle) ورصد شحن المكثّف بين ثُلثي وثلث التغذية.',
    en: 'Build a free-running 555 astable oscillator, verify oscillation frequency and duty cycle, and observe $1/3$–$2/3\\,V_{CC}$ thresholds.',
  },
  objectives: {
    ar: [
      'قياس تردد الخرج $f = \\frac{1.44}{(R_A + 2 R_B) C_1}$ في نمط المذبذب غير المستقر.',
      'قياس دورة التشغيل $D = \\frac{R_A + R_B}{R_A + 2 R_B} \\times 100\\%$.',
      'التحقّق من تأرجح جهد المكثّف `vc` بين $\\frac{1}{3}V_{CC}$ و $\\frac{2}{3}V_{CC}$.',
    ],
    en: [
      'Measure output frequency $f = \\frac{1.44}{(R_A + 2 R_B) C_1}$ in astable mode.',
      'Measure duty cycle $D = \\frac{R_A + R_B}{R_A + 2 R_B} \\times 100\\%$.',
      'Verify the capacitor ramp oscillates between $\\frac{1}{3}V_{CC}$ and $\\frac{2}{3}V_{CC}$.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر تغذية 5 V', en: 'DC Supply 5 V' }, qty: 1 },
    { type: 'TIMER555', label: { ar: 'دارة مؤقّت 555', en: '555 Timer IC' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومات RA = 1 kΩ و RB = 2 kΩ', en: 'Resistors RA = 1 kΩ, RB = 2 kΩ' }, qty: 2 },
    { type: 'C', label: { ar: 'مكثّف توقيت 100 nF ومكثّف 10 nF', en: 'Caps 100 nF & 10 nF' }, qty: 2 },
    { type: 'SCOPE', label: { ar: 'راسم إشارة', en: 'Oscilloscope' }, qty: 1 },
  ],
  theory: {
    ar: `في نمط **التشغيل غير المستقر (Astable)** يشحن المكثّف $C_1$ عبر $(R_A + R_B)$ حتى $\\frac{2}{3}V_{CC}$ ثم يفرّغ عبر $R_B$ إلى طرف التفريغ \`dis\` حتى $\\frac{1}{3}V_{CC}$:
$$T_{\\text{high}} = \\ln(2)(R_A + R_B)C_1, \\qquad T_{\\text{low}} = \\ln(2) R_B C_1$$

للقيم $R_A = 1\\,\\text{k}\\Omega$، $R_B = 2\\,\\text{k}\\Omega$، $C_1 = 100\\,\\text{nF}$:
$$f = \\frac{1}{\\ln(2)(R_A + 2 R_B)C_1} \\approx 2885\\,\\text{Hz}, \\qquad D = \\frac{R_A + R_B}{R_A + 2 R_B} = \\frac{3}{5} = 60\\%$$`,
    en: `In **astable mode**, timing capacitor $C_1$ charges through $(R_A + R_B)$ up to $\\frac{2}{3}V_{CC}$ and discharges through $R_B$ into pin \`dis\` down to $\\frac{1}{3}V_{CC}$:
$$T_{\\text{high}} = \\ln(2)(R_A + R_B)C_1, \\qquad T_{\\text{low}} = \\ln(2) R_B C_1$$

With $R_A = 1\\,\\text{k}\\Omega$, $R_B = 2\\,\\text{k}\\Omega$, $C_1 = 100\\,\\text{nF}$:
$$f = \\frac{1}{\\ln(2)(R_A + 2 R_B)C_1} \\approx 2885\\,\\text{Hz}, \\qquad D = \\frac{R_A + R_B}{R_A + 2 R_B} = \\frac{3}{5} = 60\\%$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مذبذب 555 غير مستقر', en: '555 Astable Oscillator' },
    tags: ['electronics2', '555', 'oscillator'],
    parts: [
      { id: 'VCC1', type: 'VDC', x: 4, y: 8, params: { V: 5 } },
      { id: 'RA', type: 'R', x: 10, y: 4, rot: 90, params: { R: 1000 } },
      { id: 'RB', type: 'R', x: 10, y: 9, rot: 90, params: { R: 2000 } },
      { id: 'C1', type: 'C', x: 10, y: 15, rot: 90, params: { C: 100e-9, ic: 0 } },
      { id: 'U1', type: 'TIMER555', x: 18, y: 9, params: {} },
      { id: 'C2', type: 'C', x: 24, y: 13, rot: 90, params: { C: 10e-9 } },
      { id: 'GND1', type: 'GND', x: 10, y: 19 },
    ],
    connect: [
      ['VCC1.p', 'RA.a', 1],
      ['VCC1.p', 'U1.vcc', 1],
      ['U1.reset', 'U1.vcc'],
      ['RA.b', 'RB.a'],
      ['RB.a', [13, 7]],
      [[13, 7], [13, 3]],
      [[13, 3], 'U1.dis'],
      ['RB.b', 'C1.a'],
      ['C1.a', [14, 13]],
      [[14, 13], 'U1.thr', 9],
      ['U1.thr', 'U1.trig'],
      ['U1.ctrl', 'C2.a'],
      ['VCC1.n', 'GND1.g', 19],
      ['C1.b', 'GND1.g'],
      ['U1.gnd', 'GND1.g', 19],
      ['C2.b', 'GND1.g', 19],
    ],
    labels: [
      { net: 'vcc', pin: 'VCC1.p' },
      { net: 'vc', pin: 'C1.a' },
      { net: 'vout', pin: 'U1.out' },
    ],
    probes: [
      { id: 'P1', kind: 'scope', target: { net: 'vout' }, ui: {} },
      { id: 'P2', kind: 'scope', target: { net: 'vc' }, ui: {} },
    ],
    sim: { mode: 'tran', tstop: 0.004, tstep: 2e-6 },
  }),
  steps: [
    {
      id: 'measure-freq',
      text: {
        ar: 'افتح راسم الإشارة على خرج المؤقّت `vout` وقس تردد التذبذب $f$ في حالة الاستقرار ($t \\ge 1\\,\\text{ms}$).',
        en: 'Open the oscilloscope on `vout` and measure the oscillation frequency $f$ ($t \\ge 1\\,\\text{ms}$).',
      },
      hints: {
        ar: '$f = 1.4427 / ((1\\,\\text{k} + 4\\,\\text{k}) \\times 100\\,\\text{nF}) \\approx 2.885\\,\\text{kHz}$.',
        en: '$f = 1.4427 / ((1\\,\\text{k} + 4\\,\\text{k}) \\times 100\\,\\text{nF}) \\approx 2.885\\,\\text{kHz}$.',
      },
      do: { highlight: ['U1', 'RA', 'RB', 'C1'], open: { kind: 'scope', target: { net: 'vout' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vout', metric: 'freq', tStart: 0.001 }, expect: 2885.4, tol: { rel: 0.06 }, unit: 'Hz' },
    },
    {
      id: 'measure-duty',
      text: {
        ar: 'قس دورة التشغيل (Duty Cycle) لإشارة الخرج `vout` بالنسبة المئوية (%).',
        en: 'Measure the output duty cycle (%) at `vout`.',
      },
      hints: {
        ar: '$D = (1\\,\\text{k} + 2\\,\\text{k}) / (1\\,\\text{k} + 4\\,\\text{k}) = 60\\%$.',
        en: '$D = (1\\,\\text{k} + 2\\,\\text{k}) / (1\\,\\text{k} + 4\\,\\text{k}) = 60\\%$.',
      },
      do: { highlight: ['RA', 'RB'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vout', metric: 'dutyPct', tStart: 0.001 }, expect: 60, tol: { abs: 4 }, unit: '%' },
    },
    {
      id: 'measure-vc-max',
      text: {
        ar: 'قس العتبة العليا لجهد المكثّف `vc` ($\\frac{2}{3}V_{CC}$).',
        en: 'Measure the upper capacitor threshold at `vc` ($\\frac{2}{3}V_{CC}$).',
      },
      hints: {
        ar: '$\\frac{2}{3} \\times 5\\,\\text{V} = 3.33\\,\\text{V}$.',
        en: '$\\frac{2}{3} \\times 5\\,\\text{V} = 3.33\\,\\text{V}$.',
      },
      do: { highlight: ['C1'], open: { kind: 'scope', target: { net: 'vc' } } },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vc', metric: 'vmax', tStart: 0.001 }, expect: 3.333, tol: { abs: 0.2 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما قيمة العتبة الدنيا لجهد المكثّف `vc` ($\\frac{1}{3}V_{CC}$)؟',
        en: 'What is the lower capacitor threshold voltage ($\\frac{1}{3}V_{CC}$)?',
      },
      answer: 1.667,
      tol: { abs: 0.1 },
      unit: 'V',
    },
    {
      q: {
        ar: 'ما الزمن الدوري الكلي $T = 1/f$ للمذبذب بالميكروثانية (أو بالثواني مثل `346.6u`)؟',
        en: 'What is the total oscillation period $T = 1/f$ (e.g. `346.6u`)?',
      },
      answer: 3.466e-4,
      tol: { rel: 0.06 },
      unit: 's',
    },
  ],
};
