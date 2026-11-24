import { buildCircuit } from './_builder.js';

export default {
  id: 'rectifier-ripple',
  course: { ar: 'الإلكترونيات ١', en: 'Electronics I' },
  courseId: 'electronics1',
  level: 2,
  minutes: 45,
  title: {
    ar: 'المقوّم نصف الموجة والترشيح بمكثّف التموّج',
    en: 'Half-Wave Rectifier and Smoothing Capacitor Ripple',
  },
  summary: {
    ar: 'مقارنة خرج مقوّم نصف الموجة غير المرشّح مع خرج مرشّح المكثّف وحساب جهد التموّج $\\Delta V_r$ والجهد المستمر المتوسط.',
    en: 'Compare unfiltered half-wave rectification against capacitor-smoothed DC output and measure peak-to-peak ripple voltage.',
  },
  objectives: {
    ar: [
      'رصد إشارة مقوّم نصف الموجة على راسم الإشارة وقياس القيمة العظمى والمتوسطة.',
      'ملاحظة أثر إضافة مكثّف التنعيم $C_1$ في رفع الجهد المستمر وتقليل التموّج.',
      'التحقّق من علاقة التموّج التقريبية $\\Delta V_r \\approx \\frac{V_p}{f R_L C}$.',
    ],
    en: [
      'Observe the unfiltered half-wave rectified waveform and measure its peak and DC average.',
      'Measure how smoothing capacitor $C_1$ boosts average DC voltage and suppresses ripple.',
      'Verify the ripple approximation $\\Delta V_r \\approx \\frac{V_p}{f R_L C}$.',
    ],
  },
  equipment: [
    { type: 'VSIN', label: { ar: 'مصدر متناوب 10 Vp, 50 Hz', en: 'AC Sine Source 10 Vp, 50 Hz' }, qty: 1 },
    { type: 'D', label: { ar: 'ثنائي سيليكوني 1N4148', en: 'Silicon Diode 1N4148' }, qty: 2 },
    { type: 'R', label: { ar: 'مقاومة حمل 1 kΩ', en: 'Load Resistor 1 kΩ' }, qty: 2 },
    { type: 'C', label: { ar: 'مكثّف ترشيح 100 µF', en: 'Smoothing Capacitor 100 µF' }, qty: 1 },
    { type: 'SCOPE', label: { ar: 'راسم إشارة ثنائي القناة', en: 'Dual-Channel Oscilloscope' }, qty: 1 },
  ],
  theory: {
    ar: `يسمح الثنائي بمرور النصف الموجب فقط من موجة الدخل الجيبية $v_{\\text{in}}(t) = V_m \\sin(2\\pi f t)$ (حيث $V_m = 10\\,\\text{V}$ و $f = 50\\,\\text{Hz}$):
- **بدون مكثّف تنعيم:** تبلغ ذروة الخرج $V_p = V_m - V_D \\approx 9.3\\,\\text{V}$، ويكون المتوسط المستمر:
$$V_{\\text{DC}} \\approx \\frac{V_p}{\\pi} \\approx 2.95\\,\\text{V}$$

- **مع مكثّف تنعيم $C_1 = 100\\,\\mu\\text{F}$:** يشحن المكثّف عند القمّة ثم يفرّغ ببطء عبر $R_L = 1\\,\\text{k}\\Omega$ بثابت زمني $\\tau = R_L C_1 = 100\\,\\text{ms} \\gg T = 20\\,\\text{ms}$. يُعطى جهد التموّج من القمّة إلى القمّة تقريباً بـ:
$$\\Delta V_r \\approx \\frac{V_p}{f R_L C_1} \\approx 1.5\\text{–}1.8\\,\\text{V}$$`,
    en: `The diode conducts only during positive half-cycles of $v_{\\text{in}}(t) = V_m \\sin(2\\pi f t)$ ($V_m = 10\\,\\text{V}$, $f = 50\\,\\text{Hz}$):
- **Unfiltered half-wave:** Peak output is $V_p = V_m - V_D \\approx 9.3\\,\\text{V}$ and DC average is:
$$V_{\\text{DC}} \\approx \\frac{V_p}{\\pi} \\approx 2.95\\,\\text{V}$$

- **With smoothing capacitor $C_1 = 100\\,\\mu\\text{F}$:** The capacitor charges near the peak and decays slowly through $R_L = 1\\,\\text{k}\\Omega$ ($\\tau = 100\\,\\text{ms} \\gg T = 20\\,\\text{ms}$). The peak-to-peak ripple voltage is approximately:
$$\\Delta V_r \\approx \\frac{V_p}{f R_L C_1} \\approx 1.5\\text{–}1.8\\,\\text{V}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مقوّم نصف الموجة والتموّج', en: 'Half-Wave Rectifier & Ripple' },
    tags: ['electronics1', 'rectifier', 'ripple'],
    parts: [
      { id: 'V1', type: 'VSIN', x: 4, y: 8, params: { VO: 0, VA: 10, f: 50 } },
      // Branch 1: unfiltered half-wave
      { id: 'D1', type: 'D', x: 11, y: 4, params: { model: '1N4148' } },
      { id: 'R1', type: 'R', x: 16, y: 7, rot: 90, params: { R: 1000 } },
      // Branch 2: capacitor-filtered half-wave
      { id: 'D2', type: 'D', x: 11, y: 12, params: { model: '1N4148' } },
      { id: 'C1', type: 'C', x: 16, y: 15, rot: 90, params: { C: 100e-6, ic: 0 } },
      { id: 'R2', type: 'R', x: 21, y: 15, rot: 90, params: { R: 1000 } },
      { id: 'GND1', type: 'GND', x: 4, y: 18 },
    ],
    connect: [
      ['V1.p', 'D1.a', 4],
      ['V1.p', 'D2.a', 12],
      ['D1.k', 'R1.a', 4],
      ['D2.k', 'C1.a', 12],
      ['C1.a', 'R2.a', 12],
      ['V1.n', 'GND1.g'],
      ['R1.b', 'GND1.g', 18],
      ['C1.b', 'GND1.g', 18],
      ['R2.b', 'GND1.g', 18],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vhalf', pin: 'R1.a' },
      { net: 'vfilt', pin: 'R2.a' },
    ],
    probes: [
      { id: 'P1', kind: 'scope', target: { net: 'vhalf' }, ui: {} },
      { id: 'P2', kind: 'scope', target: { net: 'vfilt' }, ui: {} },
    ],
    sim: { mode: 'tran', tstop: 0.1, tstep: 1e-4 },
  }),
  steps: [
    {
      id: 'measure-vhalf-peak',
      text: {
        ar: 'قس جهد القمّة لخرج المقوّم غير المرشّح `vhalf` في حالة الاستقرار ($t \\ge 40\\,\\text{ms}$).',
        en: 'Measure the peak output voltage of the unfiltered rectifier `vhalf` in steady state ($t \\ge 40\\,\\text{ms}$).',
      },
      hints: {
        ar: '$V_p \\approx 10 - 0.7 = 9.3\\,\\text{V}$.',
        en: '$V_p \\approx 10 - 0.7 = 9.3\\,\\text{V}$.',
      },
      do: { highlight: ['D1', 'R1'], open: { kind: 'scope', target: { net: 'vhalf' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vhalf', metric: 'vmax', tStart: 0.04 }, expect: 9.3, tol: { abs: 0.3 }, unit: 'V' },
    },
    {
      id: 'measure-vhalf-avg',
      text: {
        ar: 'قس القيمة المتوسطة المستمرة $V_{\\text{DC}}$ للخرج غير المرشّح `vhalf`.',
        en: 'Measure the DC average voltage $V_{\\text{DC}}$ of the unfiltered output `vhalf`.',
      },
      hints: {
        ar: 'تقع القيمة المتوسطة بحدود $2.8\\text{–}3.0\\,\\text{V}$.',
        en: 'The average DC value is around $2.8\\text{–}3.0\\,\\text{V}$.',
      },
      do: { highlight: ['R1'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vhalf', metric: 'vavg', tStart: 0.04 }, expect: 2.85, tol: { abs: 0.3 }, unit: 'V' },
    },
    {
      id: 'measure-vfilt-avg',
      text: {
        ar: 'انتقل إلى الخرج المرشّح بمكثّف `vfilt` وقس القيمة المتوسطة المستمرة $V_{\\text{DC}}$ الجديدة ($t \\ge 40\\,\\text{ms}$).',
        en: 'Switch to the capacitor-smoothed output `vfilt` and measure the new DC average voltage ($t \\ge 40\\,\\text{ms}$).',
      },
      hints: {
        ar: 'يرفع المكثّف المتوسط المستمر إلى حوالي $8.3\\text{–}8.7\\,\\text{V}$.',
        en: 'The smoothing capacitor raises the DC average to roughly $8.3\\text{–}8.7\\,\\text{V}$.',
      },
      do: { highlight: ['D2', 'C1', 'R2'], open: { kind: 'scope', target: { net: 'vfilt' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vfilt', metric: 'vavg', tStart: 0.04 }, expect: 8.5, tol: { abs: 0.5 }, unit: 'V' },
    },
    {
      id: 'measure-ripple',
      text: {
        ar: 'قس جهد التموّج من القمّة إلى القمّة $\\Delta V_r$ على الخرج المرشّح `vfilt`.',
        en: 'Measure the peak-to-peak ripple voltage $\\Delta V_r$ on the filtered output `vfilt`.',
      },
      hints: {
        ar: '$\\Delta V_r$ في حدود $1.3\\text{–}1.7\\,\\text{V}$ تقريباً.',
        en: '$\\Delta V_r$ is approximately $1.3\\text{–}1.7\\,\\text{V}$.',
      },
      do: { highlight: ['C1'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vfilt', metric: 'ripple', tStart: 0.04 }, expect: 1.5, tol: { abs: 0.4 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'إذا استبدلنا بمقوّم نصف الموجة مقوّم **موجة كاملة** ($f_r = 2f = 100\\,\\text{Hz}$) مع نفس $C_1$ و $R_2$، فكم يصبح جهد التموّج التقريبي (نصف القيمة السابقة تقريباً)؟',
        en: 'If a **full-wave** rectifier ($f_r = 2f = 100\\,\\text{Hz}$) is used with the same $C_1$ and $R_2$, what is the approximate ripple voltage?',
      },
      answer: 0.8,
      tol: { abs: 0.25 },
      unit: 'V',
    },
    {
      q: {
        ar: 'لماذا ينخفض التموّج عند زيادة سعة المكثّف إلى $220\\,\\mu\\text{F}$؟ (أدخل نسبة التموّج الجديد إلى القديم تقريباً)',
        en: 'Approximately what factor does the ripple multiply by if $C_1$ increases from $100\\,\\mu\\text{F}$ to $200\\,\\mu\\text{F}$?',
      },
      answer: 0.5,
      tol: { rel: 0.1 },
      unit: '',
    },
  ],
};
