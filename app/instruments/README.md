# BARQ Instruments (`app/instruments/`) — A08

The measurement instrument suite of **BARQ | بَرْق**, implementing the **"Observatory of Charge"** lens-and-deck paradigm (`DESIGN.md` §3) and `CONTRACT.md` §9.

## Architecture

| File | Purpose | Pure / Node-safe |
|---|---|---|
| `index.js` | `mount(el, app) -> api` (`open`, `close`, `list`, `measure`, `pin`, `unpin`), `doc.probes` sync, `session.subscribe`, commands | Yes (headless DOM check) |
| `dsp.js` | `TimeSeriesBuffer`, `resampleUniform`, `measureWaveform`, `findTrigger`, `autoSetScope`, `computeMath`, `computeFFT` (Hann/Flat-Top/Rect + THD), `analyzeBode`, `DmmTracker` | Yes |
| `decoders.js` | `decodeUART` (auto-baud + parity/framing), `decodeI2C`, `decodeSPI`, `generateVCD` (IEEE-1364 fallback) | Yes |
| `probes.js` | `doc.probes` persistence via `app.history`, world/screen anchor math, `measureResistanceOnCopy` (`analyze('op')`), `buildCurveCopyDoc` (`analyze('dc')`) | Yes |
| `synth.js` | Synthetic multi-domain circuit source + CONTRACT §8.4 mock session (`rc-filter`, `timer555`, `rectifier`, `digital-bus`, `semiconductors`) | Yes |
| `units.js` | CONTRACT §2 SI engineering parser/formatter (`parseEng`, `formatEng`, `formatSignedEng`), 1-2-5 scope scales | Yes |
| `strings.js` | Bilingual Arabic/English dictionary + `createI18nAdapter` | Yes |
| `render.js` | HiDPI Canvas2D helpers, phosphor persistence decay, Night/Day ink strokes, accessible brass rotary knob (`createKnob`) | Browser |
| `lenses.js` | Astrolabe dual-bezel Scope Lens, Crescent DMM Gauge, draggable hit-test needle reticles, 450 ms curved spring flight | Browser |
| `deck.js` | Observatory Deck (`#barq-deck`) shell, tab strip, quick launcher, split view, collapse/expand | Browser |
| `scope-panel.js` | Full 4-ch Scope (Y–T, Roll, XY, FFT, Math A−B, Edge/Holdoff Trigger, Auto-Set, Draggable Cursors, Live Measurements) | Browser |
| `dmm-panel.js` | Full DMM (DC/AC V & I, Resistance via `op` on copy, Diode, Hold, Min/Max/Avg, Bargraph, Sparkline) | Browser |
| `source-panels.js` | Live Function Generator (`FGEN`) and Power Supply (`VDC`/`BAT`) controls via `session.setParam` | Browser |
| `bode-panel.js` | Bode Plotter (`analyze('ac')`), mag/phase plots, M1/M2 markers, −3 dB, UGF, phase & gain margin | Browser |
| `curve-panel.js` | I–V Curve Tracer (`analyze('dc')` on copy) for Diodes, Zeners, LEDs, BJTs, MOSFETs | Browser |
| `logic-panel.js` | 4-state Logic Analyzer (`0/1/X/Z`), UART/I²C/SPI protocol tracks, VCD export (delegates to A04 `toVCD`/`VcdRecorder`) | Browser |
| `instruments.css` | Night & Day theme styles using `app/ui/theme.css` tokens, RTL/LTR logical properties | CSS |

## API (`app.instruments`)

- `open(kind, target, opts) -> id`: Opens `scope | dmm | fgen | psu | bode | logic | curve`. Scope & DMM default to canvas lenses (`#barq-lenses`) unless `{ mode: 'deck' }` is specified.
- `close(id)`: Unsubscribes streams, removes UI and `doc.probes` entry, emits `probe:detach`.
- `list()`: Returns active instrument descriptors `{ id, kind, mode, target, ui }`.
- `measure(id)`: Returns current measurements (`vpp`, `vrms`, `vavg`, `vacRms`, `freq`, `period`, `duty` in `0..1`, `dutyPct` in `0..100`, `rise`, `fall`, `vmin`, `vmax` for scope; `value`, `unit`, `min`, `max`, `avg` for DMM; Bode/Logic/Curve results).
- `pin(id)` / `unpin(id)`: Transitions Scope/DMM lenses to the Observatory Deck with a 450 ms curved spring flight and back.

## Verification

- Pure DSP + API integration tests: `node --test app/instruments/test/*.test.mjs`
- Interactive standalone harness: `/app/dev/instruments.html`
