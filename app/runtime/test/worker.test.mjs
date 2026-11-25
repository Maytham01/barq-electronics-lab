import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { attachWorkerRuntime } from '../worker.js';
import { PROTOCOL_VERSION } from '../scheduler.js';
import { analyzeBode } from '../../instruments/dsp.js';
import { buildCurveCopyDoc } from '../../instruments/probes.js';

function createCloningPort() {
  const messages = [];
  const port = {
    postMessage(msg, transfer) {
      // Enforce browser Web Worker structuredClone + Transferable uniqueness rules!
      const cloned = transfer && transfer.length > 0
        ? structuredClone(msg, { transfer })
        : structuredClone(msg);
      messages.push(cloned);
    }
  };
  return { port, messages };
}

describe('Worker Transferable Cloning & AC/DC Analyses', () => {
  it('transfers OP, AC Bode, DC sweep, and TRAN results across postMessage without DataCloneError', async () => {
    const { port, messages } = createCloningPort();
    const rt = attachWorkerRuntime(port);
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'init' });

    // 1. RC Low-Pass: AC Bode (-3 dB at ~1591.5 Hz, phase ~ -45 deg) + DC sweep on VSIN
    const rcDoc = JSON.parse(fs.readFileSync(new URL('../../examples/rc-lowpass.barq', import.meta.url), 'utf8'));
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'load', doc: rcDoc });
    await rt.handleMessage({
      v: PROTOCOL_VERSION,
      type: 'analyze',
      reqId: 101,
      kind: 'ac',
      opts: { fstart: 10, fstop: 1e6, points: 30, sweep: 'dec' }
    });
    const acMsg = messages.find((m) => m.type === 'analyze:result' && m.reqId === 101);
    assert.ok(acMsg && acMsg.result.ok, 'AC analysis should succeed over worker transfer');
    const bode = analyzeBode(acMsg.result, 'vout', 'vin');
    assert.equal(bode.ok, true);
    assert.ok(Math.abs(bode.f3db - 1591.55) < 5.0, `Expected f3db ~1591.5 Hz, got ${bode.f3db}`);

    // 2. Live running doc DC sweep on LED + Resistor (VDC) & TRAN
    const ledDoc = JSON.parse(fs.readFileSync(new URL('../../examples/led-resistor.barq', import.meta.url), 'utf8'));
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'load', doc: ledDoc });
    await rt.handleMessage({
      v: PROTOCOL_VERSION,
      type: 'analyze',
      reqId: 102,
      kind: 'dc',
      opts: { source: 'V1', start: 0, stop: 5, step: 0.5 }
    });
    const dcMsg = messages.find((m) => m.type === 'analyze:result' && m.reqId === 102);
    assert.ok(dcMsg && dcMsg.result.ok, 'DC sweep on running doc should transfer cleanly');
    assert.equal(dcMsg.result.x.length, 11);
    assert.ok(dcMsg.result.i.R1 instanceof Float64Array);
    assert.ok(dcMsg.result.pinI.R1.a instanceof Float64Array);
    assert.ok(dcMsg.result.pinI.R1.b instanceof Float64Array);

    await rt.handleMessage({
      v: PROTOCOL_VERSION,
      type: 'analyze',
      reqId: 103,
      kind: 'tran',
      opts: { tstop: 1e-3, tstep: 1e-4 }
    });
    const tranMsg = messages.find((m) => m.type === 'analyze:result' && m.reqId === 103);
    assert.ok(tranMsg && tranMsg.result.ok, 'TRAN analysis should transfer cleanly');
    assert.ok(tranMsg.result.t instanceof Float64Array);

    // 3. Curve tracer isolated DC sweep for Diode and 3-pin BJT
    for (const [reqId, part, stepVal] of [
      [104, { id: 'D1', type: 'D', params: { model: '1N4148' } }, 0],
      [105, { id: 'Q1', type: 'NPN', params: { model: '2N2222' } }, 25e-6]
    ]) {
      const copyDoc = buildCurveCopyDoc(part, stepVal);
      await rt.handleMessage({
        v: PROTOCOL_VERSION,
        type: 'analyze',
        reqId,
        kind: 'dc',
        opts: { doc: copyDoc, source: '__CURVE_V', start: 0, stop: 5, step: 0.5 }
      });
      const msg = messages.find((m) => m.type === 'analyze:result' && m.reqId === reqId);
      assert.ok(msg && msg.result.ok, `Curve tracer ${part.type} failed over worker transfer`);
      assert.ok(msg.result.pinI.DUT, `Missing DUT pinI on ${part.type}`);
    }

    // 4. Live CE amplifier DC sweep on VSIN (VO) & step + frame transfer
    const ceDoc = JSON.parse(fs.readFileSync(new URL('../../examples/ce-amplifier.barq', import.meta.url), 'utf8'));
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'load', doc: ceDoc });
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'step', dt: 1e-4 });
    await rt.handleMessage({
      v: PROTOCOL_VERSION,
      type: 'analyze',
      reqId: 106,
      kind: 'dc',
      opts: { source: 'Vin', start: -0.2, stop: 0.2, step: 0.1 }
    });
    const ceDc = messages.find((m) => m.type === 'analyze:result' && m.reqId === 106);
    assert.ok(ceDc && ceDc.result.ok);
    assert.ok(ceDc.result.pinI.Q1.c instanceof Float64Array);
    assert.ok(ceDc.result.pinI.Q1.b instanceof Float64Array);
    assert.ok(ceDc.result.pinI.Q1.e instanceof Float64Array);

    const errMsgs = messages.filter((m) => m.type === 'error');
    assert.equal(errMsgs.length, 0, `Unexpected worker errors: ${JSON.stringify(errMsgs)}`);

    // 5. Differential vd/pin-i/p/d stream subscription & bilingual error propagation
    const mixedDoc = JSON.parse(fs.readFileSync(new URL('../../examples/mixed-clock-led.barq', import.meta.url), 'utf8'));
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'load', doc: mixedDoc });
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'subscribe', subId: 's_vd', target: { kind: 'vd', net: 'N001', netB: 'vled' }, opts: { maxRate: 60 } });
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'subscribe', subId: 's_i', target: { kind: 'i', part: 'R1', pin: 'a' }, opts: { maxRate: 60 } });
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'subscribe', subId: 's_d', target: { kind: 'd', net: 'clk' }, opts: { maxRate: 60 } });
    await rt.handleMessage({ v: PROTOCOL_VERSION, type: 'step', dt: 0.06 });
    const frameWithStreams = [...messages].reverse().find((m) => m.type === 'frame' && m.streams?.length > 0);
    assert.ok(frameWithStreams, 'Expected stream batches on step');
    assert.ok(frameWithStreams.streams.some((b) => b.subId === 's_vd' && b.y.length > 0));
    assert.ok(frameWithStreams.streams.some((b) => b.subId === 's_i' && b.y.length > 0));
    assert.ok(frameWithStreams.streams.some((b) => b.subId === 's_d' && b.y.length > 0));

    await rt.handleMessage({
      v: PROTOCOL_VERSION,
      type: 'analyze',
      reqId: 107,
      kind: 'dc',
      opts: { source: 'NONEXISTENT', start: 0, stop: 1, step: 0.5 }
    });
    const badDc = messages.find((m) => m.type === 'analyze:result' && m.reqId === 107);
    assert.equal(badDc.result.ok, false);
    assert.equal(badDc.result.code, 'E_INVALID_ARG');
    assert.ok(badDc.result.msg.ar && badDc.result.msg.en);
    rt.dispose();
  });
});
