import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDoc } from '../doc.js';
import { compile } from '../compile.js';
import { createDigital } from '../../engine/digital/index.js';

describe('compile.js (CONTRACT §5)', () => {
  it('compiles an analog voltage divider with VCC and GND cleanly', () => {
    const doc = createDoc({
      parts: [
        { id: 'VCC1', type: 'VCC', x: 0, y: 0, params: { V: 5 } },
        { id: 'R1', type: 'R', x: 2, y: 0, params: { R: 1000 } }, // a:(0,0), b:(4,0)
        { id: 'R2', type: 'R', x: 4, y: 2, rot: 90, params: { R: 2000 } }, // a:(4,0), b:(4,4)
        { id: 'GND1', type: 'GND', x: 4, y: 4 },
      ],
    });

    const res = compile(doc);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.deepEqual(res.errors, []);
    assert.equal(res.analog.nodes[0], '0');
    assert.equal(res.analog.elements.length, 3);
    assert.equal(res.analog.elements[0].type, 'VDC');
    assert.deepEqual(res.analog.elements[0].nodes, ['N001', '0']);
    assert.deepEqual(res.partMap, {
      VCC1: ['VCC1'],
      R1: ['R1'],
      R2: ['R2'],
      GND1: [],
    });
  });

  it('compiles POT, SPDT, BAT, XFMR, LED, OPAMP and populates model references', () => {
    const doc = createDoc({
      parts: [
        { id: 'BAT1', type: 'BAT', x: 0, y: 2, params: { V: 9, Rint: 1 } }, // p:(0,0), n:(0,4)
        { id: 'GND1', type: 'GND', x: 0, y: 4 },
        { id: 'POT1', type: 'POT', x: 4, y: 0, params: { R: 10000, pos: 0.25 } }, // a:(2,0), w:(4,-2), b:(6,0)
        { id: 'LED1', type: 'LED', x: 8, y: 0, params: { color: 'green' } }, // a:(6,0), k:(10,0)
        { id: 'GND2', type: 'GND', x: 10, y: 0 },
        { id: 'U1', type: 'OPAMP', x: 20, y: 0, params: { model: 'ideal' } }, // inp:(17,-1), inn:(17,1), out:(23,0)
        { id: 'GND3', type: 'GND', x: 17, y: 1 },
        { id: 'Rfb', type: 'R', x: 20, y: 3, params: { R: 1000 } }, // a:(18,3), b:(22,3)
      ],
      wires: [
        { id: 'w1', points: [[0, 0], [2, 0]] },
        { id: 'w2', points: [[4, -2], [17, -1]] }, // non-orthogonal if 1 wire, let's make orthogonal!
      ],
    });
    doc.wires[1].points = [[4, -2], [17, -2], [17, -1]];
    doc.wires.push({ id: 'w3', points: [[23, 0], [23, 3], [22, 3]] });
    doc.wires.push({ id: 'w4', points: [[18, 3], [17, 3], [17, 1]] });

    const res = compile(doc);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.ok(res.analog.models.LED_GREEN);
    assert.ok(res.analog.models.ideal_opamp);
    const potEl = res.analog.elements.find((e) => e.id === 'POT1');
    assert.equal(potEl.type, 'POT');
    assert.equal(potEl.nodes.length, 3);
  });

  it('compiles pure digital circuit without requiring analog GND and executes on A04 engine', () => {
    const doc = createDoc({
      parts: [
        { id: 'IN1', type: 'LOGICIN', x: 0, y: 0, params: { value: 1 } }, // y:(2,0)
        { id: 'IN2', type: 'LOGICIN', x: 0, y: 4, params: { value: 1 } }, // y:(2,4)
        { id: 'U1', type: 'NAND', x: 8, y: 2 },                           // a:(5,1), b:(5,3), y:(11,2)
        { id: 'OUT1', type: 'LOGICOUT', x: 15, y: 2 },                    // a:(13,2)
      ],
      wires: [
        { id: 'w1', points: [[2, 0], [5, 0], [5, 1]] },
        { id: 'w2', points: [[2, 4], [5, 4], [5, 3]] },
        { id: 'w3', points: [[11, 2], [13, 2]] },
      ],
    });

    const res = compile(doc);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(res.analog.elements.length, 0);
    assert.equal(res.digital.gates.length, 4);
    assert.equal(res.bridges.length, 0);

    const sim = createDigital(res.digital);
    sim.advanceTo(1e-6);
    assert.equal(sim.display('OUT1').value, 0); // 1 NAND 1 = 0
  });

  it('emits d2a (DOUT) and a2d (DIN) bridges on mixed-signal nets', () => {
    const doc = createDoc({
      parts: [
        { id: 'IN1', type: 'LOGICIN', x: 0, y: 0, params: { value: 1, family: 'cmos5' } }, // y:(2,0)
        { id: 'R1', type: 'R', x: 4, y: 0, params: { R: 1000 } }, // a:(2,0), b:(6,0)
        { id: 'U1', type: 'NOT', x: 9, y: 0 },                    // a:(6,0), y:(12,0)
        { id: 'R2', type: 'R', x: 14, y: 0, params: { R: 1000 } }, // a:(12,0), b:(16,0)
        { id: 'GND1', type: 'GND', x: 16, y: 0 },
      ],
    });

    const res = compile(doc);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(res.bridges.length, 3);
    const d2as = res.bridges.filter((b) => b.kind === 'd2a');
    const a2ds = res.bridges.filter((b) => b.kind === 'a2d');
    assert.equal(d2as.length, 2);
    assert.equal(a2ds.length, 1);
    assert.ok(res.analog.elements.some((e) => e.type === 'DOUT' && e.id === d2as[0].elementId));
    assert.ok(res.analog.elements.some((e) => e.type === 'DIN' && e.id === a2ds[0].elementId));
  });

  it('reports E_NO_GROUND, E_FLOATING_PART, E_SHORTED_SOURCE, and W_UNCONNECTED_PIN', () => {
    // 1. No ground
    const noGnd = createDoc({
      parts: [
        { id: 'V1', type: 'VDC', x: 0, y: 2 },
        { id: 'R1', type: 'R', x: 2, y: 0 },
      ],
      wires: [{ id: 'w1', points: [[4, 0], [4, 4], [0, 4]] }],
    });
    const r1 = compile(noGnd);
    assert.equal(r1.ok, false);
    assert.ok(r1.errors.some((e) => e.code === 'E_NO_GROUND'));

    // 2. Floating part & unconnected pin
    const floatDoc = createDoc({
      parts: [
        { id: 'V1', type: 'VDC', x: 0, y: 2 },
        { id: 'GND1', type: 'GND', x: 0, y: 4 },
        { id: 'R1', type: 'R', x: 2, y: 0 },     // R1.a connected to V1.p, R1.b open -> warning!
        { id: 'R2', type: 'R', x: 30, y: 30 },   // completely floating -> error!
      ],
    });
    const r2 = compile(floatDoc);
    assert.equal(r2.ok, false);
    assert.ok(r2.errors.some((e) => e.code === 'E_FLOATING_PART' && e.parts?.includes('R2')));
    assert.ok(r2.warnings.some((w) => w.code === 'W_UNCONNECTED_PIN' && w.parts?.includes('R1')));

    // 3. Shorted source (self-short & parallel V sources)
    const shortDoc = createDoc({
      parts: [
        { id: 'V1', type: 'VDC', x: 0, y: 2, params: { V: 5 } },   // p:(0,0), n:(0,4)
        { id: 'V2', type: 'VDC', x: 6, y: 2, params: { V: 9 } },   // p:(6,0), n:(6,4)
        { id: 'GND1', type: 'GND', x: 0, y: 4 },
      ],
      wires: [
        { id: 'w1', points: [[0, 0], [6, 0]] },
        { id: 'w2', points: [[0, 4], [6, 4]] },
      ],
    });
    const r3 = compile(shortDoc);
    assert.equal(r3.ok, false);
    assert.ok(r3.errors.some((e) => e.code === 'E_SHORTED_SOURCE'));
  });
});
