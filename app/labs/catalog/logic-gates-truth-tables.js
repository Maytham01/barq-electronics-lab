import { buildCircuit } from './_builder.js';

export default {
  id: 'logic-gates-truth-tables',
  course: { ar: 'المنطق الرقمي', en: 'Digital Logic' },
  courseId: 'digital',
  level: 1,
  minutes: 35,
  title: {
    ar: 'البوابات المنطقية وجداول الحقيقة',
    en: 'Basic Logic Gates and Truth Tables',
  },
  summary: {
    ar: 'التحقّق عملياً من جداول الحقيقة لبوابات AND و OR و NAND و XOR و NOT واستخلاص التعابير البولية.',
    en: 'Verify truth tables for AND, OR, NAND, XOR, and NOT gates interactively using digital inputs and logic probes.',
  },
  objectives: {
    ar: [
      'بناء جداول الحقيقة للبوابات الأساسية والمشتقّة ($AND, OR, NAND, XOR, NOT$).',
      'التمييز بين بوابة OR وبوابة XOR (بوابة الاختلاف) عند الدخل $(1, 1)$.',
      'التحقّق من قانون دي مورغان عملياً عبر البوابات العاكسة.',
    ],
    en: [
      'Verify truth tables of fundamental and universal logic gates ($AND, OR, NAND, XOR, NOT$).',
      'Distinguish inclusive OR from exclusive XOR when both inputs are HIGH $(1, 1)$.',
      'Confirm logic inversion and NAND universality.',
    ],
  },
  equipment: [
    { type: 'LOGICIN', label: { ar: 'مفتاح دخل منطقي (A, B)', en: 'Logic Input Toggle (A, B)' }, qty: 2 },
    { type: 'AND', label: { ar: 'بوابة AND', en: 'AND Gate' }, qty: 1 },
    { type: 'OR', label: { ar: 'بوابة OR', en: 'OR Gate' }, qty: 1 },
    { type: 'NAND', label: { ar: 'بوابة NAND', en: 'NAND Gate' }, qty: 1 },
    { type: 'XOR', label: { ar: 'بوابة XOR', en: 'XOR Gate' }, qty: 1 },
    { type: 'NOT', label: { ar: 'بوابة عاكسة NOT', en: 'Inverter (NOT)' }, qty: 1 },
    { type: 'LOGICOUT', label: { ar: 'مصباح خرج منطقي', en: 'Logic Output Probe' }, qty: 5 },
  ],
  theory: {
    ar: `تُعرّف البوابات المنطقية دوالاً ثنائية على المجموعة $\\{0, 1\\}$:
- **AND ($Y = A \\cdot B$):** تخرج $1$ فقط عندما يكون كلا المدخلين $1$.
- **OR ($Y = A + B$):** تخرج $1$ إذا كان أحد المدخلين على الأقل $1$.
- **NAND ($Y = \\overline{A \\cdot B}$):** معكوس AND؛ تخرج $0$ فقط عند $(1,1)$، وتُعدّ بوابة شاملة.
- **XOR ($Y = A \\oplus B$):** تخرج $1$ عندما **يختلف** المدخلان ($A \\neq B$)، وتُستخدم في دوال الجمع وكشف التكافؤ.`,
    en: `Digital logic gates implement Boolean functions over $\\{0, 1\\}$:
- **AND ($Y = A \\cdot B$):** HIGH only when both inputs are HIGH.
- **OR ($Y = A + B$):** HIGH if at least one input is HIGH.
- **NAND ($Y = \\overline{A \\cdot B}$):** Inverted AND (universal gate); LOW only at $(1, 1)$.
- **XOR ($Y = A \\oplus B$):** HIGH only when inputs **differ** ($A \\neq B$), fundamental to binary adders and parity checks.`,
  },
  circuit: buildCircuit({
    title: { ar: 'جداول حقيقة البوابات المنطقية', en: 'Logic Gates Truth Tables' },
    tags: ['digital', 'gates', 'truth-table'],
    parts: [
      { id: 'IN_A', type: 'LOGICIN', x: 2, y: 4, params: { value: 1 } },
      { id: 'IN_B', type: 'LOGICIN', x: 2, y: 12, params: { value: 0 } },
      { id: 'G_AND', type: 'AND', x: 12, y: 4, params: { tpd: 10e-9, family: 'cmos5' } },
      { id: 'G_OR', type: 'OR', x: 12, y: 9, params: { tpd: 10e-9, family: 'cmos5' } },
      { id: 'G_NAND', type: 'NAND', x: 12, y: 14, params: { tpd: 10e-9, family: 'cmos5' } },
      { id: 'G_XOR', type: 'XOR', x: 12, y: 19, params: { tpd: 10e-9, family: 'cmos5' } },
      { id: 'G_NOT', type: 'NOT', x: 12, y: 24, params: { tpd: 10e-9, family: 'cmos5' } },
      { id: 'OUT_AND', type: 'LOGICOUT', x: 20, y: 4 },
      { id: 'OUT_OR', type: 'LOGICOUT', x: 20, y: 9 },
      { id: 'OUT_NAND', type: 'LOGICOUT', x: 20, y: 14 },
      { id: 'OUT_XOR', type: 'LOGICOUT', x: 20, y: 19 },
      { id: 'OUT_NOT', type: 'LOGICOUT', x: 20, y: 24 },
    ],
    connect: [
      ['IN_A.y', [6, 4]],
      [[6, 4], 'G_AND.a', 3],
      [[6, 4], 'G_OR.a', 8],
      [[6, 4], 'G_NAND.a', 13],
      [[6, 4], 'G_XOR.a', 18],
      [[6, 4], 'G_NOT.a', 24],
      ['IN_B.y', [5, 12]],
      [[5, 12], 'G_AND.b', 5],
      [[5, 12], 'G_OR.b', 10],
      [[5, 12], 'G_NAND.b', 15],
      [[5, 12], 'G_XOR.b', 20],
      ['G_AND.y', 'OUT_AND.a'],
      ['G_OR.y', 'OUT_OR.a'],
      ['G_NAND.y', 'OUT_NAND.a'],
      ['G_XOR.y', 'OUT_XOR.a'],
      ['G_NOT.y', 'OUT_NOT.a'],
    ],
    labels: [
      { net: 'A', pin: 'IN_A.y' },
      { net: 'B', pin: 'IN_B.y' },
      { net: 'y_and', pin: 'G_AND.y' },
      { net: 'y_or', pin: 'G_OR.y' },
      { net: 'y_nand', pin: 'G_NAND.y' },
      { net: 'y_xor', pin: 'G_XOR.y' },
      { net: 'y_not', pin: 'G_NOT.y' },
    ],
    sim: { mode: 'realtime', tstop: 1e-4 },
  }),
  steps: [
    {
      id: 'check-and-10',
      text: {
        ar: 'عند الدخل $(A=1, B=0)$، تحقّق من خرج بوابة AND (`y_and`).',
        en: 'With inputs $(A=1, B=0)$, observe the AND gate output (`y_and`).',
      },
      hints: {
        ar: '$1 \\cdot 0 = 0$.',
        en: '$1 \\cdot 0 = 0$.',
      },
      do: { highlight: ['G_AND', 'OUT_AND'] },
      check: { kind: 'measure', target: 'd:y_and', expect: 0, tol: { abs: 0 }, unit: '' },
    },
    {
      id: 'check-xor-10',
      text: {
        ar: 'عند نفس الدخل $(A=1, B=0)$، تحقّق من خرج بوابة XOR (`y_xor`).',
        en: 'With the same inputs $(A=1, B=0)$, check the XOR gate output (`y_xor`).',
      },
      hints: {
        ar: 'لأن $A \\neq B$ فإن $1 \\oplus 0 = 1$.',
        en: 'Since $A \\neq B$, $1 \\oplus 0 = 1$.',
      },
      do: { highlight: ['G_XOR', 'OUT_XOR'] },
      check: { kind: 'measure', target: 'd:y_xor', expect: 1, tol: { abs: 0 }, unit: '' },
    },
    {
      id: 'check-nand-10',
      text: {
        ar: 'تحقّق من خرج بوابة NAND (`y_nand`) عند $(A=1, B=0)$.',
        en: 'Verify the NAND gate output (`y_nand`) at $(A=1, B=0)$.',
      },
      hints: {
        ar: '$\\overline{1 \\cdot 0} = 1$.',
        en: '$\\overline{1 \\cdot 0} = 1$.',
      },
      do: { highlight: ['G_NAND', 'OUT_NAND'] },
      check: { kind: 'measure', target: 'd:y_nand', expect: 1, tol: { abs: 0 }, unit: '' },
    },
    {
      id: 'toggle-b-11',
      text: {
        ar: 'غيّر الدخل `IN_B` إلى `1` ليصبح الدخل $(A=1, B=1)$، ثم أجب: ما خرج بوابة XOR عند $(1,1)$؟',
        en: 'Toggle `IN_B` to `1` so inputs are $(A=1, B=1)$. What is the XOR output?',
      },
      hints: {
        ar: 'عند تساوي المدخلين $(1,1)$ تخرج XOR قيمة `0` (عكس OR التي تخرج `1`).',
        en: 'When inputs are equal $(1,1)$, XOR outputs `0` (unlike inclusive OR which outputs `1`).',
      },
      do: { highlight: ['IN_B', 'G_XOR'], set: { part: 'IN_B', key: 'value', value: 1 } },
      check: { kind: 'answer', target: 'xor_11', expect: 0, tol: { abs: 0 }, unit: '' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'كم عدداً من حالات الدخل في جدول حقيقة بوابة ذات 3 مداخل ($2^3$)؟',
        en: 'How many input combinations exist in the truth table of a 3-input gate ($2^3$)?',
      },
      answer: 8,
      tol: { abs: 0 },
      unit: '',
    },
    {
      q: {
        ar: 'عند $(A=1, B=1)$، ما خرج بوابة NAND؟',
        en: 'At $(A=1, B=1)$, what is the output of a NAND gate?',
      },
      answer: 0,
      tol: { abs: 0 },
      unit: '',
    },
  ],
};
