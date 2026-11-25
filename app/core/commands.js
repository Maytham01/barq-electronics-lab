/**
 * BARQ Command Registry, Keyboard Shortcuts & Command Palette (Mod+K)
 * CONTRACT §7: app.commands.register({ id, title:{ar,en}, keys?, icon?, run }), app.commands.run(id)
 */

import { bus as defaultBus } from './bus.js';
import { i18n as defaultI18n } from './i18n.js';

/**
 * Normalize Arabic and Latin text for forgiving bilingual fuzzy matching.
 * Strips Arabic diacritics, unifies alef/taa marbuta/alef maksura, and lowercases Latin.
 * @param {string} str
 * @returns {string}
 */
export function normalizeSearchText(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .trim();
}

/**
 * Compute fuzzy match score between normalized query and target string.
 * Returns -1 when no match, or >= 0 (higher is better).
 * @param {string} query
 * @param {string} target
 * @returns {number}
 */
export function fuzzyScore(query, target) {
  const q = normalizeSearchText(query);
  const t = normalizeSearchText(target);
  if (!q) return 1;
  if (!t) return -1;

  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - (t.length - q.length) * 0.1;

  const wordStartIdx = t.indexOf(' ' + q);
  if (wordStartIdx >= 0) return 650 - wordStartIdx * 0.2;

  const subIdx = t.indexOf(q);
  if (subIdx >= 0) return 500 - subIdx * 0.5;

  // Ordered subsequence match
  let qi = 0;
  let score = 100;
  let lastMatch = -1;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      if (lastMatch === ti - 1) score += 12; // consecutive bonus
      else if (ti === 0 || t[ti - 1] === ' ') score += 8;
      lastMatch = ti;
      qi++;
    }
  }
  if (qi < q.length) return -1;
  return Math.max(1, score - (t.length - q.length) * 0.25);
}

/**
 * Parse a shortcut specification like 'Mod+Shift+Z', 'Space', 'Mod+K', 'Delete'.
 * @param {string} spec
 */
export function parseShortcut(spec) {
  if (!spec || typeof spec !== 'string') return null;
  const parts = spec.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  const parsed = {
    mod: false,
    ctrl: false,
    meta: false,
    alt: false,
    shift: false,
    key: '',
    raw: spec,
  };

  for (let i = 0; i < parts.length; i++) {
    const token = parts[i];
    const lower = token.toLowerCase();
    if (i < parts.length - 1) {
      if (lower === 'mod' || lower === 'cmdorctrl') parsed.mod = true;
      else if (lower === 'ctrl' || lower === 'control') parsed.ctrl = true;
      else if (lower === 'meta' || lower === 'cmd') parsed.meta = true;
      else if (lower === 'alt' || lower === 'option') parsed.alt = true;
      else if (lower === 'shift') parsed.shift = true;
    } else {
      parsed.key = normalizeKeyName(lower);
    }
  }

  return parsed.key ? parsed : null;
}

function normalizeKeyName(lower) {
  if (lower === 'space' || lower === 'spacebar') return ' ';
  if (lower === 'esc') return 'escape';
  if (lower === 'del') return 'delete';
  if (lower === 'plus' || lower === '=') return '=';
  if (lower === 'minus') return '-';
  return lower;
}

/**
 * Check whether a KeyboardEvent matches a parsed shortcut.
 * @param {KeyboardEvent} e
 * @param {ReturnType<typeof parseShortcut>} sc
 */
export function matchesShortcut(e, sc) {
  if (!sc || !e) return false;
  const key = (e.key || '').toLowerCase();
  const code = (e.code || '').toLowerCase();

  // Match key name (handle Space via ' ' or 'space', and digits/letters via code fallback for Arabic keyboard layout!)
  let keyMatches = key === sc.key;
  if (!keyMatches && sc.key.length === 1 && sc.key >= 'a' && sc.key <= 'z') {
    keyMatches = code === `key${sc.key}`;
  }
  if (!keyMatches && sc.key.length === 1 && sc.key >= '0' && sc.key <= '9') {
    keyMatches = code === `digit${sc.key}`;
  }
  if (!keyMatches && sc.key === ' ' && code === 'space') {
    keyMatches = true;
  }
  if (!keyMatches) return false;

  const hasMod = Boolean(e.ctrlKey || e.metaKey);
  if (sc.mod) {
    if (!hasMod) return false;
  } else {
    if (Boolean(e.ctrlKey) !== sc.ctrl) return false;
    if (Boolean(e.metaKey) !== sc.meta) return false;
  }

  if (Boolean(e.altKey) !== sc.alt) return false;
  // Allow Shift for punctuation keys like '?' unless Shift was explicitly required/disallowed
  if (sc.shift !== Boolean(e.shiftKey)) {
    if (!(sc.key === '?' && !sc.shift)) return false;
  }
  return true;
}

/**
 * Format shortcut string for UI display.
 * @param {string} spec
 * @param {boolean} [isMac]
 * @returns {string}
 */
export function formatShortcut(spec, isMac = false) {
  if (!spec) return '';
  return spec
    .split('+')
    .map((p) => {
      const t = p.trim();
      const l = t.toLowerCase();
      if (l === 'mod') return isMac ? '⌘' : 'Ctrl';
      if (l === 'shift') return isMac ? '⇧' : 'Shift';
      if (l === 'alt') return isMac ? '⌥' : 'Alt';
      if (l === 'space') return 'Space';
      if (l === 'escape') return 'Esc';
      if (l === 'delete') return 'Del';
      return t.length === 1 ? t.toUpperCase() : t;
    })
    .join(isMac ? '' : '+');
}

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = (target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

/**
 * Create a command registry + optional DOM keyboard binding & palette UI.
 * @param {{ bus?: any, i18n?: any, doc?: Document | null }} [opts]
 */
export function createCommands(opts = {}) {
  const bus = opts.bus ?? defaultBus;
  const i18n = opts.i18n ?? defaultI18n;
  const doc = 'doc' in opts
    ? opts.doc
    : (typeof globalThis.document !== 'undefined' ? globalThis.document : null);

  /** @type {Map<string, any>} */
  const registry = new Map();
  /** @type {Array<() => any[]>} */
  const dynamicProviders = [];
  let paletteBackdrop = null;
  let lastFocused = null;
  let installedKeyListener = false;

  /**
   * Register a command (CONTRACT §7).
   * @param {{
   *   id: string,
   *   title: { ar: string, en: string } | string,
   *   keys?: string,
   *   icon?: string,
   *   category?: { ar: string, en: string } | string,
   *   keywords?: string[],
   *   when?: () => boolean,
   *   run: (ctx?: any) => any,
   * }} cmd
   * @returns {() => void} unregister
   */
  function register(cmd) {
    if (!cmd || typeof cmd.id !== 'string' || !cmd.id) {
      throw new TypeError('commands.register: id must be a non-empty string');
    }
    if (typeof cmd.run !== 'function') {
      throw new TypeError(`commands.register(${cmd.id}): run must be a function`);
    }
    const shortcuts = (Array.isArray(cmd.keys) ? cmd.keys : [cmd.keys])
      .filter(Boolean)
      .map(parseShortcut)
      .filter(Boolean);

    const entry = {
      ...cmd,
      _shortcuts: shortcuts,
    };
    registry.set(cmd.id, entry);
    return () => {
      if (registry.get(cmd.id) === entry) {
        registry.delete(cmd.id);
      }
    };
  }

  function unregister(id) {
    return registry.delete(id);
  }

  function get(id) {
    return registry.get(id);
  }

  function addProvider(fn) {
    if (typeof fn === 'function') dynamicProviders.push(fn);
  }

  function allCommands() {
    const items = [...registry.values()];
    for (const provider of dynamicProviders) {
      try {
        const extra = provider();
        if (Array.isArray(extra)) items.push(...extra);
      } catch (err) {
        console.error('[commands] provider error:', err);
      }
    }
    return items.filter((c) => !c.when || c.when());
  }

  function list() {
    return allCommands();
  }

  /**
   * Search registered & dynamic commands in both Arabic and English.
   * @param {string} query
   */
  function search(query) {
    const items = allCommands();
    const q = (query || '').trim();
    if (!q) return items;

    const scored = [];
    for (const cmd of items) {
      const ar = typeof cmd.title === 'object' ? cmd.title.ar || '' : String(cmd.title || '');
      const en = typeof cmd.title === 'object' ? cmd.title.en || '' : String(cmd.title || '');
      const catAr = typeof cmd.category === 'object' ? cmd.category.ar || '' : String(cmd.category || '');
      const catEn = typeof cmd.category === 'object' ? cmd.category.en || '' : String(cmd.category || '');
      const kw = Array.isArray(cmd.keywords) ? cmd.keywords.join(' ') : '';

      const best = Math.max(
        fuzzyScore(q, ar),
        fuzzyScore(q, en),
        fuzzyScore(q, `${ar} ${en}`),
        fuzzyScore(q, cmd.id) * 0.85,
        fuzzyScore(q, `${catAr} ${catEn}`) * 0.6,
        fuzzyScore(q, kw) * 0.8,
      );
      if (best > 0) {
        scored.push({ cmd, score: best });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.cmd);
  }

  function run(id, ctx) {
    let cmd = registry.get(id);
    if (!cmd) {
      cmd = allCommands().find((c) => c.id === id);
    }
    if (!cmd) return false;
    if (cmd.when && !cmd.when()) return false;
    const res = cmd.run(ctx);
    bus?.emit('command:run', { id });
    return res === undefined ? true : res;
  }

  function handleKeyDown(e) {
    if (e.defaultPrevented) return false;
    const editable = isEditableTarget(e.target);

    for (const cmd of registry.values()) {
      if (!cmd._shortcuts?.length) continue;
      if (cmd.when && !cmd.when()) continue;

      for (const sc of cmd._shortcuts) {
        if (!matchesShortcut(e, sc)) continue;
        // Inside text inputs, only allow Mod shortcuts or Escape
        if (editable && !sc.mod && sc.key !== 'escape') continue;

        e.preventDefault();
        run(cmd.id, { event: e });
        return true;
      }
    }
    return false;
  }

  function attachKeyboard(win = typeof globalThis.window !== 'undefined' ? globalThis.window : null) {
    if (!win || installedKeyListener) return;
    installedKeyListener = true;
    win.addEventListener('keydown', handleKeyDown);
  }

  function closePalette() {
    if (!paletteBackdrop) return;
    paletteBackdrop.remove();
    paletteBackdrop = null;
    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus(); } catch {}
    }
    lastFocused = null;
  }

  function openPalette() {
    if (!doc) return;
    if (paletteBackdrop) {
      closePalette();
      return;
    }

    lastFocused = doc.activeElement;
    const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '');

    const backdrop = doc.createElement('div');
    backdrop.className = 'bq-backdrop bq-cmd-backdrop';
    backdrop.setAttribute('role', 'presentation');

    const modal = doc.createElement('div');
    modal.className = 'bq-modal bq-cmd-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', i18n.t('shell:menu.commands'));

    const searchWrap = doc.createElement('div');
    searchWrap.className = 'bq-cmd-search';

    const searchIcon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    searchIcon.setAttribute('class', 'bq-icon bq-muted');
    searchIcon.setAttribute('aria-hidden', 'true');
    const useEl = doc.createElementNS('http://www.w3.org/2000/svg', 'use');
    useEl.setAttribute('href', './ui/icons.svg#ico-search');
    searchIcon.appendChild(useEl);

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'bq-cmd-input';
    input.placeholder = i18n.t('shell:cmd.placeholder');
    input.setAttribute('aria-label', i18n.t('shell:cmd.placeholder'));
    input.autocomplete = 'off';
    input.spellcheck = false;

    const escKbd = doc.createElement('kbd');
    escKbd.className = 'bq-kbd';
    escKbd.textContent = 'Esc';

    searchWrap.append(searchIcon, input, escKbd);

    const listEl = doc.createElement('div');
    listEl.className = 'bq-cmd-list';
    listEl.setAttribute('role', 'listbox');

    const foot = doc.createElement('div');
    foot.className = 'bq-cmd-foot';
    foot.textContent = i18n.t('shell:cmd.hint');

    modal.append(searchWrap, listEl, foot);
    backdrop.appendChild(modal);

    const mountRoot = doc.getElementById('barq-modal') || doc.body;
    mountRoot.appendChild(backdrop);
    paletteBackdrop = backdrop;

    let activeIndex = 0;
    let currentMatches = [];

    function executeItem(cmd) {
      closePalette();
      if (typeof cmd.run === 'function') {
        cmd.run({ source: 'palette' });
        bus?.emit('command:run', { id: cmd.id });
      }
    }

    function renderList() {
      currentMatches = search(input.value).slice(0, 40);
      if (activeIndex >= currentMatches.length) activeIndex = Math.max(0, currentMatches.length - 1);
      listEl.replaceChildren();

      if (currentMatches.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'bq-cmd-empty';
        empty.textContent = i18n.t('shell:cmd.empty');
        listEl.appendChild(empty);
        return;
      }

      currentMatches.forEach((cmd, idx) => {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'bq-menu-item bq-cmd-item' + (idx === activeIndex ? ' is-active' : '');
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', idx === activeIndex ? 'true' : 'false');

        const main = doc.createElement('span');
        main.className = 'bq-menu-item-main';

        if (cmd.icon) {
          const ico = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
          ico.setAttribute('class', 'bq-icon bq-icon--sm');
          ico.setAttribute('aria-hidden', 'true');
          const u = doc.createElementNS('http://www.w3.org/2000/svg', 'use');
          u.setAttribute('href', `./ui/icons.svg#${cmd.icon}`);
          ico.appendChild(u);
          main.appendChild(ico);
        }

        const labelWrap = doc.createElement('span');
        labelWrap.className = 'bq-cmd-label-wrap';

        if (cmd.category) {
          const cat = doc.createElement('span');
          cat.className = 'bq-cmd-cat';
          cat.textContent = i18n.pick(cmd.category);
          labelWrap.appendChild(cat);
        }

        const title = doc.createElement('span');
        title.className = 'bq-cmd-title';
        title.textContent = i18n.pick(cmd.title);
        labelWrap.appendChild(title);

        main.appendChild(labelWrap);
        btn.appendChild(main);

        const keysSpec = Array.isArray(cmd.keys) ? cmd.keys[0] : cmd.keys;
        if (keysSpec) {
          const kbd = doc.createElement('kbd');
          kbd.className = 'bq-kbd';
          kbd.textContent = formatShortcut(keysSpec, isMac);
          btn.appendChild(kbd);
        }

        btn.addEventListener('mouseenter', () => {
          activeIndex = idx;
          updateActiveHighlight();
        });
        btn.addEventListener('click', () => executeItem(cmd));
        listEl.appendChild(btn);
      });
    }

    function updateActiveHighlight() {
      const items = listEl.querySelectorAll('.bq-cmd-item');
      items.forEach((el, i) => {
        const active = i === activeIndex;
        el.classList.toggle('is-active', active);
        el.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active) el.scrollIntoView({ block: 'nearest' });
      });
    }

    input.addEventListener('input', () => {
      activeIndex = 0;
      renderList();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentMatches.length > 0) {
          activeIndex = (activeIndex + 1) % currentMatches.length;
          updateActiveHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentMatches.length > 0) {
          activeIndex = (activeIndex - 1 + currentMatches.length) % currentMatches.length;
          updateActiveHighlight();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (currentMatches[activeIndex]) {
          executeItem(currentMatches[activeIndex]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePalette();
      }
    });

    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) closePalette();
    });

    renderList();
    setTimeout(() => input.focus(), 0);
  }

  return {
    register,
    unregister,
    get,
    list,
    search,
    run,
    addProvider,
    handleKeyDown,
    attachKeyboard,
    openPalette,
    closePalette,
  };
}

export const commands = createCommands();
