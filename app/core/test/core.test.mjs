import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { bus, createBus, BUS_EVENTS } from '../bus.js';
import { store, createStore, defaultState } from '../store.js';
import { i18n, createI18n } from '../i18n.js';

describe('bus.js', () => {
  it('subscribes, emits, and unsubscribes via returned off()', () => {
    const b = createBus();
    const seen = [];
    const off = b.on('doc:changed', (p) => seen.push(p));

    b.emit('doc:changed', { id: 1 });
    b.emit('doc:changed', { id: 2 });
    off();
    off(); // idempotent
    b.emit('doc:changed', { id: 3 });

    assert.deepEqual(seen, [{ id: 1 }, { id: 2 }]);
    assert.equal(b.listenerCount('doc:changed'), 0);
  });

  it('supports once() and cancels cleanly if unsubscribed before firing', () => {
    const b = createBus();
    let count = 0;
    b.once('sim:status', (p) => {
      count += p.n;
    });
    const offEarly = b.once('sim:status', () => {
      count += 100;
    });
    offEarly();

    b.emit('sim:status', { n: 5 });
    b.emit('sim:status', { n: 7 });
    assert.equal(count, 5);
  });

  it('iterates snapshot safely if listener unsubscribes itself or another during emit', () => {
    const b = createBus();
    const order = [];
    let offA;
    offA = b.on('ui:toast', () => {
      order.push('A');
      offA();
    });
    b.on('ui:toast', () => {
      order.push('B');
    });

    b.emit('ui:toast', {});
    b.emit('ui:toast', {});
    assert.deepEqual(order, ['A', 'B', 'B']);
  });

  it('isolates listener errors and supports wildcard listeners', () => {
    const b = createBus();
    const wild = [];
    const origErr = console.error;
    console.error = () => {};
    try {
      b.on('*', (payload, evt) => wild.push([evt, payload]));
      b.on('sim:error', () => {
        throw new Error('boom');
      });
      let secondRan = false;
      b.on('sim:error', () => {
        secondRan = true;
      });
      b.emit('sim:error', { code: 'E_TEST' });
      assert.equal(secondRan, true);
      assert.deepEqual(wild, [['sim:error', { code: 'E_TEST' }]]);
    } finally {
      console.error = origErr;
    }
  });

  it('exports singleton bus and standard CONTRACT §7 event names', () => {
    assert.equal(typeof bus.on, 'function');
    assert.equal(typeof bus.once, 'function');
    assert.equal(typeof bus.emit, 'function');
    assert.ok(BUS_EVENTS.includes('lang:changed'));
    assert.ok(BUS_EVENTS.includes('doc:changed'));
  });
});

describe('store.js', () => {
  it('initializes with all CONTRACT §7 keys', () => {
    const s = createStore();
    assert.deepEqual(s.get('selection'), []);
    assert.deepEqual(s.get('view'), { x: -24, y: -14, zoom: 1 });
    assert.deepEqual(s.get('sim'), { status: 'idle', t: 0, speed: 1 });
    assert.equal(s.get('theme'), 'night');
    assert.equal(s.get('symbols'), 'iec');
    assert.deepEqual(s.get('panels'), {
      palette: true,
      inspector: true,
      deck: true,
      river: true,
      labs: false,
    });
    assert.equal(s.get('tool'), 'select');
    assert.ok(defaultState().lang === 'en' || defaultState().lang === 'ar');
  });

  it('notifies key subscribers on change and skips identical primitives', () => {
    const s = createStore();
    const calls = [];
    const off = s.sub('theme', (next, prev) => calls.push([prev, next]));

    s.set('theme', 'day');
    s.set('theme', 'day'); // no-op
    s.set('theme', 'night');
    off();
    s.set('theme', 'day');

    assert.deepEqual(calls, [
      ['night', 'day'],
      ['day', 'night'],
    ]);
  });

  it('supports updater function, patch(), and immediate option', () => {
    const s = createStore();
    const seen = [];
    s.sub('panels', (v) => seen.push(v.labs), { immediate: true });
    s.patch('panels', { labs: true });
    s.set('selection', (prev) => [...prev, 'R1']);

    assert.deepEqual(seen, [false, true]);
    assert.deepEqual(s.get('selection'), ['R1']);
    assert.equal(typeof store.get, 'function');
  });
});

describe('i18n.js', () => {
  function makeStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
    };
  }

  function makeDoc() {
    return {
      documentElement: {
        lang: '',
        dir: '',
        dataset: {},
      },
    };
  }

  it('defaults to Arabic when navigator.language starts with ar, else English', () => {
    const arInst = createI18n({
      bus: createBus(),
      store: createStore(),
      storage: makeStorage(),
      navigatorObj: { language: 'ar-IQ' },
      doc: makeDoc(),
    });
    assert.equal(arInst.lang, 'ar');
    assert.equal(arInst.dir, 'rtl');

    const enInst = createI18n({
      bus: createBus(),
      store: createStore(),
      storage: makeStorage(),
      navigatorObj: { language: 'fr-FR' },
      doc: makeDoc(),
    });
    assert.equal(enInst.lang, 'en');
    assert.equal(enInst.dir, 'ltr');
  });

  it('prefers persisted language over navigator.language', () => {
    const storage = makeStorage({ 'barq.lang': 'en' });
    const doc = makeDoc();
    const inst = createI18n({
      bus: createBus(),
      store: createStore(),
      storage,
      navigatorObj: { language: 'ar-SA' },
      doc,
    });
    assert.equal(inst.lang, 'en');
    assert.equal(inst.dir, 'ltr');
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(doc.documentElement.dir, 'ltr');
  });

  it('registers namespaces, translates with interpolation, and falls back gracefully', () => {
    const inst = createI18n({
      bus: createBus(),
      store: createStore(),
      storage: makeStorage(),
      navigatorObj: { language: 'ar' },
      doc: makeDoc(),
    });

    inst.register('editor', {
      ar: { 'tool.wire': 'سلك', nested: { count: '{n} عناصر' } },
      en: { 'tool.wire': 'Wire', nested: { count: '{n} parts' }, onlyEn: 'English only' },
    });

    assert.equal(inst.t('editor:tool.wire'), 'سلك');
    assert.equal(inst.t('editor:nested.count', { n: 4 }), '4 عناصر');
    assert.equal(inst.t('editor:onlyEn'), 'English only');
    assert.equal(inst.t('editor:missing.key'), 'editor:missing.key');

    inst.set('en');
    assert.equal(inst.t('editor:tool.wire'), 'Wire');
    assert.equal(inst.t('editor:nested.count', { n: 4 }), '4 parts');
  });

  it('supports pick(), RTL dir switching, persistence, store sync, and lang:changed event', () => {
    const b = createBus();
    const s = createStore();
    const storage = makeStorage();
    const doc = makeDoc();
    const inst = createI18n({
      bus: b,
      store: s,
      storage,
      navigatorObj: { language: 'en-US' },
      doc,
    });

    const busEvents = [];
    const onEvents = [];
    b.on('lang:changed', (p) => busEvents.push(p));
    const off = inst.on((lang, dir) => onEvents.push([lang, dir]));

    assert.equal(inst.pick({ ar: 'مقاومة', en: 'Resistor' }), 'Resistor');
    assert.equal(inst.pick({ ar: 'مقاومة فقط' }), 'مقاومة فقط');

    inst.set('ar');
    assert.equal(inst.lang, 'ar');
    assert.equal(inst.dir, 'rtl');
    assert.equal(doc.documentElement.lang, 'ar');
    assert.equal(doc.documentElement.dir, 'rtl');
    assert.equal(storage.getItem('barq.lang'), 'ar');
    assert.equal(s.get('lang'), 'ar');
    assert.equal(inst.pick({ ar: 'مقاومة', en: 'Resistor' }), 'مقاومة');
    assert.deepEqual(busEvents, [{ lang: 'ar', dir: 'rtl' }]);
    assert.deepEqual(onEvents, [['ar', 'rtl']]);

    // Changing via store.set('lang', 'en') also updates i18n
    off();
    s.set('lang', 'en');
    assert.equal(inst.lang, 'en');
    assert.equal(inst.dir, 'ltr');
    assert.equal(doc.documentElement.dir, 'ltr');
    assert.equal(busEvents.length, 2);
    assert.equal(busEvents[1].lang, 'en');
  });

  it('exports working singleton i18n', () => {
    assert.equal(typeof i18n.t, 'function');
    assert.equal(typeof i18n.pick, 'function');
    assert.equal(typeof i18n.set, 'function');
    assert.equal(typeof i18n.on, 'function');
  });
});
