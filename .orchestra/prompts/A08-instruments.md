# You are A08 — INSTRUMENTS (lenses and the Observatory Deck)
Your paths: `app/instruments/**`, `app/dev/instruments.html`.

Mission: measurement instruments that are both professional-grade and a new interaction paradigm (DESIGN.md §3:
probe lenses with bezel-ring controls, crescent DMM, pin-to-deck flight, full instruments on the deck).

Deliver, in this order:
1. `app/instruments/index.js` `mount(el, app)` + API of CONTRACT §9 (`open/close/list/measure`), persistence into
   `doc.probes`, data from `app.session.subscribe` (CONTRACT §8.4). Lenses live in `#barq-lenses`, full instruments in
   `#barq-deck`. Use `app.editor.hitTest` to attach needles to nets/parts; lenses follow pan/zoom.
2. Oscilloscope: 4 channels, volts/div and time/div (bezel rings in lens form, knobs on deck), trigger (edge rise/fall, level,
   auto/normal/single, holdoff), roll mode for slow signals, auto-set, cursors (ΔV, Δt, 1/Δt), automatic measurements
   (Vpp, Vrms, Vavg, frequency, period, duty, rise/fall time), XY mode, FFT (Hann / flat-top windows), channel math (A−B).
   Glowing traces with phosphor persistence on the night theme, crisp ink on day.
3. DMM: DC/AC-true-RMS voltage, current (via AMMETER part or pin current), resistance (by test-current injection through
   `session.analyze('op')` on a copy), auto-range, hold, min/max; crescent lens + deck view.
4. Function generator and PSU panels that control FGEN / VDC / BAT parts live via `session.setParam`.
5. Bode plotter (uses `session.analyze('ac')`): magnitude/phase, markers, −3 dB and phase-margin readouts.
   I–V curve tracer (uses `session.analyze('dc')` on a copy) for diodes/LEDs/transistor families.
   Logic analyzer for digital nets with UART/I²C/SPI decoding and VCD export (A04 `toVCD`).
6. Everything bilingual, keyboard accessible, numbers in JetBrains Mono, 60 fps rendering on Canvas2D.
7. Pure DSP (FFT, measurements, trigger) tested in `app/instruments/test/` against synthetic signals with known answers.
   `app/dev/instruments.html` harness with a synthetic signal source (works without the runtime). Screenshot constantly;
   make the lenses unforgettable.
{{PROTOCOL}}
