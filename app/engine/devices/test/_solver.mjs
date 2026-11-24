/**
 * Minimal self-contained MNA + Newton + BE/Trap + AC test solver implementing
 * CONTRACT §8.2 stamping context `s` for device unit testing.
 */

const KB = 1.380649e-23;
const QE = 1.602176634e-19;

export function vt(T = 300.15) {
  return (KB * T) / QE;
}

export function pnjlim(vnew, vold, vtVal, vcrit) {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vtVal) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vtVal;
      if (arg > 0) return vold + vtVal * Math.log(arg);
      return vcrit;
    }
    return vtVal * Math.log(Math.max(vnew / vtVal, 1e-12));
  }
  return vnew;
}

export function fetlim(vnew, vold, vto) {
  const vtsthi = Math.abs(2 * (vold - vto)) + 2;
  const vtstlo = vtsthi / 2 + 2;
  const vtox = vto + 3.5;
  const delv = vnew - vold;
  if (vold >= vto) {
    if (vold >= vtox) {
      if (delv <= 0) {
        if (vnew >= vtox) {
          if (-delv > vtstlo) return vold - vtstlo;
          return vnew;
        }
        return Math.max(vnew, vto + 2);
      }
      if (delv > vtsthi) return vold + vtsthi;
      return vnew;
    }
    if (delv <= 0) return Math.max(vnew, vto - 0.5);
    return Math.min(vnew, vto + 4);
  }
  if (delv <= 0) {
    if (-delv > vtsthi) return vold - vtsthi;
    return vnew;
  }
  const vtemp = vto + 0.5;
  if (vnew <= vtemp) return vnew;
  if (vold <= vto - 0.5) return vtemp;
  return Math.min(vnew, vto + 4);
}

function solveDense(A, b) {
  const n = b.length;
  const M = A.map((row, i) => {
    const r = new Float64Array(n + 1);
    r.set(row);
    r[n] = b[i];
    return r;
  });

  for (let col = 0; col < n; col++) {
    let piv = col;
    let best = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > best) {
        best = val;
        piv = row;
      }
    }
    if (best < 1e-30) throw new Error(`Singular matrix at col ${col}`);
    if (piv !== col) {
      const tmp = M[col];
      M[col] = M[piv];
      M[piv] = tmp;
    }
    const diag = M[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / diag;
      if (factor === 0) continue;
      for (let k = col; k <= n; k++) M[row][k] -= factor * M[col][k];
    }
  }

  const x = new Float64Array(n);
  for (let row = n - 1; row >= 0; row--) {
    let sum = M[row][n];
    for (let k = row + 1; k < n; k++) sum -= M[row][k] * x[k];
    x[row] = sum / M[row][row];
  }
  return x;
}

function solveComplexDense(Are, Aim, bre, bim) {
  const n = bre.length;
  const Mre = Are.map((r) => Float64Array.from(r));
  const Mim = Aim.map((r) => Float64Array.from(r));
  const xre = Float64Array.from(bre);
  const xim = Float64Array.from(bim);

  for (let col = 0; col < n; col++) {
    let piv = col;
    let best = Math.hypot(Mre[col][col], Mim[col][col]);
    for (let row = col + 1; row < n; row++) {
      const mag = Math.hypot(Mre[row][col], Mim[row][col]);
      if (mag > best) {
        best = mag;
        piv = row;
      }
    }
    if (best < 1e-30) throw new Error(`Singular complex matrix at col ${col}`);
    if (piv !== col) {
      [Mre[col], Mre[piv]] = [Mre[piv], Mre[col]];
      [Mim[col], Mim[piv]] = [Mim[piv], Mim[col]];
      [xre[col], xre[piv]] = [xre[piv], xre[col]];
      [xim[col], xim[piv]] = [xim[piv], xim[col]];
    }
    const dre = Mre[col][col];
    const dim = Mim[col][col];
    const den = dre * dre + dim * dim;
    for (let row = col + 1; row < n; row++) {
      const nre = Mre[row][col];
      const nim = Mim[row][col];
      const fre = (nre * dre + nim * dim) / den;
      const fim = (nim * dre - nre * dim) / den;
      if (fre === 0 && fim === 0) continue;
      for (let k = col; k < n; k++) {
        Mre[row][k] -= fre * Mre[col][k] - fim * Mim[col][k];
        Mim[row][k] -= fre * Mim[col][k] + fim * Mre[col][k];
      }
      xre[row] -= fre * xre[col] - fim * xim[col];
      xim[row] -= fre * xim[col] + fim * xre[col];
    }
  }

  const outRe = new Float64Array(n);
  const outIm = new Float64Array(n);
  for (let row = n - 1; row >= 0; row--) {
    let sre = xre[row];
    let sim = xim[row];
    for (let k = row + 1; k < n; k++) {
      sre -= Mre[row][k] * outRe[k] - Mim[row][k] * outIm[k];
      sim -= Mre[row][k] * outIm[k] + Mim[row][k] * outRe[k];
    }
    const dre = Mre[row][row];
    const dim = Mim[row][row];
    const den = dre * dre + dim * dim;
    outRe[row] = (sre * dre + sim * dim) / den;
    outIm[row] = (sim * dre - sre * dim) / den;
  }
  return { re: outRe, im: outIm };
}

export function buildMicroCircuit(netlist, devices) {
  const nodeMap = new Map([['0', -1]]);
  const nodeNames = [];
  const getNode = (name) => {
    const key = String(name);
    if (nodeMap.has(key)) return nodeMap.get(key);
    const idx = nodeNames.length;
    nodeNames.push(key);
    nodeMap.set(key, idx);
    return idx;
  };

  for (const raw of netlist.elements) {
    for (const nd of raw.nodes || []) getNode(nd);
  }
  const numNodes = nodeNames.length;
  let numBranches = 0;
  let numStates = 0;

  const elements = netlist.elements.map((raw) => ({
    ...raw,
    params: { ...(raw.params || {}) },
  }));
  const elById = new Map(elements.map((e) => [e.id, e]));
  const branchOffsets = new Map();

  for (const el of elements) {
    const dev = devices[el.type];
    if (!dev) throw new Error(`Unknown device ${el.type}`);
    branchOffsets.set(el.id, numNodes + numBranches);
    numBranches += dev.branches || 0;
  }

  const totalSize = numNodes + numBranches;

  const c = {
    node: getNode,
    branch(el, k = 0) {
      return branchOffsets.get(el.id) + k;
    },
    branchOf(id, k = 0) {
      const base = branchOffsets.get(id);
      return base === undefined ? -1 : base + k;
    },
    element(id) {
      return elById.get(id);
    },
    state() {
      return numStates++;
    },
  };

  for (const el of elements) {
    devices[el.type].setup(el, c);
  }

  let x = new Float64Array(totalSize);
  let xo = new Float64Array(totalSize);
  let state0 = new Float64Array(numStates);
  let state1 = new Float64Array(numStates);
  let qDot1 = new Float64Array(numStates);
  let qDot0 = new Float64Array(numStates);

  function solveStep({ mode, t = 0, dt = 0, method = 'trap', uic = false, srcFactor = 1, maxIters = 100 }) {
    let nonconFlag = false;
    for (let iter = 0; iter < maxIters; iter++) {
      const A = Array.from({ length: totalSize }, () => new Float64Array(totalSize));
      const b = new Float64Array(totalSize);
      nonconFlag = false;
      const first = iter === 0;

      const s = {
        G(i, j, g) {
          if (i >= 0 && j >= 0) A[i][j] += g;
        },
        I(i, cur) {
          if (i >= 0) b[i] += cur;
        },
        x(i) {
          return i < 0 ? 0 : x[i];
        },
        xo(i) {
          return i < 0 ? 0 : xo[i];
        },
        mode,
        t,
        dt,
        method,
        order: method === 'trap' ? 2 : 1,
        omega: 0,
        gmin: 1e-12,
        srcFactor,
        uic,
        first,
        state0: (slot) => state0[slot],
        state1: (slot) => state1[slot],
        pnjlim,
        fetlim,
        vt,
        noncon() {
          nonconFlag = true;
        },
        integrate(el, slot, q, dqdv = 0) {
          state0[slot] = q;
          if (mode !== 'tran' || dt <= 0) {
            qDot0[slot] = 0;
            return { geq: 0, ceq: 0, ag0: 0 };
          }
          if (method === 'be') {
            const ag0 = 1 / dt;
            const ceq = -state1[slot] / dt;
            qDot0[slot] = ag0 * q + ceq;
            return { geq: ag0 * dqdv, ceq, ag0 };
          }
          // Trapezoidal
          const ag0 = 2 / dt;
          const ceq = -(ag0 * state1[slot] + qDot1[slot]);
          qDot0[slot] = ag0 * q + ceq;
          return { geq: ag0 * dqdv, ceq, ag0 };
        },
      };

      for (const el of elements) {
        const dev = devices[el.type];
        if (dev.limit) dev.limit(el, s);
        dev.load(el, s);
      }

      const xNext = solveDense(A, b);
      let maxDiff = 0;
      for (let i = 0; i < totalSize; i++) {
        const tol = (i < numNodes ? 1e-6 : 1e-11) + 1e-4 * Math.max(Math.abs(xNext[i]), Math.abs(x[i]));
        const err = Math.abs(xNext[i] - x[i]) / tol;
        if (err > maxDiff) maxDiff = err;
      }
      x = xNext;
      if (!nonconFlag && maxDiff <= 1) {
        return { ok: true, iters: iter + 1, s };
      }
    }
    return { ok: false, iters: maxIters };
  }

  function acceptStep(s) {
    for (const el of elements) {
      devices[el.type].accept?.(el, s);
    }
    xo.set(x);
    state1.set(state0);
    qDot1.set(qDot0);
  }

  function readResult(s) {
    const v = {};
    for (let i = 0; i < numNodes; i++) v[nodeNames[i]] = x[i];
    v['0'] = 0;
    const probeMap = {};
    for (const el of elements) {
      probeMap[el.id] = devices[el.type].probe(el, s);
    }
    return { v, probes: probeMap };
  }

  return {
    op({ uic = false } = {}) {
      const res = solveStep({ mode: 'dcop', t: 0, dt: 0, uic });
      if (!res.ok) return { ok: false };
      acceptStep(res.s);
      return { ok: true, iters: res.iters, ...readResult(res.s) };
    },
    tran({ tstop, tstep, method = 'trap', uic = false }) {
      const opRes = solveStep({ mode: 'dcop', t: 0, dt: 0, uic });
      if (!opRes.ok) return { ok: false };
      // Initialize state1/qDot1 from DC OP
      for (const el of elements) {
        const dev = devices[el.type];
        // Run one dummy tran at dt=0? Let devices record initial state on accept if needed:
      }
      // Capture C charge and L flux at t=0:
      opRes.s.mode = 'tran';
      opRes.s.dt = 0;
      for (const el of elements) devices[el.type].load(el, opRes.s);
      acceptStep(opRes.s);

      const times = [0];
      const history = [readResult(opRes.s)];
      const steps = Math.round(tstop / tstep);
      for (let k = 1; k <= steps; k++) {
        const t = k * tstep;
        const m = k === 1 ? 'be' : method;
        const r = solveStep({ mode: 'tran', t, dt: tstep, method: m, uic });
        if (!r.ok) return { ok: false, t };
        acceptStep(r.s);
        times.push(t);
        history.push(readResult(r.s));
      }
      return { ok: true, t: times, history, last: history[history.length - 1] };
    },
    ac(fHz) {
      const omega = 2 * Math.PI * fHz;
      const Are = Array.from({ length: totalSize }, () => new Float64Array(totalSize));
      const Aim = Array.from({ length: totalSize }, () => new Float64Array(totalSize));
      const bre = new Float64Array(totalSize);
      const bim = new Float64Array(totalSize);
      const s = {
        Gc(i, j, re, im) {
          if (i >= 0 && j >= 0) {
            Are[i][j] += re;
            Aim[i][j] += im;
          }
        },
        Ic(i, re, im) {
          if (i >= 0) {
            bre[i] += re;
            bim[i] += im;
          }
        },
        x(i) {
          return i < 0 ? 0 : x[i];
        },
        mode: 'ac',
        omega,
        gmin: 1e-12,
        vt,
      };
      for (const el of elements) {
        devices[el.type].ac?.(el, s);
      }
      const sol = solveComplexDense(Are, Aim, bre, bim);
      const v = { '0': { re: 0, im: 0 } };
      for (let i = 0; i < numNodes; i++) {
        v[nodeNames[i]] = { re: sol.re[i], im: sol.im[i] };
      }
      return { ok: true, v };
    },
    setParam(id, key, val) {
      const el = elById.get(id);
      if (!el) throw new Error(`No element ${id}`);
      devices[el.type].set?.(el, key, val);
    },
    stepTran(t, dt, method = 'trap') {
      const r = solveStep({ mode: 'tran', t, dt, method });
      if (!r.ok) return { ok: false };
      acceptStep(r.s);
      return { ok: true, ...readResult(r.s) };
    },
  };
}
