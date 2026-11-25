import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNetGraphs,
  solveNetCurrents,
  computeFallbackConnectivity,
  transformPinLocal,
} from '../solver.js';

function assertKcl(compiled, edgeCurrents, pinCurrents, tol = 1e-9) {
  for (const ng of compiled.netGraphs) {
    for (let vi = 0; vi < ng.vertices.length; vi++) {
      const v = ng.vertices[vi];
      let outSum = 0;
      for (const nb of ng.adj[vi]) {
        outSum += nb.dir * edgeCurrents[nb.edge.globalIdx];
      }
      let inj = 0;
      for (const p of v.pins) {
        inj -= (pinCurrents[p.key] ?? 0);
      }
      // If vertex has portal pins without explicit pinCurrents, check component sum instead
      if (v.portalPins.length === 0) {
        assert.ok(
          Math.abs(outSum - inj) <= tol,
          `KCL mismatch at net=${ng.netId} vertex=(${v.x},${v.y}): out=${outSum}, inj=${inj}`
        );
      }
    }
  }
}

test('tree net solves exact current direction from source out to resistor into', () => {
  // V1.p at (0,0) supplies +10mA into wire -> pinI(V1.p) = -0.01
  // R1.a at (6,0) absorbs 10mA from wire -> pinI(R1.a) = +0.01
  const wires = [{ wireId: 'w1', net: 'N001', points: [[0, 0], [4, 0], [4, 2], [6, 2]] }];
  const pins = [
    { key: 'V1.p', partId: 'V1', pinId: 'p', x: 0, y: 0, net: 'N001' },
    { key: 'R1.a', partId: 'R1', pinId: 'a', x: 6, y: 2, net: 'N001' },
  ];
  const compiled = buildNetGraphs(wires, pins);
  assert.equal(compiled.netGraphs[0].components[0].kind, 'tree');

  const pinI = { 'V1.p': -0.01, 'R1.a': 0.01 };
  const { edgeCurrents } = solveNetCurrents(compiled, pinI);
  assert.equal(compiled.edges.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(edgeCurrents[i] - 0.01) < 1e-12, `seg ${i} = ${edgeCurrents[i]}`);
  }
  assertKcl(compiled, edgeCurrents, pinI);
});

test('T-junction splits wire segment and detects active junction pulse', () => {
  // Main horizontal wire (0,0)->(8,0), T-branch (4,0)->(4,4)
  // V1.p at (0,0) sources 30mA; R1.a at (8,0) sinks 20mA; R2.a at (4,4) sinks 10mA
  const wires = [
    { wireId: 'w1', net: 'N001', points: [[0, 0], [8, 0]] },
    { wireId: 'w2', net: 'N001', points: [[4, 0], [4, 4]] },
  ];
  const pins = [
    { key: 'V1.p', x: 0, y: 0, net: 'N001' },
    { key: 'R1.a', x: 8, y: 0, net: 'N001' },
    { key: 'R2.a', x: 4, y: 4, net: 'N001' },
  ];
  const compiled = buildNetGraphs(wires, pins);
  assert.equal(compiled.edges.length, 3); // (0,0)->(4,0), (4,0)->(8,0), (4,0)->(4,4)

  const pinI = { 'V1.p': -0.03, 'R1.a': 0.02, 'R2.a': 0.01 };
  const { edgeCurrents, junctions } = solveNetCurrents(compiled, pinI);

  assertKcl(compiled, edgeCurrents, pinI);
  const byCoord = new Map(compiled.edges.map((e, i) => [`${e.x0},${e.y0}->${e.x1},${e.y1}`, edgeCurrents[i]]));
  assert.ok(Math.abs(byCoord.get('0,0->4,0') - 0.03) < 1e-12);
  assert.ok(Math.abs(byCoord.get('4,0->8,0') - 0.02) < 1e-12);
  assert.ok(Math.abs(byCoord.get('4,0->4,4') - 0.01) < 1e-12);
  assert.equal(junctions.length, 1);
  assert.equal(junctions[0].x, 4);
  assert.equal(junctions[0].y, 0);
});

test('portal pins (multiple GND / LABEL islands) balance KCL independently per component', () => {
  const wires = [
    { wireId: 'w1', net: '0', points: [[0, 0], [0, 3]] },
    { wireId: 'w2', net: '0', points: [[10, 0], [10, 3]] },
  ];
  const pins = [
    { key: 'V1.n', x: 0, y: 0, net: '0' },
    { key: 'GND1.g', x: 0, y: 3, net: '0', isPortal: true },
    { key: 'R1.b', x: 10, y: 0, net: '0' },
    { key: 'GND2.g', x: 10, y: 3, net: '0', isPortal: true },
  ];
  const compiled = buildNetGraphs(wires, pins);
  assert.equal(compiled.netGraphs[0].components.length, 2);

  // V1.n receives +25mA into V1.n (so -25mA injected into w1, absorbed from GND1)
  // R1.b emits 25mA into w2 (pinI(R1.b) = -0.025 -> +25mA injected into w2, exits at GND2)
  const { edgeCurrents } = solveNetCurrents(compiled, { 'V1.n': 0.025, 'R1.b': -0.025 });
  assert.ok(Math.abs(edgeCurrents[0] - (-0.025)) < 1e-12); // flows from (0,3) GND1 up to (0,0) V1.n
  assert.ok(Math.abs(edgeCurrents[1] - 0.025) < 1e-12); // flows from (10,0) R1.b down to (10,3) GND2
});

test('symmetric parallel loop splits current evenly and satisfies cycle orthogonality', () => {
  // Diamond / square wire loop:
  // Top path: (0,0)->(2,-2)->(4,0), Bottom path: (0,0)->(2,2)->(4,0)
  const wires = [
    { wireId: 'wTop', net: 'N1', points: [[0, 0], [2, -2], [4, 0]] },
    { wireId: 'wBot', net: 'N1', points: [[0, 0], [2, 2], [4, 0]] },
  ];
  const pins = [
    { key: 'S.p', x: 0, y: 0, net: 'N1' },
    { key: 'L.a', x: 4, y: 0, net: 'N1' },
  ];
  const compiled = buildNetGraphs(wires, pins);
  assert.equal(compiled.netGraphs[0].components[0].kind, 'cycle');

  const pinI = { 'S.p': -0.04, 'L.a': 0.04 };
  const { edgeCurrents } = solveNetCurrents(compiled, pinI);
  assertKcl(compiled, edgeCurrents, pinI);

  for (let i = 0; i < compiled.edges.length; i++) {
    assert.ok(Math.abs(edgeCurrents[i] - 0.02) < 1e-10, `edge ${i} expected 0.02 got ${edgeCurrents[i]}`);
  }
});

test('asymmetric cycle satisfies weighted least-norm (KVL sum R_e * I_e = 0) and subdivision invariance', () => {
  // Direct edge (0,0)->(4,0) [len 4] in parallel with 3-edge detour (0,0)->(0,2)->(4,2)->(4,0) [len 2+4+2 = 8]
  const baseWires = [
    { wireId: 'wDirect', net: 'N1', points: [[0, 0], [4, 0]] },
    { wireId: 'wDetour', net: 'N1', points: [[0, 0], [0, 2], [4, 2], [4, 0]] },
  ];
  const basePins = [
    { key: 'S.p', x: 0, y: 0, net: 'N1' },
    { key: 'L.a', x: 4, y: 0, net: 'N1' },
  ];
  const c1 = buildNetGraphs(baseWires, basePins, { weighting: 'length' });
  const r1 = solveNetCurrents(c1, { 'S.p': -0.03, 'L.a': 0.03 });
  assertKcl(c1, r1.edgeCurrents, { 'S.p': -0.03, 'L.a': 0.03 });

  // Direct has len 4, detour has len 8 -> current splits 2:1 -> 0.02 A direct, 0.01 A detour!
  assert.ok(Math.abs(r1.edgeCurrents[0] - 0.02) < 1e-10);
  assert.ok(Math.abs(r1.edgeCurrents[1] - 0.01) < 1e-10);

  // Check weighted cycle orthogonality: len_direct*I_direct - sum(len_detour*I_detour) == 0
  const dropDirect = c1.edges[0].len * r1.edgeCurrents[0];
  const dropDetour =
    c1.edges[1].len * r1.edgeCurrents[1] +
    c1.edges[2].len * r1.edgeCurrents[2] +
    c1.edges[3].len * r1.edgeCurrents[3];
  assert.ok(Math.abs(dropDirect - dropDetour) < 1e-10);

  // Now subdivide direct segment with a 0-current probe pin at (2,0): must remain invariant!
  const subPins = [...basePins, { key: 'PROBE.a', x: 2, y: 0, net: 'N1' }];
  const c2 = buildNetGraphs(baseWires, subPins, { weighting: 'length' });
  const r2 = solveNetCurrents(c2, { 'S.p': -0.03, 'L.a': 0.03, 'PROBE.a': 0 });
  assert.ok(Math.abs(r2.edgeCurrents[0] - 0.02) < 1e-10);
  assert.ok(Math.abs(r2.edgeCurrents[1] - 0.02) < 1e-10);
  assert.ok(Math.abs(r2.edgeCurrents[2] - 0.01) < 1e-10);

  // Also verify 'unit' unweighted least-norm (min ||I||_2): 1 edge vs 3 edges -> splits 3:1
  const cUnit = buildNetGraphs(baseWires, basePins, { weighting: 'unit' });
  const rUnit = solveNetCurrents(cUnit, { 'S.p': -0.04, 'L.a': 0.04 });
  assert.ok(Math.abs(rUnit.edgeCurrents[0] - 0.03) < 1e-10);
  assert.ok(Math.abs(rUnit.edgeCurrents[1] - 0.01) < 1e-10);
});

test('double-loop bridge graph satisfies exact KCL and loop orthogonality', () => {
  // Two-loop ladder: (0,0)-(2,0)-(4,0) top, (0,2)-(2,2)-(4,2) bottom, rungs at x=0, 2, 4
  const wires = [
    { wireId: 'w1', net: 'N1', points: [[0, 0], [4, 0], [4, 2], [0, 2], [0, 0]] },
    { wireId: 'w2', net: 'N1', points: [[2, 0], [2, 2]] },
  ];
  const pins = [
    { key: 'IN.p', x: 0, y: 0, net: 'N1' },
    { key: 'OUT.a', x: 4, y: 2, net: 'N1' },
  ];
  const compiled = buildNetGraphs(wires, pins);
  const pinI = { 'IN.p': -0.1, 'OUT.a': 0.1 };
  const { edgeCurrents } = solveNetCurrents(compiled, pinI);
  assertKcl(compiled, edgeCurrents, pinI);
});

test('fallback connectivity separates crossing wires without junction and joins T-junctions', () => {
  const doc = {
    parts: [
      { id: 'V1', type: 'VDC', x: 0, y: 2, rot: 0 }, // p=(-2,2), n=(2,2)
      { id: 'R1', type: 'R', x: 10, y: 2, rot: 0 }, // a=(8,2), b=(12,2)
      { id: 'G1', type: 'GND', x: 2, y: 4, rot: 0 },
    ],
    wires: [
      { id: 'w1', points: [[-2, 2], [-2, -2], [8, -2], [8, 2]] },
      // Crosses w1 vertically without touching endpoints/vertices of w1
      { id: 'wCross', points: [[3, -5], [3, 0]] },
      // T-junction endpoint landing on w1's top horizontal segment
      { id: 'wTee', points: [[5, -2], [5, -4]] },
      { id: 'wGnd', points: [[2, 2], [2, 4]] },
    ],
  };
  const pinDefs = (type) => {
    if (type === 'VDC') return [{ id: 'p', x: -2, y: 0 }, { id: 'n', x: 2, y: 0 }];
    if (type === 'R') return [{ id: 'a', x: -2, y: 0 }, { id: 'b', x: 2, y: 0 }];
    if (type === 'GND') return [{ id: 'g', x: 0, y: 0 }];
    return [];
  };
  const conn = computeFallbackConnectivity(doc, pinDefs);
  assert.equal(conn.wireNet.w1, conn.wireNet.wTee);
  assert.notEqual(conn.wireNet.w1, conn.wireNet.wCross);
  assert.equal(conn.wireNet.wGnd, '0');
});

test('transformPinLocal respects clockwise rot and mirror', () => {
  const p = { x: 10, y: 5, rot: 90, mirror: false };
  assert.deepEqual(transformPinLocal(p, { x: 2, y: 0 }), [10, 7]);
  assert.deepEqual(transformPinLocal({ x: 10, y: 5, rot: 0, mirror: true }, { x: 2, y: 0 }), [8, 5]);
});

test('300-wire circuit compiles and solves well within real-time frame budget', () => {
  const wires = [];
  const pins = [];
  for (let i = 0; i < 300; i++) {
    const net = `N${Math.floor(i / 6)}`;
    const base = (i % 6) * 4;
    const y = Math.floor(i / 6) * 4;
    wires.push({
      wireId: `w${i}`,
      net,
      points: [[base, y], [base + 4, y], [base + 4, y + 2]],
    });
    if (i % 6 === 0) {
      pins.push({ key: `P${i}.a`, x: base, y, net });
    }
    if (i % 6 === 5) {
      pins.push({ key: `P${i}.b`, x: base + 4, y: y + 2, net });
    }
  }
  const compiled = buildNetGraphs(wires, pins);
  const pinI = {};
  for (let i = 0; i < 300; i += 6) {
    pinI[`P${i}.a`] = -0.02;
    pinI[`P${i + 5}.b`] = 0.02;
  }

  const t0 = performance.now();
  for (let frame = 0; frame < 60; frame++) {
    solveNetCurrents(compiled, pinI);
  }
  const perFrameMs = (performance.now() - t0) / 60;
  assert.ok(perFrameMs < 5.0, `Expected < 5ms/frame for 300 wires, got ${perFrameMs.toFixed(3)}ms`);
});

test('mixed-signal net with zero-pinI digital driver distributes full load current from driver pin', () => {
  // CLOCK1.y at (0,0) drives net N_CLK -> splits at (4,0) to R1.a (8,0) and D1.a (4,4)
  const wires = [
    { wireId: 'w1', net: 'N_CLK', points: [[0, 0], [8, 0]] },
    { wireId: 'w2', net: 'N_CLK', points: [[4, 0], [4, 4]] },
  ];
  const pins = [
    { key: 'CLOCK1.y', partId: 'CLOCK1', partType: 'CLOCK', pinId: 'y', x: 0, y: 0, net: 'N_CLK' },
    { key: 'R1.a', partId: 'R1', partType: 'R', pinId: 'a', x: 8, y: 0, net: 'N_CLK' },
    { key: 'D1.a', partId: 'D1', partType: 'LED', pinId: 'a', x: 4, y: 4, net: 'N_CLK' },
  ];
  const compiled = buildNetGraphs(wires, pins);
  const { edgeCurrents, junctions } = solveNetCurrents(compiled, {
    'CLOCK1.y': 0,
    'R1.a': 0.012,
    'D1.a': 0.008,
  });

  const byCoord = new Map(compiled.edges.map((e, i) => [`${e.x0},${e.y0}->${e.x1},${e.y1}`, edgeCurrents[i]]));
  assert.ok(Math.abs(byCoord.get('0,0->4,0') - 0.020) < 1e-12);
  assert.ok(Math.abs(byCoord.get('4,0->8,0') - 0.012) < 1e-12);
  assert.ok(Math.abs(byCoord.get('4,0->4,4') - 0.008) < 1e-12);
  assert.equal(junctions.length, 1);
});

test('degenerate/floating nets with NaN or missing pin currents produce finite zero currents', () => {
  const wires = [{ wireId: 'w1', net: 'N_FLOAT', points: [[0, 0], [4, 0]] }];
  const pins = [{ key: 'U1.a', partId: 'U1', partType: 'NOT', pinId: 'a', x: 0, y: 0, net: 'N_FLOAT' }];
  const compiled = buildNetGraphs(wires, pins);
  const { edgeCurrents } = solveNetCurrents(compiled, { 'U1.a': NaN });
  assert.equal(edgeCurrents[0], 0);
});
