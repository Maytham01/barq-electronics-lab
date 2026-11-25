/**
 * Behavioral Op-Amp macro-model (ideal, LM741, TL072, LM358) (CONTRACT §8.2).
 * Pure ES module — zero DOM dependencies.
 *
 * Models:
 *  - Finite differential Rin and input offset Vos
 *  - Open-loop DC gain A0 and single-pole GBW roll-off
 *  - Slew-rate limiting (SR) in transient
 *  - Smooth output rail saturation within [vneg + VheadroomNeg, vpos - VheadroomPos]
 *  - Output series resistance Rout
 */
import { models } from './models.js';

const CP = 1e-9; // 1 nF internal pole capacitor

function resolveOpampModel(el) {
  const p = el.params || {};
  const rawName = p.model || 'ideal';
  const key = rawName === 'ideal' ? 'ideal_opamp' : rawName;
  const base = el._getModel?.(key) || el._getModel?.(rawName) || models[key] || models.ideal_opamp;
  const vpos = Number(p.vpos ?? 15);
  const vneg = Number(p.vneg ?? -15);
  const headPos = Math.max(0, Number(p.VheadroomPos ?? base.VheadroomPos ?? 0));
  const headNeg = Math.max(0, Number(p.VheadroomNeg ?? base.VheadroomNeg ?? 0));
  const vHi = Math.max(vneg + 0.1, vpos - headPos);
  const vLo = Math.min(vHi - 0.05, vneg + headNeg);

  return {
    A0: Math.max(10, Number(p.A0 ?? p.AOL ?? base.A0 ?? base.AOL ?? 1e6)),
    GBW: Math.max(1, Number(p.GBW ?? base.GBW ?? 1e8)),
    SR: Math.max(1, Number(p.SR ?? base.SR ?? 1e9)),
    Rout: Math.max(1e-4, Number(p.Rout ?? base.Rout ?? 1e-3)),
    Rin: Math.max(1, Number(p.Rin ?? base.Rin ?? 1e12)),
    Vos: Number(p.Vos ?? base.Vos ?? 0),
    vHi,
    vLo,
    vMid: 0.5 * (vHi + vLo),
    isIdeal: rawName === 'ideal' || rawName === 'ideal_opamp',
  };
}

function softplus(x, delta) {
  const z = x / delta;
  if (z > 40) return { val: x, deriv: 1 };
  if (z < -40) return { val: 0, deriv: 0 };
  const e = Math.exp(z);
  return {
    val: delta * Math.log(1 + e),
    deriv: e / (1 + e),
  };
}

function smoothClip(x, lo, hi, delta = 0.015) {
  const spHi = softplus(x - hi, delta);
  const spLo = softplus(lo - x, delta);
  return {
    val: x - spHi.val + spLo.val,
    deriv: Math.max(0, 1 - spHi.deriv - spLo.deriv),
  };
}

function makeOpampDevice(type) {
  return {
    type,
    pins: ['inp', 'inn', 'out'],
    nonlinear: true,
    branches: 1, // Internal dominant-pole node vp
    states: 1,   // Charge on internal pole capacitor Cp * vp
    setup(el, c) {
      el.n = el.nodes.map(c.node); // [inp, inn, out]
      el.vp = c.branch(el, 0);
      el.s0 = c.state(el, 0);
      el._getModel = c.model ? (name) => c.model(name) : null;
    },
    load(el, s) {
      const m = resolveOpampModel(el);
      const [inp, inn, nout] = el.n;
      const vpRow = el.vp;

      // Input differential resistance
      const gin = 1 / m.Rin + (s.gmin ?? 1e-12);
      s.G(inp, inp, gin);
      s.G(inp, inn, -gin);
      s.G(inn, inp, -gin);
      s.G(inn, inn, gin);

      const vdiff = (s.x(inp) - s.x(inn)) + m.Vos;
      const vp = s.x(vpRow);

      const gm = 2 * Math.PI * m.GBW * CP;
      const gp = gm / m.A0;
      const iMax = m.SR * CP;

      // Transconductance stage: linear in DC OP/sweep for rapid global Newton;
      // smooth tanh slew-rate limiting during transient.
      let ig, dg;
      if (s.mode === 'tran' && !m.isIdeal && iMax < 1e3) {
        const u = (gm * vdiff) / iMax;
        const th = Math.tanh(u);
        const sech2 = 1 - th * th;
        const gmFloor = 1e-6 * gm;
        ig = iMax * th + gmFloor * vdiff;
        dg = gm * sech2 + gmFloor;
      } else {
        ig = gm * vdiff;
        dg = gm;
      }

      // Anti-windup soft rail clamp on internal pole voltage vp
      const clampDelta = 0.02;
      const gClampScale = Math.max(gm * 20, 1.0);
      const spHigh = softplus(vp - m.vHi, clampDelta);
      const spLow = softplus(m.vLo - vp, clampDelta);
      const iClamp = gClampScale * (spHigh.val - spLow.val);
      const gClamp = gClampScale * (spHigh.deriv + spLow.deriv);

      // Pole node KCL: Cp*dvp/dt + gp*(vp - vMid) + iClamp(vp) - ig(vdiff) = 0
      let gPole = gp + gClamp;
      let rhsPole = gp * m.vMid - (iClamp - gClamp * vp) + (ig - dg * vdiff) + dg * m.Vos;

      if (s.mode === 'tran') {
        const { geq, ceq } = s.integrate(el, el.s0, CP * vp, CP);
        gPole += geq;
        rhsPole -= ceq;
      } else {
        s.integrate(el, el.s0, CP * vp, CP);
      }

      s.G(vpRow, vpRow, gPole);
      s.G(vpRow, inp, -dg);
      s.G(vpRow, inn, dg);
      s.I(vpRow, rhsPole);

      // Output buffer with smooth rail clip and Rout
      const clip = smoothClip(vp, m.vLo, m.vHi, 0.01);
      const gout = 1 / m.Rout;
      s.G(nout, nout, gout);
      s.G(nout, vpRow, -gout * clip.deriv);
      s.I(nout, gout * (clip.val - clip.deriv * vp));

      el._m = m;
      el._gClamp = gClamp;
      el._clipDeriv = clip.deriv;
      el._vBuf = clip.val;
    },
    ac(el, s) {
      const m = el._m || resolveOpampModel(el);
      const [inp, inn, nout] = el.n;
      const vpRow = el.vp;
      const gin = 1 / m.Rin + (s.gmin ?? 1e-12);

      s.Gc(inp, inp, gin, 0);
      s.Gc(inp, inn, -gin, 0);
      s.Gc(inn, inp, -gin, 0);
      s.Gc(inn, inn, gin, 0);

      const gm = 2 * Math.PI * m.GBW * CP;
      const gp = gm / m.A0 + (el._gClamp ?? 0);
      const w = s.omega ?? 0;

      s.Gc(vpRow, vpRow, gp, w * CP);
      s.Gc(vpRow, inp, -gm, 0);
      s.Gc(vpRow, inn, gm, 0);

      const gout = 1 / m.Rout;
      const clipDeriv = el._clipDeriv ?? 1;
      s.Gc(nout, nout, gout, 0);
      s.Gc(nout, vpRow, -gout * clipDeriv, 0);
    },
    probe(el, s) {
      const m = el._m || resolveOpampModel(el);
      const [inp, inn, nout] = el.n;
      const vinp = s.x(inp);
      const vinn = s.x(inn);
      const vout = s.x(nout);
      const vp = s.x(el.vp);
      const gin = 1 / m.Rin + (s.gmin ?? 1e-12);
      const iIn = (vinp - vinn) * gin;
      const vBuf = smoothClip(vp, m.vLo, m.vHi, 0.01).val;
      const iOut = (vout - vBuf) / m.Rout;
      return {
        i: [iIn, -iIn, iOut],
        p: Math.abs(iOut) * (iOut < 0 ? (m.vHi - vout) : (vout - m.vLo)) + (vinp - vinn) * iIn,
      };
    },
    set(el, key, value) {
      el.params = el.params || {};
      el.params[key] = value;
    },
  };
}

export const OPAMP = makeOpampDevice('OPAMP');
export const OA = makeOpampDevice('OA');
