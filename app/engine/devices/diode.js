/**
 * Nonlinear diodes, Zeners, LEDs, and incandescent Lamp (CONTRACT §8.2).
 * Pure ES module — zero DOM dependencies.
 */
import { models, LED_COLOR_MODEL } from './models.js';

const EXP_LIMIT = 40;
const EXP_AT_LIMIT = Math.exp(EXP_LIMIT);

function expSafe(arg) {
  if (arg <= EXP_LIMIT) {
    const e = Math.exp(arg);
    return { val: e, deriv: e };
  }
  return { val: EXP_AT_LIMIT * (1 + arg - EXP_LIMIT), deriv: EXP_AT_LIMIT };
}

function resolveDiodeModel(el, defaultModel) {
  const p = el.params || {};
  let modelName = p.model;
  if (el.type === 'LED') {
    if (!modelName || (p.color && modelName === 'LED_RED' && p.color !== 'red')) {
      modelName = LED_COLOR_MODEL[p.color] || 'LED_RED';
    }
  }
  const base = models[modelName || defaultModel] || models[defaultModel] || models['1N4148'];
  return {
    IS: Number(p.IS ?? base.IS ?? 1e-14),
    N: Math.max(0.1, Number(p.N ?? base.N ?? 1)),
    RS: Math.max(0, Number(p.RS ?? base.RS ?? 0)),
    CJO: Math.max(0, Number(p.CJO ?? base.CJO ?? 0)),
    VJ: Math.max(0.1, Number(p.VJ ?? base.VJ ?? 0.7)),
    M: Math.min(0.9, Math.max(0.01, Number(p.M ?? base.M ?? 0.5))),
    FC: Math.min(0.95, Math.max(0.05, Number(p.FC ?? base.FC ?? 0.5))),
    TT: Math.max(0, Number(p.TT ?? base.TT ?? 0)),
    BV: Number(p.BV ?? base.BV ?? Infinity),
    IBV: Math.max(1e-12, Number(p.IBV ?? base.IBV ?? 1e-6)),
    NBV: Math.max(0.1, Number(p.NBV ?? base.NBV ?? base.N ?? 1)),
    inom: Number(p.inom ?? base.inom ?? 0.02),
    imax: Number(p.imax ?? base.imax ?? 0.03),
    color: p.color ?? base.color ?? 'red',
  };
}

function evalDiodeJunction(vd, m, vt, gmin) {
  const vte = m.N * vt;
  const { val: eF, deriv: deF } = expSafe(vd / vte);
  const idF = m.IS * (eF - 1);
  const gdF = (m.IS / vte) * deF;

  let idR = 0;
  let gdR = 0;
  if (Number.isFinite(m.BV) && m.BV > 0 && m.BV < 1e8) {
    const vteBv = m.NBV * vt;
    const argR = -(vd + m.BV) / vteBv;
    if (argR > -60) {
      const eR0 = Math.exp(-m.BV / vteBv);
      const { val: eR, deriv: deR } = expSafe(argR);
      idR = -m.IBV * (eR - eR0);
      gdR = (m.IBV / vteBv) * deR;
    }
  }

  const id = idF + idR + gmin * vd;
  const gd = gdF + gdR + gmin;

  // Depletion + diffusion charge & capacitance
  let qd = m.TT * idF;
  let cd = m.TT * gdF;
  if (m.CJO > 0) {
    const vfc = m.FC * m.VJ;
    if (vd < vfc) {
      const arg = 1 - vd / m.VJ;
      const s = Math.pow(arg, -m.M);
      cd += m.CJO * s;
      qd += (m.CJO * m.VJ / (1 - m.M)) * (1 - arg * s);
    } else {
      const f1 = (m.VJ / (1 - m.M)) * (1 - Math.pow(1 - m.FC, 1 - m.M));
      const f2 = Math.pow(1 - m.FC, 1 + m.M);
      const f3 = 1 - m.FC * (1 + m.M);
      const dv = vd - vfc;
      cd += (m.CJO / f2) * (f3 + (m.M * vd) / m.VJ);
      qd += m.CJO * f1 + (m.CJO / f2) * (f3 * dv + (m.M / (2 * m.VJ)) * (vd * vd - vfc * vfc));
    }
  }

  return { id, gd, qd, cd };
}

function limitDiodeVoltage(vdRaw, vdOld, m, s, vt) {
  const vte = m.N * vt;
  const vcrit = vte * Math.log(Math.max(vte / (Math.SQRT2 * m.IS), 1));
  let vd = s.pnjlim(vdRaw, vdOld, vte, vcrit);

  if (Number.isFinite(m.BV) && m.BV > 0 && m.BV < 1e8) {
    const vteBv = m.NBV * vt;
    if (vdRaw < -m.BV + 10 * vteBv) {
      const vcritBv = Math.max(0, vteBv * Math.log(Math.max(vteBv / (Math.SQRT2 * m.IBV), 1)));
      const vdTemp = -(vdRaw + m.BV);
      const vdOldTemp = -(vdOld + m.BV);
      const limTemp = s.pnjlim(vdTemp, vdOldTemp, vteBv, vcritBv);
      vd = -(limTemp + m.BV);
    }
  }
  return vd;
}

function makeDiodeDevice(type, defaultModel, isLed = false) {
  return {
    type,
    pins: ['a', 'k'],
    nonlinear: true,
    branches: 1, // Internal anode node a' when RS > 0
    states: 1,   // Charge state Qd
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.bi = c.branch(el, 0);
      el.s0 = c.state(el, 0);
      el._vd = 0;
      el._vdAccepted = 0;
    },
    limit(el, s) {
      const m = resolveDiodeModel(el, defaultModel);
      const [na, nk] = el.n;
      const ja = m.RS > 0 ? el.bi : na;
      const vdRaw = s.x(ja) - s.x(nk);
      const vdOld = s.first
        ? (s.mode === 'tran' ? (el._vdAccepted ?? (s.xo(ja) - s.xo(nk))) : (s.xo(ja) - s.xo(nk)))
        : (el._vd ?? 0);
      const vt = s.vt ? s.vt() : 0.025864;
      const vdLim = limitDiodeVoltage(vdRaw, vdOld, m, s, vt);
      el._vd = vdLim;
      el._vdRaw = vdRaw;
      if (Math.abs(vdLim - vdRaw) > 1e-6) s.noncon();
    },
    load(el, s) {
      const m = resolveDiodeModel(el, defaultModel);
      const [na, nk] = el.n;
      const bi = el.bi;
      const ja = m.RS > 0 ? bi : na;
      const vt = s.vt ? s.vt() : 0.025864;
      const gmin = s.gmin ?? 1e-12;

      if (m.RS > 0) {
        const gs = 1 / m.RS;
        s.G(na, na, gs);
        s.G(na, bi, -gs);
        s.G(bi, na, -gs);
        s.G(bi, bi, gs);
      } else {
        s.G(bi, bi, 1);
        s.G(bi, na, -1);
      }

      const vdRaw = s.x(ja) - s.x(nk);
      let vd;
      if (el._vd !== undefined && el._vdRaw === vdRaw) {
        vd = el._vd;
      } else {
        const vdOld = s.first
          ? (s.mode === 'tran' ? (el._vdAccepted ?? (s.xo(ja) - s.xo(nk))) : (s.xo(ja) - s.xo(nk)))
          : (el._vd ?? 0);
        vd = limitDiodeVoltage(vdRaw, vdOld, m, s, vt);
        el._vd = vd;
        if (Math.abs(vd - vdRaw) > 1e-6) s.noncon();
      }
      el._vdRaw = undefined;

      const { id, gd, qd, cd } = evalDiodeJunction(vd, m, vt, gmin);
      let gTot = gd;
      let ieqTot = id - gd * vd;

      const intD = s.integrate(el, el.s0, qd, cd);
      if (s.mode === 'tran') {
        const { geq, ceq, ag0 } = intD;
        const a0 = ag0 ?? (cd > 0 ? geq / cd : 0);
        const ieqCap = ceq + a0 * (qd - cd * vd);
        gTot += geq;
        ieqTot += ieqCap;
        el._geq = geq;
        el._ieqCap = ieqCap;
      } else {
        el._geq = 0;
        el._ieqCap = 0;
      }

      el._gd = gd;
      el._cd = cd;
      el._id = id;
      el._m = m;

      s.G(ja, ja, gTot);
      s.G(ja, nk, -gTot);
      s.G(nk, ja, -gTot);
      s.G(nk, nk, gTot);
      s.I(ja, -ieqTot);
      s.I(nk, ieqTot);
    },
    accept(el, s) {
      const m = el._m || resolveDiodeModel(el, defaultModel);
      const ja = m.RS > 0 ? el.bi : el.n[0];
      const jk = el.n[1];
      el._vdAccepted = s.x(ja) - s.x(jk);
      el._vd = el._vdAccepted;
    },
    ac(el, s) {
      const m = el._m || resolveDiodeModel(el, defaultModel);
      const [na, nk] = el.n;
      const bi = el.bi;
      const ja = m.RS > 0 ? bi : na;
      if (m.RS > 0) {
        const gs = 1 / m.RS;
        s.Gc(na, na, gs, 0);
        s.Gc(na, bi, -gs, 0);
        s.Gc(bi, na, -gs, 0);
        s.Gc(bi, bi, gs, 0);
      } else {
        s.Gc(bi, bi, 1, 0);
        s.Gc(bi, na, -1, 0);
      }
      const gd = el._gd ?? (s.gmin ?? 1e-12);
      const b = (s.omega ?? 0) * (el._cd ?? m.CJO);
      s.Gc(ja, ja, gd, b);
      s.Gc(ja, nk, -gd, -b);
      s.Gc(nk, ja, -gd, -b);
      s.Gc(nk, nk, gd, b);
    },
    probe(el, s) {
      const m = el._m || resolveDiodeModel(el, defaultModel);
      const [na, nk] = el.n;
      const va = s.x(na);
      const vk = s.x(nk);
      let iAnode;
      if (m.RS > 0) {
        iAnode = (va - s.x(el.bi)) / m.RS;
      } else {
        const vt = s.vt ? s.vt() : 0.025864;
        const vd = va - vk;
        const { id } = evalDiodeJunction(vd, m, vt, s.gmin ?? 1e-12);
        iAnode = id + (el._geq ?? 0) * vd + (el._ieqCap ?? 0);
      }
      const p = (va - vk) * iAnode;
      const out = { i: [iAnode, -iAnode], p };
      if (isLed) {
        const ratio = Math.max(0, iAnode / m.inom);
        const light = ratio <= 5e-5 ? 0 : Math.min(1, Math.pow(ratio / (0.15 + 0.85 * ratio), 0.75));
        out.light = light;
        out.color = m.color;
        if (iAnode > m.imax) {
          out.over = {
            code: 'OVER_CURRENT',
            msg: {
              ar: 'تيار الصمّام الباعث للضوء يتجاوز الحدّ الأقصى',
              en: 'LED forward current exceeds maximum rating',
            },
          };
        } else if (va - vk < -m.BV) {
          out.over = {
            code: 'REVERSE_BREAKDOWN',
            msg: {
              ar: 'تجاوز جهد الانهيار العكسي للصمّام الباعث للضوء',
              en: 'LED exceeded reverse breakdown voltage',
            },
          };
        }
      }
      return out;
    },
    set(el, key, value) {
      el.params = el.params || {};
      if (key === 'color' && isLed) {
        el.params.color = String(value);
        if (LED_COLOR_MODEL[value]) el.params.model = LED_COLOR_MODEL[value];
      } else {
        el.params[key] = value;
      }
    },
  };
}

export const D = makeDiodeDevice('D', '1N4148', false);
export const ZD = makeDiodeDevice('ZD', '1N4733A', false);
export const LED = makeDiodeDevice('LED', 'LED_RED', true);

// ── Incandescent Lamp (Temperature-Dependent Tungsten Filament) ─────────────────────────────────
const T_AMB = 300;
const T_OP = 2800;
const T_OP4_MINUS_AMB4 = Math.pow(T_OP, 4) - Math.pow(T_AMB, 4);
const EXP_T = 1.2;
const TAU_TH = 0.03; // 30 ms filament thermal time constant

function solveFilamentTemp(v, rHot, pRated, tPrev, dt, isTran) {
  const cTh = (TAU_TH * pRated) / (T_OP - T_AMB);
  const v2 = v * v;
  let T = Math.max(T_AMB, tPrev ?? T_AMB);

  for (let iter = 0; iter < 12; iter++) {
    const ratio = T / T_OP;
    const rT = rHot * Math.pow(ratio, EXP_T);
    const drdT = (EXP_T * rT) / T;
    const pElec = v2 / rT;
    const dpElecdT = (-v2 / (rT * rT)) * drdT;

    const T3 = T * T * T;
    const radFrac = 0.85;
    const condFrac = 0.15;
    const pLoss = pRated * (
      radFrac * ((T3 * T - Math.pow(T_AMB, 4)) / T_OP4_MINUS_AMB4) +
      condFrac * ((T - T_AMB) / (T_OP - T_AMB))
    );
    const dpLossdT = pRated * (
      radFrac * ((4 * T3) / T_OP4_MINUS_AMB4) +
      condFrac / (T_OP - T_AMB)
    );

    let f = pLoss - pElec;
    let df = dpLossdT - dpElecdT;
    if (isTran && dt > 0) {
      f += (cTh * (T - tPrev)) / dt;
      df += cTh / dt;
    }

    const step = f / df;
    T -= step;
    if (T < T_AMB) T = T_AMB;
    if (T > 6000) T = 6000;
    if (Math.abs(step) < 1e-4) break;
  }

  const rT = rHot * Math.pow(T / T_OP, EXP_T);
  const drdT = (EXP_T * rT) / T;
  const T3 = T * T * T;
  const dpLossdT = pRated * (
    0.85 * ((4 * T3) / T_OP4_MINUS_AMB4) +
    0.15 / (T_OP - T_AMB)
  );
  const denom = dpLossdT + (isTran && dt > 0 ? cTh / dt : 0) + (v2 * drdT) / (rT * rT);
  const dTdv = denom > 0 ? (2 * v) / (rT * denom) : 0;
  const i = v / rT;
  const g = Math.max(1e-9, 1 / rT - (v / (rT * rT)) * drdT * dTdv);
  return { T, rT, i, g };
}

function lampColorFromTemp(T) {
  if (T < 900) return '#8C3B2B';
  if (T < 1800) return '#FF6A3D';
  if (T < 2400) return '#FFB36B';
  return '#FFF6E0';
}

export const LAMP = {
  type: 'LAMP',
  pins: ['a', 'b'],
  nonlinear: true,
  branches: 0,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el._T = T_AMB;
    el._TAccepted = T_AMB;
  },
  load(el, s) {
    const [na, nk] = el.n;
    const Vr = Math.max(0.1, Number(el.params?.Vr ?? 12));
    const Pr = Math.max(0.01, Number(el.params?.Pr ?? 5));
    const rHot = (Vr * Vr) / Pr;
    const v = s.x(na) - s.x(nk);
    const isTran = s.mode === 'tran';

    let T, rT, i, g;
    if (s.uic && isTran && (s.t ?? 0) === 0) {
      T = T_AMB;
      rT = rHot * Math.pow(T_AMB / T_OP, EXP_T);
      i = v / rT;
      g = Math.max(1e-9, 1 / rT);
    } else {
      const tPrev = isTran ? (el._TAccepted ?? T_AMB) : T_AMB;
      ({ T, rT, i, g } = solveFilamentTemp(v, rHot, Pr, tPrev, s.dt ?? 0, isTran));
    }

    el._T = T;
    el._rT = rT;
    el._g = g;
    el._v = v;
    el._rHot = rHot;
    el._Pr = Pr;
    const ieq = i - g * v;
    s.G(na, na, g);
    s.G(na, nk, -g);
    s.G(nk, na, -g);
    s.G(nk, nk, g);
    s.I(na, -ieq);
    s.I(nk, ieq);
  },
  accept(el) {
    if (el._T !== undefined) el._TAccepted = el._T;
  },
  ac(el, s) {
    const [na, nk] = el.n;
    const T = el._T ?? T_AMB;
    const rT = el._rT ?? 10;
    const v = el._v ?? 0;
    const Pr = el._Pr ?? 5;
    const w = s.omega ?? 0;
    const cTh = (TAU_TH * Pr) / (T_OP - T_AMB);
    const drdT = (EXP_T * rT) / T;
    const dpLossdT = Pr * (0.85 * ((4 * T * T * T) / T_OP4_MINUS_AMB4) + 0.15 / (T_OP - T_AMB));
    const denomRe = dpLossdT + (v * v * drdT) / (rT * rT);
    const denomIm = w * cTh;
    const denomMag2 = denomRe * denomRe + denomIm * denomIm;
    let re = 1 / rT;
    let im = 0;
    if (denomMag2 > 0 && v !== 0) {
      const k = (2 * v * v * drdT) / (rT * rT * rT * denomMag2);
      re -= k * denomRe;
      im += k * denomIm;
    }
    re = Math.max(1e-9, re);
    s.Gc(na, na, re, im);
    s.Gc(na, nk, -re, -im);
    s.Gc(nk, na, -re, -im);
    s.Gc(nk, nk, re, im);
  },
  probe(el, s) {
    const [na, nk] = el.n;
    const v = s.x(na) - s.x(nk);
    const Vr = Math.max(0.1, Number(el.params?.Vr ?? 12));
    const rT = el._rT ?? (Vr * Vr) / Math.max(0.01, Number(el.params?.Pr ?? 5)) * Math.pow(T_AMB / T_OP, EXP_T);
    const T = el._T ?? T_AMB;
    const i = v / rT;
    const light = T <= 850 ? 0 : Math.min(1, Math.pow((T - 850) / (T_OP - 850), 1.6));
    const out = { i: [i, -i], p: v * i, light, color: lampColorFromTemp(T), temp: T };
    if (Math.abs(v) > 1.5 * Vr) {
      out.over = {
        code: 'OVER_VOLTAGE',
        msg: {
          ar: 'الجهد على المصباح يتجاوز الجهد الاسمي',
          en: 'Lamp voltage exceeds rated voltage',
        },
      };
    }
    return out;
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'Vr' || key === 'Pr') el.params[key] = Number(value);
  },
};
