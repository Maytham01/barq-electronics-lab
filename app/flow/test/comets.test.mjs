import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCometSystem,
  cometSpeedFromCurrent,
  cometDensityFromCurrent,
  FLOATS_PER_COMET,
} from '../comets.js';

test('current below I_MIN yields zero speed, density, and comets', () => {
  assert.equal(cometSpeedFromCurrent(0), 0);
  assert.equal(cometSpeedFromCurrent(1e-9), 0);
  assert.equal(cometDensityFromCurrent(5e-8), 0);

  const sys = createCometSystem();
  const res = sys.update(
    [{ x0: 0, y0: 0, x1: 10, y1: 0, len: 10, uKey: '0,0', vKey: '10,0', current: 1e-9 }],
    0.016
  );
  assert.equal(res.count, 0);
});

test('speed and density scale monotonically with log|I|', () => {
  const s1u = cometSpeedFromCurrent(1e-6);
  const s100u = cometSpeedFromCurrent(1e-4);
  const s10m = cometSpeedFromCurrent(1e-2);
  const s1 = cometSpeedFromCurrent(1.0);
  assert.ok(s1u > 0 && s100u > s1u && s10m > s100u && s1 > s10m);

  const d1u = cometDensityFromCurrent(1e-6);
  const d10m = cometDensityFromCurrent(1e-2);
  const d1 = cometDensityFromCurrent(1.0);
  assert.ok(d1u > 0 && d10m > d1u && d1 > d10m);
  // Logarithmic spacing check: 2-decade jumps produce near-equal increments
  const diff1 = s100u - s1u;
  const diff2 = s10m - s100u;
  assert.ok(Math.abs(diff1 - diff2) < 1e-9);
});

test('comets traverse bends, junctions, and through-part bridges seamlessly', () => {
  const sys = createCometSystem({ maxComets: 256 });
  // Closed loop of 4 edges: top wire -> R1 bridge -> bottom wire -> V1 bridge
  const edges = [
    { x0: 0, y0: 0, x1: 8, y1: 0, len: 8, uKey: '0,0', vKey: '8,0', current: 0.02, vNorm: 0.8, isPart: false },
    { x0: 8, y0: 0, x1: 12, y1: 0, len: 4, uKey: '8,0', vKey: '12,0', current: 0.02, vNormA: 0.8, vNormB: 0, isPart: true },
    { x0: 12, y0: 0, x1: 0, y1: 4, len: Math.hypot(12, 4), uKey: '12,0', vKey: '0,4', current: 0.02, vNorm: 0, isPart: false },
    { x0: 0, y0: 4, x1: 0, y1: 0, len: 4, uKey: '0,4', vKey: '0,0', current: 0.02, vNormA: 0, vNormB: 0.8, isPart: true },
  ];

  let res = sys.update(edges, 0.016);
  const initialCount = res.count;
  assert.ok(initialCount > 5);

  for (let step = 0; step < 120; step++) {
    res = sys.update(edges, 0.016);
    assert.ok(res.count >= initialCount * 0.8 && res.count <= initialCount * 1.3);
  }
});

test('reducedMotion freezes comet positions completely', () => {
  const sys = createCometSystem({ maxComets: 128 });
  const edges = [
    { x0: 0, y0: 0, x1: 10, y1: 0, len: 10, uKey: '0,0', vKey: '10,0', current: 0.05, vNorm: 1 },
  ];
  const r1 = sys.update(edges, 0.016, { reducedMotion: true });
  const snap1 = Array.from(r1.instanceData.slice(0, r1.count * FLOATS_PER_COMET));

  const r2 = sys.update(edges, 0.05, { reducedMotion: true });
  const snap2 = Array.from(r2.instanceData.slice(0, r2.count * FLOATS_PER_COMET));
  assert.deepEqual(snap1, snap2);
});

test('2000+ comet stress update runs well within 60fps CPU budget', () => {
  const sys = createCometSystem({ maxComets: 2400 });
  sys.setBudget(2000);
  const edges = [];
  for (let i = 0; i < 300; i++) {
    const y = Math.floor(i / 10) * 3;
    const x = (i % 10) * 6;
    edges.push({
      x0: x, y0: y, x1: x + 6, y1: y, len: 6,
      uKey: `${x},${y}`, vKey: `${x + 6},${y}`,
      current: 0.05, vNorm: 0.5,
    });
  }
  sys.update(edges, 0.016);
  const t0 = performance.now();
  let lastCount = 0;
  for (let f = 0; f < 60; f++) {
    lastCount = sys.update(edges, 0.016).count;
  }
  const avgMs = (performance.now() - t0) / 60;
  assert.ok(lastCount > 1500 && lastCount <= 2100, `count=${lastCount}`);
  assert.ok(avgMs < 5.0, `Expected < 5ms/frame for 2000 comets, got ${avgMs.toFixed(3)}ms`);
});

test('multi-comet edge maintains minimum spacing without collapsing into overlaps', () => {
  const sys = createCometSystem({ maxComets: 256 });
  const edges = [
    { x0: 0, y0: 0, x1: 20, y1: 0, len: 20, uKey: '0,0', vKey: '20,0', current: 0.25, vNorm: 0.9 },
  ];
  let res = sys.update(edges, 0.016);
  for (let f = 0; f < 90; f++) {
    res = sys.update(edges, 0.016);
  }
  const xs = [];
  for (let i = 0; i < res.count; i++) {
    xs.push(res.instanceData[i * FLOATS_PER_COMET]);
  }
  xs.sort((a, b) => a - b);
  assert.ok(xs.length >= 10, `expected >= 10 comets, got ${xs.length}`);
  for (let i = 1; i < xs.length; i++) {
    assert.ok(xs[i] - xs[i - 1] >= 0.45, `comets too close: gap=${(xs[i] - xs[i - 1]).toFixed(3)}`);
  }
});

test('viewport bounds culling omits offscreen comets while keeping simulation active', () => {
  const sys = createCometSystem({ maxComets: 128 });
  const edges = [
    { x0: 0, y0: 0, x1: 10, y1: 0, len: 10, uKey: '0,0', vKey: '10,0', current: 0.05, vNorm: 0.5 },
    { x0: 100, y0: 100, x1: 110, y1: 100, len: 10, uKey: '100,100', vKey: '110,100', current: 0.05, vNorm: 0.5 },
  ];
  const culled = sys.update(edges, 0.016, { bounds: { minX: -2, maxX: 12, minY: -2, maxY: 2 } });
  assert.ok(culled.count > 0 && culled.count < culled.activeTotal);
  const full = sys.update(edges, 0.016);
  assert.equal(full.count, full.activeTotal);
});

test('comet tail trims cleanly near 90-degree bend start so tails never poke past corners', () => {
  const sys = createCometSystem({ maxComets: 64 });
  const edges = [
    { x0: 0, y0: 0, x1: 4, y1: 0, len: 4, uKey: '0,0', vKey: '4,0', current: 0.1, vNorm: 0.8 },
    { x0: 4, y0: 0, x1: 4, y1: 4, len: 4, uKey: '4,0', vKey: '4,4', current: 0.1, vNorm: 0.8 },
  ];
  let res = sys.update(edges, 0.016);
  for (let f = 0; f < 40; f++) res = sys.update(edges, 0.016);
  for (let i = 0; i < res.count; i++) {
    const base = i * FLOATS_PER_COMET;
    const x = res.instanceData[base];
    const y = res.instanceData[base + 1];
    const dy = res.instanceData[base + 5];
    const tail = res.instanceData[base + 6];
    if (Math.abs(dy) > 0.9 && y < 0.35) {
      assert.ok(tail <= y + 0.06, `tail=${tail} exceeded corner distance y=${y}`);
    }
    if (Math.abs(dy) < 0.1 && x < 0.35) {
      assert.ok(tail <= x + 0.06, `tail=${tail} exceeded source start x=${x}`);
    }
  }
});

test('replay scrub at dt=0 immediately clears zero-current branches and populates active ones', () => {
  const sys = createCometSystem({ maxComets: 128 });
  const edgeActive = { x0: 0, y0: 0, x1: 8, y1: 0, len: 8, uKey: '0,0', vKey: '8,0', current: 0.1, vNorm: 0.8 };
  const edgeZero = { x0: 0, y0: 4, x1: 8, y1: 4, len: 8, uKey: '0,4', vKey: '8,4', current: 0, vNorm: 0 };

  const r1 = sys.update([edgeActive, edgeZero], 0.016);
  assert.ok(r1.count >= 4);

  // Scrub backward in time at dt=0: branch 1 drops to 0 A, branch 2 rises to 0.1 A
  const r2 = sys.update(
    [{ ...edgeActive, current: 0 }, { ...edgeZero, current: 0.1 }],
    0
  );
  assert.ok(r2.count >= 4);
  for (let i = 0; i < r2.count; i++) {
    const wy = r2.instanceData[i * FLOATS_PER_COMET + 1];
    assert.ok(Math.abs(wy - 4) < 1e-4, `expected old y=0 comets cleared immediately, got y=${wy}`);
  }
});
