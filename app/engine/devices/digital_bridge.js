/**
 * Mixed-signal bridge devices: DOUT (digital->analog) and DIN (analog->digital) (CONTRACT §8.2, §8.4).
 * Pure ES module — zero DOM dependencies.
 */
import { models } from './models.js';
import { num, stampConductance, stampConductanceAC } from './_helpers.js';

function resolveFamily(el) {
  const famName = String(el.params?.family || 'cmos5').toLowerCase();
  const base = el._getModel?.(famName) || models[famName] || models.cmos5;
  const p = el.params || {};
  return {
    VOH: num(p.VOH, num(base.VOH, 5.0)),
    VOL: num(p.VOL, num(base.VOL, 0.0)),
    VIH: num(p.VIH, num(base.VIH, 3.5)),
    VIL: num(p.VIL, num(base.VIL, 1.5)),
    Rout: Math.max(1e-3, num(p.Rout, num(base.Rout, 50))),
    Rin: Math.max(1, num(p.Rin, num(base.Rin, 10e6))),
    tr: Math.max(1e-12, num(p.tr, num(base.tr, 5e-9))),
  };
}

function normalizeLevel(val) {
  if (val === 0 || val === '0' || val === false) return 0;
  if (val === 1 || val === '1' || val === true) return 1;
  if (val === 3 || val === '3' || val === 'Z' || val === 'z') return 3;
  return 2; // 'X'
}

function targetFromLevel(level, fam, gmin) {
  if (level === 0) return { v: fam.VOL, g: 1 / fam.Rout };
  if (level === 1) return { v: fam.VOH, g: 1 / fam.Rout };
  if (level === 3) return { v: 0.5 * (fam.VOL + fam.VOH), g: gmin };
  return { v: 0.5 * (fam.VOL + fam.VOH), g: 1 / (2 * fam.Rout) };
}

export const DOUT = {
  type: 'DOUT',
  pins: ['y'],
  nonlinear: false,
  branches: 0,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el._getModel = c.model ? (name) => c.model(name) : null;
    const fam = resolveFamily(el);
    const lvl = normalizeLevel(el.params?.level ?? 0);
    const tgt = targetFromLevel(lvl, fam, 1e-12);
    el._level = lvl;
    el._vCurr = tgt.v;
    el._gCurr = tgt.g;
    el._vStart = tgt.v;
    el._gStart = tgt.g;
    el._vTarget = tgt.v;
    el._gTarget = tgt.g;
    el._tEdge = 0;
    el._tAccepted = 0;
  },
  load(el, s) {
    const fam = resolveFamily(el);
    const gmin = s.gmin ?? 1e-12;
    const lvl = normalizeLevel(el.params?.level ?? 0);
    const tgt = targetFromLevel(lvl, fam, gmin);

    if (s.mode !== 'tran' || ((s.t ?? 0) <= 1e-11 && (el._tAccepted ?? 0) <= 1e-12)) {
      el._level = lvl;
      el._vStart = tgt.v;
      el._gStart = tgt.g;
      el._vTarget = tgt.v;
      el._gTarget = tgt.g;
      el._vCurr = tgt.v;
      el._gCurr = tgt.g;
      el._tEdge = s.t ?? 0;
      el._tAccepted = s.t ?? 0;
    } else if (el._level !== lvl) {
      el._level = lvl;
      el._vStart = el._vCurr ?? tgt.v;
      el._gStart = el._gCurr ?? tgt.g;
      el._vTarget = tgt.v;
      el._gTarget = tgt.g;
      el._tEdge = el._tAccepted ?? Math.max(0, (s.t ?? 0) - (s.dt ?? 0));
    }

    let vTh = el._vTarget;
    let gOut = el._gTarget;
    if (s.mode === 'tran' && (el._vStart !== el._vTarget || el._gStart !== el._gTarget)) {
      const u = Math.min(1, Math.max(0, ((s.t ?? 0) - (el._tEdge ?? 0)) / fam.tr));
      vTh = el._vStart + (el._vTarget - el._vStart) * u;
      const logG = Math.log(Math.max(el._gStart, gmin)) + u * (Math.log(Math.max(el._gTarget, gmin)) - Math.log(Math.max(el._gStart, gmin)));
      gOut = Math.exp(logG);
    }

    el._vTrial = vTh;
    el._gTrial = gOut;
    vTh *= s.srcFactor ?? 1;

    const p = el.n[0] ?? -1;
    const n = el.n.length > 1 ? el.n[1] : -1;
    stampConductance(s, p, n, gOut);
    s.I(p, gOut * vTh);
    s.I(n, -gOut * vTh);
  },
  accept(el, s) {
    if (el._vTrial !== undefined) el._vCurr = el._vTrial;
    if (el._gTrial !== undefined) el._gCurr = el._gTrial;
    el._tAccepted = s.t ?? 0;
  },
  breakpoints(el, tstop, tstart = 0) {
    const fam = resolveFamily(el);
    const lvl = normalizeLevel(el.params?.level ?? 0);
    let tEdge = null;
    if (el._level !== undefined && el._level !== lvl) {
      tEdge = el._tAccepted ?? 0;
    } else if (el._vStart !== el._vTarget || el._gStart !== el._gTarget) {
      tEdge = el._tEdge ?? (el._tAccepted ?? 0);
    }
    if (tEdge === null) return [];
    const tEnd = tEdge + fam.tr;
    return tEnd > tstart && tEnd <= tstop ? [tEnd] : [];
  },
  ac(el, s) {
    const fam = resolveFamily(el);
    const lvl = normalizeLevel(el.params?.level ?? 0);
    const { g } = targetFromLevel(lvl, fam, s.gmin ?? 1e-12);
    const p = el.n[0] ?? -1;
    const n = el.n.length > 1 ? el.n[1] : -1;
    stampConductanceAC(s, p, n, g, 0);
  },
  probe(el, s) {
    const p = el.n[0] ?? -1;
    const n = el.n.length > 1 ? el.n[1] : -1;
    const vp = s.x(p);
    const vn = s.x(n);
    const g = el._gCurr ?? (1 / resolveFamily(el).Rout);
    const vTh = (el._vCurr ?? 0) * (s.srcFactor ?? 1);
    const iPin = g * ((vp - vn) - vTh);
    const out = el.n.length > 1 ? [iPin, -iPin] : [iPin];
    return { i: out, p: (vp - vn) * iPin };
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'level') {
      el.params.level = normalizeLevel(value);
    } else {
      el.params[key] = value;
    }
  },
};

export const DIN = {
  type: 'DIN',
  pins: ['a'],
  nonlinear: false,
  branches: 0,
  states: 1,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el.s0 = c.state(el, 0);
    el._getModel = c.model ? (name) => c.model(name) : null;
    el._logic = 2;
  },
  load(el, s) {
    const fam = resolveFamily(el);
    const g = 1 / fam.Rin + (s.gmin ?? 1e-12);
    const p = el.n[0] ?? -1;
    const n = el.n.length > 1 ? el.n[1] : -1;
    const cin = Math.max(0, num(el.params?.Cin, 0));

    stampConductance(s, p, n, g);

    if (cin > 0) {
      const v = s.x(p) - s.x(n);
      const { geq, ceq } = s.integrate(el, el.s0, cin * v, cin);
      if (s.mode === 'tran') {
        stampConductance(s, p, n, geq);
        s.I(p, -ceq);
        s.I(n, ceq);
        el._geq = geq;
        el._ceq = ceq;
      } else {
        el._geq = 0;
        el._ceq = 0;
      }
    } else {
      s.integrate(el, el.s0, 0, 0);
      el._geq = 0;
      el._ceq = 0;
    }
  },
  ac(el, s) {
    const fam = resolveFamily(el);
    const g = 1 / fam.Rin + (s.gmin ?? 1e-12);
    const cin = Math.max(0, num(el.params?.Cin, 0));
    const b = (s.omega ?? 0) * cin;
    const p = el.n[0] ?? -1;
    const n = el.n.length > 1 ? el.n[1] : -1;
    stampConductanceAC(s, p, n, g, b);
  },
  accept(el, s) {
    const fam = resolveFamily(el);
    const p = el.n[0] ?? -1;
    const n = el.n.length > 1 ? el.n[1] : -1;
    const v = s.x(p) - s.x(n);
    if (v >= fam.VIH) el._logic = 1;
    else if (v <= fam.VIL) el._logic = 0;
  },
  probe(el, s) {
    const fam = resolveFamily(el);
    const p = el.n[0] ?? -1;
    const n = el.n.length > 1 ? el.n[1] : -1;
    const vp = s.x(p);
    const vn = s.x(n);
    const v = vp - vn;
    const g = 1 / fam.Rin + (s.gmin ?? 1e-12);
    const iPin = g * v + (el._geq ?? 0) * v + (el._ceq ?? 0);
    let logic = el._logic ?? 2;
    if (v >= fam.VIH) logic = 1;
    else if (v <= fam.VIL) logic = 0;
    const out = el.n.length > 1 ? [iPin, -iPin] : [iPin];
    return { i: out, p: v * iPin, value: logic };
  },
  set(el, key, value) {
    el.params = el.params || {};
    el.params[key] = value;
  },
};
