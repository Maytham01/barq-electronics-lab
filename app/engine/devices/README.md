# BARQ Device Physics & Model Library (`app/engine/devices`)

Pure ES-module analog and mixed-signal device physics implementing **CONTRACT §8.2** against A02's MNA stamping context `s` (`app/engine/analog/`). Zero DOM dependencies; runs identically in Node 22 and Web Workers.

## Module Layout

| File | Exports | Scope |
|---|---|---|
| [`index.js`](./index.js) | `devices`, `models`, `LED_COLOR_MODEL` | Registry mapping every CONTRACT §8.2 & §3 part type to its device descriptor and sourced model parameters |
| [`models.js`](./models.js) | `models`, `LED_COLOR_MODEL` | Frozen library of datasheet/SPICE-sourced diodes, Zeners, LEDs, BJTs, MOSFETs, Op-Amps, and digital families |
| [`_helpers.js`](./_helpers.js) | `num`, `expSafe`, `depletionQC`, `stampConductance`, `stampTerminalResistor`, `smoothStep` | Shared engineering-notation parsing (`Infinity`-safe), overflow-safe exponentials, junction depletion charge, and MNA stamping utilities |
| [`passive.js`](./passive.js) | `R`, `POT`, `C`, `CPOL`, `L`, `K`, `XFMR`, `SW`, `PB`, `SPDT` | Linear passives, charge/flux integration, mutual coupling, switches |
| [`sources.js`](./sources.js) | `V`, `VDC`, `BAT`, `VSIN`, `VPULSE`, `VPWL`, `FGEN`, `AMMETER`, `I`, `IDC`, `ISIN`, `IPULSE`, `IPWL`, `E`, `G`, `F`, `H` | Independent sources (with $O(\text{window})$ breakpoints), live function generator, controlled sources |
| [`diode.js`](./diode.js) | `D`, `ZD`, `LED`, `LAMP` | Shockley + Zener breakdown + depletion/diffusion charge, LED optical output, thermal tungsten filament lamp |
| [`bjt.js`](./bjt.js) | `Q`, `NPN`, `PNP` | Reduced Gummel–Poon NPN/PNP with Early, high-level injection, parasitics, depletion + transit capacitances |
| [`mosfet.js`](./mosfet.js) | `M`, `NMOS`, `PMOS` | Level-1 Shichman–Hodges N/P MOSFET (body tied to source), body effect, body diode, overlap & junction caps |
| [`opamp.js`](./opamp.js) | `OPAMP`, `OA` | Behavioral macro-model (`ideal`, `LM741`, `TL072`, `LM358`) with $A_0$, GBW pole, slew rate, `Vos`, `Rout`, smooth rail clip |
| [`digital_bridge.js`](./digital_bridge.js) | `DOUT`, `DIN` | Mixed-signal `d2a` Thevenin driver (0/1/X/Z with edge ramp) and `a2d` input load + hysteresis |
| [`timer555.js`](./timer555.js) | `TIMER555` | Behavioral NE555/LM555 timer IC (1/3 & 2/3 $V_{CC}$ comparators, SR latch, discharge FET, push-pull output) |

---

## Sign Conventions & Context Contract

- **Branch current & pin currents:** Following CONTRACT §2, passive current is positive from pin 1 to pin 2; voltage source / inductor branch current `i_br` flows into `+` (`p`/`a`) through the device to `-` (`n`/`b`). `probe(el, s)` returns `{ i: [pin_0, ...], p }` where each `i[k]` is current **into pin `k`** (so $\sum_k i_k = 0$ for multi-terminal isolated parts) and $p = \sum_k v_k i_k$ is absorbed/dissipated power.
- **State initialization:** Every stateful device calls `s.integrate(el, slot, q, dqdv)` in **both** `dcop` and `tran` so `state0` is initialized at $t = 0$ before transient step 1 (preventing spurious step-1 charge spikes on DC-biased semiconductors and transformers).
- **Nonlinear limiting:** `D`/`ZD`/`LED`/`Q`/`NPN`/`PNP`/`M`/`NMOS`/`PMOS` implement `limit(el, s)` (using `s.pnjlim` and `s.fetlim`) and maintain accepted junction voltages in `accept(el, s)` for clean Newton convergence across steps.

---

## 1. Passives & Switches (`passive.js`)

### Resistor `R` (`a, b`)
$$I = \frac{V_a - V_b}{R}, \qquad R \ge 10^{-12}\,\Omega$$
Stamps conductance $g = 1/R$ between `a` and `b`. Accepts engineering notation strings (`"4.7k"`).

### Potentiometer `POT` (`a, w, b`)
Splits $R_{\text{tot}}$ at wiper fraction $\text{pos} \in [0, 1]$ with floor $r_{\text{floor}} = \max(10^{-6} R_{\text{tot}}, 10^{-6})$:
$$R_{aw} = \max(\text{pos} \cdot R_{\text{tot}},\, r_{\text{floor}}), \qquad R_{wb} = \max((1 - \text{pos}) R_{\text{tot}},\, r_{\text{floor}})$$
Live-settable via `set(el, 'pos' | 'R', val)`.

### Capacitors `C` (`a, b`) & `CPOL` (`p, n`)
Charge-based companion integration with $q = C (V_a - V_b)$:
$$i_C = \frac{dq}{dt} \approx g_{\text{eq}} v + c_{\text{eq}}, \qquad g_{\text{eq}} = a_0 C$$
In AC mode, stamps complex admittance $j\omega C$. Under `s.uic && s.mode === 'tran' && s.t === 0`, clamps $V = \text{ic}$ via $g_{\text{ic}} = 10^6\,\text{S}$.
- **`CPOL`** emits Addendum A1 `over` diagnostics in `probe()`: `REVERSE_POLARITY` when $v < -0.5\,\text{V}$, and `OVER_VOLTAGE` when $v > v_{\max}$.

### Inductor `L` (`a, b`)
Uses one MNA branch row `br` for $i_L$ and flux state $\phi = L i_L$:
$$V_a - V_b - (R_s + g_{\text{eq}}) i_L = c_{\text{eq}}, \qquad g_{\text{eq}} = a_0 L$$
In DC OP, reduces to $V_a - V_b = R_s i_L$; in AC, stamps $Z = R_s + j\omega L$; under `uic` at $t = 0$, enforces $i_L = \text{ic}$.

### Transformer `XFMR` (`p1, p2, s1, s2`) & Mutual Coupling `K` (`L1, L2, k`)
For `XFMR` with primary inductance $L_p$, turns ratio $n = N_s/N_p$, and coupling $k \in [0, 0.999999]$:
$$L_s = n^2 L_p, \qquad M = k n L_p, \qquad \phi_1 = L_p i_1 + M i_2, \qquad \phi_2 = M i_1 + L_s i_2$$
Stamps two branch rows (`br1`, `br2`) with mutual transconductance terms $-a_0 M$.  
For SPICE-style `K`, resolves `c.branchOf(L1)` and `c.branchOf(L2)` with $M = k\sqrt{L_1 L_2}$ ($|k| < 1$) and stamps mutual flux companion terms $\phi_{12} = M i_2$, $\phi_{21} = M i_1$ into both inductor branch rows.

### Switches `SW` (`a, b`), `PB` (`a, b`), `SPDT` (`c, a, b`)
Transitions smoothly in log-conductance over $\tau_{\text{sw}} = 5\,\mu\text{s}$ using $C^1$ cubic smoothstep $u(t) = 3s^2 - 2s^3$:
$$g(u) = \exp\!\big(\ln G_{\text{off}} + u (\ln G_{\text{on}} - \ln G_{\text{off}})\big), \qquad G_{\text{on}} = 100\,\text{S}\;(10\,\text{m}\Omega), \quad G_{\text{off}} = 10^{-9}\,\text{S}\;(1\,\text{G}\Omega)$$
Optional `Ron`/`Roff` overrides are supported, `breakpoints()` guides the solver cleanly across $\tau_{\text{sw}}$ even under coarse `tmax`, and live control works via `set('closed')` (`SW`/`PB`), `set('press')` (`PB`), or `set('pos', 'a'|'b')` (`SPDT`).

---

## 2. Independent & Controlled Sources (`sources.js`)

All sources multiply their output by `s.srcFactor` (for source-stepping DC OP convergence) and stamp AC phasors (`acmag`, `acphase`) in `ac()`.
- **`V` / `VDC` / `AMMETER` (`p, n` or `a, b`):** MNA branch constraint $V_p - V_n = V_{\text{src}}$ (`AMMETER` fixes $V_a - V_b = 0$).
- **`BAT` (`p, n`):** Series internal resistance $V_p - V_n - R_{\text{int}} i_{\text{br}} = V$.
- **`VSIN` / `ISIN`:** $y(t) = y_0 + y_A \sin(\phi_0)$ for $t \le t_d$, and $y_0 + y_A e^{-\theta(t-t_d)} \sin(2\pi f (t - t_d) + \phi_0)$ for $t > t_d$. Emits breakpoint at $t_d$.
- **`VPULSE` / `IPULSE`:** Piecewise trapezoidal pulse parameterized by `(V1, V2, TD, TR, TF, PW, PER)` with local phase $t_l = (t - t_d) \bmod \text{PER}$ for $t > t_d$:
  $$y(t) = \begin{cases} V_1, & t \le t_d \;\text{or}\; t_l \ge T_R + PW + T_F \\ V_1 + (V_2 - V_1)\frac{t_l}{T_R}, & 0 < t_l < T_R \\ V_2, & T_R \le t_l < T_R + PW \\ V_2 + (V_1 - V_2)\frac{t_l - T_R - PW}{T_F}, & T_R + PW \le t_l < T_R + PW + T_F \end{cases}$$
  `breakpoints(el, tstop, tstart)` computes period index $k_{\text{start}} = \max(0, \lfloor (t_{\text{start}} - t_d)/\text{PER} \rfloor)$, staying $O(\text{window})$ forever in realtime mode.
- **`VPWL` / `IPWL`:** Piecewise linear interpolation over array or string `[t, v]` pairs with breakpoints in `[tstart, tstop]`.
- **`FGEN` (`p, n`):** Live behavioral generator supporting `sine`, `square`, `triangle`, and `saw` with `amp`, `offset`, `f`, and `duty` ($d \in [0.01, 0.99]$, edge $\varepsilon = 0.002$). Tracks accepted phase $\phi(t) = \text{frac}(\phi_{\text{acc}} + f (t - t_{\text{acc}}))$ so live `set('f', ...)` is **phase-continuous**:
  $$\text{sine}: \text{offset} + \text{amp}\sin(2\pi\phi), \qquad \text{triangle}: \text{offset} + \text{amp}\begin{cases} -1 + \frac{2\phi}{d}, & \phi < d \\ 1 - \frac{2(\phi - d)}{1 - d}, & \phi \ge d \end{cases}$$
  `square` and `saw` ramp smoothly over $\varepsilon$ at edges with `breakpoints(el, tstop, tstart)` aligned to active $(\phi_{\text{acc}}, t_{\text{acc}})$.
- **Controlled sources:**
  - **`E` (`p, n, cp, cn`, VCVS):** $V_p - V_n = A_v (V_{cp} - V_{cn})$
  - **`G` (`p, n, cp, cn`, VCCS):** $I_{p\to n} = g_m (V_{cp} - V_{cn})$
  - **`F` (`p, n`, CCCS):** $I_{p\to n} = A_i \, i(\text{ctrl})$ via `c.branchOf(ctrl)`
  - **`H` (`p, n`, CCVS):** $V_p - V_n = R_m \, i(\text{ctrl})$ via `c.branchOf(ctrl)`

---

## 3. Diodes, Zeners, LEDs & Incandescent Lamp (`diode.js`)

### `D`, `ZD`, `LED` (`a, k`)
Internal anode node $a'$ separates ohmic series resistance $R_S$ ($I = (V_a - V_{a'})/R_S$). Junction voltage $v_d = V_{a'} - V_k$ is limited by `s.pnjlim` in both forward conduction and reverse breakdown (shifted by $-(v_d + B_V)$).

**DC current** ($V_{T,\text{em}} = N V_T$, $V_{T,bv} = N_{BV} V_T$):
$$I_d = I_S \left(e^{v_d / V_{T,\text{em}}} - 1\right) - I_{BV}\left(e^{-(v_d + B_V)/V_{T,bv}} - e^{-B_V/V_{T,bv}}\right) + g_{\min} v_d$$
Exponentials smoothly linearize above `EXP_LIMIT = 40`.

**Junction + diffusion charge:**
$$Q_d = T_T I_{d,F} + \begin{cases} \dfrac{C_{J0} V_J}{1 - M}\left[1 - \left(1 - \dfrac{v_d}{V_J}\right)^{1-M}\right], & v_d < F_C V_J \\[6pt] C_{J0} F_1 + \dfrac{C_{J0}}{F_2}\left[F_3(v_d - v_{FC}) + \dfrac{M}{2 V_J}(v_d^2 - v_{FC}^2)\right], & v_d \ge F_C V_J \end{cases}$$

**LED optical output (`probe()`):**
$$\text{light} = \text{clamp}\!\left(\left(\frac{r}{0.15 + 0.85 r}\right)^{0.75},\; 0,\; 1\right), \quad r = \max\!\left(0, \frac{I_a}{I_{\text{nom}}}\right)$$
Emits `over` (`OVER_CURRENT` if $I_a > I_{\max}$; `REVERSE_BREAKDOWN` if $V_{ak} < -B_V$).

### Incandescent Lamp `LAMP` (`a, b`)
Models tungsten filament resistance $R(T) = R_{\text{hot}} (T / T_{\text{op}})^{1.2}$ ($R_{\text{hot}} = V_r^2 / P_r$, $T_{\text{amb}} = 300\,\text{K}$, $T_{\text{op}} = 2800\,\text{K}$, $\tau_{\text{th}} = 30\,\text{ms}$) coupled to radiative ($85\%$) + conductive ($15\%$) heat loss:
$$C_{\text{th}} \frac{dT}{dt} + P_r \left[0.85 \frac{T^4 - T_{\text{amb}}^4}{T_{\text{op}}^4 - T_{\text{amb}}^4} + 0.15 \frac{T - T_{\text{amb}}}{T_{\text{op}} - T_{\text{amb}}}\right] = \frac{v^2}{R(T)}$$
Includes exact chain-rule Jacobian $g = \frac{1}{R(T)} - \frac{v}{R(T)^2}\frac{dR}{dT}\frac{dT}{dv}$ in Newton, frequency-dependent AC thermal admittance
$$Y(j\omega) = \frac{1}{R(T)} - \frac{2 v^2 (dR/dT)}{R(T)^3 \left(dP_{\text{loss}}/dT + v^2 (dR/dT)/R(T)^2 + j\omega C_{\text{th}}\right)},$$
cold start at $T_{\text{amb}}$ under `uic`, optical emission $\text{light} = \text{clamp}\!\left(\left(\frac{T - 850}{T_{\text{op}} - 850}\right)^{1.6},\; 0,\; 1\right)$ for $T > 850\,\text{K}$, and `OVER_VOLTAGE` warning when $|v| > 1.5\,V_r$.

---

## 4. Bipolar Junction Transistors `Q` / `NPN` / `PNP` (`bjt.js`)

Reduced Gummel–Poon model on pins `['c', 'b', 'e']` with internal nodes $b', c', e'$ (`RB`, `RC`, `RE`) and polarity sign $s_p = +1$ (NPN) / $-1$ (PNP), $v_{be} = s_p (V_{b'} - V_{e'})$, $v_{bc} = s_p (V_{b'} - V_{c'})$ limited via `s.pnjlim`:

$$I_{bf} = I_S\left(e^{v_{be}/(N_F V_T)} - 1\right), \qquad I_{br} = I_S\left(e^{v_{bc}/(N_R V_T)} - 1\right)$$
$$q_1 = \frac{1}{\max(0.1,\; 1 - v_{bc}/V_{AF})}, \qquad q_2 = \frac{I_{bf}}{I_{KF}}, \qquad q_b = \frac{q_1}{2}\left(1 + \sqrt{1 + 4 q_2}\right)$$
$$I_{ct} = \frac{I_{bf} - I_{br}}{q_b}, \qquad I_{be} = \frac{I_{bf}}{B_F} + I_{SE}\left(e^{v_{be}/(N_E V_T)} - 1\right), \qquad I_{bc} = \frac{I_{br}}{B_R}$$
Junction charges $Q_{be} = Q_{\text{dep}}(v_{be}, C_{JE}, V_{JE}, M_{JE}, F_C) + T_F I_{bf}$ and $Q_{bc} = Q_{\text{dep}}(v_{bc}, C_{JC}, V_{JC}, M_{JC}, F_C) + T_R I_{br}$ use `s.integrate` and stamp full small-signal hybrid-$\pi$ capacitances in `ac()`.

---

## 5. MOSFET `M` / `NMOS` / `PMOS` (`mosfet.js`)

Level-1 Shichman–Hodges on pins `['d', 'g', 's']` with internal drain/source resistances (`RD`, `RS`), body tied to external source `s`, polarity sign $s_p = \pm 1$, and bidirectional channel reversal when $v_{ds} < 0$. Gate voltages $v_{gs}, v_{gd}$ are limited with `s.fetlim`; body-drain diode voltage $v_{bd}$ is limited with `s.pnjlim`.

Body-effect threshold ($v_{bs}$):
$$V_{\text{th}} = s_p V_{TO} + \gamma \left(\sqrt{\max(2\phi - v_{bs},\, 0.05)} - \sqrt{2\phi}\right)$$
With $\beta = K_P (W/L)$ and $v_{\text{ov}} = v_{gs} - V_{\text{th}}$:
$$I_{ds} = \begin{cases} 0, & v_{\text{ov}} \le 0 \\ \beta \left(v_{\text{ov}} - \tfrac{1}{2}v_{ds}\right) v_{ds} (1 + \lambda v_{ds}), & 0 < v_{ds} < v_{\text{ov}} \\ \tfrac{1}{2}\beta v_{\text{ov}}^2 (1 + \lambda v_{ds}), & v_{ds} \ge v_{\text{ov}} \end{cases}$$
Includes body-drain junction diode $I_{bd} = I_S (e^{v_{bd}/V_T} - 1) + g_{\min} v_{bd}$, depletion capacitance (`CBD`, `MJ`, `PB`), and gate overlap capacitances (`CGSO`, `CGDO`).

---

## 6. Operational Amplifier `OPAMP` / `OA` (`opamp.js`)

Behavioral 3-pin (`inp, inn, out`) macro-model with an internal dominant-pole node `vp` ($C_p = 1\,\text{nF}$):
- Input differential resistance $R_{\text{in}}$ and input offset $V_{\text{os}}$: $v_{\text{diff}} = (V_{\text{inp}} - V_{\text{inn}}) + V_{\text{os}}$.
- Transconductance $g_m = 2\pi\,\text{GBW}\,C_p$, DC pole conductance $g_p = g_m / A_0$.
- Transient slew-rate saturation via $i_g = (SR \cdot C_p)\tanh\!\left(\frac{g_m v_{\text{diff}}}{SR \cdot C_p}\right) + 10^{-6} g_m v_{\text{diff}}$.
- Smooth softplus anti-windup clamp offset outside the rails ($[V_{\text{lo}} - 0.045\,\text{V},\, V_{\text{hi}} + 0.045\,\text{V}]$, $\Delta = 4\,\text{mV}$) so open-loop gain stays exact down to $50\,\text{mV}$ from the rails, paired with a smooth output clip ($\Delta = 2.5\,\text{mV}$) behind series $R_{\text{out}}$.

---

## 7. Mixed-Signal Bridges (`digital_bridge.js`) & 555 Timer (`timer555.js`)

### `DOUT` (`y`) & `DIN` (`a`)
- **`DOUT`**: Thevenin output stage (`VOL`, `VOH`, `Rout`) supporting `0`, `1`, `2` (`X`: mid-voltage, $2 R_{\text{out}}$), and `3` (`Z`: $g_{\min}$) with linear voltage and log-conductance transition ramp over $t_r$ when `level` changes via `set('level', val)`, plus `breakpoints()` at `tEdge + tr`.
- **`DIN`**: Input load $R_{\text{in}}$ (plus optional $C_{\text{in}}$) reporting hysteresis logic state (`VIH`, `VIL`) in `probe()`.

### `TIMER555` (`gnd, trig, out, reset, ctrl, thr, dis, vcc`)
- Internal $5\,\text{k}\Omega$ / $10\,\text{k}\Omega$ reference divider (`ctrl` $= \frac{2}{3} V_{CC}$ when unloaded, lower comparator reference $= \frac{1}{2}(V_{\text{ctrl}} + V_{\text{gnd}})$), weak $100\,\text{k}\Omega$ `reset` pull-up to `vcc`, and $1\,\text{G}\Omega$ comparator input impedances.
- SR latch (active-low `reset` priority, trigger dominant over threshold) updated in `accept(el, s)` with $50\,\text{ns}$ smooth output (`out`) and open-collector discharge (`dis`) transitions tracked by `s.integrate` so adaptive LTE cleanly resolves edges without trapezoidal smearing. Astable oscillation matches $f \approx \frac{1}{\ln(2)(R_1 + 2 R_2) C} \approx \frac{1.44}{(R_1 + 2 R_2)C}$.

---

## 8. Sourced Model Library (`models.js`)

| Category | Models & References |
|---|---|
| **Diodes & Zeners** | `ideal` (reference), `1N4148` (ON Semi / Fairchild SPICE), `1N4007` (Vishay / ON Semi SPICE), `1N5819` (ON Semi Schottky SPICE), `1N4733A` (5.1 V @ 49 mA), `1N4728A` (3.3 V), `1N4739A` (9.1 V), `1N4742A` (12 V) |
| **LEDs** | `LED_RED` (~1.8 V @ 15–20 mA), `LED_YELLOW` (~2.0 V), `LED_GREEN` (~2.1 V), `LED_BLUE` (~3.0 V), `LED_WHITE` (~3.1 V) — 5 mm indicator families |
| **BJTs (NPN / PNP)** | `2N2222`, `2N3904`, `BC547`, `TIP31` (NPN); `2N2907`, `2N3906`, `BC557`, `TIP32` (PNP) — Fairchild / ON Semi / Philips SPICE models |
| **MOSFETs (N / P)** | `2N7000`, `IRF540`, `BSS138` (NMOS); `BS250`, `IRF9540`, `BSS84` (PMOS) — ON Semi / Vishay / NXP datasheets |
| **Op-Amps** | `ideal_opamp` (`ideal`), `LM741` (A0=2e5, GBW=1 MHz, SR=0.5 V/µs, Rout=75 Ω), `TL072` (A0=2e5, GBW=3 MHz, SR=13 V/µs, Rin=1 TΩ), `LM358` (A0=1e5, GBW=1 MHz, SR=0.3 V/µs, rail-to-V−) |
| **Digital Families** | `cmos5` (CONTRACT §3: 0..5 V, VIL=1.5 V, VIH=3.5 V, Rout=50 Ω, Rin=10 MΩ), `ttl` (0.2..3.4 V), `cmos33` (0..3.3 V LVCMOS) |

---

## Verification

Run the device test suite from the repository root:

```bash
node --test 'app/engine/devices/test/**/*.test.mjs'
```
