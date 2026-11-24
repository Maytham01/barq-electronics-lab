# BARQ Design System & UI Kit (`app/ui/`)

Owner: **A11 (Identity)** · Design Language: `DESIGN.md` — *مرصد الشحنة · The Observatory of Charge*.

## Files

- `theme.css` — Vendored `@font-face` (`IBM Plex Sans Arabic` 300–700, `JetBrains Mono` variable), Night (`:root`, `[data-theme="night"]`) & Day (`[data-theme="day"]`) tokens, typography scale (`12 / 13 / 15 / 18 / 24 / 34 / 56`), logical RTL/LTR properties, reduced-motion guard, and 600 ms sunrise cross-fade.
- `kit.css` — `.bq-*` components: `.bq-panel`, `.bq-card`, `.bq-btn`, `.bq-icon-btn`, `.bq-seg`, `.bq-input`, `.bq-unit-input`, `.bq-select`, `.bq-toggle`, `.bq-slider`, `.bq-knob`, `.bq-tabs`, `.bq-tooltip`, `.bq-menu`, `.bq-sheet`, `.bq-modal`, `.bq-toast`, `.bq-badge`, `.bq-kbd`, `.bq-empty`.
- `icons.svg` — 24×24 engraved SVG sprite (`1.5 px` stroke, `currentColor`).
- `kit.js` — Zero-dependency ES module exporting `icon`, `setTheme`, `getTheme`, `prefersReducedMotion`, `createSpring`, `toast`, `clearToasts`, `openMenu`, `closeMenus`, `openModal`, `attachTooltip`, `createKnob`, `createScrubInput`, `attachScrub`, `ui`, `mount`.
- `logo.svg`, `favicon.svg`, `wordmark-ar.svg`, `wordmark-en.svg`, `wordmark-lockup.svg` — Brand mark & geometric wordmarks.

## Quick Usage for Modules

```html
<link rel="stylesheet" href="../ui/theme.css">
<link rel="stylesheet" href="../ui/kit.css">
```

```js
import { icon, toast, openMenu, openModal, createKnob, createScrubInput } from '../ui/kit.js';

// Icon from sprite
btn.appendChild(icon('probe')); // uses icons.svg#ico-probe

// Engineering parameter input with drag-scrub (uses app/model/units.js)
const rField = createScrubInput({
  value: 4700, unit: 'Ω', min: 1, max: 1e9, log: true,
  onChange: (v) => updateParam(v),
});

// Astrolabe rotary speed knob (spring stiffness 260, damping 26)
const speedKnob = createKnob({
  value: 1, min: 0.1, max: 100, log: true, size: 34,
  format: (v) => `${v.toFixed(1)}×`,
  onChange: (v) => session.speed = v,
});
```

## Key Tokens

| Token | Night | Day | Purpose |
|---|---|---|---|
| `--sky-0` | `#070A12` | `#F4EFE4` | Canvas background |
| `--sky-1` | `#0C1120` | `#EDE6D6` | Panels & chrome |
| `--sky-2` | `#141B2E` | `#E3DAC6` | Raised controls & cards |
| `--ink` / `--ink-2` | `#E9E4D8` / `#A9A69C` | `#1B1A17` / `#5B574D` | Primary & secondary text |
| `--brass` / `--brass-2` | `#C8A15A` / `#E6C887` | `#8A6424` / `#6B4B16` | Engraving, focus, active |
| `--v-neg`..`--v-pos` | `#8C6BFF`..`#FF6A3D` | Ink-calibrated | Perceptual voltage scale |
| `--ch-1`..`--ch-4` | Teal/Gold/Violet/Ember | Ink-calibrated | Instrument channel traces |
