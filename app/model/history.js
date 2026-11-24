/**
 * Document operations, inverse ops, undo/redo, and batching (CONTRACT §4).
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 *
 * Supported ops:
 *   { op: 'add',    item }
 *   { op: 'remove', id }
 *   { op: 'move',   ids, dx, dy }
 *   { op: 'set',    id, path, value }
 *   { op: 'rotate', ids, angle? }
 *   { op: 'batch',  ops: [...] }
 */

import { allocateId, cloneDoc, createDoc } from './doc.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Determine which document array ('parts' | 'wires' | 'probes') an item belongs to.
 */
function collectionForItem(item) {
  if (Array.isArray(item?.points)) return 'wires';
  if (typeof item?.kind === 'string' && item?.target && typeof item.target === 'object') return 'probes';
  return 'parts';
}

/**
 * Find an item by id across parts, wires, and probes.
 */
function findById(doc, id) {
  for (const col of ['parts', 'wires', 'probes']) {
    const arr = doc[col];
    if (!Array.isArray(arr)) continue;
    const idx = arr.findIndex((item) => item.id === id);
    if (idx !== -1) return { col, arr, idx, item: arr[idx] };
  }
  return null;
}

/**
 * Safely read and write a dot-separated path on an object.
 */
function getAtPath(obj, pathStr) {
  const parts = String(pathStr).split('.').filter(Boolean);
  let cur = obj;
  for (let i = 0; i < parts.length; i += 1) {
    const key = parts[i];
    if (FORBIDDEN_KEYS.has(key) || cur == null || typeof cur !== 'object') {
      return { exists: false, value: undefined };
    }
    if (i === parts.length - 1) {
      return {
        exists: Object.prototype.hasOwnProperty.call(cur, key),
        value: cur[key],
      };
    }
    cur = cur[key];
  }
  return { exists: false, value: undefined };
}

function setAtPath(obj, pathStr, value, deleteIfMissing = false) {
  const parts = String(pathStr).split('.').filter(Boolean);
  if (parts.length === 0) throw new Error('Invalid empty path');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (FORBIDDEN_KEYS.has(key)) throw new Error(`Forbidden key in path: ${key}`);
    if (cur[key] == null || typeof cur[key] !== 'object') {
      if (deleteIfMissing) return;
      cur[key] = {};
    }
    cur = cur[key];
  }
  const last = parts[parts.length - 1];
  if (FORBIDDEN_KEYS.has(last)) throw new Error(`Forbidden key in path: ${last}`);
  if (deleteIfMissing) {
    delete cur[last];
  } else {
    cur[last] = cloneDoc(value);
  }
}

/**
 * Rotate a 2D point around pivot by angle (multiple of 90 deg CW).
 */
function rotatePoint(x, y, px, py, normAngle) {
  const dx = x - px;
  const dy = y - py;
  if (normAngle === 90) return [Math.round(px - dy), Math.round(py + dx)];
  if (normAngle === 180) return [Math.round(px - dx), Math.round(py - dy)];
  if (normAngle === 270) return [Math.round(px + dy), Math.round(py - dx)];
  return [x, y];
}

/**
 * Execute a single op in-place on `doc` and return its exact inverse op.
 */
function executeOp(doc, rawOp) {
  if (!rawOp || typeof rawOp !== 'object') {
    throw new Error('Op must be an object');
  }

  switch (rawOp.op) {
    case 'add': {
      const item = cloneDoc(rawOp.item);
      if (!item || typeof item !== 'object') {
        throw new Error('add op requires an item object');
      }
      const col = collectionForItem(item);
      if (!item.id) {
        const kind = col === 'wires' ? 'wire' : col === 'probes' ? 'probe' : item.type;
        item.id = allocateId(doc, kind);
      }
      if (findById(doc, item.id)) {
        throw new Error(`Duplicate id in add op: ${item.id}`);
      }
      if (!Array.isArray(doc[col])) doc[col] = [];
      const arr = doc[col];
      if (Number.isInteger(rawOp.index) && rawOp.index >= 0 && rawOp.index <= arr.length) {
        arr.splice(rawOp.index, 0, item);
      } else {
        arr.push(item);
      }
      return { op: 'remove', id: item.id };
    }

    case 'remove': {
      const found = findById(doc, rawOp.id);
      if (!found) {
        return { op: 'batch', ops: [] }; // harmless no-op
      }
      const removed = cloneDoc(found.item);
      found.arr.splice(found.idx, 1);
      return { op: 'add', item: removed, index: found.idx };
    }

    case 'move': {
      const dx = Math.round(Number(rawOp.dx) || 0);
      const dy = Math.round(Number(rawOp.dy) || 0);
      const idSet = new Set(Array.isArray(rawOp.ids) ? rawOp.ids : []);
      const movedIds = [];

      for (const p of doc.parts ?? []) {
        if (idSet.has(p.id)) {
          p.x += dx;
          p.y += dy;
          movedIds.push(p.id);
        }
      }
      for (const w of doc.wires ?? []) {
        if (idSet.has(w.id)) {
          w.points = w.points.map(([x, y]) => [x + dx, y + dy]);
          movedIds.push(w.id);
        }
      }

      return { op: 'move', ids: movedIds, dx: -dx, dy: -dy };
    }

    case 'set': {
      const target = (rawOp.id == null || rawOp.id === 'doc' || rawOp.id === '$doc')
        ? doc
        : findById(doc, rawOp.id)?.item;
      if (!target) {
        throw new Error(`Target not found for set op: ${rawOp.id}`);
      }
      const prev = getAtPath(target, rawOp.path);
      setAtPath(target, rawOp.path, rawOp.value, false);
      if (prev.exists) {
        return { op: 'set', id: rawOp.id ?? 'doc', path: rawOp.path, value: cloneDoc(prev.value) };
      }
      return { op: '__unset', id: rawOp.id ?? 'doc', path: rawOp.path };
    }

    case '__unset': {
      const target = (rawOp.id == null || rawOp.id === 'doc' || rawOp.id === '$doc')
        ? doc
        : findById(doc, rawOp.id)?.item;
      if (!target) {
        return { op: 'batch', ops: [] };
      }
      const prev = getAtPath(target, rawOp.path);
      setAtPath(target, rawOp.path, undefined, true);
      return prev.exists
        ? { op: 'set', id: rawOp.id ?? 'doc', path: rawOp.path, value: cloneDoc(prev.value) }
        : { op: 'batch', ops: [] };
    }

    case 'rotate': {
      const rawAngle = rawOp.angle ?? 90;
      const normAngle = ((Math.round(rawAngle / 90) * 90) % 360 + 360) % 360;
      const idSet = new Set(Array.isArray(rawOp.ids) ? rawOp.ids : []);
      const hasPivot = Array.isArray(rawOp.pivot) && rawOp.pivot.length >= 2;
      const [px, py] = hasPivot ? rawOp.pivot : [0, 0];
      const rotatedIds = [];

      for (const p of doc.parts ?? []) {
        if (idSet.has(p.id)) {
          p.rot = (((p.rot ?? 0) + normAngle) % 360 + 360) % 360;
          if (hasPivot) {
            const [nx, ny] = rotatePoint(p.x, p.y, px, py, normAngle);
            p.x = nx;
            p.y = ny;
          }
          rotatedIds.push(p.id);
        }
      }
      if (hasPivot) {
        for (const w of doc.wires ?? []) {
          if (idSet.has(w.id)) {
            w.points = w.points.map(([x, y]) => rotatePoint(x, y, px, py, normAngle));
            rotatedIds.push(w.id);
          }
        }
      }

      const invAngle = (360 - normAngle) % 360;
      return {
        op: 'rotate',
        ids: rotatedIds,
        angle: invAngle,
        ...(hasPivot ? { pivot: [px, py] } : {}),
      };
    }

    case 'batch': {
      const subOps = Array.isArray(rawOp.ops) ? rawOp.ops : [];
      const inverses = [];
      try {
        for (const sub of subOps) {
          inverses.push(executeOp(doc, sub));
        }
      } catch (err) {
        // Roll back already-executed sub-ops to keep batch atomic
        for (let i = inverses.length - 1; i >= 0; i -= 1) {
          executeOp(doc, inverses[i]);
        }
        throw err;
      }
      inverses.reverse();
      return { op: 'batch', ops: inverses };
    }

    default:
      throw new Error(`Unknown op type: ${String(rawOp.op)}`);
  }
}

/**
 * Create a live history manager around a circuit document (CONTRACT §4).
 * @param {object} [initialDoc]
 */
export function createHistory(initialDoc) {
  let currentDoc = initialDoc ? cloneDoc(initialDoc) : createDoc();
  const undoStack = [];
  const redoStack = [];
  const listeners = new Set();

  function notify(op, meta = {}) {
    for (const fn of listeners) {
      fn({ doc: currentDoc, op, ...meta });
    }
  }

  return {
    get doc() {
      return currentDoc;
    },

    get canUndo() {
      return undoStack.length > 0;
    },

    get canRedo() {
      return redoStack.length > 0;
    },

    /**
     * Apply a document operation and push its inverse onto the undo stack.
     * @param {object} op
     * @returns {object} currentDoc
     */
    apply(op) {
      const nextDoc = cloneDoc(currentDoc);
      const prevModified = nextDoc.meta?.modified;
      const inverseOp = executeOp(nextDoc, op);
      const now = new Date().toISOString();
      if (nextDoc.meta && typeof nextDoc.meta === 'object') {
        nextDoc.meta.modified = now;
      }

      undoStack.push({
        op: cloneDoc(op),
        inverseOp,
        prevModified,
        nextModified: now,
      });
      redoStack.length = 0;
      currentDoc = nextDoc;
      notify(op, { source: 'apply' });
      return currentDoc;
    },

    /**
     * Undo the most recent operation.
     * @returns {boolean} true if an operation was undone
     */
    undo() {
      if (undoStack.length === 0) return false;
      const entry = undoStack.pop();
      const nextDoc = cloneDoc(currentDoc);
      executeOp(nextDoc, entry.inverseOp);
      if (nextDoc.meta && entry.prevModified !== undefined) {
        nextDoc.meta.modified = entry.prevModified;
      }
      redoStack.push(entry);
      currentDoc = nextDoc;
      notify(entry.inverseOp, { source: 'undo' });
      return true;
    },

    /**
     * Redo the most recently undone operation.
     * @returns {boolean} true if an operation was redone
     */
    redo() {
      if (redoStack.length === 0) return false;
      const entry = redoStack.pop();
      const nextDoc = cloneDoc(currentDoc);
      executeOp(nextDoc, entry.op);
      if (nextDoc.meta && entry.nextModified !== undefined) {
        nextDoc.meta.modified = entry.nextModified;
      }
      undoStack.push(entry);
      currentDoc = nextDoc;
      notify(entry.op, { source: 'redo' });
      return true;
    },

    /**
     * Replace the current document and clear undo/redo stacks.
     * @param {object} newDoc
     */
    reset(newDoc) {
      currentDoc = newDoc ? cloneDoc(newDoc) : createDoc();
      undoStack.length = 0;
      redoStack.length = 0;
      notify({ op: 'reset' }, { source: 'reset' });
      return currentDoc;
    },

    /**
     * Subscribe to document changes. Returns an unsubscribe function.
     * @param {(evt:{doc:object, op:object, source:string})=>void} fn
     * @returns {()=>void}
     */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
