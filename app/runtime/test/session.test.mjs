import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../core/bus.js';
import { createStore } from '../../core/store.js';
import { createI18n } from '../../core/i18n.js';
import { createSession, classifyDocDiff } from '../session.js';

function makeApp() {
  const bus = createBus();
  const store = createStore();
  const i18n = createI18n({ bus, store, storage: null, doc: null, defaultLang: 'en' });
  return { bus, store, i18n };
}

function makeLedSwitchDoc(closed = true) {
  return {
    format: 'barq',
    version: 1,
    meta: { title: { ar: 'مفتاح ومصباح', en: 'Switch & LED' } },
    parts: [
      { id: 'V1', type: 'VDC', x: 0, y: 2, rot: 0, params: { V: 5 } },
      { id: 'SW1', type: 'SW', x: 4, y: 0, rot: 0, params: { closed } },
      { id: 'R1', type: 'R', x: 10, y: 0, rot: 0, params: { R: 220 } },
      { id: 'LED1', type: 'LED', x: 16, y: 0, rot: 0, params: { color: 'red' } },
      { id: 'GND1', type: 'GND', x: 0, y: 6, rot: 0, params: {} },
    ],
    wires: [
      { id: 'w1', points: [[0, 0], [2, 0]] },
      { id: 'w2', points: [[6, 0], [8, 0]] },
      { id: 'w3', points: [[12, 0], [14, 0]] },
      { id: 'w4', points: [[18, 0], [18, 4], [0, 4]] },
      { id: 'w5', points: [[0, 4], [0, 6]] },
    ],
    probes: [],
    sim: { mode: 'realtime' },
  };
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Session (Main-Thread Runtime Host)', () => {
  it('classifies doc diffs accurately (none vs live vs recompile)', () => {
    const a = makeLedSwitchDoc(true);
    const bView = structuredClone(a);
    bView.meta.title.en = 'Renamed';
    bView.view = { x: 10, y: 20, zoom: 2 };
    assert.equal(classifyDocDiff(a, bView).action, 'none');

    const cLive = structuredClone(a);
    cLive.parts[1].params.closed = false;
    const diffLive = classifyDocDiff(a, cLive);
    assert.equal(diffLive.action, 'live');
    assert.equal(diffLive.updates[0].partId, 'SW1');

    const dNonLive = structuredClone(a);
    dNonLive.parts.push({ id: 'C1', type: 'C', x: 0, y: 0, rot: 0, params: { C: 1e-6 } });
    const dCapChange = structuredClone(dNonLive);
    dCapChange.parts[5].params.C = 2.2e-6;
    assert.equal(classifyDocDiff(dNonLive, dCapChange).action, 'recompile');
  });

  it('runs lifecycle, subscriptions, live setParam, history scrub, and debounced doc:changed', async () => {
    const app = makeApp();
    const session = createSession(app, {
      inProcess: true,
      debounceMs: 40,
      schedulerOpts: { engineOverrides: { forceStubs: true } },
    });

    const frames = [];
    const topos = [];
    app.bus.on('sim:frame', (f) => frames.push(f));
    app.bus.on('sim:topology', (t) => topos.push(t));

    const doc = makeLedSwitchDoc(true);
    await session.load(doc);
    assert.equal(topos.length, 1);
    assert.ok(frames.length >= 1);
    assert.ok(session.frame.display.LED1.brightness > 0.5);

    // Subscribe to LED anode voltage & resistor power
    const ledAnodeNet = session.topology.pinNet['LED1.a'];
    const vSamples = [];
    const pSamples = [];
    const subV = session.subscribe({ kind: 'v', net: ledAnodeNet }, { maxRate: 60 });
    const subP = session.subscribe({ kind: 'p', part: 'R1' }, { maxRate: 60 });
    subV.on((chunk) => vSamples.push(chunk));
    subP.on((chunk) => pSamples.push(chunk));

    session.speed = 1;
    session.step(0.01);
    await delay(25);
    assert.ok(session.t >= 0.01 - 1e-6);
    assert.ok(vSamples.length >= 1);
    assert.ok(vSamples[0].t instanceof Float64Array);
    assert.ok(vSamples[0].y instanceof Float32Array);
    assert.ok(pSamples.some((c) => c.y[0] > 0.01));

    // Toggle switch live -> LED turns off, switch marker added
    session.setParam('SW1', 'closed', false);
    await delay(25);
    assert.ok(session.frame.display.LED1.brightness < 0.01);
    assert.ok(session.history.markers.some((m) => m.kind === 'switch' && m.partId === 'SW1'));

    // Step forward while switch open
    session.step(0.02);
    await delay(25);
    assert.ok(session.t >= 0.03 - 1e-6);

    // Scrub back to t = 0.01 (when switch was CLOSED) -> replays lit LED onto bus!
    const replayed = session.scrubToTime(0.01);
    assert.ok(replayed);
    assert.equal(session.status, 'replay');
    assert.equal(app.store.get('sim').status, 'replay');
    assert.ok(replayed.display.LED1.brightness > 0.5);

    // Return to live -> snaps back to open LED
    session.returnToLive();
    assert.notEqual(session.status, 'replay');
    assert.ok(session.frame.display.LED1.brightness < 0.01);

    // Debounced doc:changed preserving time t when topology is unchanged (LED color / non-live param change)
    const tBeforeEdit = session.t;
    const editedDoc = structuredClone(doc);
    editedDoc.parts[1].params.closed = false;
    editedDoc.parts[3].params.color = 'green';
    app.bus.emit('doc:changed', { doc: editedDoc });
    await delay(100);
    assert.ok(Math.abs(session.t - tBeforeEdit) < 1e-4, `Expected preserved t ≈ ${tBeforeEdit}, got ${session.t}`);
    assert.equal(session.frame.display.LED1.color, 'green');
    assert.ok(session.history.markers.some((m) => m.kind === 'compile' && m.label.en.includes('preserved')));

    // Lab milestone marker
    app.bus.emit('lab:step', { lab: 'rc', step: 's1' });
    assert.ok(session.history.markers.some((m) => m.kind === 'lab'));

    // Isolated OP analysis
    const op = await session.analyze('op', { doc: makeLedSwitchDoc(true) });
    assert.equal(op.ok, true);
    assert.ok(op.v[ledAnodeNet] > 1.2);

    subV.off();
    subP.off();
    session.destroy();
  });

  it('emits bilingual sim:error on invalid circuit without throwing', async () => {
    const app = makeApp();
    const session = createSession(app, {
      inProcess: true,
      schedulerOpts: { engineOverrides: { forceStubs: true } },
    });

    const errors = [];
    app.bus.on('sim:error', (e) => errors.push(e));

    const badDoc = makeLedSwitchDoc(true);
    badDoc.parts = badDoc.parts.filter((p) => p.type !== 'GND');
    const res = await session.load(badDoc);
    assert.equal(res.ok, false);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'E_NO_GROUND');
    assert.ok(errors[0].msg.ar && errors[0].msg.en);
    assert.equal(app.store.get('sim').status, 'error');

    session.destroy();
  });
});
