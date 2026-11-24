/**
 * Documented, sourced device model library (CONTRACT §8.2).
 * Pure ES module — zero DOM dependencies.
 *
 * All parameter values are in SI units (A, V, Ω, F, s, Hz) and follow
 * standard SPICE3 / manufacturer datasheet conventions.
 */

export const models = Object.freeze({
  // ── Diodes & Zeners ───────────────────────────────────────────────────────────────────────────

  // Idealized fast switching diode (near-zero ohmic drop, minimal junction cap)
  ideal: {
    kind: 'D',
    source: 'Idealized silicon diode reference',
    IS: 1e-14, N: 1.0, RS: 0, CJO: 0, VJ: 0.7, M: 0.5, FC: 0.5, TT: 0, BV: 1e4, IBV: 1e-6, NBV: 1.0,
  },

  // ON Semiconductor / Fairchild / Vishay 1N4148 high-speed switching diode SPICE model
  '1N4148': {
    kind: 'D',
    source: 'ON Semi / Fairchild 1N4148 SPICE model (Vf ≈ 0.72 V @ 10 mA, BV = 100 V)',
    IS: 2.52e-9, N: 1.752, RS: 0.568, CJO: 4e-12, VJ: 0.7, M: 0.4, FC: 0.5, TT: 11.54e-9, BV: 100, IBV: 100e-6, NBV: 1.752,
  },

  // Vishay / ON Semiconductor 1N4007 1 A 1000 V general-purpose rectifier SPICE model
  '1N4007': {
    kind: 'D',
    source: 'Vishay / ON Semi 1N4007 SPICE model (Vf ≈ 0.90 V @ 1 A, BV = 1000 V)',
    IS: 7.02e-9, N: 1.77, RS: 0.0341, CJO: 10e-12, VJ: 0.75, M: 0.333, FC: 0.5, TT: 4.32e-6, BV: 1000, IBV: 10e-6, NBV: 1.77,
  },

  // ON Semiconductor 1N5819 1 A 40 V Schottky barrier rectifier SPICE model
  '1N5819': {
    kind: 'D',
    source: 'ON Semi / Motorola 1N5819 Schottky SPICE model (Vf ≈ 0.35 V @ 1 A, BV = 45 V)',
    IS: 2.0e-5, N: 1.08, RS: 0.05, CJO: 110e-12, VJ: 0.45, M: 0.4, FC: 0.5, TT: 0, BV: 45, IBV: 1e-3, NBV: 1.08,
  },

  // ON Semiconductor 1N4733A 5.1 V 1 W Zener diode (Vz = 5.1 V @ Izt = 49 mA, Zzt <= 7 Ω)
  '1N4733A': {
    kind: 'D',
    source: 'ON Semi 1N4733A datasheet (Vz = 5.1 V @ 49 mA)',
    IS: 1e-11, N: 1.1, RS: 2.0, CJO: 100e-12, VJ: 0.75, M: 0.33, FC: 0.5, TT: 0, BV: 5.002, IBV: 0.049, NBV: 1.1,
  },

  // ON Semiconductor 1N4728A 3.3 V 1 W Zener diode (Vz = 3.3 V @ Izt = 76 mA)
  '1N4728A': {
    kind: 'D',
    source: 'ON Semi 1N4728A datasheet (Vz = 3.3 V @ 76 mA)',
    IS: 1e-11, N: 1.1, RS: 2.0, CJO: 150e-12, VJ: 0.75, M: 0.33, FC: 0.5, TT: 0, BV: 3.148, IBV: 0.076, NBV: 1.1,
  },

  // ON Semiconductor 1N4739A 9.1 V 1 W Zener diode (Vz = 9.1 V @ Izt = 27.5 mA)
  '1N4739A': {
    kind: 'D',
    source: 'ON Semi 1N4739A datasheet (Vz = 9.1 V @ 27.5 mA)',
    IS: 1e-11, N: 1.1, RS: 3.0, CJO: 70e-12, VJ: 0.75, M: 0.33, FC: 0.5, TT: 0, BV: 9.017, IBV: 0.0275, NBV: 1.1,
  },

  // ON Semiconductor 1N4742A 12 V 1 W Zener diode (Vz = 12 V @ Izt = 21 mA)
  '1N4742A': {
    kind: 'D',
    source: 'ON Semi 1N4742A datasheet (Vz = 12.0 V @ 21 mA)',
    IS: 1e-11, N: 1.1, RS: 4.0, CJO: 60e-12, VJ: 0.75, M: 0.33, FC: 0.5, TT: 0, BV: 11.916, IBV: 0.021, NBV: 1.1,
  },

  // ── Light-Emitting Diodes (LEDs) ──────────────────────────────────────────────────────────────
  // Standard 5 mm indicator LED families (Kingbright / Broadcom / Cree) calibrated to nominal Vf @ 15–20 mA

  LED_RED: {
    kind: 'LED',
    color: 'red',
    source: 'GaAsP/AlGaInP 630 nm Red LED (Vf ≈ 1.8 V @ 15-20 mA, If_nom = 20 mA)',
    IS: 3.65e-17, N: 2.0, RS: 4.0, CJO: 30e-12, VJ: 1.6, M: 0.33, FC: 0.5, TT: 0, BV: 5, IBV: 10e-6, NBV: 2.0,
    inom: 0.02, imax: 0.03,
  },

  LED_YELLOW: {
    kind: 'LED',
    color: 'yellow',
    source: 'AlGaInP 590 nm Yellow LED (Vf ≈ 2.0 V @ 15-20 mA, If_nom = 20 mA)',
    IS: 4.4e-18, N: 2.1, RS: 4.0, CJO: 30e-12, VJ: 1.8, M: 0.33, FC: 0.5, TT: 0, BV: 5, IBV: 10e-6, NBV: 2.1,
    inom: 0.02, imax: 0.03,
  },

  LED_GREEN: {
    kind: 'LED',
    color: 'green',
    source: 'GaP/AlGaInP 565 nm Green LED (Vf ≈ 2.1 V @ 15-20 mA, If_nom = 20 mA)',
    IS: 5.6e-18, N: 2.2, RS: 5.0, CJO: 30e-12, VJ: 1.9, M: 0.33, FC: 0.5, TT: 0, BV: 5, IBV: 10e-6, NBV: 2.2,
    inom: 0.02, imax: 0.03,
  },

  LED_BLUE: {
    kind: 'LED',
    color: 'blue',
    source: 'InGaN 470 nm Blue LED (Vf ≈ 3.0 V @ 15-20 mA, If_nom = 20 mA)',
    IS: 1.15e-17, N: 3.2, RS: 8.0, CJO: 40e-12, VJ: 2.7, M: 0.33, FC: 0.5, TT: 0, BV: 5, IBV: 10e-6, NBV: 3.2,
    inom: 0.02, imax: 0.03,
  },

  LED_WHITE: {
    kind: 'LED',
    color: 'white',
    source: 'InGaN + YAG phosphor White LED (Vf ≈ 3.1 V @ 20 mA, If_nom = 20 mA)',
    IS: 6.5e-18, N: 3.3, RS: 8.0, CJO: 40e-12, VJ: 2.8, M: 0.33, FC: 0.5, TT: 0, BV: 5, IBV: 10e-6, NBV: 3.3,
    inom: 0.02, imax: 0.03,
  },

  // ── Bipolar Junction Transistors (Gummel-Poon reduced) ────────────────────────────────────────

  '2N2222': {
    kind: 'NPN',
    polarity: 'npn',
    source: 'Fairchild / ON Semi P2N2222A NPN SPICE model',
    IS: 14.34e-15, BF: 255.9, BR: 6.092, NF: 1.0, NR: 1.0, VAF: 74.03, IKF: 0.2847,
    ISE: 14.34e-15, NE: 1.307, RB: 10, RC: 1.0, RE: 0.2,
    CJE: 22.01e-12, VJE: 0.75, MJE: 0.377, CJC: 7.306e-12, VJC: 0.75, MJC: 0.3416,
    FC: 0.5, TF: 411.1e-12, TR: 46.91e-9,
  },

  '2N3904': {
    kind: 'NPN',
    polarity: 'npn',
    source: 'Fairchild / ON Semi 2N3904 NPN SPICE model',
    IS: 6.734e-15, BF: 416.4, BR: 0.7371, NF: 1.0, NR: 1.0, VAF: 74.03, IKF: 0.06678,
    ISE: 6.734e-15, NE: 1.259, RB: 10, RC: 1.0, RE: 0.1,
    CJE: 4.493e-12, VJE: 0.75, MJE: 0.2593, CJC: 3.638e-12, VJC: 0.75, MJC: 0.3085,
    FC: 0.5, TF: 301.2e-12, TR: 239.5e-9,
  },

  BC547: {
    kind: 'NPN',
    polarity: 'npn',
    source: 'Philips / NXP BC547B NPN SPICE model',
    IS: 2.39e-14, BF: 294.3, BR: 9.48, NF: 1.0, NR: 1.0, VAF: 63.2, IKF: 0.135,
    ISE: 1.0e-14, NE: 1.4, RB: 10, RC: 1.0, RE: 0.5,
    CJE: 13.0e-12, VJE: 0.75, MJE: 0.33, CJC: 4.5e-12, VJC: 0.75, MJC: 0.33,
    FC: 0.5, TF: 450e-12, TR: 50e-9,
  },

  TIP31: {
    kind: 'NPN',
    polarity: 'npn',
    source: 'ON Semi / Fairchild TIP31C NPN power BJT SPICE family',
    IS: 1.0e-12, BF: 100, BR: 5.0, NF: 1.05, NR: 1.05, VAF: 100, IKF: 3.0,
    ISE: 1.0e-11, NE: 1.5, RB: 2.0, RC: 0.2, RE: 0.05,
    CJE: 150e-12, VJE: 0.75, MJE: 0.33, CJC: 80e-12, VJC: 0.75, MJC: 0.33,
    FC: 0.5, TF: 5e-9, TR: 200e-9,
  },

  '2N2907': {
    kind: 'PNP',
    polarity: 'pnp',
    source: 'Fairchild / ON Semi 2N2907A PNP SPICE model',
    IS: 6.506e-13, BF: 231.7, BR: 3.563, NF: 1.0, NR: 1.0, VAF: 115.7, IKF: 1.079,
    ISE: 5.48e-13, NE: 1.829, RB: 10, RC: 0.715, RE: 0.1,
    CJE: 19.82e-12, VJE: 0.75, MJE: 0.3357, CJC: 14.76e-12, VJC: 0.75, MJC: 0.5383,
    FC: 0.5, TF: 603.7e-12, TR: 111.3e-9,
  },

  '2N3906': {
    kind: 'PNP',
    polarity: 'pnp',
    source: 'Fairchild / ON Semi 2N3906 PNP SPICE model',
    IS: 1.41e-15, BF: 180.7, BR: 4.977, NF: 1.0, NR: 1.0, VAF: 18.7, IKF: 0.08,
    ISE: 1.0e-14, NE: 1.4, RB: 10, RC: 2.6, RE: 0.1,
    CJE: 8.06e-12, VJE: 0.75, MJE: 0.33, CJC: 10.4e-12, VJC: 0.75, MJC: 0.4,
    FC: 0.5, TF: 180e-12, TR: 150e-9,
  },

  BC557: {
    kind: 'PNP',
    polarity: 'pnp',
    source: 'Philips / NXP BC557B PNP SPICE model',
    IS: 3.83e-14, BF: 344.4, BR: 14.8, NF: 1.0, NR: 1.0, VAF: 21.1, IKF: 0.0804,
    ISE: 1.2e-14, NE: 1.4, RB: 10, RC: 0.85, RE: 0.5,
    CJE: 12.0e-12, VJE: 0.75, MJE: 0.33, CJC: 6.5e-12, VJC: 0.75, MJC: 0.33,
    FC: 0.5, TF: 500e-12, TR: 60e-9,
  },

  TIP32: {
    kind: 'PNP',
    polarity: 'pnp',
    source: 'ON Semi / Fairchild TIP32C PNP power BJT SPICE family',
    IS: 1.0e-12, BF: 100, BR: 5.0, NF: 1.05, NR: 1.05, VAF: 100, IKF: 3.0,
    ISE: 1.0e-11, NE: 1.5, RB: 2.0, RC: 0.2, RE: 0.05,
    CJE: 150e-12, VJE: 0.75, MJE: 0.33, CJC: 80e-12, VJC: 0.75, MJC: 0.33,
    FC: 0.5, TF: 5e-9, TR: 200e-9,
  },

  // ── MOSFETs (Level-1 Shichman-Hodges) ─────────────────────────────────────────────────────────
  // Note: W and L default to 1 so KP directly specifies effective transconductance K = μCox*(W/L) [A/V²]

  '2N7000': {
    kind: 'NMOS',
    polarity: 'nmos',
    source: 'ON Semi / Fairchild 2N7000 datasheet (Vto = 2.1 V, gfs ≈ 0.32 S @ 0.2 A, Rds(on) ≈ 1.6 Ω)',
    VTO: 2.1, KP: 0.35, W: 1, L: 1, LAMBDA: 0.015, GAMMA: 0.0, PHI: 0.6,
    RD: 0.8, RS: 0.4, CGSO: 15e-12, CGDO: 5e-12, CBD: 15e-12, MJ: 0.5, PB: 0.8,
  },

  IRF540: {
    kind: 'NMOS',
    polarity: 'nmos',
    source: 'Vishay / IR IRF540N datasheet (Vto = 3.0 V, gfs ≈ 11 S, Rds(on) ≈ 0.06 Ω)',
    VTO: 3.0, KP: 4.5, W: 1, L: 1, LAMBDA: 0.008, GAMMA: 0.0, PHI: 0.6,
    RD: 0.02, RS: 0.01, CGSO: 1.5e-9, CGDO: 120e-12, CBD: 560e-12, MJ: 0.5, PB: 0.8,
  },

  BSS138: {
    kind: 'NMOS',
    polarity: 'nmos',
    source: 'ON Semi BSS138 logic-level NMOS datasheet (Vto = 1.3 V, Rds(on) ≈ 1.6 Ω @ 5 V)',
    VTO: 1.3, KP: 0.25, W: 1, L: 1, LAMBDA: 0.02, GAMMA: 0.0, PHI: 0.6,
    RD: 0.5, RS: 0.2, CGSO: 20e-12, CGDO: 6e-12, CBD: 15e-12, MJ: 0.5, PB: 0.8,
  },

  BS250: {
    kind: 'PMOS',
    polarity: 'pmos',
    source: 'Vishay / ON Semi BS250 PMOS datasheet (Vto = -2.0 V, gfs ≈ 0.15 S, Rds(on) ≈ 8.5 Ω)',
    VTO: -2.0, KP: 0.05, W: 1, L: 1, LAMBDA: 0.02, GAMMA: 0.0, PHI: 0.6,
    RD: 4.0, RS: 2.0, CGSO: 25e-12, CGDO: 8e-12, CBD: 25e-12, MJ: 0.5, PB: 0.8,
  },

  IRF9540: {
    kind: 'PMOS',
    polarity: 'pmos',
    source: 'Vishay / IR IRF9540 PMOS datasheet (Vto = -3.5 V, gfs ≈ 6 S, Rds(on) ≈ 0.2 Ω)',
    VTO: -3.5, KP: 2.2, W: 1, L: 1, LAMBDA: 0.01, GAMMA: 0.0, PHI: 0.6,
    RD: 0.08, RS: 0.04, CGSO: 1.0e-9, CGDO: 150e-12, CBD: 400e-12, MJ: 0.5, PB: 0.8,
  },

  BSS84: {
    kind: 'PMOS',
    polarity: 'pmos',
    source: 'NXP / ON Semi BSS84 PMOS datasheet (Vto = -1.6 V, Rds(on) ≈ 6 Ω)',
    VTO: -1.6, KP: 0.08, W: 1, L: 1, LAMBDA: 0.02, GAMMA: 0.0, PHI: 0.6,
    RD: 2.0, RS: 1.0, CGSO: 20e-12, CGDO: 6e-12, CBD: 15e-12, MJ: 0.5, PB: 0.8,
  },

  // ── Operational Amplifiers (Behavioral Macro-Models) ──────────────────────────────────────────

  ideal_opamp: {
    kind: 'OPAMP',
    source: 'Ideal rail-limited high-gain op-amp',
    A0: 1e6, GBW: 1e8, SR: 1e9, Rout: 1e-3, Rin: 1e12, Vos: 0, VheadroomPos: 0, VheadroomNeg: 0,
  },

  LM741: {
    kind: 'OPAMP',
    source: 'TI LM741 / uA741 datasheet (Avol = 200 V/mV, GBW = 1 MHz, SR = 0.5 V/us, Rout = 75 Ω)',
    A0: 2e5, GBW: 1e6, SR: 0.5e6, Rout: 75, Rin: 2e6, Vos: 0, VheadroomPos: 2.0, VheadroomNeg: 2.0,
  },

  TL072: {
    kind: 'OPAMP',
    source: 'TI TL072 JFET-input op-amp datasheet (Avol = 200 V/mV, GBW = 3 MHz, SR = 13 V/us, Rin = 1 TΩ)',
    A0: 2e5, GBW: 3e6, SR: 13e6, Rout: 50, Rin: 1e12, Vos: 0, VheadroomPos: 1.5, VheadroomNeg: 1.5,
  },

  LM358: {
    kind: 'OPAMP',
    source: 'TI LM358 single-supply op-amp datasheet (Avol = 100 V/mV, GBW = 1 MHz, SR = 0.3 V/us, swing to V-)',
    A0: 1e5, GBW: 1e6, SR: 0.3e6, Rout: 50, Rin: 1e7, Vos: 0, VheadroomPos: 1.5, VheadroomNeg: 0.02,
  },

  // ── Digital Logic Families (CONTRACT §3) ──────────────────────────────────────────────────────

  cmos5: {
    kind: 'DIGITAL_FAMILY',
    source: 'CONTRACT §3 5V CMOS family',
    VOH: 5.0, VOL: 0.0, VIH: 3.5, VIL: 1.5, Rout: 50, Rin: 10e6, tr: 5e-9,
  },

  ttl: {
    kind: 'DIGITAL_FAMILY',
    source: 'Standard 5V TTL logic thresholds & output levels',
    VOH: 3.4, VOL: 0.2, VIH: 2.0, VIL: 0.8, Rout: 100, Rin: 50e3, tr: 5e-9,
  },

  cmos33: {
    kind: 'DIGITAL_FAMILY',
    source: 'Standard 3.3V LVCMOS family',
    VOH: 3.3, VOL: 0.0, VIH: 2.0, VIL: 0.8, Rout: 40, Rin: 10e6, tr: 3e-9,
  },
});

export const LED_COLOR_MODEL = Object.freeze({
  red: 'LED_RED',
  green: 'LED_GREEN',
  blue: 'LED_BLUE',
  yellow: 'LED_YELLOW',
  white: 'LED_WHITE',
});
