/**
 * BARQ Digital Engine public entry point (CONTRACT §8.3).
 */
export { createDigital } from './engine.js';
export { parts, PIN_SPECS } from './parts.js';
export {
  ZERO,
  ONE,
  X,
  Z,
  LOGIC,
  toChar,
  parseLogic,
  resolvePair,
  resolveDrivers,
  not4,
  buf4,
  tristate4,
  and4,
  nand4,
  or4,
  nor4,
  xor4,
  xnor4,
} from './values.js';
export { EventQueue } from './queue.js';
export { VcdRecorder, encodeVcdId, toVCD } from './vcd.js';
