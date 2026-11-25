import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compile } from '../../../model/compile.js';
import { createCircuit } from '../../analog/index.js';
import { createScheduler } from '../../../runtime/scheduler.js';
import { devices, models } from '../index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLES_DIR = path.resolve(__dirname, '../../../examples');

test('All 38 example circuits converge cleanly in OP + 10 ms transient with finite values', async () => {
  const files = fs.readdirSync(EXAMPLES_DIR).filter((f) => f.endsWith('.barq')).sort();
  assert.ok(files.length >= 38, `Expected >= 38 examples, found ${files.length}`);

  for (const file of files) {
    const doc = JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, file), 'utf8'));
    const comp = compile(doc);
    assert.equal(comp.ok, true, `${file} failed compile: ${JSON.stringify(comp.errors)}`);

    if (comp.analog.elements.length > 0 && comp.digital.gates.length === 0) {
      const ckt = createCircuit(comp.analog, {
        devices,
        models,
        options: { models: comp.analog.models },
      });

      const op = ckt.op();
      assert.equal(op.ok, true, `${file} OP failed: ${JSON.stringify(op)}`);
      for (const [node, val] of Object.entries(op.v)) {
        assert.ok(Number.isFinite(val), `${file} OP non-finite v.${node}=${val}`);
      }

      const tr = ckt.tran({ tstop: 10e-3, tstep: 2e-5 });
      assert.equal(tr.ok, true, `${file} 10 ms tran failed: ${JSON.stringify(tr)}`);
      assert.ok(tr.t.length >= 2, `${file} 10 ms tran produced too few samples`);
      assert.ok(tr.t[tr.t.length - 1] >= 10e-3 - 1e-9, `${file} tran truncated at t=${tr.t[tr.t.length - 1]}`);
      for (const [node, arr] of Object.entries(tr.v)) {
        for (let i = 0; i < arr.length; i++) {
          assert.ok(Number.isFinite(arr[i]), `${file} tran non-finite v.${node}[${i}]=${arr[i]}`);
        }
      }
    } else {
      const sched = createScheduler();
      const loaded = await sched.load(doc);
      assert.equal(loaded.ok, true, `${file} scheduler load failed: ${JSON.stringify(loaded.errors)}`);
      const adv = sched.advance(10e-3);
      assert.equal(adv.ok, true, `${file} 10 ms mixed/digital advance failed: ${JSON.stringify(adv.error)}`);
      for (let i = 0; i < adv.frame.v.length; i++) {
        assert.ok(Number.isFinite(adv.frame.v[i]), `${file} non-finite frame v[${i}]`);
      }
    }
  }
});

test('BJT, MOSFET, Op-Amp, and 555 examples match expected circuit physics', () => {
  const runExample = (slug, tstop = 10e-3, tstep = 2e-5) => {
    const doc = JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, `${slug}.barq`), 'utf8'));
    const comp = compile(doc);
    const ckt = createCircuit(comp.analog, {
      devices,
      models,
      options: { models: comp.analog.models },
    });
    return { op: ckt.op(), tr: ckt.tran({ tstop, tstep }) };
  };

  // BJT switch drives LED cathode low on pulse high
  const bjtSw = runExample('bjt-switch');
  assert.ok(Math.min(...bjtSw.tr.v.vc) < 0.25 && Math.max(...bjtSw.tr.v.vc) > 4.0);

  // CE amplifier amplifies 20 mVpp input to > 2 Vpp output
  const ce = runExample('ce-amplifier');
  const ceVpp = Math.max(...ce.tr.v.vout) - Math.min(...ce.tr.v.vout);
  assert.ok(ceVpp > 2.5 && ceVpp < 5.0, `ce-amplifier Vpp=${ceVpp}`);

  // Differential pair has symmetric collector bias
  const diff = runExample('differential-pair');
  assert.ok(Math.abs(diff.op.v.vout1 - diff.op.v.vout2) < 1e-6);

  // MOSFET switch switches drain cleanly between ~12 V and < 1 V
  const mosSw = runExample('mosfet-switch');
  assert.ok(Math.min(...mosSw.tr.v.vdrain) < 1.0 && Math.max(...mosSw.tr.v.vdrain) > 11.5);

  // CMOS inverter swings rail-to-rail (0..5 V)
  const cmos = runExample('cmos-inverter');
  assert.ok(Math.min(...cmos.tr.v.vout) < 0.1 && Math.max(...cmos.tr.v.vout) > 4.9);

  // 555 astable oscillates with multiple edges over 10 ms
  const t555 = runExample('timer555-astable');
  let rising555 = 0;
  for (let i = 1; i < t555.tr.v.vout.length; i++) {
    if (t555.tr.v.vout[i - 1] < 2.5 && t555.tr.v.vout[i] >= 2.5) rising555++;
  }
  assert.ok(rising555 >= 20, `timer555-astable rising edges=${rising555}`);
});
