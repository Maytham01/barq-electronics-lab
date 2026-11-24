/**
 * BARQ Circuit Document (.barq v1) creation, normalization, validation, and geometry helpers (CONTRACT §4).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 */

import { catalog, part as getPartDef } from '../catalog/catalog.js';
import { parseEng } from './units.js';
import { pinWorld } from './geometry.js';

export const DOC_FORMAT = 'barq';
export const DOC_VERSION = 1;

const VALID_ROTS = new Set([0, 90, 180, 270]);
const VALID_SIM_MODES = new Set(['realtime', 'op', 'tran', 'ac', 'dc']);

/**
 * Deep-clone a JSON-compatible document or value.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function cloneDoc(value) {
  return structuredClone(value);
}

/**
 * Compute world integer grid coordinates [wx, wy] for a part's pin.
 * Delegates to geometry.js (CONTRACT §99 Addendum A1).
 *
 * @param {{x:number, y:number, rot?:number, mirror?:boolean}} partObj
 * @param {{x:number, y:number}|string} pinDef
 * @returns {[number, number]}
 */
export function pinWorldPos(partObj, pinDef) {
  return pinWorld(partObj, pinDef);
}

/**
 * Collect all used IDs (parts, wires, probes) in a document.
 * @param {object} doc
 * @returns {Set<string>}
 */
export function collectIds(doc) {
  const used = new Set();
  if (!doc || typeof doc !== 'object') return used;
  for (const p of doc.parts ?? []) if (p?.id) used.add(p.id);
  for (const w of doc.wires ?? []) if (w?.id) used.add(w.id);
  for (const pr of doc.probes ?? []) if (pr?.id) used.add(pr.id);
  return used;
}

/**
 * Allocate the next unique ID for a part type, prefix, 'wire', or 'probe'.
 * Examples: allocateId(doc, 'R') -> 'R1', 'R2', ...
 *           allocateId(doc, 'NPN') -> 'Q1', 'Q2', ...
 *           allocateId(doc, 'wire') -> 'w1', 'w2', ...
 *           allocateId(doc, 'probe') -> 'P1', 'P2', ...
 *
 * @param {object} doc
 * @param {string} typeOrKind
 * @returns {string}
 */
export function allocateId(doc, typeOrKind) {
  const used = collectIds(doc);
  let prefix;
  if (typeOrKind === 'wire') {
    prefix = 'w';
  } else if (typeOrKind === 'probe') {
    prefix = 'P';
  } else {
    const def = getPartDef(typeOrKind);
    prefix = def ? def.prefix : String(typeOrKind || 'X');
  }

  let n = 1;
  while (used.has(`${prefix}${n}`)) {
    n += 1;
  }
  return `${prefix}${n}`;
}

/**
 * Create a fresh, valid .barq v1 document, optionally merging initial fields.
 * @param {object} [initial]
 * @returns {object}
 */
export function createDoc(initial = {}) {
  const now = new Date().toISOString();
  const base = {
    format: DOC_FORMAT,
    version: DOC_VERSION,
    meta: {
      title: { ar: 'دارة جديدة', en: 'Untitled Circuit' },
      description: { ar: '', en: '' },
      author: '',
      created: now,
      modified: now,
      tags: [],
    },
    parts: [],
    wires: [],
    probes: [],
    sim: {
      mode: 'realtime',
      speed: 1,
      tstop: 1e-3,
      tstep: 1e-6,
    },
    view: {
      x: 0,
      y: 0,
      zoom: 1,
    },
  };

  if (!initial || typeof initial !== 'object') return base;

  const merged = {
    ...base,
    ...cloneDoc(initial),
    meta: {
      ...base.meta,
      ...(initial.meta ? cloneDoc(initial.meta) : {}),
      title: normalizeBilingual(initial.meta?.title, base.meta.title),
      description: normalizeBilingual(initial.meta?.description, base.meta.description),
    },
    sim: {
      ...base.sim,
      ...(initial.sim ? cloneDoc(initial.sim) : {}),
    },
    view: {
      ...base.view,
      ...(initial.view ? cloneDoc(initial.view) : {}),
    },
  };

  return normalizeDoc(merged);
}

/**
 * Normalize a bilingual field `{ar, en}` or string into `{ar, en}`.
 */
function normalizeBilingual(val, fallback = { ar: '', en: '' }) {
  if (typeof val === 'string') {
    return { ar: val, en: val };
  }
  if (val && typeof val === 'object') {
    const ar = typeof val.ar === 'string' ? val.ar : (typeof val.en === 'string' ? val.en : fallback.ar);
    const en = typeof val.en === 'string' ? val.en : (typeof val.ar === 'string' ? val.ar : fallback.en);
    return { ar, en };
  }
  return { ...fallback };
}

/**
 * Parse VPWL points from string or array into [[t, v], ...].
 */
function normalizePwlPoints(val, fallback) {
  if (Array.isArray(val)) {
    return val
      .filter((pt) => Array.isArray(pt) && pt.length >= 2)
      .map(([t, v]) => [parseEng(t), parseEng(v)])
      .filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v));
  }
  if (typeof val === 'string') {
    const pairs = val.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (const pair of pairs) {
      const parts = pair.split(/[,\s]+/).filter(Boolean);
      if (parts.length >= 2) {
        const t = parseEng(parts[0]);
        const v = parseEng(parts[1]);
        if (Number.isFinite(t) && Number.isFinite(v)) out.push([t, v]);
      }
    }
    if (out.length > 0) return out;
  }
  return structuredClone(fallback);
}

/**
 * Normalize a part's parameters against its catalog definition.
 */
function normalizePartParams(def, rawParams) {
  const input = rawParams && typeof rawParams === 'object' ? rawParams : {};
  const out = { ...input };

  if (!def) return out;

  for (const spec of def.params) {
    const hasVal = Object.prototype.hasOwnProperty.call(input, spec.key) && input[spec.key] !== undefined;
    if (!hasVal) {
      if (def.type === 'LED' && spec.key === 'model' && typeof input.color === 'string') {
        const mapped = `LED_${input.color.toUpperCase()}`;
        out.model = spec.options?.includes(mapped) ? mapped : spec.default;
      } else {
        out[spec.key] = structuredClone(spec.default);
      }
      continue;
    }

    const raw = input[spec.key];
    if (def.type === 'VPWL' && spec.key === 'points') {
      out.points = normalizePwlPoints(raw, spec.default);
    } else if (spec.kind === 'number') {
      const num = typeof raw === 'number' ? raw : parseEng(raw);
      out[spec.key] = Number.isFinite(num) ? num : spec.default;
    } else if (spec.kind === 'bool') {
      out[spec.key] = Boolean(raw);
    } else if (spec.kind === 'enum') {
      // Allow boolean coercion for LOGICIN value (false->0, true->1)
      if (def.type === 'LOGICIN' && spec.key === 'value' && typeof raw === 'boolean') {
        out[spec.key] = raw ? 1 : 0;
      } else {
        out[spec.key] = raw;
      }
    } else {
      out[spec.key] = String(raw);
    }
  }

  return out;
}

/**
 * Normalize a raw document into canonical .barq v1 form without mutating the input.
 * @param {object} raw
 * @returns {object}
 */
export function normalizeDoc(raw) {
  const now = new Date().toISOString();
  const src = raw && typeof raw === 'object' ? raw : {};

  const doc = {
    format: DOC_FORMAT,
    version: DOC_VERSION,
    meta: {
      title: normalizeBilingual(src.meta?.title, { ar: 'دارة جديدة', en: 'Untitled Circuit' }),
      description: normalizeBilingual(src.meta?.description, { ar: '', en: '' }),
      author: typeof src.meta?.author === 'string' ? src.meta.author : '',
      created: typeof src.meta?.created === 'string' ? src.meta.created : now,
      modified: typeof src.meta?.modified === 'string' ? src.meta.modified : now,
      tags: Array.isArray(src.meta?.tags) ? src.meta.tags.map(String) : [],
    },
    parts: [],
    wires: [],
    probes: [],
    sim: {
      mode: VALID_SIM_MODES.has(src.sim?.mode) ? src.sim.mode : 'realtime',
      speed: Number.isFinite(src.sim?.speed) ? src.sim.speed : 1,
      tstop: Number.isFinite(src.sim?.tstop) ? src.sim.tstop : 1e-3,
      tstep: Number.isFinite(src.sim?.tstep) ? src.sim.tstep : 1e-6,
      ...(src.sim?.ac && typeof src.sim.ac === 'object' ? { ac: cloneDoc(src.sim.ac) } : {}),
    },
    view: {
      x: Number.isFinite(src.view?.x) ? src.view.x : 0,
      y: Number.isFinite(src.view?.y) ? src.view.y : 0,
      zoom: Number.isFinite(src.view?.zoom) ? Math.min(6, Math.max(0.25, src.view.zoom)) : 1,
    },
    ...(src.models && typeof src.models === 'object' ? { models: cloneDoc(src.models) } : {}),
  };

  const usedIds = new Set();

  for (const p of Array.isArray(src.parts) ? src.parts : []) {
    if (!p || typeof p !== 'object') continue;
    const def = getPartDef(p.type);
    let id = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : null;
    if (!id || usedIds.has(id)) {
      id = allocateId({ parts: doc.parts, wires: doc.wires, probes: doc.probes }, p.type);
    }
    usedIds.add(id);

    const rawRot = Number.isFinite(p.rot) ? Math.round(p.rot / 90) * 90 : 0;
    const rot = ((rawRot % 360) + 360) % 360;

    const partObj = {
      id,
      type: String(p.type || ''),
      x: Number.isFinite(p.x) ? Math.round(p.x) : 0,
      y: Number.isFinite(p.y) ? Math.round(p.y) : 0,
      rot: VALID_ROTS.has(rot) ? rot : 0,
      mirror: Boolean(p.mirror),
      params: normalizePartParams(def, p.params),
    };
    if (p.label && typeof p.label === 'object') {
      partObj.label = {
        dx: Number.isFinite(p.label.dx) ? p.label.dx : 0,
        dy: Number.isFinite(p.label.dy) ? p.label.dy : 0,
      };
    }
    if (p.locked !== undefined) {
      partObj.locked = Boolean(p.locked);
    }
    doc.parts.push(partObj);
  }

  for (const w of Array.isArray(src.wires) ? src.wires : []) {
    if (!w || typeof w !== 'object') continue;
    let id = typeof w.id === 'string' && w.id.trim() ? w.id.trim() : null;
    if (!id || usedIds.has(id)) {
      id = allocateId({ parts: doc.parts, wires: doc.wires, probes: doc.probes }, 'wire');
    }
    usedIds.add(id);

    const pts = [];
    for (const pt of Array.isArray(w.points) ? w.points : []) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const x = Math.round(Number(pt[0]));
      const y = Math.round(Number(pt[1]));
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const prev = pts[pts.length - 1];
      if (!prev || prev[0] !== x || prev[1] !== y) {
        pts.push([x, y]);
      }
    }
    doc.wires.push({ id, points: pts });
  }

  for (const pr of Array.isArray(src.probes) ? src.probes : []) {
    if (!pr || typeof pr !== 'object') continue;
    let id = typeof pr.id === 'string' && pr.id.trim() ? pr.id.trim() : null;
    if (!id || usedIds.has(id)) {
      id = allocateId({ parts: doc.parts, wires: doc.wires, probes: doc.probes }, 'probe');
    }
    usedIds.add(id);

    doc.probes.push({
      id,
      kind: String(pr.kind || 'scope'),
      target: pr.target && typeof pr.target === 'object' ? cloneDoc(pr.target) : {},
      ...(pr.ui && typeof pr.ui === 'object' ? { ui: cloneDoc(pr.ui) } : {}),
    });
  }

  return doc;
}

/**
 * Validate a .barq document against the CONTRACT §4 & §3 schema.
 * Returns bilingual errors and warnings.
 *
 * @param {object} doc
 * @returns {{ok:boolean, errors:Array<{code:string, path:string, msg:{ar:string, en:string}}>, warnings:Array<{code:string, path:string, msg:{ar:string, en:string}}>}}
 */
export function validateDoc(doc) {
  const errors = [];
  const warnings = [];

  const err = (code, path, ar, en) => errors.push({ code, path, msg: { ar, en } });
  const warn = (code, path, ar, en) => warnings.push({ code, path, msg: { ar, en } });

  if (!doc || typeof doc !== 'object') {
    err('E_INVALID_DOC', '$', 'المستند غير صالح أو فارغ.', 'Document is invalid or empty.');
    return { ok: false, errors, warnings };
  }

  if (doc.format !== DOC_FORMAT) {
    err('E_FORMAT', 'format', `صيغة الملف غير مدعومة: ${String(doc.format)}.`, `Unsupported format: ${String(doc.format)}.`);
  }
  if (doc.version !== DOC_VERSION) {
    err('E_VERSION', 'version', `إصدار الملف غير مدعوم: ${String(doc.version)}.`, `Unsupported version: ${String(doc.version)}.`);
  }

  if (!doc.meta || typeof doc.meta !== 'object') {
    err('E_META', 'meta', 'بيانات المستند (meta) مفقودة.', 'Document metadata (meta) is missing.');
  } else {
    const title = doc.meta.title;
    if (!title || typeof title.en !== 'string' || typeof title.ar !== 'string') {
      warn('W_TITLE', 'meta.title', 'عنوان الدارة ثنائي اللغة غير مكتمل.', 'Bilingual circuit title is incomplete.');
    }
  }

  if (!Array.isArray(doc.parts)) {
    err('E_PARTS_ARRAY', 'parts', 'قائمة العناصر (parts) يجب أن تكون مصفوفة.', 'parts must be an array.');
  }
  if (!Array.isArray(doc.wires)) {
    err('E_WIRES_ARRAY', 'wires', 'قائمة الأسلاك (wires) يجب أن تكون مصفوفة.', 'wires must be an array.');
  }

  const seenIds = new Set();
  const checkUniqueId = (id, path) => {
    if (typeof id !== 'string' || !id.trim()) {
      err('E_MISSING_ID', path, 'معرّف العنصر مفقود أو غير صالح.', 'Item id is missing or invalid.');
      return;
    }
    if (seenIds.has(id)) {
      err('E_DUPLICATE_ID', path, `المعرّف «${id}» مكرّر في المستند.`, `Duplicate id "${id}" in document.`);
    }
    seenIds.add(id);
  };

  if (Array.isArray(doc.parts)) {
    doc.parts.forEach((p, idx) => {
      const base = `parts[${idx}]`;
      if (!p || typeof p !== 'object') {
        err('E_PART', base, 'عنصر غير صالح.', 'Invalid part entry.');
        return;
      }
      checkUniqueId(p.id, `${base}.id`);

      const def = Object.prototype.hasOwnProperty.call(catalog, p.type) ? catalog[p.type] : null;
      if (!def) {
        err('E_UNKNOWN_PART', `${base}.type`, `نوع العنصر غير معروف: «${String(p.type)}».`, `Unknown part type: "${String(p.type)}".`);
      }

      if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) {
        err('E_COORD', base, `إحداثيات العنصر ${p.id ?? idx} يجب أن تكون أعداداً صحيحة.`, `Coordinates of part ${p.id ?? idx} must be integers.`);
      }
      if (!VALID_ROTS.has(p.rot ?? 0)) {
        err('E_ROT', `${base}.rot`, `زاوية دوران العنصر ${p.id ?? idx} يجب أن تكون 0 أو 90 أو 180 أو 270.`, `Rotation of part ${p.id ?? idx} must be 0, 90, 180, or 270.`);
      }

      if (def && p.params && typeof p.params === 'object') {
        for (const spec of def.params) {
          if (!Object.prototype.hasOwnProperty.call(p.params, spec.key)) continue;
          const val = p.params[spec.key];
          if (def.type === 'VPWL' && spec.key === 'points') {
            if (!Array.isArray(val) || val.length < 1 || !val.every((pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))) {
              err('E_PARAM', `${base}.params.points`, `نقاط مصدر PWL في ${p.id} غير صالحة.`, `Invalid PWL points in ${p.id}.`);
            }
          } else if (spec.kind === 'number') {
            if (typeof val !== 'number' || !Number.isFinite(val)) {
              err('E_PARAM', `${base}.params.${spec.key}`, `قيمة المعامل ${spec.label.ar} في ${p.id} غير صالحة.`, `Invalid numeric parameter ${spec.key} in ${p.id}.`);
            } else {
              if (spec.min !== undefined && val < spec.min) {
                err('E_PARAM_RANGE', `${base}.params.${spec.key}`, `قيمة ${spec.label.ar} في ${p.id} (${val}) أقل من الحد الأدنى (${spec.min}).`, `${spec.key} in ${p.id} (${val}) is below minimum (${spec.min}).`);
              }
              if (spec.max !== undefined && val > spec.max) {
                err('E_PARAM_RANGE', `${base}.params.${spec.key}`, `قيمة ${spec.label.ar} في ${p.id} (${val}) تتجاوز الحد الأقصى (${spec.max}).`, `${spec.key} in ${p.id} (${val}) exceeds maximum (${spec.max}).`);
              }
            }
          } else if (spec.kind === 'enum' && Array.isArray(spec.options)) {
            if (!spec.options.includes(val)) {
              err('E_PARAM_ENUM', `${base}.params.${spec.key}`, `قيمة غير صالحة للمعامل ${spec.label.ar} في ${p.id}: ${String(val)}.`, `Invalid option for ${spec.key} in ${p.id}: ${String(val)}.`);
            }
          } else if (spec.kind === 'bool') {
            if (typeof val !== 'boolean') {
              err('E_PARAM_BOOL', `${base}.params.${spec.key}`, `المعامل ${spec.label.ar} في ${p.id} يجب أن يكون منطقياً.`, `${spec.key} in ${p.id} must be a boolean.`);
            }
          }
        }
      }
    });
  }

  if (Array.isArray(doc.wires)) {
    doc.wires.forEach((w, idx) => {
      const base = `wires[${idx}]`;
      if (!w || typeof w !== 'object') {
        err('E_WIRE', base, 'سلك غير صالح.', 'Invalid wire entry.');
        return;
      }
      checkUniqueId(w.id, `${base}.id`);
      if (!Array.isArray(w.points) || w.points.length < 2) {
        err('E_WIRE_TOO_SHORT', `${base}.points`, `السلك ${w.id ?? idx} يجب أن يحتوي على نقطتين على الأقل.`, `Wire ${w.id ?? idx} must have at least 2 points.`);
        return;
      }
      for (let i = 0; i < w.points.length; i += 1) {
        const pt = w.points[i];
        if (!Array.isArray(pt) || pt.length < 2 || !Number.isInteger(pt[0]) || !Number.isInteger(pt[1])) {
          err('E_WIRE_COORD', `${base}.points[${i}]`, `نقطة السلك ${w.id ?? idx} يجب أن تكون إحداثيات صحيحة.`, `Point ${i} of wire ${w.id ?? idx} must have integer coordinates.`);
          continue;
        }
        if (i > 0) {
          const prev = w.points[i - 1];
          if (Number.isInteger(prev[0]) && Number.isInteger(prev[1])) {
            const dx = pt[0] - prev[0];
            const dy = pt[1] - prev[1];
            if (dx !== 0 && dy !== 0) {
              err('E_WIRE_NON_ORTHOGONAL', `${base}.points[${i}]`, `مقطع السلك ${w.id ?? idx} يجب أن يكون أفقياً أو عمودياً.`, `Segment ${i} of wire ${w.id ?? idx} must be orthogonal.`);
            }
          }
        }
      }
    });
  }

  if (Array.isArray(doc.probes)) {
    doc.probes.forEach((pr, idx) => {
      const base = `probes[${idx}]`;
      if (!pr || typeof pr !== 'object') {
        err('E_PROBE', base, 'مجسّ غير صالح.', 'Invalid probe entry.');
        return;
      }
      checkUniqueId(pr.id, `${base}.id`);
      if (typeof pr.kind !== 'string' || !pr.kind) {
        err('E_PROBE_KIND', `${base}.kind`, `نوع المجسّ ${pr.id ?? idx} مفقود.`, `Probe ${pr.id ?? idx} kind is missing.`);
      }
    });
  }

  return { ok: errors.length === 0, errors, warnings };
}
