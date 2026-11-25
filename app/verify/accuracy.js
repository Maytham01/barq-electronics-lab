/**
 * @fileoverview BARQ Public Analytic Accuracy Report Renderer (A10).
 * Reads `results.json` dynamically (never hardcoded numbers), renders bilingual
 * summaries, module readiness, interactive Canvas2D simulated-vs-analytic plots,
 * and filterable validation tables using the `app/ui/` Observatory kit.
 */

import { icon, setTheme, getTheme, prefersReducedMotion } from '../ui/kit.js';

const STRINGS = {
  ar: {
    pageTitle: 'BARQ | بَرْق — تقرير الدقة والتحقق التحليلي',
    hdrTitle: 'مرصد الدقة والتحقق التحليلي',
    hdrSub: 'مقارنة مباشرة بين محركات بَرْق والحلول الرياضية المغلقة',
    navLab: 'المختبر',
    eyebrow: 'مُقاس من results.json · فيزياء مغلقة الصيغة',
    heroHeading: 'الأدلة القياسية لمحركات بَرْق',
    heroDesc:
      'كل رقم في هذا التقرير مُقاس آلياً عبر تمرير الدوائر من المصرّف إلى المحركات الحقيقية (A05 ← A02 / A03 / A04). الحالات المعتمدة على وحدات قيد الإنجاز تُسجَّل بصدق كـ «مؤجَّلة» مع ذكر السبب ولا تُحتسب ناجحة أبداً.',
    kpiTotal: 'إجمالي الحالات',
    kpiTotalNote: 'مجموعة الاختبارات التحليلية',
    kpiPassed: 'ناجحة',
    kpiFailed: 'فاشلة',
    kpiNoRegressions: 'بلا إخفاقات',
    kpiNeedsAttn: 'يتطلب مراجعة',
    kpiSkipped: 'مؤجَّلة بانتظار التبعيات',
    kpiNeverPass: 'لا تُحتسب ناجحة',
    kpiMedianErr: 'الوسيط للخطأ النسبي',
    kpiMaxErr: 'أقصى خطأ نسبي',
    kpiExecutedNote: 'من الحالات المنفَّذة',
    kpiExactNote: 'للحالات التحليلية الدقيقة',
    kpiRuntime: 'زمن التشغيل الكلي',
    refExactGroup: 'الحالات التحليلية المغلقة الدقيقة',
    refApproxGroup: 'تقريبات هندسية من الرتبة الأولى (مستثناة من أقصى خطأ دقيق)',
    refApproxBadge: 'تقريب',
    refNoteLabel: 'ملاحظة المرجع',
    secModules: 'جاهزية الوحدات البرمجية',
    secModulesSub: 'فحص حي لنقاط الدخول المطلوبة',
    secPlots: 'منحنيات المحاكاة مقابل الحل التحليلي',
    secPlotsSub: 'مرّر المؤشر فوق أي مخطط لقراءة القيم اللحظية والخطأ',
    secTable: 'مصفوفة التحقق الكاملة',
    secTableSub: 'اضغط على أي صف لعرض الصيغة الرياضية وتفصيل نقاط القياس',
    modReady: 'جاهز',
    modNotReady: 'غير جاهز',
    legendAnalytic: 'الحل التحليلي',
    legendSim: 'محاكاة بَرْق',
    legendAnalytic2: 'الطور التحليلي',
    legendSim2: 'الطور المُحاكى',
    hoverHint: 'مرّر المؤشر على المخطط للمعاينة الدقيقة',
    searchPlaceholder: 'ابحث بالاسم أو المعرّف أو الصيغة...',
    catAll: 'الكل',
    catDc: 'تيار مستمر',
    catTransient: 'استجابة عابرة',
    catAc: 'تيار متردد',
    catSemis: 'أشباه الموصلات',
    catIc: 'دوائر متكاملة',
    catDigital: 'رقمي',
    catMixed: 'مختلط',
    stAll: 'كل الحالات',
    stPass: 'ناجح',
    stFail: 'فاشل',
    stSkip: 'مؤجَّل',
    colCase: 'الحالة الاختبارية',
    colCat: 'الفئة',
    colMetric: 'المقياس',
    colExpected: 'المتوقع تحليلياً',
    colGot: 'نتيجة المحاكاة',
    colErr: 'الخطأ النسبي',
    colTol: 'السماحية',
    colTime: 'الزمن',
    colStatus: 'الحالة',
    ptLabel: 'نقطة القياس',
    ptExpected: 'المتوقع',
    ptGot: 'المُقاس',
    ptAbsErr: 'الخطأ المطلق',
    ptRelErr: 'الخطأ %',
    ptStatus: 'النتيجة',
    formulaLabel: 'الصيغة المغلقة',
    tolLabel: 'حدود السماحية',
    noRowsTitle: 'لا توجد حالات مطابقة',
    noRowsDesc: 'جرّب تغيير مرشّحات الفئة أو البحث.',
    loadErrTitle: 'تعذّر تحميل results.json',
    loadErrDesc: 'شغّل الأمر `node app/verify/run.mjs` لتوليد قياسات الدقة الحقيقية.',
    footerNote: 'BARQ | بَرْق — مختبر إلكترونيات مفتوح المصدر · جميع القيم من القياس الفعلي دون تعديل يدوي.',
    themeToDay: 'التبديل إلى خريطة النهار',
    themeToNight: 'التبديل إلى خريطة الليل',
    generatedLabel: 'تاريخ التوليد',
  },
  en: {
    pageTitle: 'BARQ | بَرْق — Analytic Accuracy Report',
    hdrTitle: 'Analytic Accuracy Observatory',
    hdrSub: 'Direct verification of BARQ engines against closed-form physics',
    navLab: 'Open Lab',
    eyebrow: 'MEASURED FROM results.json · CLOSED-FORM BENCHMARKS',
    heroHeading: 'Evidence-First Engine Verification',
    heroDesc:
      'Every number on this page is measured by compiling real .barq schematics through A05 and running them on A02/A03/A04. Cases whose upstream modules or devices are not yet complete are reported honestly as skipped — never faked.',
    kpiTotal: 'Total Cases',
    kpiTotalNote: 'Analytic validation suite',
    kpiPassed: 'Passed',
    kpiFailed: 'Failed',
    kpiNoRegressions: '0 regressions',
    kpiNeedsAttn: 'Needs attention',
    kpiSkipped: 'Skipped (Awaiting Deps)',
    kpiNeverPass: 'Never marked as pass',
    kpiMedianErr: 'Median Rel. Error',
    kpiMaxErr: 'Worst Rel. Error',
    kpiExecutedNote: 'Across executed cases',
    kpiExactNote: 'Exact closed-form cases',
    kpiRuntime: 'Total Suite Runtime',
    refExactGroup: 'Exact Closed-Form Cases',
    refApproxGroup: 'First-Order Engineering Approximations (excluded from exact worst error)',
    refApproxBadge: 'APPROX',
    refNoteLabel: 'Reference Note',
    secModules: 'Module Readiness',
    secModulesSub: 'Live probe of required engine and model entrypoints',
    secPlots: 'Simulated vs. Analytic Curves',
    secPlotsSub: 'Hover any chart to inspect instantaneous analytic, simulated, and error values',
    secTable: 'Full Validation Matrix',
    secTableSub: 'Click any row to inspect its closed-form formula and checkpoint measurements',
    modReady: 'READY',
    modNotReady: 'NOT READY',
    legendAnalytic: 'Analytic Reference',
    legendSim: 'BARQ Simulated',
    legendAnalytic2: 'Analytic Phase',
    legendSim2: 'Simulated Phase',
    hoverHint: 'Hover over chart to inspect data points',
    searchPlaceholder: 'Filter by title, ID, or metric...',
    catAll: 'All',
    catDc: 'DC',
    catTransient: 'Transient',
    catAc: 'AC',
    catSemis: 'Semis',
    catIc: 'IC',
    catDigital: 'Digital',
    catMixed: 'Mixed',
    stAll: 'All Statuses',
    stPass: 'Pass',
    stFail: 'Fail',
    stSkip: 'Skipped',
    colCase: 'Validation Case',
    colCat: 'Category',
    colMetric: 'Metric',
    colExpected: 'Analytic',
    colGot: 'Simulated',
    colErr: 'Rel. Error',
    colTol: 'Tolerance',
    colTime: 'Time',
    colStatus: 'Status',
    ptLabel: 'Checkpoint',
    ptExpected: 'Expected',
    ptGot: 'Simulated',
    ptAbsErr: 'Abs Error',
    ptRelErr: 'Rel Error',
    ptStatus: 'Status',
    formulaLabel: 'Closed-Form Formula',
    tolLabel: 'Tolerance Budget',
    noRowsTitle: 'No matching cases',
    noRowsDesc: 'Adjust the category, status, or search filter.',
    loadErrTitle: 'Unable to load results.json',
    loadErrDesc: 'Run `node app/verify/run.mjs` to generate measured verification results.',
    footerNote: 'BARQ | بَرْق — Open Electronics Observatory · Numbers sourced strictly from results.json.',
    themeToDay: 'Switch to Day chart',
    themeToNight: 'Switch to Night chart',
    generatedLabel: 'Generated',
  },
};

const CATEGORIES = [
  ['all', 'catAll'],
  ['dc', 'catDc'],
  ['transient', 'catTransient'],
  ['ac', 'catAc'],
  ['semis', 'catSemis'],
  ['ic', 'catIc'],
  ['digital', 'catDigital'],
  ['mixed', 'catMixed'],
];

const STATUSES = [
  ['all', 'stAll'],
  ['pass', 'stPass'],
  ['fail', 'stFail'],
  ['skipped', 'stSkip'],
];

const state = {
  lang: 'ar',
  theme: 'night',
  data: null,
  loadError: null,
  cat: 'all',
  status: 'all',
  query: '',
  expanded: new Set(),
  plotDrawers: [],
};

function readInitialPrefs() {
  const params = new URLSearchParams(window.location.search);
  const qLang = params.get('lang');
  const qTheme = params.get('theme');

  let storedLang = null;
  let storedTheme = null;
  try {
    storedLang = localStorage.getItem('barq.lang');
    storedTheme = localStorage.getItem('barq.theme');
  } catch { /* ignore storage restrictions */ }

  const navLang = (navigator.language || '').toLowerCase().startsWith('ar') ? 'ar' : 'en';
  state.lang = (qLang === 'ar' || qLang === 'en')
    ? qLang
    : (storedLang === 'ar' || storedLang === 'en' ? storedLang : navLang);

  state.theme = (qTheme === 'night' || qTheme === 'day')
    ? qTheme
    : (storedTheme === 'night' || storedTheme === 'day' ? storedTheme : 'night');
}

function t(key) {
  return STRINGS[state.lang]?.[key] ?? STRINGS.en[key] ?? key;
}

function pick(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  return obj[state.lang] || obj.en || obj.ar || '';
}

function fmtNum(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e4 || abs < 1e-3) return val.toExponential(4);
  return Number(val.toPrecision(5)).toString();
}

function fmtTol(tol) {
  if (!tol) return '—';
  const parts = [];
  if (tol.relPct !== undefined) parts.push(`±${tol.relPct}%`);
  if (tol.abs !== undefined) parts.push(`±${fmtNum(tol.abs)}`);
  return parts.join(' + ') || '—';
}

function applyLangAndTheme({ animateTheme = false } = {}) {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('pageTitle');
  setTheme(state.theme, { animate: animateTheme && !prefersReducedMotion() });

  const arBtn = document.getElementById('lang-ar');
  const enBtn = document.getElementById('lang-en');
  if (arBtn && enBtn) {
    arBtn.setAttribute('aria-pressed', String(state.lang === 'ar'));
    enBtn.setAttribute('aria-pressed', String(state.lang === 'en'));
  }

  const themeBtn = document.getElementById('theme-btn');
  if (themeBtn) {
    themeBtn.replaceChildren(icon(state.theme === 'night' ? 'theme-day' : 'theme-night'));
    themeBtn.setAttribute('aria-label', state.theme === 'night' ? t('themeToDay') : t('themeToNight'));
    themeBtn.title = state.theme === 'night' ? t('themeToDay') : t('themeToNight');
  }

  try {
    localStorage.setItem('barq.lang', state.lang);
    localStorage.setItem('barq.theme', state.theme);
  } catch { /* ignore */ }
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function setHeadingWithIcon(id, iconName, text) {
  const el = document.getElementById(id);
  if (!el) return;
  el.replaceChildren(icon(iconName, { size: 'md' }), document.createTextNode(text));
}

function renderStaticChrome() {
  setText('hdr-title', t('hdrTitle'));
  setText('hdr-sub', t('hdrSub'));
  setText('nav-lab-lbl', t('navLab'));
  setText('hero-eyebrow', t('eyebrow'));
  setText('hero-heading', t('heroHeading'));
  setText('hero-desc', t('heroDesc'));
  setHeadingWithIcon('sec-modules-title', 'info', t('secModules'));
  setText('sec-modules-sub', t('secModulesSub'));
  setHeadingWithIcon('sec-plots-title', 'bode', t('secPlots'));
  setText('sec-plots-sub', t('secPlotsSub'));
  setHeadingWithIcon('sec-table-title', 'docs', t('secTable'));
  setText('sec-table-sub', t('secTableSub'));
  setText('footer-note', t('footerNote'));

  const searchInput = document.getElementById('search-input');
  if (searchInput) searchInput.placeholder = t('searchPlaceholder');

  const navBtn = document.getElementById('nav-lab-btn');
  if (navBtn && !navBtn.querySelector('svg')) {
    navBtn.prepend(icon('spark', { size: 'sm' }));
  }
  const searchWrap = document.getElementById('search-wrap');
  if (searchWrap && !searchWrap.querySelector('svg')) {
    searchWrap.prepend(icon('search', { size: 'sm' }));
  }
}

function renderMetaAndKpis(data) {
  const s = data.summary;
  setText('meta-schema', data.schema || 'barq-verify-results-v1');
  const metaTimeEl = document.getElementById('meta-time');
  if (metaTimeEl) {
    const ts = data.generatedAt?.replace('T', ' ').replace(/\.\d+Z$/, ' UTC') || '—';
    const tsSpan = document.createElement('span');
    tsSpan.className = 'mono';
    tsSpan.textContent = ts;
    metaTimeEl.replaceChildren(document.createTextNode(`${t('generatedLabel')}: `), tsSpan);
  }
  setText('meta-node', `Node ${data.nodeVersion || '—'} · ${data.platform || '—'} · ${data.durationMs?.toFixed(1) ?? '—'} ms`);

  const kpis = [
    { label: t('kpiTotal'), val: String(s.total), cls: 'acc-kpi-val--brass', note: t('kpiTotalNote'), ico: 'docs' },
    { label: t('kpiPassed'), val: `${s.passed}/${s.executed}`, cls: 'acc-kpi-val--ok', note: s.passRateOfExecutedPct != null ? `${s.passRateOfExecutedPct}% ${t('kpiExecutedNote')}` : '—', ico: 'ok' },
    { label: t('kpiFailed'), val: String(s.failed), cls: s.failed > 0 ? 'acc-kpi-val--error' : 'acc-kpi-val--ok', note: s.failed === 0 ? t('kpiNoRegressions') : t('kpiNeedsAttn'), ico: s.failed > 0 ? 'error' : 'check' },
    { label: t('kpiSkipped'), val: String(s.skipped), cls: s.skipped > 0 ? 'acc-kpi-val--warn' : 'acc-kpi-val--ok', note: t('kpiNeverPass'), ico: 'warn' },
    { label: t('kpiMedianErr'), val: s.medianRelErrorPct != null ? `${s.medianRelErrorPct.toFixed(4)}%` : '—', cls: 'acc-kpi-val--brass', note: t('kpiExactNote'), ico: 'curve' },
    { label: t('kpiMaxErr'), val: s.maxRelErrorPct != null ? `${s.maxRelErrorPct.toFixed(4)}%` : '—', cls: 'acc-kpi-val--brass', note: t('kpiExactNote'), ico: 'scope' },
  ];

  const grid = document.getElementById('kpi-grid');
  grid.replaceChildren(...kpis.map((k) => {
    const card = document.createElement('div');
    card.className = 'bq-card acc-kpi';

    const lbl = document.createElement('div');
    lbl.className = 'acc-kpi-label';
    const lblText = document.createElement('span');
    lblText.textContent = k.label;
    lbl.append(lblText, icon(k.ico, { size: 'sm' }));

    const val = document.createElement('div');
    val.className = `acc-kpi-val ${k.cls}`;
    val.textContent = k.val;

    const note = document.createElement('div');
    note.className = 'acc-kpi-note';
    note.textContent = k.note;

    card.append(lbl, val, note);
    return card;
  }));
}

function renderModules(data) {
  const grid = document.getElementById('modules-grid');
  const entries = Object.entries(data.modules || {});
  grid.replaceChildren(...entries.map(([id, info]) => {
    const card = document.createElement('div');
    card.className = 'bq-card acc-mod-card';

    const top = document.createElement('div');
    top.className = 'acc-mod-top';

    const idEl = document.createElement('span');
    idEl.className = 'acc-mod-id';
    idEl.textContent = id;

    const badge = document.createElement('span');
    badge.className = `acc-badge ${info.ready ? 'acc-badge--ok' : 'acc-badge--warn'}`;
    badge.textContent = info.ready ? t('modReady') : t('modNotReady');

    top.append(idEl, badge);

    const pathEl = document.createElement('div');
    pathEl.className = 'acc-mod-path mono';
    pathEl.textContent = info.path || '—';

    card.append(top, pathEl);

    if (!info.ready && info.reason) {
      const reasonEl = document.createElement('div');
      reasonEl.className = 'acc-mod-reason';
      reasonEl.textContent = info.reason;
      card.appendChild(reasonEl);
    }
    return card;
  }));
}

function getThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fb) => cs.getPropertyValue(name).trim() || fb;
  return {
    bg: v('--sky-0', '#070A12'),
    ink: v('--ink', '#E9E4D8'),
    ink2: v('--ink-2', '#A9A69C'),
    line: v('--line', 'rgba(233,228,216,0.12)'),
    line2: v('--line-2', 'rgba(233,228,216,0.22)'),
    brass: v('--brass', '#C8A15A'),
    ch1: v('--ch-1', '#2FD3C6'),
    ch2: v('--ch-2', '#F2C14E'),
    ch3: v('--ch-3', '#8C6BFF'),
    ch4: v('--ch-4', '#FF6A3D'),
    isNight: state.theme === 'night',
  };
}

function drawPlot(canvas, curve, hoverIdx = -1) {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(300, Math.round(rect.width));
  const h = Math.max(180, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if ('direction' in ctx) ctx.direction = 'ltr';

  const colors = getThemeColors();
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, w, h);

  const xs = curve.x || [];
  const exp = curve.expected || [];
  const got = curve.got || [];
  const hasSecondary = Array.isArray(curve.expected2) && Array.isArray(curve.got2);

  if (!xs.length) return [];

  const pad = { top: 18, right: hasSecondary ? 48 : 16, bottom: 28, left: 50 };
  const pw = w - pad.left - pad.right;
  const ph = h - pad.top - pad.bottom;

  const isLog = curve.xScale === 'log';
  const xVals = xs.map((v) => (isLog ? Math.log10(Math.max(v, 1e-12)) : v));
  const xMin = Math.min(...xVals);
  const xMax = Math.max(...xVals);
  const xSpan = xMax - xMin || 1;

  const yAll = [...exp, ...got].filter((v) => typeof v === 'number' && Number.isFinite(v));
  let yMin = Math.min(...yAll);
  let yMax = Math.max(...yAll);
  if (yMax === yMin) {
    yMin -= 1;
    yMax += 1;
  } else {
    const margin = (yMax - yMin) * 0.08;
    yMin -= margin;
    yMax += margin;
  }
  const ySpan = yMax - yMin || 1;

  const mapX = (xv) => pad.left + ((xv - xMin) / xSpan) * pw;
  const mapY = (yv) => pad.top + (1 - (yv - yMin) / ySpan) * ph;

  // Star-dot field inside plot area
  ctx.fillStyle = colors.line;
  for (let gx = pad.left; gx <= pad.left + pw; gx += 18) {
    for (let gy = pad.top; gy <= pad.top + ph; gy += 18) {
      ctx.fillRect(gx, gy, 1, 1);
    }
  }

  // Grid & axis hairlines
  ctx.strokeStyle = colors.line;
  ctx.lineWidth = 1;
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillStyle = colors.ink2;

  const yTicks = 4;
  for (let i = 0; i <= yTicks; i++) {
    const frac = i / yTicks;
    const val = yMin + frac * ySpan;
    const py = mapY(val);
    ctx.beginPath();
    ctx.moveTo(pad.left, py);
    ctx.lineTo(pad.left + pw, py);
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(fmtNum(val), pad.left - 6, py);
  }

  const xTicks = isLog ? Math.max(2, Math.round(xMax - xMin)) : 4;
  for (let i = 0; i <= xTicks; i++) {
    const xv = isLog ? Math.round(xMin) + i : xMin + (i / xTicks) * xSpan;
    if (xv < xMin - 1e-9 || xv > xMax + 1e-9) continue;
    const px = mapX(xv);
    ctx.beginPath();
    ctx.moveTo(px, pad.top);
    ctx.lineTo(px, pad.top + ph);
    ctx.stroke();

    const labelVal = isLog ? Math.pow(10, xv) : xv;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(isLog ? fmtNum(labelVal) : fmtNum(labelVal), px, pad.top + ph + 6);
  }

  // Border frame
  ctx.strokeStyle = colors.line2;
  ctx.strokeRect(pad.left, pad.top, pw, ph);

  const traceLine = (arr, mapYFn, color, dashed, glow) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = dashed ? 1.8 : 2.1;
    ctx.setLineDash(dashed ? [5, 4] : []);
    if (glow && colors.isNight) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 7;
    }
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < xs.length; i++) {
      const yv = arr[i];
      if (yv === null || yv === undefined || !Number.isFinite(yv)) {
        started = false;
        continue;
      }
      const px = mapX(xVals[i]);
      const py = mapYFn(yv);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
    ctx.restore();
  };

  // Secondary curve (e.g. phase)
  let mapY2 = null;
  if (hasSecondary) {
    const y2All = [...curve.expected2, ...curve.got2].filter((v) => typeof v === 'number' && Number.isFinite(v));
    let y2Min = Math.min(...y2All);
    let y2Max = Math.max(...y2All);
    if (y2Max === y2Min) {
      y2Min -= 1;
      y2Max += 1;
    }
    const y2Span = y2Max - y2Min || 1;
    mapY2 = (yv) => pad.top + (1 - (yv - y2Min) / y2Span) * ph;

    ctx.fillStyle = colors.ch3;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fmtNum(y2Max), pad.left + pw + 5, pad.top + 6);
    ctx.fillText(fmtNum(y2Min), pad.left + pw + 5, pad.top + ph - 6);

    traceLine(curve.expected2, mapY2, colors.ch4, true, false);
    traceLine(curve.got2, mapY2, colors.ch3, false, false);
  }

  // Primary curves: Simulated first, Analytic dashed overlay so deviations are unmistakable
  traceLine(got, mapY, colors.ch1, false, true);
  traceLine(exp, mapY, colors.ch2, true, false);

  // Hover crosshair
  if (hoverIdx >= 0 && hoverIdx < xs.length) {
    const px = mapX(xVals[hoverIdx]);
    ctx.save();
    ctx.strokeStyle = colors.brass;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(px, pad.top);
    ctx.lineTo(px, pad.top + ph);
    ctx.stroke();
    ctx.restore();

    const drawDot = (yv, yFn, col) => {
      if (typeof yv !== 'number' || !Number.isFinite(yv)) return;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, yFn(yv), 3.6, 0, Math.PI * 2);
      ctx.fill();
    };
    drawDot(got[hoverIdx], mapY, colors.ch1);
    drawDot(exp[hoverIdx], mapY, colors.ch2);
    if (hasSecondary && mapY2) {
      drawDot(curve.got2[hoverIdx], mapY2, colors.ch3);
    }
  }

  return xVals.map((xv, i) => ({ i, px: mapX(xv) }));
}

function renderPlots(data) {
  const grid = document.getElementById('plots-grid');
  state.plotDrawers = [];
  const casesWithCurves = (data.cases || []).filter((c) => c.status !== 'skipped' && c.curve && c.curve.x?.length);

  if (!casesWithCurves.length) {
    const empty = document.createElement('div');
    empty.className = 'bq-card bq-empty';
    empty.textContent = 'No executed curve datasets available yet.';
    grid.replaceChildren(empty);
    return;
  }

  grid.replaceChildren(...casesWithCurves.map((c) => {
    const card = document.createElement('article');
    card.className = 'bq-card acc-plot-card';

    const head = document.createElement('div');
    head.className = 'acc-plot-head';

    const titleBox = document.createElement('div');
    const titleEl = document.createElement('h4');
    titleEl.className = 'acc-plot-title';
    titleEl.textContent = pick(c.curve.title) || pick(c.title);

    const idEl = document.createElement('div');
    idEl.className = 'acc-plot-id';
    const xLbl = pick(c.curve.xLabel);
    const yLbl = pick(c.curve.yLabel);
    idEl.innerHTML = '';
    const codeSpan = document.createElement('span');
    codeSpan.className = 'mono';
    codeSpan.textContent = c.id;
    idEl.append(codeSpan, document.createTextNode(` · ${yLbl} / ${xLbl}`));
    titleBox.append(titleEl, idEl);

    const badgeWrap = document.createElement('div');
    badgeWrap.className = 'acc-plot-badges';
    if (c.reference === 'approximation') {
      const approxBadge = document.createElement('span');
      approxBadge.className = 'acc-badge acc-badge--info';
      approxBadge.textContent = t('refApproxBadge');
      badgeWrap.appendChild(approxBadge);
    }
    const badge = document.createElement('span');
    badge.className = `acc-badge ${c.status === 'pass' ? 'acc-badge--ok' : 'acc-badge--error'}${c.relErrorPct != null ? ' mono' : ''}`;
    badge.textContent = c.relErrorPct != null ? `${c.relErrorPct.toFixed(4)}%` : c.status.toUpperCase();
    badgeWrap.appendChild(badge);

    head.append(titleBox, badgeWrap);

    const legend = document.createElement('div');
    legend.className = 'acc-plot-legend';
    const addLeg = (swatchCls, label) => {
      const item = document.createElement('span');
      item.className = 'acc-leg-item';
      const sw = document.createElement('span');
      sw.className = `acc-swatch ${swatchCls}`;
      item.append(sw, document.createTextNode(label));
      legend.appendChild(item);
    };
    addLeg('acc-swatch--exp', t('legendAnalytic'));
    addLeg('acc-swatch--sim', t('legendSim'));
    if (c.curve.expected2 && c.curve.got2) {
      addLeg('acc-swatch--exp2', t('legendAnalytic2'));
      addLeg('acc-swatch--sim2', t('legendSim2'));
    }

    const wrap = document.createElement('div');
    wrap.className = 'acc-canvas-wrap';
    const canvas = document.createElement('canvas');
    canvas.dir = 'ltr';
    canvas.setAttribute('aria-label', pick(c.curve.title) || c.id);
    wrap.appendChild(canvas);

    const readout = document.createElement('div');
    readout.className = 'acc-plot-readout';
    readout.textContent = t('hoverHint');

    let hoverIdx = -1;
    let screenXs = [];
    const redraw = () => {
      screenXs = drawPlot(canvas, c.curve, hoverIdx);
    };

    canvas.addEventListener('pointermove', (ev) => {
      if (!screenXs.length) return;
      const rect = canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left;
      let best = 0;
      let bestDist = Infinity;
      for (const pt of screenXs) {
        const d = Math.abs(pt.px - mx);
        if (d < bestDist) {
          bestDist = d;
          best = pt.i;
        }
      }
      if (best !== hoverIdx) {
        hoverIdx = best;
        redraw();
      }
      const xVal = c.curve.x[best];
      const eVal = c.curve.expected[best];
      const gVal = c.curve.got[best];
      const diff = (typeof eVal === 'number' && typeof gVal === 'number') ? Math.abs(gVal - eVal) : null;
      const xu = c.curve.xUnit ? ` ${c.curve.xUnit}` : '';
      const yu = c.curve.yUnit ? ` ${c.curve.yUnit}` : '';
      let msg = `x=${fmtNum(xVal)}${xu} | Analytic=${fmtNum(eVal)}${yu} | Sim=${fmtNum(gVal)}${yu}`;
      if (diff !== null) msg += ` | Δ=${fmtNum(diff)}${yu}`;
      if (c.curve.got2) {
        const yu2 = c.curve.y2Unit || '';
        msg += ` | φ=${fmtNum(c.curve.got2[best])}${yu2} (exp ${fmtNum(c.curve.expected2[best])}${yu2})`;
      }
      readout.className = 'acc-plot-readout mono';
      readout.textContent = msg;
    });

    canvas.addEventListener('pointerleave', () => {
      hoverIdx = -1;
      redraw();
      readout.className = 'acc-plot-readout';
      readout.textContent = t('hoverHint');
    });

    state.plotDrawers.push(redraw);
    card.append(head, legend, wrap, readout);
    if (c.reference === 'approximation' && c.referenceNote) {
      const refNote = document.createElement('div');
      refNote.className = 'acc-ref-note';
      refNote.textContent = pick(c.referenceNote);
      card.appendChild(refNote);
    }
    requestAnimationFrame(redraw);
    return card;
  }));
}

function renderFilters() {
  const catWrap = document.getElementById('cat-filters');
  catWrap.replaceChildren(...CATEGORIES.map(([key, lblKey]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bq-btn bq-btn--sm bq-btn--ghost';
    btn.textContent = t(lblKey);
    btn.setAttribute('aria-pressed', String(state.cat === key));
    btn.addEventListener('click', () => {
      state.cat = key;
      renderFilters();
      renderTable();
    });
    return btn;
  }));

  const stWrap = document.getElementById('status-filters');
  stWrap.replaceChildren(...STATUSES.map(([key, lblKey]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bq-btn bq-btn--sm bq-btn--outline';
    btn.textContent = t(lblKey);
    btn.setAttribute('aria-pressed', String(state.status === key));
    btn.addEventListener('click', () => {
      state.status = key;
      renderFilters();
      renderTable();
    });
    return btn;
  }));
}

function renderFormulaInto(el, latex) {
  if (window.katex && typeof window.katex.render === 'function') {
    try {
      window.katex.render(latex, el, { displayMode: true, throwOnError: false });
      return;
    } catch { /* fall back to plain mono */ }
  }
  const code = document.createElement('code');
  code.className = 'mono';
  code.textContent = latex;
  el.replaceChildren(code);
}

function statusBadge(c) {
  const badge = document.createElement('span');
  if (c.status === 'pass') {
    badge.className = 'acc-badge acc-badge--ok';
    badge.textContent = t('stPass');
  } else if (c.status === 'fail') {
    badge.className = 'acc-badge acc-badge--error';
    badge.textContent = t('stFail');
  } else {
    badge.className = 'acc-badge acc-badge--warn';
    badge.textContent = t('stSkip');
  }
  return badge;
}

function renderTable() {
  const theadRow = document.getElementById('cases-thead-row');
  const headers = [
    t('colCase'), t('colCat'), t('colMetric'),
    t('colExpected'), t('colGot'), t('colErr'),
    t('colTol'), t('colTime'), t('colStatus'),
  ];
  theadRow.replaceChildren(...headers.map((h) => {
    const th = document.createElement('th');
    th.textContent = h;
    return th;
  }));

  const tbody = document.getElementById('cases-tbody');
  const cases = state.data?.cases || [];
  const q = state.query.trim().toLowerCase();

  const filtered = cases.filter((c) => {
    if (state.cat !== 'all' && c.category !== state.cat) return false;
    if (state.status !== 'all' && c.status !== state.status) return false;
    if (q) {
      const hay = `${c.id} ${c.title?.ar || ''} ${c.title?.en || ''} ${c.metric || ''} ${c.formula || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 9;
    const empty = document.createElement('div');
    empty.className = 'bq-empty';
    const title = document.createElement('div');
    title.className = 'bq-empty-title';
    title.textContent = t('noRowsTitle');
    const desc = document.createElement('div');
    desc.className = 'bq-empty-desc';
    desc.textContent = t('noRowsDesc');
    empty.append(title, desc);
    td.appendChild(empty);
    tr.appendChild(td);
    tbody.replaceChildren(tr);
    return;
  }

  const rows = [];
  const exactFiltered = filtered.filter((c) => c.reference !== 'approximation');
  const approxFiltered = filtered.filter((c) => c.reference === 'approximation');

  const appendCaseRows = (list) => {
    for (const c of list) {
    const isExpanded = state.expanded.has(c.id);
    const tr = document.createElement('tr');
    tr.className = 'acc-case-row';
    tr.tabIndex = 0;
    tr.setAttribute('aria-expanded', String(isExpanded));

    const toggleRow = () => {
      if (state.expanded.has(c.id)) state.expanded.delete(c.id);
      else state.expanded.add(c.id);
      renderTable();
    };
    tr.addEventListener('click', toggleRow);
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleRow();
      }
    });

    const unit = c.unit ? ` ${c.unit}` : '';
    const errText = c.relErrorPct != null
      ? `${c.relErrorPct.toFixed(4)}%`
      : (c.absError != null ? fmtNum(c.absError) : '—');

    const tdName = document.createElement('td');
    const tDiv = document.createElement('div');
    tDiv.className = 'acc-case-title';
    tDiv.textContent = pick(c.title);
    const idDiv = document.createElement('div');
    idDiv.className = 'acc-case-id mono';
    idDiv.textContent = c.id;
    tdName.append(tDiv, idDiv);
    if (c.reference === 'approximation' && c.referenceNote) {
      const noteDiv = document.createElement('div');
      noteDiv.className = 'acc-ref-note-inline';
      noteDiv.textContent = pick(c.referenceNote);
      tdName.appendChild(noteDiv);
    }

    const tdCat = document.createElement('td');
    tdCat.className = 'mono';
    tdCat.textContent = c.category;

    const tdMetric = document.createElement('td');
    tdMetric.className = 'mono';
    tdMetric.textContent = c.metric;

    const tdExp = document.createElement('td');
    tdExp.className = 'mono';
    tdExp.textContent = c.expected != null ? `${fmtNum(c.expected)}${unit}` : '—';

    const tdGot = document.createElement('td');
    tdGot.className = 'mono';
    tdGot.textContent = c.got != null ? `${fmtNum(c.got)}${unit}` : '—';

    const tdErr = document.createElement('td');
    tdErr.className = 'mono';
    tdErr.textContent = errText;

    const tdTol = document.createElement('td');
    tdTol.className = 'mono';
    tdTol.textContent = fmtTol(c.tolerance);

    const tdTime = document.createElement('td');
    tdTime.className = 'mono';
    tdTime.textContent = `${c.timingMs?.toFixed(2) ?? '0.00'} ms`;

    const tdStatus = document.createElement('td');
    if (c.reference === 'approximation') {
      const approx = document.createElement('span');
      approx.className = 'acc-badge acc-badge--info';
      approx.style.marginInlineEnd = '6px';
      approx.textContent = t('refApproxBadge');
      tdStatus.appendChild(approx);
    }
    tdStatus.appendChild(statusBadge(c));

    tr.append(tdName, tdCat, tdMetric, tdExp, tdGot, tdErr, tdTol, tdTime, tdStatus);
    rows.push(tr);

    if (isExpanded) {
      const dtr = document.createElement('tr');
      dtr.className = 'acc-detail-row';
      const dtd = document.createElement('td');
      dtd.colSpan = 9;

      const grid = document.createElement('div');
      grid.className = 'acc-detail-grid';

      const left = document.createElement('div');
      const desc = document.createElement('p');
      desc.style.margin = '0 0 var(--space-3)';
      desc.style.color = 'var(--ink-2)';
      desc.textContent = pick(c.description);
      left.appendChild(desc);

      if (c.reference === 'approximation' && c.referenceNote) {
        const refBox = document.createElement('div');
        refBox.className = 'acc-ref-note';
        refBox.style.marginBlockEnd = 'var(--space-2)';
        refBox.textContent = `${t('refNoteLabel')}: ${pick(c.referenceNote)}`;
        left.appendChild(refBox);
      }

      if (c.reason) {
        const reason = document.createElement('div');
        reason.className = 'acc-mod-reason';
        reason.style.marginBlockEnd = 'var(--space-2)';
        reason.textContent = c.reason;
        left.appendChild(reason);
      }

      const fBox = document.createElement('div');
      fBox.className = 'acc-formula-box';
      renderFormulaInto(fBox, c.formula || '');
      left.appendChild(fBox);

      const right = document.createElement('div');
      right.style.fontSize = 'var(--text-xs)';
      right.style.color = 'var(--ink-2)';
      const tolMono = document.createElement('span');
      tolMono.className = 'mono';
      tolMono.textContent = fmtTol(c.tolerance);
      right.append(document.createTextNode(`${t('tolLabel')}: `), tolMono);

      grid.append(left, right);
      dtd.appendChild(grid);

      if (Array.isArray(c.points) && c.points.length) {
        const ptTable = document.createElement('table');
        ptTable.className = 'acc-points-table';
        const ptHead = document.createElement('thead');
        const pthr = document.createElement('tr');
        for (const h of [t('ptLabel'), t('ptExpected'), t('ptGot'), t('ptAbsErr'), t('ptRelErr'), t('ptStatus')]) {
          const th = document.createElement('th');
          th.textContent = h;
          pthr.appendChild(th);
        }
        ptHead.appendChild(pthr);
        const ptBody = document.createElement('tbody');
        for (const pt of c.points) {
          const ptr = document.createElement('tr');
          const u = pt.unit ? ` ${pt.unit}` : '';
          const cells = [
            pt.label,
            `${fmtNum(pt.expected)}${u}`,
            `${fmtNum(pt.got)}${u}`,
            fmtNum(pt.absError),
            pt.relErrorPct != null ? `${pt.relErrorPct.toFixed(4)}%` : '—',
            pt.pass ? 'PASS' : 'FAIL',
          ];
          cells.forEach((val, idx) => {
            const td = document.createElement('td');
            td.className = 'mono';
            if (idx === 5) td.style.color = pt.pass ? 'var(--ok)' : 'var(--error)';
            td.textContent = val;
            ptr.appendChild(td);
          });
          ptBody.appendChild(ptr);
        }
        ptTable.append(ptHead, ptBody);
        dtd.appendChild(ptTable);
      }

      dtr.appendChild(dtd);
      rows.push(dtr);
    }
    }
  };

  if (exactFiltered.length && approxFiltered.length) {
    const gtr = document.createElement('tr');
    gtr.className = 'acc-group-row';
    const gtd = document.createElement('td');
    gtd.colSpan = 9;
    gtd.textContent = t('refExactGroup');
    gtr.appendChild(gtd);
    rows.push(gtr);
  }
  appendCaseRows(exactFiltered);

  if (approxFiltered.length) {
    const gtr = document.createElement('tr');
    gtr.className = 'acc-group-row acc-group-row--approx';
    const gtd = document.createElement('td');
    gtd.colSpan = 9;
    gtd.textContent = t('refApproxGroup');
    gtr.appendChild(gtd);
    rows.push(gtr);
    appendCaseRows(approxFiltered);
  }

  tbody.replaceChildren(...rows);
}

function renderLoadError(err) {
  const main = document.getElementById('acc-main');
  const box = document.createElement('div');
  box.className = 'bq-card bq-empty';
  const title = document.createElement('div');
  title.className = 'bq-empty-title';
  title.textContent = t('loadErrTitle');
  const desc = document.createElement('div');
  desc.className = 'bq-empty-desc';
  desc.textContent = `${t('loadErrDesc')} (${err?.message || err})`;
  box.append(icon('warn', { size: 'lg' }), title, desc);
  main.replaceChildren(box);
}

function renderAll() {
  applyLangAndTheme();
  renderStaticChrome();
  if (state.loadError) {
    renderLoadError(state.loadError);
    return;
  }
  if (!state.data) return;
  renderMetaAndKpis(state.data);
  renderModules(state.data);
  renderPlots(state.data);
  renderFilters();
  renderTable();
}

function wireEvents() {
  document.getElementById('lang-ar')?.addEventListener('click', () => {
    if (state.lang !== 'ar') {
      state.lang = 'ar';
      renderAll();
    }
  });
  document.getElementById('lang-en')?.addEventListener('click', () => {
    if (state.lang !== 'en') {
      state.lang = 'en';
      renderAll();
    }
  });
  document.getElementById('theme-btn')?.addEventListener('click', () => {
    state.theme = state.theme === 'night' ? 'day' : 'night';
    applyLangAndTheme({ animateTheme: true });
    for (const draw of state.plotDrawers) draw();
  });
  document.getElementById('search-input')?.addEventListener('input', (ev) => {
    state.query = ev.target.value || '';
    renderTable();
  });
  window.addEventListener('resize', () => {
    for (const draw of state.plotDrawers) draw();
  });
  window.addEventListener('load', () => {
    // Re-render expanded KaTeX formulas if katex script finished after initial render
    if (state.expanded.size > 0) renderTable();
  });
}

window.__barqTest = () => ({
  title: document.title,
  dir: document.documentElement.dir,
  lang: document.documentElement.lang,
  theme: getTheme(),
  loaded: Boolean(state.data),
  summary: state.data?.summary || null,
  plots: document.querySelectorAll('#plots-grid canvas').length,
  rows: document.querySelectorAll('#cases-tbody tr.acc-case-row').length,
});

async function init() {
  readInitialPrefs();
  applyLangAndTheme();
  renderStaticChrome();
  wireEvents();

  try {
    const res = await fetch('./results.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.data = await res.json();
    renderAll();
  } catch (err) {
    state.loadError = err;
    renderAll();
  }
}

init();
