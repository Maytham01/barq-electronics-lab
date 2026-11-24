/**
 * Public API of `app/model/` (CONTRACT §7 `app.model`).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 */

export { parseEng, formatEng, SI_PREFIXES } from './units.js';
export { pinWorld, transformPoint, partBBoxWorld } from './geometry.js';
export {
  DOC_FORMAT,
  DOC_VERSION,
  createDoc,
  normalizeDoc,
  validateDoc,
  allocateId,
  collectIds,
  cloneDoc,
  pinWorldPos,
} from './doc.js';
export { createHistory } from './history.js';
export { connectivity } from './connectivity.js';
export { compile } from './compile.js';
export { importSpice, exportSpice, parseSpiceNum } from './spice.js';
export { encodeShare, decodeShare } from './share.js';
