/**
 * Bilingual strings (Arabic / English) and error formatting helpers for BARQ Runtime & Time River.
 * Pure ES module — safe in Node 22, Web Workers, and browser UI.
 */

export const RUNTIME_STRINGS = Object.freeze({
  ar: {
    status: {
      idle: 'خامل',
      running: 'يعمل',
      paused: 'متوقّف مؤقّتاً',
      error: 'خطأ في المحاكاة',
      replay: 'استرجاع زمني',
    },
    speed: {
      auto: 'تلقائي',
      label: 'سرعة المحاكاة',
      simPerWall: 'ث محاكاة / ث',
    },
    river: {
      title: 'نهر الزمن',
      ariaLabel: 'خطّ زمني تفاعلي لتاريخ الدارة',
      live: 'مباشر',
      replay: 'استرجاع',
      idle: 'خامل',
      paused: 'متوقّف',
      returnLive: 'العودة إلى البث المباشر',
      returnLiveShort: 'مباشر',
      scrubHint: 'اسحب للخلف لمراجعة تاريخ الدارة وإعادة التشغيل',
      powerLabel: 'القدرة الكلّية',
      voltageLabel: 'الجهد المهيمن',
      empty: 'شغّل الدارة ليبدأ نهر الزمن بتسجيل تاريخها',
      markers: 'علامات الأحداث',
      frameLabel: 'لقطة',
      memoryLabel: 'الذاكرة',
      markerKind: {
        switch: 'تبديل مفتاح',
        param: 'تعديل معامل',
        compile: 'إعادة بناء الدارة',
        lab: 'خطوة تجربة',
        error: 'خطأ محاكاة',
      },
    },
    errors: {
      E_NO_GROUND: {
        msg: 'تفتقر الدارة إلى عقدة مرجع أرضي (GND)',
        hint: 'أضف عنصر أرضي (GND) وصِله بعقدة المرجع لإتمام الحساب التماثلي.',
      },
      E_SINGULAR: {
        msg: 'المصفوفة الكهربائية شاذّة أو تحتوي على عقدة عائمة أو حلقة مصادر جهد',
        hint: 'تأكّد من عدم وجود عقد غير موصولة بالأرضي أو مصادر جهد موصولة على التوازي مباشرة.',
      },
      E_NO_CONVERGE: {
        msg: 'لم يتقارب الحلّ غير الخطّي خلال المحاولات المتاحة',
        hint: 'تحقّق من قيم المقاومات والانحياز، أو قلّل خطوة الزمن القصوى.',
      },
      E_TIMESTEP: {
        msg: 'صغُرت خطوة الزمن أكثر من الحدّ المسموح عند انتقال حادّ',
        hint: 'تحقّق من وجود سعة أو مقاومة طفيلية كافية عند المفاتيح والثنائيات.',
      },
      E_DIGITAL_LOOP: {
        msg: 'حلقة تغذية راجعة رقمية بلا تأخير مستقرّ (تذبذب صفري)',
        hint: 'أضف تأخير انتشار موجباً أو بوابة متزامنة بالنبضة لكسر الحلقة التوافقية.',
      },
      E_COMPILE: {
        msg: 'تعذّر ترجمة الدارة إلى نموذج محاكاة صالح',
        hint: 'راجع توصيلات العناصر وأسماء العقد المتنازعة.',
      },
      E_WORKER: {
        msg: 'حدث عطل غير متوقّع في خيط المحاكاة الخلفي',
        hint: 'أعد تعيين المحاكاة أو تحقّق من مدخلات الدارة.',
      },
      E_ANALYSIS: {
        msg: 'فشل التحليل المطلوب على نسخة الدارة المعزولة',
        hint: 'تأكّد من صحّة اسم المصدر أو مجال التردّد ووجود الأرضي.',
      },
      E_UNKNOWN: {
        msg: 'حدث خطأ غير معروف أثناء المحاكاة',
        hint: 'جرّب إعادة التعيين أو مراجعة عناصر الدارة.',
      },
    },
  },
  en: {
    status: {
      idle: 'Idle',
      running: 'Running',
      paused: 'Paused',
      error: 'Simulation Error',
      replay: 'Time Replay',
    },
    speed: {
      auto: 'Auto',
      label: 'Simulation Speed',
      simPerWall: 'sim s/s',
    },
    river: {
      title: 'Time River',
      ariaLabel: 'Interactive circuit history timeline',
      live: 'LIVE',
      replay: 'REPLAY',
      idle: 'IDLE',
      paused: 'PAUSED',
      returnLive: 'Return to Live',
      returnLiveShort: 'Live',
      scrubHint: 'Drag back to rewind and replay the entire circuit',
      powerLabel: 'Total Power',
      voltageLabel: 'Dominant Voltage',
      empty: 'Run the simulation to watch the Time River record history',
      markers: 'Event markers',
      frameLabel: 'Frame',
      memoryLabel: 'History',
      markerKind: {
        switch: 'Switch toggled',
        param: 'Parameter changed',
        compile: 'Circuit compiled',
        lab: 'Lab milestone',
        error: 'Simulation error',
      },
    },
    errors: {
      E_NO_GROUND: {
        msg: 'The circuit has no ground reference node (GND)',
        hint: 'Add a Ground (GND) part and connect it to the reference node.',
      },
      E_SINGULAR: {
        msg: 'Singular circuit matrix (floating node, voltage-source loop, or cut-set)',
        hint: 'Check for unconnected pins, floating islands, or shorted ideal voltage sources.',
      },
      E_NO_CONVERGE: {
        msg: 'Nonlinear solver did not converge within the iteration limit',
        hint: 'Check bias values, diode/transistor connections, or try a smaller max timestep.',
      },
      E_TIMESTEP: {
        msg: 'Timestep became too small across a sharp transition',
        hint: 'Ensure realistic series resistance or junction capacitance across switches and diodes.',
      },
      E_DIGITAL_LOOP: {
        msg: 'Zero-delay combinational digital feedback loop exceeded event limit',
        hint: 'Add positive propagation delay (tpd) or a clocked flip-flop in the feedback path.',
      },
      E_COMPILE: {
        msg: 'Could not compile the circuit document',
        hint: 'Inspect disconnected wires or conflicting part parameters.',
      },
      E_WORKER: {
        msg: 'Unexpected error inside simulation worker thread',
        hint: 'Reset the simulation or inspect recent circuit changes.',
      },
      E_ANALYSIS: {
        msg: 'Requested analysis failed on circuit snapshot',
        hint: 'Verify the sweep source, frequency range, and ground connection.',
      },
      E_UNKNOWN: {
        msg: 'Unknown simulation error occurred',
        hint: 'Try resetting the simulation or reviewing circuit parts.',
      },
    },
  },
});

/**
 * Register the 'runtime' namespace onto an i18n instance if available.
 * @param {import('../core/i18n.js').i18n | null | undefined} i18n
 */
export function registerRuntimeStrings(i18n) {
  if (!i18n || typeof i18n.register !== 'function') return;
  i18n.register('runtime', RUNTIME_STRINGS);
}

/**
 * Build a structured bilingual error object matching CONTRACT §7–§8.
 * @param {string} code
 * @param {{ ar?: string, en?: string } | string} [overrideMsg]
 * @param {string[]} [parts]
 * @param {{ ar?: string, en?: string } | string} [overrideHint]
 * @param {string[]} [nets]
 * @returns {{ code: string, msg: { ar: string, en: string }, hint: { ar: string, en: string }, parts: string[], nets: string[] }}
 */
export function makeBilingualError(code, overrideMsg, parts = [], overrideHint, nets = []) {
  const catalogEntry = RUNTIME_STRINGS.en.errors[code]
    ? {
        ar: RUNTIME_STRINGS.ar.errors[code] || RUNTIME_STRINGS.ar.errors.E_UNKNOWN,
        en: RUNTIME_STRINGS.en.errors[code] || RUNTIME_STRINGS.en.errors.E_UNKNOWN,
      }
    : {
        ar: RUNTIME_STRINGS.ar.errors.E_UNKNOWN,
        en: RUNTIME_STRINGS.en.errors.E_UNKNOWN,
      };

  const normalizeBi = (val, fallbackAr, fallbackEn) => {
    if (!val) return { ar: fallbackAr, en: fallbackEn };
    if (typeof val === 'string') return { ar: val, en: val };
    return {
      ar: val.ar || val.en || fallbackAr,
      en: val.en || val.ar || fallbackEn,
    };
  };

  const partSuffix = parts.length ? ` (${parts.join(', ')})` : '';
  const baseMsg = normalizeBi(overrideMsg, catalogEntry.ar.msg, catalogEntry.en.msg);
  const msg = {
    ar: overrideMsg ? baseMsg.ar : `${baseMsg.ar}${partSuffix}`,
    en: overrideMsg ? baseMsg.en : `${baseMsg.en}${partSuffix}`,
  };
  const hint = normalizeBi(overrideHint, catalogEntry.ar.hint, catalogEntry.en.hint);

  return {
    code: code || 'E_UNKNOWN',
    msg,
    hint,
    parts: Array.isArray(parts) ? [...new Set(parts.filter(Boolean))] : [],
    nets: Array.isArray(nets) ? [...new Set(nets.filter(Boolean))] : [],
  };
}
