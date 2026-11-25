/**
 * MNA circuit setup, stamping context `s`, companion-model integration,
 * semiconductor voltage limiting, and LTE estimation (CONTRACT §8.1–8.2).
 * Pure ES module (no DOM), zero external dependencies.
 */

import { SparseMatrix, ComplexSparseMatrix } from './sparse.js';
import { makeUnknownDeviceError } from './errors.js';

export const K_BOLTZMANN = 1.380649e-23;
export const Q_ELECTRON = 1.602176634e-19;
export const VT_300 = (K_BOLTZMANN * 300.15) / Q_ELECTRON;

export const DEFAULT_OPTIONS = {
  reltol: 1e-3,
  abstol: 1e-12,
  vntol: 1e-6,
  gmin: 1e-12,
  itl: 100,
  trtol: 2.0,
  chgtol: 1e-14,
  dtMin: 1e-15,
  autoGmin: true,
  trapDamping: false,
  denseThreshold: 16
};

/**
 * Prepares MNA topology, allocates branch rows and state slots, runs device setup(),
 * and creates reusable matrices, state buffers, and the stamping context `s`.
 * @param {object} netlist
 * @param {{ devices: Record<string, object>, options?: object }} cfg
 */
export function prepareCircuit(netlist, { devices = {}, options = {} } = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const netNodes = Array.isArray(netlist?.nodes) ? netlist.nodes : [];
  const rawElements = Array.isArray(netlist?.elements) ? netlist.elements : [];
  const netModels = netlist?.models || {};

  // Build deterministic nodeOrder and map ground '0' -> -1, non-ground -> 0..numNodes-1
  const nodeMap = new Map();
  const nodeOrder = [];
  const nonGroundNodes = [];

  const registerNode = (name) => {
    if (name === undefined || name === null) return -1;
    const key = String(name);
    if (nodeMap.has(key)) return nodeMap.get(key);
    nodeOrder.push(key);
    if (key === '0') {
      nodeMap.set(key, -1);
      return -1;
    }
    const idx = nonGroundNodes.length;
    nonGroundNodes.push(key);
    nodeMap.set(key, idx);
    return idx;
  };

  for (const n of netNodes) registerNode(n);
  for (const rawEl of rawElements) {
    if (Array.isArray(rawEl.nodes)) {
      for (const n of rawEl.nodes) registerNode(n);
    }
  }
  if (!nodeMap.has('0')) {
    nodeMap.set('0', -1);
    nodeOrder.unshift('0');
  }

  // Shallow clone elements so caller netlist objects are never mutated
  const elements = [];
  const elemDevices = [];
  const elemById = new Map();
  const partFirstElem = new Map();
  let setupError = null;

  for (let idx = 0; idx < rawElements.length; idx++) {
    const raw = rawElements[idx];
    const dev = devices[raw.type];
    if (!dev) {
      setupError = makeUnknownDeviceError(raw);
      break;
    }
    const el = {
      ...raw,
      nodes: Array.isArray(raw.nodes) ? [...raw.nodes] : [],
      params: raw.params ? { ...raw.params } : {},
      _branches: [],
      _states: [],
      _index: idx
    };
    elements.push(el);
    elemDevices.push(dev);
    elemById.set(el.id, el);
    if (el.part && !partFirstElem.has(el.part)) {
      partFirstElem.set(el.part, el);
    }
  }

  const numNodes = nonGroundNodes.length;
  let nextBranchRow = numNodes;
  let nextStateSlot = 0;
  const branchOwners = []; // indexed by row >= numNodes -> { el, k }

  const setupCtx = {
    node(name) {
      return registerNode(name);
    },
    branch(targetEl, k = 0) {
      const brs = targetEl._branches;
      if (brs[k] !== undefined) return brs[k];
      const row = nextBranchRow++;
      brs[k] = row;
      branchOwners[row] = { el: targetEl, k };
      return row;
    },
    branchOf(elemId, k = 0) {
      const target = elemById.get(elemId) ?? partFirstElem.get(elemId);
      if (!target) return -1;
      return setupCtx.branch(target, k);
    },
    state(targetEl, k = 0) {
      const sts = targetEl._states;
      if (sts[k] !== undefined) return sts[k];
      const slot = nextStateSlot++;
      sts[k] = slot;
      return slot;
    },
    element(elemId) {
      return elemById.get(elemId) ?? partFirstElem.get(elemId) ?? null;
    },
    models: netModels,
    model(name) {
      return netModels[name] ?? opts.models?.[name] ?? null;
    }
  };

  if (!setupError) {
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      const dev = elemDevices[i];
      el.n = el.nodes.map(setupCtx.node);
      if (dev.setup) {
        dev.setup(el, setupCtx);
        if (!el.n) el.n = el.nodes.map(setupCtx.node);
      }
      if (dev.branches > 0) {
        for (let k = 0; k < dev.branches; k++) setupCtx.branch(el, k);
      }
      if (dev.states > 0) {
        for (let k = 0; k < dev.states; k++) setupCtx.state(el, k);
      }
    }
  }

  const size = nextBranchRow;
  const numBranches = size - numNodes;
  const numStates = nextStateSlot;
  const hasNonlinear = elemDevices.some((d) => Boolean(d?.nonlinear));

  const elemOrder = elements.map((e) => e.id);
  const pinOrder = [];
  for (const el of elements) {
    for (let p = 0; p < el.nodes.length; p++) {
      pinOrder.push([el.id, p]);
    }
  }

  // Row-to-node-order mapping for fast vector extraction
  const nodeOrderIdxToMna = new Int32Array(nodeOrder.length);
  for (let i = 0; i < nodeOrder.length; i++) {
    nodeOrderIdxToMna[i] = nodeMap.get(nodeOrder[i]);
  }

  const matOpts = {
    denseThreshold: opts.denseThreshold,
    iterativeRefine: true
  };
  const mat = new SparseMatrix(size, matOpts);
  let cmat = null;

  // Solution and RHS vectors
  const x = new Float64Array(size);
  const xNext = new Float64Array(size);
  const xo = new Float64Array(size);
  const rhs = new Float64Array(size);
  const resVec = new Float64Array(size);
  const rowFlux = new Float64Array(size);
  const bRe = new Float64Array(size);
  const bIm = new Float64Array(size);
  const xRe = new Float64Array(size);
  const xIm = new Float64Array(size);

  // Integration & user state arrays
  const state0 = new Float64Array(numStates);
  const state1 = new Float64Array(numStates);
  const state2 = new Float64Array(numStates);
  const state3 = new Float64Array(numStates);
  const ccap0 = new Float64Array(numStates);
  const ccap1 = new Float64Array(numStates);
  const slotUsedByIntegrate = new Uint8Array(numStates);

  // Integration coefficients (updated per step)
  const integ = {
    ag0: 0,
    ag1: 0,
    ag2: 0,
    kind: 'dc' // 'dc' | 'be' | 'trap' | 'bdf2'
  };

  let nonconCount = 0;

  // Context `s` matching CONTRACT §8.2
  const s = {
    mode: 'dcop',
    t: 0,
    dt: 0,
    method: 'trap',
    order: 1,
    omega: 0,
    gmin: opts.gmin,
    srcFactor: 1,
    first: true,
    uic: false,

    G(i, j, g) {
      if (i < 0 || j < 0 || i >= size || j >= size) return;
      if (s.mode === 'ac') {
        cmat.add(i, j, g, 0);
      } else {
        mat.add(i, j, g);
      }
    },

    Gc(i, j, re, im) {
      if (i < 0 || j < 0 || i >= size || j >= size) return;
      cmat.add(i, j, re, im);
    },

    I(i, cur) {
      if (i < 0 || i >= size) return;
      if (s.mode === 'ac') return;
      rhs[i] += cur;
    },

    Ic(i, re, im) {
      if (i < 0 || i >= size) return;
      bRe[i] += re;
      bIm[i] += im;
    },

    x(i) {
      return i < 0 || i >= size ? 0 : x[i];
    },

    xo(i) {
      return i < 0 || i >= size ? 0 : xo[i];
    },

    integrate(_el, slot, q, dqdv = 0) {
      state0[slot] = q;
      slotUsedByIntegrate[slot] = 1;

      if (integ.kind === 'dc' || s.dt <= 0) {
        ccap0[slot] = 0;
        return { geq: 0, ceq: 0, ag0: 0, ccap: 0, i: 0 };
      }

      const ag0 = integ.ag0;
      let ceq = 0;
      if (integ.kind === 'be') {
        ceq = integ.ag1 * state1[slot];
      } else if (integ.kind === 'trap') {
        ceq = -ag0 * state1[slot] + integ.ag1 * ccap1[slot];
      } else {
        // bdf2
        ceq = integ.ag1 * state1[slot] + integ.ag2 * state2[slot];
      }

      const ccap = ag0 * q + ceq;
      ccap0[slot] = ccap;
      return {
        geq: ag0 * dqdv,
        ceq,
        ag0,
        ccap,
        i: ccap
      };
    },

    state0(slot, val) {
      if (val !== undefined) state0[slot] = val;
      return state0[slot];
    },

    state1(slot) {
      return state1[slot];
    },

    pnjlim(vnew, vold, vt = VT_300, vcrit) {
      const vtSafe = vt > 1e-6 ? vt : 1e-6;
      const vc = vcrit > 0 ? vcrit : vtSafe * Math.log(vtSafe / (Math.SQRT2 * 1e-14));
      if (vnew > vc && Math.abs(vnew - vold) > vtSafe + vtSafe) {
        if (vold > 0) {
          const arg = 1 + (vnew - vold) / vtSafe;
          vnew = arg > 0 ? vold + vtSafe * Math.log(arg) : vc;
        } else {
          vnew = vtSafe * Math.log(Math.max(vnew / vtSafe, 1e-30));
        }
        nonconCount++;
      }
      return vnew;
    },

    fetlim(vnew, vold, vto = 0) {
      const orig = vnew;
      const vtsthi = Math.abs(2 * (vold - vto)) + 2;
      const vtstlo = vtsthi * 0.5 + 2;
      const vtox = vto + 3.5;
      const delv = vnew - vold;

      if (vold >= vto) {
        if (vold >= vtox) {
          if (delv <= 0) {
            if (vnew >= vtox) {
              if (-delv > vtstlo) vnew = vold - vtstlo;
            } else {
              vnew = Math.max(vnew, vto + 2);
            }
          } else if (delv > vtsthi) {
            vnew = vold + vtsthi;
          }
        } else {
          if (delv <= 0) vnew = Math.max(vnew, vto - 0.5);
          else vnew = Math.min(vnew, vto + 4);
        }
      } else {
        if (delv <= 0) {
          if (-delv > vtsthi) vnew = vold - vtsthi;
        } else {
          const vtemp = vto + 0.5;
          if (vnew > vtemp) vnew = vtemp;
        }
      }

      if (vnew !== orig) nonconCount++;
      return vnew;
    },

    vt(T = 300.15) {
      return (K_BOLTZMANN * T) / Q_ELECTRON;
    },

    noncon() {
      nonconCount++;
    }
  };

  return {
    opts,
    setupError,
    elements,
    elemDevices,
    elemById,
    nodeMap,
    nodeOrder,
    nonGroundNodes,
    nodeOrderIdxToMna,
    elemOrder,
    pinOrder,
    branchOwners,
    numNodes,
    numBranches,
    size,
    numStates,
    hasNonlinear,
    mat,
    ensureComplexMatrix() {
      if (!cmat) cmat = new ComplexSparseMatrix(size, matOpts);
      return cmat;
    },
    get cmat() {
      return cmat;
    },
    x,
    xNext,
    xo,
    rhs,
    resVec,
    rowFlux,
    bRe,
    bIm,
    xRe,
    xIm,
    state0,
    state1,
    state2,
    state3,
    ccap0,
    ccap1,
    slotUsedByIntegrate,
    integ,
    s,
    resetNoncon() {
      nonconCount = 0;
    },
    getNoncon() {
      return nonconCount;
    }
  };
}

/**
 * Updates companion integration coefficients for the current transient step.
 * @param {object} ctx
 * @param {'trap'|'bdf2'|'be'} method
 * @param {1|2} order
 * @param {number} dt
 * @param {number} dtPrev
 * @param {boolean|number} trapDamping
 */
export function setIntegrationCoeffs(ctx, method, order, dt, dtPrev, trapDamping = false) {
  const integ = ctx.integ;
  if (!(dt > 0)) {
    integ.kind = 'dc';
    integ.ag0 = 0;
    integ.ag1 = 0;
    integ.ag2 = 0;
    return;
  }

  if (order === 1 || method === 'be') {
    integ.kind = 'be';
    integ.ag0 = 1 / dt;
    integ.ag1 = -1 / dt;
    integ.ag2 = 0;
    return;
  }

  if (method === 'bdf2') {
    const h = dtPrev > 0 ? dtPrev : dt;
    integ.kind = 'bdf2';
    integ.ag0 = (2 * dt + h) / (dt * (dt + h));
    integ.ag1 = -(dt + h) / (dt * h);
    integ.ag2 = dt / (h * (dt + h));
    return;
  }

  // Trapezoidal (pure theta=0.5, or theta-damped when numeric trapDamping is passed)
  const damp = typeof trapDamping === 'number' ? Math.max(0, Math.min(1, trapDamping)) : 0;
  const theta = 0.5 + 0.5 * damp;
  integ.kind = 'trap';
  integ.ag0 = 1 / (theta * dt);
  integ.ag1 = -(1 - theta) / theta;
  integ.ag2 = 0;
}

/**
 * Estimates maximum LTE-to-tolerance ratio across all integrated state slots.
 * Returns <= 1 when step meets accuracy budget, > 1 when timestep should shrink.
 * @param {object} ctx
 * @param {number} dt
 * @param {number} dt1
 * @param {number} dt2
 * @param {'trap'|'bdf2'|'be'} method
 * @param {1|2} order
 * @param {number} historyCount
 * @returns {number}
 */
export function estimateLTERatio(ctx, dt, dt1, dt2, method, order, historyCount) {
  const minHist = order === 1 ? 2 : 3;
  if (historyCount < minHist || !(dt > 0) || !(dt1 > 0)) return 0;

  const { reltol, abstol, trtol, chgtol } = ctx.opts;
  const used = ctx.slotUsedByIntegrate;
  const s0 = ctx.state0;
  const s1 = ctx.state1;
  const s2 = ctx.state2;
  const s3 = ctx.state3;
  const c0 = ctx.ccap0;
  const c1 = ctx.ccap1;

  let maxRatio = 0;

  for (let slot = 0; slot < ctx.numStates; slot++) {
    if (!used[slot]) continue;

    const q0 = s0[slot];
    const q1 = s1[slot];
    const q2 = s2[slot];

    const d1_0 = (q0 - q1) / dt;
    const d1_1 = (q1 - q2) / dt1;
    const d2_0 = (d1_0 - d1_1) / (dt + dt1);

    let errQ = 0;
    let errI = 0;

    if (order === 1 || method === 'be') {
      const ad2 = Math.abs(d2_0);
      errQ = dt * dt * ad2;
      errI = dt * ad2;
    } else {
      if (!(dt2 > 0)) continue;
      const q3 = s3[slot];
      const d1_2 = (q2 - q3) / dt2;
      const d2_1 = (d1_1 - d1_2) / (dt1 + dt2);
      const dd3 = Math.abs((d2_0 - d2_1) / (dt + dt1 + dt2));
      if (method === 'bdf2') {
        errQ = dt * dt * (dt + dt1) * dd3;
        errI = dt * (dt + dt1) * dd3;
      } else {
        errQ = 0.5 * dt * dt * dt * dd3;
        errI = 0.5 * dt * dt * dd3;
      }
    }

    const qScale = Math.max(Math.abs(q0), Math.abs(q1), chgtol);
    const iScale = Math.max(Math.abs(c0[slot]), Math.abs(c1[slot]));
    const qTol = trtol * (reltol * qScale + abstol * dt);
    const iTol = trtol * (reltol * iScale + abstol);
    const tolI = Math.max(iTol, qTol / dt);

    const ratio = errI / tolI;
    if (ratio > maxRatio) maxRatio = ratio;
  }

  return maxRatio;
}

/**
 * Evaluates device probes on the current solution `ctx.x`.
 * Writes into optional typed arrays or record objects.
 * @param {object} ctx
 * @param {{ iObj?: Record<string, number>, iArr?: Float64Array, pArr?: Float64Array, pinIArr?: Float64Array, probesOut?: any[] }} out
 */
export function evaluateProbes(ctx, out = {}) {
  const { elements, elemDevices, s } = ctx;
  const { iObj, pObj, iArr, pArr, pinIArr, probesOut } = out;
  let pinOffset = 0;

  for (let idx = 0; idx < elements.length; idx++) {
    const el = elements[idx];
    const dev = elemDevices[idx];
    const pinCount = el.nodes.length;

    let res;
    if (dev.probe) {
      res = dev.probe(el, s);
    } else {
      res = { i: new Array(pinCount).fill(0), p: 0 };
    }

    const i0 = res && res.i && res.i.length > 0 ? res.i[0] : 0;
    const pVal = res && Number.isFinite(res.p) ? res.p : 0;

    if (iObj) iObj[el.id] = i0;
    if (pObj) pObj[el.id] = pVal;
    if (iArr) iArr[idx] = i0;
    if (pArr) pArr[idx] = pVal;
    if (pinIArr) {
      const pi = res?.i;
      for (let k = 0; k < pinCount; k++) {
        pinIArr[pinOffset + k] = pi && k < pi.length ? pi[k] : 0;
      }
      pinOffset += pinCount;
    }
    if (probesOut) probesOut[idx] = res;
  }
}

/**
 * Extracts node voltages from `ctx.x` into a plain `{ [nodeName]: number }` object.
 * @param {object} ctx
 * @returns {Record<string, number>}
 */
export function extractNodeVoltagesObject(ctx) {
  const v = {};
  const { nodeOrder, nodeOrderIdxToMna, x } = ctx;
  for (let i = 0; i < nodeOrder.length; i++) {
    const row = nodeOrderIdxToMna[i];
    v[nodeOrder[i]] = row < 0 ? 0 : x[row];
  }
  return v;
}

/**
 * Copies node voltages from `ctx.x` into a Float64Array aligned with `ctx.nodeOrder`.
 * @param {object} ctx
 * @param {Float64Array} dst
 */
export function copyNodeVoltagesToArray(ctx, dst) {
  const { nodeOrderIdxToMna, x } = ctx;
  for (let i = 0; i < nodeOrderIdxToMna.length; i++) {
    const row = nodeOrderIdxToMna[i];
    dst[i] = row < 0 ? 0 : x[row];
  }
}
