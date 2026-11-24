import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pinWorld, transformPoint, partBBoxWorld } from '../geometry.js';

describe('geometry.js (Addendum A1)', () => {
  it('transforms local points with mirror first then clockwise rotation', () => {
    assert.deepEqual(transformPoint({ x: 10, y: 20, rot: 0, mirror: false }, [3, -1]), [13, 19]);
    assert.deepEqual(transformPoint({ x: 10, y: 20, rot: 90, mirror: false }, [3, -1]), [11, 23]);
    assert.deepEqual(transformPoint({ x: 10, y: 20, rot: 180, mirror: false }, [3, -1]), [7, 21]);
    assert.deepEqual(transformPoint({ x: 10, y: 20, rot: 270, mirror: false }, [3, -1]), [9, 17]);

    // mirror negates x first -> (-3, -1), then rot 90 -> (1, -3), + (10, 20) -> (11, 17)
    assert.deepEqual(transformPoint({ x: 10, y: 20, rot: 90, mirror: true }, [3, -1]), [11, 17]);
    // avoids -0
    const res = transformPoint({ x: 0, y: 0, rot: 90, mirror: false }, [0, 0]);
    assert.ok(Object.is(res[0], 0) && Object.is(res[1], 0));
  });

  it('computes pinWorld(part, pinId) for catalog parts and returns null for unknown', () => {
    const op = { id: 'U1', type: 'OPAMP', x: 10, y: 5, rot: 0, mirror: false };
    assert.deepEqual(pinWorld(op, 'inp'), [7, 4]);
    assert.deepEqual(pinWorld(op, 'inn'), [7, 6]);
    assert.deepEqual(pinWorld(op, 'out'), [13, 5]);
    assert.equal(pinWorld(op, 'missing'), null);
    assert.equal(pinWorld({ type: 'NOPE', x: 0, y: 0 }, 'a'), null);
  });

  it('computes world bounding box across rotation', () => {
    const r = { id: 'R1', type: 'R', x: 10, y: 10, rot: 90, mirror: false };
    // R local bbox: x=-2, y=-1, w=4, h=2 -> corners (-2,-1),(2,-1),(-2,1),(2,1)
    // rot 90 -> (1,-2),(1,2),(-1,-2),(-1,2) + (10,10) -> x in [9,11], y in [8,12]
    assert.deepEqual(partBBoxWorld(r), { x: 9, y: 8, w: 2, h: 4 });
  });
});
