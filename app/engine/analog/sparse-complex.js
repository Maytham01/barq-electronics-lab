/**
 * Complex sparse and dense LU linear solver with Markowitz pivoting and symbolic reuse.
 * Uses split real/imaginary Float64Arrays and Smith's complex division (overflow-safe).
 * Pure ES module (no DOM), zero external dependencies.
 */

const DEFAULT_DENSE_THRESHOLD = 16;
const DEFAULT_PIVOT_REL_TOL = 1e-2;
const DEFAULT_PIVOT_ABS_MIN = 1e-30;

/**
 * Complex linear system solver (A_re + j*A_im) * (x_re + j*x_im) = (b_re + j*b_im).
 */
export class ComplexSparseMatrix {
  /**
   * @param {number} n Matrix dimension.
   * @param {object} [options]
   * @param {number} [options.denseThreshold=16]
   * @param {number} [options.pivotRelTol=1e-2]
   * @param {number} [options.pivotAbsMin=1e-30]
   * @param {boolean} [options.iterativeRefine=true]
   */
  constructor(n, options = {}) {
    this.n = n | 0;
    this.denseThreshold = options.denseThreshold ?? DEFAULT_DENSE_THRESHOLD;
    this.pivotRelTol = options.pivotRelTol ?? DEFAULT_PIVOT_REL_TOL;
    this.pivotAbsMin = options.pivotAbsMin ?? DEFAULT_PIVOT_ABS_MIN;
    this.iterativeRefine = options.iterativeRefine ?? true;

    this.isDense = this.n <= this.denseThreshold;
    this.symbolicCount = 0;
    this.numericCount = 0;
    this.lastError = null;
    this._factored = false;

    if (this.isDense) {
      const nn = this.n * this.n;
      this.denseRe = new Float64Array(nn);
      this.denseIm = new Float64Array(nn);
      this.luRe = new Float64Array(nn);
      this.luIm = new Float64Array(nn);
      this.densePiv = new Int32Array(this.n);
    } else {
      this._dynCols = Array.from({ length: this.n }, () => []);
      this._dynRe = Array.from({ length: this.n }, () => []);
      this._dynIm = Array.from({ length: this.n }, () => []);
      this._patternDirty = true;
      this._hasCompiledA = false;

      this.aRowPtr = null;
      this.aColIdx = null;
      this.aRe = null;
      this.aIm = null;

      this.P = new Int32Array(this.n);
      this.Q = new Int32Array(this.n);
      this.invP = new Int32Array(this.n);
      this.invQ = new Int32Array(this.n);
      this.luRowPtr = null;
      this.luColIdx = null;
      this.luDiagPos = new Int32Array(this.n);
      this.luRe = null;
      this.luIm = null;
      this.stampTarget = null;

      this._workRe = new Float64Array(this.n);
      this._workIm = new Float64Array(this.n);
      this._rhsPermRe = new Float64Array(this.n);
      this._rhsPermIm = new Float64Array(this.n);
    }

    this._resRe = new Float64Array(this.n);
    this._resIm = new Float64Array(this.n);
    this._dxRe = new Float64Array(this.n);
    this._dxIm = new Float64Array(this.n);
  }

  /**
   * Zeroes complex matrix entries while preserving symbolic LU factorization.
   */
  zero() {
    this.lastError = null;
    this._factored = false;
    if (this.isDense) {
      this.denseRe.fill(0);
      this.denseIm.fill(0);
      return;
    }
    if (this._hasCompiledA && !this._patternDirty) {
      this.aRe.fill(0);
      this.aIm.fill(0);
    } else {
      for (let i = 0; i < this.n; i++) {
        this._dynRe[i].fill(0);
        this._dynIm[i].fill(0);
      }
    }
  }

  /**
   * Adds (re + j*im) to A[i, j]. Negative indices (ground = -1) are ignored.
   * @param {number} i
   * @param {number} j
   * @param {number} re
   * @param {number} [im=0]
   */
  add(i, j, re, im = 0) {
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return;
    if (this.isDense) {
      const idx = i * this.n + j;
      this.denseRe[idx] += re;
      this.denseIm[idx] += im;
      return;
    }

    if (this._hasCompiledA && !this._patternDirty) {
      const start = this.aRowPtr[i];
      const end = this.aRowPtr[i + 1];
      const cols = this.aColIdx;
      if (end - start <= 12) {
        for (let p = start; p < end; p++) {
          if (cols[p] === j) {
            this.aRe[p] += re;
            this.aIm[p] += im;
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
            this.aRe[mid] += re;
            this.aIm[mid] += im;
            return;
          }
          if (c < j) lo = mid + 1;
          else hi = mid - 1;
        }
      }
      if (re === 0 && im === 0) return;
      this._decompileToDynamic();
    }

    const rCols = this._dynCols[i];
    const rRe = this._dynRe[i];
    const rIm = this._dynIm[i];
    for (let k = 0; k < rCols.length; k++) {
      if (rCols[k] === j) {
        rRe[k] += re;
        rIm[k] += im;
        return;
      }
    }
    rCols.push(j);
    rRe.push(re);
    rIm.push(im);
    this._patternDirty = true;
  }

  /**
   * Computes y = A * x (complex).
   * @param {Float64Array} xRe
   * @param {Float64Array} xIm
   * @param {Float64Array} yRe
   * @param {Float64Array} yIm
   */
  matvec(xRe, xIm, yRe, yIm) {
    const n = this.n;
    if (this.isDense) {
      const ARe = this.denseRe;
      const AIm = this.denseIm;
      for (let i = 0; i < n; i++) {
        let sRe = 0;
        let sIm = 0;
        const row = i * n;
        for (let j = 0; j < n; j++) {
          const ar = ARe[row + j];
          const ai = AIm[row + j];
          const xr = xRe[j];
          const xi = xIm[j];
          sRe += ar * xr - ai * xi;
          sIm += ar * xi + ai * xr;
        }
        yRe[i] = sRe;
        yIm[i] = sIm;
      }
      return;
    }

    if (this._hasCompiledA && !this._patternDirty) {
      const rowPtr = this.aRowPtr;
      const colIdx = this.aColIdx;
      const aRe = this.aRe;
      const aIm = this.aIm;
      for (let i = 0; i < n; i++) {
        let sRe = 0;
        let sIm = 0;
        const end = rowPtr[i + 1];
        for (let p = rowPtr[i]; p < end; p++) {
          const c = colIdx[p];
          const ar = aRe[p];
          const ai = aIm[p];
          const xr = xRe[c];
          const xi = xIm[c];
          sRe += ar * xr - ai * xi;
          sIm += ar * xi + ai * xr;
        }
        yRe[i] = sRe;
        yIm[i] = sIm;
      }
    } else {
      for (let i = 0; i < n; i++) {
        let sRe = 0;
        let sIm = 0;
        const cols = this._dynCols[i];
        const rRe = this._dynRe[i];
        const rIm = this._dynIm[i];
        for (let k = 0; k < cols.length; k++) {
          const c = cols[k];
          const ar = rRe[k];
          const ai = rIm[k];
          const xr = xRe[c];
          const xi = xIm[c];
          sRe += ar * xr - ai * xi;
          sIm += ar * xi + ai * xr;
        }
        yRe[i] = sRe;
        yIm[i] = sIm;
      }
    }
  }

  /**
   * Factors complex matrix A into LU.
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
   * Solves complex A * x = b.
   * @param {Float64Array} bRe
   * @param {Float64Array} bIm
   * @param {Float64Array} xRe
   * @param {Float64Array} xIm
   * @returns {boolean}
   */
  solve(bRe, bIm, xRe, xIm) {
    if (this.n === 0) return true;
    if (!this._factored) return false;

    if (this.isDense) {
      this._solveDenseRaw(bRe, bIm, xRe, xIm);
    } else {
      this._solveSparseRaw(bRe, bIm, xRe, xIm);
    }

    for (let i = 0; i < this.n; i++) {
      if (!Number.isFinite(xRe[i]) || !Number.isFinite(xIm[i])) return false;
    }

    if (this.iterativeRefine) {
      this._refine(bRe, bIm, xRe, xIm);
    }
    return true;
  }

  _refine(bRe, bIm, xRe, xIm) {
    const n = this.n;
    const resRe = this._resRe;
    const resIm = this._resIm;
    const dxRe = this._dxRe;
    const dxIm = this._dxIm;

    let bNorm = 0;
    for (let i = 0; i < n; i++) {
      const m = Math.hypot(bRe[i], bIm[i]);
      if (m > bNorm) bNorm = m;
    }

    for (let pass = 0; pass < 2; pass++) {
      this.matvec(xRe, xIm, resRe, resIm);
      let maxRes = 0;
      for (let i = 0; i < n; i++) {
        const rr = bRe[i] - resRe[i];
        const ri = bIm[i] - resIm[i];
        resRe[i] = rr;
        resIm[i] = ri;
        const mr = Math.hypot(rr, ri);
        if (mr > maxRes) maxRes = mr;
      }
      if (maxRes <= 1e-13 * Math.max(1, bNorm)) break;
      if (this.isDense) this._solveDenseRaw(resRe, resIm, dxRe, dxIm);
      else this._solveSparseRaw(resRe, resIm, dxRe, dxIm);

      let maxDx = 0;
      let maxX = 0;
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(dxRe[i]) || !Number.isFinite(dxIm[i])) return;
        const md = Math.hypot(dxRe[i], dxIm[i]);
        if (md > maxDx) maxDx = md;
        const mx = Math.hypot(xRe[i], xIm[i]);
        if (mx > maxX) maxX = mx;
      }
      for (let i = 0; i < n; i++) {
        xRe[i] += dxRe[i];
        xIm[i] += dxIm[i];
      }
      if (maxDx <= 1e-14 * Math.max(1e-12, maxX)) break;
    }
  }

  _factorDense() {
    const n = this.n;
    const luRe = this.luRe;
    const luIm = this.luIm;
    const piv = this.densePiv;
    luRe.set(this.denseRe);
    luIm.set(this.denseIm);
    this.numericCount++;

    for (let k = 0; k < n; k++) {
      let maxMag = 0;
      let maxRow = k;
      for (let i = k; i < n; i++) {
        const idx = i * n + k;
        const mag = Math.hypot(luRe[idx], luIm[idx]);
        if (mag > maxMag) {
          maxMag = mag;
          maxRow = i;
        }
      }
      if (!(maxMag > this.pivotAbsMin)) {
        const singularRows = [];
        const singularCols = [];
        for (let r = k; r < n; r++) singularRows.push(r);
        for (let c = k; c < n; c++) singularCols.push(c);
        const err = { ok: false, step: k, singularRows, singularCols };
        this.lastError = err;
        this._factored = false;
        return err;
      }
      piv[k] = maxRow;
      if (maxRow !== k) {
        const rowK = k * n;
        const rowM = maxRow * n;
        for (let j = 0; j < n; j++) {
          const tRe = luRe[rowK + j];
          const tIm = luIm[rowK + j];
          luRe[rowK + j] = luRe[rowM + j];
          luIm[rowK + j] = luIm[rowM + j];
          luRe[rowM + j] = tRe;
          luIm[rowM + j] = tIm;
        }
      }

      const rowK = k * n;
      const dRe = luRe[rowK + k];
      const dIm = luIm[rowK + k];
      const useRealDom = Math.abs(dRe) >= Math.abs(dIm);

      for (let i = k + 1; i < n; i++) {
        const rowI = i * n;
        const ar = luRe[rowI + k];
        const ai = luIm[rowI + k];
        let mRe, mIm;
        if (useRealDom) {
          const r = dIm / dRe;
          const den = dRe + r * dIm;
          mRe = (ar + r * ai) / den;
          mIm = (ai - r * ar) / den;
        } else {
          const r = dRe / dIm;
          const den = dIm + r * dRe;
          mRe = (ar * r + ai) / den;
          mIm = (ai * r - ar) / den;
        }
        luRe[rowI + k] = mRe;
        luIm[rowI + k] = mIm;
        if (mRe !== 0 || mIm !== 0) {
          for (let j = k + 1; j < n; j++) {
            const ur = luRe[rowK + j];
            const ui = luIm[rowK + j];
            luRe[rowI + j] -= mRe * ur - mIm * ui;
            luIm[rowI + j] -= mRe * ui + mIm * ur;
          }
        }
      }
    }
    this._factored = true;
    return { ok: true };
  }

  _solveDenseRaw(bRe, bIm, xRe, xIm) {
    const n = this.n;
    const luRe = this.luRe;
    const luIm = this.luIm;
    const piv = this.densePiv;
    for (let i = 0; i < n; i++) {
      xRe[i] = bRe[i];
      xIm[i] = bIm[i];
    }
    // Apply all row permutations first (P * A = L * U)
    for (let k = 0; k < n; k++) {
      const p = piv[k];
      if (p !== k) {
        const tRe = xRe[k];
        const tIm = xIm[k];
        xRe[k] = xRe[p];
        xIm[k] = xIm[p];
        xRe[p] = tRe;
        xIm[p] = tIm;
      }
    }
    for (let k = 0; k < n; k++) {
      const xr = xRe[k];
      const xi = xIm[k];
      for (let i = k + 1; i < n; i++) {
        const idx = i * n + k;
        const lr = luRe[idx];
        const li = luIm[idx];
        xRe[i] -= lr * xr - li * xi;
        xIm[i] -= lr * xi + li * xr;
      }
    }
    for (let k = n - 1; k >= 0; k--) {
      let sRe = xRe[k];
      let sIm = xIm[k];
      const rowK = k * n;
      for (let j = k + 1; j < n; j++) {
        const ur = luRe[rowK + j];
        const ui = luIm[rowK + j];
        const xr = xRe[j];
        const xi = xIm[j];
        sRe -= ur * xr - ui * xi;
        sIm -= ur * xi + ui * xr;
      }
      const dr = luRe[rowK + k];
      const di = luIm[rowK + k];
      if (Math.abs(dr) >= Math.abs(di)) {
        const r = di / dr;
        const den = dr + r * di;
        xRe[k] = (sRe + r * sIm) / den;
        xIm[k] = (sIm - r * sRe) / den;
      } else {
        const r = dr / di;
        const den = di + r * dr;
        xRe[k] = (sRe * r + sIm) / den;
        xIm[k] = (sIm * r - sRe) / den;
      }
    }
  }

  _decompileToDynamic() {
    const n = this.n;
    const rowPtr = this.aRowPtr;
    const colIdx = this.aColIdx;
    const aRe = this.aRe;
    const aIm = this.aIm;
    for (let i = 0; i < n; i++) {
      const cols = [];
      const rRe = [];
      const rIm = [];
      for (let p = rowPtr[i]; p < rowPtr[i + 1]; p++) {
        cols.push(colIdx[p]);
        rRe.push(aRe[p]);
        rIm.push(aIm[p]);
      }
      this._dynCols[i] = cols;
      this._dynRe[i] = rRe;
      this._dynIm[i] = rIm;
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
    const aRe = new Float64Array(total);
    const aIm = new Float64Array(total);
    const order = [];
    for (let i = 0; i < n; i++) {
      const cols = this._dynCols[i];
      const rRe = this._dynRe[i];
      const rIm = this._dynIm[i];
      const len = cols.length;
      order.length = len;
      for (let k = 0; k < len; k++) order[k] = k;
      if (len > 1) order.sort((a, b) => cols[a] - cols[b]);
      const base = rowPtr[i];
      for (let k = 0; k < len; k++) {
        const idx = order[k];
        colIdx[base + k] = cols[idx];
        aRe[base + k] = rRe[idx];
        aIm[base + k] = rIm[idx];
      }
    }

    this.aRowPtr = rowPtr;
    this.aColIdx = colIdx;
    this.aRe = aRe;
    this.aIm = aIm;
    this._hasCompiledA = true;
    this._patternDirty = false;
  }

  _symbolicAndFactor() {
    const n = this.n;
    this.symbolicCount++;
    this.numericCount++;

    const rCols = Array.from({ length: n }, () => []);
    const rRe = Array.from({ length: n }, () => []);
    const rIm = Array.from({ length: n }, () => []);
    const cRows = Array.from({ length: n }, () => []);

    const rowPtr = this.aRowPtr;
    const colIdx = this.aColIdx;
    const aRe = this.aRe;
    const aIm = this.aIm;

    for (let r = 0; r < n; r++) {
      const rc = rCols[r];
      const rr = rRe[r];
      const ri = rIm[r];
      for (let p = rowPtr[r]; p < rowPtr[r + 1]; p++) {
        const c = colIdx[p];
        rc.push(c);
        rr.push(aRe[p]);
        ri.push(aIm[p]);
        cRows[c].push(r);
      }
    }

    const rowActive = new Uint8Array(n).fill(1);
    const colActive = new Uint8Array(n).fill(1);
    const activeRowList = new Int32Array(n);
    for (let i = 0; i < n; i++) activeRowList[i] = i;
    let activeCount = n;

    const lEntries = Array.from({ length: n }, () => []);
    const uEntries = Array.from({ length: n }, () => []);
    const uDiagRe = new Float64Array(n);
    const uDiagIm = new Float64Array(n);

    const P = this.P;
    const Q = this.Q;
    const invP = this.invP;
    const invQ = this.invQ;
    const relTol = this.pivotRelTol;
    const absMin = this.pivotAbsMin;

    for (let step = 0; step < n; step++) {
      const activeSlice = activeRowList.subarray(0, activeCount);
      activeSlice.sort((a, b) => rCols[a].length - rCols[b].length);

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
        const rr = rRe[r];
        const ri = rIm[r];
        const rDeg = rc.length;
        if (rDeg === 0) continue;

        if ((rDeg - 1) * (minColDeg - 1) > bestScore) break;

        let rowMax = 0;
        for (let m = 0; m < rDeg; m++) {
          const mag = Math.hypot(rr[m], ri[m]);
          if (mag > rowMax) rowMax = mag;
        }
        if (!(rowMax > absMin)) continue;

        const thresh = relTol * rowMax;
        for (let m = 0; m < rDeg; m++) {
          const mag = Math.hypot(rr[m], ri[m]);
          if (mag < thresh || !(mag > absMin)) continue;
          const c = rc[m];
          const score = (rDeg - 1) * (cRows[c].length - 1);
          const diagBonus = r === c ? 1 : 0;
          const rel = mag / rowMax;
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

      for (let i = 0; i < activeCount; i++) {
        if (activeRowList[i] === bestR) {
          activeRowList[i] = activeRowList[activeCount - 1];
          activeCount--;
          break;
        }
      }

      const pCols = rCols[bestR];
      const pRe = rRe[bestR];
      const pIm = rIm[bestR];
      let pivRe = 0;
      let pivIm = 0;
      const uRow = uEntries[step];
      for (let m = 0; m < pCols.length; m++) {
        const c = pCols[m];
        const cr = cRows[c];
        const pos = cr.indexOf(bestR);
        if (pos !== -1) {
          cr[pos] = cr[cr.length - 1];
          cr.pop();
        }
        if (c === bestC) {
          pivRe = pRe[m];
          pivIm = pIm[m];
        } else {
          uRow.push({ col: c, re: pRe[m], im: pIm[m] });
        }
      }
      uDiagRe[step] = pivRe;
      uDiagIm[step] = pivIm;
      rCols[bestR] = [];
      rRe[bestR] = [];
      rIm[bestR] = [];

      const useRealDom = Math.abs(pivRe) >= Math.abs(pivIm);
      const elimRows = cRows[bestC];
      for (let i = 0; i < elimRows.length; i++) {
        const r = elimRows[i];
        if (!rowActive[r]) continue;
        const rc = rCols[r];
        const rr = rRe[r];
        const ri = rIm[r];
        const pcIdx = rc.indexOf(bestC);
        if (pcIdx === -1) continue;

        const ar = rr[pcIdx];
        const ai = ri[pcIdx];
        rc[pcIdx] = rc[rc.length - 1];
        rc.pop();
        rr[pcIdx] = rr[rr.length - 1];
        rr.pop();
        ri[pcIdx] = ri[ri.length - 1];
        ri.pop();

        let mRe, mIm;
        if (useRealDom) {
          const ratio = pivIm / pivRe;
          const den = pivRe + ratio * pivIm;
          mRe = (ar + ratio * ai) / den;
          mIm = (ai - ratio * ar) / den;
        } else {
          const ratio = pivRe / pivIm;
          const den = pivIm + ratio * pivRe;
          mRe = (ar * ratio + ai) / den;
          mIm = (ai * ratio - ar) / den;
        }
        lEntries[r].push({ step, re: mRe, im: mIm });

        for (let m = 0; m < uRow.length; m++) {
          const uc = uRow[m].col;
          const ur = uRow[m].re;
          const ui = uRow[m].im;
          const prodRe = mRe * ur - mIm * ui;
          const prodIm = mRe * ui + mIm * ur;
          const existing = rc.indexOf(uc);
          if (existing !== -1) {
            rr[existing] -= prodRe;
            ri[existing] -= prodIm;
          } else {
            rc.push(uc);
            rr.push(-prodRe);
            ri.push(-prodIm);
            cRows[uc].push(r);
          }
        }
      }
      cRows[bestC] = [];
    }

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
    const luRe = new Float64Array(totalLU);
    const luIm = new Float64Array(totalLU);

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
        luRe[ptr] = lList[m].re;
        luIm[ptr] = lList[m].im;
        ptr++;
      }
      luDiagPos[k] = ptr;
      luColIdx[ptr] = k;
      luRe[ptr] = uDiagRe[k];
      luIm[ptr] = uDiagIm[k];
      ptr++;
      for (let m = 0; m < uList.length; m++) {
        luColIdx[ptr] = uList[m].col;
        luRe[ptr] = uList[m].re;
        luIm[ptr] = uList[m].im;
        ptr++;
      }
    }

    this.luRowPtr = luRowPtr;
    this.luColIdx = luColIdx;
    this.luRe = luRe;
    this.luIm = luIm;

    const nnzA = colIdx.length;
    const stampTarget = new Int32Array(nnzA);
    for (let origR = 0; origR < n; origR++) {
      const k = invP[origR];
      const lStart = luRowPtr[k];
      const lEnd = luRowPtr[k + 1] - 1;
      for (let s = rowPtr[origR]; s < rowPtr[origR + 1]; s++) {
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
    const luRe = this.luRe;
    const luIm = this.luIm;
    const aRe = this.aRe;
    const aIm = this.aIm;
    const stampTarget = this.stampTarget;
    const wRe = this._workRe;
    const wIm = this._workIm;
    const absMin = this.pivotAbsMin;
    const nnzA = aRe.length;

    this.numericCount++;
    luRe.fill(0);
    luIm.fill(0);
    for (let s = 0; s < nnzA; s++) {
      const t = stampTarget[s];
      luRe[t] += aRe[s];
      luIm[t] += aIm[s];
    }

    for (let k = 0; k < n; k++) {
      const rStart = luRowPtr[k];
      const rEnd = luRowPtr[k + 1];
      const dPos = luDiagPos[k];

      let rowMax = 0;
      for (let p = rStart; p < rEnd; p++) {
        const c = luColIdx[p];
        const vr = luRe[p];
        const vi = luIm[p];
        wRe[c] = vr;
        wIm[c] = vi;
        const mag = Math.hypot(vr, vi);
        if (mag > rowMax) rowMax = mag;
      }

      for (let p = rStart; p < dPos; p++) {
        const j = luColIdx[p];
        const jDiag = luDiagPos[j];
        const dr = luRe[jDiag];
        const di = luIm[jDiag];
        const ar = wRe[j];
        const ai = wIm[j];
        let mRe, mIm;
        if (Math.abs(dr) >= Math.abs(di)) {
          const ratio = di / dr;
          const den = dr + ratio * di;
          mRe = (ar + ratio * ai) / den;
          mIm = (ai - ratio * ar) / den;
        } else {
          const ratio = dr / di;
          const den = di + ratio * dr;
          mRe = (ar * ratio + ai) / den;
          mIm = (ai * ratio - ar) / den;
        }
        wRe[j] = mRe;
        wIm[j] = mIm;
        if (mRe !== 0 || mIm !== 0) {
          const jEnd = luRowPtr[j + 1];
          for (let q = jDiag + 1; q < jEnd; q++) {
            const uc = luColIdx[q];
            const ur = luRe[q];
            const ui = luIm[q];
            wRe[uc] -= mRe * ur - mIm * ui;
            wIm[uc] -= mRe * ui + mIm * ur;
          }
          const am = Math.hypot(mRe, mIm);
          if (am > rowMax) rowMax = am;
        }
      }

      const drK = wRe[k];
      const diK = wIm[k];
      const absDiag = Math.hypot(drK, diK);
      if (!Number.isFinite(absDiag) || !(absDiag > absMin) || (rowMax > 0 && absDiag < 1e-13 * rowMax)) {
        for (let p = rStart; p < rEnd; p++) {
          const c = luColIdx[p];
          wRe[c] = 0;
          wIm[c] = 0;
        }
        this._factored = false;
        return { ok: false, needsRepivot: true, step: k };
      }

      for (let p = rStart; p < rEnd; p++) {
        const c = luColIdx[p];
        luRe[p] = wRe[c];
        luIm[p] = wIm[c];
        wRe[c] = 0;
        wIm[c] = 0;
      }
    }

    this._factored = true;
    return { ok: true };
  }

  _solveSparseRaw(bRe, bIm, xRe, xIm) {
    const n = this.n;
    const P = this.P;
    const Q = this.Q;
    const luRowPtr = this.luRowPtr;
    const luColIdx = this.luColIdx;
    const luDiagPos = this.luDiagPos;
    const luRe = this.luRe;
    const luIm = this.luIm;
    const yRe = this._rhsPermRe;
    const yIm = this._rhsPermIm;

    for (let k = 0; k < n; k++) {
      const pk = P[k];
      yRe[k] = bRe[pk];
      yIm[k] = bIm[pk];
    }

    for (let k = 0; k < n; k++) {
      let sRe = yRe[k];
      let sIm = yIm[k];
      const rStart = luRowPtr[k];
      const dPos = luDiagPos[k];
      for (let p = rStart; p < dPos; p++) {
        const c = luColIdx[p];
        const lr = luRe[p];
        const li = luIm[p];
        const yr = yRe[c];
        const yi = yIm[c];
        sRe -= lr * yr - li * yi;
        sIm -= lr * yi + li * yr;
      }
      yRe[k] = sRe;
      yIm[k] = sIm;
    }

    for (let k = n - 1; k >= 0; k--) {
      let sRe = yRe[k];
      let sIm = yIm[k];
      const dPos = luDiagPos[k];
      const rEnd = luRowPtr[k + 1];
      for (let p = dPos + 1; p < rEnd; p++) {
        const c = luColIdx[p];
        const ur = luRe[p];
        const ui = luIm[p];
        const yr = yRe[c];
        const yi = yIm[c];
        sRe -= ur * yr - ui * yi;
        sIm -= ur * yi + ui * yr;
      }
      const dr = luRe[dPos];
      const di = luIm[dPos];
      if (Math.abs(dr) >= Math.abs(di)) {
        const ratio = di / dr;
        const den = dr + ratio * di;
        yRe[k] = (sRe + ratio * sIm) / den;
        yIm[k] = (sIm - ratio * sRe) / den;
      } else {
        const ratio = dr / di;
        const den = di + ratio * dr;
        yRe[k] = (sRe * ratio + sIm) / den;
        yIm[k] = (sIm * ratio - sRe) / den;
      }
    }

    for (let k = 0; k < n; k++) {
      const qk = Q[k];
      xRe[qk] = yRe[k];
      xIm[qk] = yIm[k];
    }
  }
}
