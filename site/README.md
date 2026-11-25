# BARQ Landing Site & User Guide (`site/`, `site/docs/`)

Owner: **A01 (Shell & Identity — Addendum A5)** · Design Language: `DESIGN.md`

## Pages

- `site/index.html` + `site/site.css` + `site/site.js`:
  - Bilingual (`?lang=ar|en`) & dual-theme (`?theme=night|day`) landing page with zero external dependencies.
  - **Live Hero Circuit** (`VSIN → R1 · L1 · C1 → D1/D2`): compiled and solved in real time using `../app/model/compile.js` and `../app/engine/analog/index.js`, rendered with `../app/editor/index.js` and WebGL2 `../app/flow/index.js` (with vector SVG fallback).
  - **Live Accuracy Ledger**: fetches `../app/verify/results.json` and reports exact pass counts and per-case relative error without fabricated stats.
  - **University Labs Preview**: imports `../app/labs/catalog/index.js` (25 labs across 5 courses) with course filter chips and direct deep-links (`../app/?lang=<lang>&lab=<id>`).
  - **Interactive Time River Preview**: canvas-rendered voltage/power envelope with pointer & keyboard cursor scrubbing.
- `site/docs/index.html` + `site/docs/docs.js`:
  - Bilingual Arabic/English User Guide covering Getting Started, Editor & Keyboard Shortcuts (`Mod+K`), Probe Lenses & Observatory Deck, Time River & Live Parts, University Labs, `.barq` / SPICE I/O, and FAQ.
  - Supports `?lang=ar|en` and `?theme=night|day` query parameters and persists language/theme preferences.

## Tests

```bash
node --test 'app/ui/test/**/*.test.mjs'
```
