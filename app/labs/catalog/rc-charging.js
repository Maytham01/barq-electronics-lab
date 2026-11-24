import { buildCircuit } from './_builder.js';

export default {
  id: 'rc-charging',
  course: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
  courseId: 'circuits1',
  level: 2,
  minutes: 45,
  title: {
    ar: 'شحن وتفريغ المكثّف في دائرة RC',
    en: 'RC Charging and Discharging Transient',
  },
  summary: {
    ar: 'قياس الثابت الزمني $\\tau = RC$ في الاستجابة العابرة لدائرة مقاومة ومكثّف ومقارنة المنحنى الأسي بالنظرية.',
    en: 'Measure the time constant $\\tau = RC$ in a first-order RC step response and compare exponential curves with theory.',
  },
  objectives: {
    ar: [
      'فهم الاستجابة العابرة من الرتبة الأولى لدائرة RC أثناء الشحن والتفريغ.',
      'قياس الثابت الزمني $\\tau$ عملياً عند بلوغ الجهد $63.2\\%$ من قيمته النهائية.',
      'التحقّق من وصول المكثّف إلى أكثر من $99\\%$ من الشحن الكامل بعد $5\\tau$.',
    ],
    en: [
      'Analyze the first-order transient step response of an RC network.',
      'Measure the time constant $\\tau = RC$ at $63.2\\%$ of the final voltage.',
      'Verify full charging ($>99\\%$) after five time constants ($5\\tau$).',
    ],
  },
  equipment: [
    { type: 'VPULSE', label: { ar: 'مولّد نبضات (0–5 V)', en: 'Pulse Source (0–5 V)' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة 1 kΩ', en: 'Resistor 1 kΩ' }, qty: 1 },
    { type: 'C', label: { ar: 'مكثّف 1 µF', en: 'Capacitor 1 µF' }, qty: 1 },
    { type: 'SCOPE', label: { ar: 'راسم إشارة (Oscilloscope)', en: 'Oscilloscope' }, qty: 1 },
  ],
  theory: {
    ar: `عند تطبيق جهد خطوة $V_s = 5\\,\\text{V}$ على دائرة $RC$ متوالية ومفرّغة ابتدائياً ($v_C(0) = 0$)، يُعطى جهد المكثّف بالمعادلة التفاضلية:
$$R C \\frac{dv_C}{dt} + v_C = V_s \\implies v_C(t) = V_s \\left(1 - e^{-t/\\tau}\\right)$$

حيث **الثابت الزمني** هو:
$$\\tau = R \\cdot C = 1\\,\\text{k}\\Omega \\times 1\\,\\mu\\text{F} = 1\\,\\text{ms}$$

عند $t = \\tau$:
$$v_C(\\tau) = 5 \\times (1 - e^{-1}) \\approx 0.6321 \\times 5 = 3.16\\,\\text{V}$$
وعند $t = 5\\tau = 5\\,\\text{ms}$ يبلغ الجهد $99.3\\%$ من $V_s$ ($4.966\\,\\text{V}$).`,
    en: `When a step voltage $V_s = 5\\,\\text{V}$ is applied to an initially uncharged series $RC$ circuit ($v_C(0) = 0$), the capacitor voltage obeys:
$$R C \\frac{dv_C}{dt} + v_C = V_s \\implies v_C(t) = V_s \\left(1 - e^{-t/\\tau}\\right)$$

where the **time constant** is:
$$\\tau = R \\cdot C = 1\\,\\text{k}\\Omega \\times 1\\,\\mu\\text{F} = 1\\,\\text{ms}$$

At $t = \\tau$:
$$v_C(\\tau) = 5 \\times (1 - e^{-1}) \\approx 0.6321 \\times 5 = 3.16\\,\\text{V}$$
After $5\\tau = 5\\,\\text{ms}$, the capacitor reaches $99.3\\%$ of its final value ($4.966\\,\\text{V}$).`,
  },
  circuit: buildCircuit({
    title: { ar: 'شحن وتفريغ RC', en: 'RC Charging Step Response' },
    tags: ['circuits1', 'rc', 'transient'],
    parts: [
      { id: 'V1', type: 'VPULSE', x: 4, y: 8, params: { V1: 0, V2: 5, TD: 0, TR: 1e-6, TF: 1e-6, PW: 0.02, PER: 0.04 } },
      { id: 'R1', type: 'R', x: 10, y: 4, params: { R: 1000 } },
      { id: 'C1', type: 'C', x: 16, y: 8, rot: 90, params: { C: 1e-6, ic: 0 } },
      { id: 'GND1', type: 'GND', x: 4, y: 12 },
    ],
    connect: [
      ['V1.p', 'R1.a', 4],
      ['R1.b', 'C1.a', 4],
      ['V1.n', 'GND1.g'],
      ['C1.b', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vc', pin: 'C1.a' },
    ],
    probes: [
      { id: 'P1', kind: 'scope', target: { net: 'vc' }, ui: {} },
    ],
    sim: { mode: 'tran', tstop: 0.01, tstep: 2e-5 },
  }),
  steps: [
    {
      id: 'calc-tau',
      text: {
        ar: 'احسب الثابت الزمني النظري $\\tau = R_1 C_1$ بالثواني (أو الملي ثانية مثل `1m`).',
        en: 'Calculate the theoretical time constant $\\tau = R_1 C_1$ (e.g. `1m` or `0.001`).',
      },
      hints: {
        ar: '$\\tau = 1000\\,\\Omega \\times 1\\times 10^{-6}\\,\\text{F} = 1\\,\\text{ms}$.',
        en: '$\\tau = 1000\\,\\Omega \\times 1\\times 10^{-6}\\,\\text{F} = 1\\,\\text{ms}$.',
      },
      do: { highlight: ['R1', 'C1'] },
      check: { kind: 'answer', target: 'tau', expect: 0.001, tol: { rel: 0.02 }, unit: 's' },
    },
    {
      id: 'measure-v-at-tau',
      text: {
        ar: 'افتح راسم الإشارة على المكثّف `vc` وقس الجهد $v_C(\\tau)$ عند الزمن $t = 1\\,\\text{ms}$.',
        en: 'Open the oscilloscope on `vc` and measure the capacitor voltage $v_C(\\tau)$ at $t = 1\\,\\text{ms}$.',
      },
      hints: {
        ar: '$v_C(\\tau) = 5 \\times 0.6321 = 3.16\\,\\text{V}$.',
        en: '$v_C(\\tau) = 5 \\times 0.6321 = 3.16\\,\\text{V}$.',
      },
      do: { highlight: ['C1'], open: { kind: 'scope', target: { net: 'vc' } } },
      check: { kind: 'measure', target: { analysis: 'tran', kind: 'v', net: 'vc', metric: 'at_t', t: 0.001 }, expect: 3.1606, tol: { rel: 0.04 }, unit: 'V' },
    },
    {
      id: 'measure-tau-from-scope',
      text: {
        ar: 'استخرج الثابت الزمني المقاس $\\tau$ من منحنى الشحن عند نقطة $63.2\\%$.',
        en: 'Extract the measured time constant $\\tau$ from the $63.2\\%$ point on the charging curve.',
      },
      hints: {
        ar: 'الزمن الذي يصل فيه الجهد إلى $3.16\\,\\text{V}$ هو $1\\,\\text{ms}$.',
        en: 'The time to reach $3.16\\,\\text{V}$ is $1\\,\\text{ms}$.',
      },
      do: { highlight: ['C1'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vc', metric: 'tau', stepTarget: 5.0 }, expect: 0.001, tol: { rel: 0.05 }, unit: 's' },
    },
    {
      id: 'measure-v-at-5tau',
      text: {
        ar: 'قس جهد المكثّف عند $t = 5\\tau = 5\\,\\text{ms}$ للتحقّق من اكتمال الشحن عملياً.',
        en: 'Measure $v_C$ at $t = 5\\tau = 5\\,\\text{ms}$ to verify near-complete charging.',
      },
      hints: {
        ar: '$v_C(5\\tau) = 5 (1 - e^{-5}) \\approx 4.97\\,\\text{V}$.',
        en: '$v_C(5\\tau) = 5 (1 - e^{-5}) \\approx 4.97\\,\\text{V}$.',
      },
      do: { highlight: ['C1'] },
      check: { kind: 'analyze', target: { analysis: 'tran', kind: 'v', net: 'vc', metric: 'at_t', t: 0.005 }, expect: 4.966, tol: { rel: 0.03 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'كم تبلغ القيمة الابتدائية لتيار الشحن $i_C(0^+)$ لحظة تطبيق الجهد $5\\,\\text{V}$؟',
        en: 'What is the initial charging current $i_C(0^+)$ right when the $5\\,\\text{V}$ step is applied?',
      },
      answer: 0.005,
      tol: { rel: 0.03 },
      unit: 'A',
    },
    {
      q: {
        ar: 'أثناء التفريغ من $5\\,\\text{V}$ عبر $R_1 = 1\\,\\text{k}\\Omega$، كم يكون $v_C$ بعد زمن $\\tau = 1\\,\\text{ms}$؟',
        en: 'During discharge from $5\\,\\text{V}$ through $R_1 = 1\\,\\text{k}\\Omega$, what is $v_C$ after $t = \\tau = 1\\,\\text{ms}$?',
      },
      answer: 1.8394,
      tol: { rel: 0.03 },
      unit: 'V',
    },
  ],
};
