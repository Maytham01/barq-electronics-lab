# BARQ University Labs (`app/labs/`)

Guided bilingual (Arabic / English) electronics and digital logic laboratory curriculum, auto-grader, interactive runner, and printable A4 report generator.

## Structure
- `catalog/` — 25 university experiments across 5 courses (`circuits1`, `circuits2`, `electronics1`, `electronics2`, `digital`) built on `_builder.js` (`.barq` v1).
- `grader.js` — Pure Node 22 / Worker auto-grader (`parseLabValue`, `checkTolerance`, `measureWaveform`, `measureAC`, `extractMeasurement`, `gradeStep`, `gradeQuestion`, `gradeLabHeadless`).
- `index.js` — `mount(el, app)` mounting into `#barq-labs` with course browser, KaTeX theory tab, step-by-step live simulator verification & canvas highlights, teacher tools, and discussion tab.
- `katex.js` — Markdown + `$...$` / `$$...$$` renderer using vendored `app/vendor/katex/`.
- `schematic-svg.js` — Pure `.barq` → SVG renderer for previews and reports.
- `report.js` — Printable A4 bilingual HTML lab report & JSON export.
- `strings.js` — Bilingual `'labs'` i18n dictionary.
- `units.js` — Re-export of `../model/units.js` (CONTRACT §99 A1.7).
- `test/` — Unit, schema, UI/report, and headless engine-verification tests across all 25 labs.

## Commands
```bash
node --test 'app/labs/test/**/*.test.mjs'
```
