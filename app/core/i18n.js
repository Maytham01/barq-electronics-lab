/**
 * BARQ Internationalization (CONTRACT §6)
 * Bilingual Arabic/English support with RTL/LTR chrome direction, persisted
 * language preference, namespace registration, and bilingual object picking.
 */

import { bus as defaultBus } from './bus.js';
import { store as defaultStore } from './store.js';

const STORAGE_KEY = 'barq.lang';

function normalizeLang(raw) {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase();
  if (lower === 'ar' || lower.startsWith('ar-') || lower.startsWith('ar_')) return 'ar';
  if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) return 'en';
  return null;
}

function flattenDict(obj, prefix = '', out = {}) {
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenDict(v, key, out);
    } else if (v !== undefined && v !== null) {
      out[key] = String(v);
    }
  }
  return out;
}

function interpolate(template, vars) {
  if (!vars || typeof vars !== 'object') return template;
  return template.replace(/\{\{?([a-zA-Z0-9_.-]+)\}?\}/g, (match, name) => {
    if (Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null) {
      return String(vars[name]);
    }
    return match;
  });
}

function safeStorageGet(storage, key) {
  try {
    return storage?.getItem?.(key) ?? null;
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, val) {
  try {
    storage?.setItem?.(key, val);
  } catch {
    // Ignore storage errors (Node, private mode, quota)
  }
}

function detectInitialLang({ storage, navigatorObj, defaultLang }) {
  const persisted = normalizeLang(safeStorageGet(storage, STORAGE_KEY));
  if (persisted) return persisted;

  const navLang =
    normalizeLang(navigatorObj?.language) ||
    normalizeLang(navigatorObj?.languages?.[0]);
  if (navLang) return navLang;

  return normalizeLang(defaultLang) || 'en';
}

function applyDocumentDir(doc, lang, dir) {
  if (!doc?.documentElement) return;
  doc.documentElement.lang = lang;
  doc.documentElement.dir = dir;
  if (doc.documentElement.dataset) {
    doc.documentElement.dataset.lang = lang;
    doc.documentElement.dataset.dir = dir;
  }
}

/**
 * Create an isolated i18n instance.
 * @param {{
 *   bus?: ReturnType<import('./bus.js').createBus>,
 *   store?: ReturnType<import('./store.js').createStore>,
 *   storage?: Storage | null,
 *   navigatorObj?: { language?: string, languages?: string[] } | null,
 *   doc?: Document | null,
 *   defaultLang?: 'ar' | 'en',
 * }} [opts]
 */
export function createI18n(opts = {}) {
  const bus = opts.bus ?? defaultBus;
  const store = opts.store ?? defaultStore;
  const storage = 'storage' in opts
    ? opts.storage
    : (typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null);
  const navigatorObj = 'navigatorObj' in opts
    ? opts.navigatorObj
    : (typeof globalThis.navigator !== 'undefined' ? globalThis.navigator : null);
  const doc = 'doc' in opts
    ? opts.doc
    : (typeof globalThis.document !== 'undefined' ? globalThis.document : null);

  let currentLang = detectInitialLang({
    storage,
    navigatorObj,
    defaultLang: opts.defaultLang,
  });

  /** @type {Map<string, { ar: Record<string, string>, en: Record<string, string> }>} */
  const registry = new Map();
  /** @type {Set<(lang: 'ar'|'en', dir: 'rtl'|'ltr') => void>} */
  const listeners = new Set();

  function dirFor(lang) {
    return lang === 'ar' ? 'rtl' : 'ltr';
  }

  // Sync initial language into store and DOM without emitting spurious change events.
  applyDocumentDir(doc, currentLang, dirFor(currentLang));
  if (store && store.get('lang') !== currentLang) {
    store.set('lang', currentLang);
  }

  if (store) {
    store.sub('lang', (nextLang) => {
      const normalized = normalizeLang(nextLang);
      if (normalized && normalized !== currentLang) {
        set(normalized);
      }
    });
  }

  /**
   * Register bilingual dictionary for a module namespace.
   * @param {string} ns
   * @param {{ ar?: Record<string, any>, en?: Record<string, any> }} dict
   */
  function register(ns, dict) {
    if (typeof ns !== 'string' || !ns) {
      throw new TypeError('i18n.register: namespace must be a non-empty string');
    }
    if (!dict || typeof dict !== 'object') {
      throw new TypeError('i18n.register: dict must be an object');
    }
    let entry = registry.get(ns);
    if (!entry) {
      entry = { ar: {}, en: {} };
      registry.set(ns, entry);
    }
    if (dict.ar) Object.assign(entry.ar, flattenDict(dict.ar));
    if (dict.en) Object.assign(entry.en, flattenDict(dict.en));
  }

  /**
   * Translate a key (`ns:key.path` or `key.path` in default `shell` namespace).
   * @param {string} key
   * @param {Record<string, any>} [vars]
   * @returns {string}
   */
  function t(key, vars) {
    if (typeof key !== 'string' || !key) return '';
    const colonIdx = key.indexOf(':');
    const ns = colonIdx >= 0 ? key.slice(0, colonIdx) : 'shell';
    const path = colonIdx >= 0 ? key.slice(colonIdx + 1) : key;

    const entry = registry.get(ns);
    let template = entry?.[currentLang]?.[path];
    if (template === undefined) {
      const fallbackLang = currentLang === 'ar' ? 'en' : 'ar';
      template = entry?.[fallbackLang]?.[path];
    }
    if (template === undefined) return key;
    return interpolate(template, vars);
  }

  /**
   * Pick the localized string from a `{ ar, en }` bilingual object.
   * @param {{ ar?: string, en?: string } | string | null | undefined} obj
   * @returns {string}
   */
  function pick(obj) {
    if (obj === null || obj === undefined) return '';
    if (typeof obj === 'string') return obj;
    if (typeof obj !== 'object') return String(obj);
    const primary = obj[currentLang];
    if (primary !== undefined && primary !== null && primary !== '') {
      return String(primary);
    }
    const fallback = obj[currentLang === 'ar' ? 'en' : 'ar'] ?? obj.en ?? obj.ar;
    return fallback !== undefined && fallback !== null ? String(fallback) : '';
  }

  /**
   * Set active language ('ar' | 'en'), persist preference, update <html dir>,
   * sync store, and emit `lang:changed`.
   * @param {'ar' | 'en' | string} lang
   * @returns {'ar' | 'en'}
   */
  function set(lang) {
    const normalized = normalizeLang(lang);
    if (!normalized) return currentLang;
    if (normalized === currentLang) {
      // Ensure DOM/storage reflect current state even if untouched.
      applyDocumentDir(doc, currentLang, dirFor(currentLang));
      return currentLang;
    }

    currentLang = normalized;
    const nextDir = dirFor(currentLang);
    safeStorageSet(storage, STORAGE_KEY, currentLang);
    applyDocumentDir(doc, currentLang, nextDir);

    if (store && store.get('lang') !== currentLang) {
      store.set('lang', currentLang);
    }

    for (const fn of [...listeners]) {
      try {
        fn(currentLang, nextDir);
      } catch (err) {
        console.error('[i18n] listener error:', err);
      }
    }

    bus?.emit('lang:changed', { lang: currentLang, dir: nextDir });
    return currentLang;
  }

  /**
   * Toggle between 'ar' and 'en'.
   * @returns {'ar' | 'en'}
   */
  function toggle() {
    return set(currentLang === 'ar' ? 'en' : 'ar');
  }

  /**
   * Subscribe to language changes.
   * @param {(lang: 'ar' | 'en', dir: 'rtl' | 'ltr') => void} fn
   * @returns {() => void}
   */
  function on(fn) {
    if (typeof fn !== 'function') {
      throw new TypeError('i18n.on: listener must be a function');
    }
    listeners.add(fn);
    let active = true;
    return function off() {
      if (!active) return;
      active = false;
      listeners.delete(fn);
    };
  }

  return {
    get lang() {
      return currentLang;
    },
    get dir() {
      return dirFor(currentLang);
    },
    register,
    t,
    pick,
    set,
    toggle,
    on,
  };
}

export const i18n = createI18n();
