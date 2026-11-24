/**
 * Engineering unit parsing & formatting for A09 Labs.
 * Delegates to A05 `app/model/units.js` when available; provides a pure
 * CONTRACT §2 compliant fallback so labs and grader work standalone in Node 22.
 */

const PREFIXES = {
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  'µ': 1e-6,
  'μ': 1e-6, // Greek mu
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  meg: 1e6,
  MEG: 1e6,
  M: 1e6,
  G: 1e9,
  T: 1e12,
};

const UNIT_SUFFIXES = [
  'ohms', 'ohm', 'Ω', 'Ω',
  'Hz', 'hz', 'MHz', 'kHz', 'GHz',
  'dB', 'db',
  'V', 'A', 'F', 'H', 'W', 's', 'deg', '°', '%',
];

let externalUnits = null;
try {
  // Optional integration with A05 when present on disk.
  const mod = await import('../model/units.js');
  if (mod && typeof mod.parseEng === 'function' && typeof mod.formatEng === 'function') {
    externalUnits = mod;
  }
} catch {
  // Standalone fallback active until A05 app/model/units.js is available.
}

/** Normalize Arabic-Indic digits and decimal separators to ASCII Latin. */
export function normalizeDigits(str) {
  if (typeof str !== 'string') return String(str ?? '');
  return str
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/−/g, '-');
}

/**
 * Parse an engineering-notation number string into SI float.
 * Follows CONTRACT §2: `m`=milli, `M` and `meg`=mega.
 * @param {string|number} raw
 * @returns {number} NaN if invalid
 */
export function parseEng(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (raw == null) return NaN;
  let s = normalizeDigits(String(raw)).trim();
  if (!s) return NaN;

  // Handle percentage explicitly (e.g. "50%" -> 50 as number, caller decides scale)
  // Strip trailing known units (longest match first, careful with kHz/MHz/etc.)
  s = s.replace(/\s+/g, '');

  // Check for compound unit+prefix like "kHz", "mV", "µF", "uA", "MΩ", "kΩ"
  const match = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(.*)$/);
  if (!match) return NaN;

  const num = Number(match[1]);
  if (!Number.isFinite(num)) return NaN;

  let tail = match[2];
  if (!tail) return num;

  // Strip unit suffix from end of tail if present
  // Order matters: check meg before m, check multi-char units before single-char
  let mult = 1;
  if (tail.startsWith('meg') || tail.startsWith('MEG')) {
    mult = 1e6;
    tail = tail.slice(3);
  } else if (tail[0] && PREFIXES[tail[0]] !== undefined) {
    // Make sure 's' or 'H' or 'F' or 'V' or 'A' or 'W' alone isn't treated as prefix (none are in PREFIXES)
    mult = PREFIXES[tail[0]];
    tail = tail.slice(1);
  }

  // Remaining tail should be empty or a recognized unit
  if (tail === '' || UNIT_SUFFIXES.some((u) => u.toLowerCase() === tail.toLowerCase())) {
    return num * mult;
  }

  // Fallback to external A05 parser if available
  if (externalUnits) {
    return externalUnits.parseEng(normalizeDigits(String(raw)));
  }
  return NaN;
}

/**
 * Format an SI number using engineering notation (3 significant digits default).
 * @param {number} val
 * @param {string} [unit='']
 * @param {number} [sig=3]
 * @returns {string}
 */
export function formatEng(val, unit = '', sig = 3) {
  if (externalUnits && sig === 3) {
    try {
      return externalUnits.formatEng(val, unit);
    } catch {
      // fall through to local implementation
    }
  }
  if (!Number.isFinite(val)) return '—';
  if (val === 0) return unit ? `0 ${unit}` : '0';

  const abs = Math.abs(val);
  const exp3 = Math.floor(Math.log10(abs) / 3) * 3;
  const clamped = Math.max(-15, Math.min(12, exp3));
  const table = {
    '-15': 'f',
    '-12': 'p',
    '-9': 'n',
    '-6': 'µ',
    '-3': 'm',
    '0': '',
    '3': 'k',
    '6': 'M',
    '9': 'G',
    '12': 'T',
  };
  const prefix = table[String(clamped)] ?? '';
  const scaled = val / 10 ** clamped;
  const formatted = Number(scaled.toPrecision(sig)).toString();
  return unit ? `${formatted} ${prefix}${unit}` : `${formatted}${prefix}`;
}
