import test from 'node:test';
import assert from 'node:assert/strict';
import { createDigital, ZERO, ONE, X, Z } from '../index.js';

test('nextEventTime() ignores cancelled inertial glitch events', () => {
  const d = createDigital({
    gates: [{ id: 'B', type: 'BUF', inputs: ['IN'], outputs: ['OUT'], params: { tpd: 10e-9 } }],
  });

  d.set('IN', 0, 0);
  d.advanceTo(10e-9);
  assert.equal(d.nextEventTime(), Infinity);

  d.set('IN', 1, 10e-9);
  d.advanceTo(11e-9);
  // Output event scheduled for 20ns
  assert.ok(Math.abs(d.nextEventTime() - 20e-9) < 1e-15);

  // Cancel via glitch back to 0 at 14ns
  d.set('IN', 0, 14e-9);
  d.advanceTo(15e-9);
  // Cancelled event must be pruned from nextEventTime()
  assert.equal(d.nextEventTime(), Infinity);
});

test('zero-delay combinational loop triggers maxDeltaCycles guard', () => {
  const d = createDigital({
    gates: [
      { id: 'G0', type: 'NAND', inputs: ['en', 'n2'], outputs: ['n0'], params: { tpd: 0 } },
      { id: 'N1', type: 'NOT', inputs: ['n0'], outputs: ['n1'], params: { tpd: 0 } },
      { id: 'N2', type: 'NOT', inputs: ['n1'], outputs: ['n2'], params: { tpd: 0 } },
    ],
  }, { maxDeltaCycles: 200 });

  d.set('en', 0, 0);
  d.advanceTo(5e-9);
  assert.equal(d.get('n0'), ONE);

  d.set('en', 1, 5e-9);
  assert.throws(() => d.advanceTo(10e-9), /maxDeltaCycles/);
});

test('SEG7 common-anode, BCD7SEG lamp-test/blanking/blankOver9, and DEC2TO4 X-partial decode', () => {
  const d = createDigital({
    gates: [
      {
        id: 'BCD',
        type: 'BCD7SEG',
        pins: { d0: 'b0', d1: 'b1', d2: 'b2', d3: 'b3', lt: 'lt', bi: 'bi', a: 'sa', b: 'sb', c: 'sc', d: 'sd', e: 'se', f: 'sf', g: 'sg' },
        params: { tpd: 1e-9, activeLow: true, blankOver9: true },
      },
      {
        id: 'SEG',
        type: 'SEG7',
        pins: { a: 'sa', b: 'sb', c: 'sc', d: 'sd', e: 'se', f: 'sf', g: 'sg' },
        params: { common: 'anode' },
      },
      {
        id: 'DEC',
        type: 'DEC2TO4',
        pins: { a0: 'da0', a1: 'da1', en: 'den', y0: 'dy0', y1: 'dy1', y2: 'dy2', y3: 'dy3' },
        params: { tpd: 1e-9, activeLow: true },
      },
    ],
  });

  // BCD = 12 (>9 with blankOver9) -> all off (mask 0)
  d.set('b0', 0, 0); d.set('b1', 0, 0); d.set('b2', 1, 0); d.set('b3', 1, 0);
  d.set('lt', 0, 0); d.set('bi', 0, 0);
  // DEC activeLow with da0=0, da1=X, en=1 -> dy1=1, dy3=1 (guaranteed inactive), dy0=X, dy2=X
  d.set('da0', 0, 0); d.set('da1', X, 0); d.set('den', 1, 0);
  d.advanceTo(5e-9);

  assert.equal(d.display('SEG').segments, 0);
  assert.equal(d.get('dy1'), ONE);
  assert.equal(d.get('dy3'), ONE);
  assert.equal(d.get('dy0'), X);
  assert.equal(d.get('dy2'), X);

  // Lamp test -> all 7 segments lit (0x7F -> '8')
  d.set('lt', 1, 5e-9);
  d.advanceTo(10e-9);
  assert.equal(d.display('SEG').hex, '8');

  // Blanking overrides lamp test -> segments 0
  d.set('bi', 1, 10e-9);
  d.advanceTo(15e-9);
  assert.equal(d.display('SEG').segments, 0);
});

test('determinism, d.signals object, CLOCK duty cycle, and LOGICIN live toggle', () => {
  function runOnce() {
    const d = createDigital({
      gates: [
        { id: 'CLK', type: 'CLOCK', outputs: ['clk'], params: { f: 1000, duty: 0.25 } },
        { id: 'IN1', type: 'LOGICIN', outputs: ['in1'], params: { value: 0 } },
        { id: 'AND1', type: 'AND', inputs: ['clk', 'in1'], outputs: ['y'], params: { tpd: 5e-9 } },
      ],
    });
    const ev1 = d.advanceTo(1.2e-3);
    d.setParam('IN1', 'value', 1);
    const ev2 = d.advanceTo(2.5e-3);
    return {
      events: [...ev1, ...ev2],
      signals: { ...d.signals },
      stats: d.stats(),
      vcd: d.toVCD({ date: '2026-11-25T00:00:00Z' }),
    };
  }

  const r1 = runOnce();
  const r2 = runOnce();
  assert.deepEqual(r1, r2);
  assert.equal(r1.signals.in1, ONE);
  // 25% duty at 1 kHz: low 0..0.75ms, high 0.75..1.0ms, low 1.0..1.75ms, high 1.75..2.0ms
  assert.equal(r1.signals.clk, ZERO); // at 2.5ms, clk is low (high starts at 2.75ms)
  assert.equal(r1.signals.y, ZERO);
});
