import test from 'node:test';
import assert from 'node:assert/strict';

import * as catalog from '../../catalog/catalog.js';
import { createDoc } from '../../model/doc.js';
import { createHistory } from '../../model/history.js';
import {
  buildPlacePartOps,
  buildMoveOps,
  buildRotateOps,
  buildMirrorOps,
  buildDeleteOps,
  buildAddWireOp,
  serializeClipboard,
  parseClipboard,
  buildPasteOps,
} from '../ops.js';
import { parseAndValidateParam } from '../adapter.js';
import { computeConnectivity } from '../connectivity-fallback.js';

test('buildPlacePartOps splices inline wire on drop and undo restores cleanly', () => {
  const doc = createDoc({
    wires: [{ id: 'w1', points: [[0, 0], [10, 0]] }],
  });
  const history = createHistory(doc);

  // Drop R1 at (5, 0): pins at (3, 0) and (7, 0) lie on w1
  const placed = buildPlacePartOps(history.doc, catalog, 'R', 5, 0);
  assert.equal(placed.partId, 'R1');
  history.apply(placed.op);

  assert.equal(history.doc.parts.length, 1);
  assert.equal(history.doc.wires.length, 2);
  assert.deepEqual(history.doc.wires[0].points, [[0, 0], [3, 0]]);
  assert.deepEqual(history.doc.wires[1].points, [[7, 0], [10, 0]]);

  // Verify R1 is now in series (two distinct nets on a and b!)
  const conn = computeConnectivity(history.doc, catalog);
  assert.notEqual(conn.pinNet['R1.a'], conn.pinNet['R1.b']);

  assert.equal(history.undo(), true);
  assert.equal(history.doc.parts.length, 0);
  assert.equal(history.doc.wires.length, 1);
  assert.deepEqual(history.doc.wires[0].points, [[0, 0], [10, 0]]);
});

test('buildMoveOps rubber-bands connected wires and supports full undo/redo', () => {
  const doc = createDoc({
    parts: [
      { id: 'R1', type: 'R', x: 4, y: 0, rot: 0, mirror: false, params: { R: 1000 } },
    ],
    wires: [
      { id: 'w1', points: [[6, 0], [12, 0], [12, 5]] },
    ],
  });
  const history = createHistory(doc);
  const moveOp = buildMoveOps(history.doc, catalog, ['R1'], 2, 3);
  history.apply(moveOp);

  assert.equal(history.doc.parts[0].x, 6);
  assert.equal(history.doc.parts[0].y, 3);
  assert.deepEqual(history.doc.wires[0].points, [[8, 3], [12, 3], [12, 5]]);

  const conn = computeConnectivity(history.doc, catalog);
  assert.equal(conn.pinNet['R1.b'], conn.wireNet.w1);

  assert.equal(history.undo(), true);
  assert.equal(history.doc.parts[0].x, 4);
  assert.deepEqual(history.doc.wires[0].points, [[6, 0], [12, 0], [12, 5]]);
});

test('buildRotateOps and buildMirrorOps transform parts and rubber-band wires', () => {
  const doc = createDoc({
    parts: [
      { id: 'D1', type: 'D', x: 5, y: 5, rot: 0, mirror: false, params: { model: '1N4148' } },
    ],
    wires: [
      { id: 'w1', points: [[7, 5], [12, 5]] }, // attached to D1.k at (7, 5)
    ],
  });
  const history = createHistory(doc);

  // Rotate 90 CW: D1.k moves from (7, 5) to (5, 7)
  history.apply(buildRotateOps(history.doc, catalog, ['D1'], 90));
  assert.equal(history.doc.parts[0].rot, 90);
  const connAfterRot = computeConnectivity(history.doc, catalog);
  assert.equal(connAfterRot.pinNet['D1.k'], connAfterRot.wireNet.w1);

  // Undo back to rot=0, then mirror: D1.k moves from (7, 5) to (3, 5)
  history.undo();
  history.apply(buildMirrorOps(history.doc, catalog, ['D1']));
  assert.equal(history.doc.parts[0].mirror, true);
  const connAfterMirror = computeConnectivity(history.doc, catalog);
  assert.equal(connAfterMirror.pinNet['D1.k'], connAfterMirror.wireNet.w1);
});

test('clipboard serialize/parse/paste duplicates without id collisions', () => {
  const doc = createDoc({
    parts: [
      { id: 'R1', type: 'R', x: 2, y: 2, rot: 0, mirror: false, params: { R: 4700 } },
    ],
    wires: [
      { id: 'w1', points: [[4, 2], [8, 2]] },
    ],
  });
  const history = createHistory(doc);
  const json = serializeClipboard(history.doc, ['R1', 'w1']);
  const parsed = parseClipboard(json);
  assert.equal(parsed.format, 'barq-clip');

  const pasted = buildPasteOps(history.doc, catalog, json, [3, 4]);
  assert.deepEqual(pasted.pastedIds, ['R2', 'w2']);
  history.apply(pasted.op);

  assert.equal(history.doc.parts.length, 2);
  assert.equal(history.doc.parts[1].id, 'R2');
  assert.equal(history.doc.parts[1].x, 5);
  assert.equal(history.doc.parts[1].y, 6);
  assert.equal(history.doc.parts[1].params.R, 4700);
  assert.equal(history.doc.wires.length, 2);
  assert.deepEqual(history.doc.wires[1].points, [[7, 6], [11, 6]]);
});

test('buildDeleteOps and buildAddWireOp work cleanly through history', () => {
  const history = createHistory(createDoc());
  const wOp = buildAddWireOp(history.doc, catalog, [[0, 0], [3, 0], [6, 0], [6, 4]]);
  history.apply(wOp.op);
  assert.equal(history.doc.wires.length, 1);
  assert.deepEqual(history.doc.wires[0].points, [[0, 0], [6, 0], [6, 4]]);

  history.apply(buildDeleteOps(history.doc, [wOp.wireId]));
  assert.equal(history.doc.wires.length, 0);
  history.undo();
  assert.equal(history.doc.wires.length, 1);
});

test('parseAndValidateParam validates engineering units and bounds', () => {
  const rSpec = catalog.part('R').params[0];
  assert.deepEqual(parseAndValidateParam(rSpec, '4.7k'), { ok: true, value: 4700 });
  assert.deepEqual(parseAndValidateParam(rSpec, '1meg'), { ok: true, value: 1e6 });
  assert.equal(parseAndValidateParam(rSpec, 'abc').ok, false);
  assert.equal(parseAndValidateParam(rSpec, '0').ok, false); // min is 1e-6

  const lblSpec = catalog.part('LABEL').params[0];
  assert.equal(parseAndValidateParam(lblSpec, '   ').ok, false);
  assert.deepEqual(parseAndValidateParam(lblSpec, ' VCC '), { ok: true, value: 'VCC' });
});

test('move along attached wire followed by rotate keeps both wires attached without phantom split', () => {
  const doc = createDoc({
    parts: [
      { id: 'SW1', type: 'SW', x: 6, y: 2, rot: 0, mirror: false, params: { closed: true } },
    ],
    wires: [
      { id: 'w1', points: [[2, 4], [2, 2], [4, 2]] },
      { id: 'w2', points: [[8, 2], [10, 2]] },
    ],
  });
  const history = createHistory(doc);

  // Move SW1 +1 in X (sliding SW1.b from (8,2) to (9,2) along w2)
  history.apply(buildMoveOps(history.doc, catalog, ['SW1'], 1, 0));
  assert.deepEqual(history.doc.wires[1].points, [[9, 2], [10, 2]]);

  // Rotate SW1 90 CW: SW1.b moves to (7,4), and w2 must stay attached to (7,4)!
  history.apply(buildRotateOps(history.doc, catalog, ['SW1'], 90));
  const conn = computeConnectivity(history.doc, catalog);
  assert.equal(conn.pinNet['SW1.a'], conn.wireNet.w1);
  assert.equal(conn.pinNet['SW1.b'], conn.wireNet.w2);
});

test('locked parts cannot be moved, rotated, mirrored, or deleted', () => {
  const doc = createDoc({
    parts: [
      { id: 'R1', type: 'R', x: 4, y: 4, rot: 0, mirror: false, locked: true, params: { R: 1000 } },
    ],
  });
  assert.equal(buildMoveOps(doc, catalog, ['R1'], 2, 2), null);
  assert.equal(buildRotateOps(doc, catalog, ['R1'], 90), null);
  assert.equal(buildMirrorOps(doc, catalog, ['R1']), null);
  assert.equal(buildDeleteOps(doc, ['R1']), null);
});
