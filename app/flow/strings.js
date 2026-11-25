/**
 * Bilingual strings for BARQ Flow (app/flow).
 * Natural Modern Standard Arabic + English engineering terminology.
 */

export const FLOW_STRINGS = {
  ar: {
    'legend.title': 'مقياس فرق الجهد',
    'legend.ground': 'أرضي',
    'legend.negative': 'سالب',
    'legend.positive': 'موجب',
    'legend.reducedMotion': 'الحركة المخفّفة',
    'legend.overRatingFaults': 'أعطال فرط الحمل',
    'legend.idleSky': 'السماء الساكنة',
    'fault.cpolReversed': 'مكثّف مستقطب معكوس القطبية',
    'fault.overVoltage': 'تجاوز الجهد الأقصى المسموح',
    'fault.overCurrentLed': 'تيار زائد على الثنائي الباعث للضوء',
    'fault.reverseLed': 'جهد عكسي زائد على الثنائي الباعث للضوء',
    'fault.overPower': 'قدرة مُبدَّدة تتجاوز التصنيف',
    'fault.overCurrent': 'تيار يتجاوز الحد المسموح',
    'fault.generic': 'تجاوز حدود التشغيل الآمن',
    'status.webgl2': 'WebGL2',
    'status.canvas2d': 'Canvas2D',
  },
  en: {
    'legend.title': 'Voltage Light',
    'legend.ground': 'Ground',
    'legend.negative': 'Negative',
    'legend.positive': 'Positive',
    'legend.reducedMotion': 'Reduced motion',
    'legend.overRatingFaults': 'Over-rating Faults',
    'legend.idleSky': 'Idle Sky',
    'fault.cpolReversed': 'Electrolytic capacitor reverse-biased',
    'fault.overVoltage': 'Exceeds maximum voltage rating',
    'fault.overCurrentLed': 'LED forward over-current',
    'fault.reverseLed': 'LED reverse over-voltage',
    'fault.overPower': 'Power dissipation exceeds rating',
    'fault.overCurrent': 'Current exceeds maximum rating',
    'fault.generic': 'Operating beyond rated limit',
    'status.webgl2': 'WebGL2',
    'status.canvas2d': 'Canvas2D',
  },
};

/**
 * Register flow strings with app.i18n if available.
 * @param {object} [i18n]
 */
export function registerFlowStrings(i18n) {
  if (i18n && typeof i18n.register === 'function') {
    i18n.register('flow', FLOW_STRINGS);
  }
}

/**
 * Resolve a localized string without requiring app.i18n.
 * @param {string} key
 * @param {'ar'|'en'} [lang='en']
 * @param {object} [i18n]
 * @returns {string}
 */
export function flowText(key, lang = 'en', i18n = null) {
  if (i18n && typeof i18n.t === 'function') {
    const res = i18n.t(`flow:${key}`);
    if (res && res !== `flow:${key}`) return res;
  }
  const dict = FLOW_STRINGS[lang === 'ar' ? 'ar' : 'en'] || FLOW_STRINGS.en;
  return dict[key] ?? FLOW_STRINGS.en[key] ?? key;
}

/**
 * Return bilingual `{ ar, en }` pair for a fault key.
 * @param {string} key
 * @returns {{ ar: string, en: string }}
 */
export function flowPair(key) {
  return {
    ar: FLOW_STRINGS.ar[key] ?? FLOW_STRINGS.en[key] ?? key,
    en: FLOW_STRINGS.en[key] ?? key,
  };
}
