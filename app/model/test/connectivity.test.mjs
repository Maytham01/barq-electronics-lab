import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDoc } from '../doc.js';
import { connectivity } from '../connectivity.js';

describe('connectivity.js (CONTRACT §4)', () => {
  it('connects direct pin-to-pin abutment without wires', () => {
    const doc = createDoc({
      parts: [
        { id: 'V1', type: 'VDC', x: 0, y: 2 },        // p:(0,0), n:(0,4)
        { id: 'GND1', type: 'GND', x: 0, y: 4 },      // g:(0,4) -> touches V1.n
        { id: 'R1', type: 'R', x: 2, y: 0 },          // a:(0,0) -> touches V1.p, b:(4,0)
      ],
    });
    const c = connectivity(doc);
    assert.equal(c.pinNet['V1.n'], '0');
    assert.equal(c.pinNet['GND1.g'], '0');
    assert.equal(c.pinNet['V1.p'], c.pinNet['R1.a']);
    assert.notEqual(c.pinNet['R1.b'], c.pinNet['R1.a']);
    assert.equal(c.pinNet['R1.a'], 'N001');
    assert.equal(c.pinNet['R1.b'], 'N002');
  });

  it('does NOT connect crossing wire segments without a shared vertex', () => {
    const doc = createDoc({
      parts: [
        { id: 'R1', type: 'R', x: 2, y: 0 },   // a:(0,0), b:(4,0)
        { id: 'R2', type: 'R', x: 2, y: 4 },   // a:(0,4), b:(4,4)
      ],
      wires: [
        { id: 'wH', points: [[4, 0], [10, 0]] },     // horizontal y=0
        { id: 'wV', points: [[7, -3], [7, 4], [4, 4]] }, // vertical crosses (7,0) without vertex!
      ],
    });
    const c = connectivity(doc);
    assert.notEqual(c.wireNet.wH, c.wireNet.wV);
    assert.notEqual(c.pinNet['R1.b'], c.pinNet['R2.b']);
    assert.equal(c.nets.every((n) => n.junctions.length === 0), true);
  });

  it('connects T-junctions when a wire endpoint lands on another wire segment interior', () => {
    const doc = createDoc({
      parts: [
        { id: 'R1', type: 'R', x: 0, y: 0 },     // b:(2,0)
        { id: 'R2', type: 'R', x: 10, y: 0 },    // a:(8,0)
        { id: 'R3', type: 'R', x: 5, y: 4, rot: 90 }, // a:(5,2), b:(5,6)
      ],
      wires: [
        { id: 'wTop', points: [[2, 0], [8, 0]] },
        { id: 'wTap', points: [[5, 2], [5, 0]] }, // endpoint (5,0) lands on interior of wTop
      ],
    });
    const c = connectivity(doc);
    assert.equal(c.pinNet['R1.b'], c.pinNet['R2.a']);
    assert.equal(c.pinNet['R1.b'], c.pinNet['R3.a']);
    assert.equal(c.wireNet.wTop, c.wireNet.wTap);
    const net = c.nets.find((n) => n.id === c.wireNet.wTop);
    assert.deepEqual(net.junctions, [[5, 0]]);
  });

  it('connects vertical T-junctions as well', () => {
    const doc = createDoc({
      parts: [
        { id: 'R1', type: 'R', x: 10, y: 5 }, // a:(8,5)
      ],
      wires: [
        { id: 'wV', points: [[0, 0], [0, 10]] },
        { id: 'wH', points: [[8, 5], [0, 5]] }, // endpoint (0,5) on interior of wV
      ],
    });
    const c = connectivity(doc);
    assert.equal(c.wireNet.wV, c.wireNet.wH);
    assert.equal(c.pinNet['R1.a'], c.wireNet.wV);
    const net = c.nets.find((n) => n.id === c.wireNet.wV);
    assert.deepEqual(net.junctions, [[0, 5]]);
  });

  it('does NOT connect a pin lying on the interior of a wire segment without a vertex', () => {
    const doc = createDoc({
      parts: [
        { id: 'R1', type: 'R', x: 5, y: 0 }, // a:(3,0), b:(7,0)
      ],
      wires: [
        { id: 'w1', points: [[0, 0], [10, 0]] }, // passes through (3,0) and (7,0) with no vertices there
      ],
    });
    const c = connectivity(doc);
    assert.notEqual(c.pinNet['R1.a'], c.wireNet.w1);
    assert.notEqual(c.pinNet['R1.b'], c.wireNet.w1);
  });

  it('joins nets via LABEL with equal name and avoids N001 collision', () => {
    const doc = createDoc({
      parts: [
        { id: 'R1', type: 'R', x: 2, y: 0 },              // a:(0,0), b:(4,0)
        { id: 'L1', type: 'LABEL', x: 4, y: 0, params: { name: 'N001' } },
        { id: 'R2', type: 'R', x: 22, y: 0 },             // a:(20,0), b:(24,0)
        { id: 'L2', type: 'LABEL', x: 20, y: 0, params: { name: 'N001' } },
        { id: 'GND1', type: 'GND', x: 0, y: 0 },
      ],
    });
    const c = connectivity(doc);
    assert.equal(c.pinNet['R1.a'], '0');
    assert.equal(c.pinNet['R1.b'], 'N001');
    assert.equal(c.pinNet['R2.a'], 'N001');
    assert.equal(c.pinNet['R2.b'], 'N002'); // skipped N001 because label claimed it!
    const netN001 = c.nets.find((n) => n.id === 'N001');
    assert.equal(netN001.name, 'N001');
  });

  it('merges multiple GND symbols into net "0"', () => {
    const doc = createDoc({
      parts: [
        { id: 'GND1', type: 'GND', x: 0, y: 10 },
        { id: 'GND2', type: 'GND', x: 20, y: 10 },
        { id: 'R1', type: 'R', x: 2, y: 10 },
      ],
    });
    const c = connectivity(doc);
    assert.equal(c.pinNet['GND1.g'], '0');
    assert.equal(c.pinNet['GND2.g'], '0');
    assert.equal(c.pinNet['R1.a'], '0');
  });

  it('handles 3-way wire endpoint junctions and bend vertices', () => {
    const doc = createDoc({
      wires: [
        { id: 'w1', points: [[0, 0], [5, 0]] },
        { id: 'w2', points: [[5, 0], [10, 0]] },
        { id: 'w3', points: [[5, 0], [5, 5]] },
      ],
    });
    const c = connectivity(doc);
    assert.equal(c.wireNet.w1, c.wireNet.w2);
    assert.equal(c.wireNet.w2, c.wireNet.w3);
    assert.deepEqual(c.nets[0].junctions, [[5, 0]]);
  });

  it('handles a 500-part ladder circuit in under 50 ms', () => {
    const parts = [{ id: 'GND1', type: 'GND', x: 0, y: 4 }];
    const wires = [];
    for (let i = 0; i < 500; i += 1) {
      const x = i * 4 + 2;
      parts.push({ id: `R${i + 1}`, type: 'R', x, y: 0, params: { R: 100 } });
      if (i === 0) {
        wires.push({ id: `wg`, points: [[0, 0], [0, 4]] });
      }
    }
    const doc = createDoc({ parts, wires });
    const t0 = performance.now();
    const c = connectivity(doc);
    const dt = performance.now() - t0;
    assert.equal(c.pinNet['R1.a'], '0');
    assert.equal(c.nets.length, 501);
    assert.ok(dt < 50, `connectivity took too long: ${dt.toFixed(2)} ms`);
  });
});
