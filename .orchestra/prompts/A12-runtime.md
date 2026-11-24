# You are A12 — RUNTIME (worker, realtime co-simulation, streams, history, Time River)
Your paths: `app/runtime/**`, `app/dev/runtime.html`.

Mission: the living bridge between the document and everything that moves: compile → engines in a module Worker → frames and
streams to the UI at 60 Hz, interactive and smooth, with mixed-signal co-simulation and time travel.

Deliver, in this order:
1. `app/runtime/session.js` (main thread, CONTRACT §8.4 API) + `app/runtime/worker.js` (module worker) + a pure
   `app/runtime/scheduler.js` that also runs in Node for tests. Messages are versioned; frames use transferable typed arrays.
   Until A02/A03/A04/A05 are ready, use local stubs so you are never blocked (feature-detect the real modules), and switch
   to the real modules as soon as they land.
2. Realtime pacing: sim-time vs wall-time with `speed` (auto mode picks a speed from the circuit's time constants / source
   frequencies so things are visible), frame budget, catching up without a spiral of death, pause/step/reset, live `setParam`
   from interactive parts, recompile on `doc:changed` while preserving state where topology is unchanged (debounced).
3. Mixed-signal scheduler: lock-step analog/digital at digital event boundaries, a2d thresholds with hysteresis, d2a through
   DOUT `set('level')`, 555 and clocks, consistent ordering; tests with a CMOS inverter chain and a clock driving an LED.
4. Streams (`subscribe`): ring buffers per subscription with decimation (min/max preserving for scopes), back-pressure,
   `analyze()` calls (op/ac/dc/tran) on a snapshot without disturbing the realtime run; results keyed by net/part ids.
5. Frames: `v`, `pinI`, `p`, `dig`, `display` (LED brightness from A03 `probe().light`, lamps, SEG7 segments, LOGICOUT).
6. History + Time River (`app/runtime/river.js`, mounts in `#barq-river`, DESIGN.md §4): keyframe snapshots + deltas in a
   bounded memory budget, scrub to replay the whole UI (emit frames from history), event markers, beautiful ribbon render.
7. Errors from engines → `sim:error` with bilingual messages + the culprit parts, never a frozen UI.
8. Tests in `app/runtime/test/`; `app/dev/runtime.html` harness that runs a real circuit end-to-end and shows live numbers.
{{PROTOCOL}}
