/**
 * Probe persistence (doc.probes), world<->screen anchor math,
 * and non-destructive circuit copy builders for DMM resistance (OP) & I-V curve tracing (DC).
 */

const CELL_PX = 20;

export function worldToScreen(pt, view) {
  const vx = view?.x ?? 0;
  const vy = view?.y ?? 0;
  const z = view?.zoom ?? 1;
  return [(pt[0] - vx) * z * CELL_PX, (pt[1] - vy) * z * CELL_PX];
}

export function screenToWorld(pt, view) {
  const vx = view?.x ?? 0;
  const vy = view?.y ?? 0;
  const z = view?.zoom ?? 1;
  const s = z * CELL_PX;
  return [pt[0] / s + vx, pt[1] / s + vy];
}

export function normalizeTarget(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') return { net: raw };
  const t = {};
  if (raw.net != null) t.net = String(raw.net);
  if (raw.netB != null) t.netB = String(raw.netB);
  if (raw.part != null) t.part = String(raw.part);
  if (raw.pin != null) t.pin = String(raw.pin);
  if (Array.isArray(raw.channels)) t.channels = raw.channels.map((c) => ({ ...c }));
  if (Array.isArray(raw.world) && raw.world.length >= 2) t.world = [Number(raw.world[0]), Number(raw.world[1])];
  return t;
}

/**
 * Resolve the world [x, y] anchor coordinate for an instrument target on the schematic.
 * Follows live part transforms when attached to a part or pin.
 */
export function resolveTargetWorld(target, app) {
  if (!target) return null;

  const doc = app?.history?.doc;
  if (target.part && target.pin) {
    if (app?.editor?.pinWorld) {
      const pt = app.editor.pinWorld(target.part, target.pin);
      if (pt) return pt;
    }
    const part = doc?.parts?.find((p) => p.id === target.part);
    if (part && app?.model?.pinWorld) {
      const pt = app.model.pinWorld(part, target.pin);
      if (pt) return pt;
    }
  }

  if (target.part && doc?.parts) {
    const part = doc.parts.find((p) => p.id === target.part);
    if (part && Number.isFinite(part.x) && Number.isFinite(part.y)) {
      return [part.x, part.y];
    }
  }

  if (Array.isArray(target.world) && target.world.length >= 2 && Number.isFinite(target.world[0])) {
    return target.world;
  }

  if (target.net && app?.editor?.wireGeometry) {
    const wires = app.editor.wireGeometry() || [];
    const match = wires.find((w) => w.net === target.net && w.points?.length);
    if (match) {
      const pts = match.points;
      const mid = pts[Math.floor(pts.length / 2)];
      if (mid) return [mid[0], mid[1]];
    }
  }

  // Fallback: locate a wire endpoint or part associated with the net via connectivity
  if (target.net && doc && app?.model?.connectivity) {
    try {
      const conn = app.model.connectivity(doc);
      const netObj = conn.nets.find((n) => n.id === target.net);
      if (netObj?.pins?.length) {
        const firstPin = netObj.pins[0];
        if (app?.editor?.pinWorld) {
          const pt = app.editor.pinWorld(firstPin.part, firstPin.pin);
          if (pt) return pt;
        }
        const part = doc.parts?.find((p) => p.id === firstPin.part);
        if (part && app?.model?.pinWorld) {
          const pt = app.model.pinWorld(part, firstPin.pin);
          if (pt) return pt;
        }
        if (part) return [part.x, part.y];
      }
    } catch {
      // ignore connectivity errors while editing incomplete docs
    }
  }

  return null;
}

/**
 * Case-aware lookup of a net name inside `nets`.
 */
export function resolveNetMatch(nets = [], name) {
  if (!name || !Array.isArray(nets) || !nets.length) return null;
  if (nets.includes(name)) return name;
  const lower = String(name).toLowerCase();
  return nets.find((n) => String(n).toLowerCase() === lower) || null;
}

/**
 * Infer natural (inNet, outNet) pair from circuit sources and net names.
 */
export function inferCircuitSignalNets(app, nets = [], target = {}) {
  const nonGnd = (nets || []).filter((n) => n !== '0');
  const doc = app?.history?.doc;
  let pinNet = app?.session?.topology?.pinNet || null;
  if (!pinNet && doc && app?.model?.connectivity) {
    try { pinNet = app.model.connectivity(doc).pinNet; } catch { /* ignore */ }
  }

  let inNet = resolveNetMatch(nonGnd, target?.netB);
  if (!inNet && doc?.parts && pinNet) {
    const srcOrder = ['VSIN', 'FGEN', 'VPULSE', 'ISIN', 'IPULSE', 'VDC', 'BAT'];
    for (const stype of srcOrder) {
      const src = doc.parts.find((p) => p.type === stype);
      if (!src) continue;
      const candidate = pinNet[`${src.id}.p`] || pinNet[`${src.id}.a`];
      const matched = resolveNetMatch(nonGnd, candidate);
      if (matched) { inNet = matched; break; }
    }
  }
  if (!inNet) {
    inNet = nonGnd.find((n) => /^v?_?in\b/i.test(n)) || nonGnd[0] || 'VIN';
  }

  let outNet = resolveNetMatch(nonGnd, target?.net);
  if (!outNet) {
    outNet = nonGnd.find((n) => n !== inNet && /^v?_?out\b/i.test(n))
      || nonGnd.find((n) => n !== inNet)
      || nonGnd[0]
      || 'VOUT';
  }

  return { inNet, outNet };
}

/**
 * Resolve the two primary pin net IDs for a part (e.g. for across-part voltage/resistance).
 */
export function resolvePartPinNets(partId, app) {
  const doc = app?.history?.doc;
  if (!partId || !doc || !app?.model?.connectivity) return null;
  try {
    const conn = app.model.connectivity(doc);
    const partObj = doc.parts?.find((p) => p.id === partId);
    const catPart = app?.catalog?.part?.(partObj?.type)
      || app?.catalog?.catalog?.[partObj?.type]
      || app?.model?.catalog?.[partObj?.type];
    if (partObj && catPart?.pins?.length >= 2) {
      const netA = conn.pinNet[`${partId}.${catPart.pins[0].id}`];
      const netB = conn.pinNet[`${partId}.${catPart.pins[1].id}`];
      if (netA || netB) return { netA: netA || '0', netB: netB || '0', pinA: catPart.pins[0].id };
    }
    const pinKeys = Object.keys(conn.pinNet).filter((k) => k.startsWith(`${partId}.`));
    if (pinKeys.length >= 2) {
      return {
        netA: conn.pinNet[pinKeys[0]],
        netB: conn.pinNet[pinKeys[1]],
        pinA: pinKeys[0].slice(partId.length + 1),
      };
    }
    if (pinKeys.length === 1) {
      return { netA: conn.pinNet[pinKeys[0]], netB: '0', pinA: pinKeys[0].slice(partId.length + 1) };
    }
  } catch {
    // ignore incomplete docs
  }
  return null;
}

/**
 * Sync probe add/update/remove operations into `doc.probes` via `app.history`.
 */
export function createProbeStore(app) {
  let internalApply = false;

  function getProbes() {
    const doc = app?.history?.doc;
    return Array.isArray(doc?.probes) ? doc.probes : [];
  }

  function upsert(probe) {
    const hist = app?.history;
    if (!hist?.apply || !hist?.doc) return;
    const existing = getProbes().find((p) => p.id === probe.id);
    internalApply = true;
    try {
      if (!existing) {
        hist.apply({ op: 'add', item: structuredClone(probe) });
      } else {
        const ops = [];
        if (JSON.stringify(existing.target) !== JSON.stringify(probe.target)) {
          ops.push({ op: 'set', id: probe.id, path: 'target', value: probe.target });
        }
        if (JSON.stringify(existing.ui) !== JSON.stringify(probe.ui)) {
          ops.push({ op: 'set', id: probe.id, path: 'ui', value: probe.ui });
        }
        if (ops.length === 1) hist.apply(ops[0]);
        else if (ops.length > 1) hist.apply({ op: 'batch', ops });
      }
    } finally {
      internalApply = false;
    }
  }

  function remove(id) {
    const hist = app?.history;
    if (!hist?.apply || !hist?.doc) return;
    if (!getProbes().some((p) => p.id === id)) return;
    internalApply = true;
    try {
      hist.apply({ op: 'remove', id });
    } finally {
      internalApply = false;
    }
  }

  return {
    get isInternal() { return internalApply; },
    getProbes,
    upsert,
    remove,
  };
}

function cloneDocSafe(doc) {
  return JSON.parse(JSON.stringify(doc));
}

function findNetPoint(doc, netId, app) {
  const model = app?.model;
  if (!doc || !model?.connectivity) return null;
  const conn = model.connectivity(doc);
  const net = conn.nets.find((n) => n.id === netId);
  if (!net) return null;
  if (net.wires?.length && doc.wires) {
    const w = doc.wires.find((wi) => wi.id === net.wires[0]);
    if (w?.points?.length) return w.points[0];
  }
  if (net.pins?.length && doc.parts) {
    const pinRef = net.pins[0];
    const p = doc.parts.find((pt) => pt.id === pinRef.part);
    if (p && model.pinWorld) {
      const pt = model.pinWorld(p, pinRef.pin);
      if (pt) return pt;
    }
    const def = app?.catalog?.part?.(p?.type)
      || app?.catalog?.catalog?.[p?.type]
      || model.catalog?.[p?.type];
    const pin = def?.pins?.find((pn) => pn.id === pinRef.pin);
    if (p && pin) {
      return model.transformPoint ? model.transformPoint(p, [pin.x, pin.y]) : [p.x + pin.x, p.y + pin.y];
    }
  }
  return null;
}

/**
 * Measure equivalent resistance between netA and netB (or part pins) by zeroing independent
 * sources on a copy of `doc`, injecting a 1 mA test current, and calling `session.analyze('op')`.
 */
export async function measureResistanceOnCopy(app, target = {}) {
  const session = app?.session;
  if (!session?.analyze) return { ok: false, r: NaN };

  const baseDoc = app?.history?.doc || { format: 'barq', version: 1, parts: [], wires: [] };
  const copy = cloneDocSafe(baseDoc);
  copy.parts = copy.parts || [];
  copy.wires = copy.wires || [];

  // De-energize independent sources in copy (voltage sources -> 0 V, current sources -> 0 A)
  for (const p of copy.parts) {
    p.params = p.params || {};
    if (p.type === 'VDC' || p.type === 'BAT' || p.type === 'VCC') {
      p.params.V = 0;
    } else if (p.type === 'VSIN') {
      p.params.VO = 0; p.params.VA = 0; p.params.acmag = 0;
    } else if (p.type === 'VPULSE') {
      p.params.V1 = 0; p.params.V2 = 0;
    } else if (p.type === 'FGEN') {
      p.params.amp = 0; p.params.offset = 0;
    } else if (p.type === 'IDC') {
      p.params.I = 0;
    }
  }

  let netA = target.net || 'VOUT';
  let netB = target.netB || '0';
  if (target.part) {
    const partNets = resolvePartPinNets(target.part, app);
    if (partNets) {
      netA = partNets.netA;
      netB = partNets.netB;
    }
  }

  if (netA === netB) return { ok: true, r: 0 };

  const iTest = 1e-3; // 1 mA test injection
  const ptA = findNetPoint(baseDoc, netA, app);
  const ptB = netB === '0' ? null : findNetPoint(baseDoc, netB, app);
  const labelA = `__DMM_NA`;
  const labelB = `__DMM_NB`;

  // Attach test labels to exact net grid coordinates when available
  if (ptA) {
    copy.parts.push({ id: '__DMM_LA', type: 'LABEL', x: ptA[0], y: ptA[1], rot: 0, params: { name: labelA } });
  } else {
    copy.parts.push({ id: '__DMM_LA', type: 'LABEL', x: 900, y: 900, rot: 0, params: { name: netA } });
  }

  // Test IDC (pins: p at (910, 898), n at (910, 902)); positive I injects into n
  copy.parts.push({ id: '__DMM_I', type: 'IDC', x: 910, y: 900, rot: 0, params: { I: iTest } });
  copy.parts.push({ id: '__DMM_LA2', type: 'LABEL', x: 910, y: 902, rot: 0, params: { name: ptA ? labelA : netA } });

  if (netB === '0') {
    copy.parts.push({ id: '__DMM_G2', type: 'GND', x: 910, y: 898, rot: 0, params: {} });
  } else if (ptB) {
    copy.parts.push({ id: '__DMM_LB', type: 'LABEL', x: ptB[0], y: ptB[1], rot: 0, params: { name: labelB } });
    copy.parts.push({ id: '__DMM_LB2', type: 'LABEL', x: 910, y: 898, rot: 0, params: { name: labelB } });
    // High-value bleed resistor to ground ensures floating subcircuits converge (rot:0 -> a=(918,900), b=(922,900))
    copy.parts.push({ id: '__DMM_BLEED', type: 'R', x: 920, y: 900, rot: 0, params: { R: 1e10 } });
    copy.parts.push({ id: '__DMM_G3', type: 'GND', x: 918, y: 900, rot: 0, params: {} });
    copy.parts.push({ id: '__DMM_LB3', type: 'LABEL', x: 922, y: 900, rot: 0, params: { name: labelB } });
  } else {
    copy.parts.push({ id: '__DMM_LB2', type: 'LABEL', x: 910, y: 898, rot: 0, params: { name: netB } });
  }

  let actualNetA = ptA ? labelA : netA;
  let actualNetB = netB === '0' ? '0' : (ptB ? labelB : netB);
  if (app?.model?.connectivity) {
    try {
      const copyConn = app.model.connectivity(copy);
      actualNetA = copyConn.pinNet['__DMM_LA2.n'] || actualNetA;
      if (netB !== '0') actualNetB = copyConn.pinNet['__DMM_LB2.n'] || actualNetB;
    } catch {
      // fall through
    }
  }

  const res = await session.analyze('op', { doc: copy });
  if (!res?.ok || !res.v) return { ok: false, r: NaN, vDrop: NaN };

  const vA = res.v[actualNetA] ?? res.v[labelA] ?? res.v[netA];
  const vB = actualNetB === '0' ? 0 : (res.v[actualNetB] ?? res.v[labelB] ?? res.v[netB] ?? 0);
  if (!Number.isFinite(vA) || !Number.isFinite(vB)) return { ok: false, r: NaN, vDrop: NaN };

  const vDrop = vA - vB;
  const r = Math.abs(vDrop) / iTest;
  if (r > 1e8) return { ok: true, r: Infinity, vDrop: Infinity }; // Open circuit OL
  return { ok: true, r, vDrop };
}

/**
 * Build an isolated .barq document copy for DC I-V curve tracing of a semiconductor device.
 */
export function buildCurveCopyDoc(part, stepParamValue = 0) {
  const type = part?.type || 'D';
  const params = structuredClone(part?.params || {});
  const parts = [{ id: 'GND_C', type: 'GND', x: 0, y: 6, rot: 0, params: {} }];
  const wires = [];

  if (type === 'D' || type === 'ZD' || type === 'LED') {
    // VDC p=(0,-2) n=(0,2) at (0,2): p at (0,0), n at (0,4). DUT a=(-2,0), k=(2,0) at (6,0).
    parts.push({ id: '__CURVE_V', type: 'VDC', x: 0, y: 2, rot: 0, params: { V: 0 } });
    parts.push({ id: 'DUT', type, x: 6, y: 0, rot: 0, params });
    wires.push({ id: 'wc1', points: [[0, 0], [4, 0]] });
    wires.push({ id: 'wc2', points: [[8, 0], [8, 4], [0, 4], [0, 6]] });
  } else if (type === 'NPN' || type === 'PNP') {
    // DUT c=(1,-2) b=(-2,0) e=(1,2) at (8,0) -> c=(9,-2), b=(6,0), e=(9,2)
    parts.push({ id: 'DUT', type, x: 8, y: 0, rot: 0, params });
    // Main collector sweep VDC at (14, 0): p=(14,-2), n=(14,2)
    parts.push({ id: '__CURVE_V', type: 'VDC', x: 14, y: 0, rot: 0, params: { V: 0 } });
    // Base current step IDC at (0, 2) rot 180: p=(0,4), n=(0,0); positive I injects into n -> base
    parts.push({ id: '__CURVE_STEP', type: 'IDC', x: 0, y: 2, rot: 180, params: { I: stepParamValue } });
    parts.push({ id: 'GND_B', type: 'GND', x: 0, y: 4, rot: 0, params: {} });
    wires.push({ id: 'wc1', points: [[0, 0], [6, 0]] });
    wires.push({ id: 'wc2', points: [[9, -2], [14, -2]] });
    wires.push({ id: 'wc3', points: [[9, 2], [14, 2]] });
    wires.push({ id: 'wc4', points: [[9, 2], [9, 4], [0, 4], [0, 6]] });
  } else if (type === 'NMOS' || type === 'PMOS') {
    // DUT d=(1,-2) g=(-2,0) s=(1,2) at (8,0) -> d=(9,-2), g=(6,0), s=(9,2)
    parts.push({ id: 'DUT', type, x: 8, y: 0, rot: 0, params });
    parts.push({ id: '__CURVE_V', type: 'VDC', x: 14, y: 0, rot: 0, params: { V: 0 } });
    parts.push({ id: '__CURVE_STEP', type: 'VDC', x: 0, y: 2, rot: 0, params: { V: stepParamValue } });
    parts.push({ id: 'GND_S', type: 'GND', x: 0, y: 4, rot: 0, params: {} });
    wires.push({ id: 'wc1', points: [[0, 0], [6, 0]] });
    wires.push({ id: 'wc2', points: [[9, -2], [14, -2]] });
    wires.push({ id: 'wc3', points: [[9, 2], [14, 2]] });
    wires.push({ id: 'wc4', points: [[9, 2], [9, 4], [0, 4], [0, 6]] });
  }

  return {
    format: 'barq',
    version: 1,
    meta: { title: { ar: 'مسح I–V', en: 'I-V Sweep' }, created: '2026-11-25T00:00:00Z', modified: '2026-11-25T00:00:00Z' },
    parts,
    wires,
    probes: [],
    sim: { mode: 'op' },
  };
}
