/**
 * BARQ | بَرْق — Analog Engine public entry point (CONTRACT §8.1–8.2).
 * Pure ES module (Node 22 + Web Workers), zero external dependencies.
 */

import { prepareCircuit } from './context.js';
import { runOP, runTran, runAC, runDCSweep, createRealtime } from './solve.js';

export { SparseMatrix, ComplexSparseMatrix } from './sparse.js';

/**
 * Compiles an analog netlist into a reusable SPICE-grade solver instance.
 * @param {object} analogNetlist `{ nodes, elements, models? }`
 * @param {{ devices: Record<string, object>, options?: object }} [cfg]
 */
export function createCircuit(analogNetlist, { devices = {}, options = {} } = {}) {
  const ctx = prepareCircuit(analogNetlist, { devices, options });

  const errorResult = () => ctx.setupError;

  return {
    nodeOrder: [...ctx.nodeOrder],
    elemOrder: [...ctx.elemOrder],
    pinOrder: ctx.pinOrder.map(([id, p]) => [id, p]),

    op(opts) {
      if (ctx.setupError) return errorResult();
      return runOP(ctx, opts);
    },

    tran(opts) {
      if (ctx.setupError) return errorResult();
      return runTran(ctx, opts);
    },

    ac(opts) {
      if (ctx.setupError) return errorResult();
      return runAC(ctx, opts);
    },

    dc(opts) {
      if (ctx.setupError) return errorResult();
      return runDCSweep(ctx, opts);
    },

    realtime(opts) {
      if (ctx.setupError) {
        return {
          nodeOrder: [...ctx.nodeOrder],
          elemOrder: [...ctx.elemOrder],
          pinOrder: ctx.pinOrder.map(([id, p]) => [id, p]),
          advance: () => errorResult(),
          state: () => ({
            t: 0,
            v: new Float64Array(ctx.nodeOrder.length),
            i: new Float64Array(ctx.elemOrder.length),
            p: new Float64Array(ctx.elemOrder.length),
            pinI: new Float64Array(ctx.pinOrder.length)
          }),
          probe: () => null,
          setParam: () => false,
          reset: () => errorResult()
        };
      }
      return createRealtime(ctx, opts);
    }
  };
}
