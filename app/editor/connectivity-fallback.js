/**
 * Pure CONTRACT §4 connectivity resolver (used when `app.model.connectivity`
 * is not yet available or in standalone editor tests).
 *
 * Uses exact integer grid coincidence + T-junction wire-endpoint rule +
 * GND -> '0' + equal LABEL merging + deterministic N001.. naming.
 */

import { part as getPartDef } from '../catalog/catalog.js';
import { pinWorldPos } from '../model/doc.js';
import { pointOnSegmentInterior } from './geometry.js';

function ptKey(x, y) {
  return `${x},${y}`;
}

export function computeConnectivity(doc, catalogOverride = null) {
  const parts = doc?.parts ?? [];
  const wires = doc?.wires ?? [];
  const lookupPart = catalogOverride?.part ?? ((t) => catalogOverride?.[t] ?? getPartDef(t));

  // Disjoint set union over connected items:
  // Nodes represent either a pin (`pin:${partId}.${pinId}`) or a wire (`wire:${wireId}`)
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    let cur = x;
    while (cur !== r) {
      const nxt = parent.get(cur);
      parent.set(cur, r);
      cur = nxt;
    }
    return r;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  // Grid point -> list of item node keys touching it as a pin or wire vertex
  const pointOwners = new Map();
  const addOwner = (x, y, itemKey) => {
    const k = ptKey(x, y);
    let list = pointOwners.get(k);
    if (!list) {
      list = [];
      pointOwners.set(k, list);
    }
    list.push(itemKey);
    find(itemKey);
  };

  const allPins = []; // { key, partId, pinId, x, y, type, labelName }
  const gndNodes = [];
  const labelGroups = new Map();

  for (const part of parts) {
    const def = lookupPart(part.type);
    if (!def?.pins) continue;
    for (const pinDef of def.pins) {
      const [wx, wy] = pinWorldPos(part, pinDef);
      const itemKey = `pin:${part.id}.${pinDef.id}`;
      addOwner(wx, wy, itemKey);
      const rec = {
        key: `${part.id}.${pinDef.id}`,
        itemKey,
        part: part.id,
        pin: pinDef.id,
        x: wx,
        y: wy,
        type: part.type,
        labelName: part.type === 'LABEL' ? String(part.params?.name ?? '').trim() : '',
      };
      allPins.push(rec);
      if (part.type === 'GND') gndNodes.push(itemKey);
      if (part.type === 'LABEL' && rec.labelName) {
        let arr = labelGroups.get(rec.labelName);
        if (!arr) {
          arr = [];
          labelGroups.set(rec.labelName, arr);
        }
        arr.push(itemKey);
      }
    }
  }

  for (const wire of wires) {
    const itemKey = `wire:${wire.id}`;
    find(itemKey);
    for (const pt of wire.points ?? []) {
      addOwner(Math.round(pt[0]), Math.round(pt[1]), itemKey);
    }
  }

  // Coincident grid vertices / pins
  for (const list of pointOwners.values()) {
    for (let i = 1; i < list.length; i++) {
      union(list[0], list[i]);
    }
  }

  // T-junctions: wire endpoint lying on interior of another wire's segment
  const wireTJunctions = [];
  for (const w of wires) {
    const pts = w.points ?? [];
    if (pts.length < 2) continue;
    const wKey = `wire:${w.id}`;
    for (const endPt of [pts[0], pts[pts.length - 1]]) {
      const ex = Math.round(endPt[0]);
      const ey = Math.round(endPt[1]);
      for (const other of wires) {
        if (other.id === w.id) continue;
        const opts = other.points ?? [];
        for (let i = 0; i < opts.length - 1; i++) {
          if (pointOnSegmentInterior(ex, ey, opts[i], opts[i + 1])) {
            union(wKey, `wire:${other.id}`);
            wireTJunctions.push({ x: ex, y: ey, wireKey: `wire:${other.id}` });
          }
        }
      }
    }
  }

  // Merge all GND pins together
  for (let i = 1; i < gndNodes.length; i++) {
    union(gndNodes[0], gndNodes[i]);
  }
  // Merge equal LABEL names
  for (const arr of labelGroups.values()) {
    for (let i = 1; i < arr.length; i++) {
      union(arr[0], arr[i]);
    }
  }

  // Group by connected component root
  const comps = new Map();
  const ensureComp = (root) => {
    let c = comps.get(root);
    if (!c) {
      c = { root, pins: [], wires: [], labels: new Set(), isGnd: false, junctions: [] };
      comps.set(root, c);
    }
    return c;
  };

  for (const p of allPins) {
    const root = find(p.itemKey);
    const c = ensureComp(root);
    c.pins.push(p);
    if (p.type === 'GND') c.isGnd = true;
    if (p.type === 'LABEL' && p.labelName) c.labels.add(p.labelName);
  }
  for (const w of wires) {
    const root = find(`wire:${w.id}`);
    const c = ensureComp(root);
    c.wires.push(w);
  }

  // Degree counting per point for junction dots
  const branchDeg = new Map();
  const bumpDeg = (x, y) => {
    const k = ptKey(x, y);
    branchDeg.set(k, (branchDeg.get(k) ?? 0) + 1);
  };
  for (const p of allPins) bumpDeg(p.x, p.y);
  for (const w of wires) {
    const pts = w.points ?? [];
    for (let i = 0; i < pts.length - 1; i++) {
      bumpDeg(Math.round(pts[i][0]), Math.round(pts[i][1]));
      bumpDeg(Math.round(pts[i + 1][0]), Math.round(pts[i + 1][1]));
    }
  }

  for (const tj of wireTJunctions) {
    const root = find(tj.wireKey);
    const c = ensureComp(root);
    c.junctions.push([tj.x, tj.y]);
  }
  for (const [k, deg] of branchDeg) {
    if (deg >= 3) {
      const owners = pointOwners.get(k);
      if (owners && owners.length > 0) {
        const root = find(owners[0]);
        const c = ensureComp(root);
        const [jx, jy] = k.split(',').map(Number);
        c.junctions.push([jx, jy]);
      }
    }
  }

  // Sort components deterministically by smallest pin key (then smallest wire id)
  const list = [...comps.values()];
  for (const c of list) {
    c.pins.sort((a, b) => a.key.localeCompare(b.key));
    c.wires.sort((a, b) => a.id.localeCompare(b.id));
    c.sortKey = c.pins[0]?.key ?? `~${c.wires[0]?.id ?? ''}`;
  }
  list.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const usedNetIds = new Set(['0']);
  const nets = [];
  const pinNet = {};
  const wireNet = {};
  let autoNum = 1;

  for (const c of list) {
    let id;
    let name;
    if (c.isGnd) {
      id = '0';
    } else if (c.labels.size > 0) {
      const sortedLabels = [...c.labels].sort();
      name = sortedLabels[0];
      id = name;
      usedNetIds.add(id);
    } else {
      do {
        id = `N${String(autoNum++).padStart(3, '0')}`;
      } while (usedNetIds.has(id));
      usedNetIds.add(id);
    }

    // Dedupe junctions
    const jSeen = new Set();
    const junctions = [];
    for (const [jx, jy] of c.junctions) {
      const jk = ptKey(jx, jy);
      if (!jSeen.has(jk)) {
        jSeen.add(jk);
        junctions.push([jx, jy]);
      }
    }

    const netObj = {
      id,
      ...(name ? { name } : {}),
      pins: c.pins.map((p) => ({ part: p.part, pin: p.pin })),
      wires: c.wires.map((w) => w.id),
      junctions,
    };
    nets.push(netObj);
    for (const p of c.pins) pinNet[p.key] = id;
    for (const w of c.wires) wireNet[w.id] = id;
  }

  return { nets, pinNet, wireNet };
}
