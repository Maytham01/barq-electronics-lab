# BARQ | بَرْق — Analytic Verification & Accuracy Report

> Auto-generated from [`app/verify/results.json`](../app/verify/results.json) by [`app/verify/run.mjs`](../app/verify/run.mjs).
> No hand-edited numbers. Unready modules are reported honestly as `skipped`.

- **Generated:** `2026-11-24T23:16:15.673Z`
- **Node:** `v22.20.0` (linux)
- **Total Suite Runtime:** `443.16 ms`

## Summary

| Metric | Value |
|---|---|
| Total Cases | 24 |
| Passed | 11 |
| Failed | 8 |
| Skipped (awaiting upstream modules) | 5 |
| Worst Relative Error (executed cases) | 27.4638% |
| Median Relative Error (executed cases) | 0.0000% |

## Module Readiness

| Module | Entry File | Status | Modified |
|---|---|---|---|
| A05_catalog | `app/catalog/catalog.js` | READY | 2026-11-24T22:46:30.768Z |
| A05_connectivity | `app/model/connectivity.js` | READY | 2026-11-24T22:51:19.014Z |
| A05_compile | `app/model/compile.js` | READY | 2026-11-24T23:01:13.664Z |
| A02_analog | `app/engine/analog/index.js` | READY | 2026-11-24T23:02:31.959Z |
| A03_devices | `app/engine/devices/index.js` | READY | 2026-11-24T23:06:29.300Z |
| A04_digital | `app/engine/digital/index.js` | READY | 2026-11-24T22:50:27.657Z |
| A12_runtime | `app/runtime/scheduler.js` | READY | 2026-11-24T23:08:24.946Z |

## Validation Cases

| ID | Category | Case | Metric | Expected | Got | Rel Error | Tolerance | Time (ms) | Status |
|---|---|---|---|---|---|---|---|---|---|
| `dc-wheatstone-balanced` | dc | Balanced Wheatstone Bridge | `V_AB` | 0 V | -1.7764e-15 V | 1.7764e-15 | ±1.0000e-9 | 4.12 | PASS |
| `dc-wheatstone-unbalanced` | dc | Unbalanced Wheatstone Bridge | `V_AB` | 2.9448e-4 V | 2.9448e-4 V | 0.0000% | ±0.01% + ±1.0000e-9 | 2.08 | PASS |
| `dc-r2r-ladder` | dc | 4-Bit R-2R Ladder Network | `V_out` | 3.4375 V | 3.4375 V | 0.0000% | ±0.01% + ±1.0000e-9 | 1.88 | PASS |
| `dc-superposition` | dc | Linear Network Superposition | `V_B` | 9.2903 V | 9.2903 V | 0.0000% | ±0.01% + ±1.0000e-9 | 2.03 | PASS |
| `dc-dependent-sources` | dc | Dependent Sources (VCVS & VCCS) | `V_out` | 4 V | 4 V | 0.0000% | ±0.01% + ±1.0000e-9 | 0.62 | PASS |
| `tran-rc-step` | transient | RC Step Response (τ & Energy) | `v_C(τ)` | — | — | — | ±0.5% + ±1.0000e-4 | 1.02 | FAIL: s is not defined |
| `tran-rl-step` | transient | RL Step Response (τ & Energy) | `i_L(τ)` | — | — | — | ±0.5% + ±1.0000e-5 | 0.52 | FAIL: s is not defined |
| `tran-rlc-underdamped` | transient | Underdamped Series RLC Transient | `V_peak` | — | — | — | ±1% + ±0.001 | 0.40 | FAIL: s is not defined |
| `ac-rc-lowpass` | ac | 1st-Order RC Low-Pass Filter (Mag & Phase) | `|H(f_c)|` | — | — | — | ±0.2% + ±1.0000e-4 | 0.71 | FAIL: s is not defined |
| `ac-sallen-key-butterworth` | ac | 2nd-Order Sallen–Key Butterworth LPF | `|H(f_0)|` | — | — | — | ±0.5% + ±1.0000e-4 | 0.00 | SKIPPED (Waiting for A03 devices [OPAMP] not implemented yet) |
| `ac-rlc-resonance-q` | ac | Series RLC Resonance & Quality Factor Q | `Q_factor` | — | — | — | ±1% + ±0.05 | 0.48 | FAIL: s is not defined |
| `ac-opamp-gains` | ac | Op-Amp Inverting & Non-Inverting Gains | `A_v` | — | — | — | ±0.1% + ±1.0000e-4 | 0.00 | SKIPPED (Waiting for A03 devices [OPAMP] not implemented yet) |
| `ac-opamp-gbw` | ac | Op-Amp GBW Bandwidth Roll-Off | `|A_cl(f_c)|` | — | — | — | ±2% + ±0.001 | 0.00 | SKIPPED (Waiting for A03 devices [OPAMP] not implemented yet) |
| `ac-transformer-ratio` | ac | Transformer Voltage & Impedance Ratio | `V_s / V_p` | — | — | — | ±1.5% + ±0.001 | 0.48 | FAIL: s is not defined |
| `semi-diode-shockley` | semis | Diode Shockley I–V Points (1N4148) | `V_D(10mA)` | 0.47989 V | 0.47989 V | 0.0000% | ±0.3% + ±0.001 | 3.60 | PASS |
| `semi-zener-regulation` | semis | Zener Shunt Voltage Regulation (1N4733A) | `V_out(12V)` | 4.9761 V | 5.064 V | 1.7665% | ±2% + ±0.05 | 1.14 | PASS |
| `semi-halfwave-ripple` | semis | Half-Wave Rectifier Ripple (ΔV ≈ I / fC) | `ΔV_pp` | 1.7038 V | 1.5093 V | 11.4166% | ±12% + ±0.05 | 30.39 | PASS |
| `semi-bjt-bias` | semis | BJT Voltage-Divider Bias Point (2N2222) | `I_C` | 0.0020629 A | 0.0020225 A | 1.9594% | ±1% + ±1.0000e-5 | 1.71 | FAIL: tolerance exceeded |
| `semi-mosfet-squarelaw` | semis | MOSFET Saturation Square Law (2N7000) | `I_D` | 1.225 A | 0.88857 A | 27.4638% | ±1% + ±1.0000e-5 | 1.58 | FAIL: tolerance exceeded |
| `ic-555-astable` | semis | 555 Timer Astable Frequency & Duty Cycle | `frequency` | — | — | — | ±2.5% + ±1 | 0.00 | SKIPPED (Waiting for A03 devices [TIMER555] not implemented yet) |
| `dig-truth-tables` | digital | Logic Gate Truth Tables & t_pd Timing | `truth_matches` | 0 bits | 0 bits | 0.0000% | ±0 | 3.20 | PASS |
| `dig-dff-timing` | digital | D Flip-Flop Rising-Edge & t_pd Timing | `Q_state` | 0 bit | 0 bit | 0.0000% | ±0 | 0.43 | PASS |
| `dig-counter4` | digital | 4-Bit Binary Counter Sequence & Timing | `count_steps` | 0 count | 0 count | 0.0000% | ±0 | 0.76 | PASS |
| `mixed-logic-led` | mixed | Mixed-Signal: Logic Output Driving an LED | `I_LED(high)` | — | — | — | ±2% + ±1.0000e-4 | 0.00 | SKIPPED (Waiting for A03 devices [DOUT] not implemented yet) |
