# BARQ | بَرْق — Schematic Editor (`app/editor`)

Owner: **A06**  
Zero external dependencies · Relative ES modules · Bilingual AR/EN · Night & Day Chart themes.

## Architecture

| File | Purpose |
|---|---|
| `index.js` | `mount(el, app) -> editorApi`, viewport pan/zoom with inertia, pointer/keyboard editing, ARIA live announcements, interactive live controls (`SW`, `PB`, `SPDT`, `POT`, `LOGICIN`) |
| `render.js` | HiDPI Canvas2D sky renderer (`#barq-ink`): starfield grid, orthogonal wires, hover net glow, auto-junctions, rotating astrolabe selection ring, placement ghosts, marquee |
| `geometry.js` | Pure grid/world transforms (`CONTRACT §7`), hit-testing (`pin > part > wire > empty`), obstacle-avoiding orthogonal wire routing (L/Z + bounded A*), rubber-banding, segment dragging, connect-on-drop splicing |
| `ops.js` | Pure op builders producing `CONTRACT §4` ops for `app.history.apply(...)` (`add`, `remove`, `move`, `set`, `rotate`, `batch`), plus `barq-clip` JSON clipboard serialization |
| `palette.js` | `#barq-palette`: bilingual Arabic/English/SPICE search, categories, recent parts shelf, drag-to-place, keyboard shortcuts, uniform engraved tile previews |
| `inspector.js` | `#barq-inspector`: engineering-notation inputs (`app/model/units.js`), logarithmic drag-scrubbing, custom A11 dropdowns, live `sim:frame` pin voltage/current/power telemetry, over-rating fault alerts |
| `symbols/` | Vector drawers for all 60 catalog entries in **IEC 60617** (default) and **ANSI/IEEE** (`iec.js`, `ansi.js`, `primitives.js`), per-zoom offscreen bitmap LRU cache (`cache.js`), Addendum A1 §5 live overlays (`index.js`) |
| `adapter.js` | Clean bridge to `app/catalog/catalog.js` and `app/model/{doc,history,units,connectivity}.js` |
| `strings.js` | Bilingual Arabic & English editor strings + `initEditorI18n(app)` |
| `editor.css` | Styles for canvas host, bottom HUD, live tooltip, palette, and inspector |

## Editor API (`app.editor`, CONTRACT §7)

- `hitTest(sx, sy)` -> `{ kind: 'pin'|'part'|'wire'|'empty', id?, pin?, net?, world: [x, y] }`
- `worldToScreen([wx, wy])` -> `[sx, sy]` (`screen = (world - view.xy) * view.zoom * 20`)
- `screenToWorld([sx, sy])` -> `[wx, wy]`
- `highlight(ids, { style?: 'pulse'|'focus', ms? })`
- `select(ids)`
- `fit({ animate?, padding? })` — ~12% margin, automatic zoom capped at 2×, auto-refits on layout settle prior to user pan/zoom
- `wireGeometry()` -> `[{ wireId, net, points }]`
- `pinWorld(partId, pinId)` -> `[x, y] | null`

## Keyboard Shortcuts

- **Tools**: `V` Select · `W` Wire · `H` Pan · `F` Fit Circuit · `Esc` Cancel / Clear
- **Quick Place**: `R` Resistor · `C` Capacitor · `⇧L` Inductor · `⇧V` DC Voltage · `B` Battery · `I` DC Current · `G` Ground · `D` Diode · `N` NPN · `Q` NMOS · `O` Op-Amp · `S` Switch · `P` Potentiometer · `A` Ammeter · `⇧T` Net Label
- **Edit**: `R` Rotate 90° (when placing or selected) · `X` Mirror · `Mod+D` Duplicate · `Mod+C/X/V` Copy/Cut/Paste · `Mod+Z` / `Mod+Y` Undo/Redo · `Delete`/`Backspace` Delete
- **Wire Drawing**: `Space` or `/` Flip L-bend (`auto` / `hv` / `vh`) · `Enter` Add waypoint / connect
- **Accessibility**: `Arrow` Move selection or grid cursor (`Shift+Arrow` ×5) · `Enter` Select under cursor / toggle live switch / open & focus Inspector · `/` Focus palette search

## Tests

```bash
node --test 'app/editor/test/**/*.test.mjs'
```

Dev harness: `/app/dev/editor.html?demo=1&sim=1` (supports `?lang=ar|en`, `?theme=night|day`, `?symbols=iec|ansi`).
