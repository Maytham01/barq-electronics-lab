import test from 'node:test';
import assert from 'node:assert/strict';
import { createDigital, ZERO, ONE, X, Z } from '../index.js';

function evalComb(gateSpec, assignments, tpd = 10e-9) {
  const d = createDigital({ gates: [{ id: 'G1', ...gateSpec, params: { ...(gateSpec.params || {}), tpd } }] });
  for (const [sig, val] of Object.entries(assignments)) {
    d.set(sig, val, 0);
  }
  d.advanceTo(tpd + 1e-9);
  return d;
}

test('2-input gates 4-state truth tables and controlling values', () => {
  const vals = [ZERO, ONE, X, Z];
  const expected = {
    AND: (a, b) => (a === ZERO || b === ZERO) ? ZERO : (a === ONE && b === ONE ? ONE : X),
    OR:  (a, b) => (a === ONE || b === ONE) ? ONE : (a === ZERO && b === ZERO ? ZERO : X),
    NAND: (a, b) => {
      if (a === ZERO || b === ZERO) return ONE;
      return (a === ONE && b === ONE) ? ZERO : X;
    },
    NOR: (a, b) => {
      if (a === ONE || b === ONE) return ZERO;
      return (a === ZERO && b === ZERO) ? ONE : X;
    },
    XOR: (a, b) => ((a === ZERO || a === ONE) && (b === ZERO || b === ONE)) ? (a ^ b) : X,
    XNOR: (a, b) => ((a === ZERO || a === ONE) && (b === ZERO || b === ONE)) ? ((a ^ b) ^ 1) : X,
  };

  for (const [type, fn] of Object.entries(expected)) {
    for (const a of vals) {
      for (const b of vals) {
        const d = evalComb({ type, inputs: ['A', 'B'], outputs: ['Y'] }, { A: a, B: b });
        assert.equal(d.get('Y'), fn(a, b), `${type}(${a}, ${b})`);
      }
    }
  }
});

test('multi-input gates (3 to 8 inputs) via inputs array and named pins', () => {
  for (let n = 3; n <= 8; n++) {
    const inSigs = Array.from({ length: n }, (_, i) => `I${i}`);
    const pinMap = {};
    const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    inSigs.forEach((s, i) => { pinMap[letters[i]] = s; });
    pinMap.y = 'Y';

    const allOnes = Object.fromEntries(inSigs.map((s) => [s, ONE]));
    const dAnd = evalComb({ type: 'AND', pins: pinMap }, allOnes);
    assert.equal(dAnd.get('Y'), ONE, `AND-${n} all 1s`);

    const oneZero = { ...allOnes, [inSigs[n - 1]]: ZERO };
    const dAndZero = evalComb({ type: 'AND', pins: pinMap }, oneZero);
    assert.equal(dAndZero.get('Y'), ZERO, `AND-${n} with last input 0`);

    const allZeros = Object.fromEntries(inSigs.map((s) => [s, ZERO]));
    const dOr = evalComb({ type: 'OR', inputs: inSigs, outputs: ['Y'] }, allZeros);
    assert.equal(dOr.get('Y'), ZERO, `OR-${n} all 0s`);

    const dXorOdd = evalComb({ type: 'XOR', inputs: inSigs, outputs: ['Y'] }, { ...allZeros, I0: ONE, I1: ONE, I2: ONE });
    assert.equal(dXorOdd.get('Y'), ONE, `XOR-${n} odd parity`);

    const dXnorOdd = evalComb({ type: 'XNOR', inputs: inSigs, outputs: ['Y'] }, { ...allZeros, I0: ONE, I1: ONE, I2: ONE });
    assert.equal(dXnorOdd.get('Y'), ZERO, `XNOR-${n} odd parity`);
  }
});

test('NOT, BUF, and TRIBUF truth tables', () => {
  for (const [inp, expNot, expBuf] of [[ZERO, ONE, ZERO], [ONE, ZERO, ONE], [X, X, X], [Z, X, X]]) {
    assert.equal(evalComb({ type: 'NOT', inputs: ['A'], outputs: ['Y'] }, { A: inp }).get('Y'), expNot);
    assert.equal(evalComb({ type: 'BUF', inputs: ['A'], outputs: ['Y'] }, { A: inp }).get('Y'), expBuf);
  }

  assert.equal(evalComb({ type: 'TRIBUF', inputs: ['A', 'EN'], outputs: ['Y'] }, { A: ONE, EN: ZERO }).get('Y'), Z);
  assert.equal(evalComb({ type: 'TRIBUF', inputs: ['A', 'EN'], outputs: ['Y'] }, { A: ZERO, EN: ZERO }).get('Y'), Z);
  assert.equal(evalComb({ type: 'TRIBUF', inputs: ['A', 'EN'], outputs: ['Y'] }, { A: ONE, EN: ONE }).get('Y'), ONE);
  assert.equal(evalComb({ type: 'TRIBUF', inputs: ['A', 'EN'], outputs: ['Y'] }, { A: ZERO, EN: ONE }).get('Y'), ZERO);
  assert.equal(evalComb({ type: 'TRIBUF', inputs: ['A', 'EN'], outputs: ['Y'] }, { A: ONE, EN: X }).get('Y'), X);
  assert.equal(evalComb({ type: 'TRIBUF', inputs: ['A', 'EN'], outputs: ['Y'] }, { A: ONE, EN: Z }).get('Y'), X);
});

test('X/Z multi-driver bus resolution and tri-state multiplexing', () => {
  const d = createDigital({
    gates: [
      { id: 'T1', type: 'TRIBUF', inputs: ['D1', 'E1'], outputs: ['BUS'], params: { tpd: 5e-9 } },
      { id: 'T2', type: 'TRIBUF', inputs: ['D2', 'E2'], outputs: ['BUS'], params: { tpd: 5e-9 } },
    ],
  });

  // Both disabled -> Z
  d.set('D1', 1, 0); d.set('E1', 0, 0);
  d.set('D2', 0, 0); d.set('E2', 0, 0);
  d.advanceTo(10e-9);
  assert.equal(d.get('BUS'), Z);

  // T1 enabled -> BUS = 1
  d.set('E1', 1, 10e-9);
  d.advanceTo(20e-9);
  assert.equal(d.get('BUS'), ONE);

  // Both enabled with opposing values (1 vs 0) -> X conflict
  d.set('E2', 1, 20e-9);
  d.advanceTo(30e-9);
  assert.equal(d.get('BUS'), X);

  // Both enabled with SAME value (0 vs 0) -> resolves cleanly to 0
  d.set('D1', 0, 30e-9);
  d.advanceTo(40e-9);
  assert.equal(d.get('BUS'), ZERO);

  // External d.set conflict on BUS
  d.set('BUS', 1, 40e-9);
  d.advanceTo(45e-9);
  assert.equal(d.get('BUS'), X);

  // Release external driver back to Z -> BUS recovers to 0
  d.set('BUS', Z, 50e-9);
  d.advanceTo(55e-9);
  assert.equal(d.get('BUS'), ZERO);
});

test('cross-coupled NOR SR latch resolves out of initial X state', () => {
  const d = createDigital({
    gates: [
      { id: 'U1', type: 'NOR', inputs: ['R', 'QN'], outputs: ['Q'], params: { tpd: 10e-9 } },
      { id: 'U2', type: 'NOR', inputs: ['S', 'Q'], outputs: ['QN'], params: { tpd: 10e-9 } },
    ],
  });

  // Initially S=0, R=0 -> loop starts X
  d.set('S', 0, 0);
  d.set('R', 0, 0);
  d.advanceTo(30e-9);
  assert.equal(d.get('Q'), X);
  assert.equal(d.get('QN'), X);

  // Pulse S=1 -> QN=0 at +10ns, Q=1 at +20ns
  d.set('S', 1, 30e-9);
  d.advanceTo(60e-9);
  assert.equal(d.get('QN'), ZERO);
  assert.equal(d.get('Q'), ONE);

  // Drop S=0 -> latches Q=1, QN=0
  d.set('S', 0, 60e-9);
  d.advanceTo(90e-9);
  assert.equal(d.get('Q'), ONE);
  assert.equal(d.get('QN'), ZERO);

  // Pulse R=1 -> Q=0, QN=1
  d.set('R', 1, 90e-9);
  d.advanceTo(120e-9);
  assert.equal(d.get('Q'), ZERO);
  assert.equal(d.get('QN'), ONE);
});
