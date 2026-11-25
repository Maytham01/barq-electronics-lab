import { buildCircuit } from './_builder.js';

export default {
  id: 'counter-4bit-seg7',
  course: { ar: 'المنطق الرقمي', en: 'Digital Logic' },
  courseId: 'digital',
  level: 3,
  minutes: 50,
  title: {
    ar: 'العدّاد الثنائي ذو 4 بتات وشاشة 7 قطع',
    en: '4-Bit Binary Counter and 7-Segment Display',
  },
  summary: {
    ar: 'تحليل عمل العدّاد الثنائي التصاعدي ذي 4 بتات (MOD-16) ومتابعة تسلسل البتات $Q_3 Q_2 Q_1 Q_0$ مع العرض على شاشة 7 قطع.',
    en: 'Analyze a 4-bit binary up-counter (MOD-16), verify binary division ratios across $Q_3 Q_2 Q_1 Q_0$, and drive a 7-segment display.',
  },
  objectives: {
    ar: [
      'متابعة تسلسل العدّ الثنائي من `0000` (0) إلى `1111` (15) في العدّاد `COUNTER4`.',
      'التحقّق من أنّ تردد كل بت ينخفض إلى النصف مقارنةً بالبت الأدنى منه ($f_{Q_k} = f_{\\text{clk}} / 2^{k+1}$).',
      'فهم ربط مخارج العدّاد بمصابيح المنطق وشاشة السبع قطع `SEG7`.',
    ],
    en: [
      'Trace the binary counting sequence from `0000` (0) to `1111` (15) on `COUNTER4`.',
      'Verify binary frequency division at each bit ($f_{Q_k} = f_{\\text{clk}} / 2^{k+1}$).',
      'Drive logic indicators and a 7-segment display from counter outputs.',
    ],
  },
  equipment: [
    { type: 'CLOCK', label: { ar: 'ساعة نبضية 1 kHz', en: 'Clock Source 1 kHz' }, qty: 1 },
    { type: 'LOGICIN', label: { ar: 'مفتاح تصفير RST', en: 'Reset Toggle RST' }, qty: 1 },
    { type: 'COUNTER4', label: { ar: 'عدّاد ثنائي 4 بتات', en: '4-Bit Binary Counter' }, qty: 1 },
    { type: 'LOGICOUT', label: { ar: 'مصابيح بتات العدّ Q0..Q3', en: 'Bit Probes Q0..Q3' }, qty: 4 },
    { type: 'SEG7', label: { ar: 'شاشة 7 قطع', en: '7-Segment Display' }, qty: 1 },
  ],
  theory: {
    ar: `يمثّل **العدّاد الثنائي ذو 4 بتات** عدّاداً ذا معامل عدّ $\\text{MOD-}16$ ($2^4 = 16$ حالة من $0$ إلى $15$).
كلّ بت مخرج يعمل كمقسّم تردد للبت الذي يسبقه:
$$f_{Q_0} = \\frac{f_{\\text{clk}}}{2}, \\quad f_{Q_1} = \\frac{f_{\\text{clk}}}{4}, \\quad f_{Q_2} = \\frac{f_{\\text{clk}}}{8}, \\quad f_{Q_3} = \\frac{f_{\\text{clk}}}{16}$$

وتُعرض الحالات على مصابيح المنطق (\`Q3 Q2 Q1 Q0\`) وعلى شاشة 7 قطع لعرض التغيّر مع كل نبضة ساعة. عند تفعيل مدخل التصفير \`RST = 1\` يعود العدّاد فوراً إلى الصفر \`0000\`.`,
    en: `A **4-bit binary counter** implements a $\\text{MOD-}16$ state machine ($2^4 = 16$ states, $0$ through $15$).
Each output bit divides the input clock frequency by a power of two:
$$f_{Q_0} = \\frac{f_{\\text{clk}}}{2}, \\quad f_{Q_1} = \\frac{f_{\\text{clk}}}{4}, \\quad f_{Q_2} = \\frac{f_{\\text{clk}}}{8}, \\quad f_{Q_3} = \\frac{f_{\\text{clk}}}{16}$$

Asserting \`RST = 1\` clears all four bits synchronously/asynchronously back to \`0000\`.`,
  },
  circuit: buildCircuit({
    title: { ar: 'العداد 4 بتات وشاشة 7 قطع', en: '4-Bit Counter & 7-Segment' },
    tags: ['digital', 'counter', 'seg7'],
    parts: [
      { id: 'CLK', type: 'CLOCK', x: 2, y: 6, params: { f: 1000, duty: 0.5 } },
      { id: 'RST', type: 'LOGICIN', x: 2, y: 12, params: { value: 0 } },
      { id: 'U1', type: 'COUNTER4', x: 10, y: 9, params: { tpd: 10e-9 } },
      { id: 'L0', type: 'LOGICOUT', x: 18, y: 6 },
      { id: 'L1', type: 'LOGICOUT', x: 18, y: 8 },
      { id: 'L2', type: 'LOGICOUT', x: 18, y: 10 },
      { id: 'L3', type: 'LOGICOUT', x: 18, y: 12 },
      { id: 'DISP', type: 'SEG7', x: 26, y: 9, params: { common: 'cathode' } },
    ],
    connect: [
      ['CLK.y', 'U1.clk', 6],
      ['RST.y', 'U1.rst', 10],
      ['U1.q0', 'L0.a'],
      ['U1.q1', 'L1.a'],
      ['U1.q2', 'L2.a'],
      ['U1.q3', 'L3.a'],
    ],
    labels: [
      { net: 'clk', pin: 'CLK.y' },
      { net: 'rst', pin: 'RST.y' },
      { net: 'q0', pin: 'U1.q0' },
      { net: 'q1', pin: 'U1.q1' },
      { net: 'q2', pin: 'U1.q2' },
      { net: 'q3', pin: 'U1.q3' },
      { net: 'q0', pin: 'DISP.a' },
      { net: 'q1', pin: 'DISP.b' },
      { net: 'q2', pin: 'DISP.c' },
      { net: 'q3', pin: 'DISP.d' },
      { net: 'q0', pin: 'DISP.e' },
      { net: 'q1', pin: 'DISP.f' },
      { net: 'q2', pin: 'DISP.g' },
    ],
    probes: [
      { id: 'P1', kind: 'logic', target: { net: 'q0' }, ui: {} },
    ],
    sim: { mode: 'realtime', tstop: 0.016 },
  }),
  steps: [
    {
      id: 'calc-fq0',
      text: {
        ar: 'عند تردد ساعة $f_{\\text{clk}} = 1000\\,\\text{Hz}$، احسب تردد البت الأقل أهمية `q0` بالهرتز.',
        en: 'With a $1000\\,\\text{Hz}$ clock, compute the frequency of the least significant bit `q0` in Hz.',
      },
      hints: {
        ar: '$f_{Q_0} = 1000 / 2 = 500\\,\\text{Hz}$.',
        en: '$f_{Q_0} = 1000 / 2 = 500\\,\\text{Hz}$.',
      },
      do: { highlight: ['U1', 'L0'], open: { kind: 'logic', target: { net: 'q0' } } },
      check: { kind: 'answer', target: 'fq0', expect: 500, tol: { rel: 0.02 }, unit: 'Hz' },
    },
    {
      id: 'calc-fq3',
      text: {
        ar: 'احسب تردد البت الأكثر أهمية `q3` ($f_{\\text{clk}} / 16$) بالهرتز.',
        en: 'Compute the frequency of the most significant bit `q3` ($f_{\\text{clk}} / 16$) in Hz.',
      },
      hints: {
        ar: '$f_{Q_3} = 1000 / 16 = 62.5\\,\\text{Hz}$.',
        en: '$f_{Q_3} = 1000 / 16 = 62.5\\,\\text{Hz}$.',
      },
      do: { highlight: ['U1', 'L3'] },
      check: { kind: 'answer', target: 'fq3', expect: 62.5, tol: { rel: 0.02 }, unit: 'Hz' },
    },
    {
      id: 'test-reset',
      text: {
        ar: 'فعّل إشارة التصفير `RST = 1` للتحقّق من عودة البت `q0` إلى الصفر المنطقي `0`.',
        en: 'Assert reset (`RST = 1`) and verify `q0` resets to logic `0`.',
      },
      hints: {
        ar: 'عند `RST = 1` تتصفّر جميع المخارج $Q_3 Q_2 Q_1 Q_0 = 0000$.',
        en: 'When `RST = 1`, all outputs clear to `0000`.',
      },
      do: { highlight: ['RST', 'U1', 'DISP'], set: { part: 'RST', key: 'value', value: 1 } },
      check: { kind: 'answer', target: 'q0_rst', expect: 0, tol: { abs: 0 }, unit: '' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما أكبر عدد عشري يمكن أن يمثّله عدّاد ثنائي ذو 4 بتات قبل أن يلتفّ عائداً إلى الصفر؟',
        en: 'What is the maximum decimal count represented by a 4-bit binary counter before rolling over?',
      },
      answer: 15,
      tol: { abs: 0 },
      unit: '',
    },
    {
      q: {
        ar: 'لإظهار الرقم العشري `8` على شاشة 7 قطع (`a,b,c,d,e,f,g`)، كم قطعة (Segment) تكون مضاءة؟',
        en: 'To display decimal digit `8` on a 7-segment display, how many segments are lit?',
      },
      answer: 7,
      tol: { abs: 0 },
      unit: '',
    },
  ],
};
