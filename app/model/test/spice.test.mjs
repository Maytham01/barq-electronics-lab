import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { importSpice, exportSpice, parseSpiceNum } from '../spice.js';
import { validateDoc } from '../doc.js';
import { compile } from '../compile.js';

describe('spice.js — importSpice & exportSpice', () => {
  it('parses SPICE numeric suffixes (m=milli, M=milli, meg=mega)', () => {
    assert.equal(parseSpiceNum('10m'), 0.01);
    assert.equal(parseSpiceNum('10M'), 0.01);
    assert.equal(parseSpiceNum('1meg'), 1e6);
    assert.equal(parseSpiceNum('4.7K'), 4700);
    assert.ok(Math.abs(parseSpiceNum('22p') - 22e-12) < 1e-24);
  });

  it('imports an RC transient circuit into a valid, compiling, readable .barq doc', () => {
    const netlist = `
* RC Low-Pass Step Response
Vin in 0 PULSE(0 5 0 1u 1u 5m 10m)
R1 in out 1k
C1 out 0 1u IC=0
.tran 10u 10m
.end
`;
    const doc = importSpice(netlist);
    assert.equal(doc.meta.title.en, 'RC Low-Pass Step Response');
    assert.equal(doc.sim.mode, 'tran');
    assert.equal(doc.sim.tstop, 0.01);
    assert.ok(Math.abs(doc.sim.tstep - 1e-5) < 1e-15);

    const val = validateDoc(doc);
    assert.equal(val.ok, true, JSON.stringify(val.errors));

    const comp = compile(doc);
    assert.equal(comp.ok, true, JSON.stringify(comp.errors));

    // Check layout: source left, ground bottom, flow left->right
    const vin = doc.parts.find((p) => p.id === 'Vin');
    const r1 = doc.parts.find((p) => p.id === 'R1');
    const c1 = doc.parts.find((p) => p.id === 'C1');
    const gnd = doc.parts.find((p) => p.type === 'GND');
    assert.ok(vin.x < r1.x);
    assert.ok(r1.x <= c1.x);
    assert.ok(gnd.y > vin.y);
    assert.equal(comp.analog.elements.length, 3);
  });

  it('imports BJT, MOSFET, diode, controlled sources, SIN/PWL, K-coupling, and .model', () => {
    const netlist = `
Complex Analog Test
V1 in 0 SIN(0 1 1k) AC 1
V2 vcc 0 DC 12
V3 pwl_in 0 PWL(0 0 1m 5 2m 0)
R1 in b 10k
Rc vcc c 2.2k
Re e 0 470
Q1 c b e MYNPN
D1 out 0 1N4148
M1 d g 0 0 2N7000
Rd vcc d 1k
E1 g 0 pwl_in 0 2
L1 n1 0 10m
L2 n2 0 40m
K1 L1 L2 0.99
Rload n2 0 1k
I1 0 n1 DC 5m
.model MYNPN NPN(IS=1e-14 BF=200)
.ac dec 20 10 1meg
.end
`;
    const doc = importSpice(netlist);
    assert.equal(doc.sim.mode, 'ac');
    assert.equal(doc.sim.ac.fstop, 1e6);
    assert.ok(doc.models?.MYNPN);
    assert.equal(doc.models.MYNPN.BF, 200);

    // K1 + L1 + L2 merged into XFMR
    const xfmr = doc.parts.find((p) => p.type === 'XFMR');
    assert.ok(xfmr);
    assert.ok(Math.abs(xfmr.params.n - 2) < 1e-6);

    const val = validateDoc(doc);
    assert.equal(val.ok, true, JSON.stringify(val.errors));

    const comp = compile(doc);
    assert.equal(comp.ok, true, JSON.stringify(comp.errors));
  });

  it('exports a .barq doc to SPICE and re-imports cleanly', () => {
    const srcSpice = `* Voltage Divider
V1 in 0 DC 10
R1 in out 4.7k
R2 out 0 10k
.op
.end`;
    const doc1 = importSpice(srcSpice);
    const exported = exportSpice(doc1);
    assert.match(exported, /^V1 /m);
    assert.match(exported, /^R1 /m);
    assert.match(exported, /^R2 /m);
    assert.match(exported, /^\.op$/m);
    assert.match(exported, /^\.end$/m);

    const doc2 = importSpice(exported);
    const comp2 = compile(doc2);
    assert.equal(comp2.ok, true, JSON.stringify(comp2.errors));
    assert.equal(comp2.analog.elements.length, 3);
  });

  it('prefixes non-SPICE-prefixed part IDs (e.g. LOAD, PWR) cleanly on export', () => {
    const net = importSpice('* Prefixed\nV1 in 0 DC 5\nR1 in 0 1k\n.op\n.end');
    net.parts.find((p) => p.id === 'V1').id = 'PWR';
    net.parts.find((p) => p.id === 'R1').id = 'LOAD';
    const exported = exportSpice(net);
    assert.match(exported, /^VPWR /m);
    assert.match(exported, /^RLOAD /m);
    const reimported = importSpice(exported);
    assert.equal(compile(reimported).ok, true);
  });

  it('exports BAT (with Rint) and AMMETER-controlled F/H sources consistently', () => {
    const doc = importSpice('* CCVS test\nV1 in 0 DC 10\nR1 in 0 1k\n.op\n.end');
    doc.parts = [
      { id: 'BAT1', type: 'BAT', x: 0, y: 4, rot: 0, mirror: false, params: { V: 9, Rint: 1 } },
      { id: 'AM1', type: 'AMMETER', x: 4, y: 2, rot: 0, mirror: false, params: {} },
      { id: 'R1', type: 'R', x: 10, y: 4, rot: 90, mirror: false, params: { R: 100 } },
      { id: 'F1', type: 'F', x: 16, y: 4, rot: 0, mirror: false, params: { ctrl: 'AM1', gain: 2 } },
      { id: 'R2', type: 'R', x: 22, y: 4, rot: 90, mirror: false, params: { R: 50 } },
      { id: 'GND1', type: 'GND', x: 0, y: 6, rot: 0, mirror: false, params: {} },
    ];
    doc.wires = [
      { id: 'w1', points: [[0, 2], [2, 2]] },
      { id: 'w2', points: [[6, 2], [10, 2]] },
      { id: 'w3', points: [[16, 2], [22, 2]] },
      { id: 'w4', points: [[0, 6], [10, 6], [16, 6], [22, 6]] },
    ];
    const exported = exportSpice(doc);
    assert.match(exported, /^VBAT1 /m);
    assert.match(exported, /^RBAT1_int /m);
    assert.match(exported, /^VAM1 /m);
    assert.match(exported, /^F1 .* VAM1 2$/m);
    const reimported = importSpice(exported);
    assert.equal(compile(reimported).ok, true);
  });

  it('exports FGEN triangle and saw waveforms as SPICE PULSE cards', () => {
    const doc = importSpice('* FGEN\nV1 in 0 DC 5\nR1 in 0 1k\n.tran 1u 2m\n.end');
    const v1 = doc.parts.find((p) => p.id === 'V1');
    v1.type = 'FGEN';
    v1.params = { wave: 'triangle', amp: 2, offset: 0, f: 500 };
    const triSpice = exportSpice(doc);
    assert.match(triSpice, /^V1 .* PULSE\(-2 2 0 1m 1m 1p 2m\)$/m);

    v1.params = { wave: 'saw', amp: 5, offset: 0, f: 1000 };
    const sawSpice = exportSpice(doc);
    assert.match(sawSpice, /^V1 .* PULSE\(-5 5 0 999u 1u 1p 1m\)$/m);
  });
});
