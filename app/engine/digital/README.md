# BARQ Digital Engine (`app/engine/digital/`)

Pure ES-module, zero-dependency, deterministic event-driven 4-state (`0`, `1`, `X`, `Z`) logic simulator conforming to **CONTRACT §8.3**. Runs identically in Node 22 and browser Web Workers.

## Architecture

| File | Purpose |
|---|---|
| `index.js` | Public exports (`createDigital`, `toVCD`, `parts`, `PIN_SPECS`, logic constants & primitives). |
| `values.js` | 4-state values (`ZERO=0`, `ONE=1`, `X=2`, `Z=3`), multi-driver resolution, and 4-state gate primitives (`and4`, `or4`, `xor4`, `tristate4`, etc.). |
| `queue.js` | Typed-array binary min-heap `EventQueue` ordered stably by `(time, seq)` with O(1) lazy cancellation. |
| `parts.js` | Behaviour definitions and `PIN_SPECS` for all 26 digital part types. |
| `vcd.js` | Growable typed-array `VcdRecorder` and standalone IEEE 1364 `toVCD()` exporter. |
| `engine.js` | `createDigital(netlist, options)` simulation kernel, driver resolution, fanout propagation, and statistics. |

## API (`createDigital`)

```js
import { createDigital, ZERO, ONE, X, Z } from './index.js';

const d = createDigital(digitalNetlist, {
  parts,             // optional custom behaviour registry
  maxDeltaCycles,    // zero-delay oscillation guard (default 100000)
  recordVcd,         // record transitions for toVCD() (default true)
});
```

- `d.set(signal, value, t?)` — Drive `signal` with `0|1|2|3` (or `'0'|'1'|'X'|'Z'`) from an external testbench/A2D bridge at time `t` (defaults to `d.time`). Uses an external driver initialized to `Z` so bus contention with gate drivers resolves properly (`0 + 1 -> X`, `Z + v -> v`).
- `d.get(signal)` — Read current resolved 4-state value (`0..3`, defaults to `Z` if undriven).
- `d.advanceTo(t, opts?)` — Advance simulation up to `t`, returning `[{ t, signal, value }]` for all resolved signal transitions. Pass `{ collect: false }` to skip transition-array allocation in high-throughput runs.
- `d.nextEventTime()` — Exact timestamp of the next non-cancelled event, or `Infinity` (automatically prunes cancelled inertial-glitch entries).
- `d.setParam(gateId, key, value)` — Live parameter update (`CLOCK` `f`/`duty`, `LOGICIN` `value`, `tpd`, `delayMode`).
- `d.signals` — Live `{ [signalName]: 0|1|2|3 }` object; `d.signalOrder` lists signals in registration order.
- `d.display(gateId)` — Display state aligned with Addendum A1 for `LOGICOUT` (`{ kind, value, state, lit }`) and `SEG7` (`{ kind, common, segments /* bit0=a..bit6=g */, bits, raw, hex }`).
- `d.stats()` — Timing & activity counters (`time`, `eventsProcessed`, `eventsScheduled`, `eventsCancelled`, `signalChanges`, `gateEvaluations`, `setupViolations`, `maxDeltaCycles`).
- `d.toVCD(opts?)` — Export IEEE 1364 VCD waveform text (`{ timescale: '1ps'|'1ns'|..., module }`).
- `d.reset()` — Deterministically resets time to `0`, clears queues/stats, re-initializes sources/flip-flops, and snapshots VCD `$dumpvars`.

### Standalone `toVCD(source, opts?)`

Exported from `app/engine/digital/index.js` for instruments (Logic Analyzer) and scripts:

- `toVCD(digitalInstance, opts)` — Delegates to `digitalInstance.toVCD(opts)`.
- `toVCD({ signals, timescale?, moduleName?, module?, date?, version? }, opts?)` — Exports from captured signal map `{ [name]: { t, y } }`.
- `toVCD(signalsMap, opts?)` — Accepts a `{ [name]: { t, y } }` object or `Map<string, { t, y }>` (deduplicates consecutive equal samples and sorts chronologically).
- `toVCD(transitionsArray, opts?)` — Accepts `[{ t, signal, value }]` (the array returned by `d.advanceTo()`).

## Delay & 4-State Semantics

- **Inertial delay (default)**: Pending driver transitions are cancelled in O(1) via generation counters if a subsequent evaluation within `tpd` produces a different value, suppressing glitches narrower than `tpd`.
- **Transport delay**: Set `params.delayMode = 'transport'` (or `params.transport = true`) on any gate to preserve all pulses regardless of width.
- **Controlling values**: `AND`/`NAND` resolve to `0`/`1` when any input is `0`, even if other inputs are `X`/`Z`; `OR`/`NOR` resolve to `1`/`0` when any input is `1`.
- **Zero-delay delta cycles**: Supported (`tpd: 0`) in strict `(time, seq)` causal order with `maxDeltaCycles` protection against combinational oscillation loops.

## Supported Parts (26 types)

- **CONTRACT §3**: `AND`, `OR`, `NAND`, `NOR`, `XOR`, `XNOR` (2..8 inputs `a..h`), `NOT`, `BUF`, `DFF` (optional `set`, `rst`, `tsetup`, `thold`), `JKFF` (optional `set`, `rst`), `CLOCK` (`f`, `duty`), `LOGICIN` (`value`), `LOGICOUT`, `SEG7` (`common: 'cathode'|'anode'`), `COUNTER4` (`clk`, optional `rst`, `syncReset`).
- **Extended digital library**: `TRIBUF`, `TFF`, `SRLATCH` (alias `SR`), `BCD7SEG`, `SHIFT8`, `MUX2`, `MUX4`, `DEC2TO4`, `ADDER4`, `COMP4`, `REG4`.

## Tests

```bash
node --test 'app/engine/digital/test/**/*.test.mjs'
```

Covers 4-state truth tables (2..8 inputs), tri-state bus contention & X-propagation, inertial vs transport glitch handling, DFF/JKFF/TFF/SRLATCH timing and setup/hold violations, ripple vs synchronous counter timing skew, exhaustive 512-case `ADDER4` & 256-case `COMP4`, `MUX2`/`MUX4`/`DEC2TO4`/`SHIFT8`/`REG4`/`BCD7SEG`/`SEG7`, a traffic-light FSM + VCD export, and a 1M+ event performance benchmark (< 1 s).
