/**
 * Level-1 Shichman-Hodges MOSFET model (NMOS / PMOS, body tied to source) (CONTRACT §8.2).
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

function resolveMosModel(el, defaultPolarity) {
  const p = el.params || {};
  const defaultName = defaultPolarity === 'pmos' ? 'BS250' : '2N7000';
  const key = p.model || defaultName;
  const base = el._getModel?.(key) || models[key] || models[defaultName];
  const pol = (p.polarity || base.polarity || defaultPolarity || 'nmos').toLowerCase();
  const sp = pol === 'pmos' ? -1 : 1;
  const W = Math.max(1e-9, num(p.W, num(base.W, 1)));
  const L = Math.max(1e-9, num(p.L, num(base.L, 1)));
  const KP = Math.max(1e-12, num(p.KP, num(base.KP, 0.1)));
  const vtoRaw = num(p.VTO, num(base.VTO, sp > 0 ? 2.0 : -2.0));
  return {
    sp,
    vtoNorm: sp * vtoRaw,
    beta: KP * (W / L),
    LAMBDA: Math.max(0, num(p.LAMBDA, num(base.LAMBDA, 0))),
    GAMMA: Math.max(0, num(p.GAMMA, num(base.GAMMA, 0))),
    PHI: Math.max(0.1, num(p.PHI, num(base.PHI, 0.6))),
    RD: Math.max(0, num(p.RD, num(base.RD, 0))),
    RS: Math.max(0, num(p.RS, num(base.RS, 0))),
    CGSO: Math.max(0, num(p.CGSO, num(base.CGSO, 0))),
    CGDO: Math.max(0, num(p.CGDO, num(base.CGDO, 0))),
    CBD: Math.max(0, num(p.CBD, num(base.CBD, 0))),
    MJ: Math.min(0.9, Math.max(0.01, num(p.MJ, num(base.MJ, 0.5)))),
    PB: Math.max(0.1, num(p.PB, num(base.PB, 0.8))),
    IS_BD: Math.max(1e-20, num(p.IS, num(base.IS, 1e-14))),
  };
}

function evalChannel(vgsEff, vdsEff, vbsEff, m) {
  const twoPhi = 2 * m.PHI;
  let vth = m.vtoNorm;
  let dvthdvbs = 0;
  if (m.GAMMA > 0) {
    const arg = Math.max(twoPhi - vbsEff, 0.05);
    const sq = Math.sqrt(arg);
    vth += m.GAMMA * (sq - Math.sqrt(twoPhi));
    if (twoPhi - vbsEff > 0.05) dvthdvbs = -m.GAMMA / (2 * sq);
  }

  const vov = vgsEff - vth;
  if (vov <= 0) {
    return { ids: 0, gm: 0, gds: 0, gmb: 0 };
  }

  const lam = m.LAMBDA;
  const mod = 1 + lam * vdsEff;
  let ids, gm, gds;

  if (vdsEff < vov) {
    // Linear / Triode region
    const baseI = m.beta * (vov - 0.5 * vdsEff) * vdsEff;
    ids = baseI * mod;
    gm = m.beta * vdsEff * mod;
    gds = m.beta * (vov - vdsEff) * mod + baseI * lam;
  } else {
    // Saturation region
    const baseI = 0.5 * m.beta * vov * vov;
    ids = baseI * mod;
    gm = m.beta * vov * mod;
    gds = baseI * lam;
  }

  const gmb = -gm * dvthdvbs;
  return { ids, gm, gds, gmb };
}

function makeMosDevice(type, defaultPolarity) {
  return {
    type,
    pins: ['d', 'g', 's'],
    nonlinear: true,
    branches: 2, // Internal d', s'
    states: 3,   // Qgs, Qgd, Qbd
    setup(el, c) {
      el.n = el.nodes.map(c.node); // [nd, ng, ns]
      el.di = c.branch(el, 0);
      el.si = c.branch(el, 1);
      el.s0 = c.state(el, 0);
      el.s1 = c.state(el, 1);
      el.s2 = c.state(el, 2);
      el._getModel = c.model ? (name) => c.model(name) : null;
      el._vgs = 0;
      el._vgd = 0;
      el._vbd = 0;
      el._vgsAccepted = 0;
      el._vgdAccepted = 0;
      el._vbdAccepted = 0;
    },
    limit(el, s) {
      const m = resolveMosModel(el, defaultPolarity);
      const [nd, ng, ns] = el.n;
      const jd = m.RD > 0 ? el.di : nd;
      const js = m.RS > 0 ? el.si : ns;
      const jb = ns;
      const sp = m.sp;
      const vt = s.vt ? s.vt() : 0.025864;

      const vgsRaw = sp * (s.x(ng) - s.x(js));
      const vgdRaw = sp * (s.x(ng) - s.x(jd));
      const vbdRaw = sp * (s.x(jb) - s.x(jd));
      if (s.uic && s.mode === 'tran' && (s.t ?? 0) === 0 && s.first) {
        el._vgsAccepted = vgsRaw;
        el._vgdAccepted = vgdRaw;
        el._vbdAccepted = vbdRaw;
      }

      const vgsOld = s.first
        ? (s.mode === 'tran' ? (el._vgsAccepted ?? sp * (s.xo(ng) - s.xo(js))) : vgsRaw)
        : (el._vgs ?? 0);
      const vgdOld = s.first
        ? (s.mode === 'tran' ? (el._vgdAccepted ?? sp * (s.xo(ng) - s.xo(jd))) : vgdRaw)
        : (el._vgd ?? 0);
      const vbdOld = s.first
        ? (s.mode === 'tran' ? (el._vbdAccepted ?? sp * (s.xo(jb) - s.xo(jd))) : vbdRaw)
        : (el._vbd ?? 0);

      const vgs = s.fetlim(vgsRaw, vgsOld, m.vtoNorm);
      const vgd = s.fetlim(vgdRaw, vgdOld, m.vtoNorm);
      const vcritBd = vt * Math.log(Math.max(vt / (Math.SQRT2 * m.IS_BD), 1));
      const vbd = s.pnjlim(vbdRaw, vbdOld, vt, vcritBd);

      el._vgs = vgs;
      el._vgd = vgd;
      el._vbd = vbd;
      el._vgsRaw = vgsRaw;
      el._vgdRaw = vgdRaw;
      el._vbdRaw = vbdRaw;

      if (Math.abs(vgs - vgsRaw) > 1e-6 || Math.abs(vgd - vgdRaw) > 1e-6 || Math.abs(vbd - vbdRaw) > 1e-6) {
        s.noncon();
      }
    },
    load(el, s) {
      const m = resolveMosModel(el, defaultPolarity);
      const [nd, ng, ns] = el.n;
      const jd = stampTerminalResistor(s, nd, el.di, m.RD);
      const js = stampTerminalResistor(s, ns, el.si, m.RS);
      const jb = ns; // Body tied to external source pin
      const sp = m.sp;
      const vt = s.vt ? s.vt() : 0.025864;
      const gmin = s.gmin ?? 1e-12;

      const vgsRaw = sp * (s.x(ng) - s.x(js));
      const vgdRaw = sp * (s.x(ng) - s.x(jd));
      const vbdRaw = sp * (s.x(jb) - s.x(jd));
      if (s.uic && s.mode === 'tran' && (s.t ?? 0) === 0 && s.first) {
        el._vgsAccepted = vgsRaw;
        el._vgdAccepted = vgdRaw;
        el._vbdAccepted = vbdRaw;
      }

      let vgs, vgd, vbd;
      if (el._vgs !== undefined && el._vgsRaw === vgsRaw && el._vgdRaw === vgdRaw && el._vbdRaw === vbdRaw) {
        vgs = el._vgs;
        vgd = el._vgd;
        vbd = el._vbd;
      } else {
        const vgsOld = s.first
          ? (s.mode === 'tran' ? (el._vgsAccepted ?? sp * (s.xo(ng) - s.xo(js))) : vgsRaw)
          : (el._vgs ?? 0);
        const vgdOld = s.first
          ? (s.mode === 'tran' ? (el._vgdAccepted ?? sp * (s.xo(ng) - s.xo(jd))) : vgdRaw)
          : (el._vgd ?? 0);
        const vbdOld = s.first
          ? (s.mode === 'tran' ? (el._vbdAccepted ?? sp * (s.xo(jb) - s.xo(jd))) : vbdRaw)
          : (el._vbd ?? 0);
        vgs = s.fetlim(vgsRaw, vgsOld, m.vtoNorm);
        vgd = s.fetlim(vgdRaw, vgdOld, m.vtoNorm);
        const vcritBd = vt * Math.log(Math.max(vt / (Math.SQRT2 * m.IS_BD), 1));
        vbd = s.pnjlim(vbdRaw, vbdOld, vt, vcritBd);
        el._vgs = vgs;
        el._vgd = vgd;
        el._vbd = vbd;
        if (Math.abs(vgs - vgsRaw) > 1e-6 || Math.abs(vgd - vgdRaw) > 1e-6 || Math.abs(vbd - vbdRaw) > 1e-6) {
          s.noncon();
        }
      }
      el._vgsRaw = undefined;
      el._vgdRaw = undefined;
      el._vbdRaw = undefined;

      const vds = vgs - vgd;
      const vbs = sp * (s.x(jb) - s.x(js));
      const modeDir = vds >= 0 ? 1 : -1;
      const ch = modeDir > 0
        ? evalChannel(vgs, vds, vbs, m)
        : evalChannel(vgd, -vds, vbd, m);

      const gdsEff = ch.gds + gmin;
      const idsEff = ch.ids + gmin * Math.abs(vds);

      if (modeDir > 0) {
        // Channel current i_d->s = sp * idsEff
        s.G(jd, ng, ch.gm);
        s.G(jd, jd, gdsEff);
        s.G(jd, js, -(ch.gm + gdsEff + ch.gmb));
        if (ch.gmb !== 0) s.G(jd, jb, ch.gmb);

        s.G(js, ng, -ch.gm);
        s.G(js, jd, -gdsEff);
        s.G(js, js, ch.gm + gdsEff + ch.gmb);
        if (ch.gmb !== 0) s.G(js, jb, -ch.gmb);

        const ieqCh = sp * (idsEff - ch.gm * vgs - gdsEff * vds - ch.gmb * vbs);
        s.I(jd, -ieqCh);
        s.I(js, ieqCh);
      } else {
        // Reversed: current i_s->d = sp * idsEff => i_d->s = -sp * idsEff
        s.G(js, ng, ch.gm);
        s.G(js, js, gdsEff);
        s.G(js, jd, -(ch.gm + gdsEff + ch.gmb));
        if (ch.gmb !== 0) s.G(js, jb, ch.gmb);

        s.G(jd, ng, -ch.gm);
        s.G(jd, js, -gdsEff);
        s.G(jd, jd, ch.gm + gdsEff + ch.gmb);
        if (ch.gmb !== 0) s.G(jd, jb, -ch.gmb);

        const ieqCh = sp * (idsEff - ch.gm * vgd - gdsEff * (-vds) - ch.gmb * vbd);
        s.I(js, -ieqCh);
        s.I(jd, ieqCh);
      }

      // Body-drain junction diode & depletion capacitance (b <-> d')
      const { val: eBd, deriv: deBd } = expSafe(vbd / vt);
      const ibd = m.IS_BD * (eBd - 1) + gmin * vbd;
      const gbd = (m.IS_BD / vt) * deBd + gmin;
      const depBd = depletionQC(vbd, m.CBD, m.PB, m.MJ);

      let gBdTot = gbd;
      let ieqBdTot = sp * (ibd - gbd * vbd);

      const vgsTerm = s.x(ng) - s.x(js);
      const vgdTerm = s.x(ng) - s.x(jd);
      const intGs = s.integrate(el, el.s0, m.CGSO * vgsTerm, m.CGSO);
      const intGd = s.integrate(el, el.s1, m.CGDO * vgdTerm, m.CGDO);
      const intBd = s.integrate(el, el.s2, sp * depBd.q, depBd.c);

      if (s.mode === 'tran') {
        stampConductance(s, ng, js, intGs.geq);
        s.I(ng, -intGs.ceq);
        s.I(js, intGs.ceq);

        stampConductance(s, ng, jd, intGd.geq);
        s.I(ng, -intGd.ceq);
        s.I(jd, intGd.ceq);

        const a0Bd = intBd.ag0 ?? (depBd.c > 0 ? intBd.geq / depBd.c : 0);
        const ieqCapBd = intBd.ceq + a0Bd * sp * (depBd.q - depBd.c * vbd);
        gBdTot += intBd.geq;
        ieqBdTot += ieqCapBd;

        el._geqGs = intGs.geq; el._ceqGs = intGs.ceq;
        el._geqGd = intGd.geq; el._ceqGd = intGd.ceq;
        el._geqBd = intBd.geq; el._ieqCapBd = ieqCapBd;
      } else {
        el._geqGs = 0; el._ceqGs = 0;
        el._geqGd = 0; el._ceqGd = 0;
        el._geqBd = 0; el._ieqCapBd = 0;
      }

      stampConductance(s, jb, jd, gBdTot);
      s.I(jb, -ieqBdTot);
      s.I(jd, ieqBdTot);

      el._m = m;
      el._op = { ch, modeDir, gbd, cbd: depBd.c };
    },
    accept(el, s) {
      const m = el._m || resolveMosModel(el, defaultPolarity);
      const [nd, ng, ns] = el.n;
      const jd = m.RD > 0 ? el.di : nd;
      const js = m.RS > 0 ? el.si : ns;
      const jb = ns;
      el._vgsAccepted = m.sp * (s.x(ng) - s.x(js));
      el._vgdAccepted = m.sp * (s.x(ng) - s.x(jd));
      el._vbdAccepted = m.sp * (s.x(jb) - s.x(jd));
      el._vgs = el._vgsAccepted;
      el._vgd = el._vgdAccepted;
      el._vbd = el._vbdAccepted;
    },
    ac(el, s) {
      const m = el._m || resolveMosModel(el, defaultPolarity);
      const [nd, ng, ns] = el.n;
      const jd = stampTerminalResistorAC(s, nd, el.di, m.RD);
      const js = stampTerminalResistorAC(s, ns, el.si, m.RS);
      const jb = ns;
      const op = el._op || { ch: { gm: 0, gds: s.gmin ?? 1e-12, gmb: 0 }, modeDir: 1, gbd: s.gmin ?? 1e-12, cbd: m.CBD };
      const { ch, modeDir, gbd, cbd } = op;
      const gds = ch.gds + (s.gmin ?? 1e-12);
      const w = s.omega ?? 0;

      if (modeDir > 0) {
        s.Gc(jd, ng, ch.gm, 0);
        s.Gc(jd, jd, gds, 0);
        s.Gc(jd, js, -(ch.gm + gds + ch.gmb), 0);
        if (ch.gmb !== 0) s.Gc(jd, jb, ch.gmb, 0);

        s.Gc(js, ng, -ch.gm, 0);
        s.Gc(js, jd, -gds, 0);
        s.Gc(js, js, ch.gm + gds + ch.gmb, 0);
        if (ch.gmb !== 0) s.Gc(js, jb, -ch.gmb, 0);
      } else {
        s.Gc(js, ng, ch.gm, 0);
        s.Gc(js, js, gds, 0);
        s.Gc(js, jd, -(ch.gm + gds + ch.gmb), 0);
        if (ch.gmb !== 0) s.Gc(js, jb, ch.gmb, 0);

        s.Gc(jd, ng, -ch.gm, 0);
        s.Gc(jd, js, -gds, 0);
        s.Gc(jd, jd, ch.gm + gds + ch.gmb, 0);
        if (ch.gmb !== 0) s.Gc(jd, jb, -ch.gmb, 0);
      }

      stampConductanceAC(s, ng, js, 0, w * m.CGSO);
      stampConductanceAC(s, ng, jd, 0, w * m.CGDO);
      stampConductanceAC(s, jb, jd, gbd, w * cbd);
    },
    probe(el, s) {
      const m = el._m || resolveMosModel(el, defaultPolarity);
      const [nd, ng, ns] = el.n;
      const jd = m.RD > 0 ? el.di : nd;
      const js = m.RS > 0 ? el.si : ns;
      const jb = ns;
      const sp = m.sp;
      const vt = s.vt ? s.vt() : 0.025864;
      const gmin = s.gmin ?? 1e-12;

      const vgsTerm = s.x(ng) - s.x(js);
      const vgdTerm = s.x(ng) - s.x(jd);
      const vbdTerm = s.x(jb) - s.x(jd);
      const vgs = sp * vgsTerm;
      const vgd = sp * vgdTerm;
      const vds = vgs - vgd;
      const vbs = sp * (s.x(jb) - s.x(js));
      const vbd = sp * vbdTerm;

      const modeDir = vds >= 0 ? 1 : -1;
      const ch = modeDir > 0
        ? evalChannel(vgs, vds, vbs, m)
        : evalChannel(vgd, -vds, vbd, m);
      const iChannel = modeDir * sp * (ch.ids + gmin * Math.abs(vds));

      const { val: eBd } = expSafe(vbd / vt);
      const iBodyDiode = sp * (m.IS_BD * (eBd - 1) + gmin * vbd);
      const iCapGs = (el._geqGs ?? 0) * vgsTerm + (el._ceqGs ?? 0);
      const iCapGd = (el._geqGd ?? 0) * vgdTerm + (el._ceqGd ?? 0);
      const iCapBd = (el._geqBd ?? 0) * vbdTerm + (el._ieqCapBd ?? 0);

      const ig = iCapGs + iCapGd;
      const id = iChannel - iCapGd - iBodyDiode - iCapBd;
      const is = -(ig + id);

      return {
        i: [id, ig, is], // [d, g, s]
        p: s.x(nd) * id + s.x(ng) * ig + s.x(ns) * is,
      };
    },
    set(el, key, value) {
      el.params = el.params || {};
      el.params[key] = value;
    },
  };
}

export const M = makeMosDevice('M', 'nmos');
export const NMOS = makeMosDevice('NMOS', 'nmos');
export const PMOS = makeMosDevice('PMOS', 'pmos');
