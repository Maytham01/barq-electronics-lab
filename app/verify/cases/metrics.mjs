/**
 * @fileoverview Shared accuracy metric & tolerance evaluation helpers.
 */

/**
 * Evaluate a single scalar measurement against an analytic closed-form value.
 * Uses SPICE-style combined bound: absError <= abs + (relPct / 100) * |expected|.
 *
 * @param {number} expected
 * @param {number} got
 * @param {{ relPct?: number, abs?: number }} tolerance
 */
export function checkScalar(expected, got, tolerance = {}) {
  const absTol = tolerance.abs ?? 0;
  const relPctTol = tolerance.relPct ?? 0;
  const finite = Number.isFinite(expected) && Number.isFinite(got);
  const absError = finite ? Math.abs(got - expected) : Infinity;
  const denom = Math.abs(expected);
  const relErrorPct = finite
    ? (denom > 1e-15 ? (absError / denom) * 100 : (absError === 0 ? 0 : null))
    : null;
  const bound = absTol + (relPctTol / 100) * denom;
  const pass = finite && absError <= bound;
  return { expected, got, absError, relErrorPct, pass };
}

/**
 * Evaluate an array of named sub-points and summarize worst-case error.
 *
 * @param {Array<{ label: string, expected: number, got: number, unit?: string, tolerance?: {relPct?:number, abs?:number} }>} items
 * @param {{ relPct?: number, abs?: number }} defaultTol
 */
export function checkPoints(items, defaultTol = {}) {
  const points = items.map((item) => {
    const tol = item.tolerance || defaultTol;
    const res = checkScalar(item.expected, item.got, tol);
    return {
      label: item.label,
      unit: item.unit ?? '',
      ...res,
    };
  });

  let worst = points[0];
  let worstScore = -1;
  for (const p of points) {
    const score = p.relErrorPct ?? (p.absError === 0 ? 0 : 1e9);
    if (!p.pass && worst.pass) {
      worst = p;
      worstScore = score;
    } else if (p.pass === worst.pass && score > worstScore) {
      worst = p;
      worstScore = score;
    }
  }

  return {
    pass: points.every((p) => p.pass),
    expected: worst.expected,
    got: worst.got,
    absError: worst.absError,
    relErrorPct: worst.relErrorPct,
    points,
  };
}

/**
 * Linear interpolation of simulated waveform y(t) at target time tTarget.
 */
export function sampleAt(tArr, yArr, tTarget) {
  const n = tArr.length;
  if (n === 0) return NaN;
  if (tTarget <= tArr[0]) return yArr[0];
  if (tTarget >= tArr[n - 1]) return yArr[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tArr[mid] <= tTarget) lo = mid;
    else hi = mid;
  }
  const dt = tArr[hi] - tArr[lo];
  if (dt <= 0) return yArr[lo];
  const alpha = (tTarget - tArr[lo]) / dt;
  return yArr[lo] + alpha * (yArr[hi] - yArr[lo]);
}
