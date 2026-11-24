/**
 * Analog & mixed-signal device models registry (CONTRACT §8.2).
 * Pure ES module — zero DOM dependencies.
 */
import { R, POT, C, CPOL, L, K, XFMR, SW, PB, SPDT } from './passive.js';
import {
  V, VDC, BAT, VSIN, VPULSE, VPWL, FGEN, AMMETER,
  I, IDC, ISIN, IPULSE, IPWL,
  E, G, F, H,
} from './sources.js';
import { D, ZD, LED, LAMP } from './diode.js';
import { Q, NPN, PNP } from './bjt.js';
import { M, NMOS, PMOS } from './mosfet.js';
import { OPAMP, OA } from './opamp.js';
import { DOUT, DIN } from './digital_bridge.js';
import { TIMER555 } from './timer555.js';

export { models, LED_COLOR_MODEL } from './models.js';

export const devices = {
  R,
  POT,
  C,
  CPOL,
  L,
  K,
  XFMR,
  V,
  VDC,
  BAT,
  VSIN,
  VPULSE,
  VPWL,
  FGEN,
  AMMETER,
  I,
  IDC,
  ISIN,
  IPULSE,
  IPWL,
  E,
  G,
  F,
  H,
  SW,
  PB,
  SPDT,
  D,
  ZD,
  LED,
  LAMP,
  Q,
  NPN,
  PNP,
  M,
  NMOS,
  PMOS,
  OPAMP,
  OA,
  DOUT,
  DIN,
  TIMER555,
};
