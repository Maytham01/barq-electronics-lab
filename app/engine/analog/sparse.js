/**
 * Real sparse and dense LU linear solver with Markowitz pivoting and symbolic reuse.
 * Pure ES module (no DOM), zero external dependencies.
 */

export { ComplexSparseMatrix } from './sparse-complex.js';

const DEFAULT_DENSE_THRESHOLD = 16;
const DEFAULT_PIVOT_REL_TOL = 1e-2;
const DEFAULT_PIVOT_ABS_MIN = 1e-30;

/**
 * Real linear system solver A * x = b supporting dynamic MNA stamping,
 * automatic dense fallback for small systems, and Markowitz sparse LU
 * with symbolic factorization reuse for larger systems.
 */
export class SparseMatrix {
  /**
   * @param {number} n Dimension of square matrix A (n x n).
   * @param {object} [options]
   * @param {number} [options.denseThreshold=16] Use dense LU when n <= denseThreshold.
   * @param {number} [options.pivotRelTol=1e-2] Markowitz threshold pivoting factor in (0, 1].
   * @param {number} [options.pivotAbsMin=1e-30] Minimum pivot magnitude before singularity/refactor.
   * @param {boolean} [options.iterativeRefine=true] Enable iterative refinement when residual is large.
   */
  constructor(n, options = {}) {
    this.n = n | 0;
    this.denseThreshold = options.denseThreshold ?? DEFAULT_DENSE_THRESHOLD;
    this.pivotRelTol = options.pivotRelTol ?? DEFAULT_PIVOT_REL_TOL;
    this.pivotAbsMin = options.pivotAbsMin ?? DEFAULT_PIVOT_ABS_MIN;
    this.iterativeRefine = options.iterativeRefine ?? true;

    this.isDense = this.n <= this.denseThreshold;

    // Instrumentation / diagnostic counters
    this.symbolicCount = 0;
    this.numericCount = 0;
    this.lastError = null;

    if (this.isDense) {
      const nn = this.n * this.n;
      this.denseA = new Float64Array(nn);
      this.denseLU = new Float64Array(nn);
      this.densePiv = new Int32Array(this.n);
      this._refineRes = new Float64Array(this.n);
      this._refineDx = new Float64Array(this.n);
      this._factored = false;
    } else {
      // Dynamic builder per row until pattern is compiled into CSR
      this._dynCols = Array.from({ length: this.n }, () => []);
      this._dynVals = Array.from({ length: this.n }, () => []);
      this._patternDirty = true;
      this._hasCompiledA = false;

      // Compiled A in CSR
      this.aRowPtr = null;
      this.aColIdx = null;
      this.aVal = null;

      // Symbolic / numeric LU in permuted CSR (L + D + U per row)
      this.P = new Int32Array(this.n);
      this.Q = new Int32Array(this.n);
      this.invP = new Int32Array(this.n);
      this.invQ = new Int32Array(this.n);
      this.luRowPtr = null;
      this.luColIdx = null;
      this.luDiagPos = new Int32Array(this.n);
      this.luVal = null;
      this.stampTarget = null;

      this._work = new Float64Array(this.n);
      this._rhsPerm = new Float64Array(this.n);
      this._refineRes = new Float64Array(this.n);
      this._refineDx = new Float64Array(this.n);
      this._factored = false;
    }
  }

  /**
   * Zeroes matrix entries while keeping the compiled sparsity pattern and symbolic LU.
   */
  zero() {
    this.lastError = null;
    this._factored = false;
    if (this.isDense) {
      this.denseA.fill(0);
      return;
    }
    if (this._hasCompiledA && !this._patternDirty) {
      this.aVal.fill(0);
    } else {
      for (let i = 0; i < this.n; i++) {
        this._dynVals[i].fill(0);
      }
    }
  }

  /**
   * Adds `val` to entry A[i, j]. Negative indices (ground = -1) are ignored.
   * @param {number} i Row index (-1 ignored).
   * @param {number} j Column index (-1 ignored).
   * @param {number} val Real value to accumulate.
   */
  add(i, j, val) {
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return;
    if (this.isDense) {
      this.denseA[i * this.n + j] += val;
      return;
    }

    if (this._hasCompiledA && !this._patternDirty) {
      const start = this.aRowPtr[i];
      const end = this.aRowPtr[i + 1];
      const cols = this.aColIdx;
      // Linear scan for short rows, binary search if longer
      if (end - start <= 12) {
        for (let p = start; p < end; p++) {
          if (cols[p] === j) {
            this.aVal[p] += val;
            return;
          }
        }
      } else {
        let lo = start;
        let hi = end - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >>> 1;
          const c = cols[mid];
          if (c === j) {
            this.aVal[mid] += val;
            return;
          }
          if (c < j) lo = mid + 1;
          else hi = mid - 1;
        }
      }
      // Entry (i, j) was not in the compiled pattern — expand dynamically
      if (val === 0) return;
      this._decompileToDynamic();
    }

    const rCols = this._dynCols[i];
    const rVals = this._dynVals[i];
    for (let k = 0; k < rCols.length; k++) {
      if (rCols[k] === j) {
        rVals[k] += val;
        return;
      }
    }
    rCols.push(j);
    rVals.push(val);
    this._patternDirty = true;
  }

  /**
   * Computes y = A * x.
   * @param {Float64Array} x
   * @param {Float64Array} [y]
   * @returns {Float64Array}
   */
  matvec(x, y = new Float64Array(this.n)) {
    const n = this.n;
    if (this.isDense) {
      const A = this.denseA;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const row = i * n;
        for (let j = 0; j < n; j++) {
          sum += A[row + j] * x[j];
        }
        y[i] = sum;
      }
      return y;
    }
    if (this._hasCompiledA && !this._patternDirty) {
      const rowPtr = this.aRowPtr;
      const colIdx = this.aColIdx;
      const aVal = this.aVal;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const end = rowPtr[i + 1];
        for (let p = rowPtr[i]; p < end; p++) {
          sum += aVal[p] * x[colIdx[p]];
        }
        y[i] = sum;
      }
    } else {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const cols = this._dynCols[i];
        const vals = this._dynVals[i];
        for (let k = 0; k < cols.length; k++) {
          sum += vals[k] * x[cols[k]];
        }
        y[i] = sum;
      }
    }
    return y;
  }

  /**
   * Computes row-wise sum of |A[i, j] * x[j]| for convergence residual scaling.
   * @param {Float64Array} x
   * @param {Float64Array} out
   */
  rowAbsFlux(x, out) {
    const n = this.n;
    if (this.isDense) {
      const A = this.denseA;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const row = i * n;
        for (let j = 0; j < n; j++) {
          sum += Math.abs(A[row + j] * x[j]);
        }
        out[i] = sum;
      }
      return out;
    }
    if (this._hasCompiledA && !this._patternDirty) {
      const rowPtr = this.aRowPtr;
      const colIdx = this.aColIdx;
      const aVal = this.aVal;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const end = rowPtr[i + 1];
        for (let p = rowPtr[i]; p < end; p++) {
          sum += Math.abs(aVal[p] * x[colIdx[p]]);
        }
        out[i] = sum;
      }
    } else {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const cols = this._dynCols[i];
        const vals = this._dynVals[i];
        for (let k = 0; k < cols.length; k++) {
          sum += Math.abs(vals[k] * x[cols[k]]);
        }
        out[i] = sum;
      }
    }
    return out;
  }

  /**
   * Factors A into LU (dense partial-pivoted LU or Markowitz sparse LU with symbolic reuse).
   * @returns {{ ok: boolean, singularRows?: number[], singularCols?: number[], step?: number }}
   */
  factor() {
    this.lastError = null;
    if (this.n === 0) {
      this._factored = true;
      return { ok: true };
    }
    if (this.isDense) {
      return this._factorDense();
    }
    if (this._patternDirty || !this._hasCompiledA) {
      if (this._patternDirty) this._compileDynamicA();
      return this._symbolicAndFactor();
    }
    const res = this._numericFactor();
    if (res.ok) return res;
    if (res.needsRepivot) {
      return this._symbolicAndFactor();
    }
    this.lastError = res;
    return res;
  }

  /**
   * Solves A * x = b using the current LU factorization.
   * @param {Float64Array} b Right-hand side vector (length n).
   * @param {Float64Array} [x] Output solution vector (length n).
   * @returns {boolean} True if solve succeeded and produced finite values.
   */
  solve(b, x = new Float64Array(this.n)) {
    if (this.n === 0) return true;
    if (!this._factored) return false;

    if (this.isDense) {
      this._solveDenseRaw(b, x);
    } else {
      this._solveSparseRaw(b, x);
    }

    for (let i = 0; i < this.n; i++) {
      if (!Number.isFinite(x[i])) return false;
    }

    if (this.iterativeRefine) {
      this._refine(b, x);
    }
    return true;
  }

  _refine(b, x) {
    const n = this.n;
    const res = this._refineRes;
    const dx = this._refineDx;
    let bNorm = 0;
    for (let i = 0; i < n; i++) {
      const ab = Math.abs(b[i]);
      if (ab > bNorm) bNorm = ab;
    }
    for (let pass = 0; pass < 2; pass++) {
      this.matvec(x, res);
      let maxRes = 0;
      for (let i = 0; i < n; i++) {
        const r = b[i] - res[i];
        res[i] = r;
        const ar = Math.abs(r);
        if (ar > maxRes) maxRes = ar;
      }
      if (maxRes <= 1e-13 * Math.max(1, bNorm)) break;
      if (this.isDense) this._solveDenseRaw(res, dx);
      else this._solveSparseRaw(res, dx);

      let maxDx = 0;
      let maxX = 0;
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(dx[i])) return;
        const adx = Math.abs(dx[i]);
        if (adx > maxDx) maxDx = adx;
        const ax = Math.abs(x[i]);
        if (ax > maxX) maxX = ax;
      }
      for (let i = 0; i < n; i++) x[i] += dx[i];
      if (maxDx <= 1e-14 * Math.max(1e-12, maxX)) break;
    }
  }

  _factorDense() {
    const n = this.n;
    const LU = this.denseLU;
    const piv = this.densePiv;
    const rowPerm = new Int32Array(n);
    for (let i = 0; i < n; i++) rowPerm[i] = i;
    LU.set(this.denseA);
    this.numericCount++;

    for (let k = 0; k < n; k++) {
      let maxVal = 0;
      let maxRow = k;
      for (let i = k; i < n; i++) {
        const v = Math.abs(LU[i * n + k]);
        if (v > maxVal) {
          maxVal = v;
          maxRow = i;
        }
      }
      if (!(maxVal > this.pivotAbsMin)) {
        const singularRows = [];
        const singularCols = [];
        for (let r = k; r < n; r++) singularRows.push(rowPerm[r]);
        for (let c = k; c < n; c++) singularCols.push(c);
        const err = { ok: false, step: k, singularRows, singularCols };
        this.lastError = err;
        this._factored = false;
        return err;
      }
      piv[k] = maxRow;
      if (maxRow !== k) {
        const tmpR = rowPerm[k];
        rowPerm[k] = rowPerm[maxRow];
        rowPerm[maxRow] = tmpR;
        const rowK = k * n;
        const rowM = maxRow * n;
        for (let j = 0; j < n; j++) {
          const tmp = LU[rowK + j];
          LU[rowK + j] = LU[rowM + j];
          LU[rowM + j] = tmp;
        }
      }
      const rowK = k * n;
      const diag = LU[rowK + k];
      for (let i = k + 1; i < n; i++) {
        const rowI = i * n;
        const mult = LU[rowI + k] / diag;
        LU[rowI + k] = mult;
        if (mult !== 0) {
          for (let j = k + 1; j < n; j++) {
            LU[rowI + j] -= mult * LU[rowK + j];
          }
        }
      }
    }
    this._factored = true;
    return { ok: true };
  }

  _solveDenseRaw(b, x) {
    const n = this.n;
    const LU = this.denseLU;
    const piv = this.densePiv;
    for (let i = 0; i < n; i++) x[i] = b[i];
    // Apply all row permutations first (P * A = L * U)
    for (let k = 0; k < n; k++) {
      const p = piv[k];
      if (p !== k) {
        const tmp = x[k];
        x[k] = x[p];
        x[p] = tmp;
      }
    }
    for (let k = 0; k < n; k++) {
      const xk = x[k];
      for (let i = k + 1; i < n; i++) {
        x[i] -= LU[i * n + k] * xk;
      }
    }
    for (let k = n - 1; k >= 0; k--) {
      let sum = x[k];
      const rowK = k * n;
      for (let j = k + 1; j < n; j++) {
        sum -= LU[rowK + j] * x[j];
      }
      x[k] = sum / LU[rowK + k];
    }
  }

  _decompileToDynamic() {
    const n = this.n;
    const rowPtr = this.aRowPtr;
    const colIdx = this.aColIdx;
    const aVal = this.aVal;
    for (let i = 0; i < n; i++) {
      const cols = [];
      const vals = [];
      for (let p = rowPtr[i]; p < rowPtr[i + 1]; p++) {
        cols.push(colIdx[p]);
        vals.push(aVal[p]);
      }
      this._dynCols[i] = cols;
      this._dynVals[i] = vals;
    }
    this._hasCompiledA = false;
    this._patternDirty = true;
  }

  _compileDynamicA() {
    const n = this.n;
    const rowPtr = new Int32Array(n + 1);
    let total = 0;
    for (let i = 0; i < n; i++) {
      rowPtr[i] = total;
      total += this._dynCols[i].length;
    }
    rowPtr[n] = total;

    const colIdx = new Int32Array(total);
    const aVal = new Float64Array(total);
    const order = [];
    for (let i = 0; i < n; i++) {
      const cols = this._dynCols[i];
      const vals = this._dynVals[i];
      const len = cols.length;
      order.length = len;
      for (let k = 0; k < len; k++) order[k] = k;
      if (len > 1) order.sort((a, b) => cols[a] - cols[b]);
      const base = rowPtr[i];
      for (let k = 0; k < len; k++) {
        const idx = order[k];
        colIdx[base + k] = cols[idx];
        aVal[base + k] = vals[idx];
      }
    }

    this.aRowPtr = rowPtr;
    this.aColIdx = colIdx;
    this.aVal = aVal;
    this._hasCompiledA = true;
    this._patternDirty = false;
  }

  _symbolicAndFactor() {
    const n = this.n;
    this.symbolicCount++;
    this.numericCount++;

    // Build mutable row/column structures from compiled CSR of A
    const rCols = Array.from({ length: n }, () => []);
    const rVals = Array.from({ length: n }, () => []);
    const cRows = Array.from({ length: n }, () => []);

    const rowPtr = this.aRowPtr;
    const colIdx = this.aColIdx;
    const aVal = this.aVal;

    for (let r = 0; r < n; r++) {
      const start = rowPtr[r];
      const end = rowPtr[r + 1];
      const rc = rCols[r];
      const rv = rVals[r];
      for (let p = start; p < end; p++) {
        const c = colIdx[p];
        rc.push(c);
        rv.push(aVal[p]);
        cRows[c].push(r);
      }
    }

    const rowActive = new Uint8Array(n);
    const colActive = new Uint8Array(n);
    rowActive.fill(1);
    colActive.fill(1);

    const activeRowList = new Int32Array(n);
    for (let i = 0; i < n; i++) activeRowList[i] = i;
    let activeCount = n;

    const lEntries = Array.from({ length: n }, () => []);
    const uEntries = Array.from({ length: n }, () => []);
    const uDiag = new Float64Array(n);

    const P = this.P;
    const Q = this.Q;
    const invP = this.invP;
    const invQ = this.invQ;
    const relTol = this.pivotRelTol;
    const absMin = this.pivotAbsMin;

    // Right-looking Markowitz elimination
    for (let step = 0; step < n; step++) {
      // Sort activeRowList by current row degree for fast early-exit Markowitz search
      // (fast insertion/native sort on slice when needed)
      const activeSlice = activeRowList.subarray(0, activeCount);
      activeSlice.sort((a, b) => rCols[a].length - rCols[b].length);

      // Compute minimum active col degree for lower-bound pruning
      let minColDeg = n + 1;
      for (let i = 0; i < activeCount; i++) {
        const rc = rCols[activeSlice[i]];
        for (let m = 0; m < rc.length; m++) {
          const d = cRows[rc[m]].length;
          if (d < minColDeg) minColDeg = d;
        }
        if (minColDeg <= 1) break;
      }

      let bestR = -1;
      let bestC = -1;
      let bestScore = Infinity;
      let bestRel = -1;
      let bestDiagBonus = -1;

      for (let idx = 0; idx < activeCount; idx++) {
        const r = activeSlice[idx];
        const rc = rCols[r];
        const rv = rVals[r];
        const rDeg = rc.length;
        if (rDeg === 0) continue;

        if ((rDeg - 1) * (minColDeg - 1) > bestScore) break;

        let rowMax = 0;
        for (let m = 0; m < rDeg; m++) {
          const av = Math.abs(rv[m]);
          if (av > rowMax) rowMax = av;
        }
        if (!(rowMax > absMin)) continue;

        const thresh = relTol * rowMax;
        for (let m = 0; m < rDeg; m++) {
          const av = Math.abs(rv[m]);
          if (av < thresh || !(av > absMin)) continue;
          const c = rc[m];
          const cDeg = cRows[c].length;
          const score = (rDeg - 1) * (cDeg - 1);
          const diagBonus = r === c ? 1 : 0;
          const rel = av / rowMax;
          if (
            score < bestScore ||
            (score === bestScore && (diagBonus > bestDiagBonus || (diagBonus === bestDiagBonus && rel > bestRel)))
          ) {
            bestScore = score;
            bestR = r;
            bestC = c;
            bestRel = rel;
            bestDiagBonus = diagBonus;
          }
        }
        if (bestScore === 0 && bestDiagBonus === 1) break;
      }

      if (bestR === -1) {
        const singularRows = [];
        const singularCols = [];
        for (let r = 0; r < n; r++) if (rowActive[r]) singularRows.push(r);
        for (let c = 0; c < n; c++) if (colActive[c]) singularCols.push(c);
        const err = { ok: false, step, singularRows, singularCols };
        this.lastError = err;
        this._factored = false;
        return err;
      }

      P[step] = bestR;
      Q[step] = bestC;
      invP[bestR] = step;
      invQ[bestC] = step;
      rowActive[bestR] = 0;
      colActive[bestC] = 0;

      // Remove bestR from activeRowList
      for (let i = 0; i < activeCount; i++) {
        if (activeRowList[i] === bestR) {
          activeRowList[i] = activeRowList[activeCount - 1];
          activeCount--;
          break;
        }
      }

      // Extract pivot row entries (excluding bestC) and remove bestR from column lists
      const pCols = rCols[bestR];
      const pVals = rVals[bestR];
      let piv = 0;
      const uRow = uEntries[step];
      for (let m = 0; m < pCols.length; m++) {
        const c = pCols[m];
        // Remove bestR from cRows[c]
        const cr = cRows[c];
        const pos = cr.indexOf(bestR);
        if (pos !== -1) {
          cr[pos] = cr[cr.length - 1];
          cr.pop();
        }
        if (c === bestC) {
          piv = pVals[m];
        } else {
          uRow.push({ col: c, val: pVals[m] });
        }
      }
      uDiag[step] = piv;
      rCols[bestR] = [];
      rVals[bestR] = [];

      // Eliminate column bestC from all remaining active rows in cRows[bestC]
      const elimRows = cRows[bestC];
      for (let i = 0; i < elimRows.length; i++) {
        const r = elimRows[i];
        if (!rowActive[r]) continue;

        const rc = rCols[r];
        const rv = rVals[r];
        const pcIdx = rc.indexOf(bestC);
        if (pcIdx === -1) continue;

        const valRpc = rv[pcIdx];
        // Remove bestC from row r
        rc[pcIdx] = rc[rc.length - 1];
        rc.pop();
        rv[pcIdx] = rv[rv.length - 1];
        rv.pop();

        const mult = valRpc / piv;
        lEntries[r].push({ step, mult });

        // Update row r with all structural entries of pivot row (to preserve fill-in pattern)
        for (let m = 0; m < uRow.length; m++) {
          const uc = uRow[m].col;
          const uv = uRow[m].val;
          const existing = rc.indexOf(uc);
          if (existing !== -1) {
            rv[existing] -= mult * uv;
          } else {
            rc.push(uc);
            rv.push(-mult * uv);
            cRows[uc].push(r);
          }
        }
      }
      cRows[bestC] = [];
    }

    // Build static permuted CSR (L + D + U)
    const luRowPtr = new Int32Array(n + 1);
    const luDiagPos = this.luDiagPos;
    let totalLU = 0;
    for (let k = 0; k < n; k++) {
      luRowPtr[k] = totalLU;
      const origR = P[k];
      totalLU += lEntries[origR].length + 1 + uEntries[k].length;
    }
    luRowPtr[n] = totalLU;

    const luColIdx = new Int32Array(totalLU);
    const luVal = new Float64Array(totalLU);

    for (let k = 0; k < n; k++) {
      const origR = P[k];
      const lList = lEntries[origR];
      const uList = uEntries[k];
      if (lList.length > 1) lList.sort((a, b) => a.step - b.step);
      for (let m = 0; m < uList.length; m++) uList[m].col = invQ[uList[m].col];
      if (uList.length > 1) uList.sort((a, b) => a.col - b.col);

      let ptr = luRowPtr[k];
      for (let m = 0; m < lList.length; m++) {
        luColIdx[ptr] = lList[m].step;
        luVal[ptr] = lList[m].mult;
        ptr++;
      }
      luDiagPos[k] = ptr;
      luColIdx[ptr] = k;
      luVal[ptr] = uDiag[k];
      ptr++;
      for (let m = 0; m < uList.length; m++) {
        luColIdx[ptr] = uList[m].col;
        luVal[ptr] = uList[m].val;
        ptr++;
      }
    }

    this.luRowPtr = luRowPtr;
    this.luColIdx = luColIdx;
    this.luVal = luVal;

    // Precompute A -> permuted LU scatter indices for zero-search numeric refactors
    const nnzA = colIdx.length;
    const stampTarget = new Int32Array(nnzA);
    for (let origR = 0; origR < n; origR++) {
      const k = invP[origR];
      const lStart = luRowPtr[k];
      const lEnd = luRowPtr[k + 1] - 1;
      const aStart = rowPtr[origR];
      const aEnd = rowPtr[origR + 1];
      for (let s = aStart; s < aEnd; s++) {
        const targetCol = invQ[colIdx[s]];
        let lo = lStart;
        let hi = lEnd;
        let found = -1;
        while (lo <= hi) {
          const mid = (lo + hi) >>> 1;
          const mc = luColIdx[mid];
          if (mc === targetCol) {
            found = mid;
            break;
          }
          if (mc < targetCol) lo = mid + 1;
          else hi = mid - 1;
        }
        stampTarget[s] = found;
      }
    }
    this.stampTarget = stampTarget;
    this._factored = true;
    return { ok: true };
  }

  _numericFactor() {
    const n = this.n;
    const luRowPtr = this.luRowPtr;
    const luColIdx = this.luColIdx;
    const luDiagPos = this.luDiagPos;
    const luVal = this.luVal;
    const aVal = this.aVal;
    const stampTarget = this.stampTarget;
    const w = this._work;
    const absMin = this.pivotAbsMin;
    const nnzA = aVal.length;

    this.numericCount++;
    luVal.fill(0);
    for (let s = 0; s < nnzA; s++) {
      luVal[stampTarget[s]] += aVal[s];
    }

    for (let k = 0; k < n; k++) {
      const rStart = luRowPtr[k];
      const rEnd = luRowPtr[k + 1];
      const dPos = luDiagPos[k];

      let rowMax = 0;
      for (let p = rStart; p < rEnd; p++) {
        const v = luVal[p];
        w[luColIdx[p]] = v;
        const av = Math.abs(v);
        if (av > rowMax) rowMax = av;
      }

      // Left-looking elimination of columns j < k in increasing column order
      for (let p = rStart; p < dPos; p++) {
        const j = luColIdx[p];
        const diagJ = luVal[luDiagPos[j]];
        const mult = w[j] / diagJ;
        w[j] = mult;
        if (mult !== 0) {
          const jEnd = luRowPtr[j + 1];
          for (let q = luDiagPos[j] + 1; q < jEnd; q++) {
            w[luColIdx[q]] -= mult * luVal[q];
          }
          const am = Math.abs(mult);
          if (am > rowMax) rowMax = am;
        }
      }

      const diagK = w[k];
      const absDiag = Math.abs(diagK);
      if (!Number.isFinite(diagK) || !(absDiag > absMin) || (rowMax > 0 && absDiag < 1e-13 * rowMax)) {
        // Clean up w before triggering Markowitz re-pivot
        for (let p = rStart; p < rEnd; p++) w[luColIdx[p]] = 0;
        this._factored = false;
        return { ok: false, needsRepivot: true, step: k };
      }

      // Gather row k back and clear workspace w
      for (let p = rStart; p < rEnd; p++) {
        const c = luColIdx[p];
        luVal[p] = w[c];
        w[c] = 0;
      }
    }

    this._factored = true;
    return { ok: true };
  }

  _solveSparseRaw(b, x) {
    const n = this.n;
    const P = this.P;
    const Q = this.Q;
    const luRowPtr = this.luRowPtr;
    const luColIdx = this.luColIdx;
    const luDiagPos = this.luDiagPos;
    const luVal = this.luVal;
    const y = this._rhsPerm;

    for (let k = 0; k < n; k++) {
      y[k] = b[P[k]];
    }

    // Forward substitution: L * z = y (unit diagonal)
    for (let k = 0; k < n; k++) {
      let sum = y[k];
      const rStart = luRowPtr[k];
      const dPos = luDiagPos[k];
      for (let p = rStart; p < dPos; p++) {
        sum -= luVal[p] * y[luColIdx[p]];
      }
      y[k] = sum;
    }

    // Backward substitution: U * u = z
    for (let k = n - 1; k >= 0; k--) {
      let sum = y[k];
      const dPos = luDiagPos[k];
      const rEnd = luRowPtr[k + 1];
      for (let p = dPos + 1; p < rEnd; p++) {
        sum -= luVal[p] * y[luColIdx[p]];
      }
      y[k] = sum / luVal[dPos];
    }

    for (let k = 0; k < n; k++) {
      x[Q[k]] = y[k];
    }
  }
}
