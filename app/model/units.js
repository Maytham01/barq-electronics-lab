/**
 * Engineering notation parser and formatter (CONTRACT §2).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 *
 * Conventions:
 * - SI units everywhere internally (V, A, Ω, F, H, s, Hz, W).
 * - Prefixes: f (1e-15), p (1e-12), n (1e-9), u / µ (1e-6), m (1e-3),
 *   k / K (1e3), meg / M (1e6), G (1e9), T (1e12).
 * - Note: BARQ deviates from SPICE: `m` = milli (1e-3), `M` and `meg` = mega (1e6).
 * - Latin digits (0–9) are always used in numbers and units.
 */

export const SI_PREFIXES = Object.freeze({
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  '\u00b5': 1e-6, // micro sign µ
  '\u03bc': 1e-6, // Greek small letter mu μ
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  meg: 1e6,
  M: 1e6,
  G: 1e9,
  T: 1e12,
});

const SI_EXPONENTS = Object.freeze({
  f: -15,
  p: -12,
  n: -9,
  u: -6,
  '\u00b5': -6,
  '\u03bc': -6,
  m: -3,
  k: 3,
  K: 3,
  meg: 6,
  M: 6,
  G: 9,
  T: 12,
});

function scaleDecimalStr(numStr, exp) {
  if (!exp) return Number(numStr);
  const eIdx = numStr.search(/[eE]/);
  if (eIdx === -1) {
    const val = Number(`${numStr}e${exp}`);
    return Number.isFinite(val) ? val : NaN;
  }
  const mant = numStr.slice(0, eIdx);
  const baseExp = Number(numStr.slice(eIdx + 1));
  const val = Number(`${mant}e${baseExp + exp}`);
  return Number.isFinite(val) ? val : NaN;
}

// Ordered from largest to smallest for formatting
const FORMAT_SCALES = [
  { exp: 12, prefix: 'T' },
  { exp: 9, prefix: 'G' },
  { exp: 6, prefix: 'M' },
  { exp: 3, prefix: 'k' },
  { exp: 0, prefix: '' },
  { exp: -3, prefix: 'm' },
  { exp: -6, prefix: '\u00b5' },
  { exp: -9, prefix: 'n' },
  { exp: -12, prefix: 'p' },
  { exp: -15, prefix: 'f' },
];

// Recognized unit suffixes that may trail an engineering number/prefix
const KNOWN_UNITS = new Set([
  'v', 'a', 'f', 'h', 's', 'hz', 'w', 'ω', 'ohm', 'ohms',
  'rad', 'deg', '°', '%', 'db', 'va', 'var', 'j', 'c',
]);

/**
 * Parse an engineering-notation string or number into a plain SI number.
 * Returns NaN if the input cannot be parsed cleanly.
 *
 * Examples:
 *   parseEng("4.7k")    -> 4700
 *   parseEng("4.7 kΩ")  -> 4700
 *   parseEng("1meg")    -> 1e6
 *   parseEng("2.2M")    -> 2.2e6
 *   parseEng("100mV")   -> 0.1
 *   parseEng("10uF")    -> 1e-5
 *   parseEng("4k7")     -> 4700
 *
 * @param {number|string} input
 * @returns {number}
 */
export function parseEng(input) {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : NaN;
  }
  if (typeof input !== 'string') return NaN;

  let str = input.trim().replace(/\u2212/g, '-'); // normalize Unicode minus
  if (!str) return NaN;

  // Support European/schematic shorthand like "4k7", "2M2", "1u5", "4R7"
  const shorthand = /^([+-]?\d+)([fpnuµμmkKMGTRr])(\d+)(?:\s*([a-zA-ZΩω°%]+))?$/.exec(str);
  if (shorthand) {
    const [, whole, prefix, frac, unitTail] = shorthand;
    if (unitTail && !KNOWN_UNITS.has(unitTail.toLowerCase())) return NaN;
    const exp = (prefix === 'R' || prefix === 'r') ? 0 : SI_EXPONENTS[prefix];
    return scaleDecimalStr(`${whole}.${frac}`, exp);
  }

  // Standard number + optional prefix + optional unit
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/.exec(str);
  if (!match) return NaN;

  const numStr = match[1];
  const base = Number(numStr);
  if (!Number.isFinite(base)) return NaN;

  const tail = match[2].trim();
  if (!tail) return base;

  // Check multi-char 'meg' prefix first (case-insensitive)
  if (/^meg/i.test(tail)) {
    const rest = tail.slice(3).trim();
    if (!rest || KNOWN_UNITS.has(rest.toLowerCase())) {
      return scaleDecimalStr(numStr, 6);
    }
    return NaN;
  }

  // Handle "ohm" / "ohms" / "Hz" / "deg" / "rad" / "dB" where first letter might look like a prefix?
  // Wait: 'o' is not a prefix, 'H' is not a prefix, 'd' is not a prefix, 'r' is not a prefix.
  // Only 'f', 'p', 'n', 'u', 'µ', 'μ', 'm', 'k', 'K', 'M', 'G', 'T' are prefixes.
  // Special care: "F" (Farad) vs "f" (femto); "M" (mega) vs "m" (milli).
  // What if tail is literally a standalone unit like "F" or "H" or "s" or "V" or "A" or "Hz"?
  if (KNOWN_UNITS.has(tail.toLowerCase()) && !SI_PREFIXES[tail]) {
    return base;
  }
  // Uppercase 'F' is Farad (unit), lowercase 'f' is femto (prefix)!
  if (tail === 'F') return base;

  const firstChar = tail[0];
  if (Object.prototype.hasOwnProperty.call(SI_EXPONENTS, firstChar)) {
    const exp = SI_EXPONENTS[firstChar];
    const rest = tail.slice(1).trim();
    if (!rest || KNOWN_UNITS.has(rest.toLowerCase())) {
      return scaleDecimalStr(numStr, exp);
    }
    return NaN;
  }

  return NaN;
}

/**
 * Format a numeric SI value in engineering notation.
 *
 * Examples:
 *   formatEng(4700, 'Ω')      -> "4.7 kΩ"
 *   formatEng(4700, '')       -> "4.7k"
 *   formatEng(0.00001, 'F')   -> "10 µF"
 *   formatEng(0, 'V')         -> "0 V"
 *
 * @param {number} value
 * @param {string} [unit='']
 * @param {number|{sigFigs?:number, ascii?:boolean}} [opts=3]
 * @returns {string}
 */
export function formatEng(value, unit = '', opts = 3) {
  const sigFigs = typeof opts === 'number' ? opts : (opts?.sigFigs ?? 3);
  const ascii = typeof opts === 'object' && opts !== null ? Boolean(opts.ascii) : false;
  const u = unit ?? '';

  if (typeof value !== 'number' || Number.isNaN(value)) {
    return u ? `NaN ${u}` : 'NaN';
  }
  if (!Number.isFinite(value)) {
    const s = value > 0 ? '∞' : '-∞';
    return u ? `${s} ${u}` : s;
  }
  if (value === 0) {
    return u ? `0 ${u}` : '0';
  }

  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const log10 = Math.log10(abs);
  // Compute engineering exponent multiple of 3 (using small epsilon for float imprecision like log10(1000)=3)
  let exp3 = Math.floor((log10 + 1e-12) / 3) * 3;

  // Handle rounding boundary (e.g. 999.9 -> 1000 with 3 sig figs)
  let scaled = abs / Math.pow(10, exp3);
  let roundedStr = formatSigFigs(scaled, sigFigs);
  if (Number(roundedStr) >= 1000) {
    exp3 += 3;
    scaled = abs / Math.pow(10, exp3);
    roundedStr = formatSigFigs(scaled, sigFigs);
  }

  const entry = FORMAT_SCALES.find((s) => s.exp === exp3);
  if (!entry) {
    // Outside [1e-15, 1e15): fall back to scientific notation
    const sci = abs.toPrecision(sigFigs).replace(/\.?0+(e|$)/, '$1');
    return u ? `${sign}${sci} ${u}` : `${sign}${sci}`;
  }

  let prefix = entry.prefix;
  if (ascii && prefix === '\u00b5') {
    prefix = 'u';
  }

  if (u) {
    return `${sign}${roundedStr} ${prefix}${u}`;
  }
  return `${sign}${roundedStr}${prefix}`;
}

/**
 * Format positive number >= 1 and < 1000 to `sigFigs` significant figures
 * without unnecessary trailing zeros after the decimal point.
 * @param {number} num
 * @param {number} sigFigs
 * @returns {string}
 */
function formatSigFigs(num, sigFigs) {
  const n = Math.max(1, Math.min(12, Math.floor(sigFigs)));
  const str = num.toPrecision(n);
  // toPrecision may output scientific notation if num >= 10^n (e.g., num=100, sigFigs=2 -> "1.0e+2")
  const fixed = str.includes('e') ? String(Number(str)) : str;
  if (fixed.includes('.')) {
    return fixed.replace(/\.?0+$/, '');
  }
  return fixed;
}
