import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HistoryStore, summarizeFrame } from '../history.js';

function makeTopo() {
  return {
    nets: ['0', 'N001', 'N002'],
    parts: ['V1', 'R1', 'LED1'],
    pins: [['V1', 'p'], ['V1', 'n'], ['R1', 'a'], ['R1', 'b'], ['LED1', 'a'], ['LED1', 'k']],
  };
}

function makeFrame(t, v1, v2, pLoad, brightness, digVal = 255) {
  return {
    t,
    v: Float32Array.from([0, v1, v2]),
    pinI: Float32Array.from([-0.01, 0.01, 0.01, -0.01, 0.01, -0.01]),
    p: Float32Array.from([-pLoad, pLoad * 0.6, pLoad * 0.4]),
    dig: Uint8Array.from([255, 255, digVal]),
    display: { LED1: { brightness, color: 'red' } },
  };
}

describe('HistoryStore', () => {
  it('stores keyframes and deltas and reconstructs every frame accurately', () => {
    const topo = makeTopo();
    const store = new HistoryStore({ maxBytes: 1024 * 1024, keyframeInterval: 5 });

    for (let i = 0; i < 18; i++) {
      const t = i * 0.01;
      const v2 = Math.sin(i * 0.3) * 5;
      const pLoad = Math.abs(v2) * 0.02;
      store.pushFrame(makeFrame(t, 5, v2, pLoad, i % 2 === 0 ? 0.8 : 0.1, i % 2), topo);
    }

    assert.equal(store.length, 18);
    assert.equal(store.stats().keyframeCount, 4); // indices 0, 5, 10, 15

    for (let i = 0; i < 18; i++) {
      const f = store.frameAt(i);
      assert.ok(f);
      assert.ok(Math.abs(f.t - i * 0.01) < 1e-9);
      assert.ok(Math.abs(f.v[2] - Math.sin(i * 0.3) * 5) < 1e-4);
      assert.equal(f.dig[2], i % 2);
      assert.equal(f.display.LED1.brightness, i % 2 === 0 ? 0.8 : 0.1);
    }

    const near = store.frameAtTime(0.072);
    assert.equal(near.index, 7);
  });

  it('strictly enforces maxBytes memory budget via oldest-block eviction', () => {
    const topo = makeTopo();
    const budget = 32 * 1024;
    const store = new HistoryStore({ maxBytes: budget, keyframeInterval: 10 });

    for (let i = 0; i < 1500; i++) {
      store.pushFrame(makeFrame(i * 0.001, 5, Math.cos(i * 0.1) * 4, 0.05, 0.5), topo);
    }

    const stats = store.stats();
    assert.ok(stats.usedBytes <= budget, `Expected usedBytes (${stats.usedBytes}) <= budget (${budget})`);
    assert.ok(stats.frameCount > 0 && stats.frameCount < 1500);
    assert.ok(store.tMin > 0);
    assert.ok(Math.abs(store.tMax - 1.499) < 1e-6);

    const head = store.frameAt(0);
    const tail = store.frameAt(store.length - 1);
    assert.ok(Math.abs(head.t - store.tMin) < 1e-9);
    assert.ok(Math.abs(tail.t - store.tMax) < 1e-9);
  });

  it('tracks event markers and summarizes positive power + dominant signed voltage', () => {
    const topo = makeTopo();
    const store = new HistoryStore({ maxBytes: 128 * 1024, keyframeInterval: 5 });

    const sumNeg = summarizeFrame(makeFrame(0.1, 3, -9, 0.25, 0.4), topo);
    assert.ok(Math.abs(sumNeg.totalPower - 0.25) < 1e-5);
    assert.ok(Math.abs(sumNeg.domVoltage - (-9)) < 1e-5);

    for (let i = 0; i < 20; i++) {
      store.pushFrame(makeFrame(i * 0.1, 5, i % 4 === 0 ? 5 : -3, 0.05 * (i + 1), 0.7), topo);
    }
    store.addMarker({ t: 0.45, kind: 'switch', partId: 'SW1', label: { ar: 'فتح', en: 'Open' } });
    store.addMarker({ t: 1.2, kind: 'lab', label: { ar: 'خطوة ١', en: 'Step 1' } });

    const ribbon = store.getRibbonSummary(10);
    assert.equal(ribbon.bins.length, 10);
    assert.equal(ribbon.markers.length, 2);
    assert.ok(ribbon.maxPower > 0.5);
  });
});
