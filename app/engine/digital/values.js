/**
 * 4-state IEEE-1364 style logic values and primitive operations.
 * Values: 0 = ZERO, 1 = ONE, 2 = X (unknown/conflict), 3 = Z (high-impedance).
 */

export const ZERO = 0;
export const ONE = 1;
export const X = 2;
export const Z = 3;

export const LOGIC = Object.freeze({ ZERO, ONE, X, Z });

const CHARS = ['0', '1', 'X', 'Z'];
const VCD_CHARS = ['0', '1', 'x', 'z'];

/**
 * Convert a 4-state numeric value to '0' | '1' | 'X' | 'Z'.
 * @param {number} v
 * @returns {string}
 */
export function toChar(v) {
  return CHARS[v] ?? 'X';
}

/**
 * Convert a 4-state numeric value to lowercase VCD character '0' | '1' | 'x' | 'z'.
 * @param {number} v
 * @returns {string}
 */
export function toVcdChar(v) {
  return VCD_CHARS[v] ?? 'x';
}

/**
 * Normalize a logic literal (0, 1, 2, 3, '0', '1', 'X', 'x', 'Z', 'z', boolean) to 0..3.
 * @param {number|string|boolean} v
 * @returns {number}
 */
export function parseLogic(v) {
  if (v === 0 || v === false || v === '0') return ZERO;
  if (v === 1 || v === true || v === '1') return ONE;
  if (v === 2 || v === 'x' || v === 'X') return X;
  if (v === 3 || v === 'z' || v === 'Z') return Z;
  return X;
}

/**
 * Resolve two 4-state driver values onto a single net.
 * Z yields to any other driver; conflicting 0 and 1 yield X; X dominates non-Z.
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
export function resolvePair(a, b) {
  if (a === Z) return b;
  if (b === Z) return a;
  if (a === b) return a;
  return X;
}

/**
 * Resolve an array or typed array slice of driver values.
 * @param {ArrayLike<number>} vals
 * @param {number} [len=vals.length]
 * @returns {number}
 */
export function resolveDrivers(vals, len = vals.length) {
  let acc = Z;
  for (let i = 0; i < len; i++) {
    const v = vals[i];
    if (v === Z) continue;
    if (acc === Z) {
      acc = v;
    } else if (acc !== v) {
      return X;
    }
    if (acc === X) return X;
  }
  return acc;
}

/**
 * 4-state NOT: 0->1, 1->0, X/Z->X.
 * @param {number} a
 * @returns {number}
 */
export function not4(a) {
  if (a === ZERO) return ONE;
  if (a === ONE) return ZERO;
  return X;
}

/**
 * 4-state BUF: 0->0, 1->1, X/Z->X.
 * @param {number} a
 * @returns {number}
 */
export function buf4(a) {
  return a === ZERO || a === ONE ? a : X;
}

/**
 * 4-state tri-state buffer (active-high enable unless activeLow=true).
 * @param {number} a
 * @param {number} en
 * @param {boolean} [activeLow=false]
 * @returns {number}
 */
export function tristate4(a, en, activeLow = false) {
  const e = activeLow ? not4(en) : en;
  if (e === ZERO) return Z;
  if (e === ONE) return buf4(a);
  return X;
}

/**
 * N-input 4-state AND (controlling value 0).
 * @param {ArrayLike<number>} inputs
 * @param {number} [len=inputs.length]
 * @returns {number}
 */
export function and4(inputs, len = inputs.length) {
  let hasUnknown = false;
  for (let i = 0; i < len; i++) {
    const v = inputs[i];
    if (v === ZERO) return ZERO;
    if (v !== ONE) hasUnknown = true;
  }
  return hasUnknown ? X : ONE;
}

/**
 * N-input 4-state NAND.
 * @param {ArrayLike<number>} inputs
 * @param {number} [len=inputs.length]
 * @returns {number}
 */
export function nand4(inputs, len = inputs.length) {
  return not4(and4(inputs, len));
}

/**
 * N-input 4-state OR (controlling value 1).
 * @param {ArrayLike<number>} inputs
 * @param {number} [len=inputs.length]
 * @returns {number}
 */
export function or4(inputs, len = inputs.length) {
  let hasUnknown = false;
  for (let i = 0; i < len; i++) {
    const v = inputs[i];
    if (v === ONE) return ONE;
    if (v !== ZERO) hasUnknown = true;
  }
  return hasUnknown ? X : ZERO;
}

/**
 * N-input 4-state NOR.
 * @param {ArrayLike<number>} inputs
 * @param {number} [len=inputs.length]
 * @returns {number}
 */
export function nor4(inputs, len = inputs.length) {
  return not4(or4(inputs, len));
}

/**
 * N-input 4-state XOR (odd parity).
 * @param {ArrayLike<number>} inputs
 * @param {number} [len=inputs.length]
 * @returns {number}
 */
export function xor4(inputs, len = inputs.length) {
  let parity = 0;
  for (let i = 0; i < len; i++) {
    const v = inputs[i];
    if (v !== ZERO && v !== ONE) return X;
    parity ^= v;
  }
  return parity;
}

/**
 * N-input 4-state XNOR (even parity).
 * @param {ArrayLike<number>} inputs
 * @param {number} [len=inputs.length]
 * @returns {number}
 */
export function xnor4(inputs, len = inputs.length) {
  return not4(xor4(inputs, len));
}
