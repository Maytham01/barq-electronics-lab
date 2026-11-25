import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler, computeAutoSpeed } from '../scheduler.js';
import { RingStream } from '../streams.js';

function makeDoc(parts, wires) {
  return {
    format: 'barq',
    version: 1,
    meta: { title: { ar: 'اختبار', en: 'Test' } },
    parts,
    wires,
    probes: [],
    sim: { mode: 'realtime' },
  };
}

describe('Scheduler & Mixed-Signal Co-Simulation', () => {
  it('simulates voltage divider, RC step, and LED brightness accurately', async () => {
    // 5V VDC -> R1 (220 ohm) -> LED1 (red) -> GND
    const ledDoc = makeDoc(
      [
        { id: 'V1', type: 'VDC', x: 0, y: 2, rot: 0, params: { V: 5 } },
        { id: 'GND1', type: 'GND', x: 0, y: 6, rot: 0, params: {} },
        { id: 'R1', type: 'R', x: 4, y: 0, rot: 0, params: { R: 220 } },
        { id: 'LED1', type: 'LED', x: 10, y: 0, rot: 0, params: { color: 'red' } },
      ],
      [
        { id: 'w1', points: [[0, 0], [2, 0]] },          // V1.p (0,0) -> R1.a (2,0)
        { id: 'w2', points: [[6, 0], [8, 0]] },          // R1.b (6,0) -> LED1.a (8,0)
        { id: 'w3', points: [[12, 0], [12, 4], [0, 4]] }, // LED1.k (12,0) -> V1.n (0,4)
        { id: 'w4', points: [[0, 4], [0, 6]] },          // V1.n (0,4) -> GND1.g (0,6)
      ]
    );

    const sched = createScheduler();
    const loaded = await sched.load(ledDoc);
    assert.equal(loaded.ok, true);
    assert.equal(sched.usingReal.analog, true);
    assert.equal(sched.usingReal.devices, true);
    assert.equal(sched.usingReal.compile, true);
    assert.equal(sched.usingReal.digital, true);

    const netAnodeIdx = loaded.topology.nets.indexOf(loaded.topology.pinNet['LED1.a']);
    const netRailIdx = loaded.topology.nets.indexOf(loaded.topology.pinNet['V1.p']);
    const gndPinIdx = loaded.topology.pins.findIndex(([p, pin]) => p === 'GND1' && pin === 'g');
    assert.ok(Number.isNaN(loaded.frame.pinI[gndPinIdx]), 'GND pinI must be NaN per Addendum A1 §4');
    assert.ok(Math.abs(loaded.frame.v[netRailIdx] - 5.0) < 1e-4);
    assert.ok(loaded.frame.v[netAnodeIdx] > 1.2 && loaded.frame.v[netAnodeIdx] < 2.5);
    assert.ok(loaded.frame.display.LED1.light > 0.5);
    assert.ok(loaded.frame.display.LED1.brightness > 0.5);
    assert.equal(loaded.frame.display.LED1.color, 'red');

    // RC transient verification (tau = 1k * 1uF = 1 ms)
    const rcDoc = makeDoc(
      [
        { id: 'V1', type: 'VPULSE', x: 0, y: 2, rot: 0, params: { V1: 0, V2: 5, TD: 0, TR: 1e-9, TF: 1e-9, PW: 0.05, PER: 0.1 } },
        { id: 'GND1', type: 'GND', x: 0, y: 4, rot: 0, params: {} },
        { id: 'R1', type: 'R', x: 4, y: 0, rot: 0, params: { R: 1000 } },
        { id: 'C1', type: 'C', x: 8, y: 2, rot: 90, params: { C: 1e-6, ic: 0 } },
      ],
      [
        { id: 'w1', points: [[0, 0], [2, 0]] },
        { id: 'w2', points: [[6, 0], [8, 0]] },
        { id: 'w3', points: [[8, 4], [0, 4]] },
      ]
    );
    const rcLoaded = await sched.load(rcDoc);
    assert.equal(rcLoaded.ok, true);
    const outNet = rcLoaded.topology.pinNet['C1.a'];
    const outIdx = rcLoaded.topology.nets.indexOf(outNet);

    // Advance in small steps to tau = 1 ms -> V should approach 5*(1 - e^-1) ≈ 3.16 V
    for (let k = 0; k < 40; k++) {
      const adv = sched.advance(1e-3 / 40);
      assert.equal(adv.ok, true);
    }
    const vAtTau = sched.frame.v[outIdx];
    const expected = 5 * (1 - Math.exp(-1));
    assert.ok(Math.abs(vAtTau - expected) < 0.15, `Expected ~${expected.toFixed(3)}V, got ${vAtTau.toFixed(3)}V`);
  });

  it('computes intuitive autoSpeed from frequencies and RC time constants', () => {
    const dc = makeDoc([{ id: 'V1', type: 'VDC', params: { V: 5 } }, { id: 'R1', type: 'R', params: { R: 1000 } }], []);
    assert.equal(computeAutoSpeed(dc), 1);

    const k1 = makeDoc([{ id: 'V1', type: 'VSIN', params: { f: 1000 } }], []);
    assert.ok(Math.abs(computeAutoSpeed(k1) - 0.002) < 1e-6);

    const m1 = makeDoc([{ id: 'CLK1', type: 'CLOCK', params: { f: 1e6 } }], []);
    assert.ok(Math.abs(computeAutoSpeed(m1) - 2e-6) < 1e-9);
  });

  it('simulates a CMOS inverter chain with propagation delay and live LOGICIN toggles', async () => {
    // LOGICIN1 -> NOT1 -> NOT2 -> NOT3 -> LOGICOUT1 (odd number of inverters = inverted)
    const chainDoc = makeDoc(
      [
        { id: 'IN1', type: 'LOGICIN', x: 0, y: 0, rot: 0, params: { value: 0 } },
        { id: 'U1', type: 'NOT', x: 6, y: 0, rot: 0, params: { tpd: 10e-9 } },
        { id: 'U2', type: 'NOT', x: 14, y: 0, rot: 0, params: { tpd: 10e-9 } },
        { id: 'U3', type: 'NOT', x: 22, y: 0, rot: 0, params: { tpd: 10e-9 } },
        { id: 'OUT1', type: 'LOGICOUT', x: 28, y: 0, rot: 0, params: {} },
      ],
      [
        { id: 'w1', points: [[2, 0], [3, 0]] },
        { id: 'w2', points: [[9, 0], [11, 0]] },
        { id: 'w3', points: [[17, 0], [19, 0]] },
        { id: 'w4', points: [[25, 0], [26, 0]] },
      ]
    );

    const sched = createScheduler();
    const loaded = await sched.load(chainDoc);
    assert.equal(loaded.ok, true);

    // Advance past 3 * tpd (30 ns) so pipeline settles: IN=0 -> U1=1 -> U2=0 -> U3=1
    sched.advance(50e-9);
    assert.equal(sched.frame.display.OUT1.state, 1);
    assert.equal(sched.frame.display.OUT1.brightness, 1);

    // Toggle LOGICIN1 = 1 -> after 15 ns (before 30 ns) output hasn't flipped yet; after 40 ns it flips to 0
    sched.setParam('IN1', 'value', 1);
    sched.advance(15e-9);
    assert.equal(sched.frame.display.OUT1.state, 1);
    sched.advance(30e-9);
    assert.equal(sched.frame.display.OUT1.state, 0);
    assert.equal(sched.frame.display.OUT1.brightness, 0);
  });

  it('co-simulates a digital CLOCK driving an analog R + LED via DOUT bridge', async () => {
    // 10 Hz clock (period = 100 ms, 50% duty -> HIGH [0..50ms), LOW [50..100ms)) -> R1 (220) -> LED1 -> GND
    const clkLedDoc = makeDoc(
      [
        { id: 'CLK1', type: 'CLOCK', x: 0, y: 0, rot: 0, params: { f: 10, duty: 0.5, family: 'cmos5' } },
        { id: 'R1', type: 'R', x: 4, y: 0, rot: 0, params: { R: 220 } },
        { id: 'LED1', type: 'LED', x: 10, y: 0, rot: 0, params: { color: 'green' } },
        { id: 'GND1', type: 'GND', x: 12, y: 2, rot: 0, params: {} },
      ],
      [
        { id: 'w1', points: [[2, 0], [2, 0]] },          // CLK1.y (2,0) touches R1.a (2,0)
        { id: 'w2', points: [[6, 0], [8, 0]] },          // R1.b (6,0) -> LED1.a (8,0)
        { id: 'w3', points: [[12, 0], [12, 2]] },        // LED1.k (12,0) -> GND1.g (12,2)
      ]
    );

    const sched = createScheduler();
    const loaded = await sched.load(clkLedDoc);
    assert.equal(loaded.ok, true);

    // Real CLOCK starts LOW [0..50ms), goes HIGH [50..100ms), returns LOW [100..150ms)
    sched.advance(0.01);
    assert.ok(sched.frame.display.LED1.light < 0.01, `Expected LED OFF at 10ms, got ${sched.frame.display.LED1.light}`);

    // Advance across 50 ms boundary into HIGH phase (t = 60 ms) -> LED turns ON
    sched.advance(0.05);
    assert.ok(sched.frame.display.LED1.light > 0.5, `Expected LED ON at 60ms, got ${sched.frame.display.LED1.light}`);

    // Advance across 100 ms boundary back into LOW phase (t = 110 ms) -> LED turns OFF again
    sched.advance(0.05);
    assert.ok(sched.frame.display.LED1.light < 0.01, `Expected LED OFF at 110ms, got ${sched.frame.display.LED1.light}`);
  });

  it('evaluates a2d bridges with hysteresis (VIL=1.5V, VIH=3.5V) without mid-band chatter', async () => {
    // VPWL ramps: 0V @ 0ms -> 2.5V @ 1ms -> 4.2V @ 2ms -> 2.5V @ 3ms -> 0.5V @ 4ms
    const a2dDoc = makeDoc(
      [
        {
          id: 'V1',
          type: 'VPWL',
          x: 0,
          y: 2,
          rot: 0,
          params: { points: [[0, 0], [0.001, 2.5], [0.002, 4.2], [0.003, 2.5], [0.004, 0.5]] },
        },
        { id: 'GND1', type: 'GND', x: 0, y: 4, rot: 0, params: {} },
        { id: 'U1', type: 'NOT', x: 5, y: 0, rot: 0, params: { tpd: 1e-6, family: 'cmos5' } },
        { id: 'OUT1', type: 'LOGICOUT', x: 10, y: 0, rot: 0, params: {} },
      ],
      [
        { id: 'w1', points: [[0, 0], [2, 0]] }, // V1.p (0,0) -> U1.a (2,0)
        { id: 'w2', points: [[8, 0], [8, 0]] }, // U1.y (8,0) touches OUT1.a (8,0)
      ]
    );

    const sched = createScheduler();
    const loaded = await sched.load(a2dDoc);
    assert.equal(loaded.ok, true);

    const inNetIdx = loaded.topology.nets.indexOf(loaded.topology.pinNet['U1.a']);
    // t = 0: V = 0 -> dig = 0; advance past tpd (1 us) so NOT output settles to 1
    assert.equal(loaded.frame.dig[inNetIdx], 0);
    sched.advance(2e-6);
    assert.equal(sched.frame.display.OUT1.state, 1);

    // t = 1.0 ms: V = 2.5V (between 1.5 and 3.5 rising) -> hysteresis keeps 0!
    sched.advance(0.001 - 2e-6);
    assert.equal(sched.frame.dig[inNetIdx], 0);

    // t = 2.0 ms: V = 4.2V (>= 3.5V) -> crosses VIH -> becomes 1 -> NOT flips to 0
    sched.advance(0.001);
    assert.equal(sched.frame.dig[inNetIdx], 1);
    assert.equal(sched.frame.display.OUT1.state, 0);

    // t = 3.0 ms: V = 2.5V (between 1.5 and 3.5 falling) -> hysteresis holds 1!
    sched.advance(0.001);
    assert.equal(sched.frame.dig[inNetIdx], 1);
    assert.equal(sched.frame.display.OUT1.state, 0);

    // t = 4.0 ms: V = 0.5V (<= 1.5V) -> drops below VIL -> becomes 0 -> NOT flips to 1
    sched.advance(0.001);
    assert.equal(sched.frame.dig[inNetIdx], 0);
    assert.equal(sched.frame.display.OUT1.state, 1);
  });

  it('preserves peaks and glitches during RingStream min/max decimation', () => {
    const ring = new RingStream(1024);
    for (let i = 0; i < 400; i++) {
      let y = Math.sin(i * 0.05);
      if (i === 123) y = 9.5;  // sharp positive spike
      if (i === 277) y = -8.5; // sharp negative spike
      ring.push(i * 1e-4, y);
    }

    const drained = ring.drainDecimated(64);
    assert.ok(drained);
    assert.ok(drained.t.length <= 64);

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < drained.y.length; i++) {
      if (drained.y[i] < minY) minY = drained.y[i];
      if (drained.y[i] > maxY) maxY = drained.y[i];
      if (i > 0) assert.ok(drained.t[i] >= drained.t[i - 1], 'Timestamps must remain monotonic');
    }
    assert.ok(Math.abs(maxY - 9.5) < 1e-4);
    assert.ok(Math.abs(minY - (-8.5)) < 1e-4);
  });

  it('runs isolated OP/AC/DC/TRAN analyses keyed by net/part IDs without disturbing realtime state', async () => {
    const divDoc = makeDoc(
      [
        { id: 'V1', type: 'VDC', x: 0, y: 2, rot: 0, params: { V: 10 } },
        { id: 'GND1', type: 'GND', x: 0, y: 4, rot: 0, params: {} },
        { id: 'R1', type: 'R', x: 4, y: 0, rot: 0, params: { R: 1000 } },
        { id: 'R2', type: 'R', x: 6, y: 2, rot: 90, params: { R: 1000 } },
      ],
      [
        { id: 'w1', points: [[0, 0], [2, 0]] },
        { id: 'w2', points: [[6, 0], [6, 0]] },
        { id: 'w3', points: [[6, 4], [0, 4]] },
      ]
    );

    const sched = createScheduler();
    await sched.load(divDoc);
    sched.advance(0.1);
    const liveTBefore = sched.t;

    const midNet = sched.topology.pinNet['R2.a'];
    const op = await sched.analyze('op');
    assert.equal(op.ok, true);
    assert.ok(Math.abs(op.v[midNet] - 5.0) < 1e-4);

    const dc = await sched.analyze('dc', { source: 'V1', start: 0, stop: 10, step: 2 });
    assert.equal(dc.ok, true);
    assert.equal(dc.x.length, 6);
    assert.ok(Math.abs(dc.v[midNet][5] - 5.0) < 1e-4);

    // Custom copy doc without disturbing running simulation
    const copyDoc = structuredClone(divDoc);
    copyDoc.parts[0].params.V = 20;
    const opCopy = await sched.analyze('op', { doc: copyDoc });
    assert.ok(Math.abs(opCopy.v[midNet] - 10.0) < 1e-4);

    // Live simulation time and voltages stayed undisturbed
    assert.equal(sched.t, liveTBefore);
    const midIdx = sched.topology.nets.indexOf(midNet);
    assert.ok(Math.abs(sched.frame.v[midIdx] - 5.0) < 1e-4);
  });

  it('returns bilingual errors and culprit parts cleanly on invalid or oscillating circuits', async () => {
    const noGroundDoc = makeDoc(
      [
        { id: 'V1', type: 'VDC', x: 0, y: 2, rot: 0, params: { V: 5 } },
        { id: 'R1', type: 'R', x: 4, y: 0, rot: 0, params: { R: 1000 } },
      ],
      [{ id: 'w1', points: [[0, 0], [2, 0]] }]
    );

    const sched = createScheduler();
    const res = await sched.load(noGroundDoc);
    assert.equal(res.ok, false);
    assert.equal(res.errors[0].code, 'E_NO_GROUND');
    assert.ok(res.errors[0].msg.ar.length > 0 && res.errors[0].msg.en.length > 0);

    // Zero-delay combinational NAND feedback ring enabled by LOGICIN=1 (0-delay oscillation 0<->1)
    const ringDoc = makeDoc(
      [
        { id: 'IN1', type: 'LOGICIN', x: -6, y: -1, rot: 0, params: { value: 1 } },
        { id: 'U1', type: 'NAND', x: 0, y: 0, rot: 0, params: { tpd: 0 } },
      ],
      [
        { id: 'w0', points: [[-4, -1], [-3, -1]] },             // IN1.y -> U1.a
        { id: 'w1', points: [[3, 0], [3, 3], [-3, 3], [-3, 1]] }, // U1.y -> U1.b
      ]
    );
    const oscLoaded = await sched.load(ringDoc);
    // Start oscillation by forcing initial seed through X->0->1: wait, NAND(1, X) = X;
    // drive via a pulsed/clocked seed or verify digital loop error on advance when toggled:
    let oscErr = null;
    if (!oscLoaded.ok) {
      oscErr = oscLoaded.errors[0];
    } else {
      // Pull U1.b briefly or drive via a 0-delay 2-input loop where initial LOGICIN=0 -> 1
      const osc2 = makeDoc(
        [
          { id: 'IN1', type: 'LOGICIN', x: -6, y: -1, rot: 0, params: { value: 0 } },
          { id: 'U1', type: 'NAND', x: 0, y: 0, rot: 0, params: { tpd: 0 } },
        ],
        [
          { id: 'w0', points: [[-4, -1], [-3, -1]] },
          { id: 'w1', points: [[3, 0], [3, 3], [-3, 3], [-3, 1]] },
        ]
      );
      await sched.load(osc2);
      sched.advance(1e-6); // settles U1.y = 1 (since IN1=0)
      sched.setParam('IN1', 'value', 1); // NAND(1, 1) -> 0 -> NAND(1, 0) -> 1 -> loop!
      const adv = sched.advance(1e-6);
      assert.equal(adv.ok, false);
      oscErr = adv.error;
    }
    assert.equal(oscErr.code, 'E_DIGITAL_LOOP');
    assert.ok(oscErr.msg.ar.length > 0 && oscErr.msg.en.length > 0);
  });

  it('retains stub fallback compatibility when forceStubs is requested', async () => {
    const divDoc = makeDoc(
      [
        { id: 'V1', type: 'VDC', x: 0, y: 2, rot: 0, params: { V: 10 } },
        { id: 'GND1', type: 'GND', x: 0, y: 4, rot: 0, params: {} },
        { id: 'R1', type: 'R', x: 4, y: 0, rot: 0, params: { R: 1000 } },
        { id: 'R2', type: 'R', x: 6, y: 2, rot: 90, params: { R: 1000 } },
      ],
      [
        { id: 'w1', points: [[0, 0], [2, 0]] },
        { id: 'w2', points: [[6, 0], [6, 0]] },
        { id: 'w3', points: [[6, 4], [0, 4]] },
      ]
    );
    const stubSched = createScheduler({ engineOverrides: { forceStubs: true } });
    const loaded = await stubSched.load(divDoc);
    assert.equal(loaded.ok, true);
    assert.equal(stubSched.usingReal.analog, false);
    const midIdx = loaded.topology.nets.indexOf(loaded.topology.pinNet['R2.a']);
    assert.ok(Math.abs(loaded.frame.v[midIdx] - 5.0) < 1e-3);
  });
});
