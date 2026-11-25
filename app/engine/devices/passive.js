/**
 * Passive linear devices & switches (CONTRACT §8.2).
 * Pure ES module — zero DOM dependencies.
 */
import { num, stampConductance, stampConductanceAC, smoothStep } from './_helpers.js';

const G_MIN_DEFAULT = 1e-12;
const R_MIN = 1e-12;
const SW_GON = 100;       // Ron = 0.01 Ω
const SW_GOFF = 1e-9;     // Roff = 1 GΩ
const SW_TAU = 5e-6;      // Smooth transition window (s)

function parseBool(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const t = val.trim().toLowerCase();
    return t !== 'false' && t !== '0' && t !== '';
  }
  return Boolean(val);
}

function clampR(val, fallback = 1000) {
  if (val === Infinity) return Infinity;
  const r = num(val, fallback);
  if (!Number.isFinite(r)) return r === Infinity ? Infinity : fallback;
  return r <= 0 ? R_MIN : Math.max(r, R_MIN);
}

function switchBounds(el) {
  const rOn = clampR(el?.params?.Ron, 1 / SW_GON);
  const rOff = clampR(el?.params?.Roff, 1 / SW_GOFF);
  const gOn = rOn === Infinity ? G_MIN_DEFAULT : 1 / rOn;
  const gOff = rOff === Infinity ? G_MIN_DEFAULT : 1 / rOff;
  return { gOn, gOff };
}

function switchConductance(el, s, targetClosed, boundsEl = el) {
  const targetAlpha = targetClosed ? 1 : 0;
  if (el._alpha === undefined || s.mode !== 'tran' || (s.first && (s.t ?? 0) === 0)) {
    el._alpha = targetAlpha;
    el._alphaStart = targetAlpha;
    el._targetAlpha = targetAlpha;
    el._tSwitch = s.t ?? 0;
    el._tAccepted = s.t ?? 0;
  } else if (el._targetAlpha !== targetAlpha) {
    el._alphaStart = el._alpha;
    el._targetAlpha = targetAlpha;
    el._tSwitch = el._tAccepted ?? Math.max(0, (s.t ?? 0) - (s.dt ?? 0));
  }

  let alpha = targetAlpha;
  if (s.mode === 'tran' && el._alphaStart !== targetAlpha) {
    const dtElapsed = Math.max(0, (s.t ?? 0) - (el._tSwitch ?? 0));
    const u = smoothStep(dtElapsed / SW_TAU);
    alpha = el._alphaStart + (targetAlpha - el._alphaStart) * u;
  }
  el._alphaTrial = alpha;
  const { gOn, gOff } = switchBounds(boundsEl);
  const logG = Math.log(gOff) + alpha * (Math.log(gOn) - Math.log(gOff));
  return Math.exp(logG);
}

function switchBreakpoints(swState, targetClosed, tstop, tstart) {
  const targetAlpha = targetClosed ? 1 : 0;
  let t0 = null;
  if (swState._targetAlpha !== undefined && swState._targetAlpha !== targetAlpha) {
    t0 = swState._tAccepted ?? 0;
  } else if (swState._alpha !== undefined && swState._alpha !== targetAlpha) {
    t0 = swState._tSwitch ?? (swState._tAccepted ?? 0);
  }
  if (t0 === null) return [];
  const out = [];
  for (const frac of [0.5, 1.0]) {
    const pt = t0 + frac * SW_TAU;
    if (pt > tstart && pt <= tstop) out.push(pt);
  }
  return out;
}

export const R = {
  type: 'R',
  pins: ['a', 'b'],
  nonlinear: false,
  branches: 0,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
  },
  load(el, s) {
    const r = clampR(el.params?.R, 1000);
    const g = r === Infinity ? 0 : 1 / r;
    el._g = g;
    stampConductance(s, el.n[0], el.n[1], g);
  },
  ac(el, s) {
    const r = clampR(el.params?.R, 1000);
    const g = r === Infinity ? 0 : 1 / r;
    stampConductanceAC(s, el.n[0], el.n[1], g, 0);
  },
  probe(el, s) {
    const [a, b] = el.n;
    const v = s.x(a) - s.x(b);
    const r = clampR(el.params?.R, 1000);
    const g = r === Infinity ? 0 : 1 / r;
    const i = v * g;
    return { i: [i, -i], p: v * i };
  },
  set(el, key, value) {
    if (key === 'R') {
      el.params = el.params || {};
      el.params.R = num(value, el.params.R);
    }
  },
};

function potConductances(el) {
  const Rtot = clampR(el.params?.R, 10000);
  const rawPos = num(el.params?.pos, 0.5);
  const pos = Number.isFinite(rawPos) ? Math.min(1, Math.max(0, rawPos)) : 0.5;
  const rFloor = Math.max(Rtot * 1e-6, 1e-6);
  const raw = Math.max(pos * Rtot, rFloor);
  const rwb = Math.max((1 - pos) * Rtot, rFloor);
  return { gaw: 1 / raw, gwb: 1 / rwb };
}

export const POT = {
  type: 'POT',
  pins: ['a', 'w', 'b'],
  nonlinear: false,
  branches: 0,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
  },
  load(el, s) {
    const [a, w, b] = el.n;
    const { gaw, gwb } = potConductances(el);
    stampConductance(s, a, w, gaw);
    stampConductance(s, w, b, gwb);
  },
  ac(el, s) {
    const [a, w, b] = el.n;
    const { gaw, gwb } = potConductances(el);
    stampConductanceAC(s, a, w, gaw, 0);
    stampConductanceAC(s, w, b, gwb, 0);
  },
  probe(el, s) {
    const [a, w, b] = el.n;
    const { gaw, gwb } = potConductances(el);
    const vaw = s.x(a) - s.x(w);
    const vbw = s.x(b) - s.x(w);
    const ia = vaw * gaw;
    const ib = vbw * gwb;
    const iw = -(ia + ib);
    return { i: [ia, iw, ib], p: vaw * ia + vbw * ib };
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'pos') {
      el.params.pos = num(value, 0.5);
    } else if (key === 'R') {
      el.params.R = num(value, 10000);
    }
  },
};

function makeCapacitor(type, pins, polarized) {
  return {
    type,
    pins,
    nonlinear: false,
    branches: 0,
    states: 1,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.s0 = c.state(el, 0);
      el._geq = 0;
      el._ceq = 0;
    },
    load(el, s) {
      const [a, b] = el.n;
      const cap = Math.max(num(el.params?.C, polarized ? 10e-6 : 1e-6), 0);
      const va = s.x(a);
      const vb = s.x(b);
      const v = va - vb;

      if (s.uic && s.mode === 'tran' && (s.t ?? 0) === 0) {
        el._mode = 'tran';
        const ic = num(el.params?.ic, 0) || 0;
        const gIc = 1e6;
        el._geq = gIc;
        el._ceq = -gIc * ic;
        el._gmin = 0;
        s.integrate(el, el.s0, cap * v, cap);
        stampConductance(s, a, b, gIc);
        s.I(a, gIc * ic);
        s.I(b, -gIc * ic);
        return;
      }

      if (s.mode !== 'tran') {
        el._mode = s.mode;
        const gmin = s.gmin ?? G_MIN_DEFAULT;
        el._geq = gmin;
        el._ceq = 0;
        el._gmin = gmin;
        s.integrate(el, el.s0, cap * v, cap);
        stampConductance(s, a, b, gmin);
        return;
      }

      el._mode = 'tran';
      const q = cap * v;
      const { geq, ceq } = s.integrate(el, el.s0, q, cap);
      const gmin = s.gmin ?? G_MIN_DEFAULT;
      el._geq = geq;
      el._ceq = ceq;
      el._gmin = gmin;
      const g = geq + gmin;
      stampConductance(s, a, b, g);
      s.I(a, -ceq);
      s.I(b, ceq);
    },
    ac(el, s) {
      const [a, b] = el.n;
      const cap = Math.max(num(el.params?.C, polarized ? 10e-6 : 1e-6), 0);
      const bCap = (s.omega ?? 0) * cap;
      stampConductanceAC(s, a, b, 0, bCap);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const v = s.x(a) - s.x(b);
      const gEff = (el._geq ?? 0) + (el._mode === 'tran' ? (el._gmin ?? 0) : 0);
      const i = el._mode === 'tran' ? gEff * v + (el._ceq ?? 0) : v * (el._gmin ?? s.gmin ?? G_MIN_DEFAULT);
      const res = { i: [i, -i], p: v * i };
      if (polarized) {
        const vmax = Math.max(num(el.params?.vmax, 25), 0.1);
        if (v < -0.5) {
          res.over = {
            code: 'REVERSE_POLARITY',
            msg: {
              ar: 'مكثّف مستقطَب موصول بقطبية معكوسة',
              en: 'Electrolytic capacitor reverse-biased',
            },
          };
        } else if (v > vmax) {
          res.over = {
            code: 'OVER_VOLTAGE',
            msg: {
              ar: 'تجاوز الجهد الأقصى للمكثّف المستقطَب',
              en: 'Electrolytic capacitor exceeded max voltage rating',
            },
          };
        }
      }
      return res;
    },
    set(el, key, value) {
      el.params = el.params || {};
      if (key === 'C') el.params.C = num(value, polarized ? 10e-6 : 1e-6);
      else if (key === 'ic') el.params.ic = num(value, 0);
      else if (key === 'vmax') el.params.vmax = num(value, 25);
    },
  };
}

export const C = makeCapacitor('C', ['a', 'b'], false);
export const CPOL = makeCapacitor('CPOL', ['p', 'n'], true);

export const L = {
  type: 'L',
  pins: ['a', 'b'],
  nonlinear: false,
  branches: 1,
  states: 1,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el.br = c.branch(el, 0);
    el.s0 = c.state(el, 0);
  },
  load(el, s) {
    const [a, b] = el.n;
    const br = el.br;
    const ind = Math.max(num(el.params?.L, 1e-3), 1e-15);
    const rs = Math.max(num(el.params?.Rs, 0), 0);

    s.G(a, br, 1);
    s.G(b, br, -1);

    const iL = s.x(br);
    const phi = ind * iL;

    if (s.uic && s.mode === 'tran' && (s.t ?? 0) === 0) {
      const ic = num(el.params?.ic, 0) || 0;
      s.integrate(el, el.s0, phi, ind);
      s.G(br, br, 1);
      s.I(br, ic);
      return;
    }

    if (s.mode !== 'tran') {
      s.integrate(el, el.s0, phi, ind);
      s.G(br, a, 1);
      s.G(br, b, -1);
      if (rs > 0) s.G(br, br, -rs);
      return;
    }

    const { geq, ceq } = s.integrate(el, el.s0, phi, ind);
    s.G(br, a, 1);
    s.G(br, b, -1);
    s.G(br, br, -(rs + geq));
    s.I(br, ceq);
  },
  ac(el, s) {
    const [a, b] = el.n;
    const br = el.br;
    const ind = Math.max(num(el.params?.L, 1e-3), 1e-15);
    const rs = Math.max(num(el.params?.Rs, 0), 0);
    s.Gc(a, br, 1, 0);
    s.Gc(b, br, -1, 0);
    s.Gc(br, a, 1, 0);
    s.Gc(br, b, -1, 0);
    s.Gc(br, br, -rs, -(s.omega ?? 0) * ind);
  },
  probe(el, s) {
    const [a, b] = el.n;
    const iL = s.x(el.br);
    const v = s.x(a) - s.x(b);
    return { i: [iL, -iL], p: v * iL };
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'L' || key === 'Rs' || key === 'ic') {
      el.params[key] = num(value, el.params[key]);
    }
  },
};

function xfmrParams(el) {
  const Lp = Math.max(num(el.params?.Lp, 10e-3), 1e-12);
  const n = Math.max(num(el.params?.n, 1), 1e-6);
  const k = Math.min(0.999999, Math.max(0, num(el.params?.k, 0.999)));
  const Ls = n * n * Lp;
  const M = k * n * Lp;
  const Rp = Math.max(num(el.params?.Rp, 0), 0);
  const Rs = Math.max(num(el.params?.Rs, 0), 0);
  return { Lp, Ls, M, Rp, Rs };
}

export const XFMR = {
  type: 'XFMR',
  pins: ['p1', 'p2', 's1', 's2'],
  nonlinear: false,
  branches: 2,
  states: 2,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el.br1 = c.branch(el, 0);
    el.br2 = c.branch(el, 1);
    el.s0 = c.state(el, 0);
    el.s1 = c.state(el, 1);
  },
  load(el, s) {
    const [p1, p2, s1, s2] = el.n;
    const { br1, br2 } = el;
    const { Lp, Ls, M, Rp, Rs } = xfmrParams(el);

    s.G(p1, br1, 1);
    s.G(p2, br1, -1);
    s.G(s1, br2, 1);
    s.G(s2, br2, -1);

    const i1 = s.x(br1);
    const i2 = s.x(br2);
    const phi1 = Lp * i1 + M * i2;
    const phi2 = M * i1 + Ls * i2;

    if (s.uic && s.mode === 'tran' && (s.t ?? 0) === 0) {
      s.integrate(el, el.s0, phi1, Lp);
      s.integrate(el, el.s1, phi2, Ls);
      s.G(br1, br1, 1);
      s.I(br1, num(el.params?.ic1, 0) || 0);
      s.G(br2, br2, 1);
      s.I(br2, num(el.params?.ic2, 0) || 0);
      return;
    }

    const r1 = s.integrate(el, el.s0, phi1, Lp);
    const r2 = s.integrate(el, el.s1, phi2, Ls);

    s.G(br1, p1, 1);
    s.G(br1, p2, -1);
    s.G(br2, s1, 1);
    s.G(br2, s2, -1);

    if (s.mode !== 'tran') {
      if (Rp > 0) s.G(br1, br1, -Rp);
      if (Rs > 0) s.G(br2, br2, -Rs);
      return;
    }

    const a0 = r1.ag0 ?? (Lp > 0 ? r1.geq / Lp : 0);
    const gM = a0 * M;

    s.G(br1, br1, -(Rp + r1.geq));
    s.G(br1, br2, -gM);
    s.I(br1, r1.ceq);

    s.G(br2, br1, -gM);
    s.G(br2, br2, -(Rs + r2.geq));
    s.I(br2, r2.ceq);
  },
  ac(el, s) {
    const [p1, p2, s1, s2] = el.n;
    const { br1, br2 } = el;
    const { Lp, Ls, M, Rp, Rs } = xfmrParams(el);
    const w = s.omega ?? 0;

    s.Gc(p1, br1, 1, 0);
    s.Gc(p2, br1, -1, 0);
    s.Gc(s1, br2, 1, 0);
    s.Gc(s2, br2, -1, 0);

    s.Gc(br1, p1, 1, 0);
    s.Gc(br1, p2, -1, 0);
    s.Gc(br2, s1, 1, 0);
    s.Gc(br2, s2, -1, 0);

    s.Gc(br1, br1, -Rp, -w * Lp);
    s.Gc(br1, br2, 0, -w * M);
    s.Gc(br2, br1, 0, -w * M);
    s.Gc(br2, br2, -Rs, -w * Ls);
  },
  probe(el, s) {
    const [p1, p2, s1, s2] = el.n;
    const i1 = s.x(el.br1);
    const i2 = s.x(el.br2);
    const vp = s.x(p1) - s.x(p2);
    const vs = s.x(s1) - s.x(s2);
    return { i: [i1, -i1, i2, -i2], p: vp * i1 + vs * i2 };
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'Lp' || key === 'n' || key === 'k' || key === 'Rp' || key === 'Rs') {
      el.params[key] = num(value, el.params[key]);
    }
  },
};

function resolveCoupledInductors(el) {
  const id1 = el.params?.L1 ?? el.params?.l1;
  const id2 = el.params?.L2 ?? el.params?.l2;
  const e1 = el._getEl?.(id1);
  const e2 = el._getEl?.(id2);
  const br1 = el._br1 >= 0 ? el._br1 : (e1?.br ?? (el._branchOf ? el._branchOf(id1, 0) : -1));
  const br2 = el._br2 >= 0 ? el._br2 : (e2?.br ?? (el._branchOf ? el._branchOf(id2, 0) : -1));
  if (!e1 || !e2 || br1 < 0 || br2 < 0) return null;
  const L1 = Math.max(num(e1.params?.L, 1e-3), 1e-15);
  const L2 = Math.max(num(e2.params?.L, 1e-3), 1e-15);
  const k = Math.min(0.999999, Math.max(-0.999999, num(el.params?.k, 0.999)));
  const M = k * Math.sqrt(L1 * L2);
  return { br1, br2, M };
}

export const K = {
  type: 'K',
  pins: [],
  nonlinear: false,
  branches: 0,
  states: 2,
  setup(el, c) {
    el.n = [];
    el.s0 = c.state(el, 0);
    el.s1 = c.state(el, 1);
    el._getEl = c.element ? (id) => c.element(id) : null;
    el._branchOf = c.branchOf ? (id, k) => c.branchOf(id, k) : null;
    const id1 = el.params?.L1 ?? el.params?.l1;
    const id2 = el.params?.L2 ?? el.params?.l2;
    el._br1 = el._branchOf && id1 !== undefined ? el._branchOf(id1, 0) : -1;
    el._br2 = el._branchOf && id2 !== undefined ? el._branchOf(id2, 0) : -1;
  },
  load(el, s) {
    const info = resolveCoupledInductors(el);
    if (!info) return;
    const { br1, br2, M } = info;
    const i1 = s.x(br1);
    const i2 = s.x(br2);
    const r1 = s.integrate(el, el.s0, M * i2, M);
    const r2 = s.integrate(el, el.s1, M * i1, M);
    if (s.mode !== 'tran') return;
    if (s.uic && (s.t ?? 0) === 0) return;
    s.G(br1, br2, -r1.geq);
    s.I(br1, r1.ceq);
    s.G(br2, br1, -r2.geq);
    s.I(br2, r2.ceq);
  },
  ac(el, s) {
    const info = resolveCoupledInductors(el);
    if (!info) return;
    const w = s.omega ?? 0;
    s.Gc(info.br1, info.br2, 0, -w * info.M);
    s.Gc(info.br2, info.br1, 0, -w * info.M);
  },
  probe() {
    return { i: [], p: 0 };
  },
};

function makeSwitch(type) {
  return {
    type,
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
    },
    load(el, s) {
      const closed = parseBool(el.params?.closed);
      const g = switchConductance(el, s, closed);
      el._g = g;
      stampConductance(s, el.n[0], el.n[1], g);
    },
    ac(el, s) {
      const { gOn, gOff } = switchBounds(el);
      const g = parseBool(el.params?.closed) ? gOn : gOff;
      stampConductanceAC(s, el.n[0], el.n[1], g, 0);
    },
    accept(el, s) {
      if (el._alphaTrial !== undefined) el._alpha = el._alphaTrial;
      el._tAccepted = s.t ?? 0;
    },
    breakpoints(el, tstop, tstart = 0) {
      return switchBreakpoints(el, parseBool(el.params?.closed), tstop, tstart);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const v = s.x(a) - s.x(b);
      const { gOn, gOff } = switchBounds(el);
      const g = el._g ?? (parseBool(el.params?.closed) ? gOn : gOff);
      const i = v * g;
      return { i: [i, -i], p: v * i };
    },
    set(el, key, value) {
      el.params = el.params || {};
      if (key === 'closed' || key === 'press') {
        el.params.closed = parseBool(value);
      } else if (key === 'Ron' || key === 'Roff') {
        el.params[key] = num(value, el.params[key]);
      }
    },
  };
}

export const SW = makeSwitch('SW');
export const PB = makeSwitch('PB');

export const SPDT = {
  type: 'SPDT',
  pins: ['c', 'a', 'b'],
  nonlinear: false,
  branches: 0,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el._swA = {};
    el._swB = {};
  },
  load(el, s) {
    const [nc, na, nb] = el.n;
    const posA = String(el.params?.pos ?? 'a').toLowerCase() !== 'b';
    const ga = switchConductance(el._swA, s, posA, el);
    const gb = switchConductance(el._swB, s, !posA, el);
    el._ga = ga;
    el._gb = gb;
    stampConductance(s, nc, na, ga);
    stampConductance(s, nc, nb, gb);
  },
  ac(el, s) {
    const [nc, na, nb] = el.n;
    const posA = String(el.params?.pos ?? 'a').toLowerCase() !== 'b';
    const { gOn, gOff } = switchBounds(el);
    stampConductanceAC(s, nc, na, posA ? gOn : gOff, 0);
    stampConductanceAC(s, nc, nb, posA ? gOff : gOn, 0);
  },
  accept(el, s) {
    const t = s.t ?? 0;
    if (el._swA) {
      if (el._swA._alphaTrial !== undefined) el._swA._alpha = el._swA._alphaTrial;
      el._swA._tAccepted = t;
    }
    if (el._swB) {
      if (el._swB._alphaTrial !== undefined) el._swB._alpha = el._swB._alphaTrial;
      el._swB._tAccepted = t;
    }
  },
  breakpoints(el, tstop, tstart = 0) {
    const posA = String(el.params?.pos ?? 'a').toLowerCase() !== 'b';
    const aPts = el._swA ? switchBreakpoints(el._swA, posA, tstop, tstart) : [];
    const bPts = el._swB ? switchBreakpoints(el._swB, !posA, tstop, tstart) : [];
    return aPts.length === 0 ? bPts : bPts.length === 0 ? aPts : [...aPts, ...bPts];
  },
  probe(el, s) {
    const [nc, na, nb] = el.n;
    const posA = String(el.params?.pos ?? 'a').toLowerCase() !== 'b';
    const { gOn, gOff } = switchBounds(el);
    const ga = el._ga ?? (posA ? gOn : gOff);
    const gb = el._gb ?? (posA ? gOff : gOn);
    const vca = s.x(nc) - s.x(na);
    const vcb = s.x(nc) - s.x(nb);
    const ica = vca * ga;
    const icb = vcb * gb;
    return { i: [ica + icb, -ica, -icb], p: vca * ica + vcb * icb };
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'pos') {
      el.params.pos = String(value).toLowerCase() === 'b' ? 'b' : 'a';
    } else if (key === 'Ron' || key === 'Roff') {
      el.params[key] = num(value, el.params[key]);
    }
  },
};
