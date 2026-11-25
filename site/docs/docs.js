/**
 * BARQ | بَرْق — Bilingual Documentation Controller (site/docs/docs.js)
 */

import { icon, getTheme, setTheme } from '../../app/ui/kit.js';

const STRINGS = {
  en: {
    pageTitle: 'BARQ | بَرْق — User Guide',
    navHome: 'Home',
    navDocs: 'Docs',
    navAccuracy: 'Accuracy',
    navLaunch: 'Open Lab',
    langSwitch: 'عربي',
    tocTitle: 'User Guide',
    guideTag: 'Documentation',
    guideTitle: 'BARQ | بَرْق User Guide',
    guideSub: 'Everything you need to build circuits, observe voltage light and current comets, attach astrolabe probe lenses, and complete guided university labs.',
    s1Title: '1. Getting Started',
    s1Intro: 'Launch the observatory directly in your browser — no accounts, no downloads, and full offline support.',
    step1H: 'Place parts from the palette',
    step1B: 'Drag any component onto the sky chart, click a tile then click on the canvas, or press quick keys (R, C, L, D, V, G).',
    step2H: 'Wire & ground your circuit',
    step2B: 'Press W (or click a pin) to draw orthogonal wires. Every analog circuit needs at least one Ground (GND) reference node.',
    step3H: 'Press Play to observe',
    step3B: 'Click Play (or Space) to start the real-time SPICE solver. Wires illuminate with perceptual voltage light and carry current comets.',
    s2Title: '2. Editor & Shortcuts',
    s2Intro: 'Press Mod+K (Ctrl+K / Cmd+K) at any time to open the bilingual Command Palette and search commands or components in Arabic and English.',
    s3Title: '3. Lenses & Instruments',
    s3Body: 'Select the Probe tool or launch an instrument from the Observatory Deck at the bottom of the stage. Drop a Scope Probe Lens onto any wire: drag its outer brass ring to scale volts/div and its inner cyan ring for time/div. Double-click any lens to fly and dock it into the 4-channel Observatory Deck.',
    s4Title: '4. Time River & Live Parts',
    s4Body: 'While running, toggle switches (SW, PB, SPDT), turn potentiometers, or change source amplitudes live without recompiling. Scrub the brass cursor along the Time River ribbon at the bottom to rewind comets, LEDs, and lens waveforms to any past instant.',
    s5Title: '5. University Labs',
    s5Body: 'Open the Labs sheet from the top bar to browse 25 guided experiments across Circuits I & II, Electronics I & II, and Digital Logic. Each lab includes KaTeX theory, auto-graded checks against the real engine, and a printable A4 lab report.',
    s6Title: '6. Files, SPICE & FAQ',
  },
  ar: {
    pageTitle: 'بَرْق | BARQ — دليل المستخدم',
    navHome: 'الرئيسية',
    navDocs: 'الدليل',
    navAccuracy: 'الدقة',
    navLaunch: 'افتح المختبر',
    langSwitch: 'English',
    tocTitle: 'دليل المستخدم',
    guideTag: 'التوثيق',
    guideTitle: 'دليل استخدام بَرْق | BARQ',
    guideSub: 'كل ما تحتاجه لبناء الدارات، ومراقبة ضوء الجهد ومذنّبات التيار، وتركيب عدسات القياس الأسطرلابية، وإنجاز المختبرات الجامعية الموجّهة.',
    s1Title: '1. البداية السريعة',
    s1Intro: 'افتح المرصد مباشرة في متصفّحك — بلا حسابات، بلا تثبيت، ومع دعم كامل للعمل دون إنترنت.',
    step1H: 'ضع العناصر من القائمة',
    step1B: 'اسحب أي عنصر إلى سماء المخطّط، أو انقر على البطاقة ثم انقر على اللوحة، أو استخدم الاختصارات السريعة <span dir="ltr" style="unicode-bidi:isolate">(R, C, L, D, V, G)</span>.',
    step2H: 'وصّل الأسلاك والأرضي',
    step2B: 'اضغط W (أو انقر على طرف عنصر) لرسم أسلاك متعامدة. تحتاج كل دارة تناظرية إلى عقدة أرضي (GND) واحدة على الأقل.',
    step3H: 'اضغط تشغيل للمراقبة',
    step3B: 'انقر تشغيل (أو مفتاح Space) لبدء محلّل SPICE الحيّ. تتوهّج الأسلاك بلون الجهد وتسري فيها مذنّبات التيار.',
    s2Title: '2. المحرّر واختصارات لوحة المفاتيح',
    s2Intro: 'اضغط Mod+K (Ctrl+K / Cmd+K) في أي وقت لفتح لوحة الأوامر ثنائية اللغة والبحث عن الأوامر والعناصر بالعربية والإنجليزية.',
    s3Title: '3. العدسات وأجهزة القياس',
    s3Body: 'اختر أداة المسبار أو افتح جهازاً من منصّة الرصد أسفل السماء. أسقط عدسة راسم الإشارة على أي سلك: أدر طوقها النحاسي الخارجي لضبط الفولت/تقسيم والطوق الداخلي للزمن/تقسيم، وبنقرة مزدوجة ثبّتها في منصّة الرصد.',
    s4Title: '4. نهر الزمن والعناصر الحيّة',
    s4Body: 'أثناء التشغيل، بدّل المفاتيح (SW, PB, SPDT)، وحرّك المقاومات المتغيّرة، وعدّل قيم المصادر مباشرة دون إعادة ترجمة. اسحب المؤشّر النحاسي على شريط نهر الزمن للعودة إلى أي لحظة سابقة.',
    s5Title: '5. المختبرات الجامعية',
    s5Body: 'افتح لوحة المختبرات من الشريط العلوي لتصفّح 25 تجربة موجّهة في الدوائر 1 و2، والإلكترونيات 1 و2، والمنطق الرقمي، مع نظرية KaTeX، وتصحيح آلي أمام المحرك الحقيقي، وتقرير A4 للطباعة.',
    s6Title: '6. الملفات وSPICE والأسئلة الشائعة',
  },
};

const SHORTCUTS = [
  { key: 'Mod+K', en: 'Command Palette', ar: 'لوحة الأوامر' },
  { key: 'Space', en: 'Play / Pause Simulation', ar: 'تشغيل / إيقاف المحاكاة' },
  { key: 'V / W / H', en: 'Select / Wire / Pan Tool', ar: 'أداة التحديد / السلك / التحريك' },
  { key: 'R / X', en: 'Rotate / Mirror Selection', ar: 'تدوير / عكس التحديد' },
  { key: 'F', en: 'Fit Circuit to Sky', ar: 'ملاءمة الدارة للشاشة' },
  { key: 'Mod+Z / Y', en: 'Undo / Redo', ar: 'تراجع / إعادة' },
  { key: 'Mod+S / O', en: 'Save / Open .barq File', ar: 'حفظ / فتح ملف .barq' },
  { key: '1..7 / R,C,L', en: 'Quick-place Parts', ar: 'إدراج سريع للعناصر' },
];

const FAQS = [
  {
    q: { en: 'What is a .barq file?', ar: 'ما هو ملف .barq؟' },
    a: {
      en: 'A plain UTF-8 JSON file storing parts, orthogonal wires, probe lens positions, and docked instrument settings. Your workspace also autosaves automatically to IndexedDB.',
      ar: 'ملف JSON قياسي بترميز UTF-8 يحفظ العناصر والأسلاك المتعامدة ومواقع عدسات القياس وإعدادات الأجهزة المثبّتة، كما يُحفَظ عملك تلقائياً في IndexedDB.',
    },
  },
  {
    q: { en: 'Can I import SPICE netlists or share a circuit link?', ar: 'هل يمكنني استيراد قوائم SPICE أو مشاركة رابط الدارة؟' },
    a: {
      en: 'Yes. Open File → Import SPICE to paste standard R/C/L/V/I/D/Q/M netlists, or File → Share Link to copy a self-contained #share= URL with zero server storage.',
      ar: 'نعم. من قائمة ملف ← استيراد SPICE يمكنك لصق قوائم الشبكة القياسية، أو من ملف ← مشاركة رابط نسخ رابط ذاتي الاحتواء (#share=) دون الحاجة لأي خادم.',
    },
  },
  {
    q: { en: 'How does BARQ work offline?', ar: 'كيف يعمل بَرْق دون اتصال بالإنترنت؟' },
    a: {
      en: 'BARQ has zero external dependencies or CDNs. After the first visit, the Service Worker caches the app shell, solvers, fonts, and all 25 labs for offline use.',
      ar: 'لا يعتمد بَرْق على أي مكتبات خارجية أو خوادم CDN. بعد الزيارة الأولى يحفظ عامل الخدمة (Service Worker) الواجهة والمحركات والخطوط والمختبرات الـ 25 للعمل دون اتصال.',
    },
  },
];

function getInitialLang() {
  const q = new URLSearchParams(window.location.search).get('lang');
  if (q === 'ar' || q === 'en') return q;
  try {
    const s = localStorage.getItem('barq.site.lang');
    if (s === 'ar' || s === 'en') return s;
  } catch {}
  return 'en';
}

const state = {
  lang: getInitialLang(),
  theme: getTheme(),
};

function buildWordmarkSvg(lang) {
  if (lang === 'ar') {
    return `<svg viewBox="0 0 120 48" width="68" height="27" fill="none" aria-label="بَرْق">
      <path d="M106 17.5 V28 H77 V24 Q76.5 34 64 38" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M101 34.2 L103.6 36.8 L101 39.4 L98.4 36.8 Z" fill="currentColor"/>
      <path d="M105.5 10.2 L97.5 13.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="76.5" cy="12" r="2.5" stroke="currentColor" stroke-width="1.8"/>
      <path d="M40 23.5 V19.5 A2.5 2.5 0 0 1 42.5 17 H48.5 A2.5 2.5 0 0 1 51 19.5 V26 H42.5 A2.5 2.5 0 0 1 40 23.5 Z" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M51 24 V30.5 C51 37.5 44 40 33 40 C22 40 16 35 16 25.5" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M42.2 8.5 L44.7 11 L42.2 13.5 L39.7 11 Z" fill="currentColor"/>
      <path d="M48.8 8.5 L51.3 11 L48.8 13.5 L46.3 11 Z" fill="currentColor"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 168 32" width="110" height="21" fill="none" aria-label="BARQ">
    <path d="M10 24 V8 H18.5 A4 4 0 0 1 18.5 16 H10 M18.5 16 A4 4 0 0 1 19.5 24 H10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M50 24 L58.5 8 L67 24 M53.2 18.5 H63.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M97 24 V8 H105.5 A4 4 0 0 1 105.5 16 H97 M104 16 L111 24" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="147" cy="16" r="8" stroke="currentColor" stroke-width="2.2"/>
    <path d="M149 18 L156 25" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`;
}

function updateThemeButton() {
  const btn = document.getElementById('btn-theme');
  if (!btn) return;
  btn.innerHTML = '';
  btn.appendChild(icon(state.theme === 'day' ? 'theme-night' : 'theme-day', { size: 'sm' }));
}

function applyLanguage(lang, { pushUrl = false } = {}) {
  state.lang = lang === 'ar' ? 'ar' : 'en';
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  document.title = STRINGS[state.lang].pageTitle;
  try { localStorage.setItem('barq.site.lang', state.lang); } catch {}

  if (pushUrl) {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('lang', state.lang);
      history.replaceState(null, '', u);
    } catch {}
  }

  for (const el of document.querySelectorAll('[data-i18n]')) {
    const k = el.getAttribute('data-i18n');
    if (k && STRINGS[state.lang][k]) {
      if (k === 'step1B' && state.lang === 'ar') el.innerHTML = STRINGS[state.lang][k];
      else el.textContent = STRINGS[state.lang][k];
    }
  }

  const wm = document.getElementById('nav-wordmark');
  if (wm) wm.innerHTML = buildWordmarkSvg(state.lang);

  const lb = document.getElementById('btn-lang');
  if (lb) lb.textContent = STRINGS[state.lang].langSwitch;

  for (const a of document.querySelectorAll('a[href="../../app/"]')) {
    a.setAttribute('href', `../../app/?lang=${state.lang}`);
  }
  for (const a of document.querySelectorAll('a[href="../index.html"]')) {
    a.setAttribute('href', `../index.html?lang=${state.lang}`);
  }

  const sg = document.getElementById('shortcuts-grid');
  if (sg) {
    sg.innerHTML = SHORTCUTS.map((s) => `
      <div class="docs-kbd-row">
        <span>${s[state.lang]}</span>
        <kbd class="bq-kbd">${s.key}</kbd>
      </div>
    `).join('');
  }

  const fl = document.getElementById('faq-list');
  if (fl) {
    fl.innerHTML = FAQS.map((f) => `
      <article class="docs-faq-item">
        <strong>${f.q[state.lang]}</strong>
        <p class="bq-muted" style="font-size:var(--text-sm); line-height:1.6;">${f.a[state.lang]}</p>
      </article>
    `).join('');
  }
}

setTheme(state.theme, { animate: false });
updateThemeButton();
applyLanguage(state.lang, { pushUrl: false });

document.getElementById('btn-lang')?.addEventListener('click', () => {
  applyLanguage(state.lang === 'en' ? 'ar' : 'en', { pushUrl: true });
});

document.getElementById('btn-theme')?.addEventListener('click', () => {
  state.theme = getTheme() === 'day' ? 'night' : 'day';
  setTheme(state.theme, { animate: true });
  updateThemeButton();
});
