/**
 * BARQ Schematic Parts Palette (`#barq-palette`).
 * Bilingual Arabic/English/SPICE search, engraved glyph tiles (IEC/ANSI),
 * recent parts shelf, drag-to-place, keyboard navigation, and quick tools.
 */

import { getCatalog } from './adapter.js';
import { initEditorI18n } from './strings.js';
import { renderPaletteGlyph, resolveCanvasColors } from './symbols/index.js';

const RECENT_STORAGE_KEY = 'barq.recentParts';

export const PART_SHORTCUTS = Object.freeze({
  R: 'R',
  C: 'C',
  L: '⇧L',
  VDC: '⇧V',
  BAT: 'B',
  IDC: 'I',
  GND: 'G',
  D: 'D',
  NPN: 'N',
  NMOS: 'Q',
  OPAMP: 'O',
  SW: 'S',
  POT: 'P',
  LABEL: '⇧T',
  AMMETER: 'A',
});

/**
 * Normalize Arabic and Latin text for forgiving bilingual search.
 */
export function normalizeSearch(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .trim();
}

/**
 * Filter and rank catalog entries by bilingual name, type, prefix, or category.
 */
export function filterCatalogParts(entries, query) {
  const q = normalizeSearch(query);
  if (!q) return entries;

  const scored = [];
  for (const def of entries) {
    const tNorm = normalizeSearch(def.type);
    const pNorm = normalizeSearch(def.prefix);
    const enNorm = normalizeSearch(def.name?.en);
    const arNorm = normalizeSearch(def.name?.ar);
    const catNorm = normalizeSearch(def.category);

    let score = -1;
    if (tNorm === q || pNorm === q) score = 1000;
    else if (tNorm.startsWith(q) || pNorm.startsWith(q)) score = 850;
    else if (enNorm.startsWith(q) || arNorm.startsWith(q)) score = 750;
    else if (enNorm.includes(q) || arNorm.includes(q)) score = 600;
    else if (tNorm.includes(q) || catNorm.includes(q)) score = 450;

    if (score >= 0) scored.push({ def, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.def);
}

function readRecents() {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.slice(0, 6) : ['R', 'C', 'VDC', 'GND', 'LED', 'OPAMP'];
  } catch {
    return ['R', 'C', 'VDC', 'GND', 'LED', 'OPAMP'];
  }
}

function writeRecents(list) {
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, 6)));
  } catch {}
}

function createIconEl(name) {
  const iconsUrl = new URL('../ui/icons.svg', import.meta.url).href;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'bq-icon bq-icon--sm');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `${iconsUrl}#ico-${name}`);
  svg.appendChild(use);
  return svg;
}

const mountedMap = new WeakMap();

export function mount(el, app = {}) {
  if (!el) return {};
  if (mountedMap.has(el)) return mountedMap.get(el);

  const catalog = getCatalog(app);
  const i18n = initEditorI18n(app);
  const store = app.store;
  const bus = app.bus;

  let activeCategory = 'all';
  let searchQuery = '';
  let recents = readRecents();

  const root = document.createElement('div');
  root.className = 'barq-palette-root';

  // Header: quick tools + search + category chips
  const head = document.createElement('div');
  head.className = 'barq-palette-head';

  // Quick editor tools row
  const toolStrip = document.createElement('div');
  toolStrip.className = 'barq-toolstrip';
  toolStrip.setAttribute('role', 'toolbar');

  const mkToolBtn = (id, icoName, titleKey, onClick, shortcut = '') => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'barq-toolbtn';
    btn.dataset.toolAction = id;
    btn.appendChild(createIconEl(icoName));
    if (shortcut) btn.dataset.shortcut = shortcut;
    btn.addEventListener('click', onClick);
    toolStrip.appendChild(btn);
    return btn;
  };

  const btnSelect = mkToolBtn('select', 'select', 'tool.select', () => store?.set?.('tool', 'select'), 'V');
  const btnWire   = mkToolBtn('wire', 'wire', 'tool.wire', () => store?.set?.('tool', 'wire'), 'W');
  const btnPan    = mkToolBtn('pan', 'pan', 'tool.pan', () => store?.set?.('tool', 'pan'), 'H');
  const btnRot    = mkToolBtn('rotate', 'rotate', 'action.rotate', () => app.editor?.rotateSelection?.(), 'R');
  const btnMir    = mkToolBtn('mirror', 'mirror', 'action.mirror', () => app.editor?.mirrorSelection?.(), 'X');
  const btnFit    = mkToolBtn('fit', 'zoom-fit', 'action.fit', () => app.editor?.fit?.({ animate: true }), 'F');
  const btnUndo   = mkToolBtn('undo', 'undo', 'action.undo', () => app.history?.undo?.());
  const btnRedo   = mkToolBtn('redo', 'redo', 'action.redo', () => app.history?.redo?.());

  // Search box
  const searchWrap = document.createElement('div');
  searchWrap.className = 'bq-search';
  const searchIcon = createIconEl('search');
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'bq-input bq-input--sm';
  searchInput.autocomplete = 'off';
  searchInput.spellcheck = false;
  searchWrap.append(searchIcon, searchInput);

  // Category chips
  const catBar = document.createElement('div');
  catBar.className = 'barq-cat-bar';
  catBar.setAttribute('role', 'tablist');

  const scrollArea = document.createElement('div');
  scrollArea.className = 'barq-palette-scroll';

  head.append(toolStrip, searchWrap, catBar);
  root.append(head, scrollArea);
  el.replaceChildren(root);

  function recordRecent(type) {
    recents = [type, ...recents.filter((x) => x !== type)].slice(0, 6);
    writeRecents(recents);
  }

  function createTile(def) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'barq-part-tile';
    tile.draggable = true;
    tile.dataset.partType = def.type;
    const toolName = `place:${def.type}`;
    if (store?.get?.('tool') === toolName) tile.classList.add('is-active');

    const kbdHint = PART_SHORTCUTS[def.type];
    if (kbdHint) {
      const kbd = document.createElement('span');
      kbd.className = 'barq-part-kbd';
      kbd.textContent = kbdHint;
      tile.appendChild(kbd);
    }

    const canvas = document.createElement('canvas');
    canvas.className = 'barq-part-glyph';
    const std = store?.get?.('symbols') || 'iec';
    const theme = store?.get?.('theme') || 'night';
    const colors = resolveCanvasColors(theme, getComputedStyle(document.documentElement));
    renderPaletteGlyph(canvas, def, { standard: std, theme, colors, width: 56, height: 38 });

    const label = document.createElement('span');
    label.className = 'barq-part-name';
    label.textContent = i18n.pick(def.name) || def.type;

    const fullLabel = `${i18n.pick(def.name)} (${def.type})`;
    tile.title = kbdHint ? `${fullLabel} [${kbdHint}]` : fullLabel;
    tile.setAttribute('aria-label', fullLabel);

    tile.append(canvas, label);

    tile.addEventListener('click', () => {
      recordRecent(def.type);
      const cur = store?.get?.('tool');
      store?.set?.('tool', cur === toolName ? 'select' : toolName);
      renderSections();
    });

    tile.addEventListener('dragstart', (e) => {
      recordRecent(def.type);
      if (e.dataTransfer) {
        e.dataTransfer.setData('application/x-barq-part', def.type);
        e.dataTransfer.setData('text/plain', def.type);
        e.dataTransfer.effectAllowed = 'copy';
      }
      store?.set?.('tool', toolName);
    });

    return tile;
  }

  function renderCategories() {
    const cats = [
      { id: 'all', label: i18n.t('palette.cat.all') },
      ...(catalog.CATEGORIES || []).map((c) => ({ id: c.id, label: i18n.pick(c.name) })),
    ];
    catBar.replaceChildren();
    for (const c of cats) {
      // Skip empty categories
      if (c.id !== 'all' && (!catalog.list?.(c.id)?.length)) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'barq-cat-chip' + (activeCategory === c.id ? ' is-active' : '');
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', activeCategory === c.id ? 'true' : 'false');
      chip.textContent = c.label;
      chip.addEventListener('click', () => {
        activeCategory = c.id;
        renderCategories();
        renderSections();
      });
      catBar.appendChild(chip);
    }
  }

  function renderSections() {
    const allEntries = catalog.list ? catalog.list() : Object.values(catalog.catalog || {});
    const filtered = filterCatalogParts(
      activeCategory === 'all' ? allEntries : allEntries.filter((e) => e.category === activeCategory),
      searchQuery,
    );

    scrollArea.replaceChildren();

    // Show Recent Parts shelf when not searching and viewing 'all'
    if (!searchQuery.trim() && activeCategory === 'all') {
      const recentDefs = recents.map((t) => catalog.part?.(t)).filter(Boolean);
      if (recentDefs.length > 0) {
        const sec = document.createElement('section');
        const title = document.createElement('div');
        title.className = 'barq-cat-section-title';
        title.textContent = i18n.t('palette.recent');
        const grid = document.createElement('div');
        grid.className = 'barq-tile-grid';
        for (const def of recentDefs) grid.appendChild(createTile(def));
        sec.append(title, grid);
        scrollArea.appendChild(sec);
      }
    }

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'bq-empty';
      empty.style.padding = '24px 12px';
      const txt = document.createElement('div');
      txt.className = 'bq-empty-desc';
      txt.textContent = i18n.t('palette.empty');
      empty.appendChild(txt);
      scrollArea.appendChild(empty);
      return;
    }

    if (searchQuery.trim() || activeCategory !== 'all') {
      const grid = document.createElement('div');
      grid.className = 'barq-tile-grid';
      for (const def of filtered) grid.appendChild(createTile(def));
      scrollArea.appendChild(grid);
      return;
    }

    // Group by categories in catalog order
    const categories = catalog.CATEGORIES || [];
    for (const cat of categories) {
      const items = filtered.filter((e) => e.category === cat.id);
      if (items.length === 0) continue;
      const sec = document.createElement('section');
      const title = document.createElement('div');
      title.className = 'barq-cat-section-title';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = i18n.pick(cat.name);
      const countSpan = document.createElement('span');
      countSpan.style.fontFamily = 'var(--font-mono, monospace)';
      countSpan.textContent = String(items.length);
      title.append(nameSpan, countSpan);

      const grid = document.createElement('div');
      grid.className = 'barq-tile-grid';
      for (const def of items) grid.appendChild(createTile(def));

      sec.append(title, grid);
      scrollArea.appendChild(sec);
    }
  }

  function syncToolsAndLabels() {
    const tool = store?.get?.('tool') || 'select';
    const sel = store?.get?.('selection') || [];
    const hasSel = sel.length > 0;

    btnSelect.classList.toggle('is-active', tool === 'select');
    btnWire.classList.toggle('is-active', tool === 'wire');
    btnPan.classList.toggle('is-active', tool === 'pan');

    btnSelect.setAttribute('aria-pressed', tool === 'select' ? 'true' : 'false');
    btnWire.setAttribute('aria-pressed', tool === 'wire' ? 'true' : 'false');
    btnPan.setAttribute('aria-pressed', tool === 'pan' ? 'true' : 'false');

    btnSelect.title = `${i18n.t('tool.select')} (V)`;
    btnWire.title = `${i18n.t('tool.wire')} (W)`;
    btnPan.title = `${i18n.t('tool.pan')} (H)`;
    btnRot.title = `${i18n.t('action.rotate')} (R)`;
    btnMir.title = `${i18n.t('action.mirror')} (X)`;
    btnFit.title = `${i18n.t('action.fit')} (F)`;
    btnUndo.title = `${i18n.t('action.undo')} (Ctrl+Z)`;
    btnRedo.title = `${i18n.t('action.redo')} (Ctrl+Y)`;

    btnRot.disabled = !hasSel && !tool.startsWith('place:');
    btnMir.disabled = !hasSel && !tool.startsWith('place:');
    if (app.history) {
      btnUndo.disabled = !app.history.canUndo;
      btnRedo.disabled = !app.history.canRedo;
    }

    searchInput.placeholder = i18n.t('palette.search');
    searchInput.setAttribute('aria-label', i18n.t('palette.search'));
    toolStrip.setAttribute('aria-label', i18n.t('palette.title'));

    root.querySelectorAll('.barq-part-tile').forEach((tile) => {
      tile.classList.toggle('is-active', tool === `place:${tile.dataset.partType}`);
    });
  }

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderSections();
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const firstTile = scrollArea.querySelector('.barq-part-tile');
      if (firstTile) {
        e.preventDefault();
        firstTile.click();
      }
    } else if (e.key === 'Escape' && searchQuery) {
      e.preventDefault();
      searchInput.value = '';
      searchQuery = '';
      renderSections();
    }
  });

  // Keyboard navigation inside tile grid (RTL-aware horizontal arrows)
  scrollArea.addEventListener('keydown', (e) => {
    const active = document.activeElement;
    if (!active?.classList?.contains('barq-part-tile')) return;
    const tiles = [...scrollArea.querySelectorAll('.barq-part-tile')];
    const idx = tiles.indexOf(active);
    if (idx < 0) return;
    const isRtl = i18n.lang() === 'ar';
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = isRtl ? Math.max(0, idx - 1) : Math.min(tiles.length - 1, idx + 1);
    else if (e.key === 'ArrowLeft') nextIdx = isRtl ? Math.min(tiles.length - 1, idx + 1) : Math.max(0, idx - 1);
    else if (e.key === 'ArrowDown') nextIdx = Math.min(tiles.length - 1, idx + 2);
    else if (e.key === 'ArrowUp') nextIdx = Math.max(0, idx - 2);
    if (nextIdx >= 0 && nextIdx !== idx) {
      e.preventDefault();
      tiles[nextIdx].focus();
    }
  });

  const unsubs = [];
  if (store?.sub) {
    unsubs.push(store.sub('tool', syncToolsAndLabels));
    unsubs.push(store.sub('selection', syncToolsAndLabels));
    unsubs.push(store.sub('symbols', () => renderSections()));
    unsubs.push(store.sub('theme', () => renderSections()));
  }
  if (bus?.on) {
    unsubs.push(bus.on('theme:changed', () => renderSections()));
    unsubs.push(bus.on('lang:changed', () => {
      renderCategories();
      renderSections();
      syncToolsAndLabels();
    }));
    unsubs.push(bus.on('doc:changed', syncToolsAndLabels));
    unsubs.push(bus.on('doc:loaded', syncToolsAndLabels));
  }
  if (app.i18n?.on) {
    unsubs.push(app.i18n.on(() => {
      renderCategories();
      renderSections();
      syncToolsAndLabels();
    }));
  }

  renderCategories();
  renderSections();
  syncToolsAndLabels();

  const api = {
    focusSearch() {
      searchInput.focus();
      searchInput.select();
    },
    recordRecent(type) {
      recordRecent(type);
      renderSections();
    },
    destroy() {
      for (const off of unsubs) off?.();
      mountedMap.delete(el);
    },
  };
  mountedMap.set(el, api);
  return api;
}
