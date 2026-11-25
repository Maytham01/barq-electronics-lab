/**
 * Engineering unit formatting, zero-flooring readouts & scope scales.
 * Re-exports CONTRACT §2 `parseEng` and `formatEng` from `../model/units.js`
 * (Addendum A1 §7: single canonical units module).
 * Pure JS (Node 22 + Browser), zero dependencies, Latin digits always.
 */

import { parseEng, formatEng } from '../model/units.js';

export { parseEng, formatEng };

const STEP_PREFIXES = [
  { factor: 1e12, sym: 'T' },
  { factor: 1e9, sym: 'G' },
  { factor: 1e6, sym: 'M' },
  { factor: 1e3, sym: 'k' },
  { factor: 1, sym: '' },
  { factor: 1e-3, sym: 'm' },
  { factor: 1e-6, sym: 'µ' },
  { factor: 1e-9, sym: 'n' },
  { factor: 1e-12, sym: 'p' },
  { factor: 1e-15, sym: 'f' },
];

/**
 * Check if a numeric value is below the noise floor (< 1e-6 * fullScale).
 */
export function isBelowNoiseFloor(value, fullScale = 0) {
  if (!Number.isFinite(value)) return false;
  if (value === 0) return true;
  if (Number.isFinite(fullScale) && fullScale > 0) {
    return Math.abs(value) < 1e-6 * fullScale;
  }
  return false;
}

/**
 * Format an instrument readout with full-scale noise-floor suppression:
 * magnitudes < 1e-6 × fullScale render cleanly as `0.00 <unit>` (no femto/atto noise).
 */
export function formatReadout(value, unit = '', opts = {}) {
  const {
    sig = 3,
    fullScale = 0,
    signed = false,
    fixedDecimals = null,
  } = opts;
  const u = unit ?? '';
  if (!Number.isFinite(value)) return u ? `— ${u}` : '—';

  if (isBelowNoiseFloor(value, fullScale)) {
    return u ? `0.00 ${u}` : '0.00';
  }

  if (fixedDecimals != null && Math.abs(value) >= 1 && Math.abs(value) < 1000) {
    const sign = signed ? (value > 0 ? '+' : value < 0 ? '−' : '') : (value < 0 ? '-' : '');
    const str = `${sign}${Math.abs(value).toFixed(fixedDecimals)}`;
    return u ? `${str} ${u}` : str;
  }

  if (signed) {
    const sign = value > 0 ? '+' : value < 0 ? '−' : '';
    return `${sign}${formatEng(Math.abs(value), u, sig)}`;
  }
  return formatEng(value, u, sig);
}

/**
 * Format a compact step value like "500 µs" or "2 V" without trailing .00 zeros.
 */
export function formatStepEng(value, unit = '') {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return `0${unit ? ' ' + unit : ''}`;
  const abs = Math.abs(value);
  let chosen = STEP_PREFIXES[STEP_PREFIXES.length - 1];
  for (const p of STEP_PREFIXES) {
    if (abs >= p.factor * 0.9999) {
      chosen = p;
      break;
    }
  }
  const scaled = value / chosen.factor;
  const rounded = Math.round(scaled * 1000) / 1000;
  const suffix = `${chosen.sym}${unit}`;
  return suffix ? `${rounded} ${suffix}` : String(rounded);
}

/**
 * Format a value with signed prefix for DMM / cursor readouts.
 */
export function formatSignedEng(value, unit = '', sig = 4, fullScale = 0) {
  return formatReadout(value, unit, { sig, fullScale, signed: true });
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
