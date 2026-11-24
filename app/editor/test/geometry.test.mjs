import test from 'node:test';
import assert from 'node:assert/strict';

import {
  worldToScreen,
  screenToWorld,
  transformLocalPoint,
  hitTestDoc,
  fitDocumentView,
  orthogonalSimplify,
  routeOrthogonalWire,
  buildObstacles,
  rubberBandWire,
  dragWireSegmentPoints,
  insertVertexOnWire,
  spliceInlineSegment,
  selectInMarquee,
} from '../geometry.js';
import { computeConnectivity } from '../connectivity-fallback.js';
import * as catalog from '../../catalog/catalog.js';
import { pinWorldPos } from '../../model/doc.js';

test('worldToScreen and screenToWorld follow CONTRACT §7 exact transform', () => {
  const view = { x: -10, y: -5, zoom: 2 };
  // screen = (world - view.xy) * zoom * 20
  const s = worldToScreen([0, 0], view);
  assert.deepEqual(s, [400, 200]);
  const w = screenToWorld(s, view);
  assert.deepEqual(w, [0, 0]);
  const s2 = worldToScreen([-5, 3], { x: 0, y: 0, zoom: 1 });
  assert.deepEqual(s2, [-100, 60]);
  assert.deepEqual(screenToWorld(s2, { x: 0, y: 0, zoom: 1 }), [-5, 3]);
});

test('transformLocalPoint matches model/doc pinWorldPos across all rotations and mirrors', () => {
  const def = catalog.part('NPN');
  for (const rot of [0, 90, 180, 270]) {
    for (const mirror of [false, true]) {
      const part = { id: 'Q1', type: 'NPN', x: 12, y: -7, rot, mirror };
      for (const pin of def.pins) {
        const expected = pinWorldPos(part, pin);
        const actual = transformLocalPoint(pin.x, pin.y, part);
        assert.deepEqual(actual, expected, `mismatch at rot=${rot} mirror=${mirror} pin=${pin.id}`);
      }
    }
  }
});

test('hitTestDoc prioritizes pin > part > wire > empty', () => {
  const doc = {
    parts: [
      { id: 'R1', type: 'R', x: 10, y: 5, rot: 0, mirror: false, params: { R: 1000 } },
    ],
    wires: [
      { id: 'w1', points: [[12, 5], [18, 5], [18, 10]] },
    ],
  };
  const conn = computeConnectivity(doc, catalog);
  const view = { x: 0, y: 0, zoom: 1 };

  // Hit pin R1.b at (12, 5) -> screen (240, 100)
  const hitPin = hitTestDoc(doc, catalog, conn, 240, 100, view);
  assert.equal(hitPin.kind, 'pin');
  assert.equal(hitPin.id, 'R1');
  assert.equal(hitPin.pin, 'b');
  assert.equal(hitPin.net, 'N002');

  // Hit part body at (10, 5) -> screen (200, 100)
  const hitPart = hitTestDoc(doc, catalog, conn, 200, 100, view);
  assert.equal(hitPart.kind, 'part');
  assert.equal(hitPart.id, 'R1');

  // Hit wire segment at (18, 8) -> screen (360, 160)
  const hitWire = hitTestDoc(doc, catalog, conn, 360, 160, view);
  assert.equal(hitWire.kind, 'wire');
  assert.equal(hitWire.id, 'w1');
  assert.equal(hitWire.segIndex, 1);
  assert.equal(hitWire.net, hitPin.net);

  // Hit empty sky -> screen (500, 500)
  const hitEmpty = hitTestDoc(doc, catalog, conn, 500, 500, view);
  assert.equal(hitEmpty.kind, 'empty');
});

test('routeOrthogonalWire creates clean L-routes and avoids part body obstacles', () => {
  const doc = {
    parts: [
      { id: 'R1', type: 'R', x: 10, y: 5, rot: 0, mirror: false, params: { R: 1000 } },
    ],
    wires: [],
  };
  const obstacles = buildObstacles(doc, catalog);

  // Route from left of R1 (6, 5) to right of R1 (14, 5) — direct line would cross R1's body at x=10, y=5!
  const pts = routeOrthogonalWire([6, 5], [14, 5], obstacles);
  assert.ok(pts.length >= 4, `expected detour around obstacle, got ${JSON.stringify(pts)}`);
  assert.deepEqual(pts[0], [6, 5]);
  assert.deepEqual(pts[pts.length - 1], [14, 5]);
  // Verify every segment is strictly orthogonal
  for (let i = 0; i < pts.length - 1; i++) {
    const sameX = pts[i][0] === pts[i + 1][0];
    const sameY = pts[i][1] === pts[i + 1][1];
    assert.ok(sameX || sameY, `segment ${i} is not orthogonal: ${JSON.stringify(pts)}`);
  }
  // Verify no segment passes through center (10, 5)
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const passesCenter = ay === 5 && by === 5 && Math.min(ax, bx) < 10 && Math.max(ax, bx) > 10;
    assert.equal(passesCenter, false, 'wire should not cross resistor center');
  }
});

test('routeOrthogonalWire respects preferredBend hv vs vh when clear', () => {
  const hv = routeOrthogonalWire([0, 0], [5, 4], [], { preferredBend: 'hv' });
  assert.deepEqual(hv, [[0, 0], [5, 0], [5, 4]]);
  const vh = routeOrthogonalWire([0, 0], [5, 4], [], { preferredBend: 'vh' });
  assert.deepEqual(vh, [[0, 0], [0, 4], [5, 4]]);
});

test('rubberBandWire preserves orthogonality when connected part moves', () => {
  // 2-point straight wire from (12, 5) to (18, 5), start moves to (13, 8)
  const w1 = { id: 'w1', points: [[12, 5], [18, 5]] };
  const map1 = new Map([['12,5', [13, 8]]]);
  const res1 = rubberBandWire(w1, map1, []);
  assert.deepEqual(res1[0], [13, 8]);
  assert.deepEqual(res1[res1.length - 1], [18, 5]);
  for (let i = 0; i < res1.length - 1; i++) {
    assert.ok(res1[i][0] === res1[i + 1][0] || res1[i][1] === res1[i + 1][1]);
  }

  // L-shaped wire: (12,5)->(18,5)->(18,10), start moves to (14, 7)
  const w2 = { id: 'w2', points: [[12, 5], [18, 5], [18, 10]] };
  const map2 = new Map([['12,5', [14, 7]]]);
  const res2 = rubberBandWire(w2, map2, []);
  assert.deepEqual(res2, [[14, 7], [18, 7], [18, 10]]);
});

test('dragWireSegmentPoints keeps endpoints locked and maintains orthogonality', () => {
  const pts = [[0, 0], [4, 0], [4, 6]];
  const dragged = dragWireSegmentPoints(pts, 0, [2, -3], { lockStart: true, lockEnd: true });
  assert.deepEqual(dragged, [[0, 0], [0, -3], [4, -3], [4, 6]]);
});

test('insertVertexOnWire and spliceInlineSegment handle connect-on-drop cleanly', () => {
  const wire = [[0, 0], [10, 0]];
  assert.deepEqual(insertVertexOnWire(wire, 4, 0), [[0, 0], [4, 0], [10, 0]]);
  assert.equal(insertVertexOnWire(wire, 0, 0), null); // endpoint already

  const spliced = spliceInlineSegment(wire, [3, 0], [7, 0]);
  assert.deepEqual(spliced, {
    head: [[0, 0], [3, 0]],
    tail: [[7, 0], [10, 0]],
  });
});

test('orthogonalSimplify removes collinear redundant vertices and foldbacks', () => {
  assert.deepEqual(orthogonalSimplify([[0, 0], [3, 0], [6, 0], [6, 4]]), [[0, 0], [6, 0], [6, 4]]);
  assert.deepEqual(orthogonalSimplify([[0, 0], [5, 0], [3, 0]]), [[0, 0], [3, 0]]);
});

test('computeConnectivity resolves GND=0, LABEL merge, crossing non-connection, and T-junctions', () => {
  const doc = {
    parts: [
      { id: 'V1', type: 'VDC', x: 0, y: 2, rot: 0, params: { V: 5 } }, // p:(0,0), n:(0,4)
      { id: 'G1', type: 'GND', x: 0, y: 4, rot: 0, params: {} },       // g:(0,4)
      { id: 'R1', type: 'R', x: 6, y: 0, rot: 0, params: { R: 1000 } }, // a:(4,0), b:(8,0)
      { id: 'L1', type: 'LABEL', x: 8, y: 0, rot: 0, params: { name: 'OUT' } },
      { id: 'L2', type: 'LABEL', x: 20, y: 10, rot: 0, params: { name: 'OUT' } },
      { id: 'R2', type: 'R', x: 22, y: 10, rot: 0, params: { R: 1000 } }, // a:(20,10), b:(24,10)
    ],
    wires: [
      { id: 'w1', points: [[0, 0], [4, 0]] },
      // Crossing wire at (2, 0) without shared vertex: should NOT connect to w1!
      { id: 'w2', points: [[2, -3], [2, 3]] },
      // T-junction onto w2 at (2, 2)
      { id: 'w3', points: [[2, 2], [6, 2]] },
    ],
  };

  const conn = computeConnectivity(doc, catalog);
  assert.equal(conn.pinNet['V1.n'], '0');
  assert.equal(conn.pinNet['G1.g'], '0');
  assert.equal(conn.pinNet['R1.b'], 'OUT');
  assert.equal(conn.pinNet['R2.a'], 'OUT');
  assert.equal(conn.pinNet['V1.p'], conn.pinNet['R1.a']);
  assert.notEqual(conn.wireNet.w1, conn.wireNet.w2);
  assert.equal(conn.wireNet.w2, conn.wireNet.w3);
  const w2Net = conn.nets.find((n) => n.id === conn.wireNet.w2);
  assert.deepEqual(w2Net.junctions, [[2, 2]]);
});

test('fitDocumentView centers circuit and respects zoom bounds', () => {
  const doc = {
    parts: [
      { id: 'R1', type: 'R', x: 10, y: 10, rot: 0, params: { R: 1000 } },
    ],
    wires: [],
  };
  const view = fitDocumentView(doc, catalog, 800, 600);
  assert.ok(view.zoom >= 0.25 && view.zoom <= 6);
  const centerScreen = worldToScreen([10, 10], view);
  assert.ok(Math.abs(centerScreen[0] - 400) < 40);
  assert.ok(Math.abs(centerScreen[1] - 300) < 40);
});

test('selectInMarquee finds overlapping parts and wires', () => {
  const doc = {
    parts: [
      { id: 'R1', type: 'R', x: 5, y: 5, rot: 0, params: { R: 1000 } },
      { id: 'R2', type: 'R', x: 25, y: 25, rot: 0, params: { R: 1000 } },
    ],
    wires: [
      { id: 'w1', points: [[0, 0], [8, 0]] },
    ],
  };
  const ids = selectInMarquee(doc, catalog, -1, -1, 7, 7);
  assert.deepEqual(ids.sort(), ['R1', 'w1']);
});
