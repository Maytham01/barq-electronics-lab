/**
 * SPICE netlist importer (with readable grid auto-layout) and exporter.
 * Pure ES module — runs in Node 22 and Web Workers with zero DOM access.
 *
 * Supported SPICE subset:
 *   Elements: R, C, L, V (DC/SIN/PULSE/PWL/AC), I, E, G, F, H, D, Q, M, K
 *   Cards:    .model, .tran, .ac, .op, .end
 */

import { catalog } from '../catalog/catalog.js';
import { createDoc } from './doc.js';
import { pinWorld } from './geometry.js';
import { compile } from './compile.js';
import { formatEng } from './units.js';

const SPICE_PREFIXES = {
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  k: 1e3,
  meg: 1e6,
  g: 1e9,
  t: 1e12,
};

/**
 * Parse a SPICE numeric token (case-insensitive: m = 1e-3, meg = 1e6, mil = 25.4e-6).
 * @param {string|number} raw
 * @returns {number}
 */
export function parseSpiceNum(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== 'string') return NaN;
  const s = raw.trim();
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(.*)$/.exec(s);
  if (!m) return NaN;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return NaN;
  const tail = m[2].trim().toLowerCase();
  if (!tail) return base;
  if (tail.startsWith('meg')) return base * 1e6;
  if (tail.startsWith('mil')) return base * 25.4e-6;
  const p = SPICE_PREFIXES[tail[0]];
  if (p !== undefined) return base * p;
  // Trailing unit only (e.g., "5v", "10ohm", "1hz", "2s", "1a")
  if (/^(v|a|f|h|s|hz|ohm|ohms|w)/.test(tail)) return base;
  return NaN;
}

function fmtSpice(val) {
  if (!Number.isFinite(val)) return '0';
  if (val === 0) return '0';
  const s = formatEng(val, '', { sigFigs: 4, ascii: true });
  // BARQ formatEng uses 'M' for 1e6, whereas SPICE expects 'meg'!
  return s.replace(/M$/, 'meg');
}

function spiceId(prefix, id) {
  return String(id).toUpperCase().startsWith(prefix) ? id : `${prefix}${id}`;
}

function normalizeGround(nodeName) {
  const s = String(nodeName ?? '').trim();
  if (s === '0' || s.toLowerCase() === 'gnd') return '0';
  return s;
}

/**
 * Tokenize a SPICE line respecting parentheses (e.g. SIN(0 5 1k)).
 */
function tokenizeLine(line) {
  const out = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /[\s,]/.test(line[i])) i += 1;
    if (i >= line.length) break;
    let tok = '';
    let depth = 0;
    while (i < line.length) {
      const ch = line[i];
      if (ch === '(') depth += 1;
      else if (ch === ')' && depth > 0) depth -= 1;
      if (depth === 0 && /[\s,]/.test(ch)) break;
      tok += ch;
      i += 1;
    }
    if (tok) out.push(tok);
  }
  return out;
}

function parseFuncArgs(token) {
  const open = token.indexOf('(');
  const close = token.lastIndexOf(')');
  if (open === -1 || close === -1 || close <= open) return [];
  const inner = token.slice(open + 1, close);
  return inner.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
}

/**
 * Parse key=value parameters inside a .model card or element tail.
 */
function parseKeyValues(tokens) {
  const joined = tokens.join(' ');
  const params = {};
  const re = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([^\s,)]+)/g;
  let m;
  while ((m = re.exec(joined)) !== null) {
    const key = m[1].toUpperCase();
    const num = parseSpiceNum(m[2]);
    params[key] = Number.isFinite(num) ? num : m[2];
  }
  return params;
}

/**
 * Import a SPICE netlist into a placed, readable .barq v1 document
 * with orthogonal wires and left-to-right signal flow.
 *
 * @param {string} netlistText
 * @returns {object} .barq v1 document (with optional `.models` for custom .model cards)
 */
export function importSpice(netlistText) {
  const rawLines = String(netlistText ?? '').replace(/\r\n?/g, '\n').split('\n');

  // Join continuation lines (+) and strip comments
  const logicalLines = [];
  let title = '';
  let seenFirstNonEmpty = false;
  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const raw = rawLines[idx];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // First non-empty line may be a title line if it does not look like an element or dot-card
    if (!seenFirstNonEmpty) {
      seenFirstNonEmpty = true;
      if (trimmed.startsWith('*')) {
        title = trimmed.replace(/^\*+\s*/, '').trim();
        continue;
      }
      const looksLikeCard = trimmed.startsWith('.') || /^[RCLVIEFHGDQMK]\S*\s+\S+\s+\S+/.test(trimmed.toUpperCase());
      if (!looksLikeCard && !/^[*;]/.test(trimmed)) {
        title = trimmed;
        continue;
      }
    }

    if (trimmed.startsWith('*') || trimmed.startsWith(';')) continue;
    // Strip inline semicolon comment
    const noComment = trimmed.replace(/\s*;.*$/, '').trim();
    if (!noComment) continue;

    if (noComment.startsWith('+') && logicalLines.length > 0) {
      logicalLines[logicalLines.length - 1] += ' ' + noComment.slice(1).trim();
    } else {
      logicalLines.push(noComment);
    }
  }

  const parsedElements = [];
  const couplings = [];
  const customModels = {};
  const sim = { mode: 'realtime', speed: 1, tstop: 1e-3, tstep: 1e-6 };

  for (const line of logicalLines) {
    // Handle `SIN (0 5 1k)` with space before paren by collapsing `FUNC (` -> `FUNC(`
    const normalizedLine = line.replace(/\b(SIN|PULSE|PWL)\s+\(/gi, '$1(');
    const tokens = tokenizeLine(normalizedLine);
    if (tokens.length === 0) continue;

    const head = tokens[0];
    const upperHead = head.toUpperCase();

    if (upperHead === '.END') break;

    if (upperHead === '.MODEL') {
      const mname = tokens[1];
      if (!mname) continue;
      // Parse `TYPE(...)` or `TYPE param=val`
      const restStr = tokens.slice(2).join(' ');
      const typeMatch = /^([a-zA-Z]+)\s*(?:\((.*)\)|(.*))?$/.exec(restStr);
      const kind = typeMatch ? typeMatch[1].toUpperCase() : 'D';
      const body = typeMatch ? (typeMatch[2] ?? typeMatch[3] ?? '') : '';
      const params = parseKeyValues([body]);
      customModels[mname] = { kind, ...params };
      continue;
    }

    if (upperHead === '.OP') {
      sim.mode = 'op';
      continue;
    }

    if (upperHead === '.TRAN') {
      const tstep = parseSpiceNum(tokens[1]);
      const tstop = parseSpiceNum(tokens[2]);
      sim.mode = 'tran';
      if (Number.isFinite(tstep) && tstep > 0) sim.tstep = tstep;
      if (Number.isFinite(tstop) && tstop > 0) sim.tstop = tstop;
      continue;
    }

    if (upperHead === '.AC') {
      const sweep = (tokens[1] || 'dec').toLowerCase();
      const points = Number(tokens[2]) || 20;
      const fstart = parseSpiceNum(tokens[3]) || 1;
      const fstop = parseSpiceNum(tokens[4]) || 1e6;
      sim.mode = 'ac';
      sim.ac = { sweep, points, fstart, fstop };
      continue;
    }

    if (upperHead.startsWith('.')) continue;

    const prefix = upperHead[0];
    switch (prefix) {
      case 'R': {
        if (tokens.length < 4) break;
        const val = parseSpiceNum(tokens[3]);
        parsedElements.push({
          id: head,
          type: 'R',
          pins: { a: normalizeGround(tokens[1]), b: normalizeGround(tokens[2]) },
          params: { R: Number.isFinite(val) ? val : 1000 },
        });
        break;
      }
      case 'C': {
        if (tokens.length < 4) break;
        const val = parseSpiceNum(tokens[3]);
        const kv = parseKeyValues(tokens.slice(4));
        parsedElements.push({
          id: head,
          type: 'C',
          pins: { a: normalizeGround(tokens[1]), b: normalizeGround(tokens[2]) },
          params: {
            C: Number.isFinite(val) ? val : 1e-6,
            ic: Number.isFinite(kv.IC) ? kv.IC : 0,
          },
        });
        break;
      }
      case 'L': {
        if (tokens.length < 4) break;
        const val = parseSpiceNum(tokens[3]);
        const kv = parseKeyValues(tokens.slice(4));
        parsedElements.push({
          id: head,
          type: 'L',
          pins: { a: normalizeGround(tokens[1]), b: normalizeGround(tokens[2]) },
          params: {
            L: Number.isFinite(val) ? val : 1e-3,
            ic: Number.isFinite(kv.IC) ? kv.IC : 0,
            Rs: Number.isFinite(kv.RS) ? kv.RS : 0,
          },
        });
        break;
      }
      case 'K': {
        if (tokens.length < 4) break;
        const kVal = parseSpiceNum(tokens[3]);
        couplings.push({
          id: head,
          l1: tokens[1],
          l2: tokens[2],
          k: Number.isFinite(kVal) ? kVal : 0.999,
        });
        break;
      }
      case 'V': {
        if (tokens.length < 3) break;
        const np = normalizeGround(tokens[1]);
        const nn = normalizeGround(tokens[2]);
        const rest = tokens.slice(3);
        const joinedRest = rest.join(' ');
        const sinTok = rest.find((t) => /^SIN\(/i.test(t));
        const pulseTok = rest.find((t) => /^PULSE\(/i.test(t));
        const pwlTok = rest.find((t) => /^PWL\(/i.test(t));
        const acMatch = /\bAC\s+([^\s]+)/i.exec(joinedRest);
        const acmag = acMatch ? parseSpiceNum(acMatch[1]) : 1;

        if (sinTok) {
          const args = parseFuncArgs(sinTok).map(parseSpiceNum);
          parsedElements.push({
            id: head,
            type: 'VSIN',
            pins: { p: np, n: nn },
            params: {
              VO: Number.isFinite(args[0]) ? args[0] : 0,
              VA: Number.isFinite(args[1]) ? args[1] : 5,
              f: Number.isFinite(args[2]) ? args[2] : 1000,
              td: Number.isFinite(args[3]) ? args[3] : 0,
              phase: Number.isFinite(args[5]) ? args[5] : 0,
              acmag: Number.isFinite(acmag) ? acmag : 1,
            },
          });
        } else if (pulseTok) {
          const args = parseFuncArgs(pulseTok).map(parseSpiceNum);
          parsedElements.push({
            id: head,
            type: 'VPULSE',
            pins: { p: np, n: nn },
            params: {
              V1: Number.isFinite(args[0]) ? args[0] : 0,
              V2: Number.isFinite(args[1]) ? args[1] : 5,
              TD: Number.isFinite(args[2]) ? args[2] : 0,
              TR: Number.isFinite(args[3]) ? args[3] : 1e-6,
              TF: Number.isFinite(args[4]) ? args[4] : 1e-6,
              PW: Number.isFinite(args[5]) ? args[5] : 0.5e-3,
              PER: Number.isFinite(args[6]) ? args[6] : 1e-3,
            },
          });
        } else if (pwlTok) {
          const args = parseFuncArgs(pwlTok).map(parseSpiceNum);
          const pts = [];
          for (let k = 0; k + 1 < args.length; k += 2) {
            if (Number.isFinite(args[k]) && Number.isFinite(args[k + 1])) {
              pts.push([args[k], args[k + 1]]);
            }
          }
          parsedElements.push({
            id: head,
            type: 'VPWL',
            pins: { p: np, n: nn },
            params: { points: pts.length > 0 ? pts : [[0, 0], [1e-3, 5]] },
          });
        } else {
          // DC value (may appear after `DC` keyword or directly)
          let dcVal = NaN;
          for (let k = 0; k < rest.length; k += 1) {
            if (rest[k].toUpperCase() === 'DC' && k + 1 < rest.length) {
              dcVal = parseSpiceNum(rest[k + 1]);
              break;
            }
            if (rest[k].toUpperCase() === 'AC') {
              k += 1;
              continue;
            }
            const maybe = parseSpiceNum(rest[k]);
            if (Number.isFinite(maybe)) {
              dcVal = maybe;
              break;
            }
          }
          parsedElements.push({
            id: head,
            type: 'VDC',
            pins: { p: np, n: nn },
            params: { V: Number.isFinite(dcVal) ? dcVal : 5 },
          });
        }
        break;
      }
      case 'I': {
        if (tokens.length < 4) break;
        const rest = tokens.slice(3);
        let dcVal = NaN;
        for (let k = 0; k < rest.length; k += 1) {
          if (rest[k].toUpperCase() === 'DC' && k + 1 < rest.length) {
            dcVal = parseSpiceNum(rest[k + 1]);
            break;
          }
          const maybe = parseSpiceNum(rest[k]);
          if (Number.isFinite(maybe)) {
            dcVal = maybe;
            break;
          }
        }
        parsedElements.push({
          id: head,
          type: 'IDC',
          pins: { p: normalizeGround(tokens[1]), n: normalizeGround(tokens[2]) },
          params: { I: Number.isFinite(dcVal) ? dcVal : 0.01 },
        });
        break;
      }
      case 'E': {
        if (tokens.length < 6) break;
        const gain = parseSpiceNum(tokens[5]);
        parsedElements.push({
          id: head,
          type: 'E',
          pins: {
            p: normalizeGround(tokens[1]),
            n: normalizeGround(tokens[2]),
            cp: normalizeGround(tokens[3]),
            cn: normalizeGround(tokens[4]),
          },
          params: { gain: Number.isFinite(gain) ? gain : 1 },
        });
        break;
      }
      case 'G': {
        if (tokens.length < 6) break;
        const gain = parseSpiceNum(tokens[5]);
        parsedElements.push({
          id: head,
          type: 'G',
          pins: {
            p: normalizeGround(tokens[1]),
            n: normalizeGround(tokens[2]),
            cp: normalizeGround(tokens[3]),
            cn: normalizeGround(tokens[4]),
          },
          params: { gain: Number.isFinite(gain) ? gain : 1e-3 },
        });
        break;
      }
      case 'F': {
        if (tokens.length < 5) break;
        const gain = parseSpiceNum(tokens[4]);
        parsedElements.push({
          id: head,
          type: 'F',
          pins: { p: normalizeGround(tokens[1]), n: normalizeGround(tokens[2]) },
          params: { ctrl: tokens[3], gain: Number.isFinite(gain) ? gain : 1 },
        });
        break;
      }
      case 'H': {
        if (tokens.length < 5) break;
        const gain = parseSpiceNum(tokens[4]);
        parsedElements.push({
          id: head,
          type: 'H',
          pins: { p: normalizeGround(tokens[1]), n: normalizeGround(tokens[2]) },
          params: { ctrl: tokens[3], gain: Number.isFinite(gain) ? gain : 1000 },
        });
        break;
      }
      case 'D': {
        if (tokens.length < 3) break;
        const model = tokens[3] || '1N4148';
        const isZener = /^1N47/i.test(model) || /zener/i.test(model);
        parsedElements.push({
          id: head,
          type: isZener ? 'ZD' : 'D',
          pins: { a: normalizeGround(tokens[1]), k: normalizeGround(tokens[2]) },
          params: { model },
        });
        break;
      }
      case 'Q': {
        if (tokens.length < 5) break;
        // Qname c b e [subs] model
        const hasSubs = tokens.length >= 6 && !customModels[tokens[4]] && (customModels[tokens[5]] || !/^(2N|BC|TIP)/i.test(tokens[4]));
        const model = hasSubs ? tokens[5] : tokens[4];
        const mdef = customModels[model];
        const isPnp = mdef ? mdef.kind === 'PNP' : /^(2N2907|2N3906|BC557|TIP32)/i.test(model);
        parsedElements.push({
          id: head,
          type: isPnp ? 'PNP' : 'NPN',
          pins: {
            c: normalizeGround(tokens[1]),
            b: normalizeGround(tokens[2]),
            e: normalizeGround(tokens[3]),
          },
          params: { model },
        });
        break;
      }
      case 'M': {
        if (tokens.length < 6) break;
        // Mname d g s b model [params...]
        const model = tokens[5];
        const mdef = customModels[model];
        const isPmos = mdef ? mdef.kind === 'PMOS' : /^(BS250|IRF9540|BSS84)/i.test(model);
        parsedElements.push({
          id: head,
          type: isPmos ? 'PMOS' : 'NMOS',
          pins: {
            d: normalizeGround(tokens[1]),
            g: normalizeGround(tokens[2]),
            s: normalizeGround(tokens[3]),
          },
          params: { model },
        });
        break;
      }
      default:
        break;
    }
  }

  // Merge paired K + L1 + L2 into XFMR when possible
  if (couplings.length > 0) {
    const byId = new Map(parsedElements.map((e, idx) => [e.id.toUpperCase(), { e, idx }]));
    const consumedIndices = new Set();
    for (const cpl of couplings) {
      const e1 = byId.get(cpl.l1.toUpperCase());
      const e2 = byId.get(cpl.l2.toUpperCase());
      if (e1 && e2 && e1.e.type === 'L' && e2.e.type === 'L' && !consumedIndices.has(e1.idx) && !consumedIndices.has(e2.idx)) {
        const lp = e1.e.params.L || 10e-3;
        const ls = e2.e.params.L || 10e-3;
        const n = Math.sqrt(ls / lp);
        consumedIndices.add(e1.idx);
        consumedIndices.add(e2.idx);
        parsedElements.push({
          id: cpl.id.replace(/^K/i, 'T') || cpl.id,
          type: 'XFMR',
          pins: {
            p1: e1.e.pins.a,
            p2: e1.e.pins.b,
            s1: e2.e.pins.a,
            s2: e2.e.pins.b,
          },
          params: { Lp: lp, n, k: cpl.k },
        });
      }
    }
    if (consumedIndices.size > 0) {
      const kept = parsedElements.filter((_, idx) => !consumedIndices.has(idx));
      parsedElements.length = 0;
      parsedElements.push(...kept);
    }
  }

  // ── Readable Grid Auto-Layout (sources left, flow left->right, ground bottom, orthogonal wires) ──
  const parts = [];
  const wires = [];

  if (parsedElements.length > 0) {
    // Compute net BFS depth from source output nodes
    const netNeighbors = new Map();
    const addAdj = (u, v) => {
      if (u === '0' || v === '0' || u === v) return;
      if (!netNeighbors.has(u)) netNeighbors.set(u, new Set());
      if (!netNeighbors.has(v)) netNeighbors.set(v, new Set());
      netNeighbors.get(u).add(v);
      netNeighbors.get(v).add(u);
    };

    const seedNets = new Set();
    const isSourceType = (t) => ['VDC', 'VSIN', 'VPULSE', 'VPWL', 'IDC', 'FGEN', 'E', 'G', 'F', 'H'].includes(t);

    for (const el of parsedElements) {
      const netVals = Object.values(el.pins).filter((n) => n !== '0');
      for (let i = 0; i < netVals.length; i += 1) {
        for (let j = i + 1; j < netVals.length; j += 1) {
          addAdj(netVals[i], netVals[j]);
        }
      }
      if (isSourceType(el.type)) {
        for (const n of netVals) seedNets.add(n);
      }
    }

    const netDepth = new Map();
    const q = [];
    for (const n of seedNets) {
      netDepth.set(n, 0);
      q.push(n);
    }
    for (let head = 0; head < q.length; head += 1) {
      const cur = q[head];
      const d = netDepth.get(cur);
      for (const nb of netNeighbors.get(cur) ?? []) {
        if (!netDepth.has(nb)) {
          netDepth.set(nb, d + 1);
          q.push(nb);
        }
      }
    }

    // Assign column per element
    const colBuckets = new Map();
    for (const el of parsedElements) {
      let col = 0;
      if (!isSourceType(el.type)) {
        const depths = Object.values(el.pins)
          .filter((n) => n !== '0')
          .map((n) => netDepth.get(n) ?? 1);
        const minD = depths.length > 0 ? Math.min(...depths) : 1;
        col = minD + 1;
      }
      if (!colBuckets.has(col)) colBuckets.set(col, []);
      colBuckets.get(col).push(el);
    }

    // Compact column indices (0, 1, 2...)
    const sortedCols = [...colBuckets.keys()].sort((a, b) => a - b);
    const COL_SPACING = 18;
    const ROW_SPACING = 8;

    let maxRowCount = 1;
    for (const colKey of sortedCols) {
      maxRowCount = Math.max(maxRowCount, colBuckets.get(colKey).length);
    }

    const pinTargetsByNet = new Map(); // netName -> Array<{ x, y, partId }>
    const placedPinCoords = new Set(); // "x,y" to prevent accidental hits

    sortedCols.forEach((colKey, colIdx) => {
      const bucket = colBuckets.get(colKey);
      const x = colIdx * COL_SPACING + 4;
      bucket.forEach((el, rowIdx) => {
        const y = rowIdx * ROW_SPACING + 4;
        // Orient grounded 2-pin passives vertically if one pin is '0' so ground drops cleanly downward!
        let rot = 0;
        if (['R', 'C', 'CPOL', 'L', 'D', 'ZD'].includes(el.type)) {
          const pinEntries = Object.entries(el.pins);
          if (pinEntries[1][1] === '0' && pinEntries[0][1] !== '0') {
            rot = 90; // first pin top, second pin ('0') bottom
          } else if (pinEntries[0][1] === '0' && pinEntries[1][1] !== '0') {
            rot = 270; // first pin ('0') bottom, second pin top
          }
        }

        const partObj = {
          id: el.id,
          type: el.type,
          x,
          y,
          rot,
          mirror: false,
          params: el.params,
        };
        parts.push(partObj);

        const def = catalog[el.type];
        for (const pinDef of def.pins) {
          const netName = el.pins[pinDef.id];
          if (!netName) continue;
          const [wx, wy] = pinWorld(partObj, pinDef);
          placedPinCoords.add(`${wx},${wy}`);
          if (!pinTargetsByNet.has(netName)) pinTargetsByNet.set(netName, []);
          pinTargetsByNet.get(netName).push({ x: wx, y: wy, partId: el.id });
        }
      });
    });

    const maxY = maxRowCount * ROW_SPACING + 4;
    let wireCounter = 1;

    // Track globally occupied vertical drop columns so distinct nets never overlap vertically
    const occupiedVerticalX = new Map(); // x -> Array<[yMin, yMax, netName]>
    const verticalOverlapsForeign = (x, y1, y2, netName) => {
      const a = Math.min(y1, y2);
      const b = Math.max(y1, y2);
      // Check pins on other nets along this vertical line
      for (let yy = a; yy <= b; yy += 1) {
        if (placedPinCoords.has(`${x},${yy}`)) {
          const ownerPins = pinTargetsByNet.get(netName) ?? [];
          if (!ownerPins.some((op) => op.x === x && op.y === yy)) return true;
        }
      }
      // Check existing vertical wires on other nets
      for (const [ya, yb, owner] of occupiedVerticalX.get(x) ?? []) {
        if (owner !== netName && a <= yb && b >= ya) return true;
      }
      return false;
    };
    const horizontalHitsForeignPin = (x1, x2, y, netName) => {
      const a = Math.min(x1, x2);
      const b = Math.max(x1, x2);
      for (let xx = a; xx <= b; xx += 1) {
        if (placedPinCoords.has(`${xx},${y}`)) {
          const ownerPins = pinTargetsByNet.get(netName) ?? [];
          if (!ownerPins.some((op) => op.x === xx && op.y === y)) return true;
        }
      }
      return false;
    };
    const recordVertical = (x, y1, y2, netName) => {
      if (!occupiedVerticalX.has(x)) occupiedVerticalX.set(x, []);
      occupiedVerticalX.get(x).push([Math.min(y1, y2), Math.max(y1, y2), netName]);
    };

    // Route ground '0' along a bottom ground bus with a GND symbol dropped at its endpoint
    const gndPins = pinTargetsByNet.get('0') ?? [];
    if (gndPins.length > 0) {
      const gndBusY = maxY + 4;
      const gndDropXs = [];

      for (const gp of gndPins) {
        let dropX = gp.x;
        if (verticalOverlapsForeign(dropX, gp.y, gndBusY, '0')) {
          let offset = 1;
          while (
            offset < 16 && (
              verticalOverlapsForeign(gp.x + offset, gp.y, gndBusY, '0') ||
              horizontalHitsForeignPin(gp.x, gp.x + offset, gp.y, '0')
            )
          ) {
            offset += 1;
          }
          dropX = gp.x + offset;
          wires.push({ id: `w${wireCounter++}`, points: [[gp.x, gp.y], [dropX, gp.y], [dropX, gndBusY]] });
        } else if (gp.y !== gndBusY) {
          wires.push({ id: `w${wireCounter++}`, points: [[dropX, gp.y], [dropX, gndBusY]] });
        }
        recordVertical(dropX, gp.y, gndBusY, '0');
        gndDropXs.push(dropX);
      }

      const gndX = gndDropXs[0];
      const minGX = Math.min(gndX, ...gndDropXs);
      const maxGX = Math.max(gndX, ...gndDropXs);
      if (minGX !== maxGX) {
        wires.push({ id: `w${wireCounter++}`, points: [[minGX, gndBusY], [maxGX, gndBusY]] });
      }
      // Drop a dedicated vertical stub down to GND1 so GND1.g sits at a wire endpoint
      parts.push({ id: 'GND1', type: 'GND', x: gndX, y: gndBusY + 2, rot: 0, mirror: false, params: {} });
      wires.push({ id: `w${wireCounter++}`, points: [[gndX, gndBusY], [gndX, gndBusY + 2]] });
    }

    // Route each non-ground net on its own horizontal bus track at the top so trunks never collide
    const nonGndNets = [...pinTargetsByNet.entries()]
      .filter(([name]) => name !== '0')
      .sort((a, b) => a[0].localeCompare(b[0]));

    nonGndNets.forEach(([netName, pts], idx) => {
      const uniqPts = [];
      const seenPt = new Set();
      for (const pt of pts) {
        const k = `${pt.x},${pt.y}`;
        if (!seenPt.has(k)) {
          seenPt.add(k);
          uniqPts.push(pt);
        }
      }
      if (uniqPts.length <= 1) return;

      const trackY = -2 - idx;
      const dropXs = [];

      for (const pt of uniqPts) {
        let dropX = pt.x;
        if (verticalOverlapsForeign(dropX, trackY, pt.y, netName)) {
          let offset = 1;
          while (
            offset < 16 && (
              verticalOverlapsForeign(pt.x + offset, trackY, pt.y, netName) ||
              horizontalHitsForeignPin(pt.x, pt.x + offset, pt.y, netName)
            )
          ) {
            offset += 1;
          }
          dropX = pt.x + offset;
          wires.push({
            id: `w${wireCounter++}`,
            points: [[pt.x, pt.y], [dropX, pt.y], [dropX, trackY]],
          });
        } else {
          wires.push({
            id: `w${wireCounter++}`,
            points: [[pt.x, pt.y], [dropX, trackY]],
          });
        }
        recordVertical(dropX, trackY, pt.y, netName);
        dropXs.push(dropX);
      }

      const minX = Math.min(...dropXs);
      const maxX = Math.max(...dropXs);
      if (minX !== maxX) {
        wires.push({ id: `w${wireCounter++}`, points: [[minX, trackY], [maxX, trackY]] });
      }
    });
  }

  const doc = createDoc({
    meta: {
      title: title ? { ar: title, en: title } : { ar: 'دارة SPICE مستوردة', en: 'Imported SPICE Circuit' },
      description: { ar: 'مستوردة من قائمة شبكة SPICE', en: 'Imported from SPICE netlist' },
    },
    parts,
    wires,
    sim,
  });

  if (Object.keys(customModels).length > 0) {
    doc.models = customModels;
  }

  return doc;
}

/**
 * Export a .barq circuit document to a SPICE netlist string.
 * @param {object} doc
 * @returns {string}
 */
export function exportSpice(doc) {
  const compiled = compile(doc);
  const title = doc?.meta?.title?.en || doc?.meta?.title?.ar || 'BARQ Circuit';
  const lines = [`* ${title}`];
  const emittedModels = new Set();

  for (const el of compiled.analog.elements) {
    const n = el.nodes;
    const p = el.params ?? {};
    switch (el.type) {
      case 'R':
        lines.push(`${spiceId('R', el.id)} ${n[0]} ${n[1]} ${fmtSpice(p.R ?? 1000)}`);
        break;
      case 'POT': {
        const R = Number(p.R ?? 10000);
        const pos = Math.min(0.9999, Math.max(0.0001, Number(p.pos ?? 0.5)));
        lines.push(`R${el.id}_a ${n[0]} ${n[1]} ${fmtSpice(R * pos)}`);
        lines.push(`R${el.id}_b ${n[1]} ${n[2]} ${fmtSpice(R * (1 - pos))}`);
        break;
      }
      case 'C':
      case 'CPOL':
        lines.push(`${spiceId('C', el.id)} ${n[0]} ${n[1]} ${fmtSpice(p.C ?? 1e-6)}${p.ic ? ` IC=${fmtSpice(p.ic)}` : ''}`);
        break;
      case 'L':
        lines.push(`${spiceId('L', el.id)} ${n[0]} ${n[1]} ${fmtSpice(p.L ?? 1e-3)}${p.ic ? ` IC=${fmtSpice(p.ic)}` : ''}`);
        break;
      case 'XFMR': {
        const lp = Number(p.Lp ?? 10e-3);
        const ratio = Number(p.n ?? 1);
        const ls = lp * ratio * ratio;
        const k = Number(p.k ?? 0.999);
        lines.push(`L${el.id}_p ${n[0]} ${n[1]} ${fmtSpice(lp)}`);
        lines.push(`L${el.id}_s ${n[2]} ${n[3]} ${fmtSpice(ls)}`);
        lines.push(`K${el.id} L${el.id}_p L${el.id}_s ${k}`);
        break;
      }
      case 'VDC':
        lines.push(`${spiceId('V', el.id)} ${n[0]} ${n[1]} DC ${fmtSpice(p.V ?? 5)}`);
        break;
      case 'BAT': {
        const rint = Number(p.Rint ?? 0);
        const vId = spiceId('V', el.id);
        if (rint > 0) {
          const mid = `${el.id}_int`;
          lines.push(`${vId} ${mid} ${n[1]} DC ${fmtSpice(p.V ?? 9)}`);
          lines.push(`R${el.id}_int ${mid} ${n[0]} ${fmtSpice(rint)}`);
        } else {
          lines.push(`${vId} ${n[0]} ${n[1]} DC ${fmtSpice(p.V ?? 9)}`);
        }
        break;
      }
      case 'AMMETER':
        lines.push(`${spiceId('V', el.id)} ${n[0]} ${n[1]} DC 0`);
        break;
      case 'IDC':
        lines.push(`${spiceId('I', el.id)} ${n[0]} ${n[1]} DC ${fmtSpice(p.I ?? 0.01)}`);
        break;
      case 'VSIN':
        lines.push(
          `${spiceId('V', el.id)} ${n[0]} ${n[1]} SIN(${fmtSpice(p.VO ?? 0)} ${fmtSpice(p.VA ?? 5)} ${fmtSpice(p.f ?? 1000)} ${fmtSpice(p.td ?? 0)} 0 ${p.phase ?? 0}) AC ${fmtSpice(p.acmag ?? 1)}`,
        );
        break;
      case 'VPULSE':
        lines.push(
          `${spiceId('V', el.id)} ${n[0]} ${n[1]} PULSE(${fmtSpice(p.V1 ?? 0)} ${fmtSpice(p.V2 ?? 5)} ${fmtSpice(p.TD ?? 0)} ${fmtSpice(p.TR ?? 1e-6)} ${fmtSpice(p.TF ?? 1e-6)} ${fmtSpice(p.PW ?? 0.5e-3)} ${fmtSpice(p.PER ?? 1e-3)})`,
        );
        break;
      case 'VPWL': {
        const pts = (Array.isArray(p.points) ? p.points : []).map(([t, v]) => `${fmtSpice(t)} ${fmtSpice(v)}`).join(' ');
        lines.push(`${spiceId('V', el.id)} ${n[0]} ${n[1]} PWL(${pts})`);
        break;
      }
      case 'FGEN': {
        const amp = Number(p.amp ?? 5);
        const off = Number(p.offset ?? 0);
        const f = Number(p.f ?? 1000);
        const vId = spiceId('V', el.id);
        const per = 1 / Math.max(1e-9, f);
        if (p.wave === 'square') {
          const pw = per * (p.duty ?? 0.5);
          lines.push(`${vId} ${n[0]} ${n[1]} PULSE(${fmtSpice(off - amp)} ${fmtSpice(off + amp)} 0 1n 1n ${fmtSpice(pw)} ${fmtSpice(per)})`);
        } else if (p.wave === 'triangle') {
          const half = per * 0.5;
          lines.push(`${vId} ${n[0]} ${n[1]} PULSE(${fmtSpice(off - amp)} ${fmtSpice(off + amp)} 0 ${fmtSpice(half)} ${fmtSpice(half)} 1p ${fmtSpice(per)})`);
        } else if (p.wave === 'saw') {
          lines.push(`${vId} ${n[0]} ${n[1]} PULSE(${fmtSpice(off - amp)} ${fmtSpice(off + amp)} 0 ${fmtSpice(per * 0.999)} ${fmtSpice(per * 0.001)} 1p ${fmtSpice(per)})`);
        } else {
          lines.push(`${vId} ${n[0]} ${n[1]} SIN(${fmtSpice(off)} ${fmtSpice(amp)} ${fmtSpice(f)})`);
        }
        break;
      }
      case 'E':
        lines.push(`${spiceId('E', el.id)} ${n[0]} ${n[1]} ${n[2]} ${n[3]} ${p.gain ?? 1}`);
        break;
      case 'G':
        lines.push(`${spiceId('G', el.id)} ${n[0]} ${n[1]} ${n[2]} ${n[3]} ${fmtSpice(p.gain ?? 1e-3)}`);
        break;
      case 'F':
        lines.push(`${spiceId('F', el.id)} ${n[0]} ${n[1]} ${spiceId('V', p.ctrl ?? 'V1')} ${p.gain ?? 1}`);
        break;
      case 'H':
        lines.push(`${spiceId('H', el.id)} ${n[0]} ${n[1]} ${spiceId('V', p.ctrl ?? 'V1')} ${fmtSpice(p.gain ?? 1000)}`);
        break;
      case 'D':
      case 'ZD':
      case 'LED': {
        const mname = p.model || '1N4148';
        lines.push(`${spiceId('D', el.id)} ${n[0]} ${n[1]} ${mname}`);
        emittedModels.add(mname);
        break;
      }
      case 'NPN':
      case 'PNP': {
        const mname = p.model || (el.type === 'NPN' ? '2N2222' : '2N2907');
        lines.push(`${spiceId('Q', el.id)} ${n[0]} ${n[1]} ${n[2]} ${mname}`);
        emittedModels.add(mname);
        break;
      }
      case 'NMOS':
      case 'PMOS': {
        const mname = p.model || (el.type === 'NMOS' ? '2N7000' : 'BS250');
        lines.push(`${spiceId('M', el.id)} ${n[0]} ${n[1]} ${n[2]} ${n[2]} ${mname}`);
        emittedModels.add(mname);
        break;
      }
      case 'SW':
      case 'PB':
        lines.push(`R${el.id} ${n[0]} ${n[1]} ${p.closed ? '1m' : '1G'}`);
        break;
      case 'SPDT':
        lines.push(`R${el.id}_a ${n[0]} ${n[1]} ${p.pos === 'a' ? '1m' : '1G'}`);
        lines.push(`R${el.id}_b ${n[0]} ${n[2]} ${p.pos === 'b' ? '1m' : '1G'}`);
        break;
      default:
        lines.push(`* Unsupported SPICE element ${el.id} (${el.type}) nodes=[${n.join(' ')}]`);
        break;
    }
  }

  for (const mname of emittedModels) {
    const m = compiled.analog.models[mname];
    if (!m) continue;
    const spiceKind = m.kind === 'LED' ? 'D' : m.kind;
    if (!['D', 'NPN', 'PNP', 'NMOS', 'PMOS'].includes(spiceKind)) continue;
    const kv = Object.entries(m)
      .filter(([k, v]) => k !== 'kind' && k !== 'source' && k !== 'polarity' && k !== 'color' && typeof v === 'number')
      .map(([k, v]) => `${k}=${fmtSpice(v)}`)
      .join(' ');
    lines.push(`.model ${mname} ${spiceKind}(${kv})`);
  }

  const sim = doc?.sim ?? {};
  if (sim.mode === 'op') {
    lines.push('.op');
  } else if (sim.mode === 'ac' && sim.ac) {
    lines.push(`.ac ${sim.ac.sweep || 'dec'} ${sim.ac.points || 20} ${fmtSpice(sim.ac.fstart || 1)} ${fmtSpice(sim.ac.fstop || 1e6)}`);
  } else {
    lines.push(`.tran ${fmtSpice(sim.tstep ?? 1e-6)} ${fmtSpice(sim.tstop ?? 1e-3)}`);
  }
  lines.push('.end');
  return lines.join('\n');
}
