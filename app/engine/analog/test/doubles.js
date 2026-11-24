/**
 * Minimal self-contained R/C/L/V/I/VPULSE/VSIN/D/SW test doubles implementing CONTRACT §8.2.
 * Used exclusively by A02's own unit and torture tests (app/engine/analog/test/).
 */

export const testDevices = {
  R: {
    type: 'R',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
    },
    load(el, s) {
      const g = 1 / el.params.R;
      const [a, b] = el.n;
      s.G(a, a, g);
      s.G(a, b, -g);
      s.G(b, a, -g);
      s.G(b, b, g);
    },
    ac(el, s) {
      const g = 1 / el.params.R;
      const [a, b] = el.n;
      s.Gc(a, a, g, 0);
      s.Gc(a, b, -g, 0);
      s.Gc(b, a, -g, 0);
      s.Gc(b, b, g, 0);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const v = s.x(a) - s.x(b);
      const i = v / el.params.R;
      return { i: [i, -i], p: v * i };
    }
  },

  C: {
    type: 'C',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 0,
    states: 1,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.qSlot = c.state(el, 0);
    },
    load(el, s) {
      const [a, b] = el.n;
      const C = el.params.C;
      if (s.uic && s.mode === 'tran' && s.t === 0) {
        const vic = el.params.ic ?? 0;
        const gic = 1e6;
        s.G(a, a, gic);
        s.G(a, b, -gic);
        s.G(b, a, -gic);
        s.G(b, b, gic);
        s.I(a, gic * vic);
        s.I(b, -gic * vic);
        el._iCap = 1e6 * (s.x(a) - s.x(b) - vic);
        s.integrate(el, el.qSlot, C * vic, C);
        return;
      }
      const v = s.x(a) - s.x(b);
      const { geq, ceq, i } = s.integrate(el, el.qSlot, C * v, C);
      el._iCap = i;
      if (geq !== 0 || ceq !== 0) {
        s.G(a, a, geq);
        s.G(a, b, -geq);
        s.G(b, a, -geq);
        s.G(b, b, geq);
        s.I(a, -ceq);
        s.I(b, ceq);
      }
    },
    ac(el, s) {
      const [a, b] = el.n;
      const yc = s.omega * el.params.C;
      s.Gc(a, a, 0, yc);
      s.Gc(a, b, 0, -yc);
      s.Gc(b, a, 0, -yc);
      s.Gc(b, b, 0, yc);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const v = s.x(a) - s.x(b);
      if (s.mode === 'dcop' || s.mode === 'dcsweep') {
        return { i: [0, 0], p: 0 };
      }
      if (s.uic && s.t === 0) {
        const i = 1e6 * (v - (el.params.ic ?? 0));
        return { i: [i, -i], p: v * i };
      }
      const i = el._iCap ?? 0;
      return { i: [i, -i], p: v * i };
    }
  },

  L: {
    type: 'L',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 1,
    states: 1,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.br = c.branch(el, 0);
      el.phiSlot = c.state(el, 0);
    },
    load(el, s) {
      const [a, b] = el.n;
      const br = el.br;
      const L = el.params.L;
      const Rs = el.params.Rs ?? 0;

      s.G(a, br, 1);
      s.G(b, br, -1);

      if (s.uic && s.mode === 'tran' && s.t === 0) {
        const iic = el.params.ic ?? 0;
        s.G(br, br, 1);
        s.I(br, iic);
        s.integrate(el, el.phiSlot, L * iic, L);
        return;
      }

      const iL = s.x(br);
      const { geq, ceq } = s.integrate(el, el.phiSlot, L * iL, L);
      s.G(br, a, 1);
      s.G(br, b, -1);
      s.G(br, br, -(geq + Rs));
      s.I(br, ceq);
    },
    ac(el, s) {
      const [a, b] = el.n;
      const br = el.br;
      const Rs = el.params.Rs ?? 0;
      s.Gc(a, br, 1, 0);
      s.Gc(b, br, -1, 0);
      s.Gc(br, a, 1, 0);
      s.Gc(br, b, -1, 0);
      s.Gc(br, br, -Rs, -s.omega * el.params.L);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const iL = s.x(el.br);
      const v = s.x(a) - s.x(b);
      return { i: [iL, -iL], p: v * iL };
    }
  },

  V: {
    type: 'V',
    pins: ['p', 'n'],
    nonlinear: false,
    branches: 1,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.br = c.branch(el, 0);
    },
    load(el, s) {
      const [p, n] = el.n;
      const br = el.br;
      const v = (el.params.V ?? 0) * s.srcFactor;
      s.G(p, br, 1);
      s.G(n, br, -1);
      s.G(br, p, 1);
      s.G(br, n, -1);
      s.I(br, v);
    },
    ac(el, s) {
      const [p, n] = el.n;
      const br = el.br;
      const mag = el.params.acmag ?? el.params.V ?? 1;
      const phase = ((el.params.acphase ?? 0) * Math.PI) / 180;
      s.Gc(p, br, 1, 0);
      s.Gc(n, br, -1, 0);
      s.Gc(br, p, 1, 0);
      s.Gc(br, n, -1, 0);
      s.Ic(br, mag * Math.cos(phase), mag * Math.sin(phase));
    },
    probe(el, s) {
      const [p, n] = el.n;
      const iBr = s.x(el.br);
      const v = s.x(p) - s.x(n);
      return { i: [iBr, -iBr], p: v * iBr };
    }
  },

  VPULSE: {
    type: 'VPULSE',
    pins: ['p', 'n'],
    nonlinear: false,
    branches: 1,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.br = c.branch(el, 0);
    },
    _eval(el, t) {
      const { V1 = 0, V2 = 5, TD = 0, TR = 1e-9, TF = 1e-9, PW = 1e-3, PER = 2e-3 } = el.params;
      if (t <= TD) return V1;
      const tau = PER > 0 ? (t - TD) % PER : t - TD;
      if (tau < TR) return V1 + ((V2 - V1) * tau) / TR;
      if (tau < TR + PW) return V2;
      if (tau < TR + PW + TF) return V2 + ((V1 - V2) * (tau - TR - PW)) / TF;
      return V1;
    },
    load(el, s) {
      const [p, n] = el.n;
      const br = el.br;
      const val = s.mode === 'dcop' || s.mode === 'dcsweep' ? (el.params.V1 ?? 0) : this._eval(el, s.t);
      s.G(p, br, 1);
      s.G(n, br, -1);
      s.G(br, p, 1);
      s.G(br, n, -1);
      s.I(br, val * s.srcFactor);
    },
    breakpoints(el, tstop, tstart = 0) {
      const { TD = 0, TR = 1e-9, TF = 1e-9, PW = 1e-3, PER = 2e-3 } = el.params;
      const bps = [];
      const k0 = PER > 0 ? Math.max(0, Math.floor((tstart - TD) / PER)) : 0;
      const kMax = PER > 0 ? Math.ceil((tstop - TD) / PER) + 1 : 1;
      for (let k = k0; k <= kMax; k++) {
        const base = TD + k * PER;
        for (const off of [0, TR, TR + PW, TR + PW + TF]) {
          const bp = base + off;
          if (bp > tstart && bp <= tstop) bps.push(bp);
        }
      }
      return bps;
    },
    probe(el, s) {
      const [p, n] = el.n;
      const iBr = s.x(el.br);
      const v = s.x(p) - s.x(n);
      return { i: [iBr, -iBr], p: v * iBr };
    }
  },

  VSIN: {
    type: 'VSIN',
    pins: ['p', 'n'],
    nonlinear: false,
    branches: 1,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.br = c.branch(el, 0);
    },
    load(el, s) {
      const [p, n] = el.n;
      const br = el.br;
      const { VO = 0, VA = 1, f = 1e3, td = 0, phase = 0 } = el.params;
      let val = VO;
      if (s.mode === 'tran' && s.t >= td) {
        val += VA * Math.sin(2 * Math.PI * f * (s.t - td) + (phase * Math.PI) / 180);
      } else if (s.mode === 'tran' && phase !== 0) {
        val += VA * Math.sin((phase * Math.PI) / 180);
      }
      s.G(p, br, 1);
      s.G(n, br, -1);
      s.G(br, p, 1);
      s.G(br, n, -1);
      s.I(br, val * s.srcFactor);
    },
    ac(el, s) {
      const [p, n] = el.n;
      const br = el.br;
      const mag = el.params.acmag ?? el.params.VA ?? 1;
      const phase = ((el.params.acphase ?? 0) * Math.PI) / 180;
      s.Gc(p, br, 1, 0);
      s.Gc(n, br, -1, 0);
      s.Gc(br, p, 1, 0);
      s.Gc(br, n, -1, 0);
      s.Ic(br, mag * Math.cos(phase), mag * Math.sin(phase));
    },
    probe(el, s) {
      const [p, n] = el.n;
      const iBr = s.x(el.br);
      const v = s.x(p) - s.x(n);
      return { i: [iBr, -iBr], p: v * iBr };
    }
  },

  I: {
    type: 'I',
    pins: ['p', 'n'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
    },
    load(el, s) {
      const [p, n] = el.n;
      const cur = (el.params.I ?? 0) * s.srcFactor;
      s.I(p, -cur);
      s.I(n, cur);
    },
    ac(el, s) {
      const [p, n] = el.n;
      const mag = el.params.acmag ?? 0;
      const phase = ((el.params.acphase ?? 0) * Math.PI) / 180;
      const re = mag * Math.cos(phase);
      const im = mag * Math.sin(phase);
      s.Ic(p, -re, -im);
      s.Ic(n, re, im);
    },
    probe(el, s) {
      const [p, n] = el.n;
      const cur = (el.params.I ?? 0) * s.srcFactor;
      const v = s.x(p) - s.x(n);
      return { i: [cur, -cur], p: v * cur };
    }
  },

  D: {
    type: 'D',
    pins: ['a', 'k'],
    nonlinear: true,
    branches: 0,
    states: 1,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.vdSlot = c.state(el, 0);
    },
    load(el, s) {
      const [a, k] = el.n;
      const IS = el.params.IS ?? 1e-14;
      const N = el.params.N ?? 1;
      const nvt = N * s.vt(el.params.T ?? 300.15);
      const vcrit = nvt * Math.log(nvt / (Math.SQRT2 * IS));

      const vdRaw = s.x(a) - s.x(k);
      const vdOld = s.first ? vdRaw : s.state0(el.vdSlot);
      const vd = s.first ? vdRaw : s.pnjlim(vdRaw, vdOld, nvt, vcrit);
      s.state0(el.vdSlot, vd);

      let id, gd;
      if (vd >= -3 * nvt) {
        const expArg = Math.min(vd / nvt, 80);
        const ev = Math.exp(expArg);
        id = IS * (ev - 1) + s.gmin * vd;
        gd = (IS / nvt) * ev + s.gmin;
      } else {
        const arg = (3 * nvt) / (vd * Math.E);
        const arg3 = arg * arg * arg;
        id = -IS * (1 + arg3) + s.gmin * vd;
        gd = (IS * 3 * arg3) / -vd + s.gmin;
      }

      const ieq = id - gd * vd;
      s.G(a, a, gd);
      s.G(a, k, -gd);
      s.G(k, a, -gd);
      s.G(k, k, gd);
      s.I(a, -ieq);
      s.I(k, ieq);
    },
    ac(el, s) {
      const [a, k] = el.n;
      const IS = el.params.IS ?? 1e-14;
      const N = el.params.N ?? 1;
      const nvt = N * s.vt(el.params.T ?? 300.15);
      const vd = s.xo(a) - s.xo(k);
      const gd = (IS / nvt) * Math.exp(Math.min(vd / nvt, 80)) + s.gmin;
      s.Gc(a, a, gd, 0);
      s.Gc(a, k, -gd, 0);
      s.Gc(k, a, -gd, 0);
      s.Gc(k, k, gd, 0);
    },
    probe(el, s) {
      const [a, k] = el.n;
      const IS = el.params.IS ?? 1e-14;
      const N = el.params.N ?? 1;
      const nvt = N * s.vt(el.params.T ?? 300.15);
      const vd = s.x(a) - s.x(k);
      const id = IS * (Math.exp(Math.min(vd / nvt, 80)) - 1) + s.gmin * vd;
      return { i: [id, -id], p: vd * id };
    }
  },

  SW: {
    type: 'SW',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
    },
    load(el, s) {
      const [a, b] = el.n;
      const R = el.params.closed ? (el.params.Ron ?? 1e-2) : (el.params.Roff ?? 1e12);
      const g = 1 / R;
      s.G(a, a, g);
      s.G(a, b, -g);
      s.G(b, a, -g);
      s.G(b, b, g);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const R = el.params.closed ? (el.params.Ron ?? 1e-2) : (el.params.Roff ?? 1e12);
      const v = s.x(a) - s.x(b);
      const i = v / R;
      return { i: [i, -i], p: v * i };
    }
  },

  /**
   * Nonlinear torture device: smooth atan/tanh cliff where raw Newton overshoots wildly
   * from x=0, requiring gmin stepping or source stepping continuation.
   */
  TORTURE_LATCH: {
    type: 'TORTURE_LATCH',
    pins: ['a', 'b'],
    nonlinear: true,
    branches: 0,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
    },
    load(el, s) {
      const [a, b] = el.n;
      const v = s.x(a) - s.x(b);
      const mode = el.params.mode ?? 'cliff';
      let i, g;
      if (mode === 'cliff') {
        // Steep step at v = vth: at v=0 slope is tiny, so Newton from v=0 shoots to infinity
        const vth = el.params.vth ?? 2.0;
        const k = el.params.k ?? 20;
        const amp = el.params.amp ?? 0.02;
        const u = k * (v - vth);
        const th = Math.tanh(u);
        const sech2 = 1 - th * th;
        i = amp * (1 + th) + s.gmin * v;
        g = amp * k * sech2 + s.gmin;
      } else {
        // Non-monotonic fold whose equilibrium from 0 must be tracked by source stepping
        const k = el.params.k ?? 8;
        const bump = Math.exp(-Math.pow(v - 1.2, 2) * k);
        i = 1e-3 * v + 0.02 * Math.tanh(10 * (v - 2.5)) + 0.02 + 0.015 * bump + s.gmin * v;
        g = 1e-3 + 0.2 * (1 - Math.pow(Math.tanh(10 * (v - 2.5)), 2)) - 0.03 * k * (v - 1.2) * bump + s.gmin;
      }
      const ieq = i - g * v;
      s.G(a, a, g);
      s.G(a, b, -g);
      s.G(b, a, -g);
      s.G(b, b, g);
      s.I(a, -ieq);
      s.I(b, ieq);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const v = s.x(a) - s.x(b);
      const mode = el.params.mode ?? 'cliff';
      let i;
      if (mode === 'cliff') {
        const vth = el.params.vth ?? 2.0;
        const k = el.params.k ?? 20;
        const amp = el.params.amp ?? 0.02;
        i = amp * (1 + Math.tanh(k * (v - vth))) + s.gmin * v;
      } else {
        const k = el.params.k ?? 8;
        const bump = Math.exp(-Math.pow(v - 1.2, 2) * k);
        i = 1e-3 * v + 0.02 * Math.tanh(10 * (v - 2.5)) + 0.02 + 0.015 * bump + s.gmin * v;
      }
      return { i: [i, -i], p: v * i };
    }
  }
};
