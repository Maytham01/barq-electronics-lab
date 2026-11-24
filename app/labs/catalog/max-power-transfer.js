import { buildCircuit } from './_builder.js';

export default {
  id: 'max-power-transfer',
  course: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
  courseId: 'circuits1',
  level: 2,
  minutes: 40,
  title: {
    ar: 'مبرهنة أعظم نقل للقدرة',
    en: 'Maximum Power Transfer Theorem',
  },
  summary: {
    ar: 'إثبات أن الحمل يتسلّم أعظم قدرة عندما تساوي مقاومته مقاومة ثيفنن للمصدر، ودراسة منحنى القدرة والكفاءة.',
    en: 'Demonstrate that a resistive load receives maximum power when $R_L = R_{\\text{th}}$ and analyze efficiency.',
  },
  objectives: {
    ar: [
      'قياس جهد الحمل وتياره وقدرته عند مطابقة الحمل $R_L = R_{\\text{th}}$.',
      'التحقّق من قانون أعظم قدرة منقولة $P_{\\max} = \\frac{V_{\\text{th}}^2}{4 R_{\\text{th}}}$.',
      'حساب كفاءة نقل القدرة $\\eta$ عند نقطة الأعظمية.',
    ],
    en: [
      'Measure load voltage, current, and power at the matched condition $R_L = R_{\\text{th}}$.',
      'Verify the maximum power formula $P_{\\max} = \\frac{V_{\\text{th}}^2}{4 R_{\\text{th}}}$.',
      'Evaluate power transfer efficiency $\\eta$ at maximum power.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر جهد مستمر 10 V', en: 'DC Voltage Source 10 V' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة داخلية Rth = 1 kΩ', en: 'Source Resistance Rth = 1 kΩ' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة حمل RL = 1 kΩ', en: 'Load Resistor RL = 1 kΩ' }, qty: 1 },
    { type: 'DMM', label: { ar: 'مقياس متعدد رقمي', en: 'Digital Multimeter' }, qty: 1 },
  ],
  theory: {
    ar: `عند تغذية مقاومة حمل $R_L$ من مصدر مكافئ جهده $V_{\\text{th}}$ ومقاومته الداخلية $R_{\\text{th}}$، تكون القدرة المنقولة إلى الحمل:
$$P_L = I_L^2 R_L = \\left(\\frac{V_{\\text{th}}}{R_{\\text{th}} + R_L}\\right)^2 R_L$$

باشتقاق $P_L$ بالنسبة إلى $R_L$ ومساواته بالصفر نجد شرط أعظم نقل للقدرة:
$$R_L = R_{\\text{th}} \\implies P_{\\max} = \\frac{V_{\\text{th}}^2}{4 R_{\\text{th}}}$$

عند $V_{\\text{th}} = 10\\,\\text{V}$ و $R_{\\text{th}} = 1\\,\\text{k}\\Omega$:
$$P_{\\max} = \\frac{10^2}{4 \\times 1000} = 25\\,\\text{mW}, \\qquad \\eta = \\frac{P_L}{P_{\\text{total}}} = 50\\%$$`,
    en: `When a load resistor $R_L$ is driven by a Thevenin source $(V_{\\text{th}}, R_{\\text{th}})$, the power delivered to the load is:
$$P_L = I_L^2 R_L = \\left(\\frac{V_{\\text{th}}}{R_{\\text{th}} + R_L}\\right)^2 R_L$$

Setting $\\frac{dP_L}{dR_L} = 0$ yields the **maximum power transfer condition**:
$$R_L = R_{\\text{th}} \\implies P_{\\max} = \\frac{V_{\\text{th}}^2}{4 R_{\\text{th}}}$$

With $V_{\\text{th}} = 10\\,\\text{V}$ and $R_{\\text{th}} = 1\\,\\text{k}\\Omega$:
$$P_{\\max} = \\frac{10^2}{4 \\times 1000} = 25\\,\\text{mW}, \\qquad \\eta = \\frac{P_L}{P_{\\text{total}}} = 50\\%$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'أعظم نقل للقدرة', en: 'Maximum Power Transfer' },
    tags: ['circuits1', 'max-power'],
    parts: [
      { id: 'V1', type: 'VDC', x: 4, y: 8, params: { V: 10 } },
      { id: 'Rth', type: 'R', x: 10, y: 4, params: { R: 1000 } },
      { id: 'RL', type: 'R', x: 16, y: 8, rot: 90, params: { R: 1000 } },
      { id: 'GND1', type: 'GND', x: 4, y: 12 },
    ],
    connect: [
      ['V1.p', 'Rth.a', 4],
      ['Rth.b', 'RL.a', 4],
      ['V1.n', 'GND1.g'],
      ['RL.b', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vload', pin: 'RL.a' },
    ],
    sim: { mode: 'realtime', speed: 1 },
  }),
  steps: [
    {
      id: 'measure-vload',
      text: {
        ar: 'عند التطابق $R_L = R_{\\text{th}} = 1\\,\\text{k}\\Omega$، قس جهد الحمل $V_L$ عند العقدة `vload`.',
        en: 'At the matched load $R_L = R_{\\text{th}} = 1\\,\\text{k}\\Omega$, measure load voltage $V_L$ at `vload`.',
      },
      hints: {
        ar: 'ينقسم جهد المصدر بالتساوي: $V_L = 10 / 2 = 5\\,\\text{V}$.',
        en: 'The source voltage divides equally: $V_L = 10 / 2 = 5\\,\\text{V}$.',
      },
      do: { highlight: ['RL'], open: { kind: 'dmm', target: { net: 'vload' } } },
      check: { kind: 'measure', target: 'v:vload', expect: 5.0, tol: { rel: 0.02 }, unit: 'V' },
    },
    {
      id: 'measure-iload',
      text: {
        ar: 'قس تيار الحمل $I_L$ المارّ في `RL`.',
        en: 'Measure the load current $I_L$ through `RL`.',
      },
      hints: {
        ar: '$I_L = 10\\,\\text{V} / (1\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega) = 5\\,\\text{mA}$.',
        en: '$I_L = 10\\,\\text{V} / (1\\,\\text{k}\\Omega + 1\\,\\text{k}\\Omega) = 5\\,\\text{mA}$.',
      },
      do: { highlight: ['RL'] },
      check: { kind: 'measure', target: 'i:RL', expect: 0.005, tol: { rel: 0.03 }, unit: 'A' },
    },
    {
      id: 'calc-pmax',
      text: {
        ar: 'احسب القدرة العظمى المستلمة في الحمل $P_{\\max} = V_L \\cdot I_L$.',
        en: 'Calculate the maximum load power $P_{\\max} = V_L \\cdot I_L$.',
      },
      hints: {
        ar: '$P_{\\max} = 5\\,\\text{V} \\times 5\\,\\text{mA} = 25\\,\\text{mW} = 0.025\\,\\text{W}$.',
        en: '$P_{\\max} = 5\\,\\text{V} \\times 5\\,\\text{mA} = 25\\,\\text{mW} = 0.025\\,\\text{W}$.',
      },
      do: { highlight: ['Rth', 'RL'] },
      check: { kind: 'answer', target: 'pmax', expect: 0.025, tol: { rel: 0.03 }, unit: 'W' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'ما كفاءة نقل القدرة $\\eta$ (بالنسبة المئوية %) عند نقطة أعظم نقل للقدرة $R_L = R_{\\text{th}}$؟',
        en: 'What is the power transfer efficiency $\\eta$ (in %) at maximum power transfer $R_L = R_{\\text{th}}$?',
      },
      answer: 50,
      tol: { abs: 1 },
      unit: '%',
    },
    {
      q: {
        ar: 'إذا تغيّرت مقاومة الحمل إلى $R_L = 3\\,\\text{k}\\Omega$، فكم تصبح القدرة المنقولة إلى الحمل $P_L$؟',
        en: 'If the load resistance is changed to $R_L = 3\\,\\text{k}\\Omega$, what power $P_L$ is delivered to the load?',
      },
      answer: 0.01875,
      tol: { rel: 0.03 },
      unit: 'W',
    },
  ],
};
