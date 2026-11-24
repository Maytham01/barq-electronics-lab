import test from 'node:test';
import assert from 'node:assert/strict';
import { createDigital, ZERO, ONE } from '../index.js';

test('performance: 1,000,000 events execute in under 1 second', () => {
  // 4-stage inverter chain clocked at 500 kHz for 0.25 s -> 125,000 cycles * 2 edges * 5 signals ≈ 1.25M events
  const d = createDigital({
    gates: [
      { id: 'CLK', type: 'CLOCK', outputs: ['n0'], params: { f: 500000, duty: 0.5 } },
      { id: 'N1', type: 'NOT', inputs: ['n0'], outputs: ['n1'], params: { tpd: 10e-9 } },
      { id: 'N2', type: 'NOT', inputs: ['n1'], outputs: ['n2'], params: { tpd: 10e-9 } },
      { id: 'N3', type: 'NOT', inputs: ['n2'], outputs: ['n3'], params: { tpd: 10e-9 } },
      { id: 'N4', type: 'NOT', inputs: ['n3'], outputs: ['n4'], params: { tpd: 10e-9 } },
    ],
  }, { recordVcd: false });

  const t0 = performance.now();
  d.advanceTo(0.26 + 50e-9, { collect: false });
  const elapsedMs = performance.now() - t0;

  const st = d.stats();
  assert.ok(st.eventsProcessed >= 1_000_000, `Expected >= 1,000,000 events, got ${st.eventsProcessed}`);
  assert.ok(elapsedMs < 1000, `Expected < 1000 ms for 1M+ events, took ${elapsedMs.toFixed(1)} ms`);

  // Verify settled values at t = 0.26s + 50ns (n0=0, n1=1, n2=0, n3=1, n4=0)
  assert.equal(d.get('n0'), ZERO);
  assert.equal(d.get('n1'), ONE);
  assert.equal(d.get('n4'), ZERO);
});

test('performance: 1,000,000 events with incremental stepped collection < 1 second', () => {
  const d = createDigital({
    gates: [
      { id: 'CLK', type: 'CLOCK', outputs: ['n0'], params: { f: 500000, duty: 0.5 } },
      { id: 'N1', type: 'NOT', inputs: ['n0'], outputs: ['n1'], params: { tpd: 10e-9 } },
      { id: 'N2', type: 'NOT', inputs: ['n1'], outputs: ['n2'], params: { tpd: 10e-9 } },
      { id: 'N3', type: 'NOT', inputs: ['n2'], outputs: ['n3'], params: { tpd: 10e-9 } },
      { id: 'N4', type: 'NOT', inputs: ['n3'], outputs: ['n4'], params: { tpd: 10e-9 } },
    ],
  }, { recordVcd: false });

  const t0 = performance.now();
  const dt = 0.001; // 1 ms frames (260 frames)
  let collected = 0;
  for (let i = 1; i <= 260; i++) {
    collected += d.advanceTo(i * dt).length;
  }
  const elapsedMs = performance.now() - t0;

  assert.ok(d.stats().eventsProcessed >= 1_000_000);
  assert.ok(collected >= 1_000_000);
  assert.ok(elapsedMs < 1000, `Stepped 1M+ events with collect took ${elapsedMs.toFixed(1)} ms`);
});
