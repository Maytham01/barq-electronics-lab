import { buildCircuit } from './_builder.js';

export default {
  id: 'bjt-ce-amplifier',
  course: { ar: 'الإلكترونيات ١', en: 'Electronics I' },
  courseId: 'electronics1',
  level: 3,
  minutes: 50,
  title: {
    ar: 'مكبّر الباعث المشترك BJT وكسب الجهد',
    en: 'BJT Common-Emitter Amplifier Gain & Biasing',
  },
  summary: {
    ar: 'تحليل الانحياز بمجزّئ الجهد لمكبّر الباعث المشترك، وقياس كسب الجهد للإشارة الصغيرة وانعكاس الطور $180^\\circ$.',
    en: 'Analyze voltage-divider DC biasing and measure small-signal AC voltage gain and $180^\\circ$ phase inversion in a CE amplifier.',
  },
  objectives: {
    ar: [
      'التحقّق من استقرار نقطة العمل الساكنة ($V_E, V_C, V_{CE}$) بالانحياز بمجزّئ الجهد.',
      'قياس كسب الجهد للإشارة الصغيرة $|A_v| = v_{\\text{out}} / v_{\\text{in}}$ عند تردد $1\\,\\text{kHz}$.',
      'التحقّق من قلب الطور بمقدار $180^\\circ$ بين الدخل والخرج.',
    ],
    en: [
      'Verify DC Q-point stability ($V_E, V_C, V_{CE}$) using voltage-divider bias.',
      'Measure small-signal AC voltage gain $|A_v| = v_{\\text{out}} / v_{\\text{in}}$ at $1\\,\\text{kHz}$.',
      'Observe the $180^\\circ$ phase inversion between input and collector output.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر تغذية 12 V', en: 'DC Supply 12 V' }, qty: 1 },
    { type: 'VSIN', label: { ar: 'مصدر إشارة 10 mVp, 1 kHz', en: 'Signal Source 10 mVp, 1 kHz' }, qty: 1 },
    { type: 'NPN', label: { ar: 'ترانزستور 2N2222', en: 'NPN BJT 2N2222' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومات 47k, 10k, 2.2k, 470Ω, 10k', en: 'Resistors 47k, 10k, 2.2k, 470Ω, 10k' }, qty: 5 },
    { type: 'C', label: { ar: 'مكثّفات ربط وتمرير 10 µF و 100 µF', en: 'Coupling & Bypass Caps 10 µF & 100 µF' }, qty: 3 },
    { type: 'SCOPE', label: { ar: 'راسم إشارة', en: 'Oscilloscope' }, qty: 1 },
  ],
  theory: {
    ar: `يُثبّت مجزّئ الجهد ($R_1 = 47\\,\\text{k}\\Omega$, $R_2 = 10\\,\\text{k}\\Omega$) جهد القاعدة عند:
$$V_B \\approx 12 \\cdot \\frac{10}{47 + 10} \\approx 2.1\\,\\text{V} \\implies V_E \\approx V_B - 0.68 \\approx 1.3\\,\\text{V}, \\quad I_C \\approx \\frac{V_E}{R_E} \\approx 2.8\\,\\text{mA}$$

فيكون جهد المجمّع الساكن $V_C = 12 - I_C R_C \\approx 5.8\\,\\text{V}$.
وبفضل مكثّف التمرير $C_E = 100\\,\\mu\\text{F}$ تكون الموصلية المتبادلة $g_m = I_C / V_T \\approx 108\\,\\text{mS}$، ومقاومة الحمل المتناوب $R_L' = R_C \\parallel R_L = 1.8\\,\\text{k}\\Omega$، فيعطي المكبّر كسباً عالياً معكوس الطور:
$$A_v \\approx -g_m (R_C \\parallel R_L) \\approx -190$$`,
    en: `The voltage divider ($R_1 = 47\\,\\text{k}\\Omega$, $R_2 = 10\\,\\text{k}\\Omega$) sets the DC base voltage near:
$$V_B \\approx 12 \\cdot \\frac{10}{47 + 10} \\approx 2.1\\,\\text{V} \\implies V_E \\approx V_B - 0.68 \\approx 1.3\\,\\text{V}, \\quad I_C \\approx \\frac{V_E}{R_E} \\approx 2.8\\,\\text{mA}$$

The quiescent collector voltage is $V_C = 12 - I_C R_C \\approx 5.8\\,\\text{V}$.
With bypass capacitor $C_E = 100\\,\\mu\\text{F}$, $g_m = I_C / V_T \\approx 108\\,\\text{mS}$ and $R_L' = R_C \\parallel R_L = 1.8\\,\\text{k}\\Omega$, yielding high inverted voltage gain:
$$A_v \\approx -g_m (R_C \\parallel R_L) \\approx -190$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'مكبّر الباعث المشترك', en: 'BJT Common-Emitter Amplifier' },
    tags: ['electronics1', 'bjt', 'amplifier'],
    parts: [
      { id: 'VCC', type: 'VDC', x: 24, y: 6, params: { V: 12 } },
      { id: 'Vin', type: 'VSIN', x: 2, y: 10, params: { VO: 0, VA: 0.005, f: 1000, acmag: 0.005 } },
      { id: 'Cin', type: 'C', x: 6, y: 8, params: { C: 10e-6 } },
      { id: 'R1', type: 'R', x: 10, y: 4, rot: 90, params: { R: 47000 } },
      { id: 'R2', type: 'R', x: 10, y: 12, rot: 90, params: { R: 10000 } },
      { id: 'Q1', type: 'NPN', x: 15, y: 8, params: { model: '2N2222' } },
      { id: 'Rc', type: 'R', x: 16, y: 4, rot: 90, params: { R: 2200 } },
      { id: 'Re', type: 'R', x: 16, y: 12, rot: 90, params: { R: 470 } },
      { id: 'Ce', type: 'C', x: 20, y: 12, rot: 90, params: { C: 100e-6 } },
      { id: 'Cout', type: 'C', x: 20, y: 6, params: { C: 10e-6 } },
      { id: 'RL', type: 'R', x: 26, y: 10, rot: 90, params: { R: 10000 } },
      { id: 'GND1', type: 'GND', x: 16, y: 16 },
    ],
    connect: [
      ['VCC.p', 'R1.a', 1],
      ['VCC.p', 'Rc.a', 1],
      ['Vin.p', 'Cin.a', 8],
      ['Cin.b', 'Q1.b'],
      ['R1.b', 'Q1.b', 8],
      ['R2.a', 'Q1.b', 8],
      ['Rc.b', 'Q1.c'],
      ['Q1.c', 'Cout.a', 6],
      ['Cout.b', 'RL.a', 6],
      ['Q1.e', 'Re.a'],
      ['Q1.e', 'Ce.a', 10],
      ['Vin.n', 'GND1.g', 16],
      ['R2.b', 'GND1.g', 16],
      ['Re.b', 'GND1.g'],
      ['Ce.b', 'GND1.g', 16],
      ['RL.b', 'GND1.g', 16],
      ['VCC.n', 'GND1.g', 16],
    ],
    labels: [
      { net: 'vin', pin: 'Vin.p' },
      { net: 'vb', pin: 'Q1.b' },
      { net: 'vc', pin: 'Q1.c' },
      { net: 've', pin: 'Q1.e' },
      { net: 'vout', pin: 'RL.a' },
    ],
    probes: [
      { id: 'P1', kind: 'scope', target: { net: 'vout' }, ui: {} },
    ],
    sim: { mode: 'tran', tstop: 0.005, tstep: 1e-6, tmax: 2e-6 },
  }),
  steps: [
    {
      id: 'measure-dc-ve',
      text: {
        ar: 'قس جهد الباعث المستمر $V_E$ عند العقدة `ve` للتحقّق من نقطة التشغيل الساكنة.',
        en: 'Measure the DC emitter voltage $V_E$ at node `ve` to verify the Q-point.',
      },
      hints: {
        ar: 'جهد القاعدة ~2.0 V، إذن $V_E \\approx 2.0 - 0.68 \\approx 1.3\\,\\text{V}$.',
        en: 'Base sits near ~2.0 V, giving $V_E \\approx 2.0 - 0.68 \\approx 1.3\\,\\text{V}$.',
      },
      do: { highlight: ['Re', 'Q1'], open: { kind: 'dmm', target: { net: 've' } } },
      check: { kind: 'measure', target: 'v:ve', expect: 1.3, tol: { abs: 0.35 }, unit: 'V' },
    },
    {
      id: 'measure-dc-vc',
      text: {
        ar: 'قس جهد المجمّع المستمر $V_C$ عند العقدة `vc`.',
        en: 'Measure the DC collector voltage $V_C$ at `vc`.',
      },
      hints: {
        ar: '$V_C = 12 - I_C R_C \\approx 5.5\\text{–}6.5\\,\\text{V}$.',
        en: '$V_C = 12 - I_C R_C \\approx 5.5\\text{–}6.5\\,\\text{V}$.',
      },
      do: { highlight: ['Rc', 'Q1'], open: { kind: 'dmm', target: { net: 'vc' } } },
      check: { kind: 'measure', target: { analysis: 'op', kind: 'v', net: 'vc' }, expect: 6.0, tol: { abs: 1.2 }, unit: 'V' },
    },
    {
      id: 'measure-vout-pp',
      text: {
        ar: 'افتح راسم الإشارة على الخرج `vout` عند دخل $10\\,\\text{mV}_{\\text{pp}}$ وقس الجهد المتناوب $V_{\\text{out,pp}}$ ($t \\ge 2\\,\\text{ms}$).',
        en: 'Open the oscilloscope on `vout` with $10\\,\\text{mV}_{\\text{pp}}$ input and measure $V_{\\text{out,pp}}$ ($t \\ge 2\\,\\text{ms}$).',
      },
      hints: {
        ar: 'مع كسب تقارب قيمته $140\\text{–}190$ يكون $V_{\\text{out,pp}} \\approx 1.4\\text{–}1.9\\,\\text{V}_{\\text{pp}}$.',
        en: 'With gain around $140\\text{–}190$, $V_{\\text{out,pp}}$ is roughly $1.4\\text{–}1.9\\,\\text{V}_{\\text{pp}}$.',
      },
      do: { highlight: ['Cout', 'RL'], open: { kind: 'scope', target: { net: 'vout' } } },
      check: {
        kind: 'measure',
        target: { analysis: 'tran', kind: 'v', net: 'vout', metric: 'vpp', tStart: 0.002 },
        expect: { label: '0.8 Vpp < Vout < 2.5 Vpp', fn: (v) => Number.isFinite(v) && v > 0.8 && v < 2.5 },
        tol: {},
        unit: 'V',
      },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما زاوية فرق الطور (بالدرجات) بين إشارة الخرج `vout` وإشارة الدخل `vin` في مكبّر الباعث المشترك؟',
        en: 'What is the phase shift in degrees between `vout` and `vin` in a common-emitter amplifier?',
      },
      answer: 180,
      tol: { abs: 5 },
      unit: '°',
    },
    {
      q: {
        ar: 'ماذا يحدث لكسب الجهد إذا فُصل مكثّف التمرير $C_E$؟ احسب الكسب التقريبي غير الممرَّر $- (R_C \\parallel R_L) / R_E$ بالقيمة المطلقة.',
        en: 'If bypass capacitor $C_E$ is removed, what is the approximate magnitude of the degenerated voltage gain $(R_C \\parallel R_L) / R_E$?',
      },
      answer: 3.84,
      tol: { rel: 0.1 },
      unit: '',
    },
  ],
};
