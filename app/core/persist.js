/**
 * BARQ Persistence, File I/O, Examples Gallery, SPICE Import & Share Links
 * IndexedDB autosave + recent documents, File System Access API + fallback,
 * ?example= / #share= boot restoration.
 */

import { bus as defaultBus } from './bus.js';
import { i18n as defaultI18n } from './i18n.js';

const DB_NAME = 'barq-db';
const DB_VERSION = 1;
const STORE_CURRENT = 'current';
const STORE_RECENTS = 'recents';
const AUTOSAVE_KEY = 'autosave';
const MAX_RECENTS = 12;
const LS_FALLBACK_CURRENT = 'barq.autosave';
const LS_FALLBACK_RECENTS = 'barq.recents';

/**
 * Fallback minimal .barq v1 document when model/doc.js isn't loaded.
 */
export function makeFallbackDoc(initial = {}) {
  const now = new Date().toISOString();
  return {
    format: 'barq',
    version: 1,
    meta: {
      title: initial.title || { ar: 'دارة جديدة', en: 'Untitled Circuit' },
      description: { ar: '', en: '' },
      author: '',
      created: now,
      modified: now,
      tags: [],
    },
    parts: Array.isArray(initial.parts) ? initial.parts : [],
    wires: Array.isArray(initial.wires) ? initial.wires : [],
    probes: Array.isArray(initial.probes) ? initial.probes : [],
    sim: { mode: 'realtime', speed: 1, ...(initial.sim || {}) },
    view: initial.view || { x: -24, y: -14, zoom: 1 },
  };
}

/**
 * Validate/normalize a parsed JSON object as a .barq document.
 */
export function coerceBarqDoc(raw, model) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.format && raw.format !== 'barq') return null;
  if (!Array.isArray(raw.parts) || !Array.isArray(raw.wires)) return null;
  if (typeof model?.normalizeDoc === 'function') {
    return model.normalizeDoc(raw);
  }
  const now = new Date().toISOString();
  return {
    format: 'barq',
    version: raw.version || 1,
    meta: {
      title: raw.meta?.title || { ar: 'دارة جديدة', en: 'Untitled Circuit' },
      description: raw.meta?.description || { ar: '', en: '' },
      author: raw.meta?.author || '',
      created: raw.meta?.created || now,
      modified: raw.meta?.modified || now,
      tags: Array.isArray(raw.meta?.tags) ? raw.meta.tags : [],
    },
    parts: raw.parts,
    wires: raw.wires,
    probes: Array.isArray(raw.probes) ? raw.probes : [],
    sim: raw.sim || { mode: 'realtime', speed: 1 },
    view: raw.view,
  };
}

export function createIdbBackend(idbFactory = globalThis.indexedDB, localStorageObj = globalThis.localStorage) {
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    if (!idbFactory || typeof idbFactory.open !== 'function') {
      return Promise.resolve(null);
    }
    dbPromise = new Promise((resolve) => {
      try {
        const req = idbFactory.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_CURRENT)) {
            db.createObjectStore(STORE_CURRENT, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_RECENTS)) {
            db.createObjectStore(STORE_RECENTS, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function txGet(storeName, key) {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function txGetAll(storeName) {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result ?? []);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function txPut(storeName, value) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function txClear(storeName) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function txDelete(storeName, key) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  return {
    async getCurrent() {
      const idbVal = await txGet(STORE_CURRENT, AUTOSAVE_KEY);
      if (idbVal) return idbVal;
      try {
        const raw = localStorageObj?.getItem?.(LS_FALLBACK_CURRENT);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },

    async setCurrent(record) {
      const ok = await txPut(STORE_CURRENT, { key: AUTOSAVE_KEY, ...record });
      if (!ok) {
        try {
          localStorageObj?.setItem?.(LS_FALLBACK_CURRENT, JSON.stringify({ key: AUTOSAVE_KEY, ...record }));
        } catch {}
      }
      return true;
    },

    async getRecents() {
      const idbList = await txGetAll(STORE_RECENTS);
      let list = idbList;
      if (!list) {
        try {
          const raw = localStorageObj?.getItem?.(LS_FALLBACK_RECENTS);
          list = raw ? JSON.parse(raw) : [];
        } catch {
          list = [];
        }
      }
      return [...list].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    },

    async putRecent(record) {
      const ok = await txPut(STORE_RECENTS, record);
      if (ok) {
        const all = await this.getRecents();
        if (all.length > MAX_RECENTS) {
          for (const extra of all.slice(MAX_RECENTS)) {
            await txDelete(STORE_RECENTS, extra.id);
          }
        }
        return true;
      }
      try {
        const all = (await this.getRecents()).filter((r) => r.id !== record.id);
        all.unshift(record);
        localStorageObj?.setItem?.(LS_FALLBACK_RECENTS, JSON.stringify(all.slice(0, MAX_RECENTS)));
        return true;
      } catch {
        return false;
      }
    },

    async clearRecents() {
      await txClear(STORE_RECENTS);
      try {
        localStorageObj?.removeItem?.(LS_FALLBACK_RECENTS);
      } catch {}
    },
  };
}

function docSlug(doc, i18n) {
  const title = i18n.pick(doc?.meta?.title) || 'circuit';
  const clean = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'barq-circuit';
}

function docStableId(doc) {
  const created = doc?.meta?.created || '';
  const en = doc?.meta?.title?.en || '';
  const ar = doc?.meta?.title?.ar || '';
  return `${created}|${en}|${ar}` || 'default';
}

/**
 * Create persistence controller.
 */
export function createPersist(opts = {}) {
  const bus = opts.bus ?? defaultBus;
  const i18n = opts.i18n ?? defaultI18n;
  const backend = opts.backend ?? createIdbBackend();
  const doc = 'doc' in opts
    ? opts.doc
    : (typeof globalThis.document !== 'undefined' ? globalThis.document : null);
  const win = 'win' in opts
    ? opts.win
    : (typeof globalThis.window !== 'undefined' ? globalThis.window : null);
  const fetchFn = opts.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  let saveTimer = null;
  let activeFileHandle = null;
  let examplesCache = null;

  async function saveAutosave(circuitDoc, meta = {}) {
    if (!circuitDoc) return false;
    const savedAt = Date.now();
    const record = {
      id: meta.id || docStableId(circuitDoc),
      title: circuitDoc.meta?.title || { ar: 'دارة جديدة', en: 'Untitled Circuit' },
      partCount: circuitDoc.parts?.length ?? 0,
      wireCount: circuitDoc.wires?.length ?? 0,
      savedAt,
      doc: circuitDoc,
    };
    await backend.setCurrent(record);
    if ((circuitDoc.parts?.length ?? 0) > 0 || (circuitDoc.wires?.length ?? 0) > 0) {
      await backend.putRecent(record);
    }
    return true;
  }

  function scheduleAutosave(circuitDoc, settings, delayMs = 500) {
    if (settings && !settings.get('autosave')) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveAutosave(circuitDoc).catch(() => {});
    }, delayMs);
  }

  async function loadAutosave() {
    const rec = await backend.getCurrent();
    return rec?.doc ?? null;
  }

  async function listRecents() {
    return backend.getRecents();
  }

  async function clearRecents() {
    return backend.clearRecents();
  }

  async function saveBarqFile(circuitDoc, { saveAs = false } = {}) {
    const json = JSON.stringify(circuitDoc, null, 2);
    const filename = `${docSlug(circuitDoc, i18n)}.barq`;

    if (win && typeof win.showSaveFilePicker === 'function') {
      try {
        let handle = !saveAs ? activeFileHandle : null;
        if (!handle) {
          handle = await win.showSaveFilePicker({
            suggestedName: filename,
            types: [
              {
                description: 'BARQ Circuit (.barq)',
                accept: { 'application/json': ['.barq', '.json'] },
              },
            ],
          });
          activeFileHandle = handle;
        }
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
        await saveAutosave(circuitDoc);
        bus?.emit('ui:toast', { kind: 'ok', text: i18n.t('shell:toast.saved') });
        return true;
      } catch (err) {
        if (err?.name === 'AbortError') return false;
      }
    }

    // Fallback: Blob download
    if (!doc) return false;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = filename;
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    await saveAutosave(circuitDoc);
    bus?.emit('ui:toast', { kind: 'ok', text: i18n.t('shell:toast.saved') });
    return true;
  }

  async function openBarqFile(app) {
    let text = null;
    if (win && typeof win.showOpenFilePicker === 'function') {
      try {
        const [handle] = await win.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'BARQ Circuit (.barq)',
              accept: { 'application/json': ['.barq', '.json'] },
            },
          ],
        });
        if (!handle) return false;
        activeFileHandle = handle;
        const file = await handle.getFile();
        text = await file.text();
      } catch (err) {
        if (err?.name === 'AbortError') return false;
      }
    }

    if (text === null) {
      if (!doc) return false;
      text = await new Promise((resolve) => {
        const input = doc.createElement('input');
        input.type = 'file';
        input.accept = '.barq,.json,application/json';
        input.addEventListener('change', async () => {
          const file = input.files?.[0];
          resolve(file ? await file.text() : null);
        });
        input.click();
      });
    }

    if (!text) return false;
    try {
      const parsed = JSON.parse(text);
      const valid = coerceBarqDoc(parsed, app?.model);
      if (!valid) {
        bus?.emit('ui:toast', { kind: 'error', text: i18n.t('shell:toast.invalidFile') });
        return false;
      }
      app?.loadDocument?.(valid, { reason: 'file' });
      return true;
    } catch {
      bus?.emit('ui:toast', { kind: 'error', text: i18n.t('shell:toast.invalidFile') });
      return false;
    }
  }

  async function fetchExamplesIndex() {
    if (examplesCache) return examplesCache;
    if (!fetchFn) return [];
    try {
      const res = await fetchFn('./examples/index.json');
      if (!res.ok) return [];
      const data = await res.json();
      const list = Array.isArray(data) ? data : (Array.isArray(data?.examples) ? data.examples : []);
      examplesCache = list;
      return list;
    } catch {
      return [];
    }
  }

  async function fetchExample(slug) {
    if (!fetchFn || !slug) return null;
    try {
      const safe = encodeURIComponent(String(slug).replace(/\.barq$/, ''));
      const res = await fetchFn(`./examples/${safe}.barq`);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async function loadShareMod(app) {
    if (typeof app?.model?.encodeShare === 'function' && typeof app?.model?.decodeShare === 'function') {
      return app.model;
    }
    try {
      const mod = await import('../model/share.js');
      if (mod?.encodeShare && mod?.decodeShare) return mod;
    } catch {}
    return null;
  }

  async function loadSpiceMod(app) {
    if (typeof app?.model?.importSpice === 'function') {
      return app.model;
    }
    try {
      const mod = await import('../model/spice.js');
      if (typeof mod?.importSpice === 'function') return mod;
    } catch {}
    return null;
  }

  async function readShareFromUrl(app, urlStr) {
    const loc = urlStr || win?.location?.href;
    if (!loc) return null;
    try {
      const u = new URL(loc, 'http://localhost');
      const hash = u.hash || '';
      let token = u.searchParams.get('share') || u.searchParams.get('c');
      if (!token && hash) {
        const hp = new URLSearchParams(hash.replace(/^#/, ''));
        token = hp.get('share') || hp.get('c');
      }
      if (!token) return null;
      const shareMod = await loadShareMod(app);
      if (!shareMod) return null;
      const decoded = shareMod.decodeShare(token);
      return coerceBarqDoc(decoded, app?.model);
    } catch {
      return null;
    }
  }

  async function restoreOnStart(app, params) {
    const slug = params?.get?.('example');
    if (slug) {
      const exDoc = coerceBarqDoc(await fetchExample(slug), app?.model);
      if (exDoc) return { doc: exDoc, source: 'example', slug };
    }

    const sharedDoc = await readShareFromUrl(app);
    if (sharedDoc) return { doc: sharedDoc, source: 'share' };

    const saved = coerceBarqDoc(await loadAutosave(), app?.model);
    if (saved) return { doc: saved, source: 'autosave' };

    // Try loading curated starter example (prefer rc-lowpass) as a welcoming first-run circuit
    const index = await fetchExamplesIndex();
    const starterEntry = index.find((item) => item?.slug === 'rc-lowpass') || index[0];
    if (starterEntry?.slug) {
      const firstDoc = coerceBarqDoc(await fetchExample(starterEntry.slug), app?.model);
      if (firstDoc) return { doc: firstDoc, source: 'starter', slug: starterEntry.slug };
    }

    const fallback = typeof app?.model?.createDoc === 'function'
      ? app.model.createDoc()
      : makeFallbackDoc();
    return { doc: fallback, source: 'empty' };
  }

  function closeAnyModal(cls) {
    if (!doc) return;
    doc.querySelector(`.${cls}`)?.remove();
  }

  function createModalShell(cls, titleText, wide = false) {
    closeAnyModal(cls);
    const host = doc.getElementById('barq-modal') || doc.body;
    const backdrop = doc.createElement('div');
    backdrop.className = `bq-backdrop ${cls}`;

    const modal = doc.createElement('div');
    modal.className = 'bq-modal' + (wide ? ' bq-modal--lg' : '');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', titleText);

    const head = doc.createElement('div');
    head.className = 'bq-modal-head';
    const title = doc.createElement('h2');
    title.className = 'bq-modal-title';
    title.textContent = titleText;
    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bq-icon-btn';
    closeBtn.setAttribute('aria-label', i18n.t('shell:panel.close'));
    closeBtn.innerHTML = `<svg class="bq-icon" aria-hidden="true"><use href="./ui/icons.svg#ico-close"></use></svg>`;
    head.append(title, closeBtn);

    const body = doc.createElement('div');
    body.className = 'bq-modal-body';

    const close = () => {
      backdrop.remove();
      doc.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) close();
    });
    doc.addEventListener('keydown', onKey);

    modal.append(head, body);
    backdrop.appendChild(modal);
    host.appendChild(backdrop);
    setTimeout(() => closeBtn.focus(), 0);
    return { backdrop, modal, body, close };
  }

  function renderExamplePreviewSvg(item) {
    const cat = (item.category || 'analog').toLowerCase();
    // Minimal engraved astrolabe schematic motif tailored per circuit category
    if (cat === 'digital' || cat === 'logic') {
      return `<svg viewBox="0 0 120 56" class="bq-ex-svg" aria-hidden="true">
        <path d="M12 18 H34 M12 38 H34 M34 10 V46 H54 A18 18 0 0 0 54 10 Z M72 28 H108" fill="none" stroke="currentColor" stroke-width="1.5"/>
        <circle cx="88" cy="28" r="3" fill="var(--sky-0)" stroke="var(--v-teal)" stroke-width="1.5"/>
        <circle cx="12" cy="18" r="2.2" fill="currentColor"/><circle cx="12" cy="38" r="2.2" fill="currentColor"/>
      </svg>`;
    }
    if (cat === 'mixed') {
      return `<svg viewBox="0 0 120 56" class="bq-ex-svg" aria-hidden="true">
        <path d="M10 38 Q22 14 34 38 T58 38" fill="none" stroke="var(--v-gold)" stroke-width="1.5"/>
        <path d="M66 38 V18 H82 V38 H98 V18 H110" fill="none" stroke="var(--v-teal)" stroke-width="1.5"/>
        <line x1="62" y1="10" x2="62" y2="46" stroke="var(--line-brass)" stroke-dasharray="3 3"/>
      </svg>`;
    }
    return `<svg viewBox="0 0 120 56" class="bq-ex-svg" aria-hidden="true">
      <path d="M10 28 H32 L38 18 L46 38 L54 18 L62 38 L68 28 H82 M82 14 V42 M90 14 V42 M90 28 H110" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
      <circle cx="10" cy="28" r="2.5" fill="var(--v-pos)"/><circle cx="110" cy="28" r="2.5" fill="var(--v-teal)"/>
    </svg>`;
  }

  async function openExamplesModal(app) {
    if (!doc) return;
    const { modal, body, close } = createModalShell(
      'bq-examples-backdrop',
      i18n.t('shell:examples.title'),
      true,
    );

    const sub = doc.createElement('p');
    sub.className = 'bq-muted bq-ex-sub';
    sub.textContent = i18n.t('shell:examples.subtitle');

    const toolbar = doc.createElement('div');
    toolbar.className = 'bq-ex-toolbar';

    const searchInput = doc.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'bq-input bq-ex-search';
    searchInput.placeholder = i18n.t('shell:examples.search');

    const cats = ['all', 'analog', 'digital', 'mixed'];
    let activeCat = 'all';
    const seg = doc.createElement('div');
    seg.className = 'bq-seg';
    const catBtns = cats.map((cat) => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'bq-seg-btn' + (cat === activeCat ? ' is-active' : '');
      btn.textContent = i18n.t(`shell:examples.${cat}`);
      btn.addEventListener('click', () => {
        activeCat = cat;
        catBtns.forEach((b, i) => b.classList.toggle('is-active', cats[i] === activeCat));
        renderGrid();
      });
      seg.appendChild(btn);
      return btn;
    });

    toolbar.append(searchInput, seg);

    const grid = doc.createElement('div');
    grid.className = 'bq-ex-grid';
    body.append(sub, toolbar, grid);

    const items = await fetchExamplesIndex();

    function renderGrid() {
      grid.replaceChildren();
      if (!items.length) {
        const empty = doc.createElement('div');
        empty.className = 'bq-empty';
        empty.innerHTML = `<div class="bq-empty-figure" aria-hidden="true"><svg class="bq-icon bq-icon--lg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M13 6 L8.5 13 H12 L11 18 L15.5 11 H12 Z"/></svg></div>
          <div class="bq-empty-title">${i18n.t('shell:examples.unavailable')}</div>`;
        grid.appendChild(empty);
        return;
      }

      const q = searchInput.value.trim().toLowerCase();
      const filtered = items.filter((item) => {
        const itemCat = (item.category || 'analog').toLowerCase();
        if (activeCat !== 'all' && itemCat !== activeCat) return false;
        if (!q) return true;
        const hay = `${item.slug || ''} ${item.title?.ar || ''} ${item.title?.en || ''} ${item.description?.ar || ''} ${item.description?.en || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });

      if (!filtered.length) {
        const empty = doc.createElement('div');
        empty.className = 'bq-empty';
        empty.innerHTML = `<div class="bq-empty-title">${i18n.t('shell:examples.empty')}</div>`;
        grid.appendChild(empty);
        return;
      }

      for (const item of filtered) {
        const card = doc.createElement('button');
        card.type = 'button';
        card.className = 'bq-card bq-card--interactive bq-ex-card';

        const preview = doc.createElement('div');
        preview.className = 'bq-ex-preview';
        preview.innerHTML = renderExamplePreviewSvg(item);

        const metaRow = doc.createElement('div');
        metaRow.className = 'bq-ex-meta';
        const catBadge = doc.createElement('span');
        catBadge.className = 'bq-badge bq-badge--brass';
        const catKey = ['analog', 'digital', 'mixed'].includes((item.category || '').toLowerCase())
          ? item.category.toLowerCase()
          : 'analog';
        catBadge.textContent = i18n.t(`shell:examples.${catKey}`);
        metaRow.appendChild(catBadge);

        if (typeof item.parts === 'number') {
          const countBadge = doc.createElement('span');
          countBadge.className = 'bq-badge bq-mono';
          countBadge.textContent = i18n.t('shell:examples.partsCount', { n: item.parts });
          metaRow.appendChild(countBadge);
        }

        const titleEl = doc.createElement('div');
        titleEl.className = 'bq-ex-title';
        titleEl.textContent = i18n.pick(item.title) || item.slug;

        const descEl = doc.createElement('div');
        descEl.className = 'bq-ex-desc';
        descEl.textContent = i18n.pick(item.description) || '';

        card.append(preview, metaRow, titleEl, descEl);
        card.addEventListener('click', async () => {
          const exDoc = coerceBarqDoc(await fetchExample(item.slug), app?.model);
          if (exDoc) {
            close();
            app?.loadDocument?.(exDoc, { reason: 'example' });
          } else {
            bus?.emit('ui:toast', { kind: 'error', text: i18n.t('shell:examples.unavailable') });
          }
        });
        grid.appendChild(card);
      }
    }

    searchInput.addEventListener('input', renderGrid);
    renderGrid();
    setTimeout(() => searchInput.focus(), 0);
  }

  async function openRecentsModal(app) {
    if (!doc) return;
    const { modal, body, close } = createModalShell(
      'bq-recents-backdrop',
      i18n.t('shell:recents.title'),
      false,
    );

    const list = doc.createElement('div');
    list.className = 'bq-recents-list';
    body.appendChild(list);

    const foot = doc.createElement('div');
    foot.className = 'bq-modal-foot';
    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'bq-btn bq-btn--ghost';
    clearBtn.textContent = i18n.t('shell:recents.clear');
    clearBtn.addEventListener('click', async () => {
      await clearRecents();
      render();
    });
    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bq-btn bq-btn--primary';
    closeBtn.textContent = i18n.t('shell:help.close');
    closeBtn.addEventListener('click', close);
    foot.append(clearBtn, closeBtn);
    modal.appendChild(foot);

    async function render() {
      list.replaceChildren();
      const recents = await listRecents();
      if (!recents.length) {
        const empty = doc.createElement('div');
        empty.className = 'bq-empty';
        empty.innerHTML = `<div class="bq-empty-desc">${i18n.t('shell:recents.empty')}</div>`;
        list.appendChild(empty);
        clearBtn.disabled = true;
        return;
      }
      clearBtn.disabled = false;
      for (const rec of recents) {
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = 'bq-card bq-card--interactive bq-recent-row';
        const info = doc.createElement('div');
        info.className = 'bq-recent-info';
        const t = doc.createElement('div');
        t.className = 'bq-recent-title';
        t.textContent = i18n.pick(rec.title) || i18n.t('shell:doc.untitled');
        const sub = doc.createElement('div');
        sub.className = 'bq-recent-sub bq-mono';
        const timeStr = rec.savedAt ? new Date(rec.savedAt).toLocaleString(i18n.lang === 'ar' ? 'ar-IQ' : 'en-US') : '';
        sub.textContent = `${rec.partCount || 0}P · ${rec.wireCount || 0}W · ${timeStr}`;
        info.append(t, sub);

        const openLbl = doc.createElement('span');
        openLbl.className = 'bq-badge bq-badge--brass';
        openLbl.textContent = i18n.t('shell:recents.open');

        row.append(info, openLbl);
        row.addEventListener('click', () => {
          const valid = coerceBarqDoc(rec.doc, app?.model);
          if (valid) {
            close();
            app?.loadDocument?.(valid, { reason: 'recent' });
          }
        });
        list.appendChild(row);
      }
    }
    render();
  }

  async function openSpiceModal(app) {
    if (!doc) return;
    const { modal, body, close } = createModalShell(
      'bq-spice-backdrop',
      i18n.t('shell:spice.title'),
      false,
    );

    const desc = doc.createElement('p');
    desc.className = 'bq-muted';
    desc.style.marginBottom = '12px';
    desc.textContent = i18n.t('shell:spice.desc');

    const area = doc.createElement('textarea');
    area.className = 'bq-input bq-mono bq-spice-area';
    area.rows = 10;
    area.dir = 'ltr';
    area.placeholder = i18n.t('shell:spice.placeholder');

    const errBox = doc.createElement('div');
    errBox.className = 'bq-spice-err';
    errBox.hidden = true;

    body.append(desc, area, errBox);

    const foot = doc.createElement('div');
    foot.className = 'bq-modal-foot';

    const fileBtn = doc.createElement('button');
    fileBtn.type = 'button';
    fileBtn.className = 'bq-btn bq-btn--ghost';
    fileBtn.textContent = i18n.t('shell:spice.pickFile');
    fileBtn.addEventListener('click', () => {
      const inp = doc.createElement('input');
      inp.type = 'file';
      inp.accept = '.cir,.sp,.spice,.net,.txt';
      inp.addEventListener('change', async () => {
        const f = inp.files?.[0];
        if (f) area.value = await f.text();
      });
      inp.click();
    });

    const importBtn = doc.createElement('button');
    importBtn.type = 'button';
    importBtn.className = 'bq-btn bq-btn--primary';
    importBtn.textContent = i18n.t('shell:spice.import');
    importBtn.addEventListener('click', async () => {
      errBox.hidden = true;
      const spiceMod = await loadSpiceMod(app);
      if (!spiceMod) {
        errBox.textContent = i18n.t('shell:spice.unavailable');
        errBox.hidden = false;
        return;
      }
      try {
        const res = spiceMod.importSpice(area.value);
        const nextDoc = coerceBarqDoc(res?.doc || res, app?.model);
        if (!nextDoc) throw new Error(i18n.t('shell:spice.error'));
        close();
        app?.loadDocument?.(nextDoc, { reason: 'spice' });
      } catch (err) {
        errBox.textContent = err?.message || i18n.t('shell:spice.error');
        errBox.hidden = false;
      }
    });

    foot.append(fileBtn, importBtn);
    modal.appendChild(foot);
    setTimeout(() => area.focus(), 0);
  }

  async function openShareModal(app) {
    if (!doc) return;
    const { modal, body, close } = createModalShell(
      'bq-share-backdrop',
      i18n.t('shell:share.title'),
      false,
    );

    const desc = doc.createElement('p');
    desc.className = 'bq-muted';
    desc.style.marginBottom = '12px';
    desc.textContent = i18n.t('shell:share.desc');

    const urlBox = doc.createElement('input');
    urlBox.type = 'text';
    urlBox.readOnly = true;
    urlBox.dir = 'ltr';
    urlBox.className = 'bq-input bq-mono';

    const status = doc.createElement('div');
    status.className = 'bq-muted';
    status.style.marginTop = '8px';
    status.style.fontSize = '12px';

    body.append(desc, urlBox);

    const shareMod = await loadShareMod(app);
    const currentDoc = app?.history?.doc;
    if (!shareMod || !currentDoc) {
      urlBox.value = win?.location?.href || '';
      status.textContent = i18n.t('shell:share.unavailable');
      body.appendChild(status);
    } else {
      try {
        const token = shareMod.encodeShare(currentDoc);
        const u = new URL(win?.location?.href || 'http://localhost/app/');
        u.searchParams.delete('example');
        u.searchParams.delete('share');
        u.hash = `share=${token}`;
        urlBox.value = u.toString();
      } catch (err) {
        status.textContent = err?.message || i18n.t('shell:share.unavailable');
        body.appendChild(status);
      }
    }

    const foot = doc.createElement('div');
    foot.className = 'bq-modal-foot';
    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'bq-btn bq-btn--primary';
    copyBtn.textContent = i18n.t('shell:share.copy');
    copyBtn.addEventListener('click', async () => {
      urlBox.select();
      try {
        await win?.navigator?.clipboard?.writeText?.(urlBox.value);
      } catch {
        doc.execCommand?.('copy');
      }
      bus?.emit('ui:toast', { kind: 'ok', text: i18n.t('shell:share.copied') });
      close();
    });
    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bq-btn bq-btn--ghost';
    closeBtn.textContent = i18n.t('shell:help.close');
    closeBtn.addEventListener('click', close);
    foot.append(closeBtn, copyBtn);
    modal.appendChild(foot);
    setTimeout(() => urlBox.select(), 0);
  }

  return {
    saveAutosave,
    scheduleAutosave,
    loadAutosave,
    listRecents,
    clearRecents,
    saveBarqFile,
    openBarqFile,
    fetchExamplesIndex,
    fetchExample,
    readShareFromUrl,
    restoreOnStart,
    openExamplesModal,
    openRecentsModal,
    openSpiceModal,
    openShareModal,
  };
}

export const persist = createPersist();
