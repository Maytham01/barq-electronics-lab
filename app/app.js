/**
 * BARQ | بَرْق — Application Shell Bootstrap & Integrator (A01)
 * Builds the shared `app` object, mounts every module inside try/catch,
 * renders the Topbar ("Horizon"), manages theme/language/panels/shortcuts,
 * and ensures zero console errors even when optional modules are absent.
 */

import { bus } from './core/bus.js';
import { store } from './core/store.js';
import { i18n } from './core/i18n.js';
import './core/strings.js';
import { createCommands, formatShortcut } from './core/commands.js';
import { createSettings } from './core/settings.js';
import { createPersist, makeFallbackDoc } from './core/persist.js';
import { createOnboarding } from './core/onboarding.js';

const THEME_STORAGE_KEY = 'barq.theme';

/**
 * Fallback history controller used if app/model/history.js is unavailable.
 */
function createFallbackHistory(initialDoc) {
  let current = structuredClone(initialDoc || makeFallbackDoc());
  const listeners = new Set();
  function notify(op, source) {
    for (const fn of [...listeners]) {
      try { fn({ doc: current, op, source }); } catch {}
    }
  }
  return {
    get doc() { return current; },
    get canUndo() { return false; },
    get canRedo() { return false; },
    apply(op) {
      notify(op, 'apply');
      return current;
    },
    undo() { return false; },
    redo() { return false; },
    reset(nextDoc) {
      current = structuredClone(nextDoc || makeFallbackDoc());
      notify({ op: 'reset' }, 'reset');
      return current;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

function readStoredTheme() {
  try {
    const t = localStorage.getItem(THEME_STORAGE_KEY);
    return t === 'day' || t === 'night' ? t : null;
  } catch {
    return null;
  }
}

function writeStoredTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {}
}

function formatSimTime(t, units) {
  if (!Number.isFinite(t) || t === 0) return '0.00 s';
  if (units && typeof units.formatEng === 'function') {
    return units.formatEng(t, 's');
  }
  const abs = Math.abs(t);
  if (abs < 1e-6) return `${(t * 1e9).toFixed(2)} ns`;
  if (abs < 1e-3) return `${(t * 1e6).toFixed(2)} µs`;
  if (abs < 1) return `${(t * 1e3).toFixed(2)} ms`;
  return `${t.toFixed(2)} s`;
}

function formatSpeed(speed) {
  if (speed === 'auto') return 'auto';
  const n = Number(speed);
  if (!Number.isFinite(n)) return '1×';
  if (n >= 10) return `${n.toFixed(0)}×`;
  if (n >= 1) return `${Number(n.toFixed(2))}×`;
  if (n >= 0.01) return `${Number(n.toFixed(3))}×`;
  return `${(n * 1000).toFixed(1)}m×`;
}

function svgIcon(name, cls = 'bq-icon') {
  return `<svg class="${cls}" aria-hidden="true"><use href="./ui/icons.svg#${name}"></use></svg>`;
}

function fallbackLogoSvg() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" stroke-opacity="0.85"/>
    <path d="M12 2.5 V4.5 M12 19.5 V21.5 M2.5 12 H4.5 M19.5 12 H21.5" stroke-opacity="0.45"/>
    <path d="M13.2 5.6 L8.6 12.6 H12 L10.8 18.4 L15.4 11.4 H12 Z" fill="currentColor" fill-opacity="0.2"/>
  </svg>`;
}

/**
 * Dynamically import a module without throwing uncaught errors.
 */
async function safeLoadModule(url, customLoader) {
  try {
    if (customLoader) return { ok: true, mod: await customLoader() };
    const mod = await import(url);
    return { ok: true, mod };
  } catch (err) {
    return { ok: false, error: err };
  }
}

/**
 * Boot the BARQ application.
 * @param {{
 *   moduleLoaders?: Record<string, () => Promise<any>>,
 *   skipServiceWorker?: boolean,
 *   skipAutoOnboarding?: boolean,
 * }} [options]
 */
export async function bootApp(options = {}) {
  const params = new URLSearchParams(window.location.search);

  // 1. Apply URL overrides (?lang=, ?theme=) before mounting modules (Addendum A1 §3)
  const urlLang = params.get('lang');
  if (urlLang === 'ar' || urlLang === 'en') {
    i18n.set(urlLang);
  }

  const initialTheme =
    (params.get('theme') === 'day' || params.get('theme') === 'night')
      ? params.get('theme')
      : (readStoredTheme() || 'night');

  document.documentElement.dataset.theme = initialTheme;
  store.set('theme', initialTheme);

  const commands = createCommands({ bus, i18n, doc: document });
  const settings = createSettings({ bus, store, i18n, doc: document });
  const persist = createPersist({ bus, i18n, doc: document, win: window });
  const onboarding = createOnboarding({ i18n, doc: document });

  const loaders = options.moduleLoaders || {};
  const moduleStatus = {};

  // 2. Load pure foundation modules (ui kit, catalog, model/*)
  const [
    uiRes,
    catRes,
    docRes,
    histRes,
    connRes,
    compRes,
    unitsRes,
    geomRes,
    spiceRes,
    shareRes,
  ] = await Promise.all([
    safeLoadModule('./ui/kit.js', loaders.ui),
    safeLoadModule('./catalog/catalog.js', loaders.catalog),
    safeLoadModule('./model/doc.js', loaders.doc),
    safeLoadModule('./model/history.js', loaders.history),
    safeLoadModule('./model/connectivity.js', loaders.connectivity),
    safeLoadModule('./model/compile.js', loaders.compile),
    safeLoadModule('./model/units.js', loaders.units),
    safeLoadModule('./model/geometry.js', loaders.geometry),
    safeLoadModule('./model/spice.js', loaders.spice),
    safeLoadModule('./model/share.js', loaders.share),
  ]);

  const model = {
    ...(docRes.ok ? docRes.mod : {}),
    ...(histRes.ok ? histRes.mod : {}),
    ...(connRes.ok ? connRes.mod : {}),
    ...(compRes.ok ? compRes.mod : {}),
    ...(unitsRes.ok ? unitsRes.mod : {}),
    ...(geomRes.ok ? geomRes.mod : {}),
    ...(spiceRes.ok ? spiceRes.mod : {}),
    ...(shareRes.ok ? shareRes.mod : {}),
  };

  const catalog = catRes.ok ? catRes.mod : null;
  const ui = uiRes.ok ? uiRes.mod : null;

  // Create initial history instance (replaced with restored doc shortly)
  const starterDoc = typeof model.createDoc === 'function' ? model.createDoc() : makeFallbackDoc();
  const history = typeof model.createHistory === 'function'
    ? model.createHistory(starterDoc)
    : createFallbackHistory(starterDoc);

  /** @type {any} */
  const app = {
    bus,
    store,
    i18n,
    history,
    commands,
    catalog,
    model,
    session: null,
    editor: null,
    flow: null,
    instruments: null,
    river: null,
    labs: null,
    ui,
    persist,
    settings,
    onboarding,
    modules: moduleStatus,
    deckEl: document.getElementById('barq-deck'),
    lensesEl: document.getElementById('barq-lenses'),
    toast(kind, text) {
      bus.emit('ui:toast', { kind, text });
    },
    setTheme(theme, { animate = true } = {}) {
      const next = theme === 'day' ? 'day' : 'night';
      if (store.get('theme') === next && document.documentElement.dataset.theme === next) return next;
      if (animate) {
        document.documentElement.dataset.themeSwitching = '1';
        setTimeout(() => {
          delete document.documentElement.dataset.themeSwitching;
        }, 650);
      }
      document.documentElement.dataset.theme = next;
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) themeMeta.setAttribute('content', next === 'day' ? '#F4EFE4' : '#070A12');
      writeStoredTheme(next);
      store.set('theme', next);
      bus.emit('theme:changed', { theme: next });
      return next;
    },
    toggleTheme() {
      return app.setTheme(store.get('theme') === 'night' ? 'day' : 'night');
    },
    loadDocument(nextDoc, { reason = 'open', fit = true } = {}) {
      if (!nextDoc) return;
      app.history.reset(nextDoc);
      bus.emit('doc:loaded', { doc: app.history.doc, reason });
      if (fit) {
        setTimeout(() => app.editor?.fit?.(), 0);
      }
      const title = i18n.pick(app.history.doc?.meta?.title) || i18n.t('shell:doc.untitled');
      if (reason === 'file' || reason === 'example' || reason === 'recent' || reason === 'spice') {
        app.toast('ok', i18n.t('shell:toast.loaded', { title }));
      }
    },
    newDocument() {
      const fresh = typeof model.createDoc === 'function' ? model.createDoc() : makeFallbackDoc();
      app.loadDocument(fresh, { reason: 'new', fit: false });
      app.toast('info', i18n.t('shell:toast.newDoc'));
    },
  };

  // Expose globally for diagnostics & screenshot eval hooks
  window.barq = app;

  // 3. Setup Toast UI
  setupToasts(bus);

  // 4. Sync history changes to bus, window title, and debounced IndexedDB autosave
  function syncDocumentTitle() {
    const t = i18n.pick(app.history.doc?.meta?.title) || i18n.t('shell:doc.untitled');
    document.title = i18n.t('shell:app.titleFormat', { title: t });
    const titleEl = document.getElementById('barq-doc-title-btn');
    if (titleEl) titleEl.textContent = t;
  }

  app.history.onChange(({ doc, op, source }) => {
    syncDocumentTitle();
    if (source !== 'reset') {
      bus.emit('doc:changed', { doc, op, source });
    }
    persist.scheduleAutosave(doc, settings);
  });

  // 5. Render Topbar ("Horizon"), Mobile Dock & Standby Stage
  const topbarCtrl = setupTopbar(app);
  setupPanelsAndResponsive(app);
  setupStandbyStage(app);

  // 6. Register Core Commands + Catalog Quick-Place Commands
  registerCoreCommands(app);
  commands.attachKeyboard(window);

  // 7. Mount Runtime Session (A12) + UI Modules per CONTRACT Addendum A1 §2
  const sessionRes = await safeLoadModule('./runtime/session.js', loaders.session);
  if (sessionRes.ok && typeof sessionRes.mod?.createSession === 'function') {
    try {
      app.session = sessionRes.mod.createSession(app);
      moduleStatus.session = 'loaded';
    } catch (err) {
      moduleStatus.session = 'error';
    }
  } else {
    moduleStatus.session = 'missing';
  }

  const mountTargets = [
    ['editor', './editor/index.js', '#barq-ink', loaders.editor],
    ['flow', './flow/index.js', '#barq-flow', loaders.flow],
    ['instruments', './instruments/index.js', '#barq-lenses', loaders.instruments],
    ['river', './runtime/river.js', '#barq-river', loaders.river],
    ['labs', './labs/index.js', '#barq-labs', loaders.labs],
  ];

  function ensureModuleStylesheet(href) {
    if (!document?.head) return;
    const abs = new URL(href, document.baseURI).href;
    const exists = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
      .some((l) => l.href === abs || l.getAttribute('href') === href);
    if (exists) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
  }

  await Promise.all(
    mountTargets.map(async ([name, url, selector, customLoader]) => {
      const res = await safeLoadModule(url, customLoader);
      if (!res.ok) {
        moduleStatus[name] = 'missing';
        return;
      }
      if (typeof res.mod?.mount !== 'function') {
        moduleStatus[name] = 'error';
        return;
      }
      if (name === 'instruments' && !customLoader) {
        ensureModuleStylesheet('./instruments/instruments.css');
      }
      const el = document.querySelector(selector);
      try {
        const api = await res.mod.mount(el, app);
        app[name] = api || {};
        moduleStatus[name] = 'loaded';
        if (name === 'instruments' && !customLoader && app.deckEl) {
          if (app.deckEl.classList.contains('is-empty') && !app.deckEl.classList.contains('is-collapsed')) {
            app.deckEl.querySelector('.bi-collapse-btn')?.click();
          }
        }
      } catch (err) {
        moduleStatus[name] = 'error';
      }
    }),
  );

  // Hide standby placeholder if editor mounted canvas inside #barq-ink
  if (moduleStatus.editor === 'loaded') {
    const standby = document.getElementById('barq-stage-standby');
    if (standby) standby.hidden = true;
  }

  // Show quiet notice only if any UI module is missing/error (never breaks app)
  renderQuietModuleNotice(app, moduleStatus);

  // 8. Restore initial circuit (?example= -> #share= -> IndexedDB autosave -> starter)
  const restored = await persist.restoreOnStart(app, params);
  app.history.reset(restored.doc);
  bus.emit('doc:loaded', { doc: app.history.doc, reason: restored.source });
  if (app.session && typeof app.session.load === 'function' && typeof app.session.scrubToTime !== 'function') {
    try { app.session.load(app.history.doc); } catch {}
  }
  setTimeout(() => app.editor?.fit?.(), 0);
  if (restored.source === 'autosave') {
    app.toast('info', i18n.t('shell:toast.restored'));
  }

  syncDocumentTitle();
  topbarCtrl.syncAll();

  // Keep session synced for minimal stub sessions (runtime/session.js subscribes on bus directly)
  bus.on('doc:loaded', ({ doc }) => {
    syncDocumentTitle();
    if (app.session && typeof app.session.load === 'function' && typeof app.session.scrubToTime !== 'function') {
      try { app.session.load(doc); } catch {}
    }
  });
  bus.on('doc:changed', ({ doc }) => {
    if (app.session && typeof app.session.load === 'function' && typeof app.session.scrubToTime !== 'function') {
      try { app.session.load(doc); } catch {}
    }
  });

  // Kind bilingual surface for simulation errors (DESIGN.md §5)
  bus.on('sim:error', (err) => {
    if (!err || (app.history.doc?.parts?.length ?? 0) === 0) return;
    const msg = i18n.pick(err.msg) || err.code || '';
    const hint = err.hint ? i18n.pick(err.hint) : '';
    const text = hint ? `${msg} — ${hint}` : msg;
    if (text) app.toast('error', text);
    if (Array.isArray(err.parts) && err.parts.length > 0) {
      app.editor?.highlight?.(err.parts, { style: 'pulse', ms: 3200 });
    }
  });

  // Sync external store.set('theme', ...) calls with DOM & storage
  store.sub('theme', (next) => {
    if ((next === 'day' || next === 'night') && document.documentElement.dataset.theme !== next) {
      app.setTheme(next, { animate: true });
    }
  });

  // 9. Language reactivity across shell chrome
  i18n.on(() => {
    syncDocumentTitle();
    topbarCtrl.syncAll();
    updateRegionAriaLabels();
    renderQuietModuleNotice(app, moduleStatus);
  });

  // 10. First-run onboarding (skip if screenshot override ?example=, ?lab=, or ?onboarding=0)
  const skipOnboard = options.skipAutoOnboarding || params.has('example') || params.has('lab') || params.get('onboarding') === '0';
  if (!skipOnboard) {
    setTimeout(() => onboarding.start(false), 600);
  }

  // 11. Register Service Worker for offline PWA support
  if (!options.skipServiceWorker && !params.has('nosw') && 'serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  return app;
}

function updateRegionAriaLabels() {
  const map = {
    'barq-palette': 'shell:panel.palette',
    'barq-inspector': 'shell:panel.inspector',
    'barq-deck': 'shell:panel.deck',
    'barq-river': 'shell:panel.river',
    'barq-labs': 'shell:panel.labs',
    'barq-stage': 'shell:panel.stage',
  };
  for (const [id, key] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (el) el.setAttribute('aria-label', i18n.t(key));
  }
}

function setupStandbyStage(app) {
  const title = document.getElementById('barq-standby-title');
  const desc = document.getElementById('barq-standby-desc');
  const btn = document.getElementById('barq-standby-btn');
  function sync() {
    if (title) title.textContent = i18n.t('shell:empty.stageTitle');
    if (desc) desc.textContent = i18n.t('shell:empty.stageDesc');
    if (btn) btn.textContent = i18n.t('shell:empty.openExamples');
  }
  btn?.addEventListener('click', () => app.persist.openExamplesModal(app));
  i18n.on(sync);
  sync();
}

function renderQuietModuleNotice(app, moduleStatus) {
  const el = document.getElementById('barq-module-notice');
  if (!el) return;
  const missing = Object.entries(moduleStatus)
    .filter(([, st]) => st !== 'loaded')
    .map(([name]) => name);

  if (missing.length === 0) {
    el.hidden = true;
    return;
  }

  el.hidden = false;
  el.replaceChildren();
  const dot = document.createElement('span');
  dot.className = 'bq-dot';
  dot.style.color = 'var(--brass)';

  const text = document.createElement('span');
  text.textContent = i18n.t('shell:toast.moduleNotice', { list: missing.join(', ') });

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'bq-icon-btn';
  dismiss.style.inlineSize = '20px';
  dismiss.style.blockSize = '20px';
  dismiss.setAttribute('aria-label', i18n.t('shell:panel.close'));
  dismiss.innerHTML = svgIcon('ico-close', 'bq-icon bq-icon--sm');
  dismiss.addEventListener('click', () => {
    el.hidden = true;
  });

  el.append(dot, text, dismiss);
}

function setupToasts(bus) {
  const host = document.getElementById('barq-toasts');
  if (!host) return;

  bus.on('ui:toast', ({ kind = 'info', text = '', ms = 3600 } = {}) => {
    if (!text) return;
    const toast = document.createElement('div');
    toast.className = 'bq-toast';
    toast.dataset.kind = kind;

    const dot = document.createElement('span');
    dot.className = 'bq-toast-dot';

    const body = document.createElement('div');
    body.style.flex = '1';
    body.textContent = text;

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'bq-icon-btn';
    close.style.inlineSize = '22px';
    close.style.blockSize = '22px';
    close.setAttribute('aria-label', i18n.t('shell:panel.close'));
    close.innerHTML = svgIcon('ico-close', 'bq-icon bq-icon--sm');

    let timer = null;
    const remove = () => {
      if (timer) clearTimeout(timer);
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 140);
    };
    close.addEventListener('click', remove);
    timer = setTimeout(remove, ms);

    toast.append(dot, body, close);
    host.appendChild(toast);
  });
}

function setupPanelsAndResponsive(app) {
  const applyPanels = (panels) => {
    const isPhone = window.matchMedia('(max-width: 719px)').matches;
    const map = {
      palette: document.getElementById('barq-palette'),
      inspector: document.getElementById('barq-inspector'),
      deck: document.getElementById('barq-deck'),
      river: document.getElementById('barq-river'),
      labs: document.getElementById('barq-labs'),
    };
    for (const [key, el] of Object.entries(map)) {
      if (!el) continue;
      if (isPhone) {
        // On phone, panels start collapsed unless explicitly toggled as active sheet
        el.hidden = !panels[key];
      } else {
        el.hidden = !panels[key];
      }
    }
  };

  // On phone initial viewport, keep side panels collapsed so stage leads cleanly
  if (window.matchMedia('(max-width: 719px)').matches) {
    store.patch('panels', { palette: false, inspector: false, deck: false, labs: false });
  }

  applyPanels(store.get('panels'));
  store.sub('panels', applyPanels);

  // Mobile bottom sheet switcher bar
  const mobileBar = document.getElementById('barq-mobile-bar');
  if (mobileBar) {
    const sheetKeys = [
      ['palette', 'ico-cat-passive', 'shell:panel.palette'],
      ['inspector', 'ico-settings', 'shell:panel.inspector'],
      ['deck', 'ico-scope', 'shell:panel.deck'],
      ['labs', 'ico-labs', 'shell:panel.labs'],
    ];

    const renderMobileBar = () => {
      const panels = store.get('panels');
      mobileBar.replaceChildren();
      for (const [key, icon, labelKey] of sheetKeys) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bq-btn bq-btn--sm ' + (panels[key] ? 'is-active' : 'bq-btn--ghost');
        btn.innerHTML = `${svgIcon(icon, 'bq-icon bq-icon--sm')}<span>${i18n.t(labelKey)}</span>`;
        btn.addEventListener('click', () => {
          const cur = store.get('panels');
          const nextVal = !cur[key];
          store.patch('panels', {
            palette: false,
            inspector: false,
            deck: false,
            labs: false,
            [key]: nextVal,
          });
        });
        mobileBar.appendChild(btn);
      }
    };

    store.sub('panels', renderMobileBar);
    i18n.on(renderMobileBar);
    renderMobileBar();
  }
}

function setupTopbar(app) {
  const bar = document.getElementById('barq-topbar');
  if (!bar) return { syncAll() {} };

  bar.innerHTML = `
    <div class="bq-top-group bq-top-start">
      <button type="button" class="bq-brand" id="barq-brand-btn" aria-label="BARQ">
        <span class="bq-brand-mark" id="barq-logo-slot">${fallbackLogoSvg()}</span>
        <span class="bq-brand-word" id="barq-brand-word">BARQ</span>
      </button>
      <button type="button" class="bq-btn bq-btn--sm bq-btn--ghost" id="barq-file-btn" aria-haspopup="menu">
        ${svgIcon('ico-menu', 'bq-icon bq-icon--sm')}
        <span id="barq-file-lbl">File</span>
      </button>
      <div class="bq-doc-title-wrap">
        <button type="button" class="bq-doc-title" id="barq-doc-title-btn"></button>
      </div>
    </div>

    <div class="bq-top-group bq-top-center">
      <div class="bq-transport" role="group" aria-label="Simulation Transport">
        <button type="button" class="bq-play-btn" id="barq-play-btn" data-status="idle">
          <span id="barq-play-ico">${svgIcon('ico-play', 'bq-icon bq-icon--sm')}</span>
          <span id="barq-play-lbl">Play</span>
        </button>
        <button type="button" class="bq-icon-btn bq-hide-phone" id="barq-step-btn">${svgIcon('ico-step', 'bq-icon bq-icon--sm')}</button>
        <button type="button" class="bq-icon-btn bq-hide-phone" id="barq-reset-btn">${svgIcon('ico-reset', 'bq-icon bq-icon--sm')}</button>
        <span class="bq-sim-time" id="barq-sim-time">0.00 s</span>
      </div>

      <div class="bq-speed-dial bq-hide-phone" id="barq-speed-dial" tabindex="0" role="slider" aria-valuemin="-3" aria-valuemax="1" aria-valuenow="0">
        <svg class="bq-speed-dial-svg" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="var(--line-2)" stroke-width="1.4"/>
          <path d="M5.6 18.4 A9 9 0 1 1 18.4 18.4" fill="none" stroke="var(--brass)" stroke-width="1.4" stroke-dasharray="2 2"/>
          <line id="barq-speed-needle" x1="12" y1="12" x2="12" y2="5" stroke="var(--brass-2)" stroke-width="1.8" stroke-linecap="round"/>
          <circle cx="12" cy="12" r="2" fill="var(--brass)"/>
        </svg>
        <span class="bq-speed-dial-val" id="barq-speed-val">1×</span>
      </div>
    </div>

    <div class="bq-top-group bq-top-end">
      <div class="bq-top-group bq-hide-phone" id="barq-panel-toggles">
        <button type="button" class="bq-icon-btn" id="barq-tog-palette" aria-pressed="true">${svgIcon('ico-cat-passive', 'bq-icon bq-icon--sm')}</button>
        <button type="button" class="bq-icon-btn" id="barq-tog-inspector" aria-pressed="true">${svgIcon('ico-eye', 'bq-icon bq-icon--sm')}</button>
        <button type="button" class="bq-icon-btn" id="barq-tog-deck" aria-pressed="true">${svgIcon('ico-scope', 'bq-icon bq-icon--sm')}</button>
        <button type="button" class="bq-icon-btn" id="barq-tog-labs" aria-pressed="false">${svgIcon('ico-labs', 'bq-icon bq-icon--sm')}</button>
      </div>

      <span class="bq-divider--v bq-hide-phone" aria-hidden="true"></span>

      <div class="bq-seg bq-hide-phone" id="barq-sym-seg" role="group">
        <button type="button" class="bq-seg-btn" data-sym="iec">IEC</button>
        <button type="button" class="bq-seg-btn" data-sym="ansi">ANSI</button>
      </div>

      <button type="button" class="bq-btn bq-btn--sm bq-btn--ghost bq-lang-btn" id="barq-lang-btn">ع</button>
      <button type="button" class="bq-icon-btn" id="barq-theme-btn">${svgIcon('ico-theme-day', 'bq-icon bq-icon--sm')}</button>
      <button type="button" class="bq-icon-btn bq-hide-phone" id="barq-cmd-btn">${svgIcon('ico-command', 'bq-icon bq-icon--sm')}</button>
      <button type="button" class="bq-icon-btn bq-hide-phone" id="barq-settings-btn">${svgIcon('ico-settings', 'bq-icon bq-icon--sm')}</button>
      <button type="button" class="bq-icon-btn bq-hide-phone" id="barq-help-btn">${svgIcon('ico-info', 'bq-icon bq-icon--sm')}</button>
      <button type="button" class="bq-icon-btn bq-show-phone" id="barq-more-btn" aria-haspopup="menu">
        <svg class="bq-icon bq-icon--sm" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/>
          <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>
          <circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>
        </svg>
      </button>
    </div>
  `;

  // Upgrade logo mark with A11's app/ui/logo.svg
  const logoSlot = document.getElementById('barq-logo-slot');
  if (logoSlot) {
    const img = document.createElement('img');
    img.src = './ui/logo.svg';
    img.alt = '';
    img.width = 24;
    img.height = 24;
    img.addEventListener('load', () => {
      logoSlot.replaceChildren(img);
    });
  }

  // Brand button opens Examples Gallery
  document.getElementById('barq-brand-btn')?.addEventListener('click', () => {
    app.persist.openExamplesModal(app);
  });

  // File Dropdown Menu
  const fileBtn = document.getElementById('barq-file-btn');
  let activeMenu = null;
  function closeMenu() {
    if (activeMenu) {
      activeMenu.remove();
      activeMenu = null;
    }
  }
  fileBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (activeMenu) {
      closeMenu();
      return;
    }
    const menu = document.createElement('div');
    menu.className = 'bq-menu';
    menu.setAttribute('role', 'menu');
    const r = fileBtn.getBoundingClientRect();
    menu.style.top = `${r.bottom + 6}px`;
    if (i18n.dir === 'rtl') {
      menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    } else {
      menu.style.left = `${Math.max(8, r.left)}px`;
    }

    const entries = [
      { id: 'file.new', icon: 'ico-plus', label: 'shell:menu.new', keys: 'Mod+N', fn: () => app.newDocument() },
      { id: 'file.open', icon: 'ico-open', label: 'shell:menu.open', keys: 'Mod+O', fn: () => app.persist.openBarqFile(app) },
      { id: 'file.save', icon: 'ico-save', label: 'shell:menu.save', keys: 'Mod+S', fn: () => app.persist.saveBarqFile(app.history.doc) },
      { id: 'file.saveAs', icon: 'ico-download', label: 'shell:menu.saveAs', fn: () => app.persist.saveBarqFile(app.history.doc, { saveAs: true }) },
      'sep',
      { id: 'file.examples', icon: 'ico-spark', label: 'shell:menu.examples', fn: () => app.persist.openExamplesModal(app) },
      { id: 'file.recents', icon: 'ico-docs', label: 'shell:menu.recents', fn: () => app.persist.openRecentsModal(app) },
      { id: 'file.spice', icon: 'ico-upload', label: 'shell:menu.importSpice', fn: () => app.persist.openSpiceModal(app) },
      { id: 'file.share', icon: 'ico-share', label: 'shell:menu.share', fn: () => app.persist.openShareModal(app) },
      'sep',
      { id: 'app.commands', icon: 'ico-command', label: 'shell:menu.commands', keys: 'Mod+K', fn: () => app.commands.openPalette() },
      { id: 'app.settings', icon: 'ico-settings', label: 'shell:menu.settings', fn: () => app.settings.openModal(app) },
    ];

    for (const item of entries) {
      if (item === 'sep') {
        const sep = document.createElement('div');
        sep.className = 'bq-menu-sep';
        menu.appendChild(sep);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bq-menu-item';
      btn.setAttribute('role', 'menuitem');
      const main = document.createElement('span');
      main.className = 'bq-menu-item-main';
      main.innerHTML = `${svgIcon(item.icon, 'bq-icon bq-icon--sm')}<span>${i18n.t(item.label)}</span>`;
      btn.appendChild(main);
      if (item.keys) {
        const kbd = document.createElement('kbd');
        kbd.className = 'bq-kbd';
        kbd.textContent = formatShortcut(item.keys);
        btn.appendChild(kbd);
      }
      btn.addEventListener('click', () => {
        closeMenu();
        item.fn();
      });
      menu.appendChild(btn);
    }

    document.body.appendChild(menu);
    activeMenu = menu;
    const onDocDown = (ev) => {
      if (!menu.contains(ev.target) && ev.target !== fileBtn) {
        closeMenu();
        document.removeEventListener('mousedown', onDocDown);
      }
    };
    document.addEventListener('mousedown', onDocDown);
  });

  // Editable Document Title
  const titleBtn = document.getElementById('barq-doc-title-btn');
  titleBtn?.addEventListener('click', () => {
    const curTitle = i18n.pick(app.history.doc?.meta?.title) || i18n.t('shell:doc.untitled');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'bq-doc-title-input';
    input.value = curTitle;
    titleBtn.replaceWith(input);
    input.focus();
    input.select();

    let committed = false;
    const commit = (save) => {
      if (committed) return;
      committed = true;
      if (save) {
        const nextVal = input.value.trim();
        if (nextVal) {
          const d = app.history.doc;
          if (!d.meta) d.meta = {};
          if (!d.meta.title || typeof d.meta.title !== 'object') {
            d.meta.title = { ar: nextVal, en: nextVal };
          } else {
            d.meta.title[i18n.lang] = nextVal;
          }
          d.meta.modified = new Date().toISOString();
          bus.emit('doc:changed', { doc: d, op: { op: 'meta', path: 'meta.title' }, source: 'title' });
          persist.scheduleAutosave(d, settings);
        }
      }
      input.replaceWith(titleBtn);
      titleBtn.textContent = i18n.pick(app.history.doc?.meta?.title) || i18n.t('shell:doc.untitled');
      document.title = i18n.t('shell:app.titleFormat', { title: titleBtn.textContent });
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') commit(true);
      else if (e.key === 'Escape') commit(false);
    });
    input.addEventListener('blur', () => commit(true));
  });

  // Transport buttons
  const playBtn = document.getElementById('barq-play-btn');
  const stepBtn = document.getElementById('barq-step-btn');
  const resetBtn = document.getElementById('barq-reset-btn');

  function togglePlay() {
    if (!app.session) {
      app.toast('info', i18n.t('shell:sim.noEngine'));
      return;
    }
    const status = store.get('sim')?.status;
    if (status === 'running') {
      app.session.pause?.();
    } else {
      app.session.play?.();
    }
  }

  playBtn?.addEventListener('click', togglePlay);
  stepBtn?.addEventListener('click', () => {
    if (!app.session) {
      app.toast('info', i18n.t('shell:sim.noEngine'));
      return;
    }
    app.session.step?.();
  });
  resetBtn?.addEventListener('click', () => {
    if (!app.session) {
      store.patch('sim', { status: 'idle', t: 0 });
      return;
    }
    app.session.reset?.();
  });

  // Speed Dial Rotary Knob (log10 range -3 .. +1 => 0.001x .. 10x)
  const speedDial = document.getElementById('barq-speed-dial');
  const speedNeedle = document.getElementById('barq-speed-needle');
  const speedVal = document.getElementById('barq-speed-val');

  function setSpeedExp(exp) {
    const clamped = Math.max(-3, Math.min(1, exp));
    const speed = Math.pow(10, clamped);
    store.patch('sim', { speed });
    if (app.session) {
      app.session.speed = speed;
    }
    updateSpeedKnob(speed);
  }

  function updateSpeedKnob(speed) {
    const exp = speed === 'auto' ? 0 : Math.max(-3, Math.min(1, Math.log10(Math.max(1e-4, Number(speed) || 1))));
    const deg = ((exp + 3) / 4) * 260 - 130;
    if (speedNeedle) speedNeedle.setAttribute('transform', `rotate(${deg} 12 12)`);
    if (speedVal) speedVal.textContent = formatSpeed(speed);
    if (speedDial) speedDial.setAttribute('aria-valuenow', exp.toFixed(2));
  }

  if (speedDial) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startExp = 0;

    speedDial.addEventListener('pointerdown', (e) => {
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const curSpeed = store.get('sim')?.speed || 1;
      startExp = curSpeed === 'auto' ? 0 : Math.log10(Math.max(1e-4, Number(curSpeed) || 1));
      speedDial.setPointerCapture(e.pointerId);
    });
    speedDial.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const delta = (e.clientX - startX) - (e.clientY - startY);
      setSpeedExp(startExp + delta / 60);
    });
    speedDial.addEventListener('pointerup', () => { dragging = false; });
    speedDial.addEventListener('pointercancel', () => { dragging = false; });
    speedDial.addEventListener('wheel', (e) => {
      e.preventDefault();
      const cur = store.get('sim')?.speed || 1;
      const exp = cur === 'auto' ? 0 : Math.log10(Math.max(1e-4, Number(cur) || 1));
      setSpeedExp(exp + (e.deltaY < 0 ? 0.2 : -0.2));
    }, { passive: false });
    speedDial.addEventListener('dblclick', () => setSpeedExp(0));
    speedDial.addEventListener('keydown', (e) => {
      const cur = store.get('sim')?.speed || 1;
      const exp = cur === 'auto' ? 0 : Math.log10(Math.max(1e-4, Number(cur) || 1));
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); setSpeedExp(exp + 0.25); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); setSpeedExp(exp - 0.25); }
    });
  }

  // Panel Toggle Buttons
  const panelBtnMap = {
    palette: document.getElementById('barq-tog-palette'),
    inspector: document.getElementById('barq-tog-inspector'),
    deck: document.getElementById('barq-tog-deck'),
    labs: document.getElementById('barq-tog-labs'),
  };
  for (const [key, btn] of Object.entries(panelBtnMap)) {
    btn?.addEventListener('click', () => {
      const cur = store.get('panels');
      store.patch('panels', { [key]: !cur[key] });
    });
  }

  // Symbols IEC/ANSI Switch
  const symSeg = document.getElementById('barq-sym-seg');
  symSeg?.querySelectorAll('[data-sym]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.set('symbols', btn.dataset.sym);
    });
  });

  // Language & Theme & Modals
  document.getElementById('barq-lang-btn')?.addEventListener('click', () => i18n.toggle());
  document.getElementById('barq-theme-btn')?.addEventListener('click', () => app.toggleTheme());
  document.getElementById('barq-cmd-btn')?.addEventListener('click', () => app.commands.openPalette());
  document.getElementById('barq-settings-btn')?.addEventListener('click', () => app.settings.openModal(app));
  document.getElementById('barq-help-btn')?.addEventListener('click', () => openHelpModal(app));

  // Phone overflow menu ("⋯") for step, reset, symbols, command palette, settings, help
  const moreBtn = document.getElementById('barq-more-btn');
  moreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (activeMenu) {
      closeMenu();
      return;
    }
    const menu = document.createElement('div');
    menu.className = 'bq-menu';
    menu.setAttribute('role', 'menu');
    const r = moreBtn.getBoundingClientRect();
    menu.style.top = `${r.bottom + 6}px`;
    if (i18n.dir === 'rtl') {
      menu.style.left = `${Math.max(8, r.left)}px`;
    } else {
      menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    }

    const symLabel = store.get('symbols') === 'iec' ? 'ANSI' : 'IEC';
    const entries = [
      { icon: 'ico-step', label: i18n.t('shell:sim.step'), fn: () => app.session?.step?.() },
      { icon: 'ico-reset', label: i18n.t('shell:sim.reset'), fn: () => app.session?.reset?.() },
      'sep',
      { icon: 'ico-zoom-fit', label: i18n.t('shell:cmd.fit'), fn: () => app.editor?.fit?.() },
      {
        icon: 'ico-grid',
        label: `${i18n.t('shell:settings.symbols')}: ${symLabel}`,
        fn: () => store.set('symbols', store.get('symbols') === 'iec' ? 'ansi' : 'iec'),
      },
      'sep',
      { icon: 'ico-command', label: i18n.t('shell:menu.commands'), fn: () => app.commands.openPalette() },
      { icon: 'ico-settings', label: i18n.t('shell:menu.settings'), fn: () => app.settings.openModal(app) },
      { icon: 'ico-info', label: i18n.t('shell:menu.help'), fn: () => openHelpModal(app) },
    ];

    for (const item of entries) {
      if (item === 'sep') {
        const sep = document.createElement('div');
        sep.className = 'bq-menu-sep';
        menu.appendChild(sep);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bq-menu-item';
      btn.setAttribute('role', 'menuitem');
      const main = document.createElement('span');
      main.className = 'bq-menu-item-main';
      main.innerHTML = `${svgIcon(item.icon, 'bq-icon bq-icon--sm')}<span></span>`;
      main.querySelector('span').textContent = item.label;
      btn.appendChild(main);
      btn.addEventListener('click', () => {
        closeMenu();
        item.fn();
      });
      menu.appendChild(btn);
    }

    document.body.appendChild(menu);
    activeMenu = menu;
    const onDocDown = (ev) => {
      if (!menu.contains(ev.target) && ev.target !== moreBtn) {
        closeMenu();
        document.removeEventListener('mousedown', onDocDown);
      }
    };
    document.addEventListener('mousedown', onDocDown);
  });

  // Sync functions
  function syncSimUI(sim = store.get('sim')) {
    const status = sim?.status || 'idle';
    const running = status === 'running';
    if (playBtn) {
      playBtn.dataset.status = status;
      playBtn.setAttribute('aria-label', i18n.t(running ? 'shell:sim.pause' : 'shell:sim.play'));
      const ico = document.getElementById('barq-play-ico');
      const lbl = document.getElementById('barq-play-lbl');
      if (ico) ico.innerHTML = svgIcon(running ? 'ico-pause' : 'ico-play', 'bq-icon bq-icon--sm');
      if (lbl) lbl.textContent = i18n.t(running ? 'shell:sim.pause' : 'shell:sim.play');
    }
    const timeEl = document.getElementById('barq-sim-time');
    if (timeEl) timeEl.textContent = formatSimTime(sim?.t || 0, app.model);
    updateSpeedKnob(sim?.speed ?? 1);
  }

  function syncAll() {
    const langBtn = document.getElementById('barq-lang-btn');
    if (langBtn) {
      langBtn.textContent = i18n.t('shell:ctrl.lang');
      langBtn.title = i18n.t('shell:ctrl.langTip');
      langBtn.setAttribute('aria-label', i18n.t('shell:ctrl.langTip'));
    }

    const brandWord = document.getElementById('barq-brand-word');
    if (brandWord) brandWord.textContent = i18n.t('shell:app.name');

    const fileLbl = document.getElementById('barq-file-lbl');
    if (fileLbl) fileLbl.textContent = i18n.t('shell:menu.file');

    if (titleBtn) {
      titleBtn.title = i18n.t('shell:ctrl.titleEdit');
      titleBtn.textContent = i18n.pick(app.history.doc?.meta?.title) || i18n.t('shell:doc.untitled');
    }

    const theme = store.get('theme');
    const themeBtn = document.getElementById('barq-theme-btn');
    if (themeBtn) {
      themeBtn.innerHTML = svgIcon(theme === 'night' ? 'ico-theme-day' : 'ico-theme-night', 'bq-icon bq-icon--sm');
      themeBtn.title = i18n.t('shell:ctrl.themeTip');
      themeBtn.setAttribute('aria-label', i18n.t('shell:ctrl.themeTip'));
    }

    const sym = store.get('symbols');
    symSeg?.querySelectorAll('[data-sym]').forEach((b) => {
      const active = b.dataset.sym === sym;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const panels = store.get('panels');
    for (const [key, btn] of Object.entries(panelBtnMap)) {
      if (!btn) continue;
      const active = Boolean(panels[key]);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
      btn.title = i18n.t(`shell:panel.${key}`);
      btn.setAttribute('aria-label', i18n.t(`shell:panel.${key}`));
    }

    stepBtn?.setAttribute('title', i18n.t('shell:sim.step'));
    stepBtn?.setAttribute('aria-label', i18n.t('shell:sim.step'));
    resetBtn?.setAttribute('title', i18n.t('shell:sim.reset'));
    resetBtn?.setAttribute('aria-label', i18n.t('shell:sim.reset'));
    speedDial?.setAttribute('title', i18n.t('shell:sim.speed'));
    speedDial?.setAttribute('aria-label', i18n.t('shell:sim.speed'));

    document.getElementById('barq-cmd-btn')?.setAttribute('title', `${i18n.t('shell:menu.commands')} (${formatShortcut('Mod+K')})`);
    document.getElementById('barq-settings-btn')?.setAttribute('title', i18n.t('shell:menu.settings'));
    document.getElementById('barq-help-btn')?.setAttribute('title', i18n.t('shell:menu.help'));
    const moreEl = document.getElementById('barq-more-btn');
    if (moreEl) {
      moreEl.setAttribute('title', i18n.t('shell:ctrl.more'));
      moreEl.setAttribute('aria-label', i18n.t('shell:ctrl.more'));
    }

    syncSimUI();
  }

  store.sub('theme', syncAll);
  store.sub('symbols', syncAll);
  store.sub('panels', syncAll);
  store.sub('sim', syncSimUI);
  bus.on('sim:status', (payload) => store.patch('sim', payload));
  bus.on('sim:frame', (frame) => {
    if (frame && Number.isFinite(frame.t)) {
      const timeEl = document.getElementById('barq-sim-time');
      if (timeEl) timeEl.textContent = formatSimTime(frame.t, app.model);
    }
  });

  syncAll();
  return { syncAll };
}

function openHelpModal(app) {
  const host = document.getElementById('barq-modal') || document.body;
  host.querySelector('.bq-help-backdrop')?.remove();

  const backdrop = document.createElement('div');
  backdrop.className = 'bq-backdrop bq-help-backdrop';

  const modal = document.createElement('div');
  modal.className = 'bq-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  const head = document.createElement('div');
  head.className = 'bq-modal-head';
  const title = document.createElement('h2');
  title.className = 'bq-modal-title';
  title.textContent = i18n.t('shell:help.title');
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'bq-icon-btn';
  closeBtn.innerHTML = svgIcon('ico-close');
  head.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'bq-modal-body';

  const intro = document.createElement('p');
  intro.className = 'bq-muted';
  intro.style.fontSize = '14px';
  intro.textContent = i18n.t('shell:help.intro');

  const shTitle = document.createElement('div');
  shTitle.className = 'bq-label';
  shTitle.style.marginTop = '16px';
  shTitle.textContent = i18n.t('shell:help.shortcuts');

  const grid = document.createElement('div');
  grid.className = 'bq-shortcuts-grid';
  for (const cmd of app.commands.list()) {
    const keysSpec = Array.isArray(cmd.keys) ? cmd.keys[0] : cmd.keys;
    if (!keysSpec) continue;
    const row = document.createElement('div');
    row.className = 'bq-shortcut-row';
    const lbl = document.createElement('span');
    lbl.textContent = i18n.pick(cmd.title);
    const kbd = document.createElement('kbd');
    kbd.className = 'bq-kbd';
    kbd.textContent = formatShortcut(keysSpec);
    row.append(lbl, kbd);
    grid.appendChild(row);
  }
  body.append(intro, shTitle, grid);

  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onEsc);
  };
  const onEsc = (e) => {
    if (e.key === 'Escape') close();
  };
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close();
  });
  document.addEventListener('keydown', onEsc);

  const foot = document.createElement('div');
  foot.className = 'bq-modal-foot bq-settings-foot';

  const tourBtn = document.createElement('button');
  tourBtn.type = 'button';
  tourBtn.className = 'bq-btn bq-btn--outline';
  tourBtn.textContent = i18n.t('shell:help.tour');
  tourBtn.addEventListener('click', () => {
    close();
    app.onboarding.start(true);
  });

  const okBtn = document.createElement('button');
  okBtn.type = 'button';
  okBtn.className = 'bq-btn bq-btn--primary';
  okBtn.textContent = i18n.t('shell:help.close');
  okBtn.addEventListener('click', close);

  foot.append(tourBtn, okBtn);
  modal.append(head, body, foot);
  backdrop.appendChild(modal);
  host.appendChild(backdrop);
  setTimeout(() => okBtn.focus(), 0);
}

function registerCoreCommands(app) {
  const { commands, persist, settings } = app;
  const catFile = { ar: 'ملف', en: 'File' };
  const catSim = { ar: 'محاكاة', en: 'Simulation' };
  const catEdit = { ar: 'تحرير', en: 'Edit' };
  const catTools = { ar: 'أدوات', en: 'Tools' };
  const catView = { ar: 'عرض', en: 'View' };

  commands.register({
    id: 'cmd.palette',
    title: { ar: 'لوحة الأوامر', en: 'Command Palette' },
    category: catView,
    keys: 'Mod+K',
    icon: 'ico-command',
    run: () => commands.openPalette(),
  });
  commands.register({
    id: 'file.new',
    title: { ar: 'دائرة جديدة', en: 'New Circuit' },
    category: catFile,
    keys: 'Mod+N',
    icon: 'ico-plus',
    run: () => app.newDocument(),
  });
  commands.register({
    id: 'file.open',
    title: { ar: 'فتح ملف (.barq)', en: 'Open File (.barq)' },
    category: catFile,
    keys: 'Mod+O',
    icon: 'ico-open',
    run: () => persist.openBarqFile(app),
  });
  commands.register({
    id: 'file.save',
    title: { ar: 'حفظ (.barq)', en: 'Save (.barq)' },
    category: catFile,
    keys: 'Mod+S',
    icon: 'ico-save',
    run: () => persist.saveBarqFile(app.history.doc),
  });
  commands.register({
    id: 'file.examples',
    title: { ar: 'معرض الأمثلة', en: 'Examples Gallery' },
    category: catFile,
    icon: 'ico-spark',
    run: () => persist.openExamplesModal(app),
  });
  commands.register({
    id: 'file.recents',
    title: { ar: 'الملفات الأخيرة', en: 'Recent Documents' },
    category: catFile,
    icon: 'ico-docs',
    run: () => persist.openRecentsModal(app),
  });
  commands.register({
    id: 'file.spice',
    title: { ar: 'استيراد SPICE', en: 'Import SPICE Netlist' },
    category: catFile,
    icon: 'ico-upload',
    run: () => persist.openSpiceModal(app),
  });
  commands.register({
    id: 'file.share',
    title: { ar: 'مشاركة الرابط', en: 'Share Circuit Link' },
    category: catFile,
    icon: 'ico-share',
    run: () => persist.openShareModal(app),
  });
  commands.register({
    id: 'sim.toggle',
    title: { ar: 'تشغيل / إيقاف المحاكاة', en: 'Play / Pause Simulation' },
    category: catSim,
    keys: 'Space',
    icon: 'ico-play',
    run: () => {
      if (!app.session) {
        app.toast('info', i18n.t('shell:sim.noEngine'));
        return;
      }
      if (store.get('sim')?.status === 'running') app.session.pause?.();
      else app.session.play?.();
    },
  });
  commands.register({
    id: 'sim.step',
    title: { ar: 'خطوة محاكاة', en: 'Step Simulation' },
    category: catSim,
    icon: 'ico-step',
    run: () => app.session?.step?.(),
  });
  commands.register({
    id: 'sim.reset',
    title: { ar: 'إعادة ضبط المحاكاة', en: 'Reset Simulation' },
    category: catSim,
    icon: 'ico-reset',
    run: () => app.session?.reset?.(),
  });
  commands.register({
    id: 'edit.undo',
    title: { ar: 'تراجع', en: 'Undo' },
    category: catEdit,
    keys: 'Mod+Z',
    icon: 'ico-undo',
    run: () => app.history.undo(),
  });
  commands.register({
    id: 'edit.redo',
    title: { ar: 'إعادة', en: 'Redo' },
    category: catEdit,
    keys: ['Mod+Shift+Z', 'Mod+Y'],
    icon: 'ico-redo',
    run: () => app.history.redo(),
  });
  commands.register({
    id: 'tool.select',
    title: { ar: 'أداة التحديد', en: 'Select Tool' },
    category: catTools,
    keys: 'V',
    icon: 'ico-select',
    run: () => store.set('tool', 'select'),
  });
  commands.register({
    id: 'tool.wire',
    title: { ar: 'أداة السلك', en: 'Wire Tool' },
    category: catTools,
    keys: 'W',
    icon: 'ico-wire',
    run: () => store.set('tool', 'wire'),
  });
  commands.register({
    id: 'tool.pan',
    title: { ar: 'أداة التحريك', en: 'Pan Tool' },
    category: catTools,
    keys: 'H',
    icon: 'ico-pan',
    run: () => store.set('tool', 'pan'),
  });
  commands.register({
    id: 'view.fit',
    title: { ar: 'ملاءمة الدائرة للشاشة', en: 'Fit Circuit to Screen' },
    category: catView,
    keys: 'F',
    icon: 'ico-zoom-fit',
    run: () => app.editor?.fit?.(),
  });
  commands.register({
    id: 'view.theme',
    title: { ar: 'تبديل السماء (ليلي / نهاري)', en: 'Toggle Theme (Night / Day)' },
    category: catView,
    keys: 'T',
    icon: 'ico-theme-day',
    run: () => app.toggleTheme(),
  });
  commands.register({
    id: 'view.lang',
    title: { ar: 'تبديل اللغة (ع / EN)', en: 'Toggle Language (ع / EN)' },
    category: catView,
    keys: 'L',
    icon: 'ico-lang',
    run: () => i18n.toggle(),
  });
  commands.register({
    id: 'view.symbols',
    title: { ar: 'تبديل الرموز (IEC / ANSI)', en: 'Toggle Symbols (IEC / ANSI)' },
    category: catView,
    icon: 'ico-grid',
    run: () => store.set('symbols', store.get('symbols') === 'iec' ? 'ansi' : 'iec'),
  });
  commands.register({
    id: 'view.palette',
    title: { ar: 'إظهار/إخفاء لوحة العناصر', en: 'Toggle Parts Palette' },
    category: catView,
    icon: 'ico-cat-passive',
    run: () => store.patch('panels', { palette: !store.get('panels').palette }),
  });
  commands.register({
    id: 'view.inspector',
    title: { ar: 'إظهار/إخفاء الخصائص', en: 'Toggle Inspector' },
    category: catView,
    icon: 'ico-eye',
    run: () => store.patch('panels', { inspector: !store.get('panels').inspector }),
  });
  commands.register({
    id: 'view.deck',
    title: { ar: 'إظهار/إخفاء منصة الأجهزة', en: 'Toggle Instrument Deck' },
    category: catView,
    icon: 'ico-scope',
    run: () => store.patch('panels', { deck: !store.get('panels').deck }),
  });
  commands.register({
    id: 'view.labs',
    title: { ar: 'إظهار/إخفاء المختبرات', en: 'Toggle Labs Sheet' },
    category: catView,
    icon: 'ico-labs',
    run: () => store.patch('panels', { labs: !store.get('panels').labs }),
  });
  commands.register({
    id: 'app.settings',
    title: { ar: 'الإعدادات', en: 'Settings' },
    category: catView,
    keys: 'Mod+,',
    icon: 'ico-settings',
    run: () => settings.openModal(app),
  });
  commands.register({
    id: 'app.help',
    title: { ar: 'مساعدة واختصارات', en: 'Help & Shortcuts' },
    category: catView,
    keys: '?',
    icon: 'ico-info',
    run: () => openHelpModal(app),
  });

  // Dynamic part placement commands from catalog
  commands.addProvider(() => {
    const listFn = app.catalog?.list;
    if (typeof listFn !== 'function') return [];
    const parts = listFn();
    return parts.map((p) => ({
      id: `place.${p.type}`,
      category: { ar: 'إضافة عنصر', en: 'Place Part' },
      title: {
        ar: `إضافة: ${p.name?.ar || p.type} (${p.type})`,
        en: `Place: ${p.name?.en || p.type} (${p.type})`,
      },
      keywords: [p.type, p.prefix, p.category, p.name?.ar, p.name?.en].filter(Boolean),
      icon: 'ico-plus',
      run: () => store.set('tool', `place:${p.type}`),
    }));
  });
}

// Auto-boot only when loaded directly by app/index.html (not when imported by dev harness)
if (typeof window !== 'undefined' && typeof document !== 'undefined' && !window.__BARQ_MANUAL_BOOT__) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => bootApp());
  } else {
    bootApp();
  }
}
