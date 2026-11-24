/**
 * Perceptual voltage-light palette, Oklab color math, HDR ramps, and smooth voltage auto-ranger.
 * Zero DOM dependencies (pure ES module, Node-testable).
 */

export const VOLTAGE_STOPS_NIGHT = [
  { t: -1.0, hex: '#8C6BFF' },
  { t: 0.0, hex: '#2B3A67' },
  { t: 0.25, hex: '#2FD3C6' },
  { t: 0.6, hex: '#F2C14E' },
  { t: 1.0, hex: '#FF6A3D' },
];

export const VOLTAGE_STOPS_DAY = [
  { t: -1.0, hex: '#6543D6' },
  { t: 0.0, hex: '#33436E' },
  { t: 0.25, hex: '#0D8E86' },
  { t: 0.6, hex: '#C78610' },
  { t: 1.0, hex: '#D4451D' },
];

export const THEME_TOKENS = {
  night: {
    cometCore: '#FFF6E0',
    heatLow: '#FF6A3D',
    heatHigh: '#FFB36B',
    error: '#FF5D73',
    ok: '#57D9A3',
    warn: '#F2C14E',
    info: '#7FB3FF',
    brass: '#C8A15A',
    brassLight: '#E6C887',
    inductorField: '#47C9D6',
  },
  day: {
    cometCore: '#1B1A17',
    heatLow: '#C9461B',
    heatHigh: '#E68532',
    error: '#D92B48',
    ok: '#188C61',
    warn: '#B87B0E',
    info: '#2463B8',
    brass: '#8A6424',
    brassLight: '#B08438',
    inductorField: '#1C7894',
  },
};

export const LED_COLORS = {
  night: {
    red: [1.0, 0.28, 0.26],
    green: [0.24, 0.94, 0.58],
    blue: [0.30, 0.62, 1.0],
    yellow: [1.0, 0.84, 0.28],
    amber: [1.0, 0.66, 0.22],
    orange: [1.0, 0.45, 0.18],
    white: [0.98, 0.96, 0.90],
  },
  day: {
    red: [0.85, 0.18, 0.18],
    green: [0.08, 0.64, 0.36],
    blue: [0.16, 0.44, 0.86],
    yellow: [0.82, 0.58, 0.06],
    amber: [0.84, 0.44, 0.08],
    orange: [0.86, 0.32, 0.10],
    white: [0.68, 0.62, 0.50],
  },
};

/**
 * Parse #RRGGBB hex string into linear [r, g, b] in [0, 1].
 * @param {string} hex
 * @returns {[number, number, number]}
 */
export function hexToSrgb(hex) {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c) {
  const cl = Math.max(0, Math.min(1, c));
  return cl <= 0.0031308 ? cl * 12.92 : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
}

/** Convert linear sRGB [0..1]^3 to Oklab [L, a, b]. */
export function linearSrgbToOklab(r, g, b) {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

/** Convert Oklab [L, a, b] back to linear sRGB [r, g, b]. */
export function oklabToLinearSrgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    Math.max(0, Math.min(1, +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    Math.max(0, Math.min(1, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    Math.max(0, Math.min(1, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}

function compileStops(stops) {
  return stops.map((s) => {
    const [sr, sg, sb] = hexToSrgb(s.hex);
    const lr = srgbToLinear(sr);
    const lg = srgbToLinear(sg);
    const lb = srgbToLinear(sb);
    return {
      t: s.t,
      hex: s.hex,
      srgb: [sr, sg, sb],
      lab: linearSrgbToOklab(lr, lg, lb),
    };
  });
}

const COMPILED_NIGHT = compileStops(VOLTAGE_STOPS_NIGHT);
const COMPILED_DAY = compileStops(VOLTAGE_STOPS_DAY);

/**
 * Sample perceptual sRGB [r, g, b] in [0..1] for normalized voltage t in [-1, 1].
 * @param {number} t
 * @param {'night'|'day'} [theme='night']
 * @returns {[number, number, number]}
 */
export function sampleVoltageSrgb(t, theme = 'night') {
  const stops = theme === 'day' ? COMPILED_DAY : COMPILED_NIGHT;
  const x = Math.max(-1, Math.min(1, Number.isFinite(t) ? t : 0));

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (x <= b.t || i === stops.length - 2) {
      const u = Math.max(0, Math.min(1, (x - a.t) / (b.t - a.t)));
      const L = a.lab[0] + (b.lab[0] - a.lab[0]) * u;
      const la = a.lab[1] + (b.lab[1] - a.lab[1]) * u;
      const lb = a.lab[2] + (b.lab[2] - a.lab[2]) * u;
      const [lr, lg, lblue] = oklabToLinearSrgb(L, la, lb);
      return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lblue)];
    }
  }
  return stops[stops.length - 1].srgb.slice();
}

/**
 * Format sRGB [0..1]^3 as #RRGGBB.
 * @param {[number, number, number]} rgb
 * @returns {string}
 */
export function srgbToHex([r, g, b]) {
  const h = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * Build a 256x2 RGBA8 LUT texture: row 0 = night, row 1 = day.
 * Column index 0..255 maps linearly to normalized voltage [-1, +1] (center ~127.5 = 0V).
 * @returns {Uint8Array} 256 * 2 * 4 bytes
 */
export function buildVoltageLutData() {
  const width = 256;
  const data = new Uint8Array(width * 2 * 4);
  for (let row = 0; row < 2; row++) {
    const theme = row === 0 ? 'night' : 'day';
    const base = row * width * 4;
    for (let i = 0; i < width; i++) {
      const t = (i / (width - 1)) * 2 - 1;
      const [r, g, b] = sampleVoltageSrgb(t, theme);
      const off = base + i * 4;
      data[off] = Math.round(r * 255);
      data[off + 1] = Math.round(g * 255);
      data[off + 2] = Math.round(b * 255);
      data[off + 3] = 255;
    }
  }
  return data;
}

/**
 * Sample LED sRGB color [r, g, b] for a color name or #RRGGBB string.
 * @param {string} [color='red']
 * @param {'night'|'day'} [theme='night']
 * @returns {[number, number, number]}
 */
export function sampleLedColor(color = 'red', theme = 'night') {
  const raw = String(color || 'red').trim();
  if (/^#[0-9a-f]{6}$/i.test(raw)) {
    return hexToSrgb(raw);
  }
  const table = LED_COLORS[theme === 'day' ? 'day' : 'night'];
  const key = raw.toLowerCase();
  return table[key] || table.red;
}

/**
 * Sample blackbody lamp filament color [r, g, b] for normalized brightness b in [0..1.2].
 * Warms smoothly from dull ember orange to incandescent warm white.
 * @param {number} b
 * @param {'night'|'day'} [theme='night']
 * @returns {[number, number, number]}
 */
export function sampleLampColor(b, theme = 'night') {
  const x = Math.max(0, Math.min(1, b));
  if (theme === 'day') {
    // Burnt orange -> ochre amber -> warm ivory center
    const r = 0.78 + 0.20 * x;
    const g = 0.28 + 0.56 * Math.pow(x, 1.15);
    const bl = 0.08 + 0.55 * Math.pow(x, 2.2);
    return [r, g, bl];
  }
  const r = 0.78 + 0.22 * Math.min(1, x * 1.4);
  const g = 0.24 + 0.72 * Math.pow(x, 1.15);
  const bl = 0.06 + 0.80 * Math.pow(x, 2.4);
  return [r, g, bl];
}

/**
 * Format compact voltage label for legend stops.
 * @param {number} v
 * @returns {string}
 */
export function formatLegendVolt(v) {
  if (Math.abs(v) < 1e-6) return '0 V';
  const abs = Math.abs(v);
  if (abs >= 100) return `${v.toFixed(0)} V`;
  if (abs >= 10) return `${Number(v.toFixed(1))} V`;
  if (abs >= 1) return `${Number(v.toFixed(2))} V`;
  return `${Number((v * 1000).toFixed(0))} mV`;
}

/**
 * Smooth voltage auto-ranger anchored symmetrically at 0 V.
 * Fast attack when voltage increases, gentle exponential release when voltage drops
 * so AC/oscillating waveforms don't pump the color scale.
 */
export function createVoltageRanger({ minScale = 0.25, defaultScale = 5.0 } = {}) {
  let scale = defaultScale;
  let targetScale = defaultScale;
  let observedMin = 0;
  let observedMax = 0;
  let negHold = 0; // smooth 0..1 persistence if circuit uses negative voltages
  let fixedRange = null; // optional { minV, maxV } override

  return {
    get scale() {
      return scale;
    },
    get targetScale() {
      return targetScale;
    },
    get settled() {
      return Math.abs(scale - targetScale) <= 1e-3 * Math.max(1, scale) &&
        (negHold <= 0.005 || negHold >= 0.995);
    },

    setFixedRange(range) {
      fixedRange = range && Number.isFinite(range.maxV) ? { ...range } : null;
      if (fixedRange) {
        scale = Math.max(minScale, Math.abs(fixedRange.maxV), Math.abs(fixedRange.minV ?? 0));
        targetScale = scale;
      }
    },

    reset() {
      scale = defaultScale;
      targetScale = defaultScale;
      observedMin = 0;
      observedMax = 0;
      negHold = 0;
    },

    /**
     * Update range from an array/typed-array of net voltages.
     * @param {ArrayLike<number>|null} voltages
     * @param {number} [dt=0.016]
     * @param {boolean} [immediate=false]
     */
    update(voltages, dt = 0.016, immediate = false) {
      if (fixedRange) return;
      let vmin = 0;
      let vmax = 0;
      if (voltages && voltages.length > 0) {
        for (let i = 0; i < voltages.length; i++) {
          const val = voltages[i];
          if (!Number.isFinite(val)) continue;
          if (val < vmin) vmin = val;
          if (val > vmax) vmax = val;
        }
      }
      observedMin = vmin;
      observedMax = vmax;

      const absPeak = Math.max(Math.abs(vmin), Math.abs(vmax));
      if (absPeak < 1e-4) {
        targetScale = defaultScale;
      } else {
        targetScale = Math.max(minScale, absPeak);
      }

      const hasNeg = vmin < -0.02 * Math.max(minScale, targetScale);
      if (immediate) {
        scale = targetScale;
        negHold = hasNeg ? 1 : 0;
        return;
      }

      const clampedDt = Math.max(0, Math.min(0.25, dt));
      if (targetScale > scale) {
        const alpha = 1 - Math.exp(-clampedDt * 14);
        scale += (targetScale - scale) * alpha;
      } else {
        const alpha = 1 - Math.exp(-clampedDt * 0.55);
        scale += (targetScale - scale) * alpha;
      }

      const negTarget = hasNeg ? 1 : 0;
      const negAlpha = 1 - Math.exp(-clampedDt * (hasNeg ? 12 : 0.5));
      negHold += (negTarget - negHold) * negAlpha;
    },

    /** Normalize a voltage into [-1, 1] using current scale. */
    normalize(v) {
      if (!Number.isFinite(v) || Math.abs(v) < 1e-5) return 0;
      return Math.max(-1, Math.min(1, v / Math.max(minScale, scale)));
    },

    /**
     * Produce legend structure for `app.flow.legend()`.
     * @param {'night'|'day'} [theme='night']
     */
    legend(theme = 'night') {
      const s = fixedRange
        ? Math.max(minScale, Math.abs(fixedRange.maxV), Math.abs(fixedRange.minV ?? 0))
        : scale;
      const showNeg = fixedRange ? (fixedRange.minV ?? 0) < -1e-4 : negHold > 0.15;
      const minV = fixedRange ? (fixedRange.minV ?? 0) : (showNeg ? -s : 0);
      const maxV = fixedRange ? fixedRange.maxV : s;
      const rawTs = showNeg ? [-1, 0, 0.25, 0.6, 1] : [0, 0.25, 0.6, 1];
      const stops = rawTs.map((t) => {
        const v = t * s;
        const color = srgbToHex(sampleVoltageSrgb(t, theme));
        return { v, t, color, label: formatLegendVolt(v) };
      });
      return {
        minV,
        maxV,
        zeroV: 0,
        scale: s,
        observedMin,
        observedMax,
        unit: 'V',
        mode: fixedRange ? 'fixed' : 'auto',
        theme,
        stops,
        palette: (theme === 'day' ? VOLTAGE_STOPS_DAY : VOLTAGE_STOPS_NIGHT).map((p) => ({ ...p })),
      };
    },
  };
}
