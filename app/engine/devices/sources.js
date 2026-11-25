/**
 * Independent and controlled voltage/current sources (CONTRACT §8.2).
 * Pure ES module — zero DOM dependencies.
 */
import { num } from './_helpers.js';

const MAX_BREAKPOINTS = 10000;

function parsePwlPoints(raw) {
  if (Array.isArray(raw)) {
    const pts = [];
    if (raw.length > 0 && Array.isArray(raw[0])) {
      for (const pair of raw) {
        if (pair.length >= 2) pts.push([num(pair[0], 0), num(pair[1], 0)]);
      }
    } else {
      for (let i = 0; i + 1 < raw.length; i += 2) {
        pts.push([num(raw[i], 0), num(raw[i + 1], 0)]);
      }
    }
    return pts.sort((a, b) => a[0] - b[0]);
  }
  if (typeof raw === 'string') {
    const tokens = raw.trim().split(/[\s,;()[\]]+/).filter(Boolean);
    const pts = [];
    for (let i = 0; i + 1 < tokens.length; i += 2) {
      const t = num(tokens[i], NaN);
      const v = num(tokens[i + 1], NaN);
      if (Number.isFinite(t) && Number.isFinite(v)) pts.push([t, v]);
    }
    return pts.sort((a, b) => a[0] - b[0]);
  }
  return [[0, 0]];
}

function evalSin(p, t, isCurrent) {
  const vo = num(isCurrent ? (p.IO ?? p.VO ?? p.dc ?? 0) : (p.VO ?? p.dc ?? 0), 0);
  const va = num(isCurrent ? (p.IA ?? p.VA ?? 0.01) : (p.VA ?? 5), isCurrent ? 0.01 : 5);
  const f = Math.max(0, num(p.f ?? p.freq, 1000));
  const td = Math.max(0, num(p.td ?? p.TD, 0));
  const theta = Math.max(0, num(p.theta ?? p.THETA, 0));
  const phaseRad = (num(p.phase ?? p.PHASE, 0) * Math.PI) / 180;
  if (t <= td) return vo + va * Math.sin(phaseRad);
  const tau = t - td;
  return vo + va * Math.exp(-theta * tau) * Math.sin(2 * Math.PI * f * tau + phaseRad);
}

function evalPulse(p, t, isCurrent) {
  const v1 = num(isCurrent ? (p.I1 ?? p.V1 ?? p.v1 ?? 0) : (p.V1 ?? p.v1 ?? 0), 0);
  const v2 = num(isCurrent ? (p.I2 ?? p.V2 ?? p.v2 ?? 0.01) : (p.V2 ?? p.v2 ?? 5), isCurrent ? 0.01 : 5);
  const td = Math.max(0, num(p.TD ?? p.td, 0));
  if (t <= td) return v1;

  const tr = Math.max(1e-12, num(p.TR ?? p.tr, 1e-6));
  const tf = Math.max(1e-12, num(p.TF ?? p.tf, 1e-6));
  const pw = Math.max(0, num(p.PW ?? p.pw, 0.5e-3));
  const per = num(p.PER ?? p.per, 1e-3);

  let tl = t - td;
  if (per > 0 && Number.isFinite(per)) {
    tl = tl % per;
    if (tl < 0) tl += per;
  }

  if (tl < tr) return v1 + (v2 - v1) * (tl / tr);
  if (tl < tr + pw) return v2;
  if (tl < tr + pw + tf) return v2 + (v1 - v2) * ((tl - tr - pw) / tf);
  return v1;
}

function pulseBreakpoints(p, tstop, tstart = 0) {
  const td = Math.max(0, num(p.TD ?? p.td, 0));
  const tr = Math.max(1e-12, num(p.TR ?? p.tr, 1e-6));
  const tf = Math.max(1e-12, num(p.TF ?? p.tf, 1e-6));
  const pw = Math.max(0, num(p.PW ?? p.pw, 0.5e-3));
  const per = num(p.PER ?? p.per, 1e-3);
  const winStart = Math.max(0, tstart);
  const out = [];
  if (td > winStart && td <= tstop) out.push(td);

  const periodic = per > 0 && Number.isFinite(per);
  const kStart = periodic ? Math.max(0, Math.floor((winStart - td) / per)) : 0;
  for (let k = kStart; out.length < MAX_BREAKPOINTS; k++) {
    const t0 = periodic ? td + k * per : td;
    if (t0 > tstop) break;
    const pts = [t0, t0 + tr, t0 + tr + pw, t0 + tr + pw + tf];
    for (const pt of pts) {
      if (pt >= winStart && pt <= tstop) out.push(pt);
    }
    if (!periodic) break;
  }
  return out;
}

function evalPwl(el, t) {
  const p = el.params || {};
  if (el._pwlRaw !== p.points) {
    el._pwlRaw = p.points;
    el._pwlPts = parsePwlPoints(p.points);
  }
  const pts = el._pwlPts;
  if (!pts || pts.length === 0) return 0;
  if (t <= pts[0][0]) return pts[0][1];
  const last = pts[pts.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [t0, v0] = pts[i];
    const [t1, v1] = pts[i + 1];
    if (t <= t1) {
      const dt = t1 - t0;
      if (dt <= 0) return v1;
      return v0 + (v1 - v0) * ((t - t0) / dt);
    }
  }
  return last[1];
}

function inferWave(el, forcedWave, isCurrent) {
  if (forcedWave) return forcedWave;
  const p = el.params || {};
  const w = (p.wave ?? p.waveform ?? '').toString().toLowerCase();
  if (w === 'sin' || w === 'sine') return 'sin';
  if (w === 'pulse') return 'pulse';
  if (w === 'pwl') return 'pwl';
  if (w === 'dc') return 'dc';
  if (p.points !== undefined) return 'pwl';
  if (p.PER !== undefined || p.PW !== undefined || p.V2 !== undefined || p.I2 !== undefined) return 'pulse';
  if (p.VA !== undefined || p.VO !== undefined || p.IA !== undefined || p.IO !== undefined) return 'sin';
  return isCurrent ? 'dc' : 'dc';
}

function evalSourceValue(el, s, forcedWave, isCurrent, defaultVal) {
  const p = el.params || {};
  const wave = inferWave(el, forcedWave, isCurrent);
  const t = s.mode === 'tran' ? (s.t ?? 0) : 0;
  let val = 0;
  if (wave === 'sin') val = evalSin(p, t, isCurrent);
  else if (wave === 'pulse') val = evalPulse(p, t, isCurrent);
  else if (wave === 'pwl') val = evalPwl(el, t);
  else val = num(isCurrent ? (p.I ?? p.dc ?? defaultVal) : (p.V ?? p.dc ?? defaultVal), defaultVal);
  return val * (s.srcFactor ?? 1);
}

function sourceBreakpoints(el, tstop, tstart, forcedWave, isCurrent) {
  const p = el.params || {};
  const wave = inferWave(el, forcedWave, isCurrent);
  const winStart = Math.max(0, tstart);
  if (wave === 'sin') {
    const td = Math.max(0, num(p.td ?? p.TD, 0));
    return td > winStart && td <= tstop ? [td] : [];
  }
  if (wave === 'pulse') return pulseBreakpoints(p, tstop, winStart);
  if (wave === 'pwl') {
    if (el._pwlRaw !== p.points) {
      el._pwlRaw = p.points;
      el._pwlPts = parsePwlPoints(p.points);
    }
    return el._pwlPts.map((pt) => pt[0]).filter((t) => t >= winStart && t <= tstop);
  }
  return [];
}

function acPhasor(el, defaultAcMag) {
  const p = el.params || {};
  const mag = num(p.acmag ?? p.ACMAG, defaultAcMag);
  const ph = (num(p.acphase ?? p.ACPHASE, 0) * Math.PI) / 180;
  return { re: mag * Math.cos(ph), im: mag * Math.sin(ph) };
}

function makeVoltageSource(type, forcedWave, { pins = ['p', 'n'], defaultVal = 0, defaultAc = 0, rintKey = null } = {}) {
  return {
    type,
    pins,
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
      const val = type === 'AMMETER' ? 0 : evalSourceValue(el, s, forcedWave, false, defaultVal);
      const rint = rintKey ? Math.max(0, num(el.params?.[rintKey], 0.5)) : 0;

      s.G(p, br, 1);
      s.G(n, br, -1);
      s.G(br, p, 1);
      s.G(br, n, -1);
      if (rint > 0) s.G(br, br, -rint);
      s.I(br, val);
    },
    ac(el, s) {
      const [p, n] = el.n;
      const br = el.br;
      const rint = rintKey ? Math.max(0, num(el.params?.[rintKey], 0.5)) : 0;
      const { re, im } = acPhasor(el, defaultAc);
      s.Gc(p, br, 1, 0);
      s.Gc(n, br, -1, 0);
      s.Gc(br, p, 1, 0);
      s.Gc(br, n, -1, 0);
      if (rint > 0) s.Gc(br, br, -rint, 0);
      if (re !== 0 || im !== 0) s.Ic(br, re, im);
    },
    breakpoints(el, tstop, tstart = 0) {
      if (type === 'AMMETER') return [];
      return sourceBreakpoints(el, tstop, tstart, forcedWave, false);
    },
    probe(el, s) {
      const [p, n] = el.n;
      const iBr = s.x(el.br);
      const v = s.x(p) - s.x(n);
      return { i: [iBr, -iBr], p: v * iBr };
    },
    set(el, key, value) {
      el.params = el.params || {};
      if (key === 'points' || key === 'wave' || key === 'waveform' || typeof value === 'number') {
        el.params[key] = value;
      } else {
        el.params[key] = num(value, value);
      }
      if (key === 'points') el._pwlRaw = undefined;
    },
  };
}

function makeCurrentSource(type, forcedWave, defaultVal = 0) {
  return {
    type,
    pins: ['p', 'n'],
    nonlinear: false,
    branches: 0,
    states: 0,
    setup(el, c) {
      el.n = el.nodes.map(c.node);
    },
    load(el, s) {
      const [p, n] = el.n;
      const cur = evalSourceValue(el, s, forcedWave, true, defaultVal);
      el._cur = cur;
      s.I(p, -cur);
      s.I(n, cur);
    },
    ac(el, s) {
      const [p, n] = el.n;
      const { re, im } = acPhasor(el, 0);
      if (re !== 0 || im !== 0) {
        s.Ic(p, -re, -im);
        s.Ic(n, re, im);
      }
    },
    breakpoints(el, tstop, tstart = 0) {
      return sourceBreakpoints(el, tstop, tstart, forcedWave, true);
    },
    probe(el, s) {
      const [p, n] = el.n;
      const cur = evalSourceValue(el, s, forcedWave, true, defaultVal);
      const v = s.x(p) - s.x(n);
      return { i: [cur, -cur], p: v * cur };
    },
    set(el, key, value) {
      el.params = el.params || {};
      if (key === 'points' || key === 'wave' || key === 'waveform') {
        el.params[key] = value;
      } else {
        el.params[key] = num(value, value);
      }
      if (key === 'points') el._pwlRaw = undefined;
    },
  };
}

function frac(x) {
  const f = x - Math.floor(x);
  return f < 0 ? f + 1 : f;
}

function fgenEvalAtPhase(wave, u, amp, offset, duty) {
  const d = Math.min(0.99, Math.max(0.01, duty));
  const edge = 0.002;
  if (wave === 'sine') {
    return offset + amp * Math.sin(2 * Math.PI * u);
  }
  if (wave === 'square') {
    if (u < d - edge * 0.5) return offset + amp;
    if (u < d + edge * 0.5) {
      const k = (u - (d - edge * 0.5)) / edge;
      return offset + amp * (1 - 2 * k);
    }
    if (u < 1 - edge) return offset - amp;
    const k = (u - (1 - edge)) / edge;
    return offset + amp * (-1 + 2 * k);
  }
  if (wave === 'triangle') {
    if (u < d) return offset + amp * (-1 + (2 * u) / d);
    return offset + amp * (1 - (2 * (u - d)) / (1 - d));
  }
  if (wave === 'saw') {
    if (u < 1 - edge) return offset + amp * (-1 + (2 * u) / (1 - edge));
    const k = (u - (1 - edge)) / edge;
    return offset + amp * (1 - 2 * k);
  }
  return offset + amp * Math.sin(2 * Math.PI * u);
}

export const FGEN = {
  type: 'FGEN',
  pins: ['p', 'n'],
  nonlinear: false,
  branches: 1,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el.br = c.branch(el, 0);
    el._phi = 0;
    el._tAccepted = 0;
  },
  load(el, s) {
    const [p, n] = el.n;
    const br = el.br;
    const pr = el.params || {};
    const wave = (pr.wave ?? 'sine').toString().toLowerCase();
    const amp = num(pr.amp, 5);
    const offset = num(pr.offset, 0);
    const f = Math.max(0, num(pr.f, 1000));
    const duty = num(pr.duty, 0.5);

    let u = 0;
    if (s.mode === 'tran') {
      const t = s.t ?? 0;
      if (s.first && t === 0) {
        el._phi = 0;
        el._tAccepted = 0;
      }
      const dtSince = Math.max(0, t - (el._tAccepted ?? 0));
      u = frac((el._phi ?? 0) + f * dtSince);
      el._phiTrial = u;
      el._tTrial = t;
    } else {
      el._phi = 0;
      el._tAccepted = s.t ?? 0;
      el._phiTrial = 0;
      el._tTrial = s.t ?? 0;
    }

    const val = fgenEvalAtPhase(wave, u, amp, offset, duty) * (s.srcFactor ?? 1);
    s.G(p, br, 1);
    s.G(n, br, -1);
    s.G(br, p, 1);
    s.G(br, n, -1);
    s.I(br, val);
  },
  accept(el, s) {
    if (s.mode === 'tran' && el._phiTrial !== undefined) {
      el._phi = el._phiTrial;
      el._tAccepted = el._tTrial ?? s.t ?? 0;
    }
  },
  ac(el, s) {
    const [p, n] = el.n;
    const br = el.br;
    const { re, im } = acPhasor(el, 0);
    s.Gc(p, br, 1, 0);
    s.Gc(n, br, -1, 0);
    s.Gc(br, p, 1, 0);
    s.Gc(br, n, -1, 0);
    if (re !== 0 || im !== 0) s.Ic(br, re, im);
  },
  breakpoints(el, tstop, tstart = 0) {
    const pr = el.params || {};
    const wave = (pr.wave ?? 'sine').toString().toLowerCase();
    if (wave === 'sine' || wave === 'sin') return [];
    const f = Math.max(0, num(pr.f, 1000));
    if (f <= 0) return [];
    const d = Math.min(0.99, Math.max(0.01, num(pr.duty, 0.5)));
    const edge = 0.002;
    const tBase = el._tAccepted ?? 0;
    const phiBase = el._phi ?? 0;
    const winStart = Math.max(0, tstart);
    const phiStart = phiBase + f * Math.max(0, winStart - tBase);
    const kStart = Math.floor(phiStart);
    const out = [];

    const phases = wave === 'square'
      ? [0, Math.max(0, d - 0.5 * edge), Math.min(1, d + 0.5 * edge), 1 - edge]
      : wave === 'triangle'
        ? [0, d]
        : [0, 1 - edge];

    for (let k = kStart; out.length < MAX_BREAKPOINTS; k++) {
      let anyBeforeStop = false;
      for (let i = 0; i < phases.length; i++) {
        const pt = tBase + (k + phases[i] - phiBase) / f;
        if (pt <= tstop) {
          anyBeforeStop = true;
          if (pt > 0 && pt >= winStart) out.push(pt);
        }
      }
      if (!anyBeforeStop && tBase + (k - phiBase) / f > tstop) break;
    }
    return out;
  },
  probe(el, s) {
    const [p, n] = el.n;
    const iBr = s.x(el.br);
    const v = s.x(p) - s.x(n);
    return { i: [iBr, -iBr], p: v * iBr };
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'wave') el.params.wave = String(value);
    else el.params[key] = num(value, el.params[key]);
  },
};

export const V = makeVoltageSource('V', null, { defaultVal: 0, defaultAc: 0 });
export const VDC = makeVoltageSource('VDC', 'dc', { defaultVal: 5, defaultAc: 0 });
export const BAT = makeVoltageSource('BAT', 'dc', { defaultVal: 9, defaultAc: 0, rintKey: 'Rint' });
export const VSIN = makeVoltageSource('VSIN', 'sin', { defaultVal: 0, defaultAc: 1 });
export const VPULSE = makeVoltageSource('VPULSE', 'pulse', { defaultVal: 0, defaultAc: 0 });
export const VPWL = makeVoltageSource('VPWL', 'pwl', { defaultVal: 0, defaultAc: 0 });
export const AMMETER = makeVoltageSource('AMMETER', 'dc', { pins: ['a', 'b'], defaultVal: 0, defaultAc: 0 });

export const I = makeCurrentSource('I', null, 0);
export const IDC = makeCurrentSource('IDC', 'dc', 0.01);
export const ISIN = makeCurrentSource('ISIN', 'sin', 0);
export const IPULSE = makeCurrentSource('IPULSE', 'pulse', 0);
export const IPWL = makeCurrentSource('IPWL', 'pwl', 0);

export const E = {
  type: 'E',
  pins: ['p', 'n', 'cp', 'cn'],
  nonlinear: false,
  branches: 1,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el.br = c.branch(el, 0);
  },
  load(el, s) {
    const [p, n, cp, cn] = el.n;
    const br = el.br;
    const gain = num(el.params?.gain, 1);
    s.G(p, br, 1);
    s.G(n, br, -1);
    s.G(br, p, 1);
    s.G(br, n, -1);
    s.G(br, cp, -gain);
    s.G(br, cn, gain);
  },
  ac(el, s) {
    const [p, n, cp, cn] = el.n;
    const br = el.br;
    const gain = num(el.params?.gain, 1);
    s.Gc(p, br, 1, 0);
    s.Gc(n, br, -1, 0);
    s.Gc(br, p, 1, 0);
    s.Gc(br, n, -1, 0);
    s.Gc(br, cp, -gain, 0);
    s.Gc(br, cn, gain, 0);
  },
  probe(el, s) {
    const [p, n] = el.n;
    const iBr = s.x(el.br);
    const v = s.x(p) - s.x(n);
    return { i: [iBr, -iBr, 0, 0], p: v * iBr };
  },
  set(el, key, value) {
    if (key === 'gain') {
      el.params = el.params || {};
      el.params.gain = num(value, 1);
    }
  },
};

export const G = {
  type: 'G',
  pins: ['p', 'n', 'cp', 'cn'],
  nonlinear: false,
  branches: 0,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
  },
  load(el, s) {
    const [p, n, cp, cn] = el.n;
    const gm = num(el.params?.gain, 1e-3);
    s.G(p, cp, gm);
    s.G(p, cn, -gm);
    s.G(n, cp, -gm);
    s.G(n, cn, gm);
  },
  ac(el, s) {
    const [p, n, cp, cn] = el.n;
    const gm = num(el.params?.gain, 1e-3);
    s.Gc(p, cp, gm, 0);
    s.Gc(p, cn, -gm, 0);
    s.Gc(n, cp, -gm, 0);
    s.Gc(n, cn, gm, 0);
  },
  probe(el, s) {
    const [p, n, cp, cn] = el.n;
    const gm = num(el.params?.gain, 1e-3);
    const cur = gm * (s.x(cp) - s.x(cn));
    const v = s.x(p) - s.x(n);
    return { i: [cur, -cur, 0, 0], p: v * cur };
  },
  set(el, key, value) {
    if (key === 'gain') {
      el.params = el.params || {};
      el.params.gain = num(value, 1e-3);
    }
  },
};

function getCtrlBranch(el) {
  if (el.ctrlBr !== undefined && el.ctrlBr >= 0) return el.ctrlBr;
  if (el._resolveCtrl) el.ctrlBr = el._resolveCtrl();
  return el.ctrlBr ?? -1;
}

export const F = {
  type: 'F',
  pins: ['p', 'n'],
  nonlinear: false,
  branches: 0,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    const id = () => el.params?.ctrl;
    el._resolveCtrl = c.branchOf
      ? () => c.branchOf(id(), 0)
      : (c.element ? () => c.element(id())?.br ?? -1 : () => -1);
    el.ctrlBr = el._resolveCtrl();
  },
  load(el, s) {
    const [p, n] = el.n;
    const cbr = getCtrlBranch(el);
    if (cbr < 0) return;
    const gain = num(el.params?.gain, 1);
    s.G(p, cbr, gain);
    s.G(n, cbr, -gain);
  },
  ac(el, s) {
    const [p, n] = el.n;
    const cbr = getCtrlBranch(el);
    if (cbr < 0) return;
    const gain = num(el.params?.gain, 1);
    s.Gc(p, cbr, gain, 0);
    s.Gc(n, cbr, -gain, 0);
  },
  probe(el, s) {
    const [p, n] = el.n;
    const cbr = getCtrlBranch(el);
    const gain = num(el.params?.gain, 1);
    const cur = cbr >= 0 ? gain * s.x(cbr) : 0;
    const v = s.x(p) - s.x(n);
    return { i: [cur, -cur], p: v * cur };
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'gain') el.params.gain = num(value, 1);
    else if (key === 'ctrl') {
      el.params.ctrl = String(value);
      el.ctrlBr = el._resolveCtrl ? el._resolveCtrl() : -1;
    }
  },
};

export const H = {
  type: 'H',
  pins: ['p', 'n'],
  nonlinear: false,
  branches: 1,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el.br = c.branch(el, 0);
    const id = () => el.params?.ctrl;
    el._resolveCtrl = c.branchOf
      ? () => c.branchOf(id(), 0)
      : (c.element ? () => c.element(id())?.br ?? -1 : () => -1);
    el.ctrlBr = el._resolveCtrl();
  },
  load(el, s) {
    const [p, n] = el.n;
    const br = el.br;
    const cbr = getCtrlBranch(el);
    const gain = num(el.params?.gain, 1000);
    s.G(p, br, 1);
    s.G(n, br, -1);
    s.G(br, p, 1);
    s.G(br, n, -1);
    if (cbr >= 0) s.G(br, cbr, -gain);
  },
  ac(el, s) {
    const [p, n] = el.n;
    const br = el.br;
    const cbr = getCtrlBranch(el);
    const gain = num(el.params?.gain, 1000);
    s.Gc(p, br, 1, 0);
    s.Gc(n, br, -1, 0);
    s.Gc(br, p, 1, 0);
    s.Gc(br, n, -1, 0);
    if (cbr >= 0) s.Gc(br, cbr, -gain, 0);
  },
  probe(el, s) {
    const [p, n] = el.n;
    const iBr = s.x(el.br);
    const v = s.x(p) - s.x(n);
    return { i: [iBr, -iBr], p: v * iBr };
  },
  set(el, key, value) {
    el.params = el.params || {};
    if (key === 'gain') el.params.gain = num(value, 1000);
    else if (key === 'ctrl') {
      el.params.ctrl = String(value);
      el.ctrlBr = el._resolveCtrl ? el._resolveCtrl() : -1;
    }
  },
};
