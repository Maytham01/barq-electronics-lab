# BARQ | بَرْق — Quality Assurance Log (A10)

> Maintained by A10 (VERIFY & QA). Only directly observed defects, test outputs, and screenshot inspections are recorded.

---

## 1. Full Test Sweep (2026-11-25T04:35+03:00)

Command: `node --test "app/<module>/test/**/*.test.mjs"` (Node `v22.20.0`)

| Module | Passed | Failed | Skipped | Status |
|---|---:|---:|---:|---|
| `core` | 23 | 0 | 0 | PASS |
| `engine/analog` | 37 | 0 | 0 | PASS |
| `engine/devices` | 45 | 0 | 0 | PASS |
| `engine/digital` | 26 | 0 | 0 | PASS |
| `model` | 50 | 0 | 0 | PASS |
| `editor` | 27 | 0 | 0 | PASS |
| `flow` | 25 | 0 | 0 | PASS |
| `instruments` | 20 | 0 | 0 | PASS |
| `labs` | 11 | 0 | 0 | PASS |
| `runtime` | 18 | 0 | 0 | PASS |
| `ui` | 5 | 0 | 0 | PASS |
| `verify` | 15 | 0 | 0 | PASS |
| **Total** | **302** | **0** | **0** | **PASS** |

Additional verification runs:
- `node app/verify/run.mjs`: **24/24** analytic validation cases passed (22 exact closed-form cases, worst rel. error `1.1647%`, median `0.0001%`; 2 engineering approximation cases separated and clearly labeled).
- All **38/38** example circuits in `app/examples/` validated (`validateDoc`), compiled with 0 warnings, and simulated cleanly (`ckt.op()` / `digital.advanceTo()`).
- All **25/25** university labs in `app/labs/catalog/` compiled with 0 warnings and passed headless grading against the real A02/A03/A04/A05 engines (`app/labs/test/labs.test.mjs`).

---

## 2. Open QA Issues (Active)

### [QA-004] A02 — `tran()` LTE blowup & silent 5M-step truncation (`bjt-ce-amplifier` at `tstep=5e-6`)
- **Severity:** High
- **Location:** `app/engine/analog/context.js:471-528` (`estimateLTERatio`) and `app/engine/analog/solve.js:998-1000`, `1071-1081` (`TransientStepper.advanceTo`)
- **Logged to:** `.orchestra/requests/A02.md` (03:55)
- **Repro:** Compile `app/labs/catalog/bjt-ce-amplifier.js` and run `ckt.tran({ tstop: 0.005, tstep: 5e-6 })` (also reproduces with `method: 'be'` and `method: 'bdf2'`).
- **Expected:** Either completes `tstop = 0.005 s` cleanly (note `tstep: 1e-6, tmax: 2e-6` finishes in ~53 ms / 2503 steps), or returns `{ ok: false, code: 'E_TIMESTEP' }`.
- **Actual:** At step 2 (`t = 15 µs`), `estimateLTERatio` triggers `errI / iTol ≈ 6.94` across the BE (`order=1`) → Trap (`order=2`) transition. Repeated rejections shrink `dt` to `2 * dtMin`; `solve.js:1072` then skips rejection and executes all `5,000,000` steps (~23 s) stopping at `t = 10.78 µs` while returning `{ ok: true }` with truncated results.
- **Workaround in `app/labs/catalog/bjt-ce-amplifier.js`:** Configured `tstep: 1e-6, tmax: 2e-6`.

### [QA-005] A07 — WebGL2 shader compile failure (`u_themeMix` undeclared)
- **Severity:** High (visual / performance)
- **Location:** `app/flow/webgl2.js:41` (`compileShader`), triggered from `app/flow/shaders.js`
- **Logged to:** `.orchestra/requests/A07.md` (also reported by A01 at 04:32)
- **Repro:** Open `http://localhost:8990/app/index.html?example=ce-amplifier` or `http://localhost:8990/site/?lang=ar` in headless Edge.
- **Expected:** WebGL2 HDR bloom pipeline compiles cleanly with zero console warnings.
- **Actual:** Console prints `[warning] [barq/flow] WebGL2 init failed, falling back to Canvas2D: Error: ERROR: 0:40: 'u_themeMix' : undeclared identifier`.

### [QA-006] A01 — `app/index.html` omits `<script src="./vendor/katex/katex.min.js" defer>`
- **Severity:** Low (mitigated in `app/labs/katex.js`)
- **Location:** `app/index.html:13`
- **Logged to:** `.orchestra/requests/A01.md` (04:45)
- **Expected:** `katex.min.js` included alongside `katex.min.css` so KaTeX is immediately available to all modules.
- **Actual:** Only `katex.min.css` was linked. (`app/labs/katex.js` now dynamically loads `../vendor/katex/katex.min.js` if missing.)

---

## 3. Resolved Issues Log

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
