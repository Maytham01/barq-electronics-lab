/**
 * Bilingual UI strings for the BARQ schematic editor (`app/editor`).
 * Covers tools, canvas actions, palette, inspector, interactive states,
 * validation messages, and accessible screen-reader announcements.
 */

export const EDITOR_STRINGS = {
  ar: {
    'tool.select': 'تحديد',
    'tool.wire': 'سلك',
    'tool.pan': 'تحريك اللوحة',
    'tool.place': 'وضع عنصر',

    'action.undo': 'تراجع',
    'action.redo': 'إعادة',
    'action.rotate': 'تدوير 90°',
    'action.mirror': 'عكس أفقي',
    'action.delete': 'حذف',
    'action.duplicate': 'تكرار',
    'action.copy': 'نسخ',
    'action.cut': 'قص',
    'action.paste': 'لصق',
    'action.fit': 'ملاءمة الدارة',
    'action.selectAll': 'تحديد الكل',
    'action.flipBend': 'عكس مسار السلك',

    'symbols.iec': 'IEC',
    'symbols.ansi': 'ANSI',
    'symbols.standard': 'معيار الرموز',

    'palette.title': 'العناصر',
    'palette.search': 'ابحث (R، مقاومة، cap…)',
    'palette.recent': 'المستخدمة مؤخراً',
    'palette.empty': 'لا توجد عناصر مطابقة للبحث',
    'palette.cat.all': 'الكل',
    'palette.cat.passive': 'سلبيّة',
    'palette.cat.sources': 'مصادر',
    'palette.cat.semis': 'أشباه موصلات',
    'palette.cat.ics': 'دارات متكاملة',
    'palette.cat.logic': 'منطق رقمي',
    'palette.cat.io': 'مفاتيح وإخراج',
    'palette.cat.meta': 'توصيل ومرجع',

    'inspector.title': 'المفتّش',
    'inspector.empty.title': 'مرصد الشحنة جاهز',
    'inspector.empty.body': 'اختر عنصراً أو سلكاً لعرض خصائصه وقراءاته الحيّة، أو اسحب عنصراً من القائمة إلى السماء.',
    'inspector.stats.parts': 'العناصر',
    'inspector.stats.wires': 'الأسلاك',
    'inspector.stats.nets': 'العقد',
    'inspector.params': 'المعاملات',
    'inspector.pins': 'الأطراف والقراءات الحيّة',
    'inspector.pin': 'الطرف',
    'inspector.net': 'العقدة',
    'inspector.voltage': 'الجهد',
    'inspector.current': 'التيار',
    'inspector.power': 'القدرة',
    'inspector.state': 'الحالة',
    'inspector.transform': 'الموضع والاتجاه',
    'inspector.rotation': 'الدوران',
    'inspector.mirror': 'العكس',
    'inspector.mirrored': 'معكوس',
    'inspector.normal': 'عادي',
    'inspector.wire.title': 'سلك توصيل',
    'inspector.wire.vertices': 'نقاط الانعطاف',
    'inspector.wire.addLabel': 'إضافة وسم عقدة',
    'inspector.multi.title': 'عناصر محددة',
    'inspector.multi.count': '{count} عناصر محددة',
    'inspector.scrubHint': 'اسحب أفقياً لتعديل القيمة',
    'inspector.liveBadge': 'حيّ',
    'inspector.overFault': 'تجاوز الحدّ الاسمي',

    'val.invalidNumber': 'أدخل قيمة هندسية صحيحة مثل 4.7k أو 10u',
    'val.tooSmall': 'القيمة أصغر من الحد الأدنى ({min})',
    'val.tooLarge': 'القيمة أكبر من الحد الأقصى ({max})',
    'val.emptyString': 'لا يمكن ترك هذا الحقل فارغاً',

    'canvas.empty.title': 'السماء صافية — ابدأ برسم دارتك',
    'canvas.empty.subtitle': 'اسحب عنصراً من لوحة العناصر أو اضغط R لمقاومة و W لسلك',
    'canvas.ariaLabel': 'لوحة الرسم التخطيطي للدارة الكهربائية',
    'canvas.wireHint': 'انقر لتثبيت نقطة أو انقر على طرف للتوصيل · Space لعكس الزاوية · Esc للإلغاء',
    'canvas.placeHint': 'انقر للوضع على الشبكة · R للتدوير · X للعكس · Esc للإلغاء',

    'interactive.toggleSwitch': 'انقر لتبديل المفتاح',
    'interactive.pressButton': 'اضغط مع الاستمرار لتشغيل الزر',
    'interactive.dragPot': 'اسحب لضبط نسبة المقاومة المتغيرة',
    'interactive.toggleLogic': 'انقر لتبديل الدخل المنطقي (0 / 1)',

    'announce.placed': 'تم وضع {name} ({id})',
    'announce.wired': 'تم توصيل سلك إلى العقدة {net}',
    'announce.selected': 'تم تحديد {count} عنصر',
    'announce.moved': 'تم تحريك التحديد بمقدار ({dx}, {dy})',
    'announce.rotated': 'تم تدوير {count} عنصر 90 درجة',
    'announce.mirrored': 'تم عكس {count} عنصر',
    'announce.deleted': 'تم حذف {count} عنصر',
    'announce.duplicated': 'تم تكرار {count} عنصر',
    'announce.copied': 'تم نسخ {count} عنصر',
    'announce.pasted': 'تم لصق {count} عنصر',
    'announce.undone': 'تم التراجع',
    'announce.redone': 'تمت الإعادة',
    'announce.fit': 'تمت ملاءمة الدارة في الشاشة',
    'announce.paramSet': 'تم تحديث {key} إلى {value}',
    'announce.toolChanged': 'الأداة الحالية: {tool}',
    'announce.switchToggled': 'تم تبديل {id} إلى {state}',
    'announce.on': 'مغلق',
    'announce.off': 'مفتوح',
  },
  en: {
    'tool.select': 'Select',
    'tool.wire': 'Wire',
    'tool.pan': 'Pan Sky',
    'tool.place': 'Place Part',

    'action.undo': 'Undo',
    'action.redo': 'Redo',
    'action.rotate': 'Rotate 90°',
    'action.mirror': 'Mirror',
    'action.delete': 'Delete',
    'action.duplicate': 'Duplicate',
    'action.copy': 'Copy',
    'action.cut': 'Cut',
    'action.paste': 'Paste',
    'action.fit': 'Fit Circuit',
    'action.selectAll': 'Select All',
    'action.flipBend': 'Flip Wire Bend',

    'symbols.iec': 'IEC',
    'symbols.ansi': 'ANSI',
    'symbols.standard': 'Symbol Standard',

    'palette.title': 'Components',
    'palette.search': 'Search (R, C, مقاومة…)',
    'palette.recent': 'Recent',
    'palette.empty': 'No matching components found',
    'palette.cat.all': 'All',
    'palette.cat.passive': 'Passives',
    'palette.cat.sources': 'Sources',
    'palette.cat.semis': 'Semiconductors',
    'palette.cat.ics': 'ICs & Op-Amps',
    'palette.cat.logic': 'Digital Logic',
    'palette.cat.io': 'Switches & I/O',
    'palette.cat.meta': 'Power & Labels',

    'inspector.title': 'Inspector',
    'inspector.empty.title': 'Observatory Ready',
    'inspector.empty.body': 'Select a component or wire to inspect parameters and live telemetry, or drag a component onto the sky.',
    'inspector.stats.parts': 'Parts',
    'inspector.stats.wires': 'Wires',
    'inspector.stats.nets': 'Nets',
    'inspector.params': 'Parameters',
    'inspector.pins': 'Pins & Live Telemetry',
    'inspector.pin': 'Pin',
    'inspector.net': 'Net',
    'inspector.voltage': 'Voltage',
    'inspector.current': 'Current',
    'inspector.power': 'Power',
    'inspector.state': 'State',
    'inspector.transform': 'Placement',
    'inspector.rotation': 'Rotation',
    'inspector.mirror': 'Mirror',
    'inspector.mirrored': 'Mirrored',
    'inspector.normal': 'Normal',
    'inspector.wire.title': 'Wire Segment',
    'inspector.wire.vertices': 'Vertices',
    'inspector.wire.addLabel': 'Attach Net Label',
    'inspector.multi.title': 'Multiple Selection',
    'inspector.multi.count': '{count} items selected',
    'inspector.scrubHint': 'Drag horizontally to scrub value',
    'inspector.liveBadge': 'LIVE',
    'inspector.overFault': 'Rating Exceeded',

    'val.invalidNumber': 'Enter a valid engineering value (e.g. 4.7k, 10u)',
    'val.tooSmall': 'Value is below minimum ({min})',
    'val.tooLarge': 'Value exceeds maximum ({max})',
    'val.emptyString': 'This field cannot be empty',

    'canvas.empty.title': 'Clear sky — begin charting your circuit',
    'canvas.empty.subtitle': 'Drag a part from the palette, or press R for resistor and W for wire',
    'canvas.ariaLabel': 'Schematic circuit drawing canvas',
    'canvas.wireHint': 'Click to place corner or connect pin · Space to flip bend · Esc to cancel',
    'canvas.placeHint': 'Click to place on grid · R to rotate · X to mirror · Esc to cancel',

    'interactive.toggleSwitch': 'Click to toggle switch',
    'interactive.pressButton': 'Press and hold push button',
    'interactive.dragPot': 'Drag knob to adjust wiper position',
    'interactive.toggleLogic': 'Click to toggle logic input (0 / 1)',

    'announce.placed': 'Placed {name} ({id})',
    'announce.wired': 'Connected wire on net {net}',
    'announce.selected': 'Selected {count} item(s)',
    'announce.moved': 'Moved selection by ({dx}, {dy})',
    'announce.rotated': 'Rotated {count} item(s) 90°',
    'announce.mirrored': 'Mirrored {count} item(s)',
    'announce.deleted': 'Deleted {count} item(s)',
    'announce.duplicated': 'Duplicated {count} item(s)',
    'announce.copied': 'Copied {count} item(s)',
    'announce.pasted': 'Pasted {count} item(s)',
    'announce.undone': 'Undone',
    'announce.redone': 'Redone',
    'announce.fit': 'Fitted circuit to view',
    'announce.paramSet': 'Updated {key} to {value}',
    'announce.toolChanged': 'Tool: {tool}',
    'announce.switchToggled': 'Toggled {id} to {state}',
    'announce.on': 'closed',
    'announce.off': 'open',
  },
};

/**
 * Register editor strings with `app.i18n` if available, returning a small helper
 * that works identically both with `app.i18n` and in standalone / Node contexts.
 */
export function initEditorI18n(app) {
  const ext = app?.i18n;
  if (ext?.register) {
    ext.register('editor', EDITOR_STRINGS);
  }

  function lang() {
    if (ext?.lang) return typeof ext.lang === 'function' ? ext.lang() : ext.lang;
    const storeLang = app?.store?.get?.('lang');
    if (storeLang === 'ar' || storeLang === 'en') return storeLang;
    return 'en';
  }

  function t(key, vars) {
    if (ext?.t) {
      const fullKey = key.includes(':') ? key : `editor:${key}`;
      const res = ext.t(fullKey, vars);
      if (res && res !== fullKey) return res;
    }
    const cur = lang();
    let str = EDITOR_STRINGS[cur]?.[key] ?? EDITOR_STRINGS.en[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replaceAll(`{${k}}`, String(v));
      }
    }
    return str;
  }

  function pick(obj) {
    if (obj == null) return '';
    if (typeof obj === 'string') return obj;
    if (ext?.pick) return ext.pick(obj);
    const cur = lang();
    return obj[cur] ?? obj.en ?? obj.ar ?? '';
  }

  return { lang, t, pick };
}
