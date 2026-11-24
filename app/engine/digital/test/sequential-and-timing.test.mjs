import test from 'node:test';
import assert from 'node:assert/strict';
import { createDigital, ZERO, ONE, X } from '../index.js';

test('inertial delay rejects pulses shorter than tpd; transport preserves them', () => {
  const d = createDigital({
    gates: [
      { id: 'INERT', type: 'BUF', inputs: ['IN'], outputs: ['OUT_I'], params: { tpd: 10e-9 } },
      { id: 'TRANS', type: 'BUF', inputs: ['IN'], outputs: ['OUT_T'], params: { tpd: 10e-9, delayMode: 'transport' } },
    ],
  });

  d.set('IN', 0, 0);
  d.advanceTo(20e-9);
  assert.equal(d.get('OUT_I'), ZERO);
  assert.equal(d.get('OUT_T'), ZERO);

  // 4 ns glitch pulse (< 10 ns tpd)
  d.set('IN', 1, 20e-9);
  d.set('IN', 0, 24e-9);
  const ev = d.advanceTo(50e-9);

  // Inertial output must NEVER change
  const inertChanges = ev.filter((e) => e.signal === 'OUT_I');
  assert.equal(inertChanges.length, 0);
  assert.equal(d.get('OUT_I'), ZERO);

  // Transport output must reproduce the 4 ns pulse shifted by 10 ns
  const transChanges = ev.filter((e) => e.signal === 'OUT_T');
  assert.equal(transChanges.length, 2);
  assert.ok(Math.abs(transChanges[0].t - 30e-9) < 1e-15);
  assert.equal(transChanges[0].value, ONE);
  assert.ok(Math.abs(transChanges[1].t - 34e-9) < 1e-15);
  assert.equal(transChanges[1].value, ZERO);

  assert.ok(d.stats().eventsCancelled >= 1);

  // 12 ns pulse (>= 10 ns tpd) must pass inertial delay
  d.set('IN', 1, 50e-9);
  d.set('IN', 0, 62e-9);
  const ev2 = d.advanceTo(90e-9);
  const inertPass = ev2.filter((e) => e.signal === 'OUT_I');
  assert.equal(inertPass.length, 2);
  assert.ok(Math.abs(inertPass[0].t - 60e-9) < 1e-15);
  assert.equal(inertPass[0].value, ONE);
  assert.ok(Math.abs(inertPass[1].t - 72e-9) < 1e-15);
  assert.equal(inertPass[1].value, ZERO);
});

test('DFF edge triggering, async set/reset, and setup/hold timing violations', () => {
  const d = createDigital({
    gates: [
      {
        id: 'FF1',
        type: 'DFF',
        pins: { d: 'D', clk: 'CLK', set: 'SET', rst: 'RST', q: 'Q', qn: 'QN' },
        params: { tpd: 5e-9, tsetup: 4e-9, thold: 2e-9 },
      },
    ],
  });

  d.set('SET', 0, 0);
  d.set('RST', 0, 0);
  d.set('D', 1, 0);
  d.set('CLK', 0, 0);
  d.advanceTo(10e-9);
  assert.equal(d.get('Q'), ZERO);

  // Rising edge with >= 4ns setup (D changed at 0, CLK rises at 10ns)
  d.set('CLK', 1, 10e-9);
  d.advanceTo(20e-9);
  assert.equal(d.get('Q'), ONE);
  assert.equal(d.get('QN'), ZERO);

  // Falling edge must NOT latch new D=0
  d.set('D', 0, 20e-9);
  d.set('CLK', 0, 25e-9);
  d.advanceTo(35e-9);
  assert.equal(d.get('Q'), ONE);

  // Setup violation: D changes 2ns before CLK rising edge (< 4ns tsetup)
  d.set('D', 1, 35e-9);
  d.advanceTo(40e-9);
  d.set('D', 0, 48e-9);
  d.set('CLK', 1, 50e-9);
  d.advanceTo(60e-9);
  assert.equal(d.get('Q'), X);
  assert.equal(d.get('QN'), X);
  assert.equal(d.stats().setupViolations, 1);

  // Async reset overrides X state immediately (after tpd) without clock edge
  d.set('RST', 1, 60e-9);
  d.advanceTo(70e-9);
  assert.equal(d.get('Q'), ZERO);
  assert.equal(d.get('QN'), ONE);

  // Async set sets Q=1
  d.set('RST', 0, 70e-9);
  d.set('SET', 1, 75e-9);
  d.advanceTo(85e-9);
  assert.equal(d.get('Q'), ONE);

  // Simultaneous set=1 and rst=1 -> X conflict
  d.set('RST', 1, 85e-9);
  d.advanceTo(95e-9);
  assert.equal(d.get('Q'), X);

  // Hold violation test: recover via RST=1, release, clock cleanly, then violate thold
  d.set('SET', 0, 95e-9);
  d.set('CLK', 0, 95e-9);
  d.advanceTo(105e-9);
  d.set('RST', 0, 105e-9);
  d.set('D', 1, 105e-9);
  d.advanceTo(115e-9);
  d.set('CLK', 1, 115e-9);
  d.set('D', 0, 116e-9); // 1ns after clk rise < 2ns thold
  d.advanceTo(125e-9);
  assert.equal(d.get('Q'), X);
  assert.equal(d.stats().setupViolations, 2);
});

test('JKFF, TFF, and SRLATCH behaviour', () => {
  const d = createDigital({
    gates: [
      { id: 'JK', type: 'JKFF', inputs: ['J', 'K', 'CLK'], outputs: ['JQ', 'JQN'], params: { tpd: 2e-9 } },
      { id: 'T', type: 'TFF', inputs: ['TIN', 'CLK'], outputs: ['TQ', 'TQN'], params: { tpd: 2e-9 } },
      { id: 'SR', type: 'SRLATCH', inputs: ['S', 'R'], outputs: ['SQ', 'SQN'], params: { tpd: 2e-9 } },
    ],
  });

  d.set('CLK', 0, 0);
  d.set('J', 1, 0); d.set('K', 0, 0); // JK set
  d.set('TIN', 1, 0);                  // T toggle
  d.set('S', 1, 0); d.set('R', 0, 0);  // SR set
  d.advanceTo(5e-9);
  assert.equal(d.get('SQ'), ONE);

  // First rising edge at 10ns
  d.set('CLK', 1, 10e-9);
  d.advanceTo(15e-9);
  assert.equal(d.get('JQ'), ONE);
  assert.equal(d.get('TQ'), ONE);

  // Second rising edge with J=1,K=1 (toggle), TIN=0 (hold)
  d.set('CLK', 0, 20e-9);
  d.set('J', 1, 20e-9); d.set('K', 1, 20e-9);
  d.set('TIN', 0, 20e-9);
  d.set('S', 0, 20e-9); d.set('R', 1, 20e-9);
  d.set('CLK', 1, 30e-9);
  d.advanceTo(35e-9);
  assert.equal(d.get('JQ'), ZERO);
  assert.equal(d.get('TQ'), ONE);
  assert.equal(d.get('SQ'), ZERO);

  // Third rising edge with J=0,K=0 (hold), S=1,R=1 (forbidden -> X)
  d.set('CLK', 0, 40e-9);
  d.set('J', 0, 40e-9); d.set('K', 0, 40e-9);
  d.set('S', 1, 40e-9);
  d.set('CLK', 1, 50e-9);
  d.advanceTo(55e-9);
  assert.equal(d.get('JQ'), ZERO);
  assert.equal(d.get('SQ'), X);
});

test('ripple counter vs synchronous COUNTER4 timing skew', () => {
  const tpd = 10e-9;
  const d = createDigital({
    gates: [
      { id: 'CLK', type: 'CLOCK', outputs: ['clk'], params: { f: 1e6, duty: 0.5 } }, // period 1us, first rise at 500ns
      // 4-bit ripple counter built from falling-edge (via qn->clk) DFF toggle stages
      { id: 'R0', type: 'DFF', inputs: ['rq0n', 'clk'], outputs: ['rq0', 'rq0n'], params: { tpd } },
      { id: 'R1', type: 'DFF', inputs: ['rq1n', 'rq0n'], outputs: ['rq1', 'rq1n'], params: { tpd } },
      { id: 'R2', type: 'DFF', inputs: ['rq2n', 'rq1n'], outputs: ['rq2', 'rq2n'], params: { tpd } },
      { id: 'R3', type: 'DFF', inputs: ['rq3n', 'rq2n'], outputs: ['rq3', 'rq3n'], params: { tpd } },
      // Synchronous COUNTER4
      { id: 'SYNC', type: 'COUNTER4', inputs: ['clk', 'rst'], outputs: ['sq0', 'sq1', 'sq2', 'sq3'], params: { tpd } },
      { id: 'RST', type: 'LOGICIN', outputs: ['rst'], params: { value: 0 } },
    ],
  });

  // Run through 8 rising clock edges (0.5us .. 7.5us); 8th rising edge at 7.5us transitions 7 -> 8 (0111 -> 1000)
  const events = d.advanceTo(7.6e-6);

  // Check transition 7 -> 8 around t = 7.5us
  const tEdge = 7.5e-6;
  const syncWindow = events.filter((e) => e.signal.startsWith('sq') && e.t >= tEdge && e.t <= tEdge + 50e-9);
  const rippleWindow = events.filter((e) => /^rq[0-3]$/.test(e.signal) && e.t >= tEdge && e.t <= tEdge + 50e-9);

  // Synchronous counter: all 4 bits change at EXACTLY tEdge + 10ns
  assert.equal(syncWindow.length, 4);
  for (const ev of syncWindow) {
    assert.ok(Math.abs(ev.t - (tEdge + 10e-9)) < 1e-15, `sync bit ${ev.signal} at ${ev.t}`);
  }

  // Ripple counter: rq0 at +10ns, rq1 at +20ns, rq2 at +30ns, rq3 at +40ns
  const bySig = Object.fromEntries(rippleWindow.map((e) => [e.signal, e.t - tEdge]));
  assert.ok(Math.abs(bySig.rq0 - 10e-9) < 1e-15);
  assert.ok(Math.abs(bySig.rq1 - 20e-9) < 1e-15);
  assert.ok(Math.abs(bySig.rq2 - 30e-9) < 1e-15);
  assert.ok(Math.abs(bySig.rq3 - 40e-9) < 1e-15);

  // Both counters hold value 8 (1000 binary) after settling
  assert.equal(d.get('sq3'), ONE);
  assert.equal(d.get('sq2'), ZERO);
  assert.equal(d.get('rq3'), ONE);
  assert.equal(d.get('rq2'), ZERO);

  // Live async reset clears COUNTER4
  d.setParam('RST', 'value', 1);
  d.advanceTo(7.65e-6);
  assert.equal(d.get('sq3'), ZERO);
});
