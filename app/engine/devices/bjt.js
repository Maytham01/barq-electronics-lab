/**
 * Gummel-Poon reduced BJT model (NPN / PNP) (CONTRACT §8.2).
 * Pure ES module — zero DOM dependencies.
 */
import { models } from './models.js';
import {
  num,
  expSafe,
  depletionQC,
  stampConductance,
  stampConductanceAC,
  stampTerminalResistor,
  stampTerminalResistorAC,
} from './_helpers.js';

function resolveBjtModel(el, defaultPolarity) {
  const p = el.params || {};
  const defaultName = defaultPolarity === 'pnp' ? '2N2907' : '2N2222';
  const key = p.model || defaultName;
  const base = el._getModel?.(key) || models[key] || models[defaultName];
  const pol = (p.polarity || base.polarity || defaultPolarity || 'npn').toLowerCase();
  const fc = Math.min(0.95, Math.max(0.05, num(p.FC, num(base.FC, 0.5))));
  return {
    sp: pol === 'pnp' ? -1 : 1,
    IS: Math.max(1e-20, num(p.IS, num(base.IS, 1e-14))),
    BF: Math.max(1e-3, num(p.BF, num(base.BF, 100))),
    BR: Math.max(1e-3, num(p.BR, num(base.BR, 1))),
    NF: Math.max(0.1, num(p.NF, num(base.NF, 1))),
    NR: Math.max(0.1, num(p.NR, num(base.NR, 1))),
    VAF: num(p.VAF, num(base.VAF, Infinity)),
    IKF: num(p.IKF, num(base.IKF, Infinity)),
    ISE: Math.max(0, num(p.ISE, num(base.ISE, 0))),
    NE: Math.max(0.1, num(p.NE, num(base.NE, 1.5))),
    RB: Math.max(0, num(p.RB, num(base.RB, 0))),
    RC: Math.max(0, num(p.RC, num(base.RC, 0))),
    RE: Math.max(0, num(p.RE, num(base.RE, 0))),
    CJE: Math.max(0, num(p.CJE, num(base.CJE, 0))),
    VJE: Math.max(0.1, num(p.VJE, num(base.VJE, 0.75))),
    MJE: Math.min(0.9, Math.max(0.01, num(p.MJE, num(base.MJE, 0.33)))),
    CJC: Math.max(0, num(p.CJC, num(base.CJC, 0))),
    VJC: Math.max(0.1, num(p.VJC, num(base.VJC, 0.75))),
    MJC: Math.min(0.9, Math.max(0.01, num(p.MJC, num(base.MJC, 0.33)))),
    FC: fc,
    TF: Math.max(0, num(p.TF, num(base.TF, 0))),
    TR: Math.max(0, num(p.TR, num(base.TR, 0))),
  };
}

function evalBjt(vbe, vbc, m, vt, gmin) {
  const vtf = m.NF * vt;
  const vtr = m.NR * vt;
  const vte = m.NE * vt;

  const { val: ef, deriv: def } = expSafe(vbe / vtf);
  const { val: er, deriv: der } = expSafe(vbc / vtr);

  const ibf = m.IS * (ef - 1);
  const gbf = (m.IS / vtf) * def;
  const ibr = m.IS * (er - 1);
  const gbr = (m.IS / vtr) * der;

  let ibeRec = 0;
  let gbeRec = 0;
  if (m.ISE > 0) {
    const { val: ee, deriv: dee } = expSafe(vbe / vte);
    ibeRec = m.ISE * (ee - 1);
    gbeRec = (m.ISE / vte) * dee;
  }

  // Early factor q1 and high-level injection q2 -> qb
  let q1 = 1;
  let dq1dvbc = 0;
  if (Number.isFinite(m.VAF) && m.VAF > 0) {
    const rawDenom = 1 - vbc / m.VAF;
    if (rawDenom > 0.1) {
      q1 = 1 / rawDenom;
      dq1dvbc = (q1 * q1) / m.VAF;
    } else {
      q1 = 10;
      dq1dvbc = 0;
    }
  }

  let q2 = 0;
  let dq2dvbe = 0;
  if (Number.isFinite(m.IKF) && m.IKF > 0) {
    q2 = ibf / m.IKF;
    dq2dvbe = gbf / m.IKF;
  }

  const sqArg = Math.sqrt(Math.max(1 + 4 * q2, 1e-12));
  const qb = 0.5 * q1 * (1 + sqArg);
  const dqbdvbe = (q1 / sqArg) * dq2dvbe;
  const dqbdvbc = 0.5 * (1 + sqArg) * dq1dvbc;

  const ict = (ibf - ibr) / qb;
  const gctBe = gbf / qb - (ict / qb) * dqbdvbe;
  const gctBc = -gbr / qb - (ict / qb) * dqbdvbc;

  const ibe = ibf / m.BF + ibeRec + gmin * vbe;
  const gpi = gbf / m.BF + gbeRec + gmin;
  const ibc = ibr / m.BR + gmin * vbc;
  const gmu = gbr / m.BR + gmin;

  const depE = depletionQC(vbe, m.CJE, m.VJE, m.MJE, m.FC);
  const depC = depletionQC(vbc, m.CJC, m.VJC, m.MJC, m.FC);
  const qbe = depE.q + m.TF * ibf;
  const cbe = depE.c + m.TF * gbf;
  const qbc = depC.q + m.TR * ibr;
  const cbc = depC.c + m.TR * gbr;

  return { ibe, gpi, ibc, gmu, ict, gctBe, gctBc, qbe, cbe, qbc, cbc };
}

function makeBjtDevice(type, defaultPolarity) {
  return {
    type,
    pins: ['c', 'b', 'e'],
    nonlinear: true,
    branches: 3, // Internal b', c', e'
    states: 2,   // Qbe, Qbc
    setup(el, c) {
      el.n = el.nodes.map(c.node); // [nc, nb, ne]
      el.bi = c.branch(el, 0);
      el.ci = c.branch(el, 1);
      el.ei = c.branch(el, 2);
      el.s0 = c.state(el, 0);
      el.s1 = c.state(el, 1);
      el._getModel = c.model ? (name) => c.model(name) : null;
      el._vbe = 0;
      el._vbc = 0;
      el._vbeAccepted = 0;
      el._vbcAccepted = 0;
    },
    limit(el, s) {
      const m = resolveBjtModel(el, defaultPolarity);
      const [nc, nb, ne] = el.n;
      const jc = m.RC > 0 ? el.ci : nc;
      const jb = m.RB > 0 ? el.bi : nb;
      const je = m.RE > 0 ? el.ei : ne;
      const sp = m.sp;
      const vt = s.vt ? s.vt() : 0.025864;

      const vbeRaw = sp * (s.x(jb) - s.x(je));
      const vbcRaw = sp * (s.x(jb) - s.x(jc));
      if (s.uic && s.mode === 'tran' && (s.t ?? 0) === 0 && s.first) {
        el._vbeAccepted = vbeRaw;
        el._vbcAccepted = vbcRaw;
      }
      const vbeOld = s.first
        ? (s.mode === 'tran' ? (el._vbeAccepted ?? sp * (s.xo(jb) - s.xo(je))) : vbeRaw)
        : (el._vbe ?? 0);
      const vbcOld = s.first
        ? (s.mode === 'tran' ? (el._vbcAccepted ?? sp * (s.xo(jb) - s.xo(jc))) : vbcRaw)
        : (el._vbc ?? 0);

      const vteF = m.NF * vt;
      const vteR = m.NR * vt;
      const vcritF = vteF * Math.log(Math.max(vteF / (Math.SQRT2 * m.IS), 1));
      const vcritR = vteR * Math.log(Math.max(vteR / (Math.SQRT2 * m.IS), 1));

      const vbe = s.pnjlim(vbeRaw, vbeOld, vteF, vcritF);
      const vbc = s.pnjlim(vbcRaw, vbcOld, vteR, vcritR);

      el._vbe = vbe;
      el._vbc = vbc;
      el._vbeRaw = vbeRaw;
      el._vbcRaw = vbcRaw;
      if (Math.abs(vbe - vbeRaw) > 1e-6 || Math.abs(vbc - vbcRaw) > 1e-6) {
        s.noncon();
      }
    },
    load(el, s) {
      const m = resolveBjtModel(el, defaultPolarity);
      const [nc, nb, ne] = el.n;
      const jc = stampTerminalResistor(s, nc, el.ci, m.RC);
      const jb = stampTerminalResistor(s, nb, el.bi, m.RB);
      const je = stampTerminalResistor(s, ne, el.ei, m.RE);
      const sp = m.sp;
      const vt = s.vt ? s.vt() : 0.025864;
      const gmin = s.gmin ?? 1e-12;

      const vbeRaw = sp * (s.x(jb) - s.x(je));
      const vbcRaw = sp * (s.x(jb) - s.x(jc));
      if (s.uic && s.mode === 'tran' && (s.t ?? 0) === 0 && s.first) {
        el._vbeAccepted = vbeRaw;
        el._vbcAccepted = vbcRaw;
      }

      let vbe, vbc;
      if (el._vbe !== undefined && el._vbeRaw === vbeRaw && el._vbcRaw === vbcRaw) {
        vbe = el._vbe;
        vbc = el._vbc;
      } else {
        const vbeOld = s.first
          ? (s.mode === 'tran' ? (el._vbeAccepted ?? sp * (s.xo(jb) - s.xo(je))) : vbeRaw)
          : (el._vbe ?? 0);
        const vbcOld = s.first
          ? (s.mode === 'tran' ? (el._vbcAccepted ?? sp * (s.xo(jb) - s.xo(jc))) : vbcRaw)
          : (el._vbc ?? 0);
        const vteF = m.NF * vt;
        const vteR = m.NR * vt;
        const vcritF = vteF * Math.log(Math.max(vteF / (Math.SQRT2 * m.IS), 1));
        const vcritR = vteR * Math.log(Math.max(vteR / (Math.SQRT2 * m.IS), 1));
        vbe = s.pnjlim(vbeRaw, vbeOld, vteF, vcritF);
        vbc = s.pnjlim(vbcRaw, vbcOld, vteR, vcritR);
        el._vbe = vbe;
        el._vbc = vbc;
        if (Math.abs(vbe - vbeRaw) > 1e-6 || Math.abs(vbc - vbcRaw) > 1e-6) s.noncon();
      }
      el._vbeRaw = undefined;
      el._vbcRaw = undefined;

      const r = evalBjt(vbe, vbc, m, vt, gmin);
      let gBe = r.gpi;
      let gBc = r.gmu;
      let ieqBe = sp * (r.ibe - r.gpi * vbe);
      let ieqBc = sp * (r.ibc - r.gmu * vbc);

      const intE = s.integrate(el, el.s0, sp * r.qbe, r.cbe);
      const intC = s.integrate(el, el.s1, sp * r.qbc, r.cbc);
      if (s.mode === 'tran') {
        const a0E = intE.ag0 ?? (r.cbe > 0 ? intE.geq / r.cbe : 0);
        const ieqCapE = intE.ceq + a0E * sp * (r.qbe - r.cbe * vbe);
        gBe += intE.geq;
        ieqBe += ieqCapE;

        const a0C = intC.ag0 ?? (r.cbc > 0 ? intC.geq / r.cbc : 0);
        const ieqCapC = intC.ceq + a0C * sp * (r.qbc - r.cbc * vbc);
        gBc += intC.geq;
        ieqBc += ieqCapC;

        el._geqBe = intE.geq;
        el._ieqCapBe = ieqCapE;
        el._geqBc = intC.geq;
        el._ieqCapBc = ieqCapC;
      } else {
        el._geqBe = 0;
        el._ieqCapBe = 0;
        el._geqBc = 0;
        el._ieqCapBc = 0;
      }

      // Stamp BE junction (b' <-> e')
      stampConductance(s, jb, je, gBe);
      s.I(jb, -ieqBe);
      s.I(je, ieqBe);

      // Stamp BC junction (b' <-> c')
      stampConductance(s, jb, jc, gBc);
      s.I(jb, -ieqBc);
      s.I(jc, ieqBc);

      // Stamp transport current Ict from c' to e'
      const gSum = r.gctBe + r.gctBc;
      s.G(jc, jb, gSum);
      s.G(jc, jc, -r.gctBc);
      s.G(jc, je, -r.gctBe);
      s.G(je, jb, -gSum);
      s.G(je, jc, r.gctBc);
      s.G(je, je, r.gctBe);

      const ieqCt = sp * (r.ict - r.gctBe * vbe - r.gctBc * vbc);
      s.I(jc, -ieqCt);
      s.I(je, ieqCt);

      el._m = m;
      el._op = r;
    },
    accept(el, s) {
      const m = el._m || resolveBjtModel(el, defaultPolarity);
      const [nc, nb, ne] = el.n;
      const jc = m.RC > 0 ? el.ci : nc;
      const jb = m.RB > 0 ? el.bi : nb;
      const je = m.RE > 0 ? el.ei : ne;
      el._vbeAccepted = m.sp * (s.x(jb) - s.x(je));
      el._vbcAccepted = m.sp * (s.x(jb) - s.x(jc));
      el._vbe = el._vbeAccepted;
      el._vbc = el._vbcAccepted;
    },
    ac(el, s) {
      const m = el._m || resolveBjtModel(el, defaultPolarity);
      const [nc, nb, ne] = el.n;
      const jc = stampTerminalResistorAC(s, nc, el.ci, m.RC);
      const jb = stampTerminalResistorAC(s, nb, el.bi, m.RB);
      const je = stampTerminalResistorAC(s, ne, el.ei, m.RE);
      const r = el._op || {
        gpi: s.gmin ?? 1e-12,
        gmu: s.gmin ?? 1e-12,
        gctBe: 0,
        gctBc: 0,
        cbe: m.CJE,
        cbc: m.CJC,
      };
      const w = s.omega ?? 0;
      const bBe = w * r.cbe;
      const bBc = w * r.cbc;

      stampConductanceAC(s, jb, je, r.gpi, bBe);
      stampConductanceAC(s, jb, jc, r.gmu, bBc);

      const gSum = r.gctBe + r.gctBc;
      s.Gc(jc, jb, gSum, 0);
      s.Gc(jc, jc, -r.gctBc, 0);
      s.Gc(jc, je, -r.gctBe, 0);
      s.Gc(je, jb, -gSum, 0);
      s.Gc(je, jc, r.gctBc, 0);
      s.Gc(je, je, r.gctBe, 0);
    },
    probe(el, s) {
      const m = el._m || resolveBjtModel(el, defaultPolarity);
      const [nc, nb, ne] = el.n;
      const vc = s.x(nc);
      const vb = s.x(nb);
      const ve = s.x(ne);
      const sp = m.sp;
      const vt = s.vt ? s.vt() : 0.025864;
      const jc = m.RC > 0 ? el.ci : nc;
      const jb = m.RB > 0 ? el.bi : nb;
      const je = m.RE > 0 ? el.ei : ne;
      const vbeTerm = s.x(jb) - s.x(je);
      const vbcTerm = s.x(jb) - s.x(jc);
      const r = evalBjt(sp * vbeTerm, sp * vbcTerm, m, vt, s.gmin ?? 1e-12);

      const iCapBe = (el._geqBe ?? 0) * vbeTerm + (el._ieqCapBe ?? 0);
      const iCapBc = (el._geqBc ?? 0) * vbcTerm + (el._ieqCapBc ?? 0);

      const ib = sp * (r.ibe + r.ibc) + iCapBe + iCapBc;
      const ic = sp * (r.ict - r.ibc) - iCapBc;
      const ie = -(ib + ic);
      return {
        i: [ic, ib, ie], // [c, b, e]
        p: vc * ic + vb * ib + ve * ie,
      };
    },
    set(el, key, value) {
      el.params = el.params || {};
      el.params[key] = value;
    },
  };
}

export const Q = makeBjtDevice('Q', 'npn');
export const NPN = makeBjtDevice('NPN', 'npn');
export const PNP = makeBjtDevice('PNP', 'pnp');
