import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DOC_FORMAT,
  DOC_VERSION,
  createDoc,
  normalizeDoc,
  validateDoc,
  allocateId,
  pinWorldPos,
} from '../doc.js';
import { part as getPart } from '../../catalog/catalog.js';

describe('doc.js — creation, normalization, validation, id allocation', () => {
  it('creates a valid empty .barq v1 document', () => {
    const doc = createDoc();
    assert.equal(doc.format, DOC_FORMAT);
    assert.equal(doc.version, DOC_VERSION);
    assert.deepEqual(doc.parts, []);
    assert.deepEqual(doc.wires, []);
    assert.deepEqual(doc.probes, []);
    const res = validateDoc(doc);
    assert.equal(res.ok, true);
    assert.deepEqual(res.errors, []);
  });

  it('allocates sequential IDs R1, R2, ... and fills gaps cleanly', () => {
    const doc = createDoc({
      parts: [
        { id: 'R1', type: 'R', x: 0, y: 0 },
        { id: 'R3', type: 'R', x: 10, y: 0 },
        { id: 'Q1', type: 'NPN', x: 20, y: 0 },
      ],
      wires: [{ id: 'w1', points: [[0, 0], [4, 0]] }],
      probes: [{ id: 'P1', kind: 'scope', target: { net: 'N001' } }],
    });

    assert.equal(allocateId(doc, 'R'), 'R2');
    assert.equal(allocateId(doc, 'NPN'), 'Q2');
    assert.equal(allocateId(doc, 'PNP'), 'Q2');
    assert.equal(allocateId(doc, 'wire'), 'w2');
    assert.equal(allocateId(doc, 'probe'), 'P2');
  });

  it('normalizes engineering string params, defaults, rotations, and VPWL points', () => {
    const raw = {
      meta: { title: 'Test' },
      parts: [
        { type: 'R', x: 4.2, y: -1.9, rot: 90, params: { R: '4.7k' } },
        { type: 'VPWL', x: 10, y: 10, params: { points: '0,0; 1m,5; 2m,0' } },
        { type: 'LOGICIN', x: 20, y: 0, params: { value: true } },
      ],
      wires: [
        { points: [[0, 0], [0, 0], [5, 0], [5, 5]] },
      ],
    };

    const doc = normalizeDoc(raw);
    assert.equal(doc.parts[0].id, 'R1');
    assert.equal(doc.parts[0].x, 4);
    assert.equal(doc.parts[0].y, -2);
    assert.equal(doc.parts[0].params.R, 4700);
    assert.deepEqual(doc.parts[1].params.points, [[0, 0], [1e-3, 5], [2e-3, 0]]);
    assert.equal(doc.parts[2].params.value, 1);
    assert.equal(doc.wires[0].id, 'w1');
    assert.deepEqual(doc.wires[0].points, [[0, 0], [5, 0], [5, 5]]);

    const res = validateDoc(doc);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
  });

  it('reports bilingual schema errors for invalid documents', () => {
    const bad = createDoc({
      parts: [
        { id: 'R1', type: 'R', x: 0, y: 0, params: { R: -5 } },
        { id: 'R1', type: 'UNKNOWN_XYZ', x: 2, y: 0 },
      ],
      wires: [
        { id: 'w1', points: [[0, 0], [3, 4]] }, // diagonal!
      ],
    });
    bad.parts[0].rot = 45;
    bad.parts[1].id = 'R1'; // inject duplicate ID directly to test validateDoc

    const res = validateDoc(bad);
    assert.equal(res.ok, false);
    const codes = new Set(res.errors.map((e) => e.code));
    assert.ok(codes.has('E_PARAM_RANGE'));
    assert.ok(codes.has('E_DUPLICATE_ID'));
    assert.ok(codes.has('E_UNKNOWN_PART'));
    assert.ok(codes.has('E_ROT'));
    assert.ok(codes.has('E_WIRE_NON_ORTHOGONAL'));

    for (const e of res.errors) {
      assert.ok(e.msg.ar.length > 0 && e.msg.en.length > 0);
    }
  });

  it('computes pinWorldPos across rotation and mirror', () => {
    const npnDef = getPart('NPN');
    const cPin = npnDef.pins.find((p) => p.id === 'c'); // (1, -2)
    const bPin = npnDef.pins.find((p) => p.id === 'b'); // (-2, 0)

    assert.deepEqual(pinWorldPos({ x: 10, y: 10, rot: 0, mirror: false }, cPin), [11, 8]);
    assert.deepEqual(pinWorldPos({ x: 10, y: 10, rot: 90, mirror: false }, cPin), [12, 11]);
    assert.deepEqual(pinWorldPos({ x: 10, y: 10, rot: 180, mirror: false }, cPin), [9, 12]);
    assert.deepEqual(pinWorldPos({ x: 10, y: 10, rot: 270, mirror: false }, cPin), [8, 9]);
    // Mirror flips local X before rotation
    assert.deepEqual(pinWorldPos({ x: 10, y: 10, rot: 0, mirror: true }, bPin), [12, 10]);
    assert.deepEqual(pinWorldPos({ x: 10, y: 10, rot: 90, mirror: true }, bPin), [10, 12]);
  });
});
