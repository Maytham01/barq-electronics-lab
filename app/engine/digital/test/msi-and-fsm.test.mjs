import test from 'node:test';
import assert from 'node:assert/strict';
import { createDigital, ZERO, ONE, X, Z } from '../index.js';

test('ADDER4 exhaustive 512-case test and X-propagation isolation', () => {
  const d = createDigital({
    gates: [
      {
        id: 'ADD',
        type: 'ADDER4',
        inputs: ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3', 'cin'],
        outputs: ['s0', 's1', 's2', 's3', 'cout'],
        params: { tpd: 5e-9 },
      },
    ],
  });

  let t = 0;
  for (let a = 0; a < 16; a++) {
    for (let b = 0; b < 16; b++) {
      for (let cin = 0; cin <= 1; cin++) {
        for (let i = 0; i < 4; i++) {
          d.set(`a${i}`, (a >> i) & 1, t);
          d.set(`b${i}`, (b >> i) & 1, t);
        }
        d.set('cin', cin, t);
        t += 10e-9;
        d.advanceTo(t);

        const expected = a + b + cin;
        const got =
          d.get('s0') +
          (d.get('s1') << 1) +
          (d.get('s2') << 2) +
          (d.get('s3') << 3) +
          (d.get('cout') << 4);
        assert.equal(got, expected, `ADDER4 ${a} + ${b} + ${cin}`);
      }
    }
  }

  // X on MSB a3 must NOT corrupt lower bits s0..s2
  for (let i = 0; i < 3; i++) {
    d.set(`a${i}`, 1, t);
    d.set(`b${i}`, 0, t);
  }
  d.set('a3', X, t);
  d.set('b3', 0, t);
  d.set('cin', 0, t);
  t += 10e-9;
  d.advanceTo(t);
  assert.equal(d.get('s0'), ONE);
  assert.equal(d.get('s1'), ONE);
  assert.equal(d.get('s2'), ONE);
  assert.equal(d.get('s3'), X);
  assert.equal(d.get('cout'), ZERO); // a3=X, b3=0, c3=0 -> cout guaranteed 0!
});

test('COMP4 exhaustive 256-case comparison and MSB X-dominance', () => {
  const d = createDigital({
    gates: [
      {
        id: 'CMP',
        type: 'COMP4',
        inputs: ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3'],
        outputs: ['gt', 'eq', 'lt'],
        params: { tpd: 5e-9 },
      },
    ],
  });

  let t = 0;
  for (let a = 0; a < 16; a++) {
    for (let b = 0; b < 16; b++) {
      for (let i = 0; i < 4; i++) {
        d.set(`a${i}`, (a >> i) & 1, t);
        d.set(`b${i}`, (b >> i) & 1, t);
      }
      t += 10e-9;
      d.advanceTo(t);
      assert.equal(d.get('gt'), a > b ? ONE : ZERO);
      assert.equal(d.get('eq'), a === b ? ONE : ZERO);
      assert.equal(d.get('lt'), a < b ? ONE : ZERO);
    }
  }

  // If a3=1, b3=0, lower X bits cannot change A > B
  d.set('a3', 1, t); d.set('b3', 0, t);
  d.set('a0', X, t); d.set('b0', X, t);
  t += 10e-9;
  d.advanceTo(t);
  assert.equal(d.get('gt'), ONE);
  assert.equal(d.get('eq'), ZERO);
  assert.equal(d.get('lt'), ZERO);
});

test('MUX2, MUX4, DEC2TO4, SHIFT8, and REG4', () => {
  const d = createDigital({
    gates: [
      { id: 'M2', type: 'MUX2', pins: { d0: 'm2_0', d1: 'm2_1', s: 'm2_s', y: 'm2_y' }, params: { tpd: 2e-9 } },
      { id: 'M4', type: 'MUX4', pins: { d0: 'm4_0', d1: 'm4_1', d2: 'm4_2', d3: 'm4_3', s0: 'm4_s0', s1: 'm4_s1', y: 'm4_y' }, params: { tpd: 2e-9 } },
      { id: 'DEC', type: 'DEC2TO4', pins: { a0: 'da0', a1: 'da1', en: 'den', y0: 'dy0', y1: 'dy1', y2: 'dy2', y3: 'dy3' }, params: { tpd: 2e-9 } },
      { id: 'SR8', type: 'SHIFT8', inputs: ['sin', 'clk', 'rst'], outputs: ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'], params: { tpd: 2e-9 } },
      { id: 'R4', type: 'REG4', inputs: ['r_d0', 'r_d1', 'r_d2', 'r_d3', 'clk', 'r_en', 'rst'], outputs: ['rq0', 'rq1', 'rq2', 'rq3'], params: { tpd: 2e-9 } },
    ],
  });

  d.set('m2_0', 1, 0); d.set('m2_1', 1, 0); d.set('m2_s', X, 0);
  d.set('m4_0', 0, 0); d.set('m4_1', 1, 0); d.set('m4_2', 0, 0); d.set('m4_3', 1, 0);
  d.set('m4_s0', 1, 0); d.set('m4_s1', X, 0); // selects among d1=1, d3=1 -> must agree to 1!
  d.set('den', 1, 0); d.set('da0', 0, 0); d.set('da1', 1, 0);
  d.set('clk', 0, 0); d.set('rst', 0, 0);
  d.set('sin', 1, 0);
  d.set('r_d0', 1, 0); d.set('r_d1', 0, 0); d.set('r_d2', 1, 0); d.set('r_d3', 1, 0); d.set('r_en', 1, 0);
  d.advanceTo(5e-9);

  assert.equal(d.get('m2_y'), ONE);
  assert.equal(d.get('m4_y'), ONE);
  assert.equal(d.get('dy0'), ZERO);
  assert.equal(d.get('dy1'), ZERO);
  assert.equal(d.get('dy2'), ONE);
  assert.equal(d.get('dy3'), ZERO);

  // Shift in 1, 0, 1, 1 (4 clock edges) and latch REG4 then disable REG4
  const pattern = [1, 0, 1, 1];
  let t = 10e-9;
  for (let i = 0; i < pattern.length; i++) {
    d.set('sin', pattern[i], t);
    d.set('clk', 1, t + 5e-9);
    if (i === 0) {
      // Load REG4 on first edge (1101)
    } else {
      d.set('r_en', 0, t);
      d.set('r_d0', 0, t);
    }
    d.set('clk', 0, t + 10e-9);
    t += 20e-9;
  }
  d.advanceTo(t);

  // After shifting 1,0,1,1 into q0: q0=1, q1=1, q2=0, q3=1
  assert.equal(d.get('s0'), ONE);
  assert.equal(d.get('s1'), ONE);
  assert.equal(d.get('s2'), ZERO);
  assert.equal(d.get('s3'), ONE);
  assert.equal(d.get('s4'), ZERO);

  // REG4 held 1101 from first edge
  assert.equal(d.get('rq0'), ONE);
  assert.equal(d.get('rq1'), ZERO);
  assert.equal(d.get('rq2'), ONE);
  assert.equal(d.get('rq3'), ONE);

  // Disable decoder
  d.set('den', 0, t);
  d.advanceTo(t + 5e-9);
  assert.equal(d.get('dy2'), ZERO);
});

test('COUNTER4 + BCD7SEG + SEG7 display() and CLOCK live parameter change', () => {
  const d = createDigital({
    gates: [
      { id: 'CLK', type: 'CLOCK', outputs: ['clk'], params: { f: 1000, duty: 0.5 } },
      { id: 'CNT', type: 'COUNTER4', inputs: ['clk'], outputs: ['q0', 'q1', 'q2', 'q3'], params: { tpd: 5e-9 } },
      { id: 'DEC', type: 'BCD7SEG', inputs: ['q0', 'q1', 'q2', 'q3'], outputs: ['sa', 'sb', 'sc', 'sd', 'se', 'sf', 'sg'], params: { tpd: 5e-9 } },
      { id: 'DISP', type: 'SEG7', inputs: ['sa', 'sb', 'sc', 'sd', 'se', 'sf', 'sg'], params: { common: 'cathode' } },
      { id: 'OUT0', type: 'LOGICOUT', inputs: ['q0'] },
    ],
  });

  // At t = 20ns (after comb settle), counter=0 -> SEG7 shows '0'
  d.advanceTo(20e-9);
  assert.equal(d.display('DISP').hex, '0');
  assert.equal(d.display('OUT0').lit, false);

  // At 1 kHz, rising edges at 0.5ms, 1.5ms, 2.5ms, 3.5ms, 4.5ms -> count = 5
  d.advanceTo(4.6e-3);
  assert.equal(d.display('DISP').hex, '5');
  assert.equal(d.display('OUT0').lit, true);
  assert.equal(d.display('DISP').segments, 0b1101101);
  assert.deepEqual(d.display('DISP').bits, { a: true, b: false, c: true, d: true, e: false, f: true, g: true });

  // Live change clock frequency to 10 kHz (T = 100us) -> edges at 4.70, 4.80, 4.90, 5.00ms -> count = 9 after gate tpd
  d.setParam('CLK', 'f', 10000);
  d.advanceTo(5.0e-3 + 20e-9);
  assert.equal(d.display('DISP').hex, '9');

  // Reset restores count 0 deterministically
  d.reset();
  d.advanceTo(20e-9);
  assert.equal(d.display('DISP').hex, '0');
});

test('Traffic-light FSM (Green -> Yellow -> Red -> Green) and VCD export', () => {
  // 2-bit state (S1, S0): 00=Green, 01=Yellow, 10=Red, (11->00 recovery)
  // Next state: D0 = ~S1 & ~S0, D1 = ~S1 & S0
  // Outputs: G = ~S1 & ~S0, Y = ~S1 & S0, R = S1 & ~S0
  const d = createDigital({
    gates: [
      { id: 'CLK', type: 'CLOCK', outputs: ['clk'], params: { f: 1, duty: 0.5 } }, // edges at 0.5s, 1.5s, 2.5s, 3.5s...
      { id: 'FF0', type: 'DFF', inputs: ['d0', 'clk'], outputs: ['s0', 's0n'], params: { tpd: 10e-9 } },
      { id: 'FF1', type: 'DFF', inputs: ['d1', 'clk'], outputs: ['s1', 's1n'], params: { tpd: 10e-9 } },
      { id: 'G_AND', type: 'AND', inputs: ['s1n', 's0n'], outputs: ['green'], params: { tpd: 5e-9 } },
      { id: 'Y_AND', type: 'AND', inputs: ['s1n', 's0'], outputs: ['yellow'], params: { tpd: 5e-9 } },
      { id: 'R_AND', type: 'AND', inputs: ['s1', 's0n'], outputs: ['red'], params: { tpd: 5e-9 } },
      { id: 'D0_BUF', type: 'BUF', inputs: ['green'], outputs: ['d0'], params: { tpd: 2e-9 } },
      { id: 'D1_BUF', type: 'BUF', inputs: ['yellow'], outputs: ['d1'], params: { tpd: 2e-9 } },
      { id: 'LG', type: 'LOGICOUT', inputs: ['green'] },
      { id: 'LY', type: 'LOGICOUT', inputs: ['yellow'] },
      { id: 'LR', type: 'LOGICOUT', inputs: ['red'] },
    ],
  });

  const observed = [];
  const sampleTimes = [0.1, 0.6, 1.6, 2.6, 3.6, 4.6];
  for (const t of sampleTimes) {
    d.advanceTo(t);
    observed.push({
      g: d.display('LG').lit,
      y: d.display('LY').lit,
      r: d.display('LR').lit,
    });
  }

  assert.deepEqual(observed, [
    { g: true,  y: false, r: false }, // t=0.1s: Green (00)
    { g: false, y: true,  r: false }, // t=0.6s: Yellow (01)
    { g: false, y: false, r: true  }, // t=1.6s: Red (10)
    { g: true,  y: false, r: false }, // t=2.6s: Green (00)
    { g: false, y: true,  r: false }, // t=3.6s: Yellow (01)
    { g: false, y: false, r: true  }, // t=4.6s: Red (10)
  ]);

  const vcd = d.toVCD({ timescale: '1ms' });
  assert.match(vcd, /\$timescale 1ms \$end/);
  assert.match(vcd, /\$var wire 1 .+ green \$end/);
  assert.match(vcd, /\$dumpvars/);
  assert.match(vcd, /#500/);
});
