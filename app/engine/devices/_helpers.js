/**
 * Shared math, parameter-parsing, and MNA stamping helpers for BARQ device models.
 * Pure ES module — zero DOM dependencies.
 */
import { parseEng } from '../../model/units.js';

export const EXP_LIMIT = 40;
export const EXP_AT_LIMIT = Math.exp(EXP_LIMIT);

/**
 * Parse numeric or engineering-notation string parameters while preserving +/-Infinity.
 * @param {unknown} val
 * @param {number} fallback
 * @returns {number}
 */
export function num(val, fallback = 0) {
  if (val === Infinity || val === -Infinity) return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (typeof val === 'string') {
    const parsed = parseEng(val);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

/**
 * Stamp a real two-terminal conductance `g` between MNA nodes `a` and `b`.
 */
export function stampConductance(s, a, b, g) {
  if (g === 0) return;
  s.G(a, a, g);
  s.G(a, b, -g);
  s.G(b, a, -g);
  s.G(b, b, g);
}

/**
 * Stamp a complex two-terminal admittance `re + j*im` between MNA nodes `a` and `b`.
 */
export function stampConductanceAC(s, a, b, re, im = 0) {
  if (re === 0 && im === 0) return;
  s.Gc(a, a, re, im);
  s.Gc(a, b, -re, -im);
  s.Gc(b, a, -re, -im);
  s.Gc(b, b, re, im);
}

/**
 * Stamp internal terminal series resistance `r` between external node `ext` and internal node `intNode`.
 * Returns the effective active terminal node index (`intNode` if `r > 0`, else `ext`).
 */
export function stampTerminalResistor(s, ext, intNode, r) {
  if (r > 0) {
    stampConductance(s, ext, intNode, 1 / r);
    return intNode;
  }
  s.G(intNode, intNode, 1);
  s.G(intNode, ext, -1);
  return ext;
}

/**
 * AC counterpart of `stampTerminalResistor`.
 */
export function stampTerminalResistorAC(s, ext, intNode, r) {
  if (r > 0) {
    stampConductanceAC(s, ext, intNode, 1 / r, 0);
    return intNode;
  }
  s.Gc(intNode, intNode, 1, 0);
  s.Gc(intNode, ext, -1, 0);
  return ext;
}

/**
 * Overflow-safe exponential with C1 linear continuation above EXP_LIMIT = 40.
 * @param {number} arg
 * @returns {{ val: number, deriv: number }}
 */
export function expSafe(arg) {
  if (arg <= EXP_LIMIT) {
    const e = Math.exp(arg);
    return { val: e, deriv: e };
  }
  return { val: EXP_AT_LIMIT * (1 + arg - EXP_LIMIT), deriv: EXP_AT_LIMIT };
}

/**
 * SPICE junction depletion charge `q` and capacitance `c` with linear extrapolation above FC*VJ.
 */
export function depletionQC(v, cjo, vj, m, fc = 0.5) {
  if (cjo <= 0) return { q: 0, c: 0 };
  const vfc = fc * vj;
  if (v < vfc) {
    const arg = 1 - v / vj;
    const s = Math.pow(arg, -m);
    return {
      c: cjo * s,
      q: ((cjo * vj) / (1 - m)) * (1 - arg * s),
    };
  }
  const f1 = (vj / (1 - m)) * (1 - Math.pow(1 - fc, 1 - m));
  const f2 = Math.pow(1 - fc, 1 + m);
  const f3 = 1 - fc * (1 + m);
  const dv = v - vfc;
  return {
    c: (cjo / f2) * (f3 + (m * v) / vj),
    q: cjo * f1 + (cjo / f2) * (f3 * dv + (m / (2 * vj)) * (v * v - vfc * vfc)),
  };
}

/**
 * C1 cubic smoothstep clamped to [0, 1].
 */
export function smoothStep(u) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return u * u * (3 - 2 * u);
}
