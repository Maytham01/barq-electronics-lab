/**
 * Bilingual strings for A08 Instruments (Modern Standard Arabic + English).
 * Follows CONTRACT §6 and DESIGN.md terminology.
 */
export const STRINGS = {
  ar: {
    'deck.title': 'منصّة الرصد',
    'deck.emptyTitle': 'لا توجد أجهزة مفتوحة في منصّة الرصد',
    'deck.emptyHint': 'أضف جهازاً من الشريط العلوي أو ثبّت عدسةً من المخطّط بنقرة مزدوجة.',
    'deck.add': 'إضافة جهاز',
    'deck.collapse': 'طي المنصّة',
    'deck.expand': 'توسيع المنصّة',
    'deck.split': 'تقسيم العرض',
    'deck.single': 'عرض مفرد',
    'deck.pin': 'تثبيت في المنصّة',
    'deck.unpin': 'إعادة كعدسة',
    'deck.close': 'إغلاق',

    'kind.scope': 'راسم الإشارة',
    'kind.dmm': 'المقياس المتعدّد',
    'kind.fgen': 'مولّد الإشارات',
    'kind.psu': 'مصدر القدرة',
    'kind.bode': 'مخطّط بود',
    'kind.logic': 'محلّل المنطق',
    'kind.curve': 'راسم I–V',

    'lens.scope': 'عدسة راسم الإشارة',
    'lens.dmm': 'مقياس هلالي',
    'lens.outerRing': 'الحلقة الخارجية: فولت/قسم',
    'lens.innerRing': 'الحلقة الداخلية: زمن/قسم',
    'lens.dragNeedle': 'اسحب طرف الإبرة لتغيير نقطة القياس',
    'lens.noTarget': 'انقر على عقدة أو عنصر',

    'scope.ch': 'قناة',
    'scope.math': 'حساب A−B',
    'scope.net': 'العقدة',
    'scope.vdiv': 'فولت/قسم',
    'scope.tdiv': 'زمن/قسم',
    'scope.pos': 'الإزاحة',
    'scope.coupling': 'الاقتران',
    'scope.probe': 'المجسّ',
    'scope.trigger': 'القدح',
    'scope.trigSrc': 'المصدر',
    'scope.trigEdge': 'الحافّة',
    'scope.trigRise': 'صاعدة',
    'scope.trigFall': 'هابطة',
    'scope.trigLevel': 'المستوى',
    'scope.trigMode': 'النمط',
    'scope.modeAuto': 'تلقائي',
    'scope.modeNormal': 'عادي',
    'scope.modeSingle': 'أحادي',
    'scope.rearm': 'إعادة تسليح',
    'scope.holdoff': 'فترة الكبح',
    'scope.roll': 'دحرجة',
    'scope.autoset': 'ضبط تلقائي',
    'scope.viewMode': 'نمط العرض',
    'scope.viewYT': 'Y–T زمني',
    'scope.viewXY': 'نمط XY',
    'scope.viewFFT': 'طيف FFT',
    'scope.window': 'النافذة',
    'scope.winHann': 'هان Hann',
    'scope.winFlat': 'مسطّحة القمّة',
    'scope.winRect': 'مستطيلة',
    'scope.cursors': 'المؤشّرات',
    'scope.curOff': 'إيقاف',
    'scope.curV': 'الجهد ΔV',
    'scope.curT': 'الزمن Δt',
    'scope.curBoth': 'الكل',
    'scope.phosphor': 'فوسفور',
    'scope.triggered': 'مقدوح',
    'scope.waiting': 'بانتظار القدح',
    'scope.freerun': 'مسح حرّ',
    'scope.stopped': 'متوقّف',
    'scope.meas': 'القياسات',
    'scope.vpp': 'Vpp',
    'scope.vrms': 'Vrms',
    'scope.vavg': 'Vavg',
    'scope.freq': 'التردّد',
    'scope.period': 'الدور',
    'scope.duty': 'التشغيل',
    'scope.rise': 'الصعود',
    'scope.fall': 'الهبوط',
    'scope.peakFreq': 'قمّة الطيف',
    'scope.thd': 'التشوّه THD',

    'dmm.vdc': 'جهد DC',
    'dmm.vac': 'جهد AC',
    'dmm.idc': 'تيار DC',
    'dmm.iac': 'تيار AC',
    'dmm.res': 'مقاومة Ω',
    'dmm.diode': 'ثنائي',
    'dmm.hold': 'تثبيت',
    'dmm.minmax': 'أدنى/أقصى',
    'dmm.reset': 'تصفير',
    'dmm.autoRange': 'مدى تلقائي',
    'dmm.range': 'المدى',
    'dmm.min': 'الأدنى',
    'dmm.max': 'الأقصى',
    'dmm.avg': 'المتوسّط',
    'dmm.measuring': 'جارٍ القياس…',
    'dmm.openCircuit': 'دائرة مفتوحة OL',
    'dmm.target': 'نقطة القياس',
    'dmm.refNode': 'المرجع',

    'fgen.part': 'مولّد الإشارة',
    'fgen.wave': 'شكل الموجة',
    'fgen.sine': 'جيبية',
    'fgen.square': 'مربّعة',
    'fgen.triangle': 'مثلّثة',
    'fgen.saw': 'سنّ منشار',
    'fgen.freq': 'التردّد',
    'fgen.amp': 'السعة',
    'fgen.offset': 'الإزاحة DC',
    'fgen.duty': 'نسبة التشغيل',
    'fgen.noParts': 'لا يوجد عنصر FGEN في الدائرة',

    'psu.part': 'مصدر القدرة',
    'psu.voltage': 'الجهد المضبوط',
    'psu.current': 'التيار الفعلي',
    'psu.power': 'القدرة',
    'psu.rint': 'المقاومة الداخلية',
    'psu.output': 'الخرج',
    'psu.on': 'مفعّل',
    'psu.off': 'مكتوم',
    'psu.noParts': 'لا يوجد مصدر VDC أو BAT في الدائرة',

    'bode.inNet': 'عقدة الدخل',
    'bode.outNet': 'عقدة الخرج',
    'bode.ref1v': '1 V (مرجع)',
    'bode.fstart': 'من تردّد',
    'bode.fstop': 'إلى تردّد',
    'bode.points': 'نقاط/عقد',
    'bode.run': 'تشغيل المسح',
    'bode.running': 'جارٍ المسح…',
    'bode.f3db': 'تردّد −3 dB',
    'bode.phase3db': 'الطور عند −3 dB',
    'bode.ugf': 'الكسب الأحادي',
    'bode.pm': 'هامش الطور',
    'bode.gm': 'هامش الكسب',
    'bode.mag': 'المقدار (dB)',
    'bode.phase': 'الطور (°)',
    'bode.marker1': 'مؤشّر M1',
    'bode.marker2': 'مؤشّر M2',

    'curve.part': 'العنصر',
    'curve.vstart': 'جهد البدء',
    'curve.vstop': 'جهد الانتهاء',
    'curve.vstep': 'الخطوة',
    'curve.stepParam': 'معامل العائلة',
    'curve.run': 'رسم المنحنى',
    'curve.vf': 'جهد الانحياز Vf',
    'curve.vz': 'جهد الانهيار Vz',
    'curve.ron': 'مقاومة التوصيل Ron',
    'curve.rz': 'مقاومة زينر Rz',
    'curve.icmax': 'أقصى تيار Ic',
    'curve.idmax': 'أقصى تيار Id',
    'curve.beta': 'كسب التيار β',
    'curve.rds': 'مقاومة القناة Rds',
    'curve.cursor': 'المؤشّر',
    'curve.noParts': 'ثنائي مرجعي 1N4148',

    'logic.channels': 'القنوات الرقمية',
    'logic.decoder': 'فكّ التشفير',
    'logic.none': 'بدون',
    'logic.uart': 'UART',
    'logic.i2c': 'I²C',
    'logic.spi': 'SPI',
    'logic.baud': 'الباود',
    'logic.exportVcd': 'تصدير VCD',
    'logic.exported': 'تمّ تصدير ملف VCD',
    'logic.sampleRate': 'زمن النافذة',
    'logic.decodedFrames': 'الإطارات المفكّكة',

    'cmd.openScope': 'أجهزة: فتح راسم الإشارة',
    'cmd.openDmm': 'أجهزة: فتح المقياس المتعدّد',
    'cmd.openFgen': 'أجهزة: فتح مولّد الإشارات',
    'cmd.openPsu': 'أجهزة: فتح مصدر القدرة',
    'cmd.openBode': 'أجهزة: فتح مخطّط بود',
    'cmd.openLogic': 'أجهزة: فتح محلّل المنطق',
    'cmd.openCurve': 'أجهزة: فتح راسم I–V',
    'cmd.autoSet': 'أجهزة: ضبط تلقائي لراسم الإشارة',
    'cmd.toggleDeck': 'أجهزة: إظهار/إخفاء منصّة الرصد',
  },

  en: {
    'deck.title': 'Observatory Deck',
    'deck.emptyTitle': 'No instruments docked',
    'deck.emptyHint': 'Open an instrument above or double-click any canvas probe lens to pin it here.',
    'deck.add': 'Add Instrument',
    'deck.collapse': 'Collapse Deck',
    'deck.expand': 'Expand Deck',
    'deck.split': 'Split View',
    'deck.single': 'Single View',
    'deck.pin': 'Pin to Deck',
    'deck.unpin': 'Pop to Lens',
    'deck.close': 'Close',

    'kind.scope': 'Oscilloscope',
    'kind.dmm': 'Multimeter',
    'kind.fgen': 'Function Gen',
    'kind.psu': 'Power Supply',
    'kind.bode': 'Bode Plotter',
    'kind.logic': 'Logic Analyzer',
    'kind.curve': 'I–V Tracer',

    'lens.scope': 'Scope Probe Lens',
    'lens.dmm': 'Crescent DMM',
    'lens.outerRing': 'Outer ring: Volts/div',
    'lens.innerRing': 'Inner ring: Time/div',
    'lens.dragNeedle': 'Drag probe needle tip to re-attach',
    'lens.noTarget': 'Click a net or part',

    'scope.ch': 'CH',
    'scope.math': 'Math A−B',
    'scope.net': 'Net',
    'scope.vdiv': 'V/div',
    'scope.tdiv': 'Time/div',
    'scope.pos': 'Offset',
    'scope.coupling': 'Coupling',
    'scope.probe': 'Probe',
    'scope.trigger': 'Trigger',
    'scope.trigSrc': 'Source',
    'scope.trigEdge': 'Edge',
    'scope.trigRise': 'Rising',
    'scope.trigFall': 'Falling',
    'scope.trigLevel': 'Level',
    'scope.trigMode': 'Mode',
    'scope.modeAuto': 'Auto',
    'scope.modeNormal': 'Normal',
    'scope.modeSingle': 'Single',
    'scope.rearm': 'Re-arm',
    'scope.holdoff': 'Holdoff',
    'scope.roll': 'Roll',
    'scope.autoset': 'Auto-Set',
    'scope.viewMode': 'Display',
    'scope.viewYT': 'Y–T Time',
    'scope.viewXY': 'XY Mode',
    'scope.viewFFT': 'FFT Spectrum',
    'scope.window': 'Window',
    'scope.winHann': 'Hann',
    'scope.winFlat': 'Flat-Top',
    'scope.winRect': 'Rect',
    'scope.cursors': 'Cursors',
    'scope.curOff': 'Off',
    'scope.curV': 'Volt ΔV',
    'scope.curT': 'Time Δt',
    'scope.curBoth': 'Both',
    'scope.phosphor': 'Phosphor',
    'scope.triggered': 'TRIG',
    'scope.waiting': 'WAIT',
    'scope.freerun': 'AUTO',
    'scope.stopped': 'STOP',
    'scope.meas': 'Measurements',
    'scope.vpp': 'Vpp',
    'scope.vrms': 'Vrms',
    'scope.vavg': 'Vavg',
    'scope.freq': 'Freq',
    'scope.period': 'Period',
    'scope.duty': 'Duty',
    'scope.rise': 'Rise',
    'scope.fall': 'Fall',
    'scope.peakFreq': 'Peak',
    'scope.thd': 'THD',

    'dmm.vdc': 'DC V',
    'dmm.vac': 'AC V',
    'dmm.idc': 'DC I',
    'dmm.iac': 'AC I',
    'dmm.res': 'Ω Res',
    'dmm.diode': 'Diode',
    'dmm.hold': 'HOLD',
    'dmm.minmax': 'MIN/MAX',
    'dmm.reset': 'Reset',
    'dmm.autoRange': 'Auto',
    'dmm.range': 'Range',
    'dmm.min': 'MIN',
    'dmm.max': 'MAX',
    'dmm.avg': 'AVG',
    'dmm.measuring': 'Measuring…',
    'dmm.openCircuit': 'OL',
    'dmm.target': 'Probe',
    'dmm.refNode': 'Ref',

    'fgen.part': 'Source Part',
    'fgen.wave': 'Waveform',
    'fgen.sine': 'Sine',
    'fgen.square': 'Square',
    'fgen.triangle': 'Triangle',
    'fgen.saw': 'Sawtooth',
    'fgen.freq': 'Frequency',
    'fgen.amp': 'Amplitude',
    'fgen.offset': 'DC Offset',
    'fgen.duty': 'Duty Cycle',
    'fgen.noParts': 'No FGEN part in circuit',

    'psu.part': 'Supply Part',
    'psu.voltage': 'Set Voltage',
    'psu.current': 'Current',
    'psu.power': 'Power',
    'psu.rint': 'Internal R',
    'psu.output': 'Output',
    'psu.on': 'ON',
    'psu.off': 'OFF',
    'psu.noParts': 'No VDC or BAT part in circuit',

    'bode.inNet': 'Input Net',
    'bode.outNet': 'Output Net',
    'bode.ref1v': '1 V (Ref)',
    'bode.fstart': 'Start f',
    'bode.fstop': 'Stop f',
    'bode.points': 'Pts/dec',
    'bode.run': 'Run AC Sweep',
    'bode.running': 'Sweeping…',
    'bode.f3db': '−3 dB Cutoff',
    'bode.phase3db': '∠ @ −3 dB',
    'bode.ugf': 'Unity Gain f',
    'bode.pm': 'Phase Margin',
    'bode.gm': 'Gain Margin',
    'bode.mag': 'Magnitude (dB)',
    'bode.phase': 'Phase (°)',
    'bode.marker1': 'Marker M1',
    'bode.marker2': 'Marker M2',

    'curve.part': 'Device',
    'curve.vstart': 'V Start',
    'curve.vstop': 'V Stop',
    'curve.vstep': 'V Step',
    'curve.stepParam': 'Family Step',
    'curve.run': 'Trace I–V',
    'curve.vf': 'Forward Vf',
    'curve.vz': 'Breakdown Vz',
    'curve.ron': 'On-Res Ron',
    'curve.rz': 'Zener Rz',
    'curve.icmax': 'Max Ic',
    'curve.idmax': 'Max Id',
    'curve.beta': 'Current Gain β',
    'curve.rds': 'Channel Rds',
    'curve.cursor': 'Cursor',
    'curve.noParts': '1N4148 (Reference)',

    'logic.channels': 'Digital Nets',
    'logic.decoder': 'Decoder',
    'logic.none': 'None',
    'logic.uart': 'UART',
    'logic.i2c': 'I²C',
    'logic.spi': 'SPI',
    'logic.baud': 'Baud',
    'logic.exportVcd': 'Export VCD',
    'logic.exported': 'VCD exported',
    'logic.sampleRate': 'Window',
    'logic.decodedFrames': 'Decoded Frames',

    'cmd.openScope': 'Instruments: Open Oscilloscope',
    'cmd.openDmm': 'Instruments: Open Multimeter',
    'cmd.openFgen': 'Instruments: Open Function Generator',
    'cmd.openPsu': 'Instruments: Open Power Supply',
    'cmd.openBode': 'Instruments: Open Bode Plotter',
    'cmd.openLogic': 'Instruments: Open Logic Analyzer',
    'cmd.openCurve': 'Instruments: Open I–V Tracer',
    'cmd.autoSet': 'Instruments: Scope Auto-Set',
    'cmd.toggleDeck': 'Instruments: Toggle Observatory Deck',
  },
};

/**
 * Create a localized translator helper bound to an optional app.i18n.
 */
export function createI18nAdapter(app) {
  let localLang = app?.store?.get?.('lang') || app?.i18n?.lang || 'en';
  const listeners = new Set();

  if (app?.i18n?.register) {
    try {
      app.i18n.register('instruments', STRINGS);
    } catch {
      // tolerate partial mock i18n
    }
  }

  function currentLang() {
    if (app?.i18n?.lang) return app.i18n.lang === 'ar' ? 'ar' : 'en';
    const stLang = app?.store?.get?.('lang');
    if (stLang === 'ar' || stLang === 'en') return stLang;
    return localLang;
  }

  function t(key, vars) {
    const lang = currentLang();
    if (app?.i18n?.t) {
      const res = app.i18n.t(`instruments:${key}`, vars);
      if (res && res !== `instruments:${key}` && res !== key) return res;
    }
    const table = STRINGS[lang] || STRINGS.en;
    let str = table[key] ?? STRINGS.en[key] ?? key;
    if (vars && typeof str === 'string') {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replaceAll(`{${k}}`, String(v));
      }
    }
    return str;
  }

  function pick(obj) {
    if (!obj || typeof obj !== 'object') return String(obj ?? '');
    const lang = currentLang();
    return obj[lang] ?? obj.en ?? obj.ar ?? '';
  }

  function setLang(lang) {
    localLang = lang === 'ar' ? 'ar' : 'en';
    if (app?.i18n?.set) app.i18n.set(localLang);
    else if (app?.store?.set) app.store.set('lang', localLang);
    for (const fn of listeners) fn(localLang);
  }

  function onChange(fn) {
    listeners.add(fn);
    const offs = [];
    if (app?.i18n?.on) offs.push(app.i18n.on((l) => fn(l || currentLang())));
    if (app?.bus?.on) offs.push(app.bus.on('lang:changed', ({ lang }) => fn(lang || currentLang())));
    if (app?.store?.sub) offs.push(app.store.sub('lang', (l) => fn(l || currentLang())));
    return () => {
      listeners.delete(fn);
      for (const off of offs) if (typeof off === 'function') off();
    };
  }

  return {
    t,
    pick,
    get lang() { return currentLang(); },
    get dir() { return currentLang() === 'ar' ? 'rtl' : 'ltr'; },
    setLang,
    onChange,
  };
}
