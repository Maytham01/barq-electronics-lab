import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../../core/bus.js';
import { createStore } from '../../core/store.js';
import { createHistory } from '../../model/history.js';
import { connectivity } from '../../model/connectivity.js';
import { catalog } from '../../catalog/catalog.js';
import { createSynthSession, buildSynthDoc } from '../synth.js';
import { measureResistanceOnCopy, buildCurveCopyDoc } from '../probes.js';
import { analyzeBode, decodeUART, generateVCD } from '../dsp.js';
import { mount } from '../index.js';

function approx(actual, expected, tol, label = '') {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`
  );
}

function makeMockApp(preset = 'rc-filter') {
  const bus = createBus();
  const store = createStore({ theme: 'night', lang: 'en', view: { x: 0, y: 0, zoom: 1 } });
  const history = createHistory(buildSynthDoc(preset));
  const session = createSynthSession(bus, preset);
  session.load(history.doc);
  return {
    bus,
    store,
    history,
    catalog,
    model: { connectivity, catalog },
    session,
    commands: { register() {} },
  };
}

test('mount() API: open/close/list/measure + persistence into doc.probes', () => {
  const app = makeMockApp('rc-filter');
  const api = mount(null, app);

  const scopeId = api.open('scope', { net: 'VIN', netB: 'VOUT' });
  const dmmId = api.open('dmm', { net: 'VCC' });
  assert.equal(api.list().length, 2);
  assert.equal(app.history.doc.probes.length, 2);
  assert.equal(app.history.doc.probes[0].id, scopeId);
  assert.equal(app.history.doc.probes[0].kind, 'scope');
  assert.equal(app.history.doc.probes[1].target.net, 'VCC');

  // Step synthetic session so buffers fill via session.subscribe
  for (let i = 0; i < 45; i++) app.session.step(1 / 60);

  const sMeas = api.measure(scopeId);
  approx(sMeas.vpp, 8.0, 0.15, 'scope VIN vpp (amp=4V -> 8Vpp)');
  approx(sMeas.freq, 1000, 15, 'scope VIN freq');
  approx(sMeas.vrms, 4 / Math.SQRT2, 0.15, 'scope VIN vrms');

  const dMeas = api.measure(dmmId);
  approx(dMeas.value, 5.0, 0.05, 'dmm VCC');
  assert.equal(dMeas.unit, 'V');

  // Close persists removal from doc.probes
  assert.equal(api.close(dmmId), true);
  assert.equal(api.list().length, 1);
  assert.equal(app.history.doc.probes.length, 1);

  api.unmount();
  app.session.destroy();
});

test('doc:loaded restores persisted probes cleanly', () => {
  const app = makeMockApp('rc-filter');
  const docWithProbes = buildSynthDoc('rc-filter');
  docWithProbes.probes = [
    { id: 'P_SCOPE', kind: 'scope', target: { net: 'VIN' }, ui: { mode: 'deck', vdiv0: 5 } },
    { id: 'P_DMM', kind: 'dmm', target: { net: 'VCC' }, ui: { mode: 'deck', dmmMode: 'vdc' } },
  ];
  app.history.reset(docWithProbes);

  const api = mount(null, app);
  const list = api.list();
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((i) => i.id), ['P_SCOPE', 'P_DMM']);
  assert.equal(list[0].ui.vdiv0, 5);

  // Trigger doc:loaded with updated probes
  const nextDoc = buildSynthDoc('timer555');
  nextDoc.probes = [{ id: 'P_NEW', kind: 'logic', target: {}, ui: { mode: 'deck' } }];
  app.bus.emit('doc:loaded', { doc: nextDoc });
  assert.deepEqual(api.list().map((i) => i.id), ['P_NEW']);

  api.unmount();
  app.session.destroy();
});

test('DMM resistance measures via session.analyze("op") on copy without mutating live doc', async () => {
  const app = makeMockApp('rc-filter');
  const origPartsLen = app.history.doc.parts.length;
  const origVdc = app.history.doc.parts.find((p) => p.id === 'VDC1').params.V;

  const res = await measureResistanceOnCopy(app, { net: 'VOUT', netB: '0' });
  assert.equal(res.ok, true);
  approx(res.r, 1000, 1, 'measured R1 resistance');

  // Original live doc completely untouched
  assert.equal(app.history.doc.parts.length, origPartsLen);
  assert.equal(app.history.doc.parts.find((p) => p.id === 'VDC1').params.V, origVdc);
  app.session.destroy();
});

test('I-V curve tracer builds orthogonal isolated copy and sweeps via analyze("dc")', async () => {
  const app = makeMockApp('semiconductors');
  const bjtPart = app.history.doc.parts.find((p) => p.id === 'Q1');
  const copyDoc = buildCurveCopyDoc(bjtPart, 40e-6);

  // Verify every wire segment in copyDoc is strictly orthogonal (CONTRACT §4)
  for (const w of copyDoc.wires) {
    for (let i = 1; i < w.points.length; i++) {
      const dx = Math.abs(w.points[i][0] - w.points[i - 1][0]);
      const dy = Math.abs(w.points[i][1] - w.points[i - 1][1]);
      assert.ok(dx === 0 || dy === 0, `Wire ${w.id} segment must be orthogonal`);
    }
  }

  // Verify connectivity compiles cleanly with 0 disconnected ground
  const conn = connectivity(copyDoc);
  assert.ok(conn.nets.some((n) => n.id === '0'));

  const dcRes = await app.session.analyze('dc', {
    doc: copyDoc,
    source: '__CURVE_V',
    start: 0,
    stop: 5,
    step: 0.1,
    partType: 'NPN',
    stepParamValue: 40e-6,
  });
  assert.equal(dcRes.ok, true);
  assert.ok(dcRes.i.DUT[dcRes.i.DUT.length - 1] > 5e-3, 'BJT collector saturation current > 5 mA');
  app.session.destroy();
});

test('Bode & Digital Bus synthetic integration match theoretical RC cutoff and UART text', async () => {
  const app = makeMockApp('rc-filter');
  const acRes = await app.session.analyze('ac', { fstart: 10, fstop: 1e6, points: 30 });
  const bode = analyzeBode(acRes, 'VOUT', 'VIN');
  // R1=1k, C1=100nF -> fc = 1591.55 Hz
  approx(bode.f3db, 1591.55, 25, 'RC -3dB frequency');

  app.session.setPreset('digital-bus');
  const busSub = app.session.subscribe({ kind: 'd', net: 'UART_TX' });
  const samplesT = [];
  const samplesY = [];
  busSub.on(({ t, y }) => {
    for (let i = 0; i < t.length; i++) {
      samplesT.push(t[i]);
      samplesY.push(y[i]);
    }
  });
  for (let i = 0; i < 60; i++) app.session.step(1 / 60);
  const frames = decodeUART({ t: Float64Array.from(samplesT), y: Uint8Array.from(samplesY) }, { baud: 115200 });
  const decodedStr = frames.map((f) => f.char).join('');
  assert.ok(decodedStr.includes('BARQ!'), `Expected UART string to include "BARQ!", got "${decodedStr}"`);
  const vcd = generateVCD({ UART_TX: { t: Float64Array.from(samplesT), y: Uint8Array.from(samplesY) } });
  assert.match(vcd, /\$var wire 1 ! UART_TX \$end/);

  busSub.off();
  app.session.destroy();
});
