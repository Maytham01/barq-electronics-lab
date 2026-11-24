import { buildCircuit } from './_builder.js';

export default {
  id: 'rc-filters-bode',
  course: { ar: 'الدوائر الكهربائية ٢', en: 'Electrical Circuits II' },
  courseId: 'circuits2',
  level: 2,
  minutes: 45,
  title: {
    ar: 'مرشّحات التردد المنخفض والعالي ومخطط بود',
    en: 'Low-Pass & High-Pass RC Filters (Bode Plot)',
  },
  summary: {
    ar: 'رسم الاستجابة الترددية للمقدار والطور لمرشّحي RC من الرتبة الأولى وتحديد تردد القطع وميل الانحدار.',
    en: 'Measure magnitude and phase Bode plots for first-order RC low-pass and high-pass filters and locate $-3\\,\\text{dB}$ cutoffs.',
  },
  objectives: {
    ar: [
      'قياس تردد القطع $f_c = \\frac{1}{2\\pi RC}$ حيث ينخفض الكسب بمقدار $-3\\,\\text{dB}$.',
      'التحقّق من زاوية الطور عند تردد القطع ($-45^\\circ$ للممرّ المنخفض و $+45^\\circ$ للممرّ العالي).',
      'تأكيد ميل التوهين في نطاق الإيقاف البالغ $\\pm 20\\,\\text{dB/dec}$.',
    ],
    en: [
      'Measure the $-3\\,\\text{dB}$ cutoff frequency $f_c = \\frac{1}{2\\pi RC}$.',
      'Verify phase shift at $f_c$ ($-45^\\circ$ for LPF and $+45^\\circ$ for HPF).',
      'Confirm the $-20\\,\\text{dB/decade}$ stopband roll-off.',
    ],
  },
  equipment: [
    { type: 'VSIN', label: { ar: 'مصدر إشارة متناوب 1 V', en: 'AC Sine Source 1 V' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة 1 kΩ', en: 'Resistor 1 kΩ' }, qty: 2 },
    { type: 'C', label: { ar: 'مكثّف 100 nF', en: 'Capacitor 100 nF' }, qty: 2 },
    { type: 'BODE', label: { ar: 'راسم مخطّط بود', en: 'Bode Plotter' }, qty: 1 },
  ],
  theory: {
    ar: `**مرشّح التردد المنخفض (LPF):** دالة التحويل هي:
$$H_{\\text{LP}}(j\\omega) = \\frac{1}{1 + j\\omega RC} \\implies |H_{\\text{LP}}| = \\frac{1}{\\sqrt{1 + (f/f_c)^2}}, \\quad \\angle H_{\\text{LP}} = -\\arctan\\left(\\frac{f}{f_c}\\right)$$

**مرشّح التردد العالي (HPF):** دالة التحويل هي:
$$H_{\\text{HP}}(j\\omega) = \\frac{j\\omega RC}{1 + j\\omega RC} \\implies |H_{\\text{HP}}| = \\frac{f/f_c}{\\sqrt{1 + (f/f_c)^2}}, \\quad \\angle H_{\\text{HP}} = 90^\\circ - \\arctan\\left(\\frac{f}{f_c}\\right)$$

عند $R = 1\\,\\text{k}\\Omega$ و $C = 100\\,\\text{nF}$:
$$f_c = \\frac{1}{2\\pi R C} = \\frac{1}{2\\pi \\times 10^3 \\times 10^{-7}} \\approx 1591.5\\,\\text{Hz}$$`,
    en: `**Low-Pass Filter (LPF):** The transfer function is:
$$H_{\\text{LP}}(j\\omega) = \\frac{1}{1 + j\\omega RC}, \\qquad |H_{\\text{LP}}| = \\frac{1}{\\sqrt{1 + (f/f_c)^2}}, \\quad \\angle H_{\\text{LP}} = -\\arctan\\left(\\frac{f}{f_c}\\right)$$

**High-Pass Filter (HPF):** The transfer function is:
$$H_{\\text{HP}}(j\\omega) = \\frac{j\\omega RC}{1 + j\\omega RC}, \\qquad |H_{\\text{HP}}| = \\frac{f/f_c}{\\sqrt{1 + (f/f_c)^2}}, \\quad \\angle H_{\\text{HP}} = 90^\\circ - \\arctan\\left(\\frac{f}{f_c}\\right)$$

With $R = 1\\,\\text{k}\\Omega$ and $C = 100\\,\\text{nF}$:
$$f_c = \\frac{1}{2\\pi R C} = \\frac{1}{2\\pi \\times 10^3 \\times 10^{-7}} \\approx 1591.5\\,\\text{Hz}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مرشّحات RC ومخطط بود', en: 'RC Low-Pass & High-Pass Filters' },
    tags: ['circuits2', 'filters', 'bode'],
    parts: [
      { id: 'V1', type: 'VSIN', x: 4, y: 8, params: { VO: 0, VA: 1, f: 1591.55, acmag: 1 } },
      // LPF branch (top)
      { id: 'R1', type: 'R', x: 11, y: 4, params: { R: 1000 } },
      { id: 'C1', type: 'C', x: 16, y: 7, rot: 90, params: { C: 1e-7 } },
      // HPF branch (bottom)
      { id: 'C2', type: 'C', x: 11, y: 12, params: { C: 1e-7 } },
      { id: 'R2', type: 'R', x: 16, y: 15, rot: 90, params: { R: 1000 } },
      { id: 'GND1', type: 'GND', x: 4, y: 18 },
    ],
    connect: [
      ['V1.p', 'R1.a', 4],
      ['V1.p', 'C2.a', 12],
      ['R1.b', 'C1.a', 4],
      ['C2.b', 'R2.a', 12],
      ['V1.n', 'GND1.g'],
      ['C1.b', 'GND1.g', 18],
      ['R2.b', 'GND1.g', 18],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vlpf', pin: 'C1.a' },
      { net: 'vhpf', pin: 'R2.a' },
    ],
    probes: [
      { id: 'P1', kind: 'bode', target: { net: 'vlpf' }, ui: {} },
    ],
    sim: { mode: 'ac', ac: { fstart: 20, fstop: 200000, points: 200, sweep: 'dec' } },
  }),
  steps: [
    {
      id: 'measure-lpf-fc',
      text: {
        ar: 'افتح مخطّط بود على خرج مرشّح التردد المنخفض `vlpf` وقس تردد القطع $-3\\,\\text{dB}$ ($f_c$).',
        en: 'Open the Bode plotter on the LPF output `vlpf` and measure the $-3\\,\\text{dB}$ cutoff frequency $f_c$.',
      },
      hints: {
        ar: '$f_c = 1 / (2\\pi \\times 1\\,\\text{k}\\Omega \\times 100\\,\\text{nF}) \\approx 1591.5\\,\\text{Hz}$.',
        en: '$f_c = 1 / (2\\pi \\times 1\\,\\text{k}\\Omega \\times 100\\,\\text{nF}) \\approx 1591.5\\,\\text{Hz}$.',
      },
      do: { highlight: ['R1', 'C1'], open: { kind: 'bode', target: { net: 'vlpf' } } },
      check: { kind: 'measure', target: { analysis: 'ac', kind: 'v', net: 'vlpf', metric: 'fc' }, expect: 1591.55, tol: { rel: 0.04 }, unit: 'Hz' },
    },
    {
      id: 'measure-lpf-phase',
      text: {
        ar: 'تحقّق من زاوية الطور لمرشّح `vlpf` عند تردد القطع $f = 1591.5\\,\\text{Hz}$.',
        en: 'Verify the phase angle of `vlpf` at $f = 1591.5\\,\\text{Hz}$.',
      },
      hints: {
        ar: 'عند $f = f_c$ تكون زاوية الطور للمرشّح المنخفض $-45^\\circ$.',
        en: 'At $f = f_c$, the first-order LPF phase shift is $-45^\\circ$.',
      },
      do: { highlight: ['R1', 'C1'] },
      check: { kind: 'analyze', target: { analysis: 'ac', kind: 'v', net: 'vlpf', metric: 'phase_at_f', f: 1591.55 }, expect: -45, tol: { abs: 3 }, unit: '°' },
    },
    {
      id: 'measure-hpf-fc',
      text: {
        ar: 'انقل مسبار بود إلى خرج مرشّح التردد العالي `vhpf` وقس تردد القطع $f_c$.',
        en: 'Move the Bode probe to the HPF output `vhpf` and measure its cutoff frequency $f_c$.',
      },
      hints: {
        ar: 'نفس قيمتي $R_2$ و $C_2$ تعطيان نفس تردد القطع $1591.5\\,\\text{Hz}$.',
        en: 'Identical $R_2$ and $C_2$ give the same cutoff frequency $1591.5\\,\\text{Hz}$.',
      },
      do: { highlight: ['C2', 'R2'], open: { kind: 'bode', target: { net: 'vhpf' } } },
      check: { kind: 'measure', target: { analysis: 'ac', kind: 'v', net: 'vhpf', metric: 'fc' }, expect: 1591.55, tol: { rel: 0.04 }, unit: 'Hz' },
    },
    {
      id: 'measure-hpf-phase',
      text: {
        ar: 'تحقّق من زاوية الطور لمرشّح التردد العالي `vhpf` عند $f = 1591.5\\,\\text{Hz}$.',
        en: 'Verify the HPF phase shift at `vhpf` when $f = 1591.5\\,\\text{Hz}$.',
      },
      hints: {
        ar: 'المرشّح العالي يسبق الطور بمقدار $+45^\\circ$ عند تردد القطع.',
        en: 'The first-order HPF leads by $+45^\\circ$ at $f_c$.',
      },
      do: { highlight: ['C2', 'R2'] },
      check: { kind: 'analyze', target: { analysis: 'ac', kind: 'v', net: 'vhpf', metric: 'phase_at_f', f: 1591.55 }, expect: 45, tol: { abs: 3 }, unit: '°' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما مقدار كسب مرشّح التردد المنخفض `vlpf` بالديسيبل عند تردد يساوي عشرة أضعاف تردد القطع ($10 f_c \\approx 15.92\\,\\text{kHz}$)؟',
        en: 'What is the LPF gain in dB one decade above cutoff ($10 f_c \\approx 15.92\\,\\text{kHz}$)?',
      },
      answer: -20.04,
      tol: { abs: 0.5 },
      unit: 'dB',
    },
    {
      q: {
        ar: 'ما مقدار التوهين بالديسيبل عند تردد القطع $f_c$ نفسه؟',
        en: 'What is the magnitude response in dB right at the cutoff frequency $f_c$?',
      },
      answer: -3.01,
      tol: { abs: 0.2 },
      unit: 'dB',
    },
  ],
};
