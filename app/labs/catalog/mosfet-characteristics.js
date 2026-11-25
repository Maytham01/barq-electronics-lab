import { buildCircuit } from './_builder.js';

export default {
  id: 'mosfet-characteristics',
  course: { ar: 'الإلكترونيات ٢', en: 'Electronics II' },
  courseId: 'electronics2',
  level: 3,
  minutes: 45,
  title: {
    ar: 'خصائص ترانزستور MOSFET قناة-N',
    en: 'N-Channel Enhancement MOSFET Characteristics',
  },
  summary: {
    ar: 'دراسة منطقتي التشغيل الخطية (الأومية) والتشبع لترانزستور NMOS 2N7000 والتحقق من العلاقة التربيعية للتيار.',
    en: 'Investigate the triode and saturation operating regions of a 2N7000 NMOS transistor and verify the square-law model.',
  },
  objectives: {
    ar: [
      'التحقّق من انعدام تيار البوابة المستمر $I_G \\approx 0$ للمدخل المعزول بالأكسيد.',
      'قياس نقطة التشغيل $(V_{DS}, I_D)$ والتحقّق من شرط التشبع $V_{DS} \\ge V_{GS} - V_{\\text{th}}$.',
      'رصد منحني $I_D$ مقابل $V_{DD}$ في المسح المستمر (DC Sweep).',
    ],
    en: [
      'Verify virtually zero DC gate current ($I_G \\approx 0$) due to the insulated gate oxide.',
      'Measure the operating point $(V_{DS}, I_D)$ and verify saturation $V_{DS} \\ge V_{GS} - V_{\\text{th}}$.',
      'Inspect the drain current curve vs. $V_{DD}$ via DC sweep.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر بوابة 2.5 V ومصدر مصرف 10 V', en: 'Gate 2.5 V & Drain 10 V Supplies' }, qty: 2 },
    { type: 'R', label: { ar: 'مقاومة بوابة 10 kΩ ومقاومة مصرف 220 Ω', en: 'Resistors 10 kΩ & 220 Ω' }, qty: 2 },
    { type: 'NMOS', label: { ar: 'ترانزستور NMOS 2N7000', en: 'NMOS Transistor 2N7000' }, qty: 1 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `في ترانزستور **NMOS من النوع التعزيزي**، تنشأ القناة الموصلة عندما يتجاوز جهد البوابة-المصدر جهد العتبة ($V_{GS} > V_{\\text{th}}$)، ويبقى تيار البوابة $I_G \\approx 0$.

تتوزّع منطقة التوصيل إلى:
- **المنطقة الخطية (الأومية):** $V_{DS} < V_{GS} - V_{\\text{th}}$
$$I_D = k_n \\left[(V_{GS} - V_{\\text{th}})V_{DS} - \\frac{1}{2}V_{DS}^2\\right]$$
- **منطقة التشبع:** $V_{DS} \\ge V_{GS} - V_{\\text{th}}$
$$I_D = \\frac{1}{2} k_n (V_{GS} - V_{\\text{th}})^2 (1 + \\lambda V_{DS})$$`,
    en: `In an **enhancement-mode NMOS**, an inversion channel forms once $V_{GS} > V_{\\text{th}}$, while DC gate current remains $I_G \\approx 0$.

Operation divides into two conduction regimes:
- **Triode (Ohmic) region:** $V_{DS} < V_{GS} - V_{\\text{th}}$
$$I_D = k_n \\left[(V_{GS} - V_{\\text{th}})V_{DS} - \\frac{1}{2}V_{DS}^2\\right]$$
- **Saturation region:** $V_{DS} \\ge V_{GS} - V_{\\text{th}}$
$$I_D = \\frac{1}{2} k_n (V_{GS} - V_{\\text{th}})^2 (1 + \\lambda V_{DS})$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'خصائص MOSFET', en: 'NMOS 2N7000 Characteristics' },
    tags: ['electronics2', 'mosfet', '2N7000'],
    parts: [
      { id: 'VG', type: 'VDC', x: 4, y: 10, params: { V: 2.5 } },
      { id: 'Rg', type: 'R', x: 10, y: 8, params: { R: 10000 } },
      { id: 'M1', type: 'NMOS', x: 15, y: 8, params: { model: '2N7000' } },
      { id: 'Rd', type: 'R', x: 16, y: 4, rot: 90, params: { R: 220 } },
      { id: 'VDD', type: 'VDC', x: 22, y: 6, params: { V: 10 } },
      { id: 'GND1', type: 'GND', x: 16, y: 13 },
    ],
    connect: [
      ['VG.p', 'Rg.a', 8],
      ['Rg.b', 'M1.g'],
      ['VDD.p', 'Rd.a', 2],
      ['Rd.b', 'M1.d'],
      ['VG.n', 'GND1.g', 13],
      ['M1.s', 'GND1.g'],
      ['VDD.n', 'GND1.g', 13],
    ],
    labels: [
      { net: 'vg', pin: 'M1.g' },
      { net: 'vd', pin: 'M1.d' },
    ],
    probes: [
      { id: 'P1', kind: 'dmm', target: { net: 'vd' }, ui: {} },
    ],
    sim: { mode: 'dc', dc: { source: 'VDD', start: 0, stop: 10, step: 0.2 } },
  }),
  steps: [
    {
      id: 'measure-vg',
      text: {
        ar: 'قس جهد البوابة `vg` وتحقّق من أنه يساوي جهد المصدر $V_G = 2.5\\,\\text{V}$ لعدم مرور تيار في `Rg`.',
        en: 'Measure gate voltage `vg` and confirm it equals $V_G = 2.5\\,\\text{V}$ because $I_G \\approx 0$.',
      },
      hints: {
        ar: 'بما أنّ $I_G = 0$ فلا يوجد هبوط جهد على المقاومة `Rg`.',
        en: 'Because $I_G = 0$, there is zero voltage drop across `Rg`.',
      },
      do: { highlight: ['Rg', 'M1'], open: { kind: 'dmm', target: { net: 'vg' } } },
      check: { kind: 'measure', target: 'v:vg', expect: 2.5, tol: { abs: 0.05 }, unit: 'V' },
    },
    {
      id: 'measure-ig',
      text: {
        ar: 'تحقّق من أن تيار البوابة $I_G$ عبر `Rg` شبه معدوم ($< 1\\,\\mu\\text{A}$).',
        en: 'Verify that DC gate current $I_G$ through `Rg` is negligible ($< 1\\,\\mu\\text{A}$).',
      },
      hints: {
        ar: 'الموسفت جهاز متحكَّم فيه بالجهد وممانعة دخله عالية جداً.',
        en: 'A MOSFET is voltage-controlled with ultra-high input impedance.',
      },
      do: { highlight: ['Rg'] },
      check: { kind: 'analyze', target: 'i:Rg', expect: 0, tol: { abs: 1e-6 }, unit: 'A' },
    },
    {
      id: 'measure-vd',
      text: {
        ar: 'قس جهد المصرف `vd` ($V_{DS}$) عند $V_{GS} = 2.5\\,\\text{V}$ وتأكّد من عمل الترانزستور في منطقة التشبع ($V_{DS} \\ge V_{GS} - V_{\\text{th}}$).',
        en: 'Measure drain voltage `vd` ($V_{DS}$) at $V_{GS} = 2.5\\,\\text{V}$ and verify saturation ($V_{DS} \\ge V_{GS} - V_{\\text{th}}$).',
      },
      hints: {
        ar: 'يمرّ تيار في المصرف مما يسبب هبوطاً للجهد عبر `Rd` فينخفض $V_{DS}$ دون $10\\,\\text{V}$.',
        en: 'Drain current creates a drop across `Rd`, pulling $V_{DS}$ below $10\\,\\text{V}$.',
      },
      do: { highlight: ['M1', 'Rd'], open: { kind: 'dmm', target: { net: 'vd' } } },
      check: {
        kind: 'measure',
        target: 'v:vd',
        expect: { label: '0.2 V < Vds < 9.5 V', fn: (v) => Number.isFinite(v) && v > 0.2 && v < 9.5 },
        tol: {},
        unit: 'V',
      },
    },
  ],
  questions: [
    {
      q: {
        ar: 'إذا كان جهد العتبة $V_{\\text{th}} = 2\\,\\text{V}$ وجهد البوابة $V_{GS} = 5\\,\\text{V}$، فما أقل قيمة لـ $V_{DS}$ تجعل الموسفت يدخل منطقة التشبع ($V_{DS(\\text{sat})} = V_{GS} - V_{\\text{th}}$)؟',
        en: 'If $V_{\\text{th}} = 2\\,\\text{V}$ and $V_{GS} = 5\\,\\text{V}$, what minimum $V_{DS}$ enters saturation ($V_{DS(\\text{sat})} = V_{GS} - V_{\\text{th}}$)?',
      },
      answer: 3.0,
      tol: { abs: 0.05 },
      unit: 'V',
    },
    {
      q: {
        ar: 'في منطقة التشبع (بإهمال $\\lambda$)، إذا تضاعف الجهد الفائض $(V_{GS} - V_{\\text{th}})$ إلى الضعف، فبكم يتضاعف تيار المصرف $I_D$؟',
        en: 'In saturation (neglecting $\\lambda$), if the overdrive voltage $(V_{GS} - V_{\\text{th}})$ doubles, by what factor does $I_D$ increase?',
      },
      answer: 4,
      tol: { abs: 0.05 },
      unit: '',
    },
  ],
};
