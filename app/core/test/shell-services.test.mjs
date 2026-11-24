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
});
