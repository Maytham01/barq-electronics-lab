import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDoc, cloneDoc } from '../doc.js';
import { createHistory } from '../history.js';

describe('history.js — ops, inverse ops, undo/redo, batching', () => {
  it('supports add, remove, move, set, rotate with exact undo/redo', () => {
    const initial = createDoc();
    const snap0 = cloneDoc(initial);
    const h = createHistory(initial);

    assert.equal(h.canUndo, false);
    assert.equal(h.canRedo, false);

    const events = [];
    const off = h.onChange((e) => events.push(e.source));

    h.apply({ op: 'add', item: { id: 'R1', type: 'R', x: 10, y: 4, rot: 0, mirror: false, params: { R: 1000 } } });
    assert.equal(h.doc.parts.length, 1);
    assert.equal(h.canUndo, true);
    assert.equal(h.canRedo, false);

    h.apply({ op: 'move', ids: ['R1'], dx: 3, dy: -2 });
    assert.equal(h.doc.parts[0].x, 13);
    assert.equal(h.doc.parts[0].y, 2);

    h.apply({ op: 'rotate', ids: ['R1'] });
    assert.equal(h.doc.parts[0].rot, 90);

    h.apply({ op: 'set', id: 'R1', path: 'params.R', value: 4700 });
    assert.equal(h.doc.parts[0].params.R, 4700);

    h.apply({ op: 'set', id: 'doc', path: 'meta.title.en', value: 'Divider' });
    assert.equal(h.doc.meta.title.en, 'Divider');

    const snapFinal = cloneDoc(h.doc);

    // Undo all 5 ops
    for (let i = 0; i < 5; i += 1) {
      assert.equal(h.undo(), true);
    }
    assert.equal(h.canUndo, false);
    assert.equal(h.canRedo, true);
    assert.deepEqual(h.doc, snap0);

    // Redo all 5 ops
    for (let i = 0; i < 5; i += 1) {
      assert.equal(h.redo(), true);
    }
    assert.equal(h.canRedo, false);
    assert.deepEqual(h.doc, snapFinal);

    // Remove and undo back at original index
    h.apply({ op: 'remove', id: 'R1' });
    assert.equal(h.doc.parts.length, 0);
    h.undo();
    assert.equal(h.doc.parts.length, 1);
    assert.equal(h.doc.parts[0].id, 'R1');

    off();
    h.apply({ op: 'set', id: 'R1', path: 'params.R', value: 2200 });
    assert.equal(events.filter((s) => s === 'apply').length, 6);
    assert.equal(events.filter((s) => s === 'undo').length, 6);
    assert.equal(events.filter((s) => s === 'redo').length, 5);
  });

  it('executes batch ops atomically and undoes in a single step', () => {
    const h = createHistory(createDoc());
    h.apply({
      op: 'batch',
      ops: [
        { op: 'add', item: { id: 'R1', type: 'R', x: 0, y: 0, rot: 0, mirror: false, params: { R: 1000 } } },
        { op: 'add', item: { id: 'w1', points: [[2, 0], [6, 0]] } },
        { op: 'move', ids: ['R1', 'w1'], dx: 4, dy: 4 },
      ],
    });

    assert.equal(h.doc.parts[0].x, 4);
    assert.deepEqual(h.doc.wires[0].points, [[6, 4], [10, 4]]);

    // Single undo reverts entire batch
    h.undo();
    assert.equal(h.doc.parts.length, 0);
    assert.equal(h.doc.wires.length, 0);

    // Single redo restores entire batch
    h.redo();
    assert.equal(h.doc.parts[0].x, 4);
    assert.deepEqual(h.doc.wires[0].points, [[6, 4], [10, 4]]);
  });

  it('rolls back failed batch without leaving partial state', () => {
    const h = createHistory(createDoc());
    assert.throws(() => {
      h.apply({
        op: 'batch',
        ops: [
          { op: 'add', item: { id: 'R1', type: 'R', x: 0, y: 0, rot: 0, mirror: false, params: { R: 1000 } } },
          { op: 'set', id: 'MISSING', path: 'params.R', value: 100 },
        ],
      });
    });
    assert.equal(h.doc.parts.length, 0);
    assert.equal(h.canUndo, false);
  });

  it('clears redo stack on new apply after undo', () => {
    const h = createHistory(createDoc());
    h.apply({ op: 'add', item: { id: 'R1', type: 'R', x: 0, y: 0, rot: 0, mirror: false, params: { R: 1000 } } });
    h.undo();
    assert.equal(h.canRedo, true);
    h.apply({ op: 'add', item: { id: 'R2', type: 'R', x: 4, y: 0, rot: 0, mirror: false, params: { R: 2000 } } });
    assert.equal(h.canRedo, false);
    assert.equal(h.doc.parts.length, 1);
    assert.equal(h.doc.parts[0].id, 'R2');
  });
});
