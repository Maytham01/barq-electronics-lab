import { buildCircuit } from './_builder.js';

export default {
  id: 'flip-flops',
  course: { ar: 'المنطق الرقمي', en: 'Digital Logic' },
  courseId: 'digital',
  level: 2,
  minutes: 45,
  title: {
    ar: 'القلّابات المنطقية D و JK ومقسّم التردد',
    en: 'D & JK Flip-Flops and Frequency Division',
  },
  summary: {
    ar: 'دراسة عمل القلّاب D كعنصر ذاكرة متزامن مع الحافة الصاعدة للساعة، واستخدام القلّاب JK في وضع التبديل كمقسّم تردد على 2.',
    en: 'Verify positive-edge triggered D flip-flop latching and JK flip-flop toggle mode ($J=K=1$) as a divide-by-2 counter.',
  },
  objectives: {
    ar: [
      'التحقّق من انتقال قيمة الدخل $D$ إلى المخرج $Q$ عند الحافة الصاعدة لنبضة الساعة.',
      'ملاحظة تكامل المخرجين $Q$ و $\\overline{Q}$.',
      'تشغيل القلّاب JK في وضع التبديل ($J=K=1$) لقسمة تردد الساعة على $2$.',
    ],
    en: [
      'Verify that D flip-flop output $Q$ captures $D$ on the rising clock edge.',
      'Confirm complementary outputs $Q$ and $\\overline{Q}$.',
      'Operate a JK flip-flop in toggle mode ($J=K=1$) to divide clock frequency by $2$.',
    ],
  },
  equipment: [
    { type: 'CLOCK', label: { ar: 'مولّد ساعة 1 kHz', en: 'Clock Generator 1 kHz' }, qty: 1 },
    { type: 'LOGICIN', label: { ar: 'مداخل منطقية (D, J, K)', en: 'Logic Inputs (D, J, K)' }, qty: 3 },
    { type: 'DFF', label: { ar: 'قلّاب D متزامن', en: 'D Flip-Flop' }, qty: 1 },
    { type: 'JKFF', label: { ar: 'قلّاب JK', en: 'JK Flip-Flop' }, qty: 1 },
    { type: 'LOGIC', label: { ar: 'محلّل منطقي', en: 'Logic Analyzer' }, qty: 1 },
  ],
  theory: {
    ar: `**القلّاب D (Data / Delay Flip-Flop):** ينقل حالة الدخل $D$ إلى الخرج $Q$ فقط عند لحظة الحافة الصاعدة لنبضة الساعة \`CLK\`:
$$Q_{n+1} = D$$

**القلّاب JK:** يُزيل الحالة الممنوعة في قلّاب SR؛ فعند وضع $J = 1$ و $K = 1$ ينعكس الخرج عند كل حافة صاعدة (وضع التبديل Toggle):
$$Q_{n+1} = \\overline{Q_n} \\implies f_Q = \\frac{f_{\\text{clk}}}{2}$$`,
    en: `**D Flip-Flop:** Captures input $D$ onto output $Q$ strictly on the rising edge of \`CLK\`:
$$Q_{n+1} = D$$

**JK Flip-Flop:** Eliminates the invalid SR state; when $J = 1$ and $K = 1$, the output toggles on every rising clock edge, dividing frequency by two:
$$Q_{n+1} = \\overline{Q_n} \\implies f_Q = \\frac{f_{\\text{clk}}}{2}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'القلابات D و JK', en: 'D & JK Flip-Flops' },
    tags: ['digital', 'flip-flop', 'dff', 'jkff'],
    parts: [
      { id: 'CLK', type: 'CLOCK', x: 2, y: 9, params: { f: 1000, duty: 0.5 } },
      { id: 'IN_D', type: 'LOGICIN', x: 2, y: 4, params: { value: 1 } },
      { id: 'IN_J', type: 'LOGICIN', x: 2, y: 14, params: { value: 1 } },
      { id: 'IN_K', type: 'LOGICIN', x: 2, y: 18, params: { value: 1 } },
      { id: 'U_DFF', type: 'DFF', x: 12, y: 5, params: { tpd: 10e-9 } },
      { id: 'U_JK', type: 'JKFF', x: 12, y: 15, params: { tpd: 10e-9 } },
      { id: 'OUT_QD', type: 'LOGICOUT', x: 20, y: 4 },
      { id: 'OUT_QDN', type: 'LOGICOUT', x: 20, y: 7 },
      { id: 'OUT_QJK', type: 'LOGICOUT', x: 20, y: 14 },
      { id: 'OUT_QJKN', type: 'LOGICOUT', x: 20, y: 17 },
    ],
    connect: [
      ['IN_D.y', 'U_DFF.d'],
      ['CLK.y', [6, 9]],
      [[6, 9], 'U_DFF.clk', 6],
      [[6, 9], 'U_JK.clk', 15],
      ['IN_J.y', 'U_JK.j'],
      ['IN_K.y', 'U_JK.k', 17],
      ['U_DFF.q', 'OUT_QD.a'],
      ['U_DFF.qn', 'OUT_QDN.a'],
      ['U_JK.q', 'OUT_QJK.a'],
      ['U_JK.qn', 'OUT_QJKN.a'],
    ],
    labels: [
      { net: 'clk', pin: 'CLK.y' },
      { net: 'q_dff', pin: 'U_DFF.q' },
      { net: 'qn_dff', pin: 'U_DFF.qn' },
      { net: 'q_jk', pin: 'U_JK.q' },
    ],
    probes: [
      { id: 'P1', kind: 'logic', target: { net: 'q_jk' }, ui: {} },
    ],
    sim: { mode: 'realtime', tstop: 0.005 },
  }),
  steps: [
    {
      id: 'check-dff-q',
      text: {
        ar: 'بعد مرور نبضة ساعة واحدة مع $D = 1$، تحقّق من استقرار خرج القلّاب D (`q_dff`) عند المستوى العالي `1`.',
        en: 'After at least one rising clock edge with $D = 1$, verify `q_dff` latches HIGH (`1`).',
      },
      hints: {
        ar: '$Q_{n+1} = D = 1$.',
        en: '$Q_{n+1} = D = 1$.',
      },
      do: { highlight: ['U_DFF', 'OUT_QD'], open: { kind: 'logic', target: { net: 'q_dff' } } },
      check: { kind: 'measure', target: 'd:q_dff', expect: 1, tol: { abs: 0 }, unit: '' },
    },
    {
      id: 'check-dff-qn',
      text: {
        ar: 'تحقّق من قيمة المخرج المتمّم `qn_dff` عندما يكون `q_dff = 1`.',
        en: 'Verify the complementary output `qn_dff` when `q_dff = 1`.',
      },
      hints: {
        ar: 'المخرج المتمّم $\\overline{Q}$ يكون دائماً عكس $Q$ في الحالة المستقرة، أي `0`.',
        en: 'The complementary output $\\overline{Q}$ is the inverse of $Q$, so `0`.',
      },
      do: { highlight: ['OUT_QDN'] },
      check: { kind: 'measure', target: 'd:qn_dff', expect: 0, tol: { abs: 0 }, unit: '' },
    },
    {
      id: 'calc-jk-div2',
      text: {
        ar: 'بما أنّ ساعة الدخل ترددها $1\\,\\text{kHz}$ والقلّاب JK في وضع التبديل ($J=K=1$)، فما تردد المخرج `q_jk` بالهرتز؟',
        en: 'With a $1\\,\\text{kHz}$ clock and the JK flip-flop in toggle mode ($J=K=1$), what is the output frequency at `q_jk` in Hz?',
      },
      hints: {
        ar: 'ينقسم التردد على 2 في وضع التبديل: $1000 / 2 = 500\\,\\text{Hz}$.',
        en: 'Toggle mode divides frequency by 2: $1000 / 2 = 500\\,\\text{Hz}$.',
      },
      do: { highlight: ['U_JK', 'OUT_QJK'], open: { kind: 'logic', target: { net: 'q_jk' } } },
      check: { kind: 'answer', target: 'f_qjk', expect: 500, tol: { rel: 0.02 }, unit: 'Hz' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما عدد القلّابات المتسلسلة اللازمة لتقسيم تردد الساعة على $16$ ($2^N = 16$)؟',
        en: 'How many cascaded toggle flip-flops are needed to divide a clock frequency by $16$ ($2^N = 16$)?',
      },
      answer: 4,
      tol: { abs: 0 },
      unit: '',
    },
    {
      q: {
        ar: 'ما حالة خرج القلّاب JK إذا ضبطنا $J = 0$ و $K = 1$ (وضع التصفير Reset)؟',
        en: 'What is the next state $Q_{n+1}$ of a JK flip-flop when $J = 0$ and $K = 1$ (Reset)?',
      },
      answer: 0,
      tol: { abs: 0 },
      unit: '',
    },
  ],
};
