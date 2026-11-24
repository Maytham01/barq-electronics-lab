import { buildCircuit } from './_builder.js';

export default {
  id: 'clippers-clampers',
  course: { ar: 'الإلكترونيات ١', en: 'Electronics I' },
  courseId: 'electronics1',
  level: 2,
  minutes: 45,
  title: {
    ar: 'دوائر القصّ والإزاحة (Clippers & Clampers)',
    en: 'Diode Clipper and Clamper Circuits',
  },
  summary: {
    ar: 'دراسة دوائر قصّ الموجات المنحازة لتحديد السعة ودوائر الإزاحة (استعادة المستمر) لإضافة إزاحة DC للموجة.',
    en: 'Investigate biased diode clipping (limiting) and DC clamping (restoration) waveforms.',
  },
  objectives: {
    ar: [
      'رصد أثر دائرة القصّ الموجب المنحازة عند $V_{\\text{bias}} + V_D \\approx 3.65\\,\\text{V}$.',
      'فهم عمل دائرة الإزاحة الموجبة (Positive Clamper) في رفع مستوى الموجة دون تشويه سعتها.',
      'قياس القيمتين العظمى والصغرى والمتوسطة لخرج دائرة الإزاحة.',
    ],
    en: [
      'Measure the upper clipping threshold $V_{\\text{bias}} + V_D \\approx 3.65\\,\\text{V}$ of a biased diode limiter.',
      'Understand how a positive clamper shifts the entire waveform DC level while preserving peak-to-peak amplitude.',
      'Measure minimum, maximum, and average voltages of the clamped waveform.',
    ],
  },
  equipment: [
    { type: 'VSIN', label: { ar: 'مصدر جيبي 8 Vp, 1 kHz', en: 'AC Sine Source 8 Vp, 1 kHz' }, qty: 1 },
    { type: 'VDC', label: { ar: 'مصدر انحياز 3 V', en: 'Bias Supply 3 V' }, qty: 1 },
    { type: 'D', label: { ar: 'ثنائي 1N4148', en: 'Diode 1N4148' }, qty: 2 },
    { type: 'R', label: { ar: 'مقاومات 1 kΩ و 100 kΩ', en: 'Resistors 1 kΩ & 100 kΩ' }, qty: 2 },
    { type: 'C', label: { ar: 'مكثّف 10 µF', en: 'Capacitor 10 µF' }, qty: 1 },
    { type: 'SCOPE', label: { ar: 'راسم إشارة', en: 'Oscilloscope' }, qty: 1 },
  ],
  theory: {
    ar: `**دائرة القصّ المنحازة (Biased Clipper):** عندما يتجاوز جهد الدخل القيمة $V_{\\text{bias}} + V_D \\approx 3 + 0.65 = 3.65\\,\\text{V}$، ينحاز الثنائي $D_1$ أمامياً ويثبّت الخرج \`vclip\` عند $3.65\\,\\text{V}$، بينما تمر أنصاف الموجة السالبة دون تغيير حتى $-8\\,\\text{V}$.

**دائرة الإزاحة الموجبة (Positive Clamper):** خلال النصف السالب من الدخل ($-8\\,\\text{V}$)، يوصل الثنائي $D_2$ ويشحن المكثّف $C_1$ حتى جهد $V_m - V_D \\approx 7.35\\,\\text{V}$. وبسبب كبر الثابت الزمني $R_2 C_1 = 1\\,\\text{s} \\gg T = 1\\,\\text{ms}$، تتأرجح الموجة بين:
$$v_{\\min} \\approx -0.65\\,\\text{V}, \\qquad v_{\\max} \\approx 2 V_m - V_D \\approx 15.35\\,\\text{V}$$`,
    en: `**Biased Positive Clipper:** Whenever $v_{\\text{in}} > V_{\\text{bias}} + V_D \\approx 3 + 0.65 = 3.65\\,\\text{V}$, diode $D_1$ conducts and limits \`vclip\` at $\\approx 3.65\\,\\text{V}$, while negative peaks pass unchanged to $-8\\,\\text{V}$.

**Positive Clamper:** During the negative peak ($-8\\,\\text{V}$), $D_2$ conducts and charges $C_1$ to $V_m - V_D \\approx 7.35\\,\\text{V}$. With $R_2 C_1 = 1\\,\\text{s} \\gg T = 1\\,\\text{ms}$, the output shifts upward so that:
$$v_{\\min} \\approx -0.65\\,\\text{V}, \\qquad v_{\\max} \\approx 2 V_m - V_D \\approx 15.35\\,\\text{V}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'دوائر القص والإزاحة', en: 'Clippers & Clampers' },
    tags: ['electronics1', 'clipper', 'clamper'],
    parts: [
      { id: 'V1', type: 'VSIN', x: 4, y: 8, params: { VO: 0, VA: 8, f: 1000 } },
      // Top branch: Biased positive clipper
      { id: 'R1', type: 'R', x: 10, y: 4, params: { R: 1000 } },
      { id: 'D1', type: 'D', x: 15, y: 6, rot: 90, params: { model: '1N4148' } },
      { id: 'Vbias', type: 'VDC', x: 15, y: 10, params: { V: 3 } },
      // Bottom branch: Positive clamper
      { id: 'C1', type: 'C', x: 10, y: 15, params: { C: 10e-6, ic: 0 } },
      { id: 'D2', type: 'D', x: 16, y: 18, rot: 270, params: { model: '1N4148' } },
      { id: 'R2', type: 'R', x: 21, y: 18, rot: 90, params: { R: 100000 } },
      { id: 'GND1', type: 'GND', x: 4, y: 22 },
    ],
    connect: [
      ['V1.p', 'R1.a', 4],
      ['V1.p', 'C1.a', 15],
      ['R1.b', 'D1.a', 4],
      ['D1.k', 'Vbias.p'],
      ['Vbias.n', 'GND1.g', 12],
      ['C1.b', 'D2.k', 15],
      ['D2.k', 'R2.a', 15],
      ['V1.n', 'GND1.g'],
      ['D2.a', 'GND1.g', 22],
      ['R2.b', 'GND1.g', 22],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vclip', pin: 'R1.b' },
      { net: 'vclamp', pin: 'C1.b' },
    ],
    probes: [
      { id: 'P1', kind: 'scope', target: { net: 'vclip' }, ui: {} },
      { id: 'P2', kind: 'scope', target: { net: 'vclamp' }, ui: {} },
    ],
    sim: { mode: 'tran', tstop: 0.01, tstep: 1e-5 },
  }),
  steps: [
    {
      id: 'measure-clip-max',
      text: {
        ar: 'افتح راسم الإشارة على خرج دائرة القصّ `vclip` وقس الحد الأقصى للجهد المقصوص ($V_{\\max}$).',
        en: 'Open the oscilloscope on the clipper output `vclip` and measure the positive clipped peak ($V_{\\max}$).',
      },
      hints: {
        ar: 'يُقصّ الجهد عند $V_{\\text{bias}} + V_D \\approx 3 + 0.68 = 3.68\\,\\text{V}$.',
        en: 'The output clips at $V_{\\text{bias}} + V_D \\approx 3 + 0.68 = 3.68\\,\\text{V}$.',
      },
      do: { highlight: ['R1', 'D1', 'Vbias'], open: { kind: 'scope', target: { net: 'vclip' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vclip', metric: 'vmax', tStart: 0.005 }, expect: 3.65, tol: { abs: 0.25 }, unit: 'V' },
    },
    {
      id: 'measure-clip-min',
      text: {
        ar: 'قس الحد الأدنى السالب لجهد الخرج `vclip` ($V_{\\min}$).',
        en: 'Measure the negative peak voltage $V_{\\min}$ at `vclip`.',
      },
      hints: {
        ar: 'في النصف السالب يكون الثنائي مطفأً، فيصل الخرج إلى $-8\\,\\text{V}$.',
        en: 'During negative half-cycles the diode is reverse-biased, so the output reaches $-8\\,\\text{V}$.',
      },
      do: { highlight: ['D1'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vclip', metric: 'vmin', tStart: 0.005 }, expect: -8.0, tol: { abs: 0.25 }, unit: 'V' },
    },
    {
      id: 'measure-clamp-min',
      text: {
        ar: 'انتقل إلى خرج دائرة الإزاحة `vclamp` في حالة الاستقرار ($t \\ge 5\\,\\text{ms}$) وقس أدنى جهد ($V_{\\min}$).',
        en: 'Inspect the clamper output `vclamp` in steady state ($t \\ge 5\\,\\text{ms}$) and measure its minimum voltage ($V_{\\min}$).',
      },
      hints: {
        ar: 'يثبّت الثنائي $D_2$ القاع عند حوالي $-0.65\\,\\text{V}$.',
        en: 'Diode $D_2$ clamps the negative valley near $-0.65\\,\\text{V}$.',
      },
      do: { highlight: ['C1', 'D2'], open: { kind: 'scope', target: { net: 'vclamp' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vclamp', metric: 'vmin', tStart: 0.005 }, expect: -0.65, tol: { abs: 0.25 }, unit: 'V' },
    },
    {
      id: 'measure-clamp-max',
      text: {
        ar: 'قس القمّة الموجبة للخرج المزاح `vclamp` ($V_{\\max}$).',
        en: 'Measure the shifted positive peak $V_{\\max}$ at `vclamp`.',
      },
      hints: {
        ar: '$V_{\\max} \\approx 2 V_m - V_D \\approx 16 - 0.65 = 15.35\\,\\text{V}$.',
        en: '$V_{\\max} \\approx 2 V_m - V_D \\approx 16 - 0.65 = 15.35\\,\\text{V}$.',
      },
      do: { highlight: ['C1', 'R2'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vclamp', metric: 'vmax', tStart: 0.005 }, expect: 15.35, tol: { abs: 0.5 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما السعة من القمّة إلى القمّة ($V_{\\text{pp}}$) لموجة الخرج `vclamp` بعد الإزاحة؟',
        en: 'What is the peak-to-peak amplitude ($V_{\\text{pp}}$) of the clamped waveform `vclamp`?',
      },
      answer: 16,
      tol: { abs: 0.5 },
      unit: 'V',
    },
    {
      q: {
        ar: 'ما الثابت الزمني لتفريغ المكثّف $R_2 C_1$ في دائرة الإزاحة بالثواني؟',
        en: 'What is the discharge time constant $R_2 C_1$ of the clamper circuit in seconds?',
      },
      answer: 1.0,
      tol: { rel: 0.03 },
      unit: 's',
    },
  ],
};
