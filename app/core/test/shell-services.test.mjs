import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { createBus } from '../bus.js';
import { createStore } from '../store.js';
import { createI18n } from '../i18n.js';
import {
  createCommands,
  normalizeSearchText,
  fuzzyScore,
  parseShortcut,
  matchesShortcut,
  formatShortcut,
} from '../commands.js';
import { createSettings, defaultSettings } from '../settings.js';
import { createPersist, makeFallbackDoc, coerceBarqDoc } from '../persist.js';
import { createOnboarding } from '../onboarding.js';

function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('commands.js', () => {
  it('normalizes Arabic diacritics and alif variants for fuzzy search', () => {
    assert.equal(normalizeSearchText('مُقَاوَمَة'), 'مقاومه');
    assert.equal(normalizeSearchText('إِضَافَة أَمْر'), 'اضافه امر');
    assert.ok(fuzzyScore('مقاومة', 'إضافة: مقاومة') > 0);
    assert.ok(fuzzyScore('اضافة', 'إضافة سلك') > 0);
    assert.ok(fuzzyScore('res', 'Place: Resistor (R)') > 0);
    assert.equal(fuzzyScore('xyz123', 'Resistor'), -1);
  });

  it('parses and matches keyboard shortcuts including Mod+K and Arabic layout code fallback', () => {
    const sc = parseShortcut('Mod+Shift+Z');
    assert.deepEqual(
      { mod: sc.mod, shift: sc.shift, key: sc.key },
      { mod: true, shift: true, key: 'z' },
    );

    assert.equal(
      matchesShortcut({ key: 'k', code: 'KeyK', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, parseShortcut('Mod+K')),
      true,
    );
    // Arabic keyboard layout produces key='ر', code='KeyR'
    assert.equal(
      matchesShortcut({ key: 'ر', code: 'KeyR', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, parseShortcut('R')),
      true,
    );
    assert.equal(formatShortcut('Mod+K', false), 'Ctrl+K');
    assert.equal(formatShortcut('Mod+K', true), '⌘K');
  });

  it('registers, runs, emits command:run, searches AR/EN, and respects editable inputs', () => {
    const bus = createBus();
    const cmds = createCommands({ bus, i18n: createI18n({ bus, store: createStore(), storage: makeMemoryStorage(), doc: null }), doc: null });
    const ran = [];
    bus.on('command:run', (p) => ran.push(p.id));

    let saveCount = 0;
    let wireCount = 0;
    cmds.register({
      id: 'file.save',
      title: { ar: 'حفظ الدائرة', en: 'Save Circuit' },
      keys: 'Mod+S',
      run: () => { saveCount++; },
    });
    cmds.register({
      id: 'tool.wire',
      title: { ar: 'أداة السلك', en: 'Wire Tool' },
      keys: 'W',
      run: () => { wireCount++; },
    });

    assert.equal(cmds.search('حفظ')[0].id, 'file.save');
    assert.equal(cmds.search('wire')[0].id, 'tool.wire');

    // Single-key shortcut suppressed inside INPUT
    const blocked = cmds.handleKeyDown({
      key: 'w',
      code: 'KeyW',
      defaultPrevented: false,
      target: { tagName: 'INPUT' },
      preventDefault() {},
    });
    assert.equal(blocked, false);
    assert.equal(wireCount, 0);

    // Mod+S allowed inside INPUT
    let prevented = false;
    const fired = cmds.handleKeyDown({
      key: 's',
      code: 'KeyS',
      ctrlKey: true,
      defaultPrevented: false,
      target: { tagName: 'INPUT' },
      preventDefault() { prevented = true; },
    });
    assert.equal(fired, true);
    assert.equal(prevented, true);
    assert.equal(saveCount, 1);
    assert.deepEqual(ran, ['file.save']);

    // Dynamic provider commands can also be searched and run by id
    let placed = null;
    cmds.addProvider(() => [
      {
        id: 'place.R',
        title: { ar: 'إضافة: مقاومة (R)', en: 'Place: Resistor (R)' },
        run: () => { placed = 'R'; },
      },
    ]);
    assert.equal(cmds.search('مقاومه')[0].id, 'place.R');
    assert.equal(cmds.run('place.R'), true);
    assert.equal(placed, 'R');
    assert.deepEqual(ran, ['file.save', 'place.R']);
  });
});

describe('settings.js', () => {
  it('persists preferences, syncs symbols to store, and resets defaults', () => {
    const bus = createBus();
    const store = createStore();
    const storage = makeMemoryStorage();
    const i18n = createI18n({ bus, store, storage, doc: null });
    const settings = createSettings({ bus, store, i18n, storage, doc: null });

    assert.deepEqual(settings.get(), defaultSettings());
    settings.set('symbols', 'ansi');
    assert.equal(store.get('symbols'), 'ansi');
    assert.equal(JSON.parse(storage.getItem('barq.settings')).symbols, 'ansi');

    // Sync from store back to settings
    store.set('symbols', 'iec');
    assert.equal(settings.get('symbols'), 'iec');

    settings.set('autosave', false);
    assert.equal(settings.get('autosave'), false);
    settings.reset();
    assert.equal(settings.get('autosave'), true);
  });
});

describe('persist.js', () => {
  function makeMockBackend() {
    let current = null;
    let recents = [];
    return {
      async getCurrent() { return current; },
      async setCurrent(rec) { current = rec; return true; },
      async getRecents() { return [...recents].sort((a, b) => b.savedAt - a.savedAt); },
      async putRecent(rec) {
        recents = [rec, ...recents.filter((r) => r.id !== rec.id)].slice(0, 12);
        return true;
      },
      async clearRecents() { recents = []; },
    };
  }

  it('saves autosave, records recents, and coerces valid .barq documents', async () => {
    const backend = makeMockBackend();
    const bus = createBus();
    const i18n = createI18n({ bus, store: createStore(), storage: makeMemoryStorage(), doc: null });
    const persist = createPersist({ bus, i18n, backend, doc: null, win: null, fetch: null });

    const d = makeFallbackDoc({
      title: { ar: 'دارة RC', en: 'RC Filter' },
      parts: [{ id: 'R1', type: 'R', x: 0, y: 0, rot: 0, params: { R: 1000 } }],
      wires: [],
    });

    await persist.saveAutosave(d);
    const loaded = await persist.loadAutosave();
    assert.equal(loaded.meta.title.en, 'RC Filter');
    const recents = await persist.listRecents();
    assert.equal(recents.length, 1);

    assert.equal(coerceBarqDoc({ format: 'other', parts: [], wires: [] }), null);
    assert.ok(coerceBarqDoc(d));
  });

  it('restores ?example= first, then #share=, then autosave, then starter example', async () => {
    const backend = makeMockBackend();
    const bus = createBus();
    const i18n = createI18n({ bus, store: createStore(), storage: makeMemoryStorage(), doc: null });

    const exampleDoc = makeFallbackDoc({ title: { ar: 'مثال', en: 'From Example' }, parts: [{ id: 'R1', type: 'R', x: 0, y: 0 }] });
    const sharedDoc = makeFallbackDoc({ title: { ar: 'مشترك', en: 'From Share' }, parts: [{ id: 'C1', type: 'C', x: 0, y: 0 }] });
    const savedDoc = makeFallbackDoc({ title: { ar: 'محفوظ', en: 'From Autosave' }, parts: [{ id: 'L1', type: 'L', x: 0, y: 0 }] });

    const mockFetch = async (url) => {
      if (url.includes('rc-filter')) return { ok: true, json: async () => exampleDoc };
      if (url.includes('index.json')) return { ok: true, json: async () => [{ slug: 'rc-filter' }] };
      return { ok: false };
    };

    const persist = createPersist({
      bus,
      i18n,
      backend,
      doc: null,
      win: { location: { href: 'http://localhost/app/#share=TESTTOKEN' } },
      fetch: mockFetch,
    });

    const appStub = {
      model: {
        encodeShare: (d) => 'TESTTOKEN',
        decodeShare: (tok) => (tok === 'TESTTOKEN' ? sharedDoc : null),
      },
    };

    // 1. ?example= wins
    const r1 = await persist.restoreOnStart(appStub, new URLSearchParams('example=rc-filter'));
    assert.equal(r1.source, 'example');
    assert.equal(r1.doc.meta.title.en, 'From Example');

    // 2. #share= wins when no ?example=
    const r2 = await persist.restoreOnStart(appStub, new URLSearchParams(''));
    assert.equal(r2.source, 'share');
    assert.equal(r2.doc.meta.title.en, 'From Share');

    // 3. Autosave wins when no URL override
    await persist.saveAutosave(savedDoc);
    const persistNoHash = createPersist({
      bus,
      i18n,
      backend,
      doc: null,
      win: { location: { href: 'http://localhost/app/' } },
      fetch: mockFetch,
    });
    const r3 = await persistNoHash.restoreOnStart(appStub, new URLSearchParams(''));
    assert.equal(r3.source, 'autosave');
    assert.equal(r3.doc.meta.title.en, 'From Autosave');
  });

  it('integrates with real model/share.js and model/spice.js modules', async () => {
    const shareMod = await import('../../model/share.js');
    const spiceMod = await import('../../model/spice.js');
    const docMod = await import('../../model/doc.js');

    const netlist = '* RC Divider\nV1 in 0 5\nR1 in out 1k\nC1 out 0 1u\n.end';
    const imported = coerceBarqDoc(spiceMod.importSpice(netlist), docMod);
    assert.ok(imported);
    assert.equal(imported.parts.length >= 3, true);

    const token = shareMod.encodeShare(imported);
    assert.equal(typeof token, 'string');
    assert.ok(token.length > 0);

    const backend = makeMockBackend();
    const bus = createBus();
    const i18n = createI18n({ bus, store: createStore(), storage: makeMemoryStorage(), doc: null });
    const persist = createPersist({
      bus,
      i18n,
      backend,
      doc: null,
      win: { location: { href: `http://localhost/app/#share=${token}` } },
      fetch: null,
    });

    const restored = await persist.restoreOnStart({ model: { ...docMod, ...shareMod } }, new URLSearchParams(''));
    assert.equal(restored.source, 'share');
    assert.equal(restored.doc.parts.length, imported.parts.length);
  });
});

describe('onboarding.js & manifest.webmanifest', () => {
  it('tracks onboarding completion state in storage', () => {
    const storage = makeMemoryStorage();
    const ob = createOnboarding({ storage, doc: null });
    assert.equal(ob.isDone(), false);
    ob.markDone();
    assert.equal(ob.isDone(), true);
  });

  it('has valid manifest.webmanifest', async () => {
    const raw = await fs.readFile(path.resolve('app/manifest.webmanifest'), 'utf8');
    const manifest = JSON.parse(raw);
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './index.html');
    assert.ok(manifest.name.includes('BARQ'));
  });

  it('caps onboarding coach ring height on tall side panels and dismisses on Escape', () => {
    const storage = makeMemoryStorage();
    const listeners = new Map();
    const makeEl = (tag) => ({
      tagName: tag.toUpperCase(),
      style: {},
      className: '',
      children: [],
      attrs: {},
      offsetWidth: 248,
      offsetHeight: 800,
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(evt, fn) {
        const set = listeners.get(evt) || new Set();
        set.add(fn);
        listeners.set(evt, set);
      },
      append(...nodes) { this.children.push(...nodes); },
      appendChild(node) { this.children.push(node); return node; },
      replaceChildren(...nodes) { this.children = [...nodes]; },
      querySelector() { return null; },
      getBoundingClientRect() { return { top: 44, left: 0, right: 248, bottom: 844, width: 248, height: 800 }; },
      remove() { this.removed = true; },
    });
    const host = makeEl('div');
    const pal = makeEl('aside');
    const mockDoc = {
      documentElement: { clientWidth: 1400, clientHeight: 900 },
      body: host,
      createElement: makeEl,
      getElementById(id) {
        if (id === 'barq-coach') return host;
        if (id === 'barq-palette') return pal;
        return null;
      },
      addEventListener(evt, fn) {
        const set = listeners.get(evt) || new Set();
        set.add(fn);
        listeners.set(evt, set);
      },
      removeEventListener(evt, fn) {
        listeners.get(evt)?.delete(fn);
      },
    };
    const bus = createBus();
    const i18n = createI18n({ bus, store: createStore(), storage, doc: null });
    const ob = createOnboarding({ storage, i18n, doc: mockDoc });
    assert.equal(ob.start(true), true);
    const ring = host.children[0];
    assert.equal(ring.className, 'bq-coach-ring');
    // Must never span the full 800px height of the side panel
    assert.ok(parseInt(ring.style.height, 10) <= 88);

    // Escape dismisses and marks onboarding done
    for (const fn of [...(listeners.get('keydown') || [])]) fn({ key: 'Escape' });
    assert.equal(ob.isDone(), true);
    assert.equal(ring.removed, true);
  });

  it('shell phone topbar overflow menu and compact ع/EN labels exist', async () => {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const appDir = path.resolve(dir, '..', '..');
    const [appJs, shellCss, stringsJs] = await Promise.all([
      fs.readFile(path.join(appDir, 'app.js'), 'utf8'),
      fs.readFile(path.join(appDir, 'core', 'shell.css'), 'utf8'),
      fs.readFile(path.join(appDir, 'core', 'strings.js'), 'utf8'),
    ]);
    assert.ok(appJs.includes('barq-more-btn'), 'phone overflow menu button must exist in app.js');
    assert.ok(shellCss.includes('.bq-show-phone'), 'responsive phone helper class must exist in shell.css');
    assert.ok(shellCss.includes('overflow-x: auto'), 'phone topbar must guard against horizontal clipping');
    assert.ok(stringsJs.includes("'ctrl.lang': 'EN'") && stringsJs.includes("'ctrl.lang': 'ع'"));
  });
});
