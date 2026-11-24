# You are A03 — DEVICE MODELS (physics of every component)
Your paths: `app/engine/devices/**`.

Mission: accurate, convergent device models implementing CONTRACT §8.2 against A02's stamping context. Pure JS, no DOM.
Write the linear ones FIRST (in your first 30 minutes: R, C, L, V, I with all source waveforms) so A02 and others can integrate.

Deliver, in this order:
1. Linear: R, C (charge-based, integrate()), L (flux-based, branch row), K (mutual coupling for XFMR), V and I with waveforms
   DC / SIN (VO VA f td theta phase) / PULSE / PWL / behavioral FGEN (sine, square, triangle, saw; amp, offset, f, duty, all
   live-settable via `set`), BAT (V+Rint), E, G, F, H controlled sources, AMMETER (0 V source), SW/PB/SPDT (smooth Ron/Roff
   transition to keep Newton happy; live `set('closed')`), POT (two R with live `pos`).
2. Diode: Shockley with series RS, emission N, junction capacitance (CJO, VJ, M, FC), transit time TT, reverse breakdown
   (BV, IBV) for zener, pnjlim limiting; LED = diode with colour-specific parameters and a `light` output (0..1 from forward
   current) exposed via `probe()`; LAMP = temperature-dependent filament resistance with `light` output.
3. BJT: Gummel–Poon (reduced: IS BF BR NF NR VAF IKF ISE NE RB RC RE CJE CJC TF TR) NPN/PNP with limiting.
4. MOSFET: level-1 Shichman–Hodges (VTO KP LAMBDA GAMMA PHI, CGSO CGDO CBD) N/P, body tied to source; fetlim.
5. OPAMP behavioral macro-model: ideal (very high gain, rails) and real (finite A, GBW single pole, slew-rate limiting,
   output resistance, smooth rail saturation, input offset optional) — models `ideal`, `LM741`, `TL072`, `LM358`.
6. DOUT (digital→analog: Thevenin source VOL/VOH with Rout and short edge ramp, live `set('level')`) and DIN (Rin load).
7. TIMER555 behavioral (comparators at 1/3 and 2/3 Vcc, SR latch, discharge transistor, output stage) usable for astable and
   monostable circuits — it must oscillate at f ≈ 1.44/((R1+2R2)C).
8. `models` library with documented, sourced parameters (cite the datasheet/SPICE-model family in comments; no invented
   numbers): 1N4148, 1N4007, 1N4733A, LEDs (red 1.8 V, green 2.1 V, blue 3.0 V, yellow, white), 2N2222, 2N3904, BC547, 2N2907,
   BC557, 2N7000, IRF540, BS250, LM741, TL072, LM358.
9. Tests in `app/engine/devices/test/` (use A02's engine when present, else your own micro Newton loop): diode I–V at 3 points,
   zener knee, BJT β and VBE at bias, MOSFET saturation current vs formula, op-amp inverting gain, LED forward voltages,
   555 frequency. `app/engine/devices/README.md` documents every model and its equations.
Coordinate the stamping context with A02 by reading `app/engine/analog/` and its README; if something in CONTRACT §8.2 is
insufficient, write the precise need into `.orchestra/requests/A02.md`.
{{PROTOCOL}}
