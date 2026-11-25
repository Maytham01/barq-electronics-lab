# BARQ Flow (`app/flow`) — The Observatory of Charge

`app/flow` implements **BARQ's living-circuit overlay** (`#barq-flow`, `pointer-events: none`, transparent, layered above `#barq-ink`). It translates live simulation state (`sim:topology`, `sim:frame`) and schematic geometry (`app.editor.wireGeometry()`, `app.editor.pinWorld()`) into physically honest light, motion, heat, and field visualizations in both **Night Chart** and **Day Chart** themes.

## Module Map

| File | Responsibility | Environment |
|---|---|---|
| [index.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/index.js) | Public `mount(el, app) -> api`, lifecycle, store/bus wiring, HiDPI resize, adaptive quality, idle sleep | Browser |
| [palette.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/palette.js) | Oklab perceptual voltage-light LUT (`256x2`), smooth asymmetric auto-ranger, `legend()`, LED/lamp/heat color ramps | Pure ES (Node & Browser) |
| [solver.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/solver.js) | Net wire-graph KCL solver (exact `O(V)` tree pass; Cholesky/CG weighted least-norm for cycles), T-junction splitting, portal & digital-driver KCL balancing, fallback connectivity | Pure ES (Node & Browser) |
| [comets.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/comets.js) | Zero-GC particle pool, `log|I|` speed/density scaling, jittered anti-clumping spacing, seamless junction & through-part handoff, corner-tail clamping, viewport culling | Pure ES (Node & Browser) |
| [scene.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/scene.js) | Zero-overlap mitered ribbon geometry, energized grid-of-stars proximity map, component effect & fault evaluators | Pure ES (Node & Browser) |
| [shaders.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/shaders.js) | GLSL ES 3.00 shaders (stars, wires, SDF part effects, instanced comets, Kawase bloom, filmic tone-map composite) | Browser |
| [webgl2.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/webgl2.js) | HDR `RGBA16F` (with `RGBA8` fallback) multi-pass WebGL2 renderer & Dual-Filter Kawase bloom | Browser |
| [canvas2d.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/canvas2d.js) | Graceful Canvas2D fallback sharing the exact palette, solver, comets, and scene buffers | Browser |
| [strings.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/flow/strings.js) | Bilingual Arabic/English legend & over-rating fault messages | Pure ES (Node & Browser) |

## Public API (`app.flow`)

Mounted via `import { mount } from './flow/index.js'; const api = mount(el, app);`:

- `legend()` — Returns `{ minV, maxV, zeroV, scale, observedMin, observedMax, unit, mode, theme, stops, palette }` for shell / Time River / accessibility UI.
- `colorForVoltage(v)` — Maps any voltage `v` (in Volts) to its current `#RRGGBB` color in the active range and theme.
- `faults()` — Returns active over-rating faults `[{ partId, kind, ratio, msg: { ar, en } }]`.
- `stats()` — Returns live diagnostics `{ backend, fps, frameTimeMs, wires, segments, comets, stars, effects, quality, idle, reducedMotion, theme, scale }`.
- `setOptions(opts)` — Updates `{ quality, reducedMotion, forceCanvas2D, showStars, showComets, showEffects, fixedRange, paused }`.
- `invalidate()` — Forces geometry and frame re-evaluation.
- `destroy()` — Cancels `requestAnimationFrame`, detaches observers/listeners, and disposes GPU resources.

## Physics & Visual Guarantees

1. **Physical Honesty**:
   - Wire colors come directly from `frame.v` mapped through an Oklab perceptual LUT anchored at `0 V` (`#2B3A67` night / `#33436E` day).
   - Segment currents solve Kirchhoff's Current Law (`Σ I_out = I_injected`) on each net's split segment graph using exact post-order accumulation for trees and length-weighted Laplacian least-norm (`R_e ∝ length`, equivalent to KVL `Σ R_e I_e = 0` around loops) for cycles.
   - Zero current (`|I| ≤ 1e-7 A`) emits zero comets while preserving voltage light on the wire.
2. **Component Effects**:
   - Resistors / potentiometers: ember glow proportional to `P / Pmax`.
   - Capacitors / electrolytic capacitors: luminous plates colored by each pin's voltage (`|V|`), with reverse-polarity & over-voltage fault detection.
   - Inductors / transformers: concentric breathing magnetic rings tracking `log|I|`.
   - LEDs & incandescent lamps: true color bloom from `frame.display` (`light`, `color`) and blackbody filament warmth.
   - Switches (`SW`, `PB`, `SPDT`): toggle micro-spark burst detected across both `doc:changed` edits and live `setParam` current transitions.
   - Junction pulses & energized grid stars within `~3.45` grid cells of live wires.
3. **Performance & Accessibility**:
   - Dual-Filter Kawase HDR bloom (`RGBA16F`), adaptive DPR + bloom mip levels + comet budget (`2400 → 1600 → 1000`), viewport culling for stars and comets.
   - Sleeps (`idle: true`, zero rAF work) when simulation is idle, paused, or stationary in Time River replay.
   - Honors `prefers-reduced-motion: reduce` (freezes comets, stops ring/pulse/flicker animations, instant theme cross-fade).

## Verification

Run unit tests (Node 22):

```bash
node --test 'app/flow/test/**/*.test.mjs'
node --test 'app/runtime/test/**/*.test.mjs'
```

Interactive harness: open `/app/dev/flow.html` (`?mode=demo|stress|real`, `?theme=night|day`, `?lang=en|ar`, `?faults=1`, `?canvas2d=1`, `?reduced=1`).

## Time River (`app/runtime/river.js`)

Per Addendum A4 (`CONTRACT.md §99`), A07 also owns the **Time River** timeline scrubber mounted inside `#barq-river`:

- **Module**: [river.js](file:///mnt/c/Maytham/20-projects/28-misc/barq/app/runtime/river.js) exports `mount(el, app)` plus pure layout/formatting helpers (`timeToRatio`, `ratioToTime`, `buildRibbonSamples`, `markerColor`).
- **Visual Encoding**: HiDPI Canvas2D symmetric ribbon whose half-height encodes total circuit power (`power / maxPower`, gentle sqrt curve) and whose horizontal multi-stop gradient encodes dominant node voltage through `app/flow/palette.js` (`sampleVoltageSrgb`). Displays a brass cursor needle, dimmed future tail when scrubbing in replay, and event diamonds (`switch`, `param`, `compile`, `lab`, `error`).
- **Replay & Integration**:
  - Scrubs via `app.session.scrubToTime(t)` when the full runtime session is active, or falls back to a local `HistoryStore` emitting `sim:status` (`'replay'`) and `sim:frame` on `app.bus` so `app/flow` and instruments rewind cleanly.
  - Exposes accessible `role="slider"` semantics with `ArrowLeft` / `ArrowRight` (`Shift` for 10% jumps), `Home`, `End`, and `Escape` (`returnToLive`), plus bilingual EN/AR status and units (`app/model/units.js`, `app/runtime/strings.js`).
