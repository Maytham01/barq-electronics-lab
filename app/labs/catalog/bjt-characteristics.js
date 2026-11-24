import { buildCircuit } from './_builder.js';

export default {
  id: 'bjt-characteristics',
  course: { ar: 'الإلكترونيات ١', en: 'Electronics I' },
  courseId: 'electronics1',
  level: 3,
  minutes: 45,
  title: {
    ar: 'خصائص الترانزستور ثنائي القطبية BJT',
    en: 'BJT Common-Emitter Characteristics (2N2222)',
  },
  summary: {
    ar: 'قياس نقطة التشغيل الساكنة للترانزستور NPN 2N2222 وحساب معامل التكبير $\\beta = I_C / I_B$ ورسم منحنيات الخرج.',
    en: 'Measure DC bias currents and voltages of a 2N2222 NPN BJT, determine current gain $\\beta$, and inspect output curves.',
  },
  objectives: {
    ar: [
      'التحقّق من جهد الوصلة القاعدة-الباعث $V_{BE} \\approx 0.65\\text{–}0.75\\,\\text{V}$ في المنطقة الفعّالة.',
      'قياس تيار القاعدة $I_B$ وتيار المجمّع $I_C$ وحساب كسب التيار $\\beta_{DC} = I_C / I_B$.',
      'التأكد من وجود الترانزستور في المنطقة الفعّالة ($V_{CE} > V_{CE(\\text{sat})}$).',
    ],
    en: [
      'Verify base–emitter junction turn-on voltage $V_{BE} \\approx 0.65\\text{–}0.75\\,\\text{V}$ in active mode.',
      'Measure base current $I_B$ and collector current $I_C$ to find $\\beta_{DC} = I_C / I_B$.',
      'Confirm forward-active operation ($V_{CE} > V_{CE(\\text{sat})}$) and inspect $I_C$ vs $V_{CC}$ sweep.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر قاعدة 5 V ومصدر مجمّع 12 V', en: 'Base Supply 5 V & Collector Supply 12 V' }, qty: 2 },
    { type: 'R', label: { ar: 'مقاومة قاعدة 220 kΩ ومقاومة مجمّع 1 kΩ', en: 'Resistors 220 kΩ & 1 kΩ' }, qty: 2 },
    { type: 'NPN', label: { ar: 'ترانزستور 2N2222', en: 'NPN Transistor 2N2222' }, qty: 1 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `في دائرة الباعث المشترك لترانزستور NPN في **المنطقة الفعّالة الأمامية** (وصلة BE منحازة أمامياً، ووصلة BC منحازة عكسياً):
$$I_B = \\frac{V_{BB} - V_{BE}}{R_B} \\approx \\frac{5 - 0.68}{220\\,\\text{k}\\Omega} \\approx 19.6\\,\\mu\\text{A}$$

يرتبط تيار المجمّع بتيار القاعدة عبر كسب التيار المستمر $\\beta_{DC}$:
$$I_C = \\beta_{DC} \\cdot I_B, \\qquad V_{CE} = V_{CC} - I_C R_C$$

تظلّ قيمة $I_C$ شبه ثابتة في المنطقة الفعّالة عند تغيير $V_{CE}$ وتزداد قليلاً بسبب تأثير إيرلي ($V_A$).`,
    en: `For an NPN BJT biased in the **forward-active region** (BE forward-biased, BC reverse-biased):
$$I_B = \\frac{V_{BB} - V_{BE}}{R_B} \\approx \\frac{5 - 0.68}{220\\,\\text{k}\\Omega} \\approx 19.6\\,\\mu\\text{A}$$

Collector current is amplified by the DC current gain $\\beta_{DC}$:
$$I_C = \\beta_{DC} \\cdot I_B, \\qquad V_{CE} = V_{CC} - I_C R_C$$

In the active region, $I_C$ stays nearly flat against $V_{CE}$ with a gentle upward slope due to the Early effect ($V_A$).`,
  },
  circuit: buildCircuit({
    title: { ar: 'خصائص الترانزستور BJT', en: 'BJT 2N2222 Characteristics' },
    tags: ['electronics1', 'bjt', '2N2222'],
    parts: [
      { id: 'VBB', type: 'VDC', x: 4, y: 10, params: { V: 5 } },
      { id: 'Rb', type: 'R', x: 10, y: 8, params: { R: 220000 } },
      { id: 'Q1', type: 'NPN', x: 15, y: 8, params: { model: '2N2222' } },
      { id: 'Rc', type: 'R', x: 16, y: 4, rot: 90, params: { R: 1000 } },
      { id: 'VCC', type: 'VDC', x: 22, y: 6, params: { V: 12 } },
      { id: 'GND1', type: 'GND', x: 16, y: 13 },
    ],
    connect: [
      ['VBB.p', 'Rb.a', 8],
      ['Rb.b', 'Q1.b'],
      ['VCC.p', 'Rc.a', 2],
      ['Rc.b', 'Q1.c'],
      ['VBB.n', 'GND1.g', 13],
      ['Q1.e', 'GND1.g'],
      ['VCC.n', 'GND1.g', 13],
    ],
    labels: [
      { net: 'vb', pin: 'Q1.b' },
      { net: 'vc', pin: 'Q1.c' },
    ],
    probes: [
      { id: 'P1', kind: 'dmm', target: { net: 'vc' }, ui: {} },
    ],
    sim: { mode: 'dc', dc: { source: 'VCC', start: 0, stop: 12, step: 0.25 } },
  }),
  steps: [
    {
      id: 'measure-vbe',
      text: {
        ar: 'قس جهد القاعدة-الباعث $V_{BE}$ عند العقدة `vb`.',
        en: 'Measure the base–emitter voltage $V_{BE}$ at node `vb`.',
      },
      hints: {
        ar: 'لوصلة سيليكونية منحازة أمامياً، يكون $V_{BE} \\approx 0.65\\text{–}0.73\\,\\text{V}$.',
        en: 'For a forward-biased silicon BE junction, $V_{BE} \\approx 0.65\\text{–}0.73\\,\\text{V}$.',
      },
      do: { highlight: ['Q1'], open: { kind: 'dmm', target: { net: 'vb' } } },
      check: { kind: 'measure', target: 'v:vb', expect: 0.68, tol: { abs: 0.1 }, unit: 'V' },
    },
    {
      id: 'measure-ib',
      text: {
        ar: 'قس تيار القاعدة $I_B$ المارّ عبر مقاومة القاعدة `Rb`.',
        en: 'Measure the base current $I_B$ flowing through `Rb`.',
      },
      hints: {
        ar: '$I_B = (5 - 0.68) / 220\\,\\text{k}\\Omega \\approx 19.6\\,\\mu\\text{A}$.',
        en: '$I_B = (5 - 0.68) / 220\\,\\text{k}\\Omega \\approx 19.6\\,\\mu\\text{A}$.',
      },
      do: { highlight: ['Rb'] },
      check: { kind: 'measure', target: 'i:Rb', expect: 19.6e-6, tol: { rel: 0.12 }, unit: 'A' },
    },
    {
      id: 'check-active-vce',
      text: {
        ar: 'قس جهد المجمّع-الباعث $V_{CE}$ عند العقدة `vc` وتأكّد من أنه في المنطقة الفعّالة ($1\\,\\text{V} < V_{CE} < 11\\,\\text{V}$).',
        en: 'Measure collector–emitter voltage $V_{CE}$ at `vc` and confirm active-mode operation ($1\\,\\text{V} < V_{CE} < 11\\,\\text{V}$).',
      },
      hints: {
        ar: 'تقع قيمة $V_{CE}$ عادةً بين $5\\,\\text{V}$ و $9\\,\\text{V}$ حسب قيمة $\\beta$ للترانزستور.',
        en: '$V_{CE}$ typically lies between $5\\,\\text{V}$ and $9\\,\\text{V}$ depending on the model’s $\\beta$.',
      },
      do: { highlight: ['Q1', 'Rc'], open: { kind: 'dmm', target: { net: 'vc' } } },
      check: {
        kind: 'analyze',
        target: 'v:vc',
        expect: {
          label: '1 V < Vce < 11 V',
          fn: (v) => Number.isFinite(v) && v > 1 && v < 11,
        },
        tol: {},
        unit: 'V',
      },
    },
    {
      id: 'check-ic-active',
      text: {
        ar: 'قس تيار المجمّع $I_C$ عبر `Rc` وتأكّد من تحقيق التكبير ($I_C > 1.5\\,\\text{mA}$).',
        en: 'Measure collector current $I_C$ through `Rc` and confirm amplification ($I_C > 1.5\\,\\text{mA}$).',
      },
      hints: {
        ar: 'مع $\\beta \\approx 100\\text{–}300$ وتيار قاعدة ~19.6 µA، يكون $I_C$ بحدود $2\\text{–}6\\,\\text{mA}$.',
        en: 'With $\\beta \\approx 100\\text{–}300$ and $I_B \\approx 19.6\\,\\mu\\text{A}$, $I_C$ is roughly $2\\text{–}6\\,\\text{mA}$.',
      },
      do: { highlight: ['Rc'] },
      check: {
        kind: 'analyze',
        target: 'i:Rc',
        expect: {
          label: '1.5 mA < Ic < 10 mA',
          fn: (i) => Number.isFinite(i) && i > 0.0015 && i < 0.01,
        },
        tol: {},
        unit: 'A',
      },
    },
  ],
  questions: [
    {
      q: {
        ar: 'إذا كان $I_B = 20\\,\\mu\\text{A}$ وكان تيار المجمّع المقاس $I_C = 4\\,\\text{mA}$، فكم يبلغ كسب التيار $\\beta_{DC}$؟',
        en: 'If $I_B = 20\\,\\mu\\text{A}$ and $I_C = 4\\,\\text{mA}$, what is the DC current gain $\\beta_{DC}$?',
      },
      answer: 200,
      tol: { rel: 0.05 },
      unit: '',
    },
    {
      q: {
        ar: 'كم تبلغ قيمة جهد التشبع التقريبية $V_{CE(\\text{sat})}$ لترانزستور السيليكون في حالة الإشباع التام؟',
        en: 'What is the typical saturation voltage $V_{CE(\\text{sat})}$ of a silicon BJT?',
      },
      answer: 0.2,
      tol: { abs: 0.1 },
      unit: 'V',
    },
  ],
};
