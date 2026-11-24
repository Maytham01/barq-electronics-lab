/**
 * BARQ User Settings & Settings Modal
 * Persists preferences in localStorage and synchronizes with store & i18n.
 */

import { bus as defaultBus } from './bus.js';
import { store as defaultStore } from './store.js';
import { i18n as defaultI18n } from './i18n.js';

const STORAGE_KEY = 'barq.settings';

export function defaultSettings() {
  return {
    symbols: 'iec',
    gridSnap: true,
    showGrid: true,
    flowComets: true,
    autosave: true,
    motion: 'auto', // 'auto' | 'full' | 'reduce'
  };
}

function safeRead(storage) {
  try {
    const raw = storage?.getItem?.(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function safeWrite(storage, data) {
  try {
    storage?.setItem?.(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Create a settings manager.
 * @param {{ bus?: any, store?: any, i18n?: any, storage?: Storage | null, doc?: Document | null }} [opts]
 */
export function createSettings(opts = {}) {
  const bus = opts.bus ?? defaultBus;
  const store = opts.store ?? defaultStore;
  const i18n = opts.i18n ?? defaultI18n;
  const storage = 'storage' in opts
    ? opts.storage
    : (typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null);
  const doc = 'doc' in opts
    ? opts.doc
    : (typeof globalThis.document !== 'undefined' ? globalThis.document : null);

  let state = {
    ...defaultSettings(),
    ...safeRead(storage),
  };

  /** @type {Set<(s: any) => void>} */
  const listeners = new Set();

  function applyToEnv(next) {
    if (store && next.symbols && store.get('symbols') !== next.symbols) {
      store.set('symbols', next.symbols);
    }
    if (doc?.documentElement) {
      doc.documentElement.dataset.motion = next.motion || 'auto';
      doc.documentElement.dataset.grid = next.showGrid ? '1' : '0';
      doc.documentElement.dataset.flow = next.flowComets ? '1' : '0';
    }
  }

  applyToEnv(state);

  // Keep symbols in sync if changed via topbar or store
  store?.sub('symbols', (sym) => {
    if (sym && sym !== state.symbols) {
      set('symbols', sym);
    }
  });

  function get(key) {
    return key ? state[key] : { ...state };
  }

  function set(key, value) {
    if (state[key] === value) return state[key];
    state = { ...state, [key]: value };
    safeWrite(storage, state);
    applyToEnv(state);
    for (const fn of [...listeners]) {
      try { fn({ ...state }, key, value); } catch {}
    }
    bus?.emit('settings:changed', { key, value, settings: { ...state } });
    return value;
  }

  function reset() {
    state = defaultSettings();
    safeWrite(storage, state);
    applyToEnv(state);
    for (const fn of [...listeners]) {
      try { fn({ ...state }, '*', null); } catch {}
    }
    bus?.emit('settings:changed', { key: '*', value: null, settings: { ...state } });
    return { ...state };
  }

  function on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function openModal(app) {
    if (!doc) return;
    const modalHost = doc.getElementById('barq-modal') || doc.body;
    const existing = modalHost.querySelector('.bq-settings-backdrop');
    if (existing) existing.remove();

    const backdrop = doc.createElement('div');
    backdrop.className = 'bq-backdrop bq-settings-backdrop';

    const modal = doc.createElement('div');
    modal.className = 'bq-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', i18n.t('shell:settings.title'));

    const head = doc.createElement('div');
    head.className = 'bq-modal-head';
    const title = doc.createElement('h2');
    title.className = 'bq-modal-title';
    title.textContent = i18n.t('shell:settings.title');
    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bq-icon-btn';
    closeBtn.setAttribute('aria-label', i18n.t('shell:panel.close'));
    closeBtn.innerHTML = `<svg class="bq-icon" aria-hidden="true"><use href="./ui/icons.svg#ico-close"></use></svg>`;
    head.append(title, closeBtn);

    const body = doc.createElement('div');
    body.className = 'bq-modal-body bq-settings-body';

    function close() {
      backdrop.remove();
      doc.removeEventListener('keydown', onEsc);
    }
    function onEsc(e) {
      if (e.key === 'Escape') close();
    }
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) close();
    });
    doc.addEventListener('keydown', onEsc);

    function makeSection(labelText) {
      const sec = doc.createElement('section');
      sec.className = 'bq-settings-section';
      const h = doc.createElement('div');
      h.className = 'bq-label bq-settings-heading';
      h.textContent = labelText;
      sec.appendChild(h);
      return sec;
    }

    function makeSegRow(labelText, options, currentVal, onChange) {
      const row = doc.createElement('div');
      row.className = 'bq-settings-row';
      const lbl = doc.createElement('span');
      lbl.className = 'bq-settings-label';
      lbl.textContent = labelText;

      const seg = doc.createElement('div');
      seg.className = 'bq-seg';
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', labelText);

      const btns = [];
      for (const opt of options) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'bq-seg-btn' + (opt.value === currentVal ? ' is-active' : '');
        b.textContent = opt.label;
        b.setAttribute('aria-pressed', opt.value === currentVal ? 'true' : 'false');
        b.addEventListener('click', () => {
          onChange(opt.value);
          btns.forEach((other, idx) => {
            const active = options[idx].value === opt.value;
            other.classList.toggle('is-active', active);
            other.setAttribute('aria-pressed', active ? 'true' : 'false');
          });
        });
        btns.push(b);
        seg.appendChild(b);
      }
      row.append(lbl, seg);
      return row;
    }

    function makeToggleRow(labelText, checked, onChange) {
      const row = doc.createElement('label');
      row.className = 'bq-settings-row bq-settings-row--toggle';
      const lbl = doc.createElement('span');
      lbl.className = 'bq-settings-label';
      lbl.textContent = labelText;

      const input = doc.createElement('input');
      input.type = 'checkbox';
      input.className = 'bq-switch';
      input.checked = Boolean(checked);
      input.addEventListener('change', () => onChange(input.checked));

      row.append(lbl, input);
      return row;
    }

    const secApp = makeSection(i18n.t('shell:settings.appearance'));
    secApp.append(
      makeSegRow(
        i18n.t('shell:settings.language'),
        [
          { value: 'ar', label: 'العربية' },
          { value: 'en', label: 'English' },
        ],
        i18n.lang,
        (val) => {
          i18n.set(val);
          // Re-render modal in new language smoothly
          close();
          openModal(app);
        },
      ),
      makeSegRow(
        i18n.t('shell:settings.theme'),
        [
          { value: 'night', label: i18n.t('shell:settings.night') },
          { value: 'day', label: i18n.t('shell:settings.day') },
        ],
        store.get('theme'),
        (val) => app?.setTheme?.(val),
      ),
      makeSegRow(
        i18n.t('shell:settings.symbols'),
        [
          { value: 'iec', label: 'IEC' },
          { value: 'ansi', label: 'ANSI' },
        ],
        state.symbols,
        (val) => set('symbols', val),
      ),
    );

    const secCanvas = makeSection(i18n.t('shell:settings.canvas'));
    secCanvas.append(
      makeToggleRow(i18n.t('shell:settings.grid'), state.showGrid, (v) => set('showGrid', v)),
      makeToggleRow(i18n.t('shell:settings.snap'), state.gridSnap, (v) => set('gridSnap', v)),
      makeToggleRow(i18n.t('shell:settings.flow'), state.flowComets, (v) => set('flowComets', v)),
      makeToggleRow(i18n.t('shell:settings.autosave'), state.autosave, (v) => set('autosave', v)),
      makeSegRow(
        i18n.t('shell:settings.motion'),
        [
          { value: 'auto', label: i18n.t('shell:settings.motionAuto') },
          { value: 'full', label: i18n.t('shell:settings.motionFull') },
          { value: 'reduce', label: i18n.t('shell:settings.motionReduce') },
        ],
        state.motion,
        (val) => set('motion', val),
      ),
    );

    body.append(secApp, secCanvas);

    const foot = doc.createElement('div');
    foot.className = 'bq-modal-foot bq-settings-foot';

    const tourBtn = doc.createElement('button');
    tourBtn.type = 'button';
    tourBtn.className = 'bq-btn bq-btn--ghost';
    tourBtn.textContent = i18n.t('shell:settings.replayTour');
    tourBtn.addEventListener('click', () => {
      close();
      app?.onboarding?.start(true);
    });

    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'bq-btn bq-btn--ghost';
    resetBtn.textContent = i18n.t('shell:settings.resetDefaults');
    resetBtn.addEventListener('click', () => {
      reset();
      close();
      openModal(app);
    });

    const doneBtn = doc.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'bq-btn bq-btn--primary';
    doneBtn.textContent = i18n.t('shell:help.close');
    doneBtn.addEventListener('click', close);

    foot.append(tourBtn, resetBtn, doneBtn);
    modal.append(head, body, foot);
    backdrop.appendChild(modal);
    modalHost.appendChild(backdrop);
    setTimeout(() => closeBtn.focus(), 0);
  }

  return { get, set, reset, on, openModal };
}

export const settings = createSettings();
