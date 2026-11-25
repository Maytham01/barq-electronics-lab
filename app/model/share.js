/**
 * Compact URL fragment (#c=...) codec for .barq documents (CONTRACT §99 Addendum A1).
 * Uses varints + string table + delta-encoded wire/param layout + base64url.
 * Zero external libraries — runs in Node 22, browsers, and Web Workers.
 */

import { catalog } from '../catalog/catalog.js';
import { createDoc, normalizeDoc } from './doc.js';

const MAGIC = 0xb1; // BARQ share codec v1

const TAG_NULL = 0;
const TAG_FALSE = 1;
const TAG_TRUE = 2;
const TAG_SINT = 3;
const TAG_F64 = 4;
const TAG_STR = 5;
const TAG_ARR = 6;
const TAG_OBJ = 7;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

class ByteWriter {
  constructor() {
    this.buf = new Uint8Array(256);
    this.view = new DataView(this.buf.buffer);
    this.len = 0;
  }

  ensure(extra) {
    if (this.len + extra <= this.buf.length) return;
    let nextSize = this.buf.length * 2;
    while (nextSize < this.len + extra) nextSize *= 2;
    const next = new Uint8Array(nextSize);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  u8(b) {
    this.ensure(1);
    this.buf[this.len++] = b & 0xff;
  }

  bytes(arr) {
    this.ensure(arr.length);
    this.buf.set(arr, this.len);
    this.len += arr.length;
  }

  uint(n) {
    let v = Math.floor(n);
    if (v < 0) v = 0;
    while (v >= 0x80) {
      this.u8((v % 0x80) | 0x80);
      v = Math.floor(v / 0x80);
    }
    this.u8(v);
  }

  sint(n) {
    const v = Math.trunc(n);
    const zz = v >= 0 ? v * 2 : -v * 2 - 1;
    this.uint(zz);
  }

  f64(n) {
    this.ensure(8);
    this.view.setFloat64(this.len, n, false);
    this.len += 8;
  }

  toUint8Array() {
    return this.buf.slice(0, this.len);
  }
}

class ByteReader {
  constructor(bytes) {
    this.buf = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = 0;
  }

  u8() {
    if (this.pos >= this.buf.length) throw new Error('Unexpected end of share payload');
    return this.buf[this.pos++];
  }

  bytes(n) {
    if (this.pos + n > this.buf.length) throw new Error('Unexpected end of share payload');
    const slice = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return slice;
  }

  uint() {
    let result = 0;
    let mul = 1;
    for (let i = 0; i < 9; i += 1) {
      const b = this.u8();
      result += (b & 0x7f) * mul;
      if ((b & 0x80) === 0) return result;
      mul *= 128;
    }
    throw new Error('Varint overflow');
  }

  sint() {
    const zz = this.uint();
    return zz % 2 === 0 ? zz / 2 : -(zz + 1) / 2;
  }

  f64() {
    if (this.pos + 8 > this.buf.length) throw new Error('Unexpected end of share payload');
    const val = this.view.getFloat64(this.pos, false);
    this.pos += 8;
    return val;
  }
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_CHARS.length; i += 1) {
  B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;
}
B64_LOOKUP['+'.charCodeAt(0)] = 62;
B64_LOOKUP['/'.charCodeAt(0)] = 63;

function toBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += B64_CHARS[(triplet >> 18) & 63];
    out += B64_CHARS[(triplet >> 12) & 63];
    if (i + 1 < bytes.length) out += B64_CHARS[(triplet >> 6) & 63];
    if (i + 2 < bytes.length) out += B64_CHARS[triplet & 63];
  }
  return out;
}

function fromBase64Url(str) {
  const clean = str.replace(/=+$/, '');
  if (clean.length === 0) return new Uint8Array(0);
  const outLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = codeVal(clean, i);
    const c1 = codeVal(clean, i + 1);
    const c2 = i + 2 < clean.length ? codeVal(clean, i + 2) : 0;
    const c3 = i + 3 < clean.length ? codeVal(clean, i + 3) : 0;
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (p < outLen) out[p++] = (triplet >> 16) & 0xff;
    if (p < outLen) out[p++] = (triplet >> 8) & 0xff;
    if (p < outLen) out[p++] = triplet & 0xff;
  }
  return out;
}

function codeVal(s, idx) {
  if (idx >= s.length) throw new Error('Invalid base64url length');
  const code = s.charCodeAt(idx);
  const v = code < 128 ? B64_LOOKUP[code] : -1;
  if (v === -1) throw new Error('Invalid base64url character');
  return v;
}

function deepEqualSimple(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a == null || b == null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqualSimple(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!deepEqualSimple(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

/**
 * Encode a .barq document into a compact base64url share string.
 * @param {object} rawDoc
 * @returns {string}
 */
export function encodeShare(rawDoc) {
  const doc = normalizeDoc(rawDoc);
  const strings = [];
  const strMap = new Map();

  const intern = (s) => {
    const str = String(s ?? '');
    let idx = strMap.get(str);
    if (idx === undefined) {
      idx = strings.length;
      strings.push(str);
      strMap.set(str, idx);
    }
    return idx;
  };

  // Pre-collect strings via a dry body pass
  const body = new ByteWriter();

  const writeVal = (v) => {
    if (v === null || v === undefined) {
      body.u8(TAG_NULL);
    } else if (v === false) {
      body.u8(TAG_FALSE);
    } else if (v === true) {
      body.u8(TAG_TRUE);
    } else if (typeof v === 'number') {
      if (Number.isInteger(v) && Math.abs(v) <= 0x1fffffff) {
        body.u8(TAG_SINT);
        body.sint(v);
      } else {
        body.u8(TAG_F64);
        body.f64(v);
      }
    } else if (typeof v === 'string') {
      body.u8(TAG_STR);
      body.uint(intern(v));
    } else if (Array.isArray(v)) {
      body.u8(TAG_ARR);
      body.uint(v.length);
      for (const item of v) writeVal(item);
    } else if (typeof v === 'object') {
      const keys = Object.keys(v);
      body.u8(TAG_OBJ);
      body.uint(keys.length);
      for (const k of keys) {
        body.uint(intern(k));
        writeVal(v[k]);
      }
    } else {
      body.u8(TAG_NULL);
    }
  };

  // Meta
  body.uint(intern(doc.meta.title.ar));
  body.uint(intern(doc.meta.title.en));
  body.uint(intern(doc.meta.description?.ar ?? ''));
  body.uint(intern(doc.meta.description?.en ?? ''));
  body.uint(intern(doc.meta.author ?? ''));
  body.uint(intern(doc.meta.created ?? ''));
  body.uint(intern(doc.meta.modified ?? ''));
  const tags = doc.meta.tags ?? [];
  body.uint(tags.length);
  for (const t of tags) body.uint(intern(t));

  // Sim & View
  body.uint(intern(doc.sim.mode));
  writeVal(doc.sim.speed);
  writeVal(doc.sim.tstop);
  writeVal(doc.sim.tstep);
  writeVal(doc.sim.ac ?? null);
  writeVal(doc.view.x);
  writeVal(doc.view.y);
  writeVal(doc.view.zoom);

  // Parts (with delta-encoded params against catalog defaults)
  body.uint(doc.parts.length);
  for (const p of doc.parts) {
    body.uint(intern(p.id));
    body.uint(intern(p.type));
    body.sint(p.x);
    body.sint(p.y);

    const rotSteps = (((p.rot ?? 0) / 90) % 4 + 4) % 4;
    const hasLabel = Boolean(p.label && typeof p.label === 'object');
    const flags =
      (rotSteps & 3) |
      (p.mirror ? 4 : 0) |
      (p.locked ? 8 : 0) |
      (hasLabel ? 16 : 0);
    body.u8(flags);

    if (hasLabel) {
      writeVal(p.label.dx ?? 0);
      writeVal(p.label.dy ?? 0);
    }

    const def = Object.prototype.hasOwnProperty.call(catalog, p.type) ? catalog[p.type] : null;
    const defaults = {};
    if (def) {
      for (const spec of def.params) defaults[spec.key] = spec.default;
    }

    const changedParams = [];
    for (const [k, v] of Object.entries(p.params ?? {})) {
      if (!Object.prototype.hasOwnProperty.call(defaults, k) || !deepEqualSimple(v, defaults[k])) {
        changedParams.push([k, v]);
      }
    }
    body.uint(changedParams.length);
    for (const [k, v] of changedParams) {
      body.uint(intern(k));
      writeVal(v);
    }
  }

  // Wires (delta-encoded points)
  body.uint(doc.wires.length);
  for (const w of doc.wires) {
    body.uint(intern(w.id));
    body.uint(w.points.length);
    let px = 0;
    let py = 0;
    for (const [x, y] of w.points) {
      body.sint(x - px);
      body.sint(y - py);
      px = x;
      py = y;
    }
  }

  // Probes
  body.uint(doc.probes.length);
  for (const pr of doc.probes) {
    body.uint(intern(pr.id));
    body.uint(intern(pr.kind));
    writeVal(pr.target ?? {});
    writeVal(pr.ui ?? null);
  }

  // Optional custom models
  writeVal(rawDoc?.models ?? doc.models ?? null);

  // Assemble header + string table + body
  const out = new ByteWriter();
  out.u8(MAGIC);
  out.uint(strings.length);
  for (const s of strings) {
    const utf8 = textEncoder.encode(s);
    out.uint(utf8.length);
    out.bytes(utf8);
  }
  out.bytes(body.toUint8Array());

  return toBase64Url(out.toUint8Array());
}

/**
 * Decode a share payload, `#c=...` hash, or full URL containing `#c=...` back into a .barq doc.
 * @param {string} input
 * @returns {object}
 */
export function decodeShare(input) {
  let str = String(input ?? '').trim();
  const hashIdx = str.indexOf('#');
  if (hashIdx !== -1) str = str.slice(hashIdx + 1);
  if (str.startsWith('c=')) str = str.slice(2);
  else if (str.startsWith('share=')) str = str.slice(6);
  else {
    const m = /(?:^|&)(?:c|share)=([^&]+)/.exec(str);
    if (m) str = m[1];
  }

  const bytes = fromBase64Url(str);
  const r = new ByteReader(bytes);

  const magic = r.u8();
  if (magic !== MAGIC) {
    throw new Error(`Unsupported share codec version: 0x${magic.toString(16)}`);
  }

  const strCount = r.uint();
  const strings = new Array(strCount);
  for (let i = 0; i < strCount; i += 1) {
    const len = r.uint();
    strings[i] = textDecoder.decode(r.bytes(len));
  }

  const strAt = (idx) => {
    if (idx < 0 || idx >= strings.length) throw new Error('Invalid string index in share payload');
    return strings[idx];
  };

  const readVal = () => {
    const tag = r.u8();
    switch (tag) {
      case TAG_NULL: return null;
      case TAG_FALSE: return false;
      case TAG_TRUE: return true;
      case TAG_SINT: return r.sint();
      case TAG_F64: return r.f64();
      case TAG_STR: return strAt(r.uint());
      case TAG_ARR: {
        const len = r.uint();
        const arr = new Array(len);
        for (let i = 0; i < len; i += 1) arr[i] = readVal();
        return arr;
      }
      case TAG_OBJ: {
        const len = r.uint();
        const obj = {};
        for (let i = 0; i < len; i += 1) {
          const k = strAt(r.uint());
          const val = readVal();
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
          Object.defineProperty(obj, k, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
        return obj;
      }
      default:
        throw new Error(`Unknown value tag in share payload: ${tag}`);
    }
  };

  const titleAr = strAt(r.uint());
  const titleEn = strAt(r.uint());
  const descAr = strAt(r.uint());
  const descEn = strAt(r.uint());
  const author = strAt(r.uint());
  const created = strAt(r.uint());
  const modified = strAt(r.uint());
  const tagCount = r.uint();
  const tags = [];
  for (let i = 0; i < tagCount; i += 1) tags.push(strAt(r.uint()));

  const simMode = strAt(r.uint());
  const speed = readVal();
  const tstop = readVal();
  const tstep = readVal();
  const ac = readVal();
  const vx = readVal();
  const vy = readVal();
  const vz = readVal();

  const partCount = r.uint();
  const parts = [];
  for (let i = 0; i < partCount; i += 1) {
    const id = strAt(r.uint());
    const type = strAt(r.uint());
    const x = r.sint();
    const y = r.sint();
    const flags = r.u8();
    const rot = (flags & 3) * 90;
    const mirror = Boolean(flags & 4);
    const locked = Boolean(flags & 8);
    const hasLabel = Boolean(flags & 16);
    const label = hasLabel ? { dx: readVal(), dy: readVal() } : undefined;

    const paramCount = r.uint();
    const params = {};
    for (let k = 0; k < paramCount; k += 1) {
      const pk = strAt(r.uint());
      params[pk] = readVal();
    }

    const partObj = { id, type, x, y, rot, mirror, params };
    if (locked) partObj.locked = true;
    if (label) partObj.label = label;
    parts.push(partObj);
  }

  const wireCount = r.uint();
  const wires = [];
  for (let i = 0; i < wireCount; i += 1) {
    const id = strAt(r.uint());
    const ptCount = r.uint();
    const points = [];
    let px = 0;
    let py = 0;
    for (let j = 0; j < ptCount; j += 1) {
      px += r.sint();
      py += r.sint();
      points.push([px, py]);
    }
    wires.push({ id, points });
  }

  const probeCount = r.uint();
  const probes = [];
  for (let i = 0; i < probeCount; i += 1) {
    const id = strAt(r.uint());
    const kind = strAt(r.uint());
    const target = readVal() || {};
    const ui = readVal();
    probes.push(ui ? { id, kind, target, ui } : { id, kind, target });
  }

  const models = r.pos < r.buf.length ? readVal() : null;

  const raw = {
    meta: {
      title: { ar: titleAr, en: titleEn },
      description: { ar: descAr, en: descEn },
      author,
      created,
      modified,
      tags,
    },
    parts,
    wires,
    probes,
    sim: {
      mode: simMode,
      speed,
      tstop,
      tstep,
      ...(ac ? { ac } : {}),
    },
    view: { x: vx, y: vy, zoom: vz },
    ...(models ? { models } : {}),
  };

  return createDoc(raw);
}
