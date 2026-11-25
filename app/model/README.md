# BARQ Model & Catalog (`app/model/`, `app/catalog/`, `app/examples/`)

Pure ES modules (zero DOM dependencies, zero external libraries) that run identically in Node 22 and browser Web Workers.

## Modules

- **`app/catalog/catalog.js`** — Full v1 part catalog (CONTRACT §3 + extended digital parts): `GRID = 1`, `catalog`, `part(type)`, `list(category?)`, `CATEGORIES`. Every part defines bilingual `{ ar, en }` names, domain (`analog` | `digital` | `mixed` | `meta`), exact integer grid pin offsets at `rot: 0`, bounding boxes, and typed parameters with units/min/max/log/`live` flags.
- **`app/model/units.js`** — CONTRACT §2 engineering notation (`parseEng`, `formatEng`, `SI_PREFIXES`), using BARQ's convention (`m` = milli `1e-3`, `M`/`meg` = mega `1e6`, Latin digits `0–9` in both Arabic and English).
- **`app/model/geometry.js`** — Addendum A1 coordinate transforms: `transformPoint(part, [x, y])`, `pinWorld(part, pinId)`, `partBBoxWorld(part)` (`mirror` negates local `x` first, then clockwise screen rotation `rot` in `0 | 90 | 180 | 270`).
- **`app/model/doc.js`** — `.barq` v1 schema (`DOC_FORMAT = 'barq'`, `DOC_VERSION = 1`), `createDoc`, `normalizeDoc`, `validateDoc`, `allocateId`, `collectIds`, `cloneDoc`, `pinWorldPos`.
- **`app/model/history.js`** — Command-history manager (`createHistory(doc)`) supporting `add`, `remove`, `move`, `set`, `rotate`, and atomic `batch` ops across `parts`, `wires`, and `probes`, with exact inverse ops, `undo()`, `redo()`, `canUndo`, `canRedo`, `onChange(fn)`, and `reset(doc)`.
- **`app/model/connectivity.js`** — Fast spatial-hash + Union-Find connectivity extractor (`connectivity(doc)`): connects pin↔pin, pin↔wire vertex/endpoint, wire endpoint↔wire vertex, and T-junctions (wire endpoint on another segment's interior) while keeping unshared segment crossings isolated; joins equal `LABEL` names and `GND` nets (`'0'`); assigns deterministic `N001`, `N002`, … net IDs.
- **`app/model/compile.js`** — Schematic compiler (`compile(doc)`): builds `{ ok, errors, warnings, nets, analog, digital, bridges, partMap }`, expands `VCC` to `VDC` against `'0'`, resolves built-in & custom `.model` definitions, inserts `DOUT`/`DIN` mixed-signal bridges, and detects `E_NO_GROUND`, `E_FLOATING_PART`, `E_SHORTED_SOURCE`, `E_UNKNOWN_PART`, `E_INVALID_CTRL`, `W_UNCONNECTED_PIN`, `W_MULTI_DRIVER`, and `W_UNKNOWN_MODEL` with bilingual messages.
- **`app/model/spice.js`** — SPICE netlist subset importer (`importSpice` with readable grid auto-layout for `R`, `C`, `L`, `V`, `I`, `E`, `G`, `F`, `H`, `D`, `Q`, `M`, `K`, `.model`, `.op`, `.tran`, `.ac`, `SIN`/`PULSE`/`PWL`), exporter (`exportSpice`), and `parseSpiceNum` (SPICE-standard `m`/`M` = milli, `meg` = mega).
- **`app/model/share.js`** — Compact binary + varint + string-table + base64url URL share codec (`encodeShare(doc)`, `decodeShare(str)` accepting raw payload, `#c=...`, `#share=...`, or full URLs).
- **`app/model/index.js`** — Public barrel export mounted on `app.model`.
- **`app/examples/`** — Curated `.barq` v1 example circuits with `index.json` metadata covering analog, digital, and mixed-signal circuits.

## Tests

```bash
node --test 'app/catalog/test/**/*.test.mjs' 'app/model/test/**/*.test.mjs'
```
