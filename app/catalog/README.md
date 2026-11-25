# BARQ Part Catalog (`app/catalog/`)

Pure ES module defining the v1 component catalog (**CONTRACT §3**) with zero DOM or external dependencies. Runs identically in Node 22, browsers, and Web Workers.

## Exports (`catalog.js`)

- `GRID = 1` — World coordinate unit (1 grid cell).
- `CATEGORIES` — Ordered list of 8 bilingual `{ id, name: { ar, en } }` categories (`passive`, `sources`, `semis`, `ics`, `logic`, `io`, `instrument`, `meta`).
- `catalog` — Deeply frozen dictionary of all **60** part types.
- `part(type)` — Safe lookup returning the catalog entry or `undefined`.
- `list(category?)` — Returns all entries or entries filtered by `category`.

## Schema

Each catalog entry specifies:
- `type`, `domain` (`'analog' | 'digital' | 'mixed' | 'meta'`), `category`, `name: { ar, en }`, `prefix`
- `pins`: `[{ id, x, y, name?: { ar, en }, digital?: true, dir?: 'in' | 'out' | 'bidir' | 'power', optional?: true }]` (integer grid offsets at `rot: 0`)
- `bbox`: `{ x, y, w, h }` (integer grid bounds)
- `params`: typed parameter definitions (`number` with `unit`, `min`, `max`, `log`, `live`; `enum`; `bool`; `model`; `string`) with bilingual labels
- `interactive?`: `'toggle' | 'press' | 'knob'`

## Coverage (60 parts)

- **Meta (`3`)**: `GND`, `VCC`, `LABEL`
- **Passive (`6`)**: `R`, `POT`, `C`, `CPOL`, `L`, `XFMR`
- **Sources (`12`)**: `VDC`, `BAT`, `IDC`, `VSIN`, `VPULSE`, `VPWL`, `FGEN`, `E`, `G`, `F`, `H`, `CLOCK`
- **Semiconductors (`7`)**: `D`, `ZD`, `LED`, `NPN`, `PNP`, `NMOS`, `PMOS`
- **ICs (`2`)**: `OPAMP`, `TIMER555`
- **Switches & I/O (`7`)**: `SW`, `PB`, `SPDT`, `LAMP`, `LOGICIN`, `LOGICOUT`, `SEG7`
- **Instruments (`1`)**: `AMMETER`
- **Digital Logic (`22`)**: `AND`, `OR`, `NAND`, `NOR`, `XOR`, `XNOR`, `NOT`, `BUF`, `DFF`, `JKFF`, `COUNTER4`, `TRIBUF`, `TFF`, `SRLATCH`, `BCD7SEG`, `SHIFT8`, `MUX2`, `MUX4`, `DEC2TO4`, `ADDER4`, `COMP4`, `REG4`

## Tests

```bash
node --test 'app/catalog/test/**/*.test.mjs'
```
