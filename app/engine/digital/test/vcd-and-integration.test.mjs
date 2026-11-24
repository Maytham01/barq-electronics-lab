import test from 'node:test';
import assert from 'node:assert/strict';
import { createDigital, toVCD, ZERO, ONE, X, Z } from '../index.js';

test('standalone toVCD supports A08 signal map, wrapper object, digital instance, transition array, and empty input', () => {
  // 1. A08 logic-panel.js shape: { [ch]: { t: Float64Array, y: Float32Array } }
  const signalsMap = {
    CLK: {
      t: new Float64Array([0, 5e-9, 10e-9, 15e-9, 20e-9]),
      y: new Float32Array([0, 0, 1, 1, 0]),
    },
    DATA: {
      t: new Float64Array([0, 12e-9, 18e-9]),
      y: new Float32Array([2, 1, 3]), // X -> 1 -> Z
    },
  };
  const vcdA08 = toVCD(signalsMap, { timescale: '1ns', date: '2026-11-25T00:00:00Z' });
  assert.match(vcdA08, /\$timescale 1ns \$end/);
  assert.match(vcdA08, /\$var wire 1 ! CLK \$end/);
  assert.match(vcdA08, /\$var wire 1 " DATA \$end/);
  assert.match(vcdA08, /\$dumpvars\n0!\nx"\n\$end/);
  assert.match(vcdA08, /#10\n1!/);
  assert.match(vcdA08, /#12\n1"/);
  assert.match(vcdA08, /#18\nz"/);
  assert.match(vcdA08, /#20\n0!/);
  // Redundant sample at t=5ns (0->0) and t=15ns (1->1) must be deduplicated
  assert.doesNotMatch(vcdA08, /#5\n/);
  assert.doesNotMatch(vcdA08, /#15\n/);

  // 2. Wrapper object shape: { signals, timescale, moduleName }
  const vcdWrap = toVCD({
    signals: { A: { t: [0, 1e-6], y: ['0', '1'] } },
    timescale: '1us',
    moduleName: 'logic_analyzer',
    date: '2026-11-25T00:00:00Z',
  });
  assert.match(vcdWrap, /\$scope module logic_analyzer \$end/);
  assert.match(vcdWrap, /\$timescale 1us \$end/);
  assert.match(vcdWrap, /#1\n1!/);

  // 3. Digital instance delegation & transition array shape
  const d = createDigital({
    gates: [{ id: 'N1', type: 'NOT', inputs: ['IN'], outputs: ['OUT'], params: { tpd: 5e-9 } }],
  });
  d.set('IN', 0, 0);
  const events = d.advanceTo(20e-9);
  const vcdInst = toVCD(d, { timescale: '1ns', date: '2026-11-25T00:00:00Z' });
  const vcdEvents = toVCD(events, { timescale: '1ns', date: '2026-11-25T00:00:00Z' });
  assert.match(vcdInst, /#0\n0!/);
  assert.match(vcdInst, /#5\n1"/);
  assert.match(vcdEvents, /#0\n0!/);
  assert.match(vcdEvents, /#5\n1"/);

  // 4. Empty signals map produces valid header
  const vcdEmpty = toVCD({}, { timescale: '1ns', date: '2026-11-25T00:00:00Z' });
  assert.match(vcdEmpty, /\$enddefinitions \$end\n\$dumpvars\n\$end\n$/);
});

test('undriven singleton optional-pin nets use PIN_SPECS defaults while driven Z propagates X', () => {
  const d = createDigital({
    gates: [
      {
        id: 'BCD',
        type: 'BCD7SEG',
        pins: { d0: 'b0', d1: 'b1', d2: 'b2', d3: 'b3', lt: 'float_lt', bi: 'float_bi', a: 'sa', b: 'sb', c: 'sc', d: 'sd', e: 'se', f: 'sf', g: 'sg' },
        params: { tpd: 1e-9 },
      },
      { id: 'SEG', type: 'SEG7', pins: { a: 'sa', b: 'sb', c: 'sc', d: 'sd', e: 'se', f: 'sf', g: 'sg' } },
      { id: 'DEC', type: 'DEC2TO4', pins: { a0: 'da0', a1: 'da1', en: 'float_en', y0: 'dy0', y1: 'dy1', y2: 'dy2', y3: 'dy3' }, params: { tpd: 1e-9 } },
      { id: 'ADD', type: 'ADDER4', pins: { a0: 'aa0', a1: 'aa1', a2: 'aa2', a3: 'aa3', b0: 'ab0', b1: 'ab1', b2: 'ab2', b3: 'ab3', cin: 'float_cin', s0: 'as0', s1: 'as1', s2: 'as2', s3: 'as3', cout: 'acout' }, params: { tpd: 1e-9 } },
      { id: 'REG', type: 'REG4', pins: { d0: 'rd0', d1: 'rd1', d2: 'rd2', d3: 'rd3', clk: 'rclk', en: 'float_ren', rst: 'float_rrst', q0: 'rq0', q1: 'rq1', q2: 'rq2', q3: 'rq3' }, params: { tpd: 1e-9 } },
      // ADDER4 whose cin IS driven by a disabled TRIBUF (driver exists -> Z must propagate X)
      { id: 'TRI', type: 'TRIBUF', pins: { a: 'tri_a', en: 'tri_en', y: 'tri_cin' }, params: { tpd: 1e-9 } },
      { id: 'ADDZ', type: 'ADDER4', pins: { a0: 'aa0', a1: 'aa1', a2: 'aa2', a3: 'aa3', b0: 'ab0', b1: 'ab1', b2: 'ab2', b3: 'ab3', cin: 'tri_cin', s0: 'zs0', s1: 'zs1', s2: 'zs2', s3: 'zs3', cout: 'zcout' }, params: { tpd: 1e-9 } },
    ],
  });

  // BCD = 7
  d.set('b0', 1, 0); d.set('b1', 1, 0); d.set('b2', 1, 0); d.set('b3', 0, 0);
  // DEC = 2
  d.set('da0', 0, 0); d.set('da1', 1, 0);
  // ADD = 3 + 4 = 7 (cin defaults to 0)
  d.set('aa0', 1, 0); d.set('aa1', 1, 0); d.set('aa2', 0, 0); d.set('aa3', 0, 0);
  d.set('ab0', 0, 0); d.set('ab1', 0, 0); d.set('ab2', 1, 0); d.set('ab3', 0, 0);
  // TRIBUF disabled -> tri_cin = Z -> ADDZ.s0 = X
  d.set('tri_a', 1, 0); d.set('tri_en', 0, 0);
  // REG4 load 1010 (5) on rising clock
  d.set('rd0', 1, 0); d.set('rd1', 0, 0); d.set('rd2', 1, 0); d.set('rd3', 0, 0);
  d.set('rclk', 0, 0);
  d.advanceTo(5e-9);
  d.set('rclk', 1, 5e-9);
  d.advanceTo(10e-9);

  assert.equal(d.display('SEG').hex, '7');
  assert.equal(d.get('dy2'), ONE);
  assert.equal(d.get('dy0'), ZERO);
  assert.equal(d.get('as0'), ONE);
  assert.equal(d.get('as1'), ONE);
  assert.equal(d.get('as2'), ONE);
  assert.equal(d.get('as3'), ZERO);
  assert.equal(d.get('acout'), ZERO);
  assert.equal(d.get('zs0'), X);
  assert.equal(d.get('rq0'), ONE);
  assert.equal(d.get('rq1'), ZERO);
  assert.equal(d.get('rq2'), ONE);
  assert.equal(d.get('rq3'), ZERO);
});

test('DFF zero-delay hold violation at same timestamp and CLOCK live duty=0/1 & f=0 pause/resume', () => {
  const d = createDigital({
    gates: [
      { id: 'CLK', type: 'CLOCK', outputs: ['clk'], params: { f: 1000, duty: 0.5 } },
      { id: 'FF', type: 'DFF', inputs: ['d', 'clk'], outputs: ['q', 'qn'], params: { tpd: 5e-9, thold: 2e-9 } },
    ],
  });

  d.set('d', 1, 0);
  d.advanceTo(0.4e-3);
  // Rising edge at 0.5ms; toggle d at the exact same timestamp 0.5ms AFTER the edge -> hold violation
  d.advanceTo(0.5e-3);
  assert.equal(d.get('clk'), ONE);
  d.set('d', 0, 0.5e-3);
  d.advanceTo(0.5e-3 + 10e-9);
  assert.equal(d.get('q'), X);
  assert.equal(d.stats().setupViolations, 1);

  // Pause clock with f=0, then set duty=1 and resume with f=2000
  d.setParam('CLK', 'f', 0);
  assert.equal(d.nextEventTime(), Infinity);

  d.setParam('CLK', 'duty', 1);
  d.setParam('CLK', 'f', 2000);
  d.advanceTo(1e-3);
  assert.equal(d.get('clk'), ONE);

  d.setParam('CLK', 'duty', 0);
  d.advanceTo(1.1e-3);
  assert.equal(d.get('clk'), ZERO);

  d.setParam('CLK', 'duty', 0.5);
  assert.ok(Number.isFinite(d.nextEventTime()));
});
