/**
 * Local CONTRACT §8.1–§8.2 Analog Engine + Device Model fallback stubs for BARQ Runtime.
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 * Automatically superseded as soon as A02 (`app/engine/analog/index.js`)
 * and A03 (`app/engine/devices/index.js`) are available.
 */

import { makeBilingualError } from './strings.js';

const VT_300 = 0.02585199; // kT/q at 300.15 K
const GMIN_DEFAULT = 1e-12;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function waveformValue(type, params, t) {
  if (type === 'VDC' || type === 'BAT') {
    return Number(params.V ?? params.v ?? 5);
  }
  if (type === 'IDC') {
    return Number(params.I ?? params.i ?? 0);
  }
  if (type === 'VSIN') {
    const vo = Number(params.VO ?? params.vo ?? 0);
    const va = Number(params.VA ?? params.va ?? 5);
    const f = Number(params.f ?? 1000);
    const td = Number(params.td ?? 0);
    const phase = Number(params.phase ?? 0) * (Math.PI / 180);
    if (t < td) return vo + va * Math.sin(phase);
    return vo + va * Math.sin(2 * Math.PI * f * (t - td) + phase);
  }
  if (type === 'VPULSE') {
    const v1 = Number(params.V1 ?? 0);
    const v2 = Number(params.V2 ?? 5);
    const td = Number(params.TD ?? 0);
    const tr = Math.max(1e-12, Number(params.TR ?? 1e-9));
    const tf = Math.max(1e-12, Number(params.TF ?? 1e-9));
    const pw = Number(params.PW ?? 0.5e-3);
    const per = Math.max(tr + tf + pw + 1e-12, Number(params.PER ?? 1e-3));
    if (t < td) return v1;
    const tau = (t - td) % per;
    if (tau < tr) return v1 + (v2 - v1) * (tau / tr);
    if (tau < tr + pw) return v2;
    if (tau < tr + pw + tf) return v2 + (v1 - v2) * ((tau - tr - pw) / tf);
    return v1;
  }
  if (type === 'VPWL') {
    const pts = Array.isArray(params.points) ? params.points : [[0, 0]];
    if (pts.length === 0) return 0;
    if (t <= pts[0][0]) return Number(pts[0][1]) || 0;
    for (let i = 1; i < pts.length; i++) {
      const [t0, v0] = pts[i - 1];
      const [t1, v1] = pts[i];
      if (t <= t1 && t1 > t0) {
        const u = (t - t0) / (t1 - t0);
        return v0 + (v1 - v0) * u;
      }
    }
    return Number(pts[pts.length - 1][1]) || 0;
  }
  if (type === 'FGEN') {
    const wave = params.wave || 'sine';
    const amp = Number(params.amp ?? 5);
    const offset = Number(params.offset ?? 0);
    const f = Math.max(0, Number(params.f ?? 1000));
    const duty = clamp(Number(params.duty ?? 0.5), 0.01, 0.99);
    const phase = ((t * f) % 1 + 1) % 1;
    if (wave === 'square') return offset + (phase < duty ? amp : -amp);
    if (wave === 'triangle') return offset + amp * (1 - 4 * Math.abs(Math.round(phase - 0.25) - (phase - 0.25)));
    if (wave === 'saw' || wave === 'sawtooth') return offset + amp * (2 * phase - 1);
    return offset + amp * Math.sin(2 * Math.PI * phase);
  }
  return 0;
}

function solveDenseReal(n, A, b) {
  const M = new Float64Array(A);
  const x = new Float64Array(b);
  for (let k = 0; k < n; k++) {
    let maxRow = k;
    let maxVal = Math.abs(M[k * n + k]);
    for (let r = k + 1; r < n; r++) {
      const v = Math.abs(M[r * n + k]);
      if (v > maxVal) {
        maxVal = v;
        maxRow = r;
      }
    }
    if (maxVal < 1e-18) return { ok: false, singularRow: k };
    if (maxRow !== k) {
      for (let c = k; c < n; c++) {
        const tmp = M[k * n + c];
        M[k * n + c] = M[maxRow * n + c];
        M[maxRow * n + c] = tmp;
      }
      const tmpB = x[k];
      x[k] = x[maxRow];
      x[maxRow] = tmpB;
    }
    const piv = M[k * n + k];
    for (let r = k + 1; r < n; r++) {
      const factor = M[r * n + k] / piv;
      if (factor === 0) continue;
      for (let c = k + 1; c < n; c++) {
        M[r * n + c] -= factor * M[k * n + c];
      }
      x[r] -= factor * x[k];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let sum = x[r];
    for (let c = r + 1; c < n; c++) sum -= M[r * n + c] * x[c];
    x[r] = sum / M[r * n + r];
  }
  return { ok: true, x };
}

function solveDenseComplex(n, Ar, Ai, br, bi) {
  const Mr = new Float64Array(Ar);
  const Mi = new Float64Array(Ai);
  const xr = new Float64Array(br);
  const xi = new Float64Array(bi);

  for (let k = 0; k < n; k++) {
    let maxRow = k;
    let maxMag = Mr[k * n + k] ** 2 + Mi[k * n + k] ** 2;
    for (let r = k + 1; r < n; r++) {
      const mag = Mr[r * n + k] ** 2 + Mi[r * n + k] ** 2;
      if (mag > maxMag) {
        maxMag = mag;
        maxRow = r;
      }
    }
    if (maxMag < 1e-30) return { ok: false, singularRow: k };
    if (maxRow !== k) {
      for (let c = k; c < n; c++) {
        let tmp = Mr[k * n + c]; Mr[k * n + c] = Mr[maxRow * n + c]; Mr[maxRow * n + c] = tmp;
        tmp = Mi[k * n + c]; Mi[k * n + c] = Mi[maxRow * n + c]; Mi[maxRow * n + c] = tmp;
      }
      let tmp = xr[k]; xr[k] = xr[maxRow]; xr[maxRow] = tmp;
      tmp = xi[k]; xi[k] = xi[maxRow]; xi[maxRow] = tmp;
    }
    const pr = Mr[k * n + k];
    const pi = Mi[k * n + k];
    const denom = pr * pr + pi * pi;
    for (let r = k + 1; r < n; r++) {
      const ar = Mr[r * n + k];
      const ai = Mi[r * n + k];
      const fr = (ar * pr + ai * pi) / denom;
      const fi = (ai * pr - ar * pi) / denom;
      if (fr === 0 && fi === 0) continue;
      for (let c = k + 1; c < n; c++) {
        const cr = Mr[k * n + c];
        const ci = Mi[k * n + c];
        Mr[r * n + c] -= fr * cr - fi * ci;
        Mi[r * n + c] -= fr * ci + fi * cr;
      }
      const xrk = xr[k];
      const xik = xi[k];
      xr[r] -= fr * xrk - fi * xik;
      xi[r] -= fr * xik + fi * xrk;
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let sr = xr[r];
    let si = xi[r];
    for (let c = r + 1; c < n; c++) {
      const mr = Mr[r * n + c];
      const mi = Mi[r * n + c];
      sr -= mr * xr[c] - mi * xi[c];
      si -= mr * xi[c] + mi * xr[c];
    }
    const pr = Mr[r * n + r];
    const pi = Mi[r * n + r];
    const denom = pr * pr + pi * pi;
    xr[r] = (sr * pr + si * pi) / denom;
    xi[r] = (si * pr - sr * pi) / denom;
  }
  return { ok: true, xr, xi };
}

const FAMILY_PARAMS = {
  cmos5: { vol: 0.0, voh: 5.0, rout: 50, rin: 1e7 },
  cmos33: { vol: 0.0, voh: 3.3, rout: 50, rin: 1e7 },
  ttl: { vol: 0.2, voh: 3.4, rout: 80, rin: 1e5 },
};

const LED_VF_PARAMS = {
  red: { is: 1e-18, n: 1.8 },
  yellow: { is: 1e-18, n: 1.9 },
  green: { is: 5e-20, n: 2.0 },
  blue: { is: 2e-22, n: 2.6 },
  white: { is: 2e-22, n: 2.6 },
};

export const stubModels = {
  '1N4148': { kind: 'D', IS: 2.52e-9, N: 1.752, RS: 0.568, CJO: 4e-12 },
  '1N4007': { kind: 'D', IS: 1.4e-8, N: 1.98, RS: 0.04, CJO: 15e-12 },
  '1N4733A': { kind: 'ZD', IS: 1e-14, N: 1.1, RS: 0.5, BV: 5.1, IBV: 0.01 },
};

function makeTwoPinResistor(type = 'R') {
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
      const r = Math.max(1e-6, Number(el.params.R ?? 1000));
      const g = 1 / r;
      const [a, b] = el.n;
      s.G(a, a, g); s.G(b, b, g);
      s.G(a, b, -g); s.G(b, a, -g);
    },
    ac(el, s) {
      const r = Math.max(1e-6, Number(el.params.R ?? 1000));
      const g = 1 / r;
      const [a, b] = el.n;
      s.Gc(a, a, g, 0); s.Gc(b, b, g, 0);
      s.Gc(a, b, -g, 0); s.Gc(b, a, -g, 0);
    },
    probe(el, s) {
      const r = Math.max(1e-6, Number(el.params.R ?? 1000));
      const va = s.x(el.n[0]);
      const vb = s.x(el.n[1]);
      const iab = (va - vb) / r;
      return { i: [iab, -iab], p: (va - vb) * iab };
    },
    set(el, key, value) {
      if (key === 'R') el.params.R = Number(value);
    },
  };
}

function makeDiodeDevice(type) {
  return {
    type,
    pins: ['a', 'k'],
    nonlinear: true,
    branches: 0,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el._vd = 0;
    },
    load(el, s) {
      const [a, k] = el.n;
      const model = stubModels[el.params.model] || {};
      const color = el.params.color || 'red';
      const ledCfg = type === 'LED' ? (LED_VF_PARAMS[color] || LED_VF_PARAMS.red) : null;
      const is = Number(el.params.IS ?? model.IS ?? ledCfg?.is ?? 2.52e-9);
      const n = Number(el.params.N ?? model.N ?? ledCfg?.n ?? 1.75);
      const nvt = n * VT_300;
      const vdRaw = s.x(a) - s.x(k);
      const vcrit = nvt * Math.log(nvt / (Math.SQRT2 * is));
      const vd = s.first ? Math.min(vdRaw, vcrit) : s.pnjlim(vdRaw, el._vd, nvt, vcrit);
      el._vd = vd;

      const expVal = Math.exp(clamp(vd / nvt, -60, 42));
      let id = is * (expVal - 1) + s.gmin * vd;
      let gd = (is / nvt) * expVal + s.gmin;

      if (type === 'ZD') {
        const bv = Number(el.params.BV ?? model.BV ?? 5.1);
        const ibv = Number(el.params.IBV ?? model.IBV ?? 0.01);
        const vrev = -vd - bv;
        if (vrev > -0.5) {
          const revExp = Math.exp(clamp(vrev / VT_300, -40, 35));
          id -= ibv * revExp;
          gd += (ibv / VT_300) * revExp;
        }
      }
      const ieq = id - gd * vd;
      s.G(a, a, gd); s.G(k, k, gd);
      s.G(a, k, -gd); s.G(k, a, -gd);
      s.I(a, -ieq);
      s.I(k, ieq);
    },
    probe(el, s) {
      const [a, k] = el.n;
      const model = stubModels[el.params.model] || {};
      const color = el.params.color || 'red';
      const ledCfg = type === 'LED' ? (LED_VF_PARAMS[color] || LED_VF_PARAMS.red) : null;
      const is = Number(el.params.IS ?? model.IS ?? ledCfg?.is ?? 2.52e-9);
      const n = Number(el.params.N ?? model.N ?? ledCfg?.n ?? 1.75);
      const nvt = n * VT_300;
      const vd = s.x(a) - s.x(k);
      let id = is * (Math.exp(clamp(vd / nvt, -60, 42)) - 1) + GMIN_DEFAULT * vd;
      if (type === 'ZD') {
        const bv = Number(el.params.BV ?? model.BV ?? 5.1);
        const ibv = Number(el.params.IBV ?? model.IBV ?? 0.01);
        const vrev = -vd - bv;
        if (vrev > -0.5) id -= ibv * Math.exp(clamp(vrev / VT_300, -40, 35));
      }
      const p = vd * id;
      const light = type === 'LED' ? clamp(Math.pow(Math.max(0, id) / 0.015, 0.7), 0, 1) : undefined;
      return light !== undefined ? { i: [id, -id], p, light } : { i: [id, -id], p };
    },
    set(el, key, value) {
      el.params[key] = value;
    },
  };
}

function makeVoltageSourceDevice(type) {
  return {
    type,
    pins: ['p', 'n'],
    nonlinear: false,
    branches: 1,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.b = c.branch(el, 0);
    },
    load(el, s) {
      const [p, n] = el.n;
      const br = el.b;
      const val = waveformValue(type, el.params, s.t) * (s.srcFactor ?? 1);
      s.G(p, br, 1); s.G(n, br, -1);
      s.G(br, p, 1); s.G(br, n, -1);
      s.I(br, val);
    },
    ac(el, s) {
      const [p, n] = el.n;
      const br = el.b;
      const acmag = Number(el.params.acmag ?? (type === 'VSIN' || type === 'FGEN' ? 1 : 0));
      s.Gc(p, br, 1, 0); s.Gc(n, br, -1, 0);
      s.Gc(br, p, 1, 0); s.Gc(br, n, -1, 0);
      s.Ic(br, acmag, 0);
    },
    probe(el, s) {
      const [p, n] = el.n;
      const br = el.b;
      const ibr = s.x(br);
      const vp = s.x(p);
      const vn = s.x(n);
      return { i: [ibr, -ibr], p: (vp - vn) * ibr };
    },
    set(el, key, value) {
      el.params[key] = value;
    },
  };
}

export const stubDevices = {
  R: makeTwoPinResistor('R'),
  DIN: {
    type: 'DIN',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) { el.n = el.nodes.map(c.node); },
    load(el, s) {
      const fam = FAMILY_PARAMS[el.params.family || 'cmos5'] || FAMILY_PARAMS.cmos5;
      const g = 1 / fam.rin;
      const [a, b] = el.n;
      s.G(a, a, g); s.G(b, b, g); s.G(a, b, -g); s.G(b, a, -g);
    },
    probe(el, s) {
      const fam = FAMILY_PARAMS[el.params.family || 'cmos5'] || FAMILY_PARAMS.cmos5;
      const va = s.x(el.n[0]);
      const vb = s.x(el.n[1]);
      const i = (va - vb) / fam.rin;
      return { i: [i, -i], p: (va - vb) * i };
    },
  },
  DOUT: {
    type: 'DOUT',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) { el.n = el.nodes.map(c.node); },
    load(el, s) {
      const fam = FAMILY_PARAMS[el.params.family || 'cmos5'] || FAMILY_PARAMS.cmos5;
      const lvl = el.params.level;
      if (lvl === 3 || lvl === 'Z' || lvl === 'z') {
        const g = s.gmin;
        const [a, b] = el.n;
        s.G(a, a, g); s.G(b, b, g); s.G(a, b, -g); s.G(b, a, -g);
        return;
      }
      const vth = lvl === 1 || lvl === true ? fam.voh : lvl === 2 || lvl === 'X' ? (fam.vol + fam.voh) * 0.5 : fam.vol;
      const g = 1 / fam.rout;
      const [a, b] = el.n;
      s.G(a, a, g); s.G(b, b, g); s.G(a, b, -g); s.G(b, a, -g);
      s.I(a, vth * g);
      s.I(b, -vth * g);
    },
    probe(el, s) {
      const fam = FAMILY_PARAMS[el.params.family || 'cmos5'] || FAMILY_PARAMS.cmos5;
      const lvl = el.params.level;
      if (lvl === 3 || lvl === 'Z' || lvl === 'z') return { i: [0, 0], p: 0 };
      const vth = lvl === 1 || lvl === true ? fam.voh : lvl === 2 || lvl === 'X' ? (fam.vol + fam.voh) * 0.5 : fam.vol;
      const va = s.x(el.n[0]);
      const vb = s.x(el.n[1]);
      const i = (va - vb - vth) / fam.rout;
      return { i: [i, -i], p: (va - vb) * i };
    },
    set(el, key, value) {
      if (key === 'level') el.params.level = value;
      else el.params[key] = value;
    },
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
      el.ic = Number(el.params.ic ?? 0);
    },
    load(el, s) {
      const [a, b] = el.n;
      const cap = Math.max(1e-15, Number(el.params.C ?? 1e-6));
      if (s.mode === 'dcop' || s.mode === 'dcsweep') {
        s.G(a, a, s.gmin); s.G(b, b, s.gmin);
        s.G(a, b, -s.gmin); s.G(b, a, -s.gmin);
        return;
      }
      const v = s.x(a) - s.x(b);
      const { geq, ceq } = s.integrate(el, el.qSlot, cap * v, cap);
      s.G(a, a, geq); s.G(b, b, geq);
      s.G(a, b, -geq); s.G(b, a, -geq);
      s.I(a, -ceq);
      s.I(b, ceq);
    },
    ac(el, s) {
      const [a, b] = el.n;
      const cap = Math.max(1e-15, Number(el.params.C ?? 1e-6));
      const bIm = s.omega * cap;
      s.Gc(a, a, 0, bIm); s.Gc(b, b, 0, bIm);
      s.Gc(a, b, 0, -bIm); s.Gc(b, a, 0, -bIm);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const cap = Math.max(1e-15, Number(el.params.C ?? 1e-6));
      if (s.mode === 'dcop' || s.dt <= 0) return { i: [0, 0], p: 0 };
      const v = s.x(a) - s.x(b);
      const vo = s.xo(a) - s.xo(b);
      const ic = cap * (v - vo) / s.dt;
      return { i: [ic, -ic], p: v * ic };
    },
    set(el, key, value) {
      if (key === 'C') el.params.C = Number(value);
    },
  },
  CPOL: null,
  L: {
    type: 'L',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 1,
    states: 1,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
      el.b = c.branch(el, 0);
      el.fSlot = c.state(el, 0);
    },
    load(el, s) {
      const [a, b] = el.n;
      const br = el.b;
      const Lval = Math.max(1e-12, Number(el.params.L ?? 1e-3));
      const Rs = Math.max(0, Number(el.params.Rs ?? 1e-3));
      s.G(a, br, 1); s.G(b, br, -1);
      s.G(br, a, 1); s.G(br, b, -1);
      if (s.mode === 'dcop' || s.mode === 'dcsweep') {
        s.G(br, br, -Math.max(1e-6, Rs));
        return;
      }
      const il = s.x(br);
      const { geq, ceq } = s.integrate(el, el.fSlot, Lval * il, Lval);
      s.G(br, br, -(Rs + geq));
      s.I(br, -ceq);
    },
    ac(el, s) {
      const [a, b] = el.n;
      const br = el.b;
      const Lval = Math.max(1e-12, Number(el.params.L ?? 1e-3));
      const Rs = Math.max(0, Number(el.params.Rs ?? 1e-3));
      s.Gc(a, br, 1, 0); s.Gc(b, br, -1, 0);
      s.Gc(br, a, 1, 0); s.Gc(br, b, -1, 0);
      s.Gc(br, br, -Rs, -s.omega * Lval);
    },
    probe(el, s) {
      const [a, b] = el.n;
      const ibr = s.x(el.b);
      return { i: [ibr, -ibr], p: (s.x(a) - s.x(b)) * ibr };
    },
    set(el, key, value) { el.params[key] = Number(value); },
  },
  VDC: makeVoltageSourceDevice('VDC'),
  BAT: makeVoltageSourceDevice('BAT'),
  VSIN: makeVoltageSourceDevice('VSIN'),
  VPULSE: makeVoltageSourceDevice('VPULSE'),
  VPWL: makeVoltageSourceDevice('VPWL'),
  FGEN: makeVoltageSourceDevice('FGEN'),
  AMMETER: {
    type: 'AMMETER',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 1,
    states: 0,
    setup(el, c) { el.n = el.nodes.map(c.node); el.b = c.branch(el, 0); },
    load(el, s) {
      const [a, b] = el.n;
      const br = el.b;
      s.G(a, br, 1); s.G(b, br, -1);
      s.G(br, a, 1); s.G(br, b, -1);
    },
    probe(el, s) {
      const ibr = s.x(el.b);
      return { i: [ibr, -ibr], p: 0 };
    },
  },
  IDC: {
    type: 'IDC',
    pins: ['p', 'n'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) { el.n = el.nodes.map(c.node); },
    load(el, s) {
      const val = waveformValue('IDC', el.params, s.t) * (s.srcFactor ?? 1);
      s.I(el.n[0], -val);
      s.I(el.n[1], val);
    },
    probe(el) {
      const val = waveformValue('IDC', el.params, 0);
      return { i: [-val, val], p: 0 };
    },
    set(el, key, value) { el.params[key] = Number(value); },
  },
  SW: {
    type: 'SW',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) { el.n = el.nodes.map(c.node); },
    load(el, s) {
      const closed = Boolean(el.params.closed);
      const g = closed ? 1 / 0.01 : 1e-9;
      const [a, b] = el.n;
      s.G(a, a, g); s.G(b, b, g); s.G(a, b, -g); s.G(b, a, -g);
    },
    probe(el, s) {
      const closed = Boolean(el.params.closed);
      const g = closed ? 1 / 0.01 : 1e-9;
      const va = s.x(el.n[0]);
      const vb = s.x(el.n[1]);
      const i = (va - vb) * g;
      return { i: [i, -i], p: (va - vb) * i };
    },
    set(el, key, value) {
      if (key === 'closed') el.params.closed = Boolean(value);
      else el.params[key] = value;
    },
  },
  PB: null,
  D: makeDiodeDevice('D'),
  ZD: makeDiodeDevice('ZD'),
  LED: makeDiodeDevice('LED'),
  LAMP: {
    type: 'LAMP',
    pins: ['a', 'b'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) { el.n = el.nodes.map(c.node); },
    load(el, s) {
      const vr = Math.max(0.5, Number(el.params.Vr ?? 6));
      const pr = Math.max(0.01, Number(el.params.Pr ?? 1.2));
      const rNom = (vr * vr) / pr;
      const g = 1 / rNom;
      const [a, b] = el.n;
      s.G(a, a, g); s.G(b, b, g); s.G(a, b, -g); s.G(b, a, -g);
    },
    probe(el, s) {
      const vr = Math.max(0.5, Number(el.params.Vr ?? 6));
      const pr = Math.max(0.01, Number(el.params.Pr ?? 1.2));
      const rNom = (vr * vr) / pr;
      const va = s.x(el.n[0]);
      const vb = s.x(el.n[1]);
      const i = (va - vb) / rNom;
      const p = (va - vb) * i;
      return { i: [i, -i], p, light: clamp(Math.pow(Math.max(0, p) / pr, 0.6), 0, 1) };
    },
    set(el, key, value) { el.params[key] = value; },
  },
  OA: {
    type: 'OA',
    pins: ['inp', 'inn', 'out'],
    nonlinear: true,
    branches: 1,
    states: 0,
    setup(el, c) { el.n = el.nodes.map(c.node); el.b = c.branch(el, 0); },
    load(el, s) {
      const [inp, inn, out] = el.n;
      const br = el.b;
      const gain = 1e5;
      const vPlus = Number(el.params.Vpos ?? el.params.vp ?? 15);
      const vMinus = Number(el.params.Vneg ?? el.params.vn ?? -15);
      const vdiff = s.x(inp) - s.x(inn);
      const vTarget = gain * vdiff;
      s.G(out, br, 1);
      s.G(br, out, 1);
      if (vTarget > vPlus) {
        s.I(br, vPlus);
      } else if (vTarget < vMinus) {
        s.I(br, vMinus);
      } else {
        s.G(br, inp, -gain);
        s.G(br, inn, gain);
      }
      // Huge input impedance
      s.G(inp, inp, 1e-9);
      s.G(inn, inn, 1e-9);
    },
    probe(el, s) {
      const br = el.b;
      const io = s.x(br);
      return { i: [0, 0, io], p: Math.abs(s.x(el.n[2]) * io) };
    },
  },
};
stubDevices.CPOL = { ...stubDevices.C, type: 'CPOL' };
stubDevices.PB = { ...stubDevices.SW, type: 'PB' };
stubDevices.OPAMP = stubDevices.OA;

/**
 * Create a stub MNA circuit matching CONTRACT §8.1.
 * Supports arbitrary CONTRACT §8.2 device definitions via opts.devices.
 */
export function stubCreateCircuit(analogNetlist, opts = {}) {
  const devReg = opts.devices || stubDevices;
  const rawNodes = Array.isArray(analogNetlist?.nodes) ? analogNetlist.nodes : ['0'];
  const nodeOrder = rawNodes.filter((n) => n !== '0');
  const nodeIndex = new Map([['0', -1]]);
  nodeOrder.forEach((n, idx) => nodeIndex.set(n, idx));

  const elements = (analogNetlist?.elements || []).map((raw) => {
    const dev = devReg[raw.type] || stubDevices[raw.type] || makeTwoPinResistor(raw.type);
    const nodes = [...(raw.nodes || [])];
    for (const nd of nodes) {
      if (!nodeIndex.has(nd)) {
        nodeIndex.set(nd, nodeOrder.length);
        nodeOrder.push(nd);
      }
    }
    return {
      id: raw.id,
      type: raw.type,
      part: raw.part || raw.id,
      nodes,
      params: { ...(raw.params || {}) },
      dev,
      n: [],
      branches: [],
      states: [],
    };
  });

  const N = nodeOrder.length;
  let branchCount = 0;
  let stateCount = 0;
  const ctxSetup = {
    node: (name) => (nodeIndex.has(name) ? nodeIndex.get(name) : -1),
    branch: (el, k) => {
      const row = N + branchCount++;
      el.branches[k] = row;
      return row;
    },
    state: (el, k) => {
      const slot = stateCount++;
      el.states[k] = slot;
      return slot;
    },
  };

  for (const el of elements) {
    el.dev.setup?.(el, ctxSetup);
    if (!el.n || el.n.length === 0) {
      el.n = el.nodes.map(ctxSetup.node);
    }
  }

  const size = N + branchCount;
  const pinOrder = [];
  for (const el of elements) {
    const pins = el.dev.pins || el.nodes.map((_, idx) => String(idx));
    for (let k = 0; k < el.nodes.length; k++) {
      pinOrder.push([el.id, k, pins[k] ?? String(k)]);
    }
  }

  function makeStampContext(mode, t, dt, xVec, xoVec, s0, s1, A, b, gmin, srcFactor, first, nonconRef, omega = 0) {
    const readVec = (vec, i) => (i < 0 || i >= vec.length ? 0 : vec[i]);
    return {
      mode,
      t,
      dt,
      method: 'be',
      order: 1,
      omega,
      gmin,
      srcFactor,
      first,
      G(i, j, val) {
        if (i < 0 || j < 0 || !Number.isFinite(val)) return;
        A[i * size + j] += val;
      },
      I(i, cur) {
        if (i < 0 || !Number.isFinite(cur)) return;
        b[i] += cur;
      },
      Gc() {},
      Ic() {},
      x: (i) => readVec(xVec, i),
      xo: (i) => readVec(xoVec, i),
      state0: (slot) => s0[slot] ?? 0,
      state1: (slot) => s1[slot] ?? 0,
      integrate(el, slot, q, dqdv = 0) {
        s0[slot] = q;
        if (dt <= 0) return { geq: 0, ceq: 0 };
        const geq = dqdv / dt;
        const varGuess = el.type === 'L' ? readVec(xVec, el.b) : (readVec(xVec, el.n[0]) - readVec(xVec, el.n[1]));
        const ceq = (q - (s1[slot] ?? 0)) / dt - geq * varGuess;
        return { geq, ceq };
      },
      pnjlim(vnew, vold, vt, vcrit) {
        if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
          nonconRef.flag = true;
          if (vold > 0) {
            const arg = 1 + (vnew - vold) / vt;
            if (arg > 0) return vold + vt * Math.log(arg);
          }
          return vt * Math.log(Math.max(1e-12, vnew / vt));
        }
        return vnew;
      },
      fetlim(vnew, vold, vto) {
        const dv = vnew - vold;
        if (Math.abs(dv) > 2) return vold + Math.sign(dv) * 2;
        return vnew;
      },
      vt: () => VT_300,
      noncon: () => { nonconRef.flag = true; },
    };
  }

  function solveSystem(mode, t, dt, xInit, xoVec, s0, s1) {
    if (size === 0) {
      return { ok: true, x: new Float64Array(0), iters: 0, method: 'newton' };
    }
    const hasNL = elements.some((el) => el.dev.nonlinear);
    const maxIters = hasNL ? 80 : 2;
    let x = new Float64Array(xInit);
    const A = new Float64Array(size * size);
    const b = new Float64Array(size);
    const gmin = GMIN_DEFAULT;

    for (let iter = 0; iter < maxIters; iter++) {
      A.fill(0);
      b.fill(0);
      for (let i = 0; i < N; i++) A[i * size + i] += gmin;
      const nonconRef = { flag: false };
      const s = makeStampContext(mode, t, dt, x, xoVec, s0, s1, A, b, gmin, 1, iter === 0, nonconRef);
      for (const el of elements) {
        el.dev.load?.(el, s);
      }
      const sol = solveDenseReal(size, A, b);
      if (!sol.ok) {
        const row = sol.singularRow;
        const culprit = row < N ? [nodeOrder[row]] : [];
        return {
          ...makeBilingualError('E_SINGULAR', null, culprit, null, culprit),
          ok: false,
          elements: elements.filter((el) => el.nodes.some((nd) => culprit.includes(nd))).map((e) => e.id),
        };
      }
      let maxDiff = 0;
      for (let i = 0; i < size; i++) {
        const d = Math.abs(sol.x[i] - x[i]);
        if (d > maxDiff) maxDiff = d;
      }
      x = sol.x;
      if (!hasNL || (!nonconRef.flag && maxDiff < 1e-6)) {
        if (dt > 0) {
          // Refresh state0 (s0) at converged solution x and notify device accept() hooks
          const sAccept = makeStampContext(
            mode, t, dt, x, xoVec, s0, s1,
            new Float64Array(size * size), new Float64Array(size),
            gmin, 1, false, { flag: false }
          );
          for (const el of elements) {
            el.dev.load?.(el, sAccept);
            el.dev.accept?.(el, sAccept);
          }
        }
        return { ok: true, x, iters: iter + 1, method: 'newton' };
      }
    }
    return { ok: true, x, iters: maxIters, method: 'newton' };
  }

  function extractMaps(xVec, xoVec, mode, t, dt, s0, s1) {
    const v = { '0': 0 };
    for (let i = 0; i < N; i++) v[nodeOrder[i]] = xVec[i];
    const iMap = {};
    const pMap = {};
    const probeCtx = makeStampContext(mode, t, dt, xVec, xoVec, s0, s1, new Float64Array(0), new Float64Array(0), GMIN_DEFAULT, 1, false, { flag: false });
    for (const el of elements) {
      const pr = el.dev.probe?.(el, probeCtx) || { i: el.nodes.map(() => 0), p: 0 };
      iMap[el.id] = pr.i?.[0] ?? 0;
      pMap[el.id] = pr.p ?? 0;
    }
    return { v, i: iMap, p: pMap };
  }

  function runOp() {
    const s0 = new Float64Array(stateCount);
    const s1 = new Float64Array(stateCount);
    const res = solveSystem('dcop', 0, 0, new Float64Array(size), new Float64Array(size), s0, s1);
    if (!res.ok) return res;
    const maps = extractMaps(res.x, res.x, 'dcop', 0, 0, s0, s1);
    return { ok: true, ...maps, iters: res.iters, method: res.method };
  }

  function runTran({ tstop = 1e-3, tstep = 1e-5, tmax, uic = false } = {}) {
    const dtBase = Math.min(tstep, tmax || tstep);
    const steps = Math.max(1, Math.min(20000, Math.ceil(tstop / dtBase)));
    const dt = tstop / steps;
    const tArr = new Float64Array(steps + 1);
    const vOut = { '0': new Float64Array(steps + 1) };
    for (const nd of nodeOrder) vOut[nd] = new Float64Array(steps + 1);
    const iOut = {};
    for (const el of elements) iOut[el.id] = new Float64Array(steps + 1);

    const s0 = new Float64Array(stateCount);
    const s1 = new Float64Array(stateCount);
    let xo = new Float64Array(size);
    if (!uic) {
      const op = solveSystem('dcop', 0, 0, xo, xo, s0, s1);
      if (!op.ok) return op;
      xo = op.x;
      for (const el of elements) {
        if (el.type === 'C' || el.type === 'CPOL') {
          const cap = Math.max(1e-15, Number(el.params.C ?? 1e-6));
          const va = el.n[0] >= 0 ? xo[el.n[0]] : 0;
          const vb = el.n[1] >= 0 ? xo[el.n[1]] : 0;
          s1[el.qSlot] = cap * (va - vb);
        } else if (el.type === 'L') {
          const lval = Math.max(1e-12, Number(el.params.L ?? 1e-3));
          s1[el.fSlot] = lval * xo[el.b];
        }
      }
    } else {
      for (const el of elements) {
        if (el.type === 'C' || el.type === 'CPOL') {
          const cap = Math.max(1e-15, Number(el.params.C ?? 1e-6));
          s1[el.qSlot] = cap * Number(el.params.ic ?? 0);
        }
      }
    }

    const record = (k, t, xVec) => {
      tArr[k] = t;
      for (let j = 0; j < N; j++) vOut[nodeOrder[j]][k] = xVec[j];
      const probeCtx = makeStampContext('tran', t, dt, xVec, xo, s0, s1, new Float64Array(0), new Float64Array(0), GMIN_DEFAULT, 1, false, { flag: false });
      for (const el of elements) {
        const pr = el.dev.probe?.(el, probeCtx);
        iOut[el.id][k] = pr?.i?.[0] ?? 0;
      }
    };

    record(0, 0, xo);
    for (let k = 1; k <= steps; k++) {
      const t = k * dt;
      const res = solveSystem('tran', t, dt, xo, xo, s0, s1);
      if (!res.ok) return res;
      record(k, t, res.x);
      xo = res.x;
      s1.set(s0);
    }
    return { ok: true, t: tArr, v: vOut, i: iOut, stats: { steps } };
  }

  function runAc({ fstart = 1, fstop = 1e6, points = 50, sweep = 'dec' } = {}) {
    const op = solveSystem('dcop', 0, 0, new Float64Array(size), new Float64Array(size), new Float64Array(stateCount), new Float64Array(stateCount));
    if (!op.ok) return op;
    if (size === 0) return { ok: true, f: new Float64Array(0), v: {} };

    const freqs = [];
    if (sweep === 'lin') {
      const count = Math.max(2, points);
      for (let k = 0; k < count; k++) freqs.push(fstart + ((fstop - fstart) * k) / (count - 1));
    } else {
      const decades = Math.max(0.1, Math.log10(Math.max(1e-9, fstop) / Math.max(1e-9, fstart)));
      const totalPts = Math.max(2, Math.round(points * decades));
      for (let k = 0; k <= totalPts; k++) {
        freqs.push(fstart * Math.pow(fstop / fstart, k / totalPts));
      }
    }
    const fArr = Float64Array.from(freqs);
    const vOut = { '0': { re: new Float64Array(fArr.length), im: new Float64Array(fArr.length) } };
    for (const nd of nodeOrder) {
      vOut[nd] = { re: new Float64Array(fArr.length), im: new Float64Array(fArr.length) };
    }
    const Ar = new Float64Array(size * size);
    const Ai = new Float64Array(size * size);
    const br = new Float64Array(size);
    const bi = new Float64Array(size);

    for (let k = 0; k < fArr.length; k++) {
      const omega = 2 * Math.PI * fArr[k];
      Ar.fill(0); Ai.fill(0); br.fill(0); bi.fill(0);
      for (let i = 0; i < N; i++) Ar[i * size + i] += GMIN_DEFAULT;
      const acCtx = {
        mode: 'ac',
        omega,
        gmin: GMIN_DEFAULT,
        Gc(i, j, re, im = 0) {
          if (i < 0 || j < 0) return;
          Ar[i * size + j] += re;
          Ai[i * size + j] += im;
        },
        Ic(i, re, im = 0) {
          if (i < 0) return;
          br[i] += re;
          bi[i] += im;
        },
        G(i, j, re) { this.Gc(i, j, re, 0); },
        I(i, re) { this.Ic(i, re, 0); },
        x: (i) => (i < 0 ? 0 : op.x[i]),
      };
      for (const el of elements) {
        if (el.dev.ac) el.dev.ac(el, acCtx);
        else {
          el.dev.load?.(el, {
            ...acCtx, t: 0, dt: 0, srcFactor: 0, first: true,
            xo: acCtx.x, state0: () => 0, state1: () => 0,
            integrate: () => ({ geq: 0, ceq: 0 }),
            noncon: () => {}, pnjlim: (v) => v, fetlim: (v) => v, vt: () => VT_300,
          });
        }
      }
      const sol = solveDenseComplex(size, Ar, Ai, br, bi);
      if (!sol.ok) return { ...makeBilingualError('E_SINGULAR'), ok: false };
      for (let j = 0; j < N; j++) {
        vOut[nodeOrder[j]].re[k] = sol.xr[j];
        vOut[nodeOrder[j]].im[k] = sol.xi[j];
      }
    }
    return { ok: true, f: fArr, v: vOut };
  }

  function runDc({ source, start = 0, stop = 5, step = 0.1 } = {}) {
    const srcEl = elements.find((el) => el.id === source || el.part === source);
    if (!srcEl) {
      return { ...makeBilingualError('E_ANALYSIS', null, source ? [source] : []), ok: false };
    }
    const origV = srcEl.params.V;
    const origI = srcEl.params.I;
    const dir = stop >= start ? 1 : -1;
    const stepAbs = Math.max(1e-9, Math.abs(step));
    const xs = [];
    for (let val = start; dir > 0 ? val <= stop + 1e-12 : val >= stop - 1e-12; val += dir * stepAbs) {
      xs.push(val);
      if (xs.length > 5000) break;
    }
    const xArr = Float64Array.from(xs);
    const vOut = { '0': new Float64Array(xs.length) };
    for (const nd of nodeOrder) vOut[nd] = new Float64Array(xs.length);
    const iOut = {};
    for (const el of elements) iOut[el.id] = new Float64Array(xs.length);

    let guess = new Float64Array(size);
    const s0 = new Float64Array(stateCount);
    const s1 = new Float64Array(stateCount);
    for (let k = 0; k < xs.length; k++) {
      if (srcEl.type === 'IDC') srcEl.params.I = xs[k];
      else srcEl.params.V = xs[k];
      const res = solveSystem('dcsweep', 0, 0, guess, guess, s0, s1);
      if (!res.ok) {
        srcEl.params.V = origV;
        srcEl.params.I = origI;
        return res;
      }
      guess = res.x;
      for (let j = 0; j < N; j++) vOut[nodeOrder[j]][k] = res.x[j];
      const probeCtx = makeStampContext('dcsweep', 0, 0, res.x, res.x, s0, s1, new Float64Array(0), new Float64Array(0), GMIN_DEFAULT, 1, false, { flag: false });
      for (const el of elements) {
        iOut[el.id][k] = el.dev.probe?.(el, probeCtx)?.i?.[0] ?? 0;
      }
    }
    srcEl.params.V = origV;
    srcEl.params.I = origI;
    return { ok: true, x: xArr, v: vOut, i: iOut };
  }

  function realtime({ tmax = 1e-3, initialState } = {}) {
    let t = Number(initialState?.t ?? 0);
    let lastDt = 0;
    const s0 = new Float64Array(stateCount);
    const s1 = new Float64Array(stateCount);
    let x = new Float64Array(size);
    let xo = new Float64Array(size);

    if (initialState?.v) {
      for (let i = 0; i < N; i++) {
        const val = initialState.v[nodeOrder[i]];
        if (Number.isFinite(val)) {
          x[i] = val;
          xo[i] = val;
        }
      }
    } else {
      const op = solveSystem('dcop', 0, 0, x, xo, s0, s1);
      if (op.ok) {
        x = op.x;
        xo = new Float64Array(op.x);
      }
    }

    for (const el of elements) {
      if (el.type === 'C' || el.type === 'CPOL') {
        const cap = Math.max(1e-15, Number(el.params.C ?? 1e-6));
        const va = el.n[0] >= 0 ? xo[el.n[0]] : 0;
        const vb = el.n[1] >= 0 ? xo[el.n[1]] : 0;
        const initV = initialState?.v ? (va - vb) : Number(el.params.ic ?? (va - vb));
        s1[el.qSlot] = cap * initV;
        s0[el.qSlot] = s1[el.qSlot];
      } else if (el.type === 'L') {
        const lval = Math.max(1e-12, Number(el.params.L ?? 1e-3));
        s1[el.fSlot] = lval * (el.b >= 0 ? xo[el.b] : 0);
        s0[el.fSlot] = s1[el.fSlot];
      }
    }

    const vBuf = new Float64Array(N);
    const iBuf = new Float64Array(elements.length);
    const pBuf = new Float64Array(elements.length);
    const pinIBuf = new Float64Array(pinOrder.length);
    const elemMap = new Map(elements.map((e) => [e.id, e]));

    function refreshBuffers(dtUsed) {
      for (let j = 0; j < N; j++) vBuf[j] = x[j];
      const probeCtx = makeStampContext(dtUsed > 0 ? 'tran' : 'dcop', t, dtUsed, x, xo, s0, s1, new Float64Array(0), new Float64Array(0), GMIN_DEFAULT, 1, false, { flag: false });
      let pinOffset = 0;
      for (let ei = 0; ei < elements.length; ei++) {
        const el = elements[ei];
        const pr = el.dev.probe?.(el, probeCtx) || { i: el.nodes.map(() => 0), p: 0 };
        iBuf[ei] = pr.i?.[0] ?? 0;
        pBuf[ei] = pr.p ?? 0;
        for (let pk = 0; pk < el.nodes.length; pk++) {
          pinIBuf[pinOffset++] = pr.i?.[pk] ?? 0;
        }
        el.lastProbe = pr;
      }
    }
    refreshBuffers(0);

    return {
      nodeOrder: [...nodeOrder],
      elemOrder: elements.map((e) => e.id),
      pinOrder: pinOrder.map(([eid, pidx]) => [eid, pidx]),
      advance(dtSim) {
        if (!(dtSim > 0)) return { t, ok: true };
        const subMax = Math.max(1e-9, tmax || dtSim);
        const nSub = Math.max(1, Math.min(200, Math.ceil(dtSim / subMax)));
        const h = dtSim / nSub;
        for (let k = 0; k < nSub; k++) {
          const tNext = t + h;
          const res = solveSystem('tran', tNext, h, x, xo, s0, s1);
          if (!res.ok) return res;
          xo = x;
          x = res.x;
          s1.set(s0);
          t = tNext;
          lastDt = h;
        }
        refreshBuffers(lastDt);
        return { t, ok: true };
      },
      state() {
        return {
          t,
          v: new Float64Array(vBuf),
          i: new Float64Array(iBuf),
          p: new Float64Array(pBuf),
          pinI: new Float64Array(pinIBuf),
        };
      },
      setParam(elemId, key, value) {
        const el = elemMap.get(elemId);
        if (!el) return;
        if (el.dev.set) el.dev.set(el, key, value);
        else el.params[key] = value;
      },
      probe(elemId) {
        const el = elemMap.get(elemId);
        return el?.lastProbe || null;
      },
    };
  }

  return {
    op: runOp,
    tran: runTran,
    ac: runAc,
    dc: runDc,
    realtime,
  };
}
