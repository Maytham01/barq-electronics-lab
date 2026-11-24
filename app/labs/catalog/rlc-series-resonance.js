import { buildCircuit } from './_builder.js';

export default {
  id: 'rlc-series-resonance',
  course: { ar: 'الدوائر الكهربائية ٢', en: 'Electrical Circuits II' },
  courseId: 'circuits2',
  level: 2,
  minutes: 45,
  title: {
    ar: 'الرنين المتوالي في دائرة RLC',
    en: 'RLC Series Resonance and Quality Factor',
  },
  summary: {
    ar: 'تحديد تردد الرنين وعرض النطاق وعامل الجودة $Q$ وتضخيم الجهد عبر المكثّف والملف في دائرة RLC متوالية.',
    en: 'Measure resonant frequency, $-3\\,\\text{dB}$ bandwidth, quality factor $Q$, and reactive voltage magnification in a series RLC circuit.',
  },
  objectives: {
    ar: [
      'قياس تردد الرنين $f_0 = \\frac{1}{2\\pi\\sqrt{LC}}$ حيث يتساوى المفاعلان $X_L = X_C$.',
      'تحديد ترددي القطع السفلي والعلوي ($-3\\,\\text{dB}$) لحساب عرض النطاق $BW$.',
      'حساب عامل الجودة $Q = f_0 / BW$ والتحقّق من تضخيم الجهد $V_C(f_0) = Q \\cdot V_{\\text{in}}$.',
    ],
    en: [
      'Measure the resonant frequency $f_0 = \\frac{1}{2\\pi\\sqrt{LC}}$ where $X_L = X_C$.',
      'Determine the $-3\\,\\text{dB}$ cutoff frequencies and bandwidth $BW = f_2 - f_1$.',
      'Compute the quality factor $Q = f_0 / BW$ and verify capacitor voltage magnification $V_C(f_0) = Q V_{\\text{in}}$.',
    ],
  },
  equipment: [
    { type: 'VSIN', label: { ar: 'مصدر إشارة متناوب 1 V', en: 'AC Sine Source 1 V' }, qty: 1 },
    { type: 'L', label: { ar: 'ملف حثّي 10 mH', en: 'Inductor 10 mH' }, qty: 1 },
    { type: 'C', label: { ar: 'مكثّف 1 µF', en: 'Capacitor 1 µF' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة 10 Ω', en: 'Resistor 10 Ω' }, qty: 1 },
    { type: 'BODE', label: { ar: 'راسم استجابة التردد (Bode)', en: 'Bode Plotter' }, qty: 1 },
  ],
  theory: {
    ar: `في دائرة $RLC$ متوالية ($L = 10\\,\\text{mH}$، $C = 1\\,\\mu\\text{F}$، $R = 10\\,\\Omega$)، تكون الممانعة الكلية:
$$Z(j\\omega) = R + j\\left(\\omega L - \\frac{1}{\\omega C}\\right)$$

يحدث **الرنين المتوالي** عندما تنعدم الممانعة التفاعلية ($\omega_0 L = \\frac{1}{\\omega_0 C}$):
$$f_0 = \\frac{1}{2\\pi\\sqrt{LC}} = \\frac{1}{2\\pi\\sqrt{10^{-2}\\cdot 10^{-6}}} \\approx 1591.5\\,\\text{Hz}$$

عند الرنين تكون الممانعة أصغرية ($Z = R$) والتيار أعظمياً، ومنه **عامل الجودة** و**عرض النطاق**:
$$Q = \\frac{1}{R}\\sqrt{\\frac{L}{C}} = \\frac{100}{10} = 10, \\qquad BW = \\frac{f_0}{Q} \\approx 159.2\\,\\text{Hz}$$`,
    en: `In a series $RLC$ circuit ($L = 10\\,\\text{mH}$, $C = 1\\,\\mu\\text{F}$, $R = 10\\,\\Omega$), the total impedance is:
$$Z(j\\omega) = R + j\\left(\\omega L - \\frac{1}{\\omega C}\\right)$$

**Series resonance** occurs when reactive impedances cancel ($\omega_0 L = \\frac{1}{\\omega_0 C}$):
$$f_0 = \\frac{1}{2\\pi\\sqrt{LC}} = \\frac{1}{2\\pi\\sqrt{10^{-2}\\cdot 10^{-6}}} \\approx 1591.5\\,\\text{Hz}$$

At resonance, impedance reaches its minimum $Z = R$ and current peaks. The **quality factor** and **bandwidth** are:
$$Q = \\frac{1}{R}\\sqrt{\\frac{L}{C}} = \\frac{100}{10} = 10, \\qquad BW = \\frac{f_0}{Q} \\approx 159.2\\,\\text{Hz}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'الرنين المتوالي RLC', en: 'RLC Series Resonance' },
    tags: ['circuits2', 'rlc', 'resonance'],
    parts: [
      { id: 'V1', type: 'VSIN', x: 4, y: 8, params: { VO: 0, VA: 1, f: 1591.55, acmag: 1 } },
      { id: 'L1', type: 'L', x: 10, y: 4, params: { L: 0.01, Rs: 0 } },
      { id: 'C1', type: 'C', x: 16, y: 4, params: { C: 1e-6 } },
      { id: 'R1', type: 'R', x: 22, y: 8, rot: 90, params: { R: 10 } },
      { id: 'GND1', type: 'GND', x: 4, y: 12 },
    ],
    connect: [
      ['V1.p', 'L1.a', 4],
      ['L1.b', 'C1.a'],
      ['C1.b', 'R1.a', 4],
      ['V1.n', 'GND1.g'],
      ['R1.b', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vr', pin: 'R1.a' },
    ],
    probes: [
      { id: 'P1', kind: 'bode', target: { net: 'vr' }, ui: {} },
    ],
    sim: { mode: 'ac', ac: { fstart: 200, fstop: 10000, points: 240, sweep: 'dec' } },
  }),
  steps: [
    {
      id: 'calc-f0',
      text: {
        ar: 'احسب تردد الرنين النظري $f_0 = \\frac{1}{2\\pi\\sqrt{LC}}$ بالهرتز.',
        en: 'Calculate the theoretical resonant frequency $f_0 = \\frac{1}{2\\pi\\sqrt{LC}}$ in Hz.',
      },
      hints: {
        ar: '$\\sqrt{LC} = 10^{-4}\\,\\text{s}$، إذن $f_0 = 10^4 / (2\\pi) \\approx 1591.5\\,\\text{Hz}$.',
        en: '$\\sqrt{LC} = 10^{-4}\\,\\text{s}$, so $f_0 = 10^4 / (2\\pi) \\approx 1591.5\\,\\text{Hz}$.',
      },
      do: { highlight: ['L1', 'C1'] },
      check: { kind: 'answer', target: 'f0', expect: 1591.55, tol: { rel: 0.02 }, unit: 'Hz' },
    },
    {
      id: 'measure-fpeak',
      text: {
        ar: 'افتح مخطّط بود على `vr` (الجهد عبر المقاومة المتناسب مع التيار) وحدّد تردد القمّة $f_0$.',
        en: 'Open the Bode plotter on `vr` (proportional to circuit current) and measure the peak frequency $f_0$.',
      },
      hints: {
        ar: 'تقع قمّة التيار تماماً عند $f_0 \\approx 1.59\\,\\text{kHz}$.',
        en: 'The current peak occurs at $f_0 \\approx 1.59\\,\\text{kHz}$.',
      },
      do: { highlight: ['R1'], open: { kind: 'bode', target: { net: 'vr' } } },
      check: { kind: 'measure', target: { analysis: 'ac', kind: 'v', net: 'vr', metric: 'fPeak' }, expect: 1591.55, tol: { rel: 0.03 }, unit: 'Hz' },
    },
    {
      id: 'measure-bw',
      text: {
        ar: 'قس عرض النطاق الترددي عند $-3\\,\\text{dB}$ ($BW = f_2 - f_1$).',
        en: 'Measure the $-3\\,\\text{dB}$ bandwidth ($BW = f_2 - f_1$).',
      },
      hints: {
        ar: '$BW = R / (2\\pi L) = 10 / (2\\pi \\times 0.01) \\approx 159.2\\,\\text{Hz}$.',
        en: '$BW = R / (2\\pi L) = 10 / (2\\pi \\times 0.01) \\approx 159.2\\,\\text{Hz}$.',
      },
      do: { highlight: ['L1', 'C1', 'R1'] },
      check: { kind: 'analyze', target: { analysis: 'ac', kind: 'v', net: 'vr', metric: 'bw' }, expect: 159.15, tol: { rel: 0.05 }, unit: 'Hz' },
    },
    {
      id: 'measure-q',
      text: {
        ar: 'استخرج عامل الجودة $Q = f_0 / BW$ من منحنى الاستجابة.',
        en: 'Determine the quality factor $Q = f_0 / BW$ from the frequency response.',
      },
      hints: {
        ar: '$Q = 1591.5 / 159.15 = 10$.',
        en: '$Q = 1591.5 / 159.15 = 10$.',
      },
      do: { highlight: ['L1', 'C1', 'R1'] },
      check: { kind: 'analyze', target: { analysis: 'ac', kind: 'v', net: 'vr', metric: 'qFactor' }, expect: 10, tol: { rel: 0.05 }, unit: '' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'عند تردد الرنين مع دخل $1\\,\\text{V}$، كم يبلغ جهد المكثّف أو الملف ($V_C = Q \\cdot V_{\\text{in}}$)؟',
        en: 'At resonance with $1\\,\\text{V}$ input, what is the peak voltage across the capacitor or inductor ($V_C = Q \\cdot V_{\\text{in}}$)?',
      },
      answer: 10,
      tol: { rel: 0.03 },
      unit: 'V',
    },
    {
      q: {
        ar: 'ماذا يحدث لعرض النطاق $BW$ إذا ضاعفنا قيمة المقاومة $R_1$ إلى $20\\,\\Omega$؟ (أدخل القيمة الجديدة بالهرتز)',
        en: 'What is the new bandwidth $BW$ in Hz if $R_1$ is doubled to $20\\,\\Omega$?',
      },
      answer: 318.31,
      tol: { rel: 0.03 },
      unit: 'Hz',
    },
  ],
};
