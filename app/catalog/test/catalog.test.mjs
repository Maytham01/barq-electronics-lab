import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GRID, catalog, part, list, CATEGORIES } from '../catalog.js';

const EXPECTED_PARTS = {
  GND: ['g'],
  VCC: ['n'],
  LABEL: ['n'],
  R: ['a', 'b'],
  POT: ['a', 'w', 'b'],
  C: ['a', 'b'],
  CPOL: ['p', 'n'],
  L: ['a', 'b'],
  XFMR: ['p1', 'p2', 's1', 's2'],
  VDC: ['p', 'n'],
  BAT: ['p', 'n'],
  IDC: ['p', 'n'],
  VSIN: ['p', 'n'],
  VPULSE: ['p', 'n'],
  VPWL: ['p', 'n'],
  FGEN: ['p', 'n'],
  E: ['p', 'n', 'cp', 'cn'],
  G: ['p', 'n', 'cp', 'cn'],
  F: ['p', 'n'],
  H: ['p', 'n'],
  D: ['a', 'k'],
  ZD: ['a', 'k'],
  LED: ['a', 'k'],
  NPN: ['c', 'b', 'e'],
  PNP: ['c', 'b', 'e'],
  NMOS: ['d', 'g', 's'],
  PMOS: ['d', 'g', 's'],
  OPAMP: ['inp', 'inn', 'out'],
  SW: ['a', 'b'],
  PB: ['a', 'b'],
  SPDT: ['c', 'a', 'b'],
  LAMP: ['a', 'b'],
  AMMETER: ['a', 'b'],
  TIMER555: ['gnd', 'trig', 'out', 'reset', 'ctrl', 'thr', 'dis', 'vcc'],
  AND: ['a', 'b', 'y'],
  OR: ['a', 'b', 'y'],
  NAND: ['a', 'b', 'y'],
  NOR: ['a', 'b', 'y'],
  XOR: ['a', 'b', 'y'],
  XNOR: ['a', 'b', 'y'],
  NOT: ['a', 'y'],
  BUF: ['a', 'y'],
  DFF: ['d', 'clk', 'q', 'qn'],
  JKFF: ['j', 'k', 'clk', 'q', 'qn'],
  CLOCK: ['y'],
  LOGICIN: ['y'],
  LOGICOUT: ['a'],
  SEG7: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  COUNTER4: ['clk', 'rst', 'q0', 'q1', 'q2', 'q3'],
};

describe('catalog.js (CONTRACT §3)', () => {
  it('exports GRID = 1 and all expected parts with exact pin IDs in order', () => {
    assert.equal(GRID, 1);
    for (const [type, expectedPins] of Object.entries(EXPECTED_PARTS)) {
      const entry = part(type);
      assert.ok(entry, `missing catalog entry for ${type}`);
      assert.equal(entry.type, type);
      assert.deepEqual(entry.pins.map((p) => p.id), expectedPins, `pin order mismatch for ${type}`);
    }
    assert.equal(part('NONEXISTENT'), undefined);
    assert.equal(part('toString'), undefined);
  });

  it('validates schema invariants on every catalog entry', () => {
    const validDomains = new Set(['analog', 'digital', 'mixed', 'meta']);
    const validCats = new Set(['passive', 'sources', 'semis', 'ics', 'logic', 'io', 'meta', 'instrument']);
    const validParamKinds = new Set(['number', 'enum', 'bool', 'model', 'string']);

    const all = list();
    assert.ok(all.length >= Object.keys(EXPECTED_PARTS).length);

    for (const entry of all) {
      assert.ok(validDomains.has(entry.domain), `${entry.type} invalid domain`);
      assert.ok(validCats.has(entry.category), `${entry.type} invalid category`);
      assert.equal(typeof entry.name?.ar, 'string', `${entry.type} missing Arabic name`);
      assert.equal(typeof entry.name?.en, 'string', `${entry.type} missing English name`);
      assert.ok(entry.name.ar.length > 0 && entry.name.en.length > 0);
      assert.equal(typeof entry.prefix, 'string');

      // bbox integers and positive dimensions
      for (const k of ['x', 'y', 'w', 'h']) {
        assert.ok(Number.isInteger(entry.bbox[k]), `${entry.type}.bbox.${k} must be integer`);
      }
      assert.ok(entry.bbox.w > 0 && entry.bbox.h > 0);

      // pins: integer coordinates inside or on bbox, unique ids
      const pinIds = new Set();
      for (const pin of entry.pins) {
        assert.ok(!pinIds.has(pin.id), `${entry.type} duplicate pin ${pin.id}`);
        pinIds.add(pin.id);
        assert.ok(Number.isInteger(pin.x) && Number.isInteger(pin.y), `${entry.type}.${pin.id} non-integer pin`);
        assert.ok(
          pin.x >= entry.bbox.x && pin.x <= entry.bbox.x + entry.bbox.w &&
          pin.y >= entry.bbox.y && pin.y <= entry.bbox.y + entry.bbox.h,
          `${entry.type}.${pin.id} (${pin.x},${pin.y}) outside bbox ${JSON.stringify(entry.bbox)}`
        );
        if (entry.domain === 'digital') {
          assert.equal(pin.digital, true, `${entry.type}.${pin.id} should be digital:true`);
        }
      }

      // params
      for (const p of entry.params) {
        assert.ok(validParamKinds.has(p.kind), `${entry.type}.${p.key} invalid kind`);
        assert.equal(typeof p.label?.ar, 'string', `${entry.type}.${p.key} missing ar label`);
        assert.equal(typeof p.label?.en, 'string', `${entry.type}.${p.key} missing en label`);
        assert.notEqual(p.default, undefined, `${entry.type}.${p.key} missing default`);
      }
    }
  });

  it('filters by category via list(category)', () => {
    for (const c of CATEGORIES) {
      const items = list(c.id);
      assert.ok(items.length > 0, `category ${c.id} should not be empty`);
      for (const item of items) {
        assert.equal(item.category, c.id);
      }
    }
    assert.deepEqual(list('nonexistent'), []);
  });

  it('catalog is frozen against accidental mutation', () => {
    assert.throws(() => {
      catalog.R.prefix = 'X';
    }, TypeError);
  });
});
