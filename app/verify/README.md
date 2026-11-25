# BARQ Verify (`app/verify/`)

Analytic verification, cross-module contract conformance, performance benchmarking, and QA suite for BARQ (`A10`).

## Structure
- `cases/` — Closed-form & first-order engineering validation circuits:
  - `dc.mjs`: Wheatstone bridge (balanced & unbalanced), R-2R ladder, superposition, dependent sources (`E`, `G`, `F`, `H`).
  - `transients.mjs`: RC step, RL step, underdamped RLC step (overshoot, $\omega_d$, $\tau$).
  - `ac.mjs`: RC low-pass (magnitude & phase), 2nd-order Sallen–Key Butterworth, series RLC resonance & $Q$, op-amp closed-loop gains & GBW roll-off, transformer voltage/impedance ratio.
  - `semis.mjs`: 1N4148 Shockley I–V points, 1N4733A Zener shunt regulation (`reference: 'approximation'`), half-wave capacitor ripple $\Delta V \approx I/(fC)$ (`reference: 'approximation'`), BJT Q-point, 2N7000 MOSFET square law, 555 astable oscillator.
  - `digital-mixed.mjs`: 8 combinational gate truth tables & $t_{pd}$, DFF rising-edge timing, 4-bit binary counter (`COUNTER4`), mixed-signal CMOS `d2a` driving an `LED`.
- `run.mjs` — Compiles and executes every case through `A05` → `A02`/`A03`/`A04`, writing measured outputs strictly from execution into `app/verify/results.json` and regenerating `docs/ACCURACY.md`. Cases whose upstream dependencies are unready are recorded honestly as `skipped`.
- `accuracy.html`, `accuracy.js`, `accuracy.css` — Bilingual (Arabic RTL / English LTR, Night / Day) accuracy report page rendered dynamically from `results.json` with interactive Canvas2D simulated-vs-analytic plots and KaTeX formulas.
- `test/` — Unit, integration, contract conformance (`§3`, `§4`, `§5`, `§6`, `§7`, `§8`), performance (`§0 rule 10`), and determinism tests.

## Commands
```bash
node app/verify/run.mjs
node --test 'app/verify/test/**/*.test.mjs'
```
