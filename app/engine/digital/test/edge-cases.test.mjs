import test from 'node:test';
import assert from 'node:assert/strict';
import { createDigital, encodeVcdId, toVCD, ZERO, ONE, X, Z } from '../index.js';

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

test('driven Z on sequential reset pins propagates X while unwired activeLow set/rst stays inactive', () => {
  const d = createDigital({
    gates: [
      { id: 'TRI', type: 'TRIBUF', pins: { a: 'ta', en: 'ten', y: 'z_rst' }, params: { tpd: 1e-9 } },
      { id: 'FF_Z', type: 'DFF', pins: { d: 'd', clk: 'clk', rst: 'z_rst', q: 'fq', qn: 'fqn' }, params: { tpd: 1e-9 } },
      { id: 'FF_AL', type: 'DFF', pins: { d: 'd', clk: 'clk', q: 'alq', qn: 'alqn' }, params: { tpd: 1e-9, activeLowSet: true, activeLowRst: true } },
      { id: 'CNT_Z', type: 'COUNTER4', pins: { clk: 'clk', rst: 'z_rst', q0: 'cq0', q1: 'cq1', q2: 'cq2', q3: 'cq3' }, params: { tpd: 1e-9 } },
      { id: 'SH_Z', type: 'SHIFT8', pins: { sin: 'd', clk: 'clk', rst: 'z_rst', q0: 'sq0', q1: 'sq1', q2: 'sq2', q3: 'sq3', q4: 'sq4', q5: 'sq5', q6: 'sq6', q7: 'sq7' }, params: { tpd: 1e-9 } },
      { id: 'REG_Z', type: 'REG4', pins: { d0: 'd', d1: 'd', d2: 'd', d3: 'd', clk: 'clk', rst: 'z_rst', q0: 'rq0', q1: 'rq1', q2: 'rq2', q3: 'rq3' }, params: { tpd: 1e-9 } },
    ],
  });

  d.set('ta', 1, 0);
  d.set('ten', 1, 0); // pulse z_rst = 1 to clear initial X from uninitialized TRIBUF
  d.set('d', 1, 0);
  d.set('clk', 0, 0);
  d.advanceTo(3e-9);
  d.set('ta', 0, 3e-9);
  d.advanceTo(5e-9);
  d.set('clk', 1, 5e-9);
  d.advanceTo(10e-9);

  assert.equal(d.get('fq'), ONE);
  assert.equal(d.get('alq'), ONE); // unwired activeLowSet/activeLowRst must stay inactive
  assert.equal(d.get('cq0'), ONE);
  assert.equal(d.get('sq0'), ONE);
  assert.equal(d.get('rq0'), ONE);

  // Disable TRIBUF -> z_rst = Z (driven high-Z) -> sequential elements must go X
  d.set('ten', 0, 10e-9);
  d.advanceTo(15e-9);
  assert.equal(d.get('z_rst'), Z);
  assert.equal(d.get('fq'), X);
  assert.equal(d.get('cq0'), X);
  assert.equal(d.get('sq0'), X);
  assert.equal(d.get('rq0'), X);
  assert.equal(d.get('alq'), ONE);
});

test('COUNTER4 syncReset, JKFF uncertain clock edges, and live delayMode switching', () => {
  const d = createDigital({
    gates: [
      { id: 'CNT', type: 'COUNTER4', inputs: ['clk', 'rst'], outputs: ['q0', 'q1', 'q2', 'q3'], params: { tpd: 2e-9, syncReset: true } },
      { id: 'JK', type: 'JKFF', inputs: ['j', 'k', 'jkclk'], outputs: ['jkq', 'jkqn'], params: { tpd: 2e-9 } },
      { id: 'B', type: 'BUF', inputs: ['bin'], outputs: ['bout'], params: { tpd: 10e-9 } },
    ],
  });

  d.set('clk', 0, 0);
  d.set('rst', 0, 0);
  d.set('jkclk', 0, 0);
  d.set('j', 0, 0);
  d.set('k', 0, 0);
  d.set('bin', 0, 0);
  d.advanceTo(15e-9);

  // Increment syncReset counter to 1
  d.set('clk', 1, 15e-9);
  d.advanceTo(20e-9);
  assert.equal(d.get('q0'), ONE);

  // Assert rst=1 while clk stays 1 -> syncReset counter must NOT reset until rising clock edge
  d.set('rst', 1, 20e-9);
  d.advanceTo(25e-9);
  assert.equal(d.get('q0'), ONE);

  d.set('clk', 0, 25e-9);
  d.advanceTo(30e-9);
  assert.equal(d.get('q0'), ONE);

  d.set('clk', 1, 30e-9);
  d.advanceTo(35e-9);
  assert.equal(d.get('q0'), ZERO);

  // JKFF with J=0, K=0 holds Q=0 on uncertain 0->X clock transition
  d.set('jkclk', X, 35e-9);
  d.advanceTo(40e-9);
  assert.equal(d.get('jkq'), ZERO);

  // With J=1, K=0, uncertain X->1 clock transition produces X
  d.set('j', 1, 40e-9);
  d.set('jkclk', 1, 45e-9);
  d.advanceTo(50e-9);
  assert.equal(d.get('jkq'), X);

  // Live delayMode switch: schedule transport pulse, then switch to inertial mid-flight
  d.setParam('B', 'delayMode', 'transport');
  d.set('bin', 1, 50e-9);
  d.set('bin', 0, 52e-9);
  d.advanceTo(55e-9);
  d.setParam('B', 'delayMode', 'inertial');
  const ev = d.advanceTo(70e-9).filter((e) => e.signal === 'bout');
  assert.equal(ev.length, 2);
  assert.equal(ev[0].value, ONE);
  assert.equal(ev[1].value, ZERO);
});

test('encodeVcdId multi-char encoding and empty signal name sanitization', () => {
  assert.equal(encodeVcdId(0), '!');
  assert.equal(encodeVcdId(93), '~');
  assert.equal(encodeVcdId(94), '!!');
  const vcd = toVCD({ '': { t: [0, 1e-9], y: [0, 1] } }, { timescale: '1ns', date: '2026-11-25T00:00:00Z' });
  assert.match(vcd, /\$var wire 1 ! sig_0 \$end/);
});

test('advanceTo(Infinity) drains finite pending events without corrupting queue or time', () => {
  const d = createDigital({
    gates: [
      { id: 'N1', type: 'NOT', inputs: ['a'], outputs: ['b'], params: { tpd: 5e-9 } },
      { id: 'N2', type: 'NOT', inputs: ['b'], outputs: ['c'], params: { tpd: 5e-9 } },
    ],
  });
  d.set('a', 1, 0);
  const drained = d.advanceTo(Infinity);
  assert.equal(d.get('c'), ONE);
  assert.equal(d.nextEventTime(), Infinity);
  assert.equal(Number.isFinite(d.time), true);
  assert.ok(drained.some((e) => e.signal === 'c' && e.value === ONE));

  // Empty queue drain also remains safe
  const emptyDrain = d.advanceTo(Infinity);
  assert.equal(emptyDrain.length, 0);
  assert.equal(Number.isFinite(d.time), true);
});
