/**
 * Adapter layer bridging `app/editor` to A05 (`app/catalog`, `app/model`)
 * and optional `app.model.connectivity`, with clean fallbacks for standalone use.
 */

import * as realCatalog from '../catalog/catalog.js';
import * as realDoc from '../model/doc.js';
import * as realHistory from '../model/history.js';
import * as realUnits from '../model/units.js';
import { connectivity as realConnectivity } from '../model/connectivity.js';

export function getCatalog(app) {
  return app?.catalog ?? realCatalog;
}

export function getUnits(app) {
  return app?.model?.units ?? realUnits;
}

export function getDocApi(app) {
  return {
    createDoc: app?.model?.createDoc ?? realDoc.createDoc,
    cloneDoc: app?.model?.cloneDoc ?? realDoc.cloneDoc,
    allocateId: app?.model?.allocateId ?? realDoc.allocateId,
    pinWorldPos: app?.model?.pinWorldPos ?? realDoc.pinWorldPos,
    normalizeDoc: app?.model?.normalizeDoc ?? realDoc.normalizeDoc,
    validateDoc: app?.model?.validateDoc ?? realDoc.validateDoc,
  };
}

export function getHistoryApi(app) {
  return {
    createHistory: app?.model?.createHistory ?? realHistory.createHistory,
  };
}

export function getConnectivity(doc, app) {
  if (typeof app?.model?.connectivity === 'function') {
    return app.model.connectivity(doc);
  }
  return realConnectivity(doc);
}

export const parseEng = realUnits.parseEng;
export const formatEng = realUnits.formatEng;

/**
 * Parse and validate a catalog parameter edit input.
 * Returns `{ ok: true, value }` or `{ ok: false, errorKey, vars }`.
 */
export function parseAndValidateParam(spec, rawInput) {
  if (!spec) return { ok: true, value: rawInput };

  if (spec.kind === 'bool') {
    return { ok: true, value: Boolean(rawInput) };
  }

  if (spec.kind === 'enum' || spec.kind === 'model') {
    if (spec.options && spec.options.length > 0 && !spec.options.includes(rawInput)) {
      // Allow numeric enum coercion (e.g. "0" / "1" for LOGICIN)
      const num = Number(rawInput);
      if (Number.isFinite(num) && spec.options.includes(num)) {
        return { ok: true, value: num };
      }
    }
    return { ok: true, value: rawInput };
  }

  if (spec.kind === 'string') {
    if (typeof rawInput === 'string' && !rawInput.trim() && spec.key === 'name') {
      return { ok: false, errorKey: 'val.emptyString' };
    }
    return { ok: true, value: typeof rawInput === 'string' ? rawInput.trim() : rawInput };
  }

  if (spec.kind === 'number') {
    const val = typeof rawInput === 'number' ? rawInput : parseEng(String(rawInput ?? ''));
    if (!Number.isFinite(val)) {
      return { ok: false, errorKey: 'val.invalidNumber' };
    }
    if (spec.min !== undefined && val < spec.min) {
      return { ok: false, errorKey: 'val.tooSmall', vars: { min: formatEng(spec.min, spec.unit || '') } };
    }
    if (spec.max !== undefined && val > spec.max) {
      return { ok: false, errorKey: 'val.tooLarge', vars: { max: formatEng(spec.max, spec.unit || '') } };
    }
    return { ok: true, value: val };
  }

  return { ok: true, value: rawInput };
}
