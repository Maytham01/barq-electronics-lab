import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HistoryStore } from '../history.js';
import { timeToRatio, ratioToTime, buildRibbonSamples, mount } from '../river.js';

function createMiniBus() {
  const map = new Map();
  return {
    on(evt, fn) {
      let s = map.get(evt);
      if (!s) { s = new Set(); map.set(evt, s); }
      s.add(fn);
      return () => s.delete(fn);
    },
    emit(evt, payload) {
      const s = map.get(evt);
      if (s) for (const fn of [...s]) fn(payload);
    },
  };
}

function createFakeDom() {
  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      style: {},
      dataset: {},
      children: [],
      hidden: false,
      width: 0,
      height: 0,
      clientWidth: 600,
      clientHeight: 40,
      textContent: '',
      className: '',
      id: '',
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k); },
      append(...nodes) { for (const n of nodes) el.children.push(n); },
      appendChild(n) { el.children.push(n); return n; },
      replaceChildren(...nodes) { el.children = [...nodes]; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 600, height: 40 }; },
      addEventListener(evt, fn) {
        let s = listeners.get(evt);
        if (!s) { s = new Set(); listeners.set(evt, s); }
        s.add(fn);
      },
      removeEventListener(evt, fn) { listeners.get(evt)?.delete(fn); },
      dispatch(evt, evObj) {
        for (const fn of listeners.get(evt) || []) fn(evObj);
      },
      getContext() {
        return {
          save() {}, restore() {}, setTransform() {}, clearRect() {},
          beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
          closePath() {}, fill() {}, stroke() {}, rect() {}, roundRect() {},
          fillText() {}, setLineDash() {},
          createLinearGradient: () => ({ addColorStop() {} }),
        };
      },
    };
    return el;
  };
  const head = makeEl('head');
  const doc = {
    documentElement: { dataset: { theme: 'night' }, lang: 'en', dir: 'ltr' },
    head,
    getElementById: () => null,
    createElement: makeEl,
  };
  return { doc, makeEl };
}

describe('Time River geometry & color helpers', () => {
  it('maps simulation time <-> normalized ratio accurately across degenerate and normal ranges', () => {
    assert.equal(timeToRatio(0, 0, 0), 1);
    assert.equal(timeToRatio(5, 0, 10), 0.5);
    assert.equal(timeToRatio(-2, 0, 10), 0);
    assert.equal(timeToRatio(15, 0, 10), 1);

    assert.equal(ratioToTime(0, 2, 12), 2);
    assert.equal(ratioToTime(0.25, 2, 12), 4.5);
    assert.equal(ratioToTime(1, 2, 12), 12);
    assert.equal(ratioToTime(2, 2, 12), 12);
  });

  it('builds ribbon thickness proportional to power and colors via Oklab voltage-light palette', () => {
    const topo = {
      nets: ['0', 'N1'],
      parts: ['V1', 'R1'],
      pins: [['V1', 'p'], ['V1', 'n'], ['R1', 'a'], ['R1', 'b']],
    };
    const hist = new HistoryStore({ maxBytes: 256 * 1024, keyframeInterval: 5 });

    for (let i = 0; i < 20; i++) {
      const t = i * 0.01;
      const v1 = i < 10 ? 0 : (i < 15 ? 5 : -5);
      const p1 = i < 10 ? 0.01 : 0.5;
      hist.pushFrame(
        {
          t,
          v: Float32Array.from([0, v1]),
          pinI: Float32Array.from([-0.01, 0.01, 0.01, -0.01]),
          p: Float32Array.from([-p1, p1]),
          dig: Uint8Array.from([255, 255]),
          display: {},
        },
        topo,
      );
    }

    const summary = hist.getRibbonSummary(20);
    const nightSamples = buildRibbonSamples(summary, 400, 40, 'night');
    const daySamples = buildRibbonSamples(summary, 400, 40, 'day');

    assert.equal(nightSamples.length, 20);
    assert.equal(daySamples.length, 20);
    assert.ok(nightSamples[15].halfH > nightSamples[2].halfH * 2);
    assert.equal(nightSamples[2].color, '#2B3A67');
    assert.equal(nightSamples[12].color, '#FF6A3D');
    assert.equal(nightSamples[18].color, '#8C6BFF');
    assert.notEqual(daySamples[12].color, nightSamples[12].color);
  });
});

describe('Time River mount & replay bus emission', () => {
  it('records frames, scrubs to replay emitting sim:status & sim:frame, and returns to live', () => {
    const prevDoc = globalThis.document;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;
    const { doc, makeEl } = createFakeDom();
    globalThis.document = doc;
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};

    try {
      const bus = createMiniBus();
      const emittedStatuses = [];
      const emittedFrames = [];
      bus.on('sim:status', (s) => emittedStatuses.push(s));
      bus.on('sim:frame', (f) => emittedFrames.push(f));

      const host = makeEl('footer');
      const api = mount(host, { bus });

      const topo = { nets: ['0', 'N1'], parts: ['V1', 'R1'], pins: [['V1', 'p'], ['V1', 'n'], ['R1', 'a'], ['R1', 'b']] };
      bus.emit('sim:topology', topo);
      bus.emit('sim:status', { status: 'running', t: 0 });
      for (let i = 0; i < 6; i++) {
        bus.emit('sim:frame', {
          t: i * 0.1,
          v: Float32Array.from([0, i * 1.5]),
          pinI: Float32Array.from([-0.01, 0.01, 0.01, -0.01]),
          p: Float32Array.from([-0.1, 0.1]),
          dig: Uint8Array.from([255, 255]),
          display: {},
        });
      }

      assert.equal(api.stats().frameCount, 6);
      assert.equal(api.stats().replaying, false);

      const replayed = api.scrubToTime(0.2);
      assert.ok(replayed);
      assert.ok(Math.abs(replayed.t - 0.2) < 1e-9);
      assert.ok(Math.abs(replayed.v[1] - 3.0) < 1e-5);
      assert.equal(api.stats().replaying, true);
      assert.equal(emittedStatuses[emittedStatuses.length - 1].status, 'replay');
      assert.ok(Math.abs(emittedFrames[emittedFrames.length - 1].v[1] - 3.0) < 1e-5);

      // Keyboard scrubbing works as well
      const track = host.children[0].children[2];
      track.dispatch('keydown', { key: 'ArrowLeft', preventDefault() {} });
      assert.ok(emittedFrames[emittedFrames.length - 1].t <= 0.2);

      api.returnToLive();
      assert.equal(api.stats().replaying, false);
      assert.equal(emittedStatuses[emittedStatuses.length - 1].status, 'paused');

      api.destroy();
      assert.equal(host.children.length, 0);
    } finally {
      globalThis.document = prevDoc;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });
});
