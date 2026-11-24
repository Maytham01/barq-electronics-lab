import { buildCircuit } from './_builder.js';

export default {
  id: 'rlc-parallel-resonance',
  course: { ar: 'الدوائر الكهربائية ٢', en: 'Electrical Circuits II' },
  courseId: 'circuits2',
  level: 2,
  minutes: 45,
  title: {
    ar: 'الرنين المتوازي في دائرة RLC',
    en: 'RLC Parallel Resonance (Tank Circuit)',
  },
  summary: {
    ar: 'دراسة دائرة الخزان الرنينية المتوازية حيث تبلغ الممانعة والجهد ذروتهما عند الرنين وحساب عامل الجودة المحمّل.',
    en: 'Analyze a parallel RLC tank circuit where impedance and voltage peak at resonance, including source loading effects on Q.',
  },
  objectives: {
    ar: [
      'قياس تردد الرنين لدائرة الخزان المتوازية $L \\parallel C \\parallel R_p$.',
      'التحقّق من وصول جهد الخزان إلى أعظم قيمة له عند الرنين (عكس الرنين المتوالي).',
      'حساب عامل الجودة المحمّل $Q_L = \\frac{R_s \\parallel R_p}{\\sqrt{L/C}}$ وعرض النطاق.',
    ],
    en: [
      'Measure the resonant frequency of a parallel $L \\parallel C \\parallel R_p$ tank circuit.',
      'Verify that tank impedance and voltage reach a maximum at resonance.',
      'Compute loaded quality factor $Q_L = \\frac{R_s \\parallel R_p}{\\sqrt{L/C}}$ and bandwidth.',
    ],
  },
  equipment: [
    { type: 'VSIN', label: { ar: 'مصدر إشارة متناوب 1 V', en: 'AC Sine Source 1 V' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة تغذية 1 kΩ ومقاومة خزان 1 kΩ', en: 'Resistors 1 kΩ (Rs & Rp)' }, qty: 2 },
    { type: 'L', label: { ar: 'ملف حثّي 10 mH', en: 'Inductor 10 mH' }, qty: 1 },
    { type: 'C', label: { ar: 'مكثّف 1 µF', en: 'Capacitor 1 µF' }, qty: 1 },
    { type: 'BODE', label: { ar: 'راسم استجابة التردد (Bode)', en: 'Bode Plotter' }, qty: 1 },
  ],
  theory: {
    ar: `في دائرة الرنين المتوازية المغذّاة عبر مقاومة مصدر $R_s = 1\\,\\text{k}\\Omega$، تتساوى المسايرتان السعوية والحثّية في الإشارة المتعاكسة عند الرنين:
$$B_C + B_L = \\omega_0 C - \\frac{1}{\\omega_0 L} = 0 \\implies f_0 = \\frac{1}{2\\pi\\sqrt{LC}} \\approx 1591.5\\,\\text{Hz}$$

عند الرنين تصبح ممانعة الخزان مقاومية صرفة وتبلغ قيمتها العظمى $Z_{\\text{tank}} = R_p = 1\\,\\text{k}\\Omega$، فيكون جهد الخزان:
$$V_{\\text{tank}}(f_0) = V_{\\text{in}} \\frac{R_p}{R_s + R_p} = 0.5\\,\\text{V}$$

أما المقاومة المكافئة الكلية المؤثرة على الخزان فهي $R_{\\text{eq}} = R_s \\parallel R_p = 500\\,\\Omega$، وعليه يكون عامل الجودة المحمّل:
$$Q_L = \\frac{R_{\\text{eq}}}{\\sqrt{L/C}} = \\frac{500}{100} = 5, \\qquad BW = \\frac{f_0}{Q_L} \\approx 318.3\\,\\text{Hz}$$`,
    en: `In a parallel tank circuit fed through source resistor $R_s = 1\\,\\text{k}\\Omega$, the capacitive and inductive susceptances cancel at resonance:
$$B_C + B_L = \\omega_0 C - \\frac{1}{\\omega_0 L} = 0 \\implies f_0 = \\frac{1}{2\\pi\\sqrt{LC}} \\approx 1591.5\\,\\text{Hz}$$

At resonance, the tank impedance is purely resistive and peaks at $Z_{\\text{tank}} = R_p = 1\\,\\text{k}\\Omega$, giving:
$$V_{\\text{tank}}(f_0) = V_{\\text{in}} \\frac{R_p}{R_s + R_p} = 0.5\\,\\text{V}$$

The net parallel damping resistance is $R_{\\text{eq}} = R_s \\parallel R_p = 500\\,\\Omega$, yielding the loaded quality factor and bandwidth:
$$Q_L = \\frac{R_{\\text{eq}}}{\\sqrt{L/C}} = \\frac{500}{100} = 5, \\qquad BW = \\frac{f_0}{Q_L} \\approx 318.3\\,\\text{Hz}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'الرنين المتوازي RLC', en: 'RLC Parallel Resonance' },
    tags: ['circuits2', 'rlc', 'parallel-resonance'],
    parts: [
      { id: 'V1', type: 'VSIN', x: 4, y: 8, params: { VO: 0, VA: 1, f: 1591.55, acmag: 1 } },
      { id: 'Rs', type: 'R', x: 10, y: 4, params: { R: 1000 } },
      { id: 'L1', type: 'L', x: 15, y: 8, rot: 90, params: { L: 0.01, Rs: 0 } },
      { id: 'C1', type: 'C', x: 20, y: 8, rot: 90, params: { C: 1e-6 } },
      { id: 'Rp', type: 'R', x: 25, y: 8, rot: 90, params: { R: 1000 } },
      { id: 'GND1', type: 'GND', x: 15, y: 12 },
    ],
    connect: [
      ['V1.p', 'Rs.a', 4],
      ['Rs.b', 'L1.a', 4],
      ['L1.a', 'C1.a', 4],
      ['C1.a', 'Rp.a', 4],
      ['V1.n', 'GND1.g', 12],
      ['L1.b', 'GND1.g'],
      ['C1.b', 'GND1.g', 12],
      ['Rp.b', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vtank', pin: 'L1.a' },
    ],
    probes: [
      { id: 'P1', kind: 'bode', target: { net: 'vtank' }, ui: {} },
    ],
    sim: { mode: 'ac', ac: { fstart: 200, fstop: 10000, points: 240, sweep: 'dec' } },
  }),
  steps: [
    {
      id: 'measure-fpeak',
      text: {
        ar: 'افتح مخطّط بود على عقدة الخزان `vtank` وقس تردد الرنين $f_0$ عند أقصى جهد.',
        en: 'Open the Bode plotter on `vtank` and measure the resonant peak frequency $f_0$.',
      },
      hints: {
        ar: '$f_0 = \\frac{1}{2\\pi\\sqrt{10\\,\\text{mH}\\cdot 1\\,\\mu\\text{F}}} \\approx 1591.5\\,\\text{Hz}$.',
        en: '$f_0 = \\frac{1}{2\\pi\\sqrt{10\\,\\text{mH}\\cdot 1\\,\\mu\\text{F}}} \\approx 1591.5\\,\\text{Hz}$.',
      },
      do: { highlight: ['L1', 'C1'], open: { kind: 'bode', target: { net: 'vtank' } } },
      check: { kind: 'measure', target: { analysis: 'ac', kind: 'v', net: 'vtank', metric: 'fPeak' }, expect: 1591.55, tol: { rel: 0.03 }, unit: 'Hz' },
    },
    {
      id: 'measure-peak-mag',
      text: {
        ar: 'قس مطالات الجهد العظمى $|V_{\\text{tank}}(f_0)|$ عند تردد الرنين.',
        en: 'Measure the peak tank voltage magnitude $|V_{\\text{tank}}(f_0)|$ at resonance.',
      },
      hints: {
        ar: 'عند الرنين $V_{\\text{tank}} = 1\\,\\text{V} \\times \\frac{1\\,\\text{k}\\Omega}{1\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega} = 0.5\\,\\text{V}$.',
        en: 'At resonance, $V_{\\text{tank}} = 1\\,\\text{V} \\times \\frac{1\\,\\text{k}\\Omega}{1\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega} = 0.5\\,\\text{V}$.',
      },
      do: { highlight: ['Rs', 'Rp'] },
      check: { kind: 'measure', target: { analysis: 'ac', kind: 'v', net: 'vtank', metric: 'peakMag' }, expect: 0.5, tol: { rel: 0.03 }, unit: 'V' },
    },
    {
      id: 'measure-bw',
      text: {
        ar: 'قس عرض النطاق الترددي عند $-3\\,\\text{dB}$ ($BW$) لدائرة الخزان المحمّلة.',
        en: 'Measure the $-3\\,\\text{dB}$ bandwidth ($BW$) of the loaded tank circuit.',
      },
      hints: {
        ar: '$R_{\\text{eq}} = 1\\,\\text{k}\\Omega \\parallel 1\\,\\text{k}\\Omega = 500\\,\\Omega$، لذا $Q_L = 5$ و $BW = 1591.5 / 5 \\approx 318.3\\,\\text{Hz}$.',
        en: '$R_{\\text{eq}} = 1\\,\\text{k}\\Omega \\parallel 1\\,\\text{k}\\Omega = 500\\,\\Omega$, so $Q_L = 5$ and $BW = 1591.5 / 5 \\approx 318.3\\,\\text{Hz}$.',
      },
      do: { highlight: ['L1', 'C1', 'Rp'] },
      check: { kind: 'analyze', target: { analysis: 'ac', kind: 'v', net: 'vtank', metric: 'bw' }, expect: 318.31, tol: { rel: 0.05 }, unit: 'Hz' },
    },
    {
      id: 'measure-q',
      text: {
        ar: 'احسب أو استخرج عامل الجودة المحمّل $Q_L = f_0 / BW$.',
        en: 'Verify the loaded quality factor $Q_L = f_0 / BW$.',
      },
      hints: {
        ar: '$Q_L = 1591.5 / 318.3 = 5$.',
        en: '$Q_L = 1591.5 / 318.3 = 5$.',
      },
      check: { kind: 'analyze', target: { analysis: 'ac', kind: 'v', net: 'vtank', metric: 'qFactor' }, expect: 5, tol: { rel: 0.05 }, unit: '' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما مقدار الكسب بالديسيبل عند القمّة $20\\log_{10}(0.5)$؟',
        en: 'What is the peak voltage gain in decibels, $20\\log_{10}(0.5)$?',
      },
      answer: -6.02,
      tol: { abs: 0.2 },
      unit: 'dB',
    },
    {
      q: {
        ar: 'إذا فُصلت المقاومة $R_p$ (أي $R_p \\to \\infty$)، فما قيمة $Q_L$ الناتجة عن $R_s = 1\\,\\text{k}\\Omega$ وحدها؟',
        en: 'If $R_p$ is removed ($R_p \\to \\infty$), what is the new $Q_L$ set by $R_s = 1\\,\\text{k}\\Omega$ alone?',
      },
      answer: 10,
      tol: { rel: 0.03 },
      unit: '',
    },
  ],
};
