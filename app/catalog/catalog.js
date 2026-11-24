/**
 * BARQ Part Catalog (CONTRACT §3).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 *
 * Every entry defines:
 *   type, domain, category, name:{ar,en}, prefix,
 *   pins:[{id, x, y, name?:{ar,en}, digital?:true, dir?}],
 *   bbox:{x, y, w, h},
 *   params:[{key, kind, unit?, default, min?, max?, log?, options?, label:{ar,en}, live?}],
 *   interactive?:'toggle'|'press'|'knob'
 */

export const GRID = 1;

export const CATEGORIES = Object.freeze([
  { id: 'passive',    name: { ar: 'عناصر خاملة',      en: 'Passive' } },
  { id: 'sources',    name: { ar: 'مصادر',            en: 'Sources' } },
  { id: 'semis',      name: { ar: 'أشباه الموصّلات',  en: 'Semiconductors' } },
  { id: 'ics',        name: { ar: 'دوائر متكاملة',    en: 'ICs' } },
  { id: 'logic',      name: { ar: 'بوابات ومنطق رقمي', en: 'Digital Logic' } },
  { id: 'io',         name: { ar: 'مفاتيح وإخراج',    en: 'Switches & I/O' } },
  { id: 'instrument', name: { ar: 'أجهزة قياس',       en: 'Instruments' } },
  { id: 'meta',       name: { ar: 'مرجع وتوصيل',      en: 'Meta & Nets' } },
]);

const DIGITAL_FAMILY_PARAM = {
  key: 'family',
  kind: 'enum',
  default: 'cmos5',
  options: ['cmos5', 'ttl', 'cmos33'],
  label: { ar: 'عائلة المنطق', en: 'Logic Family' },
};

const TPD_PARAM = (def = 10e-9) => ({
  key: 'tpd',
  kind: 'number',
  unit: 's',
  default: def,
  min: 0,
  max: 1,
  log: true,
  label: { ar: 'زمن التأخير', en: 'Propagation Delay' },
});

const rawCatalog = {
  // ── Meta & Nets ──────────────────────────────────────────────────────────────────────────────
  GND: {
    type: 'GND',
    domain: 'meta',
    category: 'meta',
    name: { ar: 'أرضي', en: 'Ground' },
    prefix: 'GND',
    pins: [
      { id: 'g', x: 0, y: 0, name: { ar: 'أرضي', en: 'GND' }, dir: 'power' },
    ],
    bbox: { x: -1, y: 0, w: 2, h: 2 },
    params: [],
  },

  VCC: {
    type: 'VCC',
    domain: 'meta',
    category: 'meta',
    name: { ar: 'تغذية موجبة (VCC)', en: 'Supply Rail (VCC)' },
    prefix: 'VCC',
    pins: [
      { id: 'n', x: 0, y: 0, name: { ar: 'جهد التغذية', en: 'Supply' }, dir: 'power' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 2 },
    params: [
      {
        key: 'V',
        kind: 'number',
        unit: 'V',
        default: 5,
        min: -1000,
        max: 1000,
        live: true,
        label: { ar: 'الجهد', en: 'Voltage' },
      },
    ],
  },

  LABEL: {
    type: 'LABEL',
    domain: 'meta',
    category: 'meta',
    name: { ar: 'تسمية عقدة', en: 'Net Label' },
    prefix: 'L',
    pins: [
      { id: 'n', x: 0, y: 0, name: { ar: 'العقدة', en: 'Net' }, dir: 'bidir' },
    ],
    bbox: { x: 0, y: -1, w: 3, h: 2 },
    params: [
      {
        key: 'name',
        kind: 'string',
        default: 'NET1',
        label: { ar: 'اسم العقدة', en: 'Net Name' },
      },
    ],
  },

  // ── Passive Components ───────────────────────────────────────────────────────────────────────
  R: {
    type: 'R',
    domain: 'analog',
    category: 'passive',
    name: { ar: 'مقاومة', en: 'Resistor' },
    prefix: 'R',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'طرف أ', en: 'A' }, dir: 'bidir' },
      { id: 'b', x: 2, y: 0, name: { ar: 'طرف ب', en: 'B' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'R',
        kind: 'number',
        unit: 'Ω',
        default: 1000,
        min: 1e-6,
        max: 1e12,
        log: true,
        live: true,
        label: { ar: 'المقاومة', en: 'Resistance' },
      },
    ],
  },

  POT: {
    type: 'POT',
    domain: 'analog',
    category: 'passive',
    name: { ar: 'مقاومة متغيّرة', en: 'Potentiometer' },
    prefix: 'POT',
    interactive: 'knob',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'طرف أ', en: 'A' }, dir: 'bidir' },
      { id: 'w', x: 0, y: -2, name: { ar: 'المنزلق', en: 'Wiper' }, dir: 'bidir' },
      { id: 'b', x: 2, y: 0, name: { ar: 'طرف ب', en: 'B' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 3 },
    params: [
      {
        key: 'R',
        kind: 'number',
        unit: 'Ω',
        default: 10000,
        min: 1,
        max: 1e9,
        log: true,
        label: { ar: 'المقاومة الكلية', en: 'Total Resistance' },
      },
      {
        key: 'pos',
        kind: 'number',
        unit: '',
        default: 0.5,
        min: 0,
        max: 1,
        live: true,
        label: { ar: 'موضع المنزلق', en: 'Wiper Position' },
      },
    ],
  },

  C: {
    type: 'C',
    domain: 'analog',
    category: 'passive',
    name: { ar: 'مكثّف', en: 'Capacitor' },
    prefix: 'C',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'طرف أ', en: 'A' }, dir: 'bidir' },
      { id: 'b', x: 2, y: 0, name: { ar: 'طرف ب', en: 'B' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'C',
        kind: 'number',
        unit: 'F',
        default: 1e-6,
        min: 1e-15,
        max: 100,
        log: true,
        label: { ar: 'السعة', en: 'Capacitance' },
      },
      {
        key: 'ic',
        kind: 'number',
        unit: 'V',
        default: 0,
        min: -1e4,
        max: 1e4,
        label: { ar: 'الجهد الابتدائي', en: 'Initial Voltage' },
      },
    ],
  },

  CPOL: {
    type: 'CPOL',
    domain: 'analog',
    category: 'passive',
    name: { ar: 'مكثّف مستقطَب', en: 'Electrolytic Capacitor' },
    prefix: 'C',
    pins: [
      { id: 'p', x: -2, y: 0, name: { ar: 'الموجب (+)', en: 'Positive (+)' }, dir: 'bidir' },
      { id: 'n', x: 2, y: 0, name: { ar: 'السالب (−)', en: 'Negative (−)' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'C',
        kind: 'number',
        unit: 'F',
        default: 10e-6,
        min: 1e-12,
        max: 100,
        log: true,
        label: { ar: 'السعة', en: 'Capacitance' },
      },
      {
        key: 'ic',
        kind: 'number',
        unit: 'V',
        default: 0,
        min: -1e4,
        max: 1e4,
        label: { ar: 'الجهد الابتدائي', en: 'Initial Voltage' },
      },
      {
        key: 'vmax',
        kind: 'number',
        unit: 'V',
        default: 25,
        min: 0.1,
        max: 1000,
        label: { ar: 'الجهد الأقصى', en: 'Max Voltage' },
      },
    ],
  },

  L: {
    type: 'L',
    domain: 'analog',
    category: 'passive',
    name: { ar: 'ملف حثّي', en: 'Inductor' },
    prefix: 'L',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'طرف أ', en: 'A' }, dir: 'bidir' },
      { id: 'b', x: 2, y: 0, name: { ar: 'طرف ب', en: 'B' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'L',
        kind: 'number',
        unit: 'H',
        default: 1e-3,
        min: 1e-12,
        max: 1e6,
        log: true,
        label: { ar: 'الحثّ', en: 'Inductance' },
      },
      {
        key: 'ic',
        kind: 'number',
        unit: 'A',
        default: 0,
        min: -1e4,
        max: 1e4,
        label: { ar: 'التيار الابتدائي', en: 'Initial Current' },
      },
      {
        key: 'Rs',
        kind: 'number',
        unit: 'Ω',
        default: 0,
        min: 0,
        max: 1e6,
        label: { ar: 'مقاومة الملف', en: 'Series Resistance' },
      },
    ],
  },

  XFMR: {
    type: 'XFMR',
    domain: 'analog',
    category: 'passive',
    name: { ar: 'محوّل كهربائي', en: 'Transformer' },
    prefix: 'T',
    pins: [
      { id: 'p1', x: -2, y: -1, name: { ar: 'ابتدائي +', en: 'Primary 1' }, dir: 'bidir' },
      { id: 'p2', x: -2, y: 1,  name: { ar: 'ابتدائي −', en: 'Primary 2' }, dir: 'bidir' },
      { id: 's1', x: 2,  y: -1, name: { ar: 'ثانوي +',   en: 'Secondary 1' }, dir: 'bidir' },
      { id: 's2', x: 2,  y: 1,  name: { ar: 'ثانوي −',   en: 'Secondary 2' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 4 },
    params: [
      {
        key: 'Lp',
        kind: 'number',
        unit: 'H',
        default: 10e-3,
        min: 1e-9,
        max: 1e4,
        log: true,
        label: { ar: 'حثّ الابتدائي', en: 'Primary Inductance' },
      },
      {
        key: 'n',
        kind: 'number',
        unit: '',
        default: 1,
        min: 1e-3,
        max: 1e3,
        log: true,
        label: { ar: 'نسبة التحويل (Ns/Np)', en: 'Turns Ratio (Ns/Np)' },
      },
      {
        key: 'k',
        kind: 'number',
        unit: '',
        default: 0.999,
        min: 0,
        max: 0.99999,
        label: { ar: 'معامل الاقتران', en: 'Coupling (k)' },
      },
    ],
  },

  // ── Sources ──────────────────────────────────────────────────────────────────────────────────
  VDC: {
    type: 'VDC',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر جهد مستمر', en: 'DC Voltage Source' },
    prefix: 'V',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'الموجب (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'السالب (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      {
        key: 'V',
        kind: 'number',
        unit: 'V',
        default: 5,
        min: -1e5,
        max: 1e5,
        live: true,
        label: { ar: 'الجهد', en: 'Voltage' },
      },
    ],
  },

  BAT: {
    type: 'BAT',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'بطارية', en: 'Battery' },
    prefix: 'BAT',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'الموجب (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'السالب (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      {
        key: 'V',
        kind: 'number',
        unit: 'V',
        default: 9,
        min: 0,
        max: 1000,
        live: true,
        label: { ar: 'القوة الدافعة', en: 'Voltage' },
      },
      {
        key: 'Rint',
        kind: 'number',
        unit: 'Ω',
        default: 0.5,
        min: 0,
        max: 1e6,
        label: { ar: 'المقاومة الداخلية', en: 'Internal Resistance' },
      },
    ],
  },

  IDC: {
    type: 'IDC',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر تيار مستمر', en: 'DC Current Source' },
    prefix: 'I',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'المدخل (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'المخرج (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      {
        key: 'I',
        kind: 'number',
        unit: 'A',
        default: 0.01,
        min: -1e4,
        max: 1e4,
        live: true,
        label: { ar: 'التيار', en: 'Current' },
      },
    ],
  },

  VSIN: {
    type: 'VSIN',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر جهد جيبي', en: 'Sine Voltage Source' },
    prefix: 'V',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'الموجب (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'السالب (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      { key: 'VO',    kind: 'number', unit: 'V',  default: 0,    min: -1e4, max: 1e4, label: { ar: 'إزاحة مستمرة', en: 'DC Offset' } },
      { key: 'VA',    kind: 'number', unit: 'V',  default: 5,    min: 0,    max: 1e4, label: { ar: 'السعة',        en: 'Amplitude' } },
      { key: 'f',     kind: 'number', unit: 'Hz', default: 1000, min: 0,    max: 1e11, log: true, label: { ar: 'التردد', en: 'Frequency' } },
      { key: 'phase', kind: 'number', unit: '°',  default: 0,    min: -360, max: 360, label: { ar: 'الطور',        en: 'Phase' } },
      { key: 'td',    kind: 'number', unit: 's',  default: 0,    min: 0,    max: 1e4, label: { ar: 'تأخير البدء',  en: 'Delay' } },
      { key: 'acmag', kind: 'number', unit: 'V',  default: 1,    min: 0,    max: 1e4, label: { ar: 'سعة التحليل الترددي', en: 'AC Magnitude' } },
    ],
  },

  VPULSE: {
    type: 'VPULSE',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر نبضات', en: 'Pulse Voltage Source' },
    prefix: 'V',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'الموجب (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'السالب (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      { key: 'V1',  kind: 'number', unit: 'V', default: 0,      min: -1e4, max: 1e4, label: { ar: 'الجهد الأول',  en: 'Initial Voltage' } },
      { key: 'V2',  kind: 'number', unit: 'V', default: 5,      min: -1e4, max: 1e4, label: { ar: 'جهد النبضة',   en: 'Pulsed Voltage' } },
      { key: 'TD',  kind: 'number', unit: 's', default: 0,      min: 0,    max: 1e4, label: { ar: 'التأخير',      en: 'Delay Time' } },
      { key: 'TR',  kind: 'number', unit: 's', default: 1e-6,   min: 0,    max: 1e4, log: true, label: { ar: 'زمن الصعود', en: 'Rise Time' } },
      { key: 'TF',  kind: 'number', unit: 's', default: 1e-6,   min: 0,    max: 1e4, log: true, label: { ar: 'زمن الهبوط', en: 'Fall Time' } },
      { key: 'PW',  kind: 'number', unit: 's', default: 0.5e-3, min: 0,    max: 1e4, log: true, label: { ar: 'عرض النبضة', en: 'Pulse Width' } },
      { key: 'PER', kind: 'number', unit: 's', default: 1e-3,   min: 1e-12, max: 1e4, log: true, label: { ar: 'الدورة',    en: 'Period' } },
    ],
  },

  VPWL: {
    type: 'VPWL',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر جهد خطّي متقطّع', en: 'PWL Voltage Source' },
    prefix: 'V',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'الموجب (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'السالب (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      {
        key: 'points',
        kind: 'string',
        default: [[0, 0], [1e-3, 5], [2e-3, 0]],
        label: { ar: 'نقاط (الزمن، الجهد)', en: 'Points [t, V]' },
      },
    ],
  },

  FGEN: {
    type: 'FGEN',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مولّد إشارات', en: 'Function Generator' },
    prefix: 'FG',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'المخرج (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'المرجع (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      {
        key: 'wave',
        kind: 'enum',
        default: 'sine',
        options: ['sine', 'square', 'triangle', 'saw'],
        live: true,
        label: { ar: 'شكل الموجة', en: 'Waveform' },
      },
      { key: 'amp',    kind: 'number', unit: 'V',  default: 5,    min: 0,    max: 1000, live: true, label: { ar: 'السعة',        en: 'Amplitude' } },
      { key: 'offset', kind: 'number', unit: 'V',  default: 0,    min: -1e3, max: 1e3,  live: true, label: { ar: 'الإزاحة',      en: 'Offset' } },
      { key: 'f',      kind: 'number', unit: 'Hz', default: 1000, min: 0.01, max: 1e9,  log: true, live: true, label: { ar: 'التردد', en: 'Frequency' } },
      { key: 'duty',   kind: 'number', unit: '',   default: 0.5,  min: 0.01, max: 0.99, live: true, label: { ar: 'نسبة التشغيل', en: 'Duty Cycle' } },
    ],
  },

  E: {
    type: 'E',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر جهد مُتحكَّم بالجهد (VCVS)', en: 'Voltage-Controlled Voltage Source' },
    prefix: 'E',
    pins: [
      { id: 'p',  x: 2,  y: -1, name: { ar: 'خرج +',  en: 'Out +' },  dir: 'out' },
      { id: 'n',  x: 2,  y: 1,  name: { ar: 'خرج −',  en: 'Out −' },  dir: 'out' },
      { id: 'cp', x: -2, y: -1, name: { ar: 'تحكم +', en: 'Ctrl +' }, dir: 'in' },
      { id: 'cn', x: -2, y: 1,  name: { ar: 'تحكم −', en: 'Ctrl −' }, dir: 'in' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 4 },
    params: [
      { key: 'gain', kind: 'number', unit: '', default: 1, min: -1e9, max: 1e9, label: { ar: 'الكسب', en: 'Gain (V/V)' } },
    ],
  },

  G: {
    type: 'G',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر تيار مُتحكَّم بالجهد (VCCS)', en: 'Voltage-Controlled Current Source' },
    prefix: 'G',
    pins: [
      { id: 'p',  x: 2,  y: -1, name: { ar: 'خرج +',  en: 'Out +' },  dir: 'out' },
      { id: 'n',  x: 2,  y: 1,  name: { ar: 'خرج −',  en: 'Out −' },  dir: 'out' },
      { id: 'cp', x: -2, y: -1, name: { ar: 'تحكم +', en: 'Ctrl +' }, dir: 'in' },
      { id: 'cn', x: -2, y: 1,  name: { ar: 'تحكم −', en: 'Ctrl −' }, dir: 'in' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 4 },
    params: [
      { key: 'gain', kind: 'number', unit: 'S', default: 1e-3, min: -1e6, max: 1e6, label: { ar: 'المواصلة التحويلية', en: 'Transconductance' } },
    ],
  },

  F: {
    type: 'F',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر تيار مُتحكَّم بالتيار (CCCS)', en: 'Current-Controlled Current Source' },
    prefix: 'F',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'الموجب (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'السالب (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      { key: 'gain', kind: 'number', unit: '', default: 1, min: -1e9, max: 1e9, label: { ar: 'كسب التيار', en: 'Gain (A/A)' } },
      { key: 'ctrl', kind: 'string', default: 'V1', label: { ar: 'مصدر الاستشعار', en: 'Control Source' } },
    ],
  },

  H: {
    type: 'H',
    domain: 'analog',
    category: 'sources',
    name: { ar: 'مصدر جهد مُتحكَّم بالتيار (CCVS)', en: 'Current-Controlled Voltage Source' },
    prefix: 'H',
    pins: [
      { id: 'p', x: 0, y: -2, name: { ar: 'الموجب (+)', en: 'Positive (+)' }, dir: 'out' },
      { id: 'n', x: 0, y: 2,  name: { ar: 'السالب (−)', en: 'Negative (−)' }, dir: 'out' },
    ],
    bbox: { x: -1, y: -2, w: 2, h: 4 },
    params: [
      { key: 'gain', kind: 'number', unit: 'Ω', default: 1000, min: -1e9, max: 1e9, label: { ar: 'المقاومة التحويلية', en: 'Transresistance' } },
      { key: 'ctrl', kind: 'string', default: 'V1', label: { ar: 'مصدر الاستشعار', en: 'Control Source' } },
    ],
  },

  // ── Semiconductors ───────────────────────────────────────────────────────────────────────────
  D: {
    type: 'D',
    domain: 'analog',
    category: 'semis',
    name: { ar: 'ثنائي (دايود)', en: 'Diode' },
    prefix: 'D',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'المصعد (A)', en: 'Anode' },   dir: 'bidir' },
      { id: 'k', x: 2,  y: 0, name: { ar: 'المهبط (K)', en: 'Cathode' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'model',
        kind: 'model',
        default: '1N4148',
        options: ['1N4148', '1N4007', '1N5819', 'ideal'],
        label: { ar: 'الطراز', en: 'Model' },
      },
    ],
  },

  ZD: {
    type: 'ZD',
    domain: 'analog',
    category: 'semis',
    name: { ar: 'ثنائي زينر', en: 'Zener Diode' },
    prefix: 'DZ',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'المصعد (A)', en: 'Anode' },   dir: 'bidir' },
      { id: 'k', x: 2,  y: 0, name: { ar: 'المهبط (K)', en: 'Cathode' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'model',
        kind: 'model',
        default: '1N4733A',
        options: ['1N4733A', '1N4728A', '1N4739A', '1N4742A'],
        label: { ar: 'الطراز', en: 'Model' },
      },
    ],
  },

  LED: {
    type: 'LED',
    domain: 'analog',
    category: 'semis',
    name: { ar: 'ثنائي باعث للضوء (LED)', en: 'LED' },
    prefix: 'LED',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'المصعد (A)', en: 'Anode' },   dir: 'bidir' },
      { id: 'k', x: 2,  y: 0, name: { ar: 'المهبط (K)', en: 'Cathode' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'color',
        kind: 'enum',
        default: 'red',
        options: ['red', 'green', 'blue', 'yellow', 'white'],
        label: { ar: 'اللون', en: 'Color' },
      },
      {
        key: 'model',
        kind: 'model',
        default: 'LED_RED',
        options: ['LED_RED', 'LED_GREEN', 'LED_BLUE', 'LED_YELLOW', 'LED_WHITE'],
        label: { ar: 'الطراز', en: 'Model' },
      },
    ],
  },

  NPN: {
    type: 'NPN',
    domain: 'analog',
    category: 'semis',
    name: { ar: 'ترانزستور ثنائي القطبية NPN', en: 'NPN Bipolar Transistor' },
    prefix: 'Q',
    pins: [
      { id: 'c', x: 1,  y: -2, name: { ar: 'المجمّع (C)', en: 'Collector' }, dir: 'bidir' },
      { id: 'b', x: -2, y: 0,  name: { ar: 'القاعدة (B)', en: 'Base' },      dir: 'in' },
      { id: 'e', x: 1,  y: 2,  name: { ar: 'الباعث (E)',  en: 'Emitter' },   dir: 'bidir' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 4 },
    params: [
      {
        key: 'model',
        kind: 'model',
        default: '2N2222',
        options: ['2N2222', 'BC547', '2N3904', 'TIP31'],
        label: { ar: 'الطراز', en: 'Model' },
      },
    ],
  },

  PNP: {
    type: 'PNP',
    domain: 'analog',
    category: 'semis',
    name: { ar: 'ترانزستور ثنائي القطبية PNP', en: 'PNP Bipolar Transistor' },
    prefix: 'Q',
    pins: [
      { id: 'c', x: 1,  y: -2, name: { ar: 'المجمّع (C)', en: 'Collector' }, dir: 'bidir' },
      { id: 'b', x: -2, y: 0,  name: { ar: 'القاعدة (B)', en: 'Base' },      dir: 'in' },
      { id: 'e', x: 1,  y: 2,  name: { ar: 'الباعث (E)',  en: 'Emitter' },   dir: 'bidir' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 4 },
    params: [
      {
        key: 'model',
        kind: 'model',
        default: '2N2907',
        options: ['2N2907', 'BC557', '2N3906', 'TIP32'],
        label: { ar: 'الطراز', en: 'Model' },
      },
    ],
  },

  NMOS: {
    type: 'NMOS',
    domain: 'analog',
    category: 'semis',
    name: { ar: 'ترانزستور موسفت N-Channel', en: 'N-Channel MOSFET' },
    prefix: 'M',
    pins: [
      { id: 'd', x: 1,  y: -2, name: { ar: 'المصرف (D)',  en: 'Drain' },  dir: 'bidir' },
      { id: 'g', x: -2, y: 0,  name: { ar: 'البوابة (G)', en: 'Gate' },   dir: 'in' },
      { id: 's', x: 1,  y: 2,  name: { ar: 'المصدر (S)',  en: 'Source' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 4 },
    params: [
      {
        key: 'model',
        kind: 'model',
        default: '2N7000',
        options: ['2N7000', 'IRF540', 'BSS138'],
        label: { ar: 'الطراز', en: 'Model' },
      },
    ],
  },

  PMOS: {
    type: 'PMOS',
    domain: 'analog',
    category: 'semis',
    name: { ar: 'ترانزستور موسفت P-Channel', en: 'P-Channel MOSFET' },
    prefix: 'M',
    pins: [
      { id: 'd', x: 1,  y: -2, name: { ar: 'المصرف (D)',  en: 'Drain' },  dir: 'bidir' },
      { id: 'g', x: -2, y: 0,  name: { ar: 'البوابة (G)', en: 'Gate' },   dir: 'in' },
      { id: 's', x: 1,  y: 2,  name: { ar: 'المصدر (S)',  en: 'Source' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 4 },
    params: [
      {
        key: 'model',
        kind: 'model',
        default: 'BS250',
        options: ['BS250', 'IRF9540', 'BSS84'],
        label: { ar: 'الطراز', en: 'Model' },
      },
    ],
  },

  // ── Integrated Circuits ──────────────────────────────────────────────────────────────────────
  OPAMP: {
    type: 'OPAMP',
    domain: 'analog',
    category: 'ics',
    name: { ar: 'مضخّم عمليات', en: 'Op-Amp' },
    prefix: 'U',
    pins: [
      { id: 'inp', x: -3, y: -1, name: { ar: 'غير عاكس (+)', en: 'Non-inverting (+)' }, dir: 'in' },
      { id: 'inn', x: -3, y: 1,  name: { ar: 'عاكس (−)',     en: 'Inverting (−)' },     dir: 'in' },
      { id: 'out', x: 3,  y: 0,  name: { ar: 'المخرج',       en: 'Output' },            dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [
      {
        key: 'model',
        kind: 'model',
        default: 'ideal',
        options: ['ideal', 'LM741', 'TL072', 'LM358'],
        label: { ar: 'الطراز', en: 'Model' },
      },
      { key: 'vpos', kind: 'number', unit: 'V', default: 15,  min: 0,    max: 100, label: { ar: 'التغذية الموجبة (V+)', en: 'Positive Rail (V+)' } },
      { key: 'vneg', kind: 'number', unit: 'V', default: -15, min: -100, max: 0,   label: { ar: 'التغذية السالبة (V−)', en: 'Negative Rail (V−)' } },
    ],
  },

  TIMER555: {
    type: 'TIMER555',
    domain: 'mixed',
    category: 'ics',
    name: { ar: 'مؤقّت 555', en: '555 Timer' },
    prefix: 'U',
    pins: [
      { id: 'gnd',   x: 0,  y: 4,  name: { ar: 'أرضي (GND)',    en: 'GND' },       dir: 'power' },
      { id: 'trig',  x: -3, y: -2, name: { ar: 'قدح (TRIG)',    en: 'Trigger' },   dir: 'in' },
      { id: 'out',   x: 3,  y: 0,  name: { ar: 'خرج (OUT)',     en: 'Output' },    dir: 'out' },
      { id: 'reset', x: 1,  y: -4, name: { ar: 'إعادة ضبط',     en: 'Reset' },     dir: 'in' },
      { id: 'ctrl',  x: -3, y: 2,  name: { ar: 'تحكم (CTRL)',   en: 'Control' },   dir: 'bidir' },
      { id: 'thr',   x: -3, y: 0,  name: { ar: 'عتبة (THR)',    en: 'Threshold' }, dir: 'in' },
      { id: 'dis',   x: 3,  y: -2, name: { ar: 'تفريغ (DIS)',   en: 'Discharge' }, dir: 'bidir' },
      { id: 'vcc',   x: -1, y: -4, name: { ar: 'تغذية (VCC)',   en: 'VCC' },       dir: 'power' },
    ],
    bbox: { x: -3, y: -4, w: 6, h: 8 },
    params: [],
  },

  // ── Switches, I/O & Instruments (Analog) ─────────────────────────────────────────────────────
  SW: {
    type: 'SW',
    domain: 'analog',
    category: 'io',
    name: { ar: 'مفتاح تبديل', en: 'SPST Switch' },
    prefix: 'SW',
    interactive: 'toggle',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'طرف أ', en: 'A' }, dir: 'bidir' },
      { id: 'b', x: 2,  y: 0, name: { ar: 'طرف ب', en: 'B' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      { key: 'closed', kind: 'bool', default: false, live: true, label: { ar: 'مغلق', en: 'Closed' } },
    ],
  },

  PB: {
    type: 'PB',
    domain: 'analog',
    category: 'io',
    name: { ar: 'زر ضغط لحظي', en: 'Push Button' },
    prefix: 'PB',
    interactive: 'press',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'طرف أ', en: 'A' }, dir: 'bidir' },
      { id: 'b', x: 2,  y: 0, name: { ar: 'طرف ب', en: 'B' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      { key: 'closed', kind: 'bool', default: false, live: true, label: { ar: 'مضغوط', en: 'Pressed' } },
    ],
  },

  SPDT: {
    type: 'SPDT',
    domain: 'analog',
    category: 'io',
    name: { ar: 'مفتاح تحويل (SPDT)', en: 'SPDT Switch' },
    prefix: 'SW',
    interactive: 'toggle',
    pins: [
      { id: 'c', x: -2, y: 0,  name: { ar: 'المشترك (C)', en: 'Common' }, dir: 'bidir' },
      { id: 'a', x: 2,  y: -1, name: { ar: 'طرف أ (A)',   en: 'Throw A' }, dir: 'bidir' },
      { id: 'b', x: 2,  y: 1,  name: { ar: 'طرف ب (B)',   en: 'Throw B' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -2, w: 4, h: 4 },
    params: [
      {
        key: 'pos',
        kind: 'enum',
        default: 'a',
        options: ['a', 'b'],
        live: true,
        label: { ar: 'الموضع', en: 'Position' },
      },
    ],
  },

  LAMP: {
    type: 'LAMP',
    domain: 'analog',
    category: 'io',
    name: { ar: 'مصباح', en: 'Incandescent Lamp' },
    prefix: 'LMP',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'طرف أ', en: 'A' }, dir: 'bidir' },
      { id: 'b', x: 2,  y: 0, name: { ar: 'طرف ب', en: 'B' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      { key: 'Vr', kind: 'number', unit: 'V', default: 12, min: 0.1,  max: 1000,  label: { ar: 'الجهد الاسمي', en: 'Rated Voltage' } },
      { key: 'Pr', kind: 'number', unit: 'W', default: 5,  min: 0.01, max: 10000, label: { ar: 'القدرة الاسمية', en: 'Rated Power' } },
    ],
  },

  AMMETER: {
    type: 'AMMETER',
    domain: 'analog',
    category: 'instrument',
    name: { ar: 'مقياس تيار (أميتر)', en: 'Ammeter' },
    prefix: 'AM',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'دخول (+)', en: 'In (+)' },  dir: 'bidir' },
      { id: 'b', x: 2,  y: 0, name: { ar: 'خروج (−)', en: 'Out (−)' }, dir: 'bidir' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [],
  },

  // ── Digital Logic Gates & Sequential ─────────────────────────────────────────────────────────
  AND: {
    type: 'AND',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'بوّابة وَ (AND)', en: 'AND Gate' },
    prefix: 'U',
    pins: [
      { id: 'a', x: -3, y: -1, name: { ar: 'مدخل أ', en: 'A' }, digital: true, dir: 'in' },
      { id: 'b', x: -3, y: 1,  name: { ar: 'مدخل ب', en: 'B' }, digital: true, dir: 'in' },
      { id: 'y', x: 3,  y: 0,  name: { ar: 'مخرج',   en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  OR: {
    type: 'OR',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'بوّابة أو (OR)', en: 'OR Gate' },
    prefix: 'U',
    pins: [
      { id: 'a', x: -3, y: -1, name: { ar: 'مدخل أ', en: 'A' }, digital: true, dir: 'in' },
      { id: 'b', x: -3, y: 1,  name: { ar: 'مدخل ب', en: 'B' }, digital: true, dir: 'in' },
      { id: 'y', x: 3,  y: 0,  name: { ar: 'مخرج',   en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  NAND: {
    type: 'NAND',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'بوّابة نفي وَ (NAND)', en: 'NAND Gate' },
    prefix: 'U',
    pins: [
      { id: 'a', x: -3, y: -1, name: { ar: 'مدخل أ', en: 'A' }, digital: true, dir: 'in' },
      { id: 'b', x: -3, y: 1,  name: { ar: 'مدخل ب', en: 'B' }, digital: true, dir: 'in' },
      { id: 'y', x: 3,  y: 0,  name: { ar: 'مخرج',   en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  NOR: {
    type: 'NOR',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'بوّابة نفي أو (NOR)', en: 'NOR Gate' },
    prefix: 'U',
    pins: [
      { id: 'a', x: -3, y: -1, name: { ar: 'مدخل أ', en: 'A' }, digital: true, dir: 'in' },
      { id: 'b', x: -3, y: 1,  name: { ar: 'مدخل ب', en: 'B' }, digital: true, dir: 'in' },
      { id: 'y', x: 3,  y: 0,  name: { ar: 'مخرج',   en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  XOR: {
    type: 'XOR',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'بوّابة أو الحصرية (XOR)', en: 'XOR Gate' },
    prefix: 'U',
    pins: [
      { id: 'a', x: -3, y: -1, name: { ar: 'مدخل أ', en: 'A' }, digital: true, dir: 'in' },
      { id: 'b', x: -3, y: 1,  name: { ar: 'مدخل ب', en: 'B' }, digital: true, dir: 'in' },
      { id: 'y', x: 3,  y: 0,  name: { ar: 'مخرج',   en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  XNOR: {
    type: 'XNOR',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'بوّابة نفي أو الحصرية (XNOR)', en: 'XNOR Gate' },
    prefix: 'U',
    pins: [
      { id: 'a', x: -3, y: -1, name: { ar: 'مدخل أ', en: 'A' }, digital: true, dir: 'in' },
      { id: 'b', x: -3, y: 1,  name: { ar: 'مدخل ب', en: 'B' }, digital: true, dir: 'in' },
      { id: 'y', x: 3,  y: 0,  name: { ar: 'مخرج',   en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  NOT: {
    type: 'NOT',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'عاكس منطقي (NOT)', en: 'Inverter (NOT)' },
    prefix: 'U',
    pins: [
      { id: 'a', x: -3, y: 0, name: { ar: 'مدخل', en: 'A' }, digital: true, dir: 'in' },
      { id: 'y', x: 3,  y: 0, name: { ar: 'مخرج', en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  BUF: {
    type: 'BUF',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'دارئ منطقي (Buffer)', en: 'Buffer' },
    prefix: 'U',
    pins: [
      { id: 'a', x: -3, y: 0, name: { ar: 'مدخل', en: 'A' }, digital: true, dir: 'in' },
      { id: 'y', x: 3,  y: 0, name: { ar: 'مخرج', en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  DFF: {
    type: 'DFF',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'قلّاب D', en: 'D Flip-Flop' },
    prefix: 'U',
    pins: [
      { id: 'd',   x: -3, y: -1, name: { ar: 'بيانات (D)',  en: 'D' },   digital: true, dir: 'in' },
      { id: 'clk', x: -3, y: 1,  name: { ar: 'ساعة (CLK)',  en: 'CLK' }, digital: true, dir: 'in' },
      { id: 'q',   x: 3,  y: -1, name: { ar: 'مخرج (Q)',    en: 'Q' },   digital: true, dir: 'out' },
      { id: 'qn',  x: 3,  y: 1,  name: { ar: 'معكوس (Q̅)',  en: 'Q̅' },  digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [TPD_PARAM(15e-9), DIGITAL_FAMILY_PARAM],
  },

  JKFF: {
    type: 'JKFF',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'قلّاب JK', en: 'JK Flip-Flop' },
    prefix: 'U',
    pins: [
      { id: 'j',   x: -3, y: -2, name: { ar: 'J',          en: 'J' },   digital: true, dir: 'in' },
      { id: 'k',   x: -3, y: 2,  name: { ar: 'K',          en: 'K' },   digital: true, dir: 'in' },
      { id: 'clk', x: -3, y: 0,  name: { ar: 'ساعة (CLK)', en: 'CLK' }, digital: true, dir: 'in' },
      { id: 'q',   x: 3,  y: -1, name: { ar: 'مخرج (Q)',   en: 'Q' },   digital: true, dir: 'out' },
      { id: 'qn',  x: 3,  y: 1,  name: { ar: 'معكوس (Q̅)', en: 'Q̅' },  digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -3, w: 6, h: 6 },
    params: [TPD_PARAM(15e-9), DIGITAL_FAMILY_PARAM],
  },

  COUNTER4: {
    type: 'COUNTER4',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'عدّاد ثنائي 4 بت', en: '4-Bit Binary Counter' },
    prefix: 'U',
    pins: [
      { id: 'clk', x: -3, y: -1, name: { ar: 'ساعة (CLK)', en: 'CLK' }, digital: true, dir: 'in' },
      { id: 'rst', x: -3, y: 1,  name: { ar: 'تصفير (RST)', en: 'RST' }, digital: true, dir: 'in', optional: true },
      { id: 'q0',  x: 3,  y: -3, name: { ar: 'Q0', en: 'Q0' }, digital: true, dir: 'out' },
      { id: 'q1',  x: 3,  y: -1, name: { ar: 'Q1', en: 'Q1' }, digital: true, dir: 'out' },
      { id: 'q2',  x: 3,  y: 1,  name: { ar: 'Q2', en: 'Q2' }, digital: true, dir: 'out' },
      { id: 'q3',  x: 3,  y: 3,  name: { ar: 'Q3', en: 'Q3' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -4, w: 6, h: 8 },
    params: [TPD_PARAM(20e-9), DIGITAL_FAMILY_PARAM],
  },

  TRIBUF: {
    type: 'TRIBUF',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'دارئ ثلاثي الحالة', en: 'Tri-State Buffer' },
    prefix: 'U',
    pins: [
      { id: 'a',  x: -3, y: 0,  name: { ar: 'مدخل (A)',   en: 'A' },  digital: true, dir: 'in' },
      { id: 'en', x: 0,  y: -2, name: { ar: 'تمكين (EN)', en: 'EN' }, digital: true, dir: 'in' },
      { id: 'y',  x: 3,  y: 0,  name: { ar: 'مخرج (Y)',   en: 'Y' },  digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [
      TPD_PARAM(),
      { key: 'activeLow', kind: 'bool', default: false, label: { ar: 'تمكين فعّال بالصفر', en: 'Active-Low Enable' } },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  TFF: {
    type: 'TFF',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'قلّاب T', en: 'T Flip-Flop' },
    prefix: 'U',
    pins: [
      { id: 't',   x: -3, y: -1, name: { ar: 'T',          en: 'T' },   digital: true, dir: 'in' },
      { id: 'clk', x: -3, y: 1,  name: { ar: 'ساعة (CLK)', en: 'CLK' }, digital: true, dir: 'in' },
      { id: 'set', x: -1, y: -2, name: { ar: 'تثبيت (SET)', en: 'SET' }, digital: true, dir: 'in', optional: true },
      { id: 'rst', x: 1,  y: -2, name: { ar: 'تصفير (RST)', en: 'RST' }, digital: true, dir: 'in', optional: true },
      { id: 'q',   x: 3,  y: -1, name: { ar: 'مخرج (Q)',   en: 'Q' },   digital: true, dir: 'out' },
      { id: 'qn',  x: 3,  y: 1,  name: { ar: 'معكوس (Q̅)', en: 'Q̅' },  digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [
      TPD_PARAM(15e-9),
      { key: 'init', kind: 'enum', default: 0, options: [0, 1], label: { ar: 'القيمة الابتدائية', en: 'Initial State' } },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  SRLATCH: {
    type: 'SRLATCH',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'ماسِك SR', en: 'SR Latch' },
    prefix: 'U',
    pins: [
      { id: 's',  x: -3, y: -1, name: { ar: 'تثبيت (S)',  en: 'S' },  digital: true, dir: 'in' },
      { id: 'r',  x: -3, y: 1,  name: { ar: 'تصفير (R)',  en: 'R' },  digital: true, dir: 'in' },
      { id: 'q',  x: 3,  y: -1, name: { ar: 'مخرج (Q)',   en: 'Q' },  digital: true, dir: 'out' },
      { id: 'qn', x: 3,  y: 1,  name: { ar: 'معكوس (Q̅)', en: 'Q̅' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -2, w: 6, h: 4 },
    params: [
      TPD_PARAM(),
      { key: 'init', kind: 'enum', default: 0, options: [0, 1], label: { ar: 'القيمة الابتدائية', en: 'Initial State' } },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  BCD7SEG: {
    type: 'BCD7SEG',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'مفكّك BCD إلى 7 قطع', en: 'BCD to 7-Segment Decoder' },
    prefix: 'U',
    pins: [
      { id: 'd0', x: -3, y: -3, name: { ar: 'D0', en: 'D0' }, digital: true, dir: 'in' },
      { id: 'd1', x: -3, y: -1, name: { ar: 'D1', en: 'D1' }, digital: true, dir: 'in' },
      { id: 'd2', x: -3, y: 1,  name: { ar: 'D2', en: 'D2' }, digital: true, dir: 'in' },
      { id: 'd3', x: -3, y: 3,  name: { ar: 'D3', en: 'D3' }, digital: true, dir: 'in' },
      { id: 'lt', x: -1, y: -4, name: { ar: 'اختبار (LT)', en: 'LT' }, digital: true, dir: 'in', optional: true },
      { id: 'bi', x: 1,  y: -4, name: { ar: 'إطفاء (BI)',  en: 'BI' }, digital: true, dir: 'in', optional: true },
      { id: 'a',  x: 3,  y: -3, name: { ar: 'a', en: 'a' }, digital: true, dir: 'out' },
      { id: 'b',  x: 3,  y: -2, name: { ar: 'b', en: 'b' }, digital: true, dir: 'out' },
      { id: 'c',  x: 3,  y: -1, name: { ar: 'c', en: 'c' }, digital: true, dir: 'out' },
      { id: 'd',  x: 3,  y: 0,  name: { ar: 'd', en: 'd' }, digital: true, dir: 'out' },
      { id: 'e',  x: 3,  y: 1,  name: { ar: 'e', en: 'e' }, digital: true, dir: 'out' },
      { id: 'f',  x: 3,  y: 2,  name: { ar: 'f', en: 'f' }, digital: true, dir: 'out' },
      { id: 'g',  x: 3,  y: 3,  name: { ar: 'g', en: 'g' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -4, w: 6, h: 8 },
    params: [
      TPD_PARAM(),
      { key: 'activeLow', kind: 'bool', default: false, label: { ar: 'مخرج فعّال بالصفر', en: 'Active-Low Outputs' } },
      { key: 'blankOver9', kind: 'bool', default: false, label: { ar: 'إخفاء أكبر من 9', en: 'Blank > 9' } },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  SHIFT8: {
    type: 'SHIFT8',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'مسجّل إزاحة 8 بت', en: '8-Bit Shift Register' },
    prefix: 'U',
    pins: [
      { id: 'sin', x: -3, y: -2, name: { ar: 'دخل تسلسلي', en: 'SIN' }, digital: true, dir: 'in' },
      { id: 'clk', x: -3, y: 0,  name: { ar: 'ساعة (CLK)', en: 'CLK' }, digital: true, dir: 'in' },
      { id: 'rst', x: -3, y: 2,  name: { ar: 'تصفير (RST)', en: 'RST' }, digital: true, dir: 'in', optional: true },
      { id: 'q0', x: 3, y: -4, name: { ar: 'Q0', en: 'Q0' }, digital: true, dir: 'out' },
      { id: 'q1', x: 3, y: -3, name: { ar: 'Q1', en: 'Q1' }, digital: true, dir: 'out' },
      { id: 'q2', x: 3, y: -2, name: { ar: 'Q2', en: 'Q2' }, digital: true, dir: 'out' },
      { id: 'q3', x: 3, y: -1, name: { ar: 'Q3', en: 'Q3' }, digital: true, dir: 'out' },
      { id: 'q4', x: 3, y: 1,  name: { ar: 'Q4', en: 'Q4' }, digital: true, dir: 'out' },
      { id: 'q5', x: 3, y: 2,  name: { ar: 'Q5', en: 'Q5' }, digital: true, dir: 'out' },
      { id: 'q6', x: 3, y: 3,  name: { ar: 'Q6', en: 'Q6' }, digital: true, dir: 'out' },
      { id: 'q7', x: 3, y: 4,  name: { ar: 'Q7', en: 'Q7' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -5, w: 6, h: 10 },
    params: [
      TPD_PARAM(20e-9),
      { key: 'init', kind: 'number', unit: '', default: 0, min: 0, max: 255, label: { ar: 'القيمة الابتدائية', en: 'Initial Value' } },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  MUX2: {
    type: 'MUX2',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'مضاعف إرسال 2:1', en: '2-to-1 Multiplexer' },
    prefix: 'U',
    pins: [
      { id: 'd0', x: -3, y: -2, name: { ar: 'D0', en: 'D0' }, digital: true, dir: 'in' },
      { id: 'd1', x: -3, y: 0,  name: { ar: 'D1', en: 'D1' }, digital: true, dir: 'in' },
      { id: 's',  x: -3, y: 2,  name: { ar: 'اختيار (S)', en: 'S' }, digital: true, dir: 'in' },
      { id: 'y',  x: 3,  y: 0,  name: { ar: 'مخرج (Y)',   en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -3, w: 6, h: 6 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  MUX4: {
    type: 'MUX4',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'مضاعف إرسال 4:1', en: '4-to-1 Multiplexer' },
    prefix: 'U',
    pins: [
      { id: 'd0', x: -3, y: -3, name: { ar: 'D0', en: 'D0' }, digital: true, dir: 'in' },
      { id: 'd1', x: -3, y: -1, name: { ar: 'D1', en: 'D1' }, digital: true, dir: 'in' },
      { id: 'd2', x: -3, y: 1,  name: { ar: 'D2', en: 'D2' }, digital: true, dir: 'in' },
      { id: 'd3', x: -3, y: 3,  name: { ar: 'D3', en: 'D3' }, digital: true, dir: 'in' },
      { id: 's0', x: -1, y: 4,  name: { ar: 'S0', en: 'S0' }, digital: true, dir: 'in' },
      { id: 's1', x: 1,  y: 4,  name: { ar: 'S1', en: 'S1' }, digital: true, dir: 'in' },
      { id: 'y',  x: 3,  y: 0,  name: { ar: 'مخرج (Y)', en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -4, w: 6, h: 8 },
    params: [TPD_PARAM(), DIGITAL_FAMILY_PARAM],
  },

  DEC2TO4: {
    type: 'DEC2TO4',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'مفكّك شيفرة 2 إلى 4', en: '2-to-4 Decoder' },
    prefix: 'U',
    pins: [
      { id: 'a0', x: -3, y: -2, name: { ar: 'A0', en: 'A0' }, digital: true, dir: 'in' },
      { id: 'a1', x: -3, y: 0,  name: { ar: 'A1', en: 'A1' }, digital: true, dir: 'in' },
      { id: 'en', x: -3, y: 2,  name: { ar: 'تمكين (EN)', en: 'EN' }, digital: true, dir: 'in', optional: true },
      { id: 'y0', x: 3,  y: -3, name: { ar: 'Y0', en: 'Y0' }, digital: true, dir: 'out' },
      { id: 'y1', x: 3,  y: -1, name: { ar: 'Y1', en: 'Y1' }, digital: true, dir: 'out' },
      { id: 'y2', x: 3,  y: 1,  name: { ar: 'Y2', en: 'Y2' }, digital: true, dir: 'out' },
      { id: 'y3', x: 3,  y: 3,  name: { ar: 'Y3', en: 'Y3' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -4, w: 6, h: 8 },
    params: [
      TPD_PARAM(),
      { key: 'activeLow', kind: 'bool', default: false, label: { ar: 'مخرج فعّال بالصفر', en: 'Active-Low Outputs' } },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  ADDER4: {
    type: 'ADDER4',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'جامع ثنائي 4 بت', en: '4-Bit Binary Adder' },
    prefix: 'U',
    pins: [
      { id: 'a0', x: -3, y: -4, name: { ar: 'A0', en: 'A0' }, digital: true, dir: 'in' },
      { id: 'a1', x: -3, y: -3, name: { ar: 'A1', en: 'A1' }, digital: true, dir: 'in' },
      { id: 'a2', x: -3, y: -2, name: { ar: 'A2', en: 'A2' }, digital: true, dir: 'in' },
      { id: 'a3', x: -3, y: -1, name: { ar: 'A3', en: 'A3' }, digital: true, dir: 'in' },
      { id: 'b0', x: -3, y: 1,  name: { ar: 'B0', en: 'B0' }, digital: true, dir: 'in' },
      { id: 'b1', x: -3, y: 2,  name: { ar: 'B1', en: 'B1' }, digital: true, dir: 'in' },
      { id: 'b2', x: -3, y: 3,  name: { ar: 'B2', en: 'B2' }, digital: true, dir: 'in' },
      { id: 'b3', x: -3, y: 4,  name: { ar: 'B3', en: 'B3' }, digital: true, dir: 'in' },
      { id: 'cin', x: 0, y: -5, name: { ar: 'حمل داخل (CIN)', en: 'CIN' }, digital: true, dir: 'in', optional: true },
      { id: 's0', x: 3, y: -3, name: { ar: 'S0', en: 'S0' }, digital: true, dir: 'out' },
      { id: 's1', x: 3, y: -1, name: { ar: 'S1', en: 'S1' }, digital: true, dir: 'out' },
      { id: 's2', x: 3, y: 1,  name: { ar: 'S2', en: 'S2' }, digital: true, dir: 'out' },
      { id: 's3', x: 3, y: 3,  name: { ar: 'S3', en: 'S3' }, digital: true, dir: 'out' },
      { id: 'cout', x: 3, y: 4, name: { ar: 'حمل خارج (COUT)', en: 'COUT' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -5, w: 6, h: 10 },
    params: [TPD_PARAM(20e-9), DIGITAL_FAMILY_PARAM],
  },

  COMP4: {
    type: 'COMP4',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'مقارن رقمي 4 بت', en: '4-Bit Magnitude Comparator' },
    prefix: 'U',
    pins: [
      { id: 'a0', x: -3, y: -4, name: { ar: 'A0', en: 'A0' }, digital: true, dir: 'in' },
      { id: 'a1', x: -3, y: -3, name: { ar: 'A1', en: 'A1' }, digital: true, dir: 'in' },
      { id: 'a2', x: -3, y: -2, name: { ar: 'A2', en: 'A2' }, digital: true, dir: 'in' },
      { id: 'a3', x: -3, y: -1, name: { ar: 'A3', en: 'A3' }, digital: true, dir: 'in' },
      { id: 'b0', x: -3, y: 1,  name: { ar: 'B0', en: 'B0' }, digital: true, dir: 'in' },
      { id: 'b1', x: -3, y: 2,  name: { ar: 'B1', en: 'B1' }, digital: true, dir: 'in' },
      { id: 'b2', x: -3, y: 3,  name: { ar: 'B2', en: 'B2' }, digital: true, dir: 'in' },
      { id: 'b3', x: -3, y: 4,  name: { ar: 'B3', en: 'B3' }, digital: true, dir: 'in' },
      { id: 'gt', x: 3,  y: -2, name: { ar: 'أكبر (A>B)', en: 'A>B' }, digital: true, dir: 'out' },
      { id: 'eq', x: 3,  y: 0,  name: { ar: 'مساوٍ (A=B)', en: 'A=B' }, digital: true, dir: 'out' },
      { id: 'lt', x: 3,  y: 2,  name: { ar: 'أصغر (A<B)', en: 'A<B' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -5, w: 6, h: 10 },
    params: [TPD_PARAM(20e-9), DIGITAL_FAMILY_PARAM],
  },

  REG4: {
    type: 'REG4',
    domain: 'digital',
    category: 'logic',
    name: { ar: 'مسجّل بيانات 4 بت', en: '4-Bit Register' },
    prefix: 'U',
    pins: [
      { id: 'd0',  x: -3, y: -3, name: { ar: 'D0', en: 'D0' }, digital: true, dir: 'in' },
      { id: 'd1',  x: -3, y: -1, name: { ar: 'D1', en: 'D1' }, digital: true, dir: 'in' },
      { id: 'd2',  x: -3, y: 1,  name: { ar: 'D2', en: 'D2' }, digital: true, dir: 'in' },
      { id: 'd3',  x: -3, y: 3,  name: { ar: 'D3', en: 'D3' }, digital: true, dir: 'in' },
      { id: 'clk', x: -1, y: 4,  name: { ar: 'ساعة (CLK)', en: 'CLK' }, digital: true, dir: 'in' },
      { id: 'en',  x: -1, y: -4, name: { ar: 'تمكين (EN)', en: 'EN' },  digital: true, dir: 'in', optional: true },
      { id: 'rst', x: 1,  y: -4, name: { ar: 'تصفير (RST)', en: 'RST' }, digital: true, dir: 'in', optional: true },
      { id: 'q0',  x: 3,  y: -3, name: { ar: 'Q0', en: 'Q0' }, digital: true, dir: 'out' },
      { id: 'q1',  x: 3,  y: -1, name: { ar: 'Q1', en: 'Q1' }, digital: true, dir: 'out' },
      { id: 'q2',  x: 3,  y: 1,  name: { ar: 'Q2', en: 'Q2' }, digital: true, dir: 'out' },
      { id: 'q3',  x: 3,  y: 3,  name: { ar: 'Q3', en: 'Q3' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -3, y: -4, w: 6, h: 8 },
    params: [
      TPD_PARAM(15e-9),
      { key: 'init', kind: 'number', unit: '', default: 0, min: 0, max: 15, label: { ar: 'القيمة الابتدائية', en: 'Initial Value' } },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  // ── Digital Sources & Displays ───────────────────────────────────────────────────────────────
  CLOCK: {
    type: 'CLOCK',
    domain: 'digital',
    category: 'sources',
    name: { ar: 'مولّد نبضات ساعة', en: 'Digital Clock' },
    prefix: 'CLK',
    pins: [
      { id: 'y', x: 2, y: 0, name: { ar: 'المخرج', en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'f',
        kind: 'number',
        unit: 'Hz',
        default: 1,
        min: 0.1,
        max: 1e8,
        log: true,
        live: true,
        label: { ar: 'التردد', en: 'Frequency' },
      },
      {
        key: 'duty',
        kind: 'number',
        unit: '',
        default: 0.5,
        min: 0.05,
        max: 0.95,
        live: true,
        label: { ar: 'نسبة التشغيل', en: 'Duty Cycle' },
      },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  LOGICIN: {
    type: 'LOGICIN',
    domain: 'digital',
    category: 'io',
    name: { ar: 'مدخل منطقي', en: 'Logic Input' },
    prefix: 'IN',
    interactive: 'toggle',
    pins: [
      { id: 'y', x: 2, y: 0, name: { ar: 'المخرج', en: 'Y' }, digital: true, dir: 'out' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [
      {
        key: 'value',
        kind: 'enum',
        default: 0,
        options: [0, 1],
        live: true,
        label: { ar: 'القيمة المنطقية', en: 'Logic Level' },
      },
      DIGITAL_FAMILY_PARAM,
    ],
  },

  LOGICOUT: {
    type: 'LOGICOUT',
    domain: 'digital',
    category: 'io',
    name: { ar: 'مؤشّر منطقي', en: 'Logic Probe' },
    prefix: 'OUT',
    pins: [
      { id: 'a', x: -2, y: 0, name: { ar: 'المدخل', en: 'A' }, digital: true, dir: 'in' },
    ],
    bbox: { x: -2, y: -1, w: 4, h: 2 },
    params: [DIGITAL_FAMILY_PARAM],
  },

  SEG7: {
    type: 'SEG7',
    domain: 'digital',
    category: 'io',
    name: { ar: 'شاشة سبع قطع', en: '7-Segment Display' },
    prefix: 'DISP',
    pins: [
      { id: 'a', x: -3, y: -3, name: { ar: 'a', en: 'a' }, digital: true, dir: 'in' },
      { id: 'b', x: -3, y: -2, name: { ar: 'b', en: 'b' }, digital: true, dir: 'in' },
      { id: 'c', x: -3, y: -1, name: { ar: 'c', en: 'c' }, digital: true, dir: 'in' },
      { id: 'd', x: -3, y: 0,  name: { ar: 'd', en: 'd' }, digital: true, dir: 'in' },
      { id: 'e', x: -3, y: 1,  name: { ar: 'e', en: 'e' }, digital: true, dir: 'in' },
      { id: 'f', x: -3, y: 2,  name: { ar: 'f', en: 'f' }, digital: true, dir: 'in' },
      { id: 'g', x: -3, y: 3,  name: { ar: 'g', en: 'g' }, digital: true, dir: 'in' },
    ],
    bbox: { x: -3, y: -4, w: 6, h: 8 },
    params: [
      {
        key: 'common',
        kind: 'enum',
        default: 'cathode',
        options: ['cathode', 'anode'],
        label: { ar: 'الطرف المشترك', en: 'Common' },
      },
      DIGITAL_FAMILY_PARAM,
    ],
  },
};

function deepFreeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const key of Object.keys(obj)) {
      deepFreeze(obj[key]);
    }
  }
  return obj;
}

export const catalog = deepFreeze(rawCatalog);

/**
 * Look up a part definition by type.
 * @param {string} type
 * @returns {object|undefined}
 */
export function part(type) {
  return Object.prototype.hasOwnProperty.call(catalog, type) ? catalog[type] : undefined;
}

/**
 * List catalog entries, optionally filtered by category.
 * @param {string} [category]
 * @returns {object[]}
 */
export function list(category) {
  const entries = Object.values(catalog);
  return category ? entries.filter((e) => e.category === category) : entries;
}
