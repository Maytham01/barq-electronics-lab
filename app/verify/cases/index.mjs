/**
 * @fileoverview Master list of all BARQ analytic validation cases.
 */

import { dcCases } from './dc.mjs';
import { transientCases } from './transients.mjs';
import { acCases } from './ac.mjs';
import { semiCases } from './semis.mjs';
import { digitalMixedCases } from './digital-mixed.mjs';

export const allCases = [
  ...dcCases,
  ...transientCases,
  ...acCases,
  ...semiCases,
  ...digitalMixedCases,
];

export { dcCases, transientCases, acCases, semiCases, digitalMixedCases };
