# BARQ Analog Engine (`app/engine/analog`)

SPICE-grade Modified Nodal Analysis (MNA) circuit solver in pure JavaScript (ES modules, zero dependencies, runs in Node 22 and Web Workers).

## Files

- `index.js` — Public entry point exporting `createCircuit(analogNetlist, { devices, options })` plus `SparseMatrix` and `ComplexSparseMatrix`.
- `sparse.js` / `sparse-complex.js` — Real and complex linear solvers with automatic dense fallback (`n <= 16`) and Markowitz threshold-pivoted sparse LU with symbolic reuse + iterative refinement.
- `context.js` — MNA setup (`setup(el, c)`), stamping context `s`, companion-model integration (`trap`, `bdf2`, `be`), `pnjlim`/`fetlim`, and LTE estimation.
- `solve.js` — Newton–Raphson solver, DC OP fallbacks (`gmin` stepping, source stepping, pseudo-transient rescue), DC sweep (auto-resolving `V`/`I`/`VO`/`V1`/`offset` by source type), AC small-signal sweep, adaptive transient (SPICE3 `cktterr` LTE control, breakpoints, UIC, TR-BDF2 ringing damping, guaranteed `E_TIMESTEP` error if `dt` collapses), and `realtime({ tmax })`.
- `errors.js` — Bilingual Arabic/English error and warning builders (`E_SINGULAR`, `E_NO_CONVERGE`, `E_TIMESTEP`, `W_FLOATING_NODE`, etc.).

---

## Stamping Context & Device Interface (CONTRACT §8.2)

### 1. `setup(el, c)`

Runs once per element during `createCircuit()`. `el` is a shallow clone with `el.nodes`, `el.params`, and `el.n` (pre-populated with mapped node indices, `-1` for ground `'0'`).

`c` provides:
- `c.node(name)` → MNA index (`-1` for `'0'`, `0..numNodes-1` otherwise)
- `c.branch(el, k = 0)` → idempotent extra MNA row index (`>= numNodes`) for element `el` (consistent with `dev.branches`)
- `c.branchOf(elemId, k = 0)` → allocates/retrieves `k`-th branch row of another element by `id` (or `part`), safe regardless of element ordering (for `F`, `H`, `K`)
- `c.state(el, k = 0)` → idempotent state slot index `0..numStates-1`
- `c.element(elemId)` → element object by `id` (or `part`)
- `c.model(name)` / `c.models` → model lookup from `netlist.models` / `options.models`

### 2. Stamping Context `s`

- **Matrix & RHS stamping (ground `-1` ignored automatically):**
  - `s.G(i, j, g)` — accumulate real conductance/MNA entry at `(i, j)` (in `ac` fallback when `dev.ac` is absent, automatically stamps `(g, 0)` into `Gc`)
  - `s.Gc(i, j, re, im)` — accumulate complex entry `(re + j*im)` at `(i, j)`
  - `s.I(i, cur)` — accumulate real RHS entry at `i` (ignored in `ac` fallback)
  - `s.Ic(i, re, im)` — accumulate complex RHS entry at `i`
- **Solution vectors:**
  - `s.x(i)` — current Newton iterate (`0` when `i < 0`)
  - `s.xo(i)` — previous accepted solution (`0` when `i < 0`)
- **Simulation state flags:**
  - `s.mode`: `'dcop' | 'tran' | 'ac' | 'dcsweep'`
  - `s.t`: current simulation time (`s`)
  - `s.dt`: current timestep (`s`, `0` in DC/AC/initial `t=0`)
  - `s.method`: `'trap' | 'bdf2' | 'be'`
  - `s.order`: `1` or `2` (first step after `t=0` and first step after any breakpoint force `order = 1`)
  - `s.omega`: `2 * Math.PI * f` during `'ac'`, `0` otherwise
  - `s.gmin`: current junction/shunt minimum conductance (elevated during `gmin` stepping)
  - `s.srcFactor`: `0..1` source scaling factor (ramped `0 -> 1` during source stepping)
  - `s.first`: `true` on first Newton iteration of a step / OP
  - `s.uic`: `true` during the initial `t = 0` solve when `tran({ uic: true })`
- **Integration & State:**
  - `s.integrate(el, slot, q, dqdv)` → `{ geq, ceq, ag0, ccap, i }`
    - Stores `state0[slot] = q` and tracks derivative `ccap = dq/dt = ag0 * q + ceq`.
    - `geq = ag0 * dqdv`.
    - `ceq = b_hist`: for linear `q = C * v`, `i = geq * v + ceq`:
      - Capacitor (`a` to `b`): stamp `G(na,na,geq); G(na,nb,-geq); G(nb,na,-geq); G(nb,nb,geq); I(na,-ceq); I(nb,ceq)`.
      - Inductor branch (`va - vb - geq * i_L = ceq`): stamp `G(br,a,1); G(br,b,-1); G(br,br,-geq); I(br,ceq)`.
    - For nonlinear `q(v)`, total branch charge current is `ccap = ag0 * q + ceq` (`= geq * v + ceq_nl` where `ceq_nl = ccap - geq * v = ceq + ag0 * (q - dqdv * v)`).
    - In `'dcop'`, `'dcsweep'`, `'ac'`, or when `s.dt === 0`, still saves `state0[slot] = q` (to initialize `t = 0` before transient step 1) and returns `{ geq: 0, ceq: 0, ag0: 0, ccap: 0, i: 0 }`.
  - `s.state0(slot, val?)` — read (or optionally write) current state slot
  - `s.state1(slot)` — previous accepted state slot
- **Initial Conditions (`uic`):**
  - When `s.uic && s.mode === 'tran' && s.t === 0`:
    - `C`/`CPOL`: enforce `v = el.params.ic ?? 0` (e.g. via stiff conductance `g_ic = 1e6` and `I_ic = g_ic * v_ic`) and call `s.integrate(el, slot, C * v, C)` so `state0` is initialized consistently.
    - `L`: stamp `G(br, br, 1); I(br, el.params.ic ?? 0)` and call `s.integrate(el, slot, L * i_L, L)`.
- **Limiting & Constants:**
  - `s.pnjlim(vnew, vold, vt, vcrit)` → clamped `number`; automatically calls `s.noncon()` if clamped.
  - `s.fetlim(vnew, vold, vto)` → clamped `number`; automatically calls `s.noncon()` if clamped.
  - `s.vt(T = 300.15)` → thermal voltage `k_B * T / q_e`.
  - `s.noncon()` — mark current Newton iteration as not yet converged.
- **Limiting hook & live parameters:**
  - If `dev.limit(el, s)` is defined, it is called immediately before `dev.load(el, s)` on every Newton iteration. Devices may also call `pnjlim`/`fetlim` directly inside `load(el, s)`.
  - **`probe(el, s)` must be read-only:** never call `s.integrate()` inside `probe()` (that mutates `state0`/`ccap0`). Save the companion current `i` returned by `s.integrate()` during `load(el, s)` on `el` and read it in `probe(el, s)`.
  - `rt.setParam(elemId, key, value)` updates `el.params[key] = value` **before** calling `dev.set?.(el, key, value)`, then resets the transient order to `1` and trims `dt` for a clean transition.
