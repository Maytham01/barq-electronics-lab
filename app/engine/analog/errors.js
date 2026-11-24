/**
 * Bilingual (Arabic / English) error and warning builders for the analog engine.
 * Follows CONTRACT §2 and §8.1 (Latin digits in both languages, natural MSA terms).
 */

/**
 * Formats a list of ids cleanly for bilingual messages.
 * @param {string[]} list
 * @param {number} [limit=6]
 * @returns {string}
 */
function formatList(list, limit = 6) {
  if (!list || list.length === 0) return '';
  if (list.length <= limit) return list.join(', ');
  return `${list.slice(0, limit).join(', ')} (+${list.length - limit})`;
}

/**
 * Builds an E_SINGULAR error when the MNA matrix cannot be factored.
 * @param {{ floatingNodes?: string[], branchElements?: string[], detail?: string }} info
 */
export function makeSingularError({ floatingNodes = [], branchElements = [], detail = '' } = {}) {
  const hasNodes = floatingNodes.length > 0;
  const hasBranches = branchElements.length > 0;
  const nodeStr = formatList(floatingNodes);
  const elemStr = formatList(branchElements);

  let enMsg = 'Singular circuit matrix (no unique solution).';
  let arMsg = 'مصفوفة الدائرة مفردة (لا يوجد حل وحيد للدائرة).';
  let enHint = 'Check that every node has a DC path to ground and no voltage sources or inductors form a short-circuited loop.';
  let arHint = 'تأكّد من وجود مسار تيار مستمر من كل عقدة إلى الأرضي (0)، ومن عدم وجود حلقة مقصورة من مصادر الجهد أو الملفات الحثّية.';

  if (hasBranches && !hasNodes) {
    enMsg = `Singular circuit matrix: voltage-source or inductor loop involving (${elemStr}).`;
    arMsg = `مصفوفة الدائرة مفردة: حلقة مصادر جهد أو ملفات حثّية تشمل (${elemStr}).`;
    enHint = `Remove parallel ideal voltage sources or add small series resistance to break the loop around (${elemStr}).`;
    arHint = `أزل مصادر الجهد المثالية المتوازية أو أضف مقاومة تسلسلية صغيرة لكسر الحلقة حول (${elemStr}).`;
  } else if (hasNodes && !hasBranches) {
    enMsg = `Singular circuit matrix: floating node(s) without DC path to ground (${nodeStr}).`;
    arMsg = `مصفوفة الدائرة مفردة: عقدة/عقد عائمة بلا مسار تيار مستمر إلى الأرضي (${nodeStr}).`;
    enHint = `Connect node(s) (${nodeStr}) to ground through a resistor or DC path.`;
    arHint = `وصّل العقد (${nodeStr}) بالأرضي عبر مقاومة أو مسار تيار مستمر.`;
  } else if (hasNodes && hasBranches) {
    enMsg = `Singular circuit matrix: floating node(s) (${nodeStr}) and constrained branch loop (${elemStr}).`;
    arMsg = `مصفوفة الدائرة مفردة: عقد عائمة (${nodeStr}) وحلقة فروع مقصورة (${elemStr}).`;
    enHint = `Check connections at nodes (${nodeStr}) and elements (${elemStr}).`;
    arHint = `راجع التوصيلات عند العقد (${nodeStr}) والعناصر (${elemStr}).`;
  } else if (detail) {
    enMsg += ` (${detail})`;
    arMsg += ` (${detail})`;
  }

  return {
    ok: false,
    code: 'E_SINGULAR',
    msg: { ar: arMsg, en: enMsg },
    hint: { ar: arHint, en: enHint },
    nodes: floatingNodes,
    elements: branchElements
  };
}

/**
 * Builds an E_NO_CONVERGE error when Newton, gmin stepping, and source stepping fail.
 * @param {{ stage?: string, iters?: number, elements?: string[], nodes?: string[] }} info
 */
export function makeNoConvergeError({ stage = 'dcop', iters = 0, elements = [], nodes = [] } = {}) {
  const elemStr = formatList(elements);
  const nodeStr = formatList(nodes);
  const stageEn = stage === 'tran' ? 'transient step' : stage === 'dcsweep' ? 'DC sweep' : 'DC operating point';
  const stageAr = stage === 'tran' ? 'خطوة التحليل العابر' : stage === 'dcsweep' ? 'مسح التيار المستمر' : 'نقطة التشغيل المستمر';

  const enTarget = elemStr ? ` Near elements: ${elemStr}.` : nodeStr ? ` Near nodes: ${nodeStr}.` : '';
  const arTarget = elemStr ? ` قرب العناصر: ${elemStr}.` : nodeStr ? ` قرب العقد: ${nodeStr}.` : '';

  return {
    ok: false,
    code: 'E_NO_CONVERGE',
    msg: {
      ar: `لم تتقارب حسابات ${stageAr} بعد ${iters} تكراراً.${arTarget}`,
      en: `Newton solver did not converge in ${stageEn} after ${iters} iterations.${enTarget}`
    },
    hint: {
      ar: 'تحقّق من قيم العناصر غير الخطية أو دوائر التغذية الراجعة الموجبة، أو فعّل خيار uic في التحليل العابر أو زد التسامح.',
      en: 'Check nonlinear device parameters or positive-feedback latches; try transient with uic or relaxing tolerances.'
    },
    elements,
    nodes
  };
}

/**
 * Builds an E_TIMESTEP error when adaptive timestep shrinks below dtMin.
 * @param {{ t?: number, dt?: number, elements?: string[] }} info
 */
export function makeTimestepError({ t = 0, dt = 0, elements = [] } = {}) {
  const elemStr = formatList(elements);
  return {
    ok: false,
    code: 'E_TIMESTEP',
    msg: {
      ar: `صَغُرت خطوة الزمن عند t = ${t.toExponential(3)} s (dt = ${dt.toExponential(2)} s) دون التقارب.`,
      en: `Transient timestep collapsed at t = ${t.toExponential(3)} s (dt = ${dt.toExponential(2)} s).`
    },
    hint: {
      ar: elemStr
        ? `توجد قفزة شديدة أو تذبذب غير متقارب قرب (${elemStr}). جرّب method:'bdf2' أو خيار trapDamping.`
        : 'توجد قفزة حادة في الدائرة. جرّب method:"bdf2" أو تفعيل trapDamping أو إضافة مقاومة تسلسلية صغيرة.',
      en: elemStr
        ? `Sharp switching or oscillation near (${elemStr}). Try method:'bdf2', trapDamping:true, or finite rise/fall times.`
        : 'Stiff discontinuity encountered. Try method:"bdf2", trapDamping:true, or adding small series/snubber resistance.'
    },
    elements
  };
}

/**
 * Builds an error when an element type is missing from the device registry.
 * @param {object} el
 */
export function makeUnknownDeviceError(el) {
  return {
    ok: false,
    code: 'E_UNKNOWN_DEVICE',
    msg: {
      ar: `نوع العنصر غير معروف في مكتبة النماذج: "${el.type}" (${el.id}).`,
      en: `Unknown device type "${el.type}" for element "${el.id}".`
    },
    hint: {
      ar: 'تأكّد من تسجيل جميع أنواع العناصر في سجل النماذج المُمرَّر إلى المحرّك.',
      en: 'Ensure the device registry passed to createCircuit defines this device type.'
    },
    elements: [el.id]
  };
}

/**
 * Builds an error for invalid analysis arguments.
 * @param {string} enMsg
 * @param {string} arMsg
 * @param {string[]} [elements]
 */
export function makeInvalidArgError(enMsg, arMsg, elements = []) {
  return {
    ok: false,
    code: 'E_INVALID_ARG',
    msg: { ar: arMsg, en: enMsg },
    hint: {
      ar: 'راجع معاملات التحليل المُدخَلة (نطاق الزمن أو التردد أو اسم المصدر).',
      en: 'Verify analysis arguments (time range, frequency range, step size, or source id).'
    },
    elements
  };
}

/**
 * Builds a bilingual warning when auto-gmin is added to floating nodes.
 * @param {string[]} floatingNodes
 */
export function makeFloatingNodeWarning(floatingNodes) {
  const nodeStr = formatList(floatingNodes);
  return {
    code: 'W_FLOATING_NODE',
    nodes: floatingNodes,
    msg: {
      ar: `تم ربط العقد العائمة (${nodeStr}) بالأرضي تلقائياً عبر موصلية دقيقة (gmin) لإيجاد نقطة التشغيل.`,
      en: `Floating / DC-isolated node(s) (${nodeStr}) automatically tied to ground via gmin.`
    }
  };
}
