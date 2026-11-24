import { buildCircuit } from './_builder.js';

export default {
  id: 'diode-iv',
  course: { ar: 'الإلكترونيات ١', en: 'Electronics I' },
  courseId: 'electronics1',
  level: 2,
  minutes: 40,
  title: {
    ar: 'منحني الخصائص للثنائي السيليكوني (Diode I–V)',
    en: 'Silicon Diode I–V Characteristics',
  },
  summary: {
    ar: 'دراسة الخصائص غير الخطية للثنائي السيليكوني 1N4148 في الانحياز الأمامي والعكسي والتحقق من معادلة شوكلي.',
    en: 'Characterize the nonlinear forward and reverse behavior of a 1N4148 silicon diode and verify Shockley’s equation.',
  },
  objectives: {
    ar: [
      'قياس جهد العتبة الأمامي للثنائي السيليكوني ($V_D \\approx 0.65\\text{–}0.7\\,\\text{V}$).',
      'التحقّق من قانون شوكلي الأسيّ للتيار الأمامي $I_D = I_S (e^{V_D / n V_T} - 1)$.',
      'رسم منحني $I–V$ بواسطة راسم المنحنيات أو المسح المستمر (DC Sweep).',
    ],
    en: [
      'Measure the forward knee voltage of a silicon PN diode ($V_D \\approx 0.65\\text{–}0.7\\,\\text{V}$).',
      'Verify the exponential Shockley diode law $I_D = I_S (e^{V_D / n V_T} - 1)$.',
      'Inspect the I–V curve across reverse and forward bias using DC sweep / curve tracer.',
    ],
  },
  equipment: [
    { type: 'VDC', label: { ar: 'مصدر جهد متغيّر (5 V)', en: 'Variable DC Supply (5 V)' }, qty: 1 },
    { type: 'R', label: { ar: 'مقاومة تحديد التيار 1 kΩ', en: 'Current-Limiting Resistor 1 kΩ' }, qty: 1 },
    { type: 'D', label: { ar: 'ثنائي سيليكوني 1N4148', en: 'Silicon Diode 1N4148' }, qty: 1 },
    { type: 'CURVE', label: { ar: 'راسم منحنيات I–V', en: 'I–V Curve Tracer' }, qty: 1 },
  ],
  theory: {
    ar: `يتبع التيار المارّ في الثنائي الوصلي PN **معادلة شوكلي**:
$$I_D = I_S \\left(e^{\\frac{V_D}{n V_T}} - 1\\right), \\qquad V_T = \\frac{kT}{q} \\approx 25.85\\,\\text{mV} \\; (\\text{عند } 300\\,\\text{K})$$

في الانحياز الأمامي ($V_D > 0$) يتضاعف التيار أسّياً مع زيادة $V_D$، ويستقر جهد الثنائي السيليكوني عند حدود $0.65\\,\\text{V}$ إلى $0.7\\,\\text{V}$ عند تيارات الملي أمبير.
عند تطبيق $V_1 = 5\\,\\text{V}$ عبر مقاومة $R_1 = 1\\,\\text{k}\\Omega$:
$$I_D = \\frac{V_1 - V_D}{R_1} \\approx \\frac{5 - 0.65}{1\\,\\text{k}\\Omega} \\approx 4.35\\,\\text{mA}$$`,
    en: `The current through a PN-junction diode obeys the **Shockley diode equation**:
$$I_D = I_S \\left(e^{\\frac{V_D}{n V_T}} - 1\\right), \\qquad V_T = \\frac{kT}{q} \\approx 25.85\\,\\text{mV} \\; (\\text{at } 300\\,\\text{K})$$

Under forward bias ($V_D > 0$), current grows exponentially; for silicon diodes at milliampere currents, $V_D$ is typically $0.65\\,\\text{V}$ to $0.7\\,\\text{V}$.
With $V_1 = 5\\,\\text{V}$ and series resistor $R_1 = 1\\,\\text{k}\\Omega$:
$$I_D = \\frac{V_1 - V_D}{R_1} \\approx \\frac{5 - 0.65}{1\\,\\text{k}\\Omega} \\approx 4.35\\,\\text{mA}$$`,
  },
  circuit: buildCircuit({
    title: { ar: 'خصائص الثنائي I–V', en: 'Silicon Diode I-V' },
    tags: ['electronics1', 'diode', 'iv'],
    parts: [
      { id: 'V1', type: 'VDC', x: 4, y: 8, params: { V: 5 } },
      { id: 'R1', type: 'R', x: 10, y: 4, params: { R: 1000 } },
      { id: 'D1', type: 'D', x: 16, y: 8, rot: 90, params: { model: '1N4148' } },
      { id: 'GND1', type: 'GND', x: 4, y: 12 },
    ],
    connect: [
      ['V1.p', 'R1.a', 4],
      ['R1.b', 'D1.a', 4],
      ['V1.n', 'GND1.g'],
      ['D1.k', 'GND1.g', 12],
    ],
    labels: [
      { net: 'vin', pin: 'V1.p' },
      { net: 'vd', pin: 'D1.a' },
    ],
    probes: [
      { id: 'P1', kind: 'dmm', target: { net: 'vd' }, ui: {} },
    ],
    sim: { mode: 'dc', dc: { source: 'V1', start: -2, stop: 5, step: 0.05 } },
  }),
  steps: [
    {
      id: 'measure-vd',
      text: {
        ar: 'عند جهد تغذية $V_1 = 5\\,\\text{V}$، قس هبوط الجهد الأمامي على الثنائي $V_D$ عند العقدة `vd`.',
        en: 'With $V_1 = 5\\,\\text{V}$, measure the forward voltage drop $V_D$ across `D1` at node `vd`.',
      },
      hints: {
        ar: 'لثنائي `1N4148` عند ~4.3 mA يقع الجهد بين $0.62\\,\\text{V}$ و $0.72\\,\\text{V}$.',
        en: 'For a `1N4148` around 4.3 mA, $V_D$ lies between $0.62\\,\\text{V}$ and $0.72\\,\\text{V}$.',
      },
      do: { highlight: ['D1'], open: { kind: 'dmm', target: { net: 'vd' } } },
      check: { kind: 'measure', target: 'v:vd', expect: 0.655, tol: { abs: 0.08 }, unit: 'V' },
    },
    {
      id: 'measure-id',
      text: {
        ar: 'قس التيار الأمامي المارّ في الثنائي $I_D$ (هو نفسه تيار `R1`).',
        en: 'Measure the forward diode current $I_D$ (same as current through `R1`).',
      },
      hints: {
        ar: '$I_D = (5 - V_D) / 1\\,\\text{k}\\Omega \\approx 4.35\\,\\text{mA}$.',
        en: '$I_D = (5 - V_D) / 1\\,\\text{k}\\Omega \\approx 4.35\\,\\text{mA}$.',
      },
      do: { highlight: ['R1', 'D1'] },
      check: { kind: 'measure', target: 'i:R1', expect: 0.00435, tol: { rel: 0.05 }, unit: 'A' },
    },
    {
      id: 'check-reverse',
      text: {
        ar: 'في المسح المستمر (DC Sweep) عند جهد عكسي $V_1 = -2\\,\\text{V}$، ما القيمة التقريبية لجهد الأنود `vd`؟',
        en: 'From the DC sweep at reverse bias $V_1 = -2\\,\\text{V}$, what is the anode voltage at `vd`?',
      },
      hints: {
        ar: 'في الانحياز العكسي يكاد لا يمر تيار، لذا يظهر كامل الجهد $-2\\,\\text{V}$ على الثنائي.',
        en: 'In reverse bias virtually zero current flows, so `vd` sits at $-2\\,\\text{V}$.',
      },
      do: { highlight: ['D1'], open: { kind: 'curve', target: { part: 'D1' } } },
      check: { kind: 'analyze', target: { analysis: 'dc', kind: 'v', net: 'vd', metric: 'at_x', x: -2 }, expect: -2.0, tol: { abs: 0.05 }, unit: 'V' },
    },
  ],
  questions: [
    {
      q: {
        ar: 'لماذا نضع المقاومة $R_1$ على التوالي مع الثنائي عند تغذيته بمصدر جهد مستمر؟ أجب بمقاومة `1k` أو قياس التيار لو حذفت $R_1$: في الدائرة الحالية، ما القدرة المستهلكة في الثنائي $P_D = V_D \\cdot I_D$ تقريباً؟',
        en: 'In this circuit at $V_1 = 5\\,\\text{V}$, what is the approximate power dissipated in the diode $P_D = V_D \\cdot I_D$?',
      },
      answer: 0.00285,
      tol: { rel: 0.15 },
      unit: 'W',
    },
    {
      q: {
        ar: 'عند زيادة جهد المصدر من $5\\,\\text{V}$ إلى $10\\,\\text{V}$، يرتفع التيار إلى الضعف تقريباً (~9.3 mA)؛ بكم سيزداد جهد الثنائي $V_D$ وفقاً للتقريب الأسي ($n V_T \\ln 2$)؟',
        en: 'When $V_1$ doubles current from ~4.35 mA to ~9.3 mA, by roughly how much does $V_D$ increase ($n V_T \\ln(2.14)$)?',
      },
      answer: 0.035,
      tol: { abs: 0.02 },
      unit: 'V',
    },
  ],
};
