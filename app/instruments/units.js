/**
 * Engineering unit formatting & parsing utilities (CONTRACT §2 compliant).
 * Pure JS (Node 22 + Browser), zero dependencies, Latin digits always.
 */

const SI_PREFIXES = [
  { exp: 12, sym: 'T', factor: 1e12 },
  { exp: 9, sym: 'G', factor: 1e9 },
  { exp: 6, sym: 'M', factor: 1e6 },
  { exp: 3, sym: 'k', factor: 1e3 },
  { exp: 0, sym: '', factor: 1 },
  { exp: -3, sym: 'm', factor: 1e-3 },
  { exp: -6, sym: 'µ', factor: 1e-6 },
  { exp: -9, sym: 'n', factor: 1e-9 },
  { exp: -12, sym: 'p', factor: 1e-12 },
  { exp: -15, sym: 'f', factor: 1e-15 },
];

const PARSE_FACTORS = {
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  'µ': 1e-6,
  'μ': 1e-6, // Greek mu U+03BC as well as micro sign U+00B5
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  meg: 1e6,
  M: 1e6,
  G: 1e9,
  g: 1e9,
  T: 1e12,
};

/**
 * Parse an engineering-notation string like "4.7k", "10uF", "1meg", "2.2 MΩ"
 * into an SI number. Returns NaN if invalid.
 */
export function parseEng(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? input : NaN;
  if (typeof input !== 'string') return NaN;
  const trimmed = input.trim();
  if (!trimmed) return NaN;

  // Match number followed by optional prefix + optional unit letters
  const m = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(meg|[fpnuµμmkKMGT])?(.*)$/);
  if (!m) return NaN;

  const base = Number(m[1]);
  if (!Number.isFinite(base)) return NaN;

  const prefix = m[2];
  if (!prefix) return base;

  const factor = PARSE_FACTORS[prefix];
  return factor ? base * factor : NaN;
}

/**
 * Format an SI value with engineering prefix and unit, e.g. formatEng(4700, 'Ω') -> "4.70 kΩ".
 * Always uses Latin digits (0-9) per CONTRACT §2.
 */
export function formatEng(value, unit = '', sig = 3) {
  if (!Number.isFinite(value)) return `—${unit ? ' ' + unit : ''}`;
  if (value === 0) return `0${unit ? ' ' + unit : ''}`;

  const abs = Math.abs(value);
  let chosen = SI_PREFIXES[SI_PREFIXES.length - 1];
  for (const p of SI_PREFIXES) {
    if (abs >= p.factor * 0.9995) {
      chosen = p;
      break;
    }
  }
  if (abs >= 1e15) chosen = SI_PREFIXES[0];

  const scaled = value / chosen.factor;
  const digits = Math.max(1, sig);
  let numStr;
  if (Math.abs(scaled) >= 100) {
    numStr = scaled.toFixed(Math.max(0, digits - 3));
  } else if (Math.abs(scaled) >= 10) {
    numStr = scaled.toFixed(Math.max(0, digits - 2));
  } else {
    numStr = scaled.toFixed(Math.max(0, digits - 1));
  }
  // Normalize "-0.00" to "0.00"
  if (Number(numStr) === 0) numStr = numStr.replace('-', '');

  const suffix = `${chosen.sym}${unit}`;
  return suffix ? `${numStr} ${suffix}` : numStr;
}

/**
 * Format a compact step value like "500 µs" or "2 V" without trailing .00 zeros.
 */
export function formatStepEng(value, unit = '') {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return `0${unit ? ' ' + unit : ''}`;
  const abs = Math.abs(value);
  let chosen = SI_PREFIXES[SI_PREFIXES.length - 1];
  for (const p of SI_PREFIXES) {
    if (abs >= p.factor * 0.9999) {
      chosen = p;
      break;
    }
  }
  const scaled = value / chosen.factor;
  const rounded = Math.round(scaled * 1000) / 1000;
  const str = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  const suffix = `${chosen.sym}${unit}`;
  return suffix ? `${str} ${suffix}` : str;
}

/**
 * Format a value with signed prefix for DMM / cursor readouts.
 */
export function formatSignedEng(value, unit = '', sig = 4) {
  if (!Number.isFinite(value)) return `—${unit ? ' ' + unit : ''}`;
  const sign = value > 0 ? '+' : value < 0 ? '−' : ' ';
  return `${sign}${formatEng(Math.abs(value), unit, sig)}`;
}

/**
 * Standard 1-2-5 oscilloscope step scales.
 */
export const VOLTS_DIV_STEPS = [
  0.005, 0.01, 0.02, 0.05,
  0.1, 0.2, 0.5,
  1, 2, 5, 10, 20, 50,
];

export const TIME_DIV_STEPS = [
  100e-9, 200e-9, 500e-9,
  1e-6, 2e-6, 5e-6,
  10e-6, 20e-6, 50e-6,
  100e-6, 200e-6, 500e-6,
  1e-3, 2e-3, 5e-3,
  10e-3, 20e-3, 50e-3,
  100e-3, 200e-3, 500e-3,
  1, 2,
];

export function nextScaleStep(steps, current, dir) {
  let idx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < steps.length; i++) {
    const d = Math.abs(Math.log(steps[i]) - Math.log(current));
    if (d < bestDist) {
      bestDist = d;
      idx = i;
    }
  }
  const nextIdx = Math.max(0, Math.min(steps.length - 1, idx + (dir > 0 ? 1 : -1)));
  return steps[nextIdx];
}
