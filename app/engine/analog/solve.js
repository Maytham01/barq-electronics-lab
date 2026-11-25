/**
 * Nonlinear Newton-Raphson solver, DC OP fallbacks (gmin & source stepping + PTR),
 * Transient (Trap, BDF2, BE, TR-BDF2, LTE, Breakpoints, UIC), AC sweep, DC sweep,
 * and Realtime incremental stepping.
 * Pure ES module (no DOM), zero external dependencies.
 */

import {
  setIntegrationCoeffs,
  estimateLTERatio,
  evaluateProbes,
  extractNodeVoltagesObject,
  copyNodeVoltagesToArray
} from './context.js';
import {
  makeSingularError,
  makeNoConvergeError,
  makeTimestepError,
  makeInvalidArgError,
  makeFloatingNodeWarning
} from './errors.js';

/**
 * Stamps all elements into real MNA matrix and RHS, optionally adding diagonal gmin.
 * @param {object} ctx
 * @param {boolean} isFirst
 * @param {number} diagGmin
 * @param {number[]|null} floatingNodeRows
 */
function stampSystem(ctx, isFirst, diagGmin = 0, floatingNodeRows = null) {
  const { elements, elemDevices, mat, rhs, s, numNodes, opts } = ctx;
  mat.zero();
  rhs.fill(0);
  ctx.resetNoncon();
  s.first = isFirst;

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    const dev = elemDevices[i];
    if (dev.limit) dev.limit(el, s);
    dev.load(el, s);
  }

  if (diagGmin > 0) {
    for (let r = 0; r < numNodes; r++) {
      mat.add(r, r, diagGmin);
    }
  }

  if (floatingNodeRows && floatingNodeRows.length > 0) {
    const fg = opts.gmin;
    for (let k = 0; k < floatingNodeRows.length; k++) {
      mat.add(floatingNodeRows[k], floatingNodeRows[k], fg);
    }
  }
}

/**
 * Identifies floating node components and singular branch rows from LU failure.
 * Uses element/MNA connectivity so floating DC islands are never confused with branch loops.
 */
function diagnoseSingularity(ctx, failInfo) {
  const { numNodes, nonGroundNodes, branchOwners, elements, size } = ctx;
  const rows = failInfo?.singularRows || [];
  const floatingRows = [];
  const floatingNodes = [];
  const branchElements = [];

  // Build node adjacency from elements (ignoring open caps/0-conductance in DC if mat row is isolated)
  // Better: inspect actual stamped matrix entries to see which node components lack ground/branch path!
  const mat = ctx.mat;
  const adj = Array.from({ length: numNodes }, () => []);
  const groundedOrBranched = new Uint8Array(numNodes);
  const colHasEntry = new Uint8Array(numNodes);

  if (mat.isDense) {
    const A = mat.denseA;
    for (let r = 0; r < numNodes; r++) {
      let rowAbsSum = 0;
      let rowSignedSum = 0;
      let branchConstrains = false;
      const base = r * size;
      for (let c = 0; c < numNodes; c++) {
        const v = A[base + c];
        if (v !== 0) {
          colHasEntry[c] = 1;
          rowAbsSum += Math.abs(v);
          rowSignedSum += v;
          if (c !== r) adj[r].push(c);
        }
      }
      for (let br = numNodes; br < size; br++) {
        if (A[br * size + r] !== 0) {
          colHasEntry[r] = 1;
          branchConstrains = true;
        }
      }
      if (branchConstrains || Math.abs(rowSignedSum) > 1e-13 * rowAbsSum) {
        groundedOrBranched[r] = 1;
      }
    }
  } else if (mat._hasCompiledA && !mat._patternDirty) {
    const rowPtr = mat.aRowPtr;
    const colIdx = mat.aColIdx;
    const aVal = mat.aVal;
    const branchConstrains = new Uint8Array(numNodes);
    for (let br = numNodes; br < size; br++) {
      for (let p = rowPtr[br]; p < rowPtr[br + 1]; p++) {
        const c = colIdx[p];
        if (c < numNodes && aVal[p] !== 0) {
          colHasEntry[c] = 1;
          branchConstrains[c] = 1;
        }
      }
    }
    for (let r = 0; r < numNodes; r++) {
      let rowAbsSum = 0;
      let rowSignedSum = 0;
      for (let p = rowPtr[r]; p < rowPtr[r + 1]; p++) {
        const c = colIdx[p];
        const v = aVal[p];
        if (v === 0) continue;
        if (c < numNodes) {
          colHasEntry[c] = 1;
          rowAbsSum += Math.abs(v);
          rowSignedSum += v;
          if (c !== r) adj[r].push(c);
        }
      }
      if (branchConstrains[r] || Math.abs(rowSignedSum) > 1e-13 * rowAbsSum) {
        groundedOrBranched[r] = 1;
      }
    }
  } else {
    const branchConstrains = new Uint8Array(numNodes);
    for (let br = numNodes; br < size; br++) {
      const cols = mat._dynCols[br];
      const vals = mat._dynVals[br];
      for (let k = 0; k < cols.length; k++) {
        const c = cols[k];
        if (c < numNodes && vals[k] !== 0) {
          colHasEntry[c] = 1;
          branchConstrains[c] = 1;
        }
      }
    }
    for (let r = 0; r < numNodes; r++) {
      const cols = mat._dynCols[r];
      const vals = mat._dynVals[r];
      let rowAbsSum = 0;
      let rowSignedSum = 0;
      for (let k = 0; k < cols.length; k++) {
        const c = cols[k];
        const v = vals[k];
        if (v === 0) continue;
        if (c < numNodes) {
          colHasEntry[c] = 1;
          rowAbsSum += Math.abs(v);
          rowSignedSum += v;
          if (c !== r) adj[r].push(c);
        }
      }
      if (branchConstrains[r] || Math.abs(rowSignedSum) > 1e-13 * rowAbsSum) {
        groundedOrBranched[r] = 1;
      }
    }
  }

  // Symmetrize adjacency and BFS from all grounded/branch-constrained nodes
  for (let r = 0; r < numNodes; r++) {
    for (const c of adj[r]) adj[c].push(r);
  }
  const visited = new Uint8Array(numNodes);
  const queue = [];
  for (let r = 0; r < numNodes; r++) {
    if (groundedOrBranched[r] && colHasEntry[r]) {
      visited[r] = 1;
      queue.push(r);
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi];
    for (const v of adj[u]) {
      if (!visited[v]) {
        visited[v] = 1;
        queue.push(v);
      }
    }
  }
  for (let r = 0; r < numNodes; r++) {
    if (!visited[r] || !colHasEntry[r]) {
      floatingRows.push(r);
      floatingNodes.push(nonGroundNodes[r]);
    }
  }

  // Only attribute singularity to branch elements when no floating nodes explain it or branch rows are singular
  if (floatingRows.length === 0) {
    const seenElem = new Set();
    for (const r of rows) {
      if (r >= numNodes) {
        const owner = branchOwners[r];
        if (owner && !seenElem.has(owner.el.id)) {
          seenElem.add(owner.el.id);
          branchElements.push(owner.el.id);
        }
      }
    }
    if (branchElements.length === 0 && elements.length > 0) {
      for (const r of rows) {
        if (r < numNodes) {
          floatingRows.push(r);
          floatingNodes.push(nonGroundNodes[r]);
        }
      }
    }
  }

  return { floatingRows, floatingNodes, branchElements };
}

/**
 * Checks whether the current vector `ctx.x` satisfies KCL residuals against stamped matrix & RHS.
 */
function checkKclResidual(ctx) {
  const { mat, x, rhs, resVec, rowFlux, size, numNodes, opts } = ctx;
  const { reltol, abstol, vntol } = opts;
  mat.matvec(x, resVec);
  mat.rowAbsFlux(x, rowFlux);

  for (let i = 0; i < size; i++) {
    const err = Math.abs(resVec[i] - rhs[i]);
    const floor = i < numNodes ? abstol : vntol;
    const tol = floor + 1e-3 * reltol * Math.abs(rhs[i]) + 1e-12 * rowFlux[i];
    if (err > tol) return false;
  }
  return true;
}

/**
 * Finds the elements/nodes with largest KCL residuals for helpful E_NO_CONVERGE hints.
 */
function findWorstResiduals(ctx, limit = 3) {
  const { mat, x, rhs, resVec, size, numNodes, nonGroundNodes, branchOwners, elements } = ctx;
  mat.matvec(x, resVec);
  const badRows = [];
  for (let i = 0; i < size; i++) {
    const r = Math.abs(resVec[i] - rhs[i]);
    if (r > 0) badRows.push({ row: i, r });
  }
  badRows.sort((a, b) => b.r - a.r);

  const nodes = [];
  const elemSet = new Set();
  const badNodeSet = new Set();

  for (let k = 0; k < Math.min(limit, badRows.length); k++) {
    const row = badRows[k].row;
    if (row < numNodes) {
      nodes.push(nonGroundNodes[row]);
      badNodeSet.add(row);
    } else if (branchOwners[row]) {
      elemSet.add(branchOwners[row].el.id);
    }
  }

  for (const el of elements) {
    if (elemSet.size >= limit) break;
    if (el.n && el.n.some((ni) => badNodeSet.has(ni))) {
      elemSet.add(el.id);
    }
  }

  return { nodes, elements: [...elemSet] };
}

/**
 * Runs Newton-Raphson loop from current `ctx.x`.
 * Automatically detects floating nodes and applies auto-gmin when enabled.
 */
export function solveNewton(ctx, { maxIters = ctx.opts.itl, diagGmin = 0, warnings = null } = {}) {
  const { size, numNodes, opts, mat, rhs, x, xNext } = ctx;
  if (size === 0) return { ok: true, iters: 0 };

  const { reltol, abstol, vntol, autoGmin } = opts;
  const isDcMode = ctx.s.mode === 'dcop' || ctx.s.mode === 'dcsweep';
  const isUicZero = ctx.s.uic && ctx.s.mode === 'tran' && ctx.s.t === 0;
  let floatingRows = isDcMode
    ? ctx._dcFloatingRows || null
    : isUicZero
      ? ctx._uicFloatingRows || null
      : ctx._tranFloatingRows || null;

  const factorWithFloatingRecovery = () => {
    let f = mat.factor();
    if (f.ok) return f;

    const diag = diagnoseSingularity(ctx, f);
    if (
      autoGmin &&
      diagGmin === 0 &&
      diag.branchElements.length === 0 &&
      diag.floatingRows.length > 0
    ) {
      const merged = new Set(floatingRows || []);
      let added = false;
      for (const r of diag.floatingRows) {
        if (!merged.has(r)) {
          merged.add(r);
          added = true;
        }
      }
      if (added) {
        floatingRows = [...merged];
        if (isDcMode) ctx._dcFloatingRows = floatingRows;
        else if (isUicZero) ctx._uicFloatingRows = floatingRows;
        else ctx._tranFloatingRows = floatingRows;

        if (warnings) {
          const warnNodes = diag.floatingNodes;
          const alreadyWarned = warnings.some(
            (w) => w.code === 'W_FLOATING_NODE' && w.nodes.join(',') === warnNodes.join(',')
          );
          if (!alreadyWarned) warnings.push(makeFloatingNodeWarning(warnNodes));
        }
        // Re-stamp with gmin on the floating rows and re-factor
        stampSystem(ctx, ctx.s.first, diagGmin, floatingRows);
        f = mat.factor();
        if (f.ok) return f;
      }
    }

    return makeSingularError({
      floatingNodes: diag.floatingNodes,
      branchElements: diag.branchElements
    });
  };

  // Fast path: purely linear circuit needs only 1 stamp + 1 LU solve
  if (!ctx.hasNonlinear) {
    stampSystem(ctx, true, diagGmin, floatingRows);
    const f = factorWithFloatingRecovery();
    if (!f.ok) return f;
    if (!mat.solve(rhs, xNext)) {
      return makeSingularError({ detail: 'non-finite linear solve' });
    }
    x.set(xNext);
    // Update device integration states (q_n, ccap_n) at the newly solved x
    if (ctx.numStates > 0) {
      ctx.s.first = false;
      for (let i = 0; i < ctx.elements.length; i++) {
        ctx.elemDevices[i].load(ctx.elements[i], ctx.s);
      }
    }
    return { ok: true, iters: 1 };
  }

  let prevDxOk = false;
  const iterLimit = maxIters + 1;

  for (let iter = 0; iter < iterLimit; iter++) {
    stampSystem(ctx, iter === 0, diagGmin, floatingRows);

    if (iter > 0 && prevDxOk && ctx.getNoncon() === 0) {
      if (checkKclResidual(ctx)) {
        return { ok: true, iters: iter };
      }
    }

    if (iter === maxIters) break;

    const f = factorWithFloatingRecovery();
    if (!f.ok) return f;

    if (!mat.solve(rhs, xNext)) {
      return { ok: false, code: 'E_NO_CONVERGE', reason: 'nonfinite', iters: iter + 1 };
    }

    let dxOk = true;
    for (let i = 0; i < numNodes; i++) {
      const tol = reltol * Math.max(Math.abs(xNext[i]), Math.abs(x[i])) + vntol;
      if (Math.abs(xNext[i] - x[i]) > tol) {
        dxOk = false;
        break;
      }
    }
    if (dxOk) {
      for (let i = numNodes; i < size; i++) {
        const tol = reltol * Math.max(Math.abs(xNext[i]), Math.abs(x[i])) + abstol;
        if (Math.abs(xNext[i] - x[i]) > tol) {
          dxOk = false;
          break;
        }
      }
    }

    x.set(xNext);
    prevDxOk = dxOk && ctx.getNoncon() === 0;
  }

  return { ok: false, code: 'E_NO_CONVERGE', reason: 'maxiters', iters: maxIters };
}

/**
 * Pseudo-transient continuation fallback for latch / bistable OP circuits.
 */
function solvePseudoTransient(ctx, warnings) {
  const { elements, elemDevices, mat, rhs, x, xNext, numNodes, size, opts, s } = ctx;
  if (size === 0) return { ok: true, iters: 0 };

  const xPrev = new Float64Array(size);
  x.fill(0);
  s.mode = 'dcop';
  s.gmin = opts.gmin;
  s.srcFactor = 1;

  let gPseudo = 1e-3; // C_pseudo / dt_pseudo
  let totalIters = 0;

  for (let step = 0; step < 60; step++) {
    xPrev.set(x);
    let convergedStep = false;
    for (let iter = 0; iter < 15; iter++) {
      totalIters++;
      mat.zero();
      rhs.fill(0);
      ctx.resetNoncon();
      s.first = iter === 0;

      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        const dev = elemDevices[i];
        if (dev.limit) dev.limit(el, s);
        dev.load(el, s);
      }

      for (let r = 0; r < numNodes; r++) {
        mat.add(r, r, gPseudo);
        rhs[r] += gPseudo * xPrev[r];
      }
      if (ctx._dcFloatingRows) {
        for (const r of ctx._dcFloatingRows) mat.add(r, r, opts.gmin);
      }

      const f = mat.factor();
      if (!f.ok || !mat.solve(rhs, xNext)) break;

      let maxDx = 0;
      for (let i = 0; i < size; i++) {
        const d = Math.abs(xNext[i] - x[i]);
        if (d > maxDx) maxDx = d;
      }
      x.set(xNext);
      if (ctx.getNoncon() === 0 && maxDx <= opts.reltol * 1e-2 + opts.vntol) {
        convergedStep = true;
        break;
      }
    }

    if (!convergedStep) {
      x.set(xPrev);
      gPseudo *= 4;
      if (gPseudo > 1e6) return { ok: false, iters: totalIters };
      continue;
    }

    let stepDiff = 0;
    for (let i = 0; i < numNodes; i++) {
      stepDiff = Math.max(stepDiff, Math.abs(x[i] - xPrev[i]));
    }
    if (gPseudo <= 1e-12 && stepDiff <= opts.vntol) break;
    gPseudo *= 0.25;
    if (gPseudo < 1e-14) gPseudo = 0;
  }

  // Final exact DC polish without pseudo-conductance
  const polish = solveNewton(ctx, { maxIters: 50, diagGmin: 0, warnings });
  totalIters += polish.iters || 0;
  return { ok: polish.ok, iters: totalIters };
}

/**
 * Solves DC operating point with fallbacks: Newton -> gmin stepping -> source stepping -> PTR.
 * @param {object} ctx
 * @param {{ preserveGuess?: boolean, warnings?: any[] }} [cfg]
 */
export function solveDCOP(ctx, { preserveGuess = false, warnings = [] } = {}) {
  const { s, opts } = ctx;
  s.mode = 'dcop';
  s.t = 0;
  s.dt = 0;
  s.omega = 0;
  s.gmin = opts.gmin;
  s.srcFactor = 1;
  s.uic = false;
  ctx.integ.kind = 'dc';
  ctx.integ.ag0 = 0;

  if (!preserveGuess) {
    ctx.x.fill(0);
    ctx.xo.fill(0);
    ctx.state0.fill(0);
    ctx.state1.fill(0);
    ctx.ccap0.fill(0);
    ctx.ccap1.fill(0);
  }

  let totalIters = 0;

  // 1. Standard Newton-Raphson
  const res1 = solveNewton(ctx, { maxIters: opts.itl, diagGmin: 0, warnings });
  totalIters += res1.iters || 0;
  if (res1.ok) {
    return { ok: true, method: 'newton', iters: totalIters, warnings };
  }
  if (res1.code === 'E_SINGULAR') {
    return res1;
  }

  // 2. Gmin stepping fallback
  ctx.x.fill(0);
  let gminCur = 1e-1;
  let divFactor = 10;
  let gminFailed = false;
  const savedX = new Float64Array(ctx.size);

  while (gminCur >= opts.gmin) {
    s.gmin = gminCur;
    savedX.set(ctx.x);
    const r = solveNewton(ctx, { maxIters: 40, diagGmin: gminCur, warnings });
    totalIters += r.iters || 0;
    if (r.code === 'E_SINGULAR') return r;
    if (r.ok) {
      if (gminCur <= opts.gmin * 1.001) break;
      gminCur = Math.max(opts.gmin, gminCur / divFactor);
    } else {
      ctx.x.set(savedX);
      if (divFactor > 2) {
        divFactor = Math.sqrt(divFactor);
        gminCur = Math.min(1, gminCur * divFactor);
      } else {
        gminFailed = true;
        break;
      }
    }
  }

  if (!gminFailed) {
    s.gmin = opts.gmin;
    const polish = solveNewton(ctx, { maxIters: opts.itl, diagGmin: 0, warnings });
    totalIters += polish.iters || 0;
    if (polish.ok) {
      return { ok: true, method: 'gmin', iters: totalIters, warnings };
    }
  }

  // 3. Source stepping fallback
  ctx.x.fill(0);
  s.gmin = opts.gmin;
  let factor = 0;
  let step = 0.1;
  let srcFailed = false;
  const savedState0 = new Float64Array(ctx.numStates);

  try {
    // Establish 0-source baseline
    s.srcFactor = 0;
    const r0 = solveNewton(ctx, { maxIters: 30, diagGmin: 0, warnings });
    totalIters += r0.iters || 0;
    if (!r0.ok) {
      if (r0.code === 'E_SINGULAR') {
        return r0;
      }
      srcFailed = true;
    }

    let guard = 0;
    while (!srcFailed && factor < 1 - 1e-12 && guard++ < 250) {
      const nextFactor = Math.min(1, factor + step);
      savedX.set(ctx.x);
      savedState0.set(ctx.state0);
      s.srcFactor = nextFactor;
      const r = solveNewton(ctx, { maxIters: 35, diagGmin: 0, warnings });
      totalIters += r.iters || 0;
      if (r.ok) {
        factor = nextFactor;
        if (r.iters <= 8) step = Math.min(0.25, step * 1.5);
      } else {
        ctx.x.set(savedX);
        ctx.state0.set(savedState0);
        step *= 0.5;
        if (step < 1e-4) {
          srcFailed = true;
          break;
        }
      }
    }
  } finally {
    s.srcFactor = 1;
    s.gmin = opts.gmin;
  }

  if (!srcFailed && factor >= 1 - 1e-12) {
    return { ok: true, method: 'source', iters: totalIters, warnings };
  }

  // 4. Pseudo-transient continuation rescue (returns method: 'source' per §8.1)
  const ptrRes = solvePseudoTransient(ctx, warnings);
  totalIters += ptrRes.iters || 0;
  if (ptrRes.ok) {
    return { ok: true, method: 'source', iters: totalIters, warnings };
  }

  const worst = findWorstResiduals(ctx);
  return makeNoConvergeError({
    stage: 'dcop',
    iters: totalIters,
    elements: worst.elements,
    nodes: worst.nodes
  });
}

/**
 * DC sweep analysis (CONTRACT §8.1).
 */
export function runDCSweep(ctx, { source, start, stop, step }) {
  const el = ctx.elemById.get(source);
  if (!el) {
    return makeInvalidArgError(
      `DC sweep source "${source}" not found in circuit.`,
      `مصدر المسح "${source}" غير موجود في الدائرة.`,
      [source]
    );
  }
  if (!Number.isFinite(start) || !Number.isFinite(stop) || !Number.isFinite(step)) {
    return makeInvalidArgError(
      'DC sweep start, stop, and step must be finite numbers.',
      'يجب أن تكون قيم البداية والنهاية والخطوة في مسح DC أرقاماً منتهية.'
    );
  }
  if (start !== stop && step === 0) {
    return makeInvalidArgError(
      'DC sweep step cannot be zero when start != stop.',
      'لا يمكن أن تكون خطوة مسح DC مساوية للصفر عندما تختلف البداية عن النهاية.'
    );
  }

  const dir = stop >= start ? 1 : -1;
  const signedStep = start === stop ? 1 : dir * Math.abs(step);
  const count = start === stop ? 1 : Math.floor((stop - start) / signedStep + 1e-9) + 1;

  // Determine swept parameter key by source type (VSIN->VO, VPULSE->V1, FGEN->offset, VDC->V, IDC->I)
  const typeParamKey =
    el.type === 'VSIN'
      ? 'VO'
      : el.type === 'ISIN'
        ? 'IO'
        : el.type === 'VPULSE'
          ? 'V1'
          : el.type === 'IPULSE'
            ? 'I1'
            : el.type === 'FGEN'
              ? 'offset'
              : null;
  const paramKey =
    typeParamKey ??
    (el.params.V !== undefined
      ? 'V'
      : el.params.I !== undefined
        ? 'I'
        : el.params.VO !== undefined
          ? 'VO'
          : el.params.IO !== undefined
            ? 'IO'
            : el.params.V1 !== undefined
              ? 'V1'
              : el.params.I1 !== undefined
                ? 'I1'
                : el.params.DC !== undefined
                  ? 'DC'
                  : el.params.offset !== undefined
                    ? 'offset'
                    : el.type.startsWith('I')
                      ? 'I'
                      : 'V');
  const origVal = el.params[paramKey];
  const dev = ctx.elemDevices[el._index];

  const xArr = new Float64Array(count);
  const vOut = {};
  for (const name of ctx.nodeOrder) vOut[name] = new Float64Array(count);
  const iOut = {};
  for (const id of ctx.elemOrder) iOut[id] = new Float64Array(count);
  const wantPinI = Boolean(arguments[1]?.includePinI);
  const pinIBufs = wantPinI
    ? ctx.elements.map((e) => Array.from({ length: e.nodes.length }, () => new Float64Array(count)))
    : null;
  const probesOut = wantPinI ? new Array(ctx.elements.length) : undefined;

  const warnings = [];
  const tempI = new Float64Array(ctx.elements.length);

  try {
    for (let k = 0; k < count; k++) {
      const val = k === count - 1 && Math.abs(start + k * signedStep - stop) < Math.abs(signedStep) * 1e-6
        ? stop
        : start + k * signedStep;
      xArr[k] = val;
      el.params[paramKey] = val;
      if (dev.set) dev.set(el, paramKey, val);

      ctx.s.mode = 'dcsweep';
      ctx.s.t = 0;
      ctx.s.dt = 0;
      ctx.s.omega = 0;
      ctx.s.gmin = ctx.opts.gmin;
      ctx.s.srcFactor = 1;
      ctx.s.uic = false;
      ctx.integ.kind = 'dc';

      let res = solveNewton(ctx, { maxIters: k === 0 ? ctx.opts.itl : 40, warnings });
      if (!res.ok) {
        if (res.code === 'E_SINGULAR') return res;
        res = solveDCOP(ctx, { preserveGuess: false, warnings });
        if (!res.ok) return res;
      }

      for (let ni = 0; ni < ctx.nodeOrder.length; ni++) {
        const mnaRow = ctx.nodeOrderIdxToMna[ni];
        vOut[ctx.nodeOrder[ni]][k] = mnaRow < 0 ? 0 : ctx.x[mnaRow];
      }
      evaluateProbes(ctx, { iArr: tempI, probesOut });
      for (let ei = 0; ei < ctx.elemOrder.length; ei++) {
        iOut[ctx.elemOrder[ei]][k] = tempI[ei];
        if (pinIBufs) {
          const pi = probesOut[ei]?.i;
          const bufs = pinIBufs[ei];
          for (let p = 0; p < bufs.length; p++) {
            bufs[p][k] = pi && p < pi.length ? pi[p] : 0;
          }
        }
      }
    }
  } finally {
    if (origVal === undefined) delete el.params[paramKey];
    else el.params[paramKey] = origVal;
    if (dev.set) dev.set(el, paramKey, origVal);
  }

  if (pinIBufs) {
    const pinIOut = {};
    for (let ei = 0; ei < ctx.elemOrder.length; ei++) {
      pinIOut[ctx.elemOrder[ei]] = pinIBufs[ei];
    }
    return { ok: true, x: xArr, v: vOut, i: iOut, pinI: pinIOut, warnings };
  }
  return { ok: true, x: xArr, v: vOut, i: iOut, warnings };
}

/**
 * AC small-signal sweep analysis (CONTRACT §8.1).
 */
export function runAC(ctx, { fstart, fstop, points = 10, sweep = 'dec' }) {
  if (!(fstart > 0) || !(fstop > 0) || fstop < fstart || !(points >= 1)) {
    return makeInvalidArgError(
      'AC sweep requires 0 < fstart <= fstop and points >= 1.',
      'يتطلّب مسح التردد المتناوب (AC) أن يكون 0 < fstart <= fstop وعدد نقاط >= 1.'
    );
  }

  // First solve DC operating point so nonlinear small-signal models linearize around OP
  const warnings = [];
  const op = solveDCOP(ctx, { warnings });
  if (!op.ok) return op;
  ctx.xo.set(ctx.x);

  const freqs = [];
  if (fstart === fstop) {
    freqs.push(fstart);
  } else if (sweep === 'dec') {
    const nDec = Math.log10(fstop / fstart);
    const total = Math.max(2, Math.round(points * nDec) + 1);
    for (let k = 0; k < total; k++) {
      const f = k === total - 1 ? fstop : fstart * Math.pow(10, k / points);
      if (f <= fstop * (1 + 1e-12)) freqs.push(f);
    }
    if (freqs[freqs.length - 1] < fstop * (1 - 1e-9)) freqs.push(fstop);
  } else if (sweep === 'oct') {
    const nOct = Math.log2(fstop / fstart);
    const total = Math.max(2, Math.round(points * nOct) + 1);
    for (let k = 0; k < total; k++) {
      const f = k === total - 1 ? fstop : fstart * Math.pow(2, k / points);
      if (f <= fstop * (1 + 1e-12)) freqs.push(f);
    }
    if (freqs[freqs.length - 1] < fstop * (1 - 1e-9)) freqs.push(fstop);
  } else if (sweep === 'lin') {
    const total = Math.max(1, Math.round(points));
    for (let k = 0; k < total; k++) {
      freqs.push(total === 1 ? fstart : fstart + ((fstop - fstart) * k) / (total - 1));
    }
  } else {
    return makeInvalidArgError(
      `Unsupported AC sweep type "${sweep}". Use 'dec', 'oct', or 'lin'.`,
      `نوع مسح AC غير مدعوم "${sweep}". استخدم 'dec' أو 'oct' أو 'lin'.`
    );
  }

  const nFreq = freqs.length;
  const fArr = Float64Array.from(freqs);
  const vOut = {};
  for (const name of ctx.nodeOrder) {
    vOut[name] = { re: new Float64Array(nFreq), im: new Float64Array(nFreq) };
  }

  const cmat = ctx.ensureComplexMatrix();
  const { s, elements, elemDevices, bRe, bIm, xRe, xIm, size } = ctx;
  const prevMode = s.mode;
  s.mode = 'ac';
  s.srcFactor = 1;
  s.gmin = ctx.opts.gmin;

  for (let k = 0; k < nFreq; k++) {
    const f = fArr[k];
    s.omega = 2 * Math.PI * f;
    cmat.zero();
    bRe.fill(0);
    bIm.fill(0);

    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      const dev = elemDevices[i];
      if (dev.ac) dev.ac(el, s);
      else dev.load(el, s);
    }

    if (ctx._dcFloatingRows && ctx._dcFloatingRows.length > 0) {
      for (const r of ctx._dcFloatingRows) cmat.add(r, r, ctx.opts.gmin, 0);
    }

    if (size > 0) {
      const fac = cmat.factor();
      if (!fac.ok) {
        s.mode = prevMode;
        const diag = diagnoseSingularity(ctx, fac);
        return makeSingularError({
          floatingNodes: diag.floatingNodes,
          branchElements: diag.branchElements
        });
      }
      cmat.solve(bRe, bIm, xRe, xIm);
    }

    for (let ni = 0; ni < ctx.nodeOrder.length; ni++) {
      const row = ctx.nodeOrderIdxToMna[ni];
      const slot = vOut[ctx.nodeOrder[ni]];
      if (row < 0) {
        slot.re[k] = 0;
        slot.im[k] = 0;
      } else {
        slot.re[k] = xRe[row];
        slot.im[k] = xIm[row];
      }
    }
  }

  s.mode = prevMode;
  s.omega = 0;
  return { ok: true, f: fArr, v: vOut, warnings };
}

/**
 * Stateful transient stepper used by both `ckt.tran()` and `ckt.realtime()`.
 */
export class TransientStepper {
  constructor(ctx, { tstep, tmax, uic = false, method = 'trap', trapDamping } = {}) {
    this.ctx = ctx;
    this.method = method;
    this.uic = Boolean(uic);
    this.tmax = tmax;
    this.trapDamping = trapDamping ?? ctx.opts.trapDamping;
    this.useTRBDF2 = this.method === 'trap' && this.trapDamping === true;
    this.tstep = tstep ?? tmax;

    this.t = 0;
    this.dt = Math.min(this.tstep, this.tmax);
    this.dtPrev1 = 0;
    this.dtPrev2 = 0;
    this.historyCount = 1;
    this.order = 1;
    this.steps = 0;
    this.rejected = 0;
    this.newtonIters = 0;
    this.warnings = [];
    this.initError = null;

    this._breakpoints = [];
    this._bpIdx = 0;
    this._bpHorizon = -1;

    // Preallocated rollback buffers for zero-GC stepping
    const sz = ctx.size;
    const ns = ctx.numStates;
    this._outerXo = new Float64Array(sz);
    this._outerS1 = new Float64Array(ns);
    this._outerS2 = new Float64Array(ns);
    this._outerS3 = new Float64Array(ns);
    this._outerC1 = new Float64Array(ns);
  }

  init() {
    const ctx = this.ctx;
    const { s, elements, elemDevices } = ctx;
    this.warnings = [];
    this.steps = 0;
    this.rejected = 0;
    this.newtonIters = 0;
    this.t = 0;
    this.dtPrev1 = 0;
    this.dtPrev2 = 0;
    this.historyCount = 1;
    this.order = 1;
    this.dt = Math.max(ctx.opts.dtMin, Math.min(this.tstep, this.tmax));

    if (!this.uic) {
      const op = solveDCOP(ctx, { warnings: this.warnings });
      if (!op.ok) {
        this.initError = op;
        return op;
      }
      this.newtonIters += op.iters || 0;
    } else {
      ctx.x.fill(0);
      ctx.xo.fill(0);
      ctx.state0.fill(0);
      ctx.state1.fill(0);
      ctx.ccap0.fill(0);
      ctx.ccap1.fill(0);
      s.mode = 'tran';
      s.t = 0;
      s.dt = 0;
      s.order = 1;
      s.method = this.method;
      s.omega = 0;
      s.gmin = ctx.opts.gmin;
      s.srcFactor = 1;
      s.uic = true;
      ctx.integ.kind = 'dc';

      const nr0 = solveNewton(ctx, { maxIters: ctx.opts.itl, warnings: this.warnings });
      this.newtonIters += nr0.iters || 0;
      if (!nr0.ok) {
        if (nr0.code === 'E_SINGULAR') {
          this.initError = nr0;
          return nr0;
        }
        const opFallback = solveDCOP(ctx, { preserveGuess: false, warnings: this.warnings });
        if (!opFallback.ok) {
          this.initError = opFallback;
          return opFallback;
        }
      }
      s.uic = false;
    }

    ctx.xo.set(ctx.x);
    ctx.state1.set(ctx.state0);
    ctx.state2.set(ctx.state0);
    ctx.state3.set(ctx.state0);
    ctx.ccap1.set(ctx.ccap0);

    for (let i = 0; i < elements.length; i++) {
      if (elemDevices[i].accept) elemDevices[i].accept(elements[i], s);
    }

    this.initError = null;
    return { ok: true };
  }

  onParamChange() {
    // Discontinuity from live parameter change (switch/source/pot): reset to BE order 1
    this.order = 1;
    this.historyCount = 1;
    this.dt = Math.max(this.ctx.opts.dtMin, Math.min(this.dt, this.tmax * 0.1));
    this._bpHorizon = -1;
    this._breakpoints.length = 0;
    this._bpIdx = 0;
  }

  _ensureBreakpointsUpTo(tEnd) {
    if (this._bpHorizon >= tEnd) return;
    const { elements, elemDevices } = this.ctx;
    const raw = [];
    const tMin = this.t + 1e-13 * Math.max(1, this.t);
    for (let i = 0; i < elements.length; i++) {
      const dev = elemDevices[i];
      if (!dev.breakpoints) continue;
      const pts = dev.breakpoints(elements[i], tEnd, this.t);
      if (!pts) continue;
      for (let k = 0; k < pts.length; k++) {
        const bp = pts[k];
        if (Number.isFinite(bp) && bp > tMin && bp <= tEnd + 1e-13 * Math.max(1, tEnd)) {
          raw.push(bp);
        }
      }
    }
    raw.sort((a, b) => a - b);
    const dedup = [];
    for (let i = 0; i < raw.length; i++) {
      const bp = raw[i];
      if (dedup.length === 0 || bp - dedup[dedup.length - 1] > 1e-13 * Math.max(1, bp)) {
        dedup.push(bp);
      }
    }
    this._breakpoints = dedup;
    this._bpIdx = 0;
    this._bpHorizon = tEnd;
  }

  _peekBreakpoint() {
    while (this._bpIdx < this._breakpoints.length) {
      const bp = this._breakpoints[this._bpIdx];
      if (bp > this.t + 1e-13 * Math.max(1, this.t)) return bp;
      this._bpIdx++;
    }
    return undefined;
  }

  advanceTo(tTarget, onPoint) {
    if (this.initError) return this.initError;
    const ctx = this.ctx;
    const { s, opts, elements, elemDevices } = ctx;
    const dtMin = opts.dtMin;
    const gamma = 2 - Math.SQRT2;

    this._ensureBreakpointsUpTo(tTarget);

    let guard = 0;
    let minDtSteps = 0;
    const maxLoopSteps = 5_000_000;

    while (this.t < tTarget - 1e-14 * Math.max(1, tTarget) && guard++ < maxLoopSteps) {
      const remaining = tTarget - this.t;
      let dtTry = Math.min(this.dt, this.tmax, remaining);
      let hittingBp = false;
      let clampedToEnd = false;
      const bp = this._peekBreakpoint();

      if (bp !== undefined) {
        const toBp = bp - this.t;
        if (dtTry >= toBp - 1e-13 * Math.max(1, bp)) {
          dtTry = toBp;
          hittingBp = true;
        } else if (toBp - dtTry < 0.1 * dtTry) {
          // Avoid tiny step right before breakpoint
          dtTry = 0.5 * toBp;
        }
      }
      if (!hittingBp && bp === undefined) {
        if (dtTry === remaining && remaining < this.dt) {
          clampedToEnd = true;
        } else if (remaining > dtTry && remaining - dtTry < 0.1 * dtTry) {
          dtTry = 0.5 * remaining;
        }
      }

      if (!(dtTry > 0)) break;

      s.mode = 'tran';
      s.omega = 0;
      s.gmin = opts.gmin;
      s.srcFactor = 1;
      s.uic = false;

      let lteRatio = 0;
      let stepIters = 0;

      if (!this.useTRBDF2 || this.order === 1) {
        s.t = this.t + dtTry;
        s.dt = dtTry;
        s.order = this.order;
        s.method = this.method;
        setIntegrationCoeffs(ctx, this.method, this.order, dtTry, this.dtPrev1, this.trapDamping);

        const nr = solveNewton(ctx, { maxIters: Math.min(50, opts.itl), warnings: this.warnings });
        this.newtonIters += nr.iters || 0;
        stepIters = nr.iters || 0;

        if (!nr.ok) {
          if (nr.code === 'E_SINGULAR') return nr;
          ctx.x.set(ctx.xo);
          ctx.state0.set(ctx.state1);
          ctx.ccap0.set(ctx.ccap1);
          this.rejected++;
          this.dt = dtTry * 0.25;
          if (this.dt < dtMin) {
            const worst = findWorstResiduals(ctx);
            return makeTimestepError({ t: this.t, dt: this.dt, elements: worst.elements });
          }
          continue;
        }

        lteRatio = estimateLTERatio(
          ctx,
          dtTry,
          this.dtPrev1,
          this.dtPrev2,
          this.method,
          this.order,
          this.historyCount
        );

        if (ctx.hasNonlinear || this.ctx.numStates > 0) {
          if (lteRatio > 1.0 && dtTry > dtMin * 2) {
            ctx.x.set(ctx.xo);
            ctx.state0.set(ctx.state1);
            ctx.ccap0.set(ctx.ccap1);
            this.rejected++;
            const factor = Math.max(0.1, 0.85 * Math.pow(lteRatio, -1 / (this.order + 1)));
            this.dt = Math.max(dtMin, dtTry * factor);
            continue;
          }
          if (lteRatio > 1.0 && dtTry <= dtMin * 2) {
            if (++minDtSteps >= 500) {
              const worst = findWorstResiduals(ctx);
              return makeTimestepError({ t: this.t, dt: dtTry, elements: worst.elements });
            }
          } else {
            minDtSteps = 0;
          }
        }
      } else {
        // TR-BDF2: 2-stage L-stable 2nd-order step (Trap over gamma*dt, BDF2 over (1-gamma)*dt)
        this._outerXo.set(ctx.xo);
        this._outerS1.set(ctx.state1);
        this._outerS2.set(ctx.state2);
        this._outerS3.set(ctx.state3);
        this._outerC1.set(ctx.ccap1);

        const dt1 = gamma * dtTry;
        const dt2 = dtTry - dt1;

        s.t = this.t + dt1;
        s.dt = dt1;
        s.order = 2;
        s.method = 'trap';
        setIntegrationCoeffs(ctx, 'trap', 2, dt1, this.dtPrev1, 0);

        const nr1 = solveNewton(ctx, { maxIters: Math.min(50, opts.itl), warnings: this.warnings });
        this.newtonIters += nr1.iters || 0;
        if (!nr1.ok) {
          if (nr1.code === 'E_SINGULAR') return nr1;
          ctx.x.set(this._outerXo);
          ctx.xo.set(this._outerXo);
          ctx.state0.set(this._outerS1);
          ctx.state1.set(this._outerS1);
          ctx.state2.set(this._outerS2);
          ctx.state3.set(this._outerS3);
          ctx.ccap0.set(this._outerC1);
          ctx.ccap1.set(this._outerC1);
          this.rejected++;
          this.dt = dtTry * 0.25;
          if (this.dt < dtMin) {
            const worst = findWorstResiduals(ctx);
            return makeTimestepError({ t: this.t, dt: this.dt, elements: worst.elements });
          }
          continue;
        }

        // Advance midpoint state for BDF2 substep (preserve q_{n-1} in state3)
        ctx.xo.set(ctx.x);
        ctx.state3.set(ctx.state2);
        ctx.state2.set(ctx.state1);
        ctx.state1.set(ctx.state0);
        ctx.ccap1.set(ctx.ccap0);

        s.t = this.t + dtTry;
        s.dt = dt2;
        s.order = 2;
        s.method = 'bdf2';
        setIntegrationCoeffs(ctx, 'bdf2', 2, dt2, dt1, 0);

        const nr2 = solveNewton(ctx, { maxIters: Math.min(50, opts.itl), warnings: this.warnings });
        this.newtonIters += nr2.iters || 0;
        stepIters = Math.max(nr1.iters || 0, nr2.iters || 0);

        if (!nr2.ok) {
          if (nr2.code === 'E_SINGULAR') return nr2;
          ctx.x.set(this._outerXo);
          ctx.xo.set(this._outerXo);
          ctx.state0.set(this._outerS1);
          ctx.state1.set(this._outerS1);
          ctx.state2.set(this._outerS2);
          ctx.state3.set(this._outerS3);
          ctx.ccap0.set(this._outerC1);
          ctx.ccap1.set(this._outerC1);
          this.rejected++;
          this.dt = dtTry * 0.25;
          if (this.dt < dtMin) {
            const worst = findWorstResiduals(ctx);
            return makeTimestepError({ t: this.t, dt: this.dt, elements: worst.elements });
          }
          continue;
        }

        lteRatio = estimateLTERatio(ctx, dt2, dt1, this.dtPrev1, 'bdf2', 2, this.historyCount + 1);
        if (lteRatio > 1.0 && dtTry > dtMin * 2) {
          ctx.x.set(this._outerXo);
          ctx.xo.set(this._outerXo);
          ctx.state0.set(this._outerS1);
          ctx.state1.set(this._outerS1);
          ctx.state2.set(this._outerS2);
          ctx.state3.set(this._outerS3);
          ctx.ccap0.set(this._outerC1);
          ctx.ccap1.set(this._outerC1);
          this.rejected++;
          const factor = Math.max(0.1, 0.85 * Math.pow(lteRatio, -1 / 3));
          this.dt = Math.max(dtMin, dtTry * factor);
          continue;
        }

        // Keep pre-step point in state2/dtPrev1 cleanly
        ctx.state2.set(this._outerS1);
        ctx.state3.set(this._outerS2);
      }

      // Accept step & shift state history
      this.t += dtTry;
      this.steps++;
      if (!this.useTRBDF2 || this.order === 1) {
        ctx.state3.set(ctx.state2);
        ctx.state2.set(ctx.state1);
        this.dtPrev2 = this.dtPrev1;
        this.dtPrev1 = dtTry;
      } else {
        this.dtPrev2 = this.dtPrev1;
        this.dtPrev1 = dtTry;
      }
      ctx.state1.set(ctx.state0);
      ctx.ccap1.set(ctx.ccap0);
      ctx.xo.set(ctx.x);
      this.historyCount++;

      for (let i = 0; i < elements.length; i++) {
        if (elemDevices[i].accept) elemDevices[i].accept(elements[i], s);
      }

      if (onPoint) onPoint(this.t);

        if (hittingBp) {
        this._peekBreakpoint(); // advance pointer past hit breakpoint
        this.order = 1;
        this.historyCount = 1;
        this.dt = Math.max(dtMin, Math.min(this.dt, this.tmax * 0.25, this.tstep * 0.25));
      } else if (clampedToEnd && dtTry < 0.9 * this.dt && stepIters <= 25) {
        this.order = this.method === 'be' ? 1 : 2;
        // Preserve current adaptive dt when final step was simply trimmed to reach tTarget
      } else {
        this.order = this.method === 'be' ? 1 : 2;
        let nextDt;
        if (lteRatio <= 0) {
          nextDt = this.dt * 2.0;
        } else {
          const exp = -1 / (this.order + 1);
          const growth = Math.min(2.0, 0.9 * Math.pow(lteRatio, exp));
          nextDt = growth > 1.0 && growth < 1.1 ? this.dt : this.dt * growth;
        }
        if (stepIters > 25) nextDt = Math.min(nextDt, dtTry * 0.5);
        this.dt = Math.max(dtMin, Math.min(this.tmax, nextDt));
      }
    }

    if (this.t < tTarget - 1e-11 * Math.max(1, Math.abs(tTarget))) {
      const worst = findWorstResiduals(ctx);
      return makeTimestepError({ t: this.t, dt: this.dt, elements: worst.elements });
    }
    return { ok: true, t: this.t };
  }
}

/**
 * Runs batch transient analysis (CONTRACT §8.1).
 */
export function runTran(ctx, { tstop, tstep, tmax, uic = false, method = 'trap', trapDamping, includePinI = false } = {}) {
  if (!(tstop > 0) || !(tstep > 0)) {
    return makeInvalidArgError(
      'Transient analysis requires tstop > 0 and tstep > 0.',
      'يتطلّب التحليل العابر أن يكون tstop > 0 و tstep > 0.'
    );
  }
  if (method !== 'trap' && method !== 'bdf2' && method !== 'be') {
    return makeInvalidArgError(
      `Unsupported integration method "${method}". Use 'trap', 'bdf2', or 'be'.`,
      `طريقة التكامل غير مدعومة "${method}". استخدم 'trap' أو 'bdf2' أو 'be'.`
    );
  }

  const effTmax = tmax ?? Math.min(tstep, tstop / 50);
  const tStartWall = performance.now();
  const stepper = new TransientStepper(ctx, {
    tstep,
    tmax: effTmax,
    uic,
    method,
    trapDamping
  });

  const initRes = stepper.init();
  if (!initRes.ok) return initRes;

  const estCap = Math.min(100000, Math.max(128, Math.ceil(tstop / Math.min(tstep, effTmax)) + 32));
  let cap = estCap;
  let len = 0;

  const nNodes = ctx.nodeOrder.length;
  const nElems = ctx.elemOrder.length;
  let tBuf = new Float64Array(cap);
  let vBufs = Array.from({ length: nNodes }, () => new Float64Array(cap));
  let iBufs = Array.from({ length: nElems }, () => new Float64Array(cap));
  const pinIBufs = includePinI
    ? ctx.elements.map((e) => Array.from({ length: e.nodes.length }, () => new Float64Array(cap)))
    : null;
  const probesOut = includePinI ? new Array(nElems) : undefined;
  const tempI = new Float64Array(nElems);

  const grow = () => {
    const nextCap = cap * 2;
    const nt = new Float64Array(nextCap);
    nt.set(tBuf);
    tBuf = nt;
    for (let j = 0; j < nNodes; j++) {
      const nv = new Float64Array(nextCap);
      nv.set(vBufs[j]);
      vBufs[j] = nv;
    }
    for (let j = 0; j < nElems; j++) {
      const ni = new Float64Array(nextCap);
      ni.set(iBufs[j]);
      iBufs[j] = ni;
    }
    if (pinIBufs) {
      for (let j = 0; j < nElems; j++) {
        const bufs = pinIBufs[j];
        for (let p = 0; p < bufs.length; p++) {
          const np = new Float64Array(nextCap);
          np.set(bufs[p]);
          bufs[p] = np;
        }
      }
    }
    cap = nextCap;
  };

  const recordPoint = (tVal) => {
    if (len >= cap) grow();
    tBuf[len] = tVal;
    for (let j = 0; j < nNodes; j++) {
      const row = ctx.nodeOrderIdxToMna[j];
      vBufs[j][len] = row < 0 ? 0 : ctx.x[row];
    }
    evaluateProbes(ctx, { iArr: tempI, probesOut });
    for (let j = 0; j < nElems; j++) {
      iBufs[j][len] = tempI[j];
      if (pinIBufs) {
        const pi = probesOut[j]?.i;
        const bufs = pinIBufs[j];
        for (let p = 0; p < bufs.length; p++) {
          bufs[p][len] = pi && p < pi.length ? pi[p] : 0;
        }
      }
    }
    len++;
  };

  recordPoint(0);
  const advRes = stepper.advanceTo(tstop, recordPoint);
  if (!advRes.ok) return advRes;

  const tOut = tBuf.subarray(0, len);
  const vOut = {};
  for (let j = 0; j < nNodes; j++) {
    vOut[ctx.nodeOrder[j]] = vBufs[j].subarray(0, len);
  }
  const iOut = {};
  for (let j = 0; j < nElems; j++) {
    iOut[ctx.elemOrder[j]] = iBufs[j].subarray(0, len);
  }
  let pinIOut;
  if (pinIBufs) {
    pinIOut = {};
    for (let j = 0; j < nElems; j++) {
      pinIOut[ctx.elemOrder[j]] = pinIBufs[j].map((b) => b.subarray(0, len));
    }
  }

  const elapsedMs = performance.now() - tStartWall;
  return {
    ok: true,
    t: tOut,
    v: vOut,
    i: iOut,
    ...(pinIOut ? { pinI: pinIOut } : {}),
    stats: {
      steps: stepper.steps,
      rejected: stepper.rejected,
      iters: stepper.newtonIters,
      method,
      elapsedMs,
      msPerStep: stepper.steps > 0 ? elapsedMs / stepper.steps : elapsedMs,
      warnings: stepper.warnings
    }
  };
}

/**
 * Creates a realtime interactive transient simulation controller (CONTRACT §8.1).
 */
export function createRealtime(
  ctx,
  { tmax = 1e-4, method = 'trap', uic = false, trapDamping, initialState = null } = {}
) {
  const stepper = new TransientStepper(ctx, {
    tstep: tmax,
    tmax,
    uic,
    method,
    trapDamping
  });
  if (initialState && typeof initialState === 'object' && initialState.v) {
    const tSaved = Number(initialState.t) || 0;
    ctx.x.fill(0);
    for (let i = 0; i < ctx.nodeOrder.length; i++) {
      const name = ctx.nodeOrder[i];
      const row = ctx.nodeOrderIdxToMna[i];
      if (row >= 0 && Number.isFinite(initialState.v[name])) {
        ctx.x[row] = initialState.v[name];
      }
    }
    // Seed reactive states at initialState.v, then take a tiny 1e-12 s BE settle so branch currents match KCL/KVL
    ctx.s.mode = 'dcop';
    ctx.s.t = tSaved;
    ctx.s.dt = 0;
    ctx.s.first = true;
    ctx.integ.kind = 'dc';
    for (let i = 0; i < ctx.elements.length; i++) {
      ctx.elemDevices[i].load(ctx.elements[i], ctx.s);
    }
    ctx.xo.set(ctx.x);
    ctx.state1.set(ctx.state0);
    ctx.state2.set(ctx.state0);
    ctx.state3.set(ctx.state0);
    ctx.ccap1.set(ctx.ccap0);
    stepper.t = tSaved;
    stepper.dt = Math.min(tmax, 1e-5);
    stepper.order = 1;
    stepper.advanceTo(tSaved + 1e-12);
    stepper.t = tSaved;
    stepper.order = 1;
    stepper.historyCount = 1;
  } else {
    stepper.init();
  }

  const nodeOrder = [...ctx.nodeOrder];
  const elemOrder = [...ctx.elemOrder];
  const pinOrder = ctx.pinOrder.map(([id, p]) => [id, p]);
  const nNodes = nodeOrder.length;
  const nElems = elemOrder.length;
  const nPins = pinOrder.length;

  let lastProbes = new Array(nElems);

  return {
    nodeOrder,
    elemOrder,
    pinOrder,

    advance(dtSim) {
      if (stepper.initError) return stepper.initError;
      if (!(dtSim > 0)) return { t: stepper.t, ok: true };
      const res = stepper.advanceTo(stepper.t + dtSim);
      if (!res.ok) return res;
      return { t: stepper.t, ok: true };
    },

    state() {
      const v = new Float64Array(nNodes);
      const i = new Float64Array(nElems);
      const p = new Float64Array(nElems);
      const pinI = new Float64Array(nPins);

      copyNodeVoltagesToArray(ctx, v);
      evaluateProbes(ctx, {
        iArr: i,
        pArr: p,
        pinIArr: pinI,
        probesOut: lastProbes
      });

      return { t: stepper.t, v, i, p, pinI };
    },

    probe(elemId) {
      const el = ctx.elemById.get(elemId);
      if (!el) return null;
      const dev = ctx.elemDevices[el._index];
      if (!dev.probe) return { i: new Array(el.nodes.length).fill(0), p: 0 };
      return dev.probe(el, ctx.s);
    },

    setParam(elemId, key, value) {
      const el = ctx.elemById.get(elemId);
      if (!el) return false;
      el.params[key] = value;
      const dev = ctx.elemDevices[el._index];
      if (dev.set) dev.set(el, key, value);
      stepper.onParamChange();
      return true;
    },

    reset() {
      return stepper.init();
    }
  };
}

/**
 * Runs DC OP and extracts the public CONTRACT §8.1 result shape.
 */
export function runOP(ctx, { includePinI = false } = {}) {
  const warnings = [];
  const res = solveDCOP(ctx, { warnings });
  if (!res.ok) return res;

  const v = extractNodeVoltagesObject(ctx);
  const i = {};
  const p = {};
  const probesOut = includePinI ? new Array(ctx.elements.length) : undefined;
  evaluateProbes(ctx, { iObj: i, pObj: p, probesOut });
  let pinI;
  if (includePinI) {
    pinI = {};
    for (let idx = 0; idx < ctx.elemOrder.length; idx++) {
      pinI[ctx.elemOrder[idx]] = probesOut[idx]?.i ? [...probesOut[idx].i] : [];
    }
  }
  return {
    ok: true,
    v,
    i,
    p,
    ...(pinI ? { pinI } : {}),
    iters: res.iters,
    method: res.method,
    warnings
  };
}
