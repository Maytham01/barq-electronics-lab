# BARQ | بَرْق — Analytic Verification & Accuracy Report

> Auto-generated from [`app/verify/results.json`](../app/verify/results.json) by [`app/verify/run.mjs`](../app/verify/run.mjs).
> No hand-edited numbers. Unready modules are reported honestly as `skipped`.

- **Generated:** `2026-11-25T03:32:04.402Z`
- **Node:** `v22.20.0` (linux)
- **Total Suite Runtime:** `1342.70 ms`

## Summary

| Metric | Value |
|---|---|
| Total Cases | 24 |
| Exact Closed-Form Cases | 22 |
| First-Order Engineering Approximations | 2 |
| Passed | 24 |
| Failed | 0 |
| Skipped (awaiting upstream modules) | 0 |
| Worst Relative Error (exact closed-form cases) | 1.1718% |
| Median Relative Error (exact closed-form cases) | 0.0001% |

## Module Readiness

| Module | Entry File | Status | Modified |
|---|---|---|---|
| A05_catalog | `app/catalog/catalog.js` | READY | 2026-11-24T23:32:02.597Z |
| A05_connectivity | `app/model/connectivity.js` | READY | 2026-11-24T22:51:19.014Z |
| A05_compile | `app/model/compile.js` | READY | 2026-11-24T23:33:07.911Z |
| A02_analog | `app/engine/analog/index.js` | READY | 2026-11-25T01:45:46.753Z |
| A03_devices | `app/engine/devices/index.js` | READY | 2026-11-24T23:42:55.020Z |
| A04_digital | `app/engine/digital/index.js` | READY | 2026-11-24T23:29:49.656Z |
| A12_runtime | `app/runtime/scheduler.js` | READY | 2026-11-25T01:46:22.828Z |

## Exact Closed-Form Validation Cases

| ID | Category | Case | Metric | Expected | Got | Rel Error | Tolerance | Time (ms) | Status |
|---|---|---|---|---|---|---|---|---|---|
| `dc-wheatstone-balanced` | dc | Balanced Wheatstone Bridge | `V_AB` | 0 V | -1.7764e-15 V | 1.7764e-15 | ±1.0000e-9 | 4.66 | PASS |
| `dc-wheatstone-unbalanced` | dc | Unbalanced Wheatstone Bridge | `V_AB` | 2.9448e-4 V | 2.9448e-4 V | 0.0000% | ±0.01% + ±1.0000e-9 | 0.86 | PASS |
| `dc-r2r-ladder` | dc | 4-Bit R-2R Ladder Network | `V_out` | 3.4375 V | 3.4375 V | 0.0000% | ±0.01% + ±1.0000e-9 | 2.42 | PASS |
| `dc-superposition` | dc | Linear Network Superposition | `V_B` | 9.2903 V | 9.2903 V | 0.0000% | ±0.01% + ±1.0000e-9 | 2.11 | PASS |
| `dc-dependent-sources` | dc | Dependent Sources (VCVS & VCCS) | `V_out` | 4 V | 4 V | 0.0000% | ±0.01% + ±1.0000e-9 | 0.70 | PASS |
| `tran-rc-step` | transient | RC Step Response (τ & Energy) | `v_C(τ)` | 1.9673 V | 1.9673 V | 0.0013% | ±0.5% + ±1.0000e-4 | 8.45 | PASS |
| `tran-rl-step` | transient | RL Step Response (τ & Energy) | `i_L(τ)` | 0.039347 A | 0.039346 A | 0.0013% | ±0.5% + ±1.0000e-5 | 5.48 | PASS |
| `tran-rlc-underdamped` | transient | Underdamped Series RLC Transient | `V_peak` | 13.369 V | 13.369 V | 0.0047% | ±1% + ±0.001 | 13.69 | PASS |
| `ac-rc-lowpass` | ac | 1st-Order RC Low-Pass Filter (Mag & Phase) | `|H(f_c)|` | 0.99802 V/V | 0.99802 V/V | 0.0000% | ±0.2% + ±1.0000e-4 | 2.04 | PASS |
| `ac-sallen-key-butterworth` | ac | 2nd-Order Sallen–Key Butterworth LPF | `|H(f_0)|` | -172.46 V/V | -172.46 V/V | 0.0036% | ±0.5% + ±1.0000e-4 | 2.25 | PASS |
| `ac-rlc-resonance-q` | ac | Series RLC Resonance & Quality Factor Q | `Q_factor` | 159.15 - | 159.2 - | 0.0298% | ±1% + ±0.05 | 3.61 | PASS |
| `ac-opamp-gains` | ac | Op-Amp Inverting & Non-Inverting Gains | `A_v` | -5 V/V | -4.9999 V/V | 0.0011% | ±0.1% + ±1.0000e-4 | 0.83 | PASS |
| `ac-opamp-gbw` | ac | Op-Amp GBW Bandwidth Roll-Off | `|A_cl(f_c)|` | 0.099995 V/V | 0.099206 V/V | 0.7890% | ±2% + ±0.001 | 1.15 | PASS |
| `ac-transformer-ratio` | ac | Transformer Voltage & Impedance Ratio | `V_s / V_p` | 19.992 V/V | 19.99 V/V | 0.0100% | ±1.5% + ±0.001 | 0.54 | PASS |
| `semi-diode-shockley` | semis | Diode Shockley I–V Points (1N4148) | `V_D(10mA)` | 0.47989 V | 0.47989 V | 0.0000% | ±0.3% + ±0.001 | 4.03 | PASS |
| `semi-bjt-bias` | semis | BJT Voltage-Divider Bias Point (2N2222) | `I_C` | 0.0020225 A | 0.0020225 A | 0.0001% | ±1% + ±1.0000e-5 | 1.93 | PASS |
| `semi-mosfet-squarelaw` | semis | MOSFET Saturation Square Law (2N7000) | `I_D` | 0.045467 A | 0.045467 A | 0.0000% | ±1% + ±1.0000e-5 | 1.74 | PASS |
| `ic-555-astable` | semis | 555 Timer Astable Frequency & Duty Cycle | `frequency` | 267.17 Hz | 264.04 Hz | 1.1717% | ±2.5% + ±1 | 14.32 | PASS |
| `dig-truth-tables` | digital | Logic Gate Truth Tables & t_pd Timing | `truth_matches` | 28 bits | 28 bits | 0.0000% | ±0 | 3.88 | PASS |
| `dig-dff-timing` | digital | D Flip-Flop Rising-Edge & t_pd Timing | `Q_state` | 6 bit | 6 bit | 0.0000% | ±0 | 0.53 | PASS |
| `dig-counter4` | digital | 4-Bit Binary Counter Sequence & Timing | `count_steps` | 17 count | 17 count | 0.0000% | ±0 | 0.75 | PASS |
| `mixed-logic-led` | mixed | Mixed-Signal: Logic Output Driving an LED | `I_LED(high)` | 0.011938 A | 0.011937 A | 0.0094% | ±2% + ±1.0000e-4 | 5.20 | PASS |

## First-Order Engineering Approximations

> These benchmarks compare full nonlinear simulation against textbook first-order approximations and are excluded from the exact closed-form worst/median error summary.

| ID | Category | Case | Metric | Approx Expected | Got | Diff | Tolerance | Time (ms) | Status |
|---|---|---|---|---|---|---|---|---|---|
| `semi-zener-regulation` | semis | Zener Shunt Voltage Regulation (1N4733A) | `V_out(12V)` | 4.9761 V | 5.064 V | 1.7665% | ±2% + ±0.05 | 0.79 | PASS |
| `semi-halfwave-ripple` | semis | Half-Wave Rectifier Ripple (ΔV ≈ I / fC) | `ΔV_pp` | 1.7039 V | 1.5091 V | 11.4344% | ±12% + ±0.05 | 24.58 | PASS |

- **`semi-zener-regulation`**: Compared against a piecewise-linear breakdown approximation that neglects the soft Zener knee curvature.
- **`semi-halfwave-ripple`**: Compared against the first-order textbook approximation ΔV ≈ I/(fC), which ignores the finite diode conduction interval.
