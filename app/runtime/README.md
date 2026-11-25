# BARQ Runtime & Co-Simulation Engine (`app/runtime`)

Mixed-signal simulation runtime and Web Worker host implementing CONTRACT §8.4 and Addendum A1 §4–5.

## Modules

- `session.js` — Main-thread session controller (`createSession(app, opts)`):
  - Runs the simulation inside a dedicated module Web Worker (`worker.js`), with transparent in-process fallback when `Worker` is unavailable (e.g., Node 22 tests).
  - Bridges `doc:loaded`, `doc:changed` (debounced with `classifyDocDiff` for zero-recompile live parameter updates and state-preserving recompiles), `play`, `pause`, `step`, `reset`, `setParam`, `subscribe`, `analyze`, and Time River scrubbing (`scrubToTime`, `scrubToIndex`, `returnToLive`).
- `worker.js` — Module Web Worker host (`attachWorkerRuntime(port)`):
  - Executes compilation, mixed-signal stepping, stream decimation, and isolated analyses off the main thread.
  - Transfers typed arrays (`Float32Array`, `Uint8Array`, `Float64Array`) zero-copy with deduplicated `ArrayBuffer` transfer lists and back-pressure acknowledgment (`ack`).
- `scheduler.js` — Pure mixed-signal co-simulation scheduler (`createScheduler(opts)`):
  - Lock-step analog (`app/engine/analog`) + event-driven 4-state digital (`app/engine/digital`) co-simulation at event boundaries.
  - Hysteresis-protected `a2d` bridges (`VIH` / `VIL`) and smooth `d2a` `DOUT` driver synchronization.
  - Canonical topology order (`nets`, `parts`, `pins`), KCL-consistent `pinI` (with `NaN` for `GND`/`LABEL` free terminals per Addendum A1 §4), and Addendum A1 §5 `frame.display` (`LED`, `LAMP`, `LOGICOUT`, `SEG7`, and `over` alerts).
  - Isolated `analyze('op' | 'ac' | 'dc' | 'tran', opts)` returning results keyed by schematic net and part IDs without disturbing the running simulation.
- `streams.js` — `RingStream` and `StreamManager` with min/max-preserving decimation for oscilloscopes and instruments.
- `history.js` — Bounded-memory keyframe + delta `HistoryStore` with event markers and Time River ribbon summarization.
- `strings.js` — Bilingual Arabic/English runtime status and error messages (`RUNTIME_STRINGS`, `makeBilingualError`).
- `stubs.js` / `stub-analog.js` — Feature-detecting engine loader (`resolveEngines`); real A02/A03/A04/A05 modules are loaded by default, keeping stubs only for explicit `forceStubs` or missing-module fallback.
- `river.js` — Time River canvas UI in `#barq-river` (owned by A07).

## Tests & Dev Harness

- Unit & Worker transfer tests: `node --test 'app/runtime/test/**/*.test.mjs'`
- Browser harness (uses real Web Worker): `/app/dev/runtime.html`
