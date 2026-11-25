# BARQ | بَرْق — Quality Assurance Log (A10)

> Maintained by A10 (VERIFY & QA). Only directly observed defects, test outputs, and screenshot inspections are recorded.

---

## 1. Final Stabilisation Test Sweep (2026-11-25T06:27+03:00)

Command: `node --test "app/<module>/test/**/*.test.mjs"` (Node `v22.20.0`)

| Module | Passed | Failed | Skipped | Status |
|---|---:|---:|---:|---|
| `core` | 24 | 0 | 0 | PASS |
| `engine/analog` | 41 | 0 | 0 | PASS |
| `engine/devices` | 54 | 0 | 0 | PASS |
| `engine/digital` | 27 | 0 | 0 | PASS |
| `model` | 51 | 0 | 0 | PASS |
| `editor` | 31 | 0 | 0 | PASS |
| `flow` | 26 | 0 | 0 | PASS |
| `instruments` | 20 | 1 | 0 | FAIL (`QA-010`) |
| `labs` | 11 | 0 | 0 | PASS |
| `runtime` | 19 | 0 | 0 | PASS |
| `ui` | 8 | 0 | 0 | PASS |
| `verify` | 15 | 0 | 0 | PASS |
| **Total** | **327** | **1** | **0** | **327/328** |

Additional verification runs:
- `node app/verify/run.mjs`: **24/24** analytic validation cases passed (`511.16 ms`, 22 exact closed-form cases, worst rel. error `1.1717%`, median `0.0001%`; 2 engineering approximation cases separated and clearly labeled).
- All **38/38** example circuits in `app/examples/` validated (`validateDoc`), compiled with 0 warnings, and simulated cleanly (`ckt.op()` / `digital.advanceTo()`).
- All **25/25** university labs in `app/labs/catalog/` compiled with 0 warnings and passed headless grading against the real A02/A03/A04/A05 engines (`app/labs/test/labs.test.mjs`).
- Live headless Edge E2E verification in `/app/` (`.orchestra/shots/out/A10-app-labs-e2e.json`): tested `openLab`, canvas load, `Highlight on Canvas`, `Open Instrument`, and `Read from Simulator` across 5 labs spanning all 5 courses (`ohms-law-series-parallel`, `rc-filters-bode`, `zener-regulator`, `opamp-inverting-noninverting`, `logic-gates-truth-tables`) — all passed with **0 console errors/warnings**.
- Visual Arabic/English + Night/Day verification in headless Edge:
  - `/app/verify/accuracy.html?lang=ar&theme=day` (`A10-accuracy-day-ar-v3.png`), `/app/dev/labs.html?lang=ar&theme=day` (`A10-labs-day-ar-v3.png`), and `/site/?lang=ar` (`A10-qa-site-ar.png`) all passed with **0 console errors/warnings**.
  - All 12 orchestrator review pages (`ORCH-r0530-*.json`) passed with **0 console errors**.

---

## 2. Open QA Issues (Active)

### [QA-010] A08 — `app/instruments/test/api.test.mjs:261` fails (`Expected 1N4148 Vf ~0.65V, got 100.10494483373458`) (06:25) → OPEN (reported to `.orchestra/requests/A08.md`)
- **Location:** `app/instruments/probes.js:159-161` (`resolvePartPinNets`), `app/instruments/probes.js:260-262` (`findNetPoint`), and `app/instruments/test/api.test.mjs:217,259-261`.
- **Repro:** `node --test 'app/instruments/test/**/*.test.mjs'`
- **Expected vs Actual:** Expected `measureResistanceOnCopy(realApp, { part: 'D1' })` to inject `+1 mA` into anode `D1.a` and measure forward drop `~0.585 V`; actual `vDrop = 100.10494483373458` V (`100 V` reverse breakdown).
- **Root Cause:** `api.test.mjs:217` passes `catalog` (the dictionary `{ R, D, ... }`, not the module namespace) and `model: { connectivity, pinWorld, transformPoint }` (without `model.catalog`). `resolvePartPinNets` (`probes.js:159-161`) checks `app?.catalog?.part?.(...) || app?.catalog?.catalog?.[...] || app?.model?.catalog?.[...]`, missing `app?.catalog?.[partObj?.type]`. Falling back to `Object.keys(conn.pinNet)` iterates net `'0'` (`D1.k`) before `'VA'` (`D1.a`), reversing the diode polarity.

---

## 3. Resolved Issues Log

### [QA-009] A08 — `.bi-section-hdr` applies `letter-spacing: 0.06em` to Arabic text (05:35) → RESOLVED
- **Location:** `app/instruments/instruments.css:901-913` (`.bi-section-hdr`)
- **Detail:** Fixed by A08 with `:lang(ar) .bi-section-hdr, [dir="rtl"] .bi-section-hdr { letter-spacing: 0; text-transform: none; }`.

### [QA-004] A02/A03 — `tran()` LTE blowup & silent 5M-step truncation (`bjt-ce-amplifier` at `tstep=5e-6`) (03:55) → RESOLVED
- **Location:** `app/engine/devices/` (`dcop` `s.integrate()` initialization) and `app/engine/analog/`
- **Detail:** Verified on 05:43 across `trap` (`45.3 ms`, `1002` pts, `tLast=0.005`), `bdf2` (`25.4 ms`, `1002` pts, `tLast=0.005`), and `be` (`15.8 ms`, `1002` pts, `tLast=0.005`).

### [QA-005] A07 — WebGL2 shader compile failure (`u_themeMix` undeclared) (04:32) → RESOLVED
- **Location:** `app/flow/shaders.js`
- **Detail:** Fixed by A07; verified in live Edge screenshots `A10-app-labs-e2e.json` and `A10-qa-site-ar.json` with 0 console warnings/errors.

### [QA-006] A01 — `app/index.html` omits `<script src="./vendor/katex/katex.min.js" defer>` (04:45) → RESOLVED
- **Location:** `app/index.html:15`
- **Detail:** Added by A01 (`<script src="./vendor/katex/katex.min.js" defer></script>`).

### [QA-001] A02 — Linear transient fast-path stale `state0`/`ccap0` (02:10) → RESOLVED
- **Location:** `app/engine/analog/solve.js:204-213`
- **Detail:** Linear circuits with `C`/`L`/`XFMR` exploded to `NaN` after ~8 µs because `!ctx.hasNonlinear` fast-path exited before updating `state0`/`ccap0` with the new `ctx.x`. Fixed by A02; verified via `tran-rc-step`, `tran-rl-step`, `tran-rlc-underdamped` (all ≤ 0.005% error) and 100-node transient benchmark (< 2 ms/step).

### [QA-002] A02 — `ReferenceError: s is not defined` in `solve.js:321` (02:17) → RESOLVED
- **Location:** `app/engine/analog/solve.js:320-325`
- **Detail:** Fixed by A02 (`ctx.s`); all 37 `engine/analog` tests and 24 `verify` cases pass.

### [QA-003] A09/A10 — 10 curriculum lab schematics failed compilation/simulation (03:22–03:55) → RESOLVED
- **Location:** `app/labs/catalog/` (`rc-filters-bode`, `rectifier-ripple`, `bjt-ce-amplifier`, `mosfet-characteristics`, `opamp-inverting-noninverting`, `opamp-integrator`, `timer-555-astable`, `logic-gates-truth-tables`, `flip-flops`, `counter-4bit-seg7`) and `app/labs/grader.js`
- **Detail:** Orthogonal wire crossings with shared vertices/pins shorted adjacent IC/op-amp/gate pins; `opamp-integrator` needed `uic: true`; `mosfet-characteristics` (`2N7000` at `Vgs=3.5V`, `Rd=220Ω`) was deep in triode (`Vds=0.149V`) instead of saturation (`Vgs=2.5V` → `Vds=3.85V`). All 25 labs now compile with 0 warnings and pass `gradeLabHeadless` against A02/A03/A04/A05.

### [QA-007] A06 — `pinOutwardDir` `-0` & `LOGICOUT` symbol overlay tests (04:07) → RESOLVED
- **Location:** `app/editor/test/geometry.test.mjs:231` and `app/editor/test/symbols.test.mjs:125`
- **Detail:** Resolved by A06; `editor` suite now 27/27 passing.

### [QA-008] A02/A12 — `scheduler.test.mjs` CLOCK+LED & digital loop tests (04:07) → RESOLVED
- **Location:** `app/runtime/test/scheduler.test.mjs:152, 329`
- **Detail:** Resolved by A02; `runtime` suite now 18/18 passing.
