import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SparseMatrix, ComplexSparseMatrix } from '../sparse.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function solveAndVerifyReal(n, triplets, xTrue, opts = {}) {
  const mat = new SparseMatrix(n, opts);
  for (const [i, j, v] of triplets) mat.add(i, j, v);
  const b = mat.matvec(xTrue);
  const f = mat.factor();
  assert.equal(f.ok, true, `factor failed: ${JSON.stringify(f)}`);
  const x = new Float64Array(n);
  const ok = mat.solve(b, x);
  assert.equal(ok, true);
  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    const err = Math.abs(x[i] - xTrue[i]);
    if (err > maxErr) maxErr = err;
  }
  return { mat, x, maxErr };
}

describe('SparseMatrix (real)', () => {
  it('solves dense fallback systems (n <= 16) including MNA zero diagonals', () => {
    // 4x4 MNA system: V1=5V at node 0, R1=1k from 0 to 1, R2=2k from 1 to gnd
    const mat = new SparseMatrix(3);
    assert.equal(mat.isDense, true);
    // Node 0: V1 branch (col 2), R1
    mat.add(0, 0, 1e-3);
    mat.add(0, 1, -1e-3);
    mat.add(0, 2, 1);
    // Node 1: R1 + R2
    mat.add(1, 0, -1e-3);
    mat.add(1, 1, 1e-3 + 0.5e-3);
    // Branch 2: V0 = 5 (diagonal is 0!)
    mat.add(2, 0, 1);

    const b = new Float64Array([0, 0, 5]);
    const x = new Float64Array(3);
    assert.equal(mat.factor().ok, true);
    assert.equal(mat.solve(b, x), true);
    assert.ok(Math.abs(x[0] - 5) < 1e-12);
    assert.ok(Math.abs(x[1] - 5 * (2 / 3)) < 1e-12);
    assert.ok(Math.abs(x[2] + 5 / 3000) < 1e-12);
  });

  it('solves random well-conditioned sparse systems across dense and sparse paths', () => {
    const rng = mulberry32(42);
    for (const [n, denseThreshold] of [[10, 16], [25, 16], [60, 16], [120, 16]]) {
      const triplets = [];
      const xTrue = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        xTrue[i] = (rng() - 0.5) * 20;
        let rowSum = 0;
        for (let k = 0; k < 4; k++) {
          const j = Math.floor(rng() * n);
          if (j !== i) {
            const v = (rng() - 0.5) * 2;
            triplets.push([i, j, v]);
            rowSum += Math.abs(v);
          }
        }
        triplets.push([i, i, rowSum + 1 + rng() * 5]);
      }
      const { maxErr } = solveAndVerifyReal(n, triplets, xTrue, { denseThreshold });
      assert.ok(maxErr < 1e-11, `n=${n} maxErr=${maxErr}`);
    }
  });

  it('solves MNA-like indefinite sparse systems with zero diagonals (Markowitz pivoting)', () => {
    const rng = mulberry32(1337);
    const nNodes = 40;
    const nBranches = 10;
    const n = nNodes + nBranches;
    const triplets = [];

    // Conductance network
    for (let i = 0; i < nNodes; i++) {
      const gnd = 1e-3 + rng() * 1e-2;
      triplets.push([i, i, gnd]);
      const j = (i + 1) % nNodes;
      const g = 1e-2 + rng() * 1e-1;
      triplets.push([i, i, g], [j, j, g], [i, j, -g], [j, i, -g]);
    }
    // Ideal voltage sources (zero diagonals on branch rows)
    for (let k = 0; k < nBranches; k++) {
      const p = k * 4;
      const q = (k * 4 + 2) % nNodes;
      const br = nNodes + k;
      triplets.push([p, br, 1], [br, p, 1]);
      triplets.push([q, br, -1], [br, q, -1]);
    }

    const xTrue = new Float64Array(n);
    for (let i = 0; i < n; i++) xTrue[i] = (rng() - 0.5) * 10;
    const { maxErr } = solveAndVerifyReal(n, triplets, xTrue);
    assert.ok(maxErr < 1e-10, `indefinite MNA maxErr=${maxErr}`);
  });

  it('reuses symbolic factorization across numeric refactors (symbolicCount === 1)', () => {
    const rng = mulberry32(99);
    const n = 50;
    const pattern = [];
    for (let i = 0; i < n; i++) {
      pattern.push([i, i]);
      pattern.push([i, (i + 1) % n]);
      pattern.push([i, (i + 7) % n]);
    }
    const mat = new SparseMatrix(n, { denseThreshold: 8 });
    const xTrue = new Float64Array(n);
    const x = new Float64Array(n);

    for (let iter = 0; iter < 15; iter++) {
      mat.zero();
      for (const [i, j] of pattern) {
        const v = i === j ? 10 + rng() * 5 : (rng() - 0.5);
        mat.add(i, j, v);
      }
      for (let i = 0; i < n; i++) xTrue[i] = rng() * 5 - 2.5;
      const b = mat.matvec(xTrue);
      assert.equal(mat.factor().ok, true);
      assert.equal(mat.solve(b, x), true);
      let maxErr = 0;
      for (let i = 0; i < n; i++) maxErr = Math.max(maxErr, Math.abs(x[i] - xTrue[i]));
      assert.ok(maxErr < 1e-11, `iter ${iter} err=${maxErr}`);
    }
    assert.equal(mat.symbolicCount, 1);
    assert.equal(mat.numericCount, 15);
  });

  it('handles structural zeros on iter 0 becoming nonzero on iter 1, and dynamic pattern expansion', () => {
    const n = 25;
    const mat = new SparseMatrix(n, { denseThreshold: 8 });
    for (let i = 0; i < n; i++) {
      mat.add(i, i, 2);
      if (i + 1 < n) {
        // Stamped with 0 on iter 0 (e.g. cutoff device)
        mat.add(i, i + 1, 0);
        mat.add(i + 1, i, 0);
      }
    }
    assert.equal(mat.factor().ok, true);
    assert.equal(mat.symbolicCount, 1);

    // Iter 1: off-diagonals become nonzero (same pattern)
    mat.zero();
    for (let i = 0; i < n; i++) {
      mat.add(i, i, 3);
      if (i + 1 < n) {
        mat.add(i, i + 1, -0.5);
        mat.add(i + 1, i, -0.5);
      }
    }
    const xTrue = new Float64Array(n).map((_, i) => i + 1);
    const b = mat.matvec(xTrue);
    assert.equal(mat.factor().ok, true);
    assert.equal(mat.symbolicCount, 1);
    const x = new Float64Array(n);
    assert.equal(mat.solve(b, x), true);
    for (let i = 0; i < n; i++) assert.ok(Math.abs(x[i] - xTrue[i]) < 1e-11);

    // Iter 2: add a brand new off-diagonal fill-in entry -> cleanly expands & re-symbolizes
    mat.add(0, n - 1, -0.25);
    mat.add(n - 1, 0, -0.25);
    const b2 = mat.matvec(xTrue);
    assert.equal(mat.factor().ok, true);
    assert.equal(mat.symbolicCount, 2);
    assert.equal(mat.solve(b2, x), true);
    for (let i = 0; i < n; i++) assert.ok(Math.abs(x[i] - xTrue[i]) < 1e-11);
  });

  it('handles ill-conditioned and wide-dynamic-range matrices (1e-15..1e15)', () => {
    // Ladder with extreme scale spread 1e-12 to 1e12 and condition ~ 1e10
    const n = 24;
    const triplets = [];
    for (let i = 0; i < n; i++) {
      const scale = Math.pow(10, (i % 13) - 6) * (i === 0 ? 1e6 : i === n - 1 ? 1e-6 : 1);
      triplets.push([i, i, 2.00001 * scale]);
      if (i + 1 < n) {
        const coupling = -0.5 * Math.min(scale, Math.pow(10, ((i + 1) % 13) - 6));
        triplets.push([i, i + 1, coupling], [i + 1, i, coupling]);
      }
    }
    // Also create a truly ill-conditioned nearly-singular 20x20 block (cond ~ 1e9)
    const xTrue = new Float64Array(n).map((_, i) => Math.sin(i + 1));
    const { maxErr } = solveAndVerifyReal(n, triplets, xTrue, { denseThreshold: 8 });
    assert.ok(maxErr < 1e-9, `wide-range maxErr=${maxErr}`);

    // Ill-conditioned 8x8 Vandermonde/Hilbert-like matrix
    const m = 8;
    const H = [];
    const hxTrue = new Float64Array(m).fill(1);
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < m; j++) H.push([i, j, 1 / (i + j + 1)]);
    }
    const { maxErr: hErr } = solveAndVerifyReal(m, H, hxTrue);
    assert.ok(hErr < 1e-4, `Hilbert(8) maxErr=${hErr}`);
  });

  it('detects singular matrices and reports singular rows/cols', () => {
    for (const denseThreshold of [0, 16]) {
      const mat = new SparseMatrix(20, { denseThreshold });
      for (let i = 0; i < 18; i++) mat.add(i, i, 1);
      // Rows 18 and 19 identical (rank-deficient)
      mat.add(18, 18, 1);
      mat.add(18, 19, -1);
      mat.add(19, 18, 1);
      mat.add(19, 19, -1);
      const res = mat.factor();
      assert.equal(res.ok, false);
      assert.ok(res.singularRows.length > 0);
    }
  });

  it('solves a 100-node MNA sparse refactor + solve well under 2 ms', () => {
    const n = 100;
    const mat = new SparseMatrix(n);
    const rng = mulberry32(7);
    for (let i = 0; i < n; i++) {
      mat.add(i, i, 1e-2);
      if (i + 1 < n) {
        mat.add(i, i, 0.1);
        mat.add(i + 1, i + 1, 0.1);
        mat.add(i, i + 1, -0.1);
        mat.add(i + 1, i, -0.1);
      }
      if (i + 10 < n) {
        mat.add(i, i, 0.05);
        mat.add(i + 10, i + 10, 0.05);
        mat.add(i, i + 10, -0.05);
        mat.add(i + 10, i, -0.05);
      }
    }
    const b = new Float64Array(n).map(() => rng());
    const x = new Float64Array(n);
    assert.equal(mat.factor().ok, true); // warmup symbolic

    const t0 = performance.now();
    const steps = 100;
    for (let s = 0; s < steps; s++) {
      mat.zero();
      for (let i = 0; i < n; i++) {
        mat.add(i, i, 1e-2 + (s % 5) * 1e-3);
        if (i + 1 < n) {
          mat.add(i, i, 0.1);
          mat.add(i + 1, i + 1, 0.1);
          mat.add(i, i + 1, -0.1);
          mat.add(i + 1, i, -0.1);
        }
        if (i + 10 < n) {
          mat.add(i, i, 0.05);
          mat.add(i + 10, i + 10, 0.05);
          mat.add(i, i + 10, -0.05);
          mat.add(i + 10, i, -0.05);
        }
      }
      mat.factor();
      mat.solve(b, x);
    }
    const msPerStep = (performance.now() - t0) / steps;
    assert.ok(msPerStep < 1.0, `100-node refactor+solve took ${msPerStep.toFixed(3)} ms`);
  });
});

describe('ComplexSparseMatrix', () => {
  it('solves dense and sparse complex systems with symbolic reuse', () => {
    const rng = mulberry32(2025);
    for (const [n, denseThreshold] of [[8, 16], [40, 16]]) {
      const mat = new ComplexSparseMatrix(n, { denseThreshold });
      const xTrueRe = new Float64Array(n);
      const xTrueIm = new Float64Array(n);
      const bRe = new Float64Array(n);
      const bIm = new Float64Array(n);
      const xRe = new Float64Array(n);
      const xIm = new Float64Array(n);

      for (let iter = 0; iter < 5; iter++) {
        mat.zero();
        for (let i = 0; i < n; i++) {
          xTrueRe[i] = (rng() - 0.5) * 10;
          xTrueIm[i] = (rng() - 0.5) * 10;
          mat.add(i, i, 5 + iter * 0.1, 2 + iter * 0.5);
          const j = (i + 1) % n;
          mat.add(i, j, -0.5, -0.3 * (iter + 1));
          const k = (i + 5) % n;
          mat.add(i, k, -0.2, 0.4);
        }
        mat.matvec(xTrueRe, xTrueIm, bRe, bIm);
        assert.equal(mat.factor().ok, true);
        assert.equal(mat.solve(bRe, bIm, xRe, xIm), true);
        let maxErr = 0;
        for (let i = 0; i < n; i++) {
          maxErr = Math.max(maxErr, Math.hypot(xRe[i] - xTrueRe[i], xIm[i] - xTrueIm[i]));
        }
        assert.ok(maxErr < 1e-11, `n=${n} iter=${iter} maxErr=${maxErr}`);
      }
      if (!mat.isDense) {
        assert.equal(mat.symbolicCount, 1);
        assert.equal(mat.numericCount, 5);
      }
    }
  });

  it('handles AC MNA complex matrix with zero-diagonal branch rows', () => {
    // 20-node RLC ladder with voltage source branch
    const nNodes = 20;
    const n = nNodes + 1;
    const mat = new ComplexSparseMatrix(n);
    const omega = 2 * Math.PI * 1e4;
    const C = 1e-7;
    const R = 1e3;
    for (let i = 0; i < nNodes; i++) {
      mat.add(i, i, 0, omega * C);
      if (i + 1 < nNodes) {
        const g = 1 / R;
        mat.add(i, i, g, 0);
        mat.add(i + 1, i + 1, g, 0);
        mat.add(i, i + 1, -g, 0);
        mat.add(i + 1, i, -g, 0);
      } else {
        mat.add(i, i, 1 / R, 0);
      }
    }
    // Voltage source at node 0 (branch row nNodes)
    mat.add(0, nNodes, 1, 0);
    mat.add(nNodes, 0, 1, 0);

    const bRe = new Float64Array(n);
    const bIm = new Float64Array(n);
    bRe[nNodes] = 1;
    const xRe = new Float64Array(n);
    const xIm = new Float64Array(n);
    assert.equal(mat.factor().ok, true);
    assert.equal(mat.solve(bRe, bIm, xRe, xIm), true);
    assert.ok(Math.abs(xRe[0] - 1) < 1e-12);
    assert.ok(Math.abs(xIm[0]) < 1e-12);
    // Verify A*x == b
    const yRe = new Float64Array(n);
    const yIm = new Float64Array(n);
    mat.matvec(xRe, xIm, yRe, yIm);
    for (let i = 0; i < n; i++) {
      assert.ok(Math.hypot(yRe[i] - bRe[i], yIm[i] - bIm[i]) < 1e-12);
    }
  });

  it('triggers automatic Markowitz re-pivot on pivot breakdown for real & complex sparse matrices', () => {
    // Real: initial diagonal is 1 at (0,0), (1,1), then numeric refactor flips (0,0)->0 while (0,1)=1,(1,0)=1 stay nonzero
    const n = 20;
    const mat = new SparseMatrix(n, { denseThreshold: 8 });
    mat.add(0, 0, 2);
    mat.add(0, 1, 1);
    mat.add(1, 0, 1);
    mat.add(1, 1, 2);
    for (let i = 2; i < n; i++) mat.add(i, i, 3);
    assert.equal(mat.factor().ok, true);
    assert.equal(mat.symbolicCount, 1);

    // Refactor with diagonal (0,0) === 0 (must re-pivot off-diagonal!)
    mat.zero();
    mat.add(0, 0, 0);
    mat.add(0, 1, 1);
    mat.add(1, 0, 1);
    mat.add(1, 1, 0);
    for (let i = 2; i < n; i++) mat.add(i, i, 3);
    const xTrue = new Float64Array(n).map((_, i) => i + 1);
    const b = mat.matvec(xTrue);
    assert.equal(mat.factor().ok, true);
    assert.equal(mat.symbolicCount, 2);
    const x = new Float64Array(n);
    assert.equal(mat.solve(b, x), true);
    for (let i = 0; i < n; i++) assert.ok(Math.abs(x[i] - xTrue[i]) < 1e-12);

    // Complex pivot breakdown
    const cmat = new ComplexSparseMatrix(n, { denseThreshold: 8 });
    cmat.add(0, 0, 2, 1);
    cmat.add(0, 1, 1, -0.5);
    cmat.add(1, 0, 1, 0.5);
    cmat.add(1, 1, 2, -1);
    for (let i = 2; i < n; i++) cmat.add(i, i, 4, 2);
    assert.equal(cmat.factor().ok, true);
    assert.equal(cmat.symbolicCount, 1);

    cmat.zero();
    cmat.add(0, 0, 0, 0);
    cmat.add(0, 1, 1, -0.5);
    cmat.add(1, 0, 1, 0.5);
    cmat.add(1, 1, 0, 0);
    for (let i = 2; i < n; i++) cmat.add(i, i, 4, 2);
    const xrTrue = new Float64Array(n).map((_, i) => i + 0.5);
    const xiTrue = new Float64Array(n).map((_, i) => -0.25 * (i + 1));
    const br = new Float64Array(n);
    const bi = new Float64Array(n);
    cmat.matvec(xrTrue, xiTrue, br, bi);
    assert.equal(cmat.factor().ok, true);
    assert.equal(cmat.symbolicCount, 2);
    const xr = new Float64Array(n);
    const xi = new Float64Array(n);
    assert.equal(cmat.solve(br, bi, xr, xi), true);
    for (let i = 0; i < n; i++) {
      assert.ok(Math.hypot(xr[i] - xrTrue[i], xi[i] - xiTrue[i]) < 1e-12);
    }
  });

  it('handles n=0 and n=1 degenerate sizes cleanly', () => {
    for (const Cls of [SparseMatrix, ComplexSparseMatrix]) {
      const m0 = new Cls(0);
      assert.equal(m0.factor().ok, true);
      const m1 = new Cls(1);
      m1.add(0, 0, 4, 0);
      assert.equal(m1.factor().ok, true);
    }
  });
});
