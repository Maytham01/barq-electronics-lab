import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { catalog } from '../../catalog/catalog.js';
import { partBBoxWorld, pinWorld } from '../geometry.js';
import { validateDoc } from '../doc.js';
import { compile } from '../compile.js';
import { createCircuit } from '../../engine/analog/index.js';
import { devices } from '../../engine/devices/index.js';
import { createDigital } from '../../engine/digital/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLES_DIR = path.resolve(__dirname, '../../examples');

describe('app/examples/ — curated bilingual circuit gallery', () => {
  const indexPath = path.join(EXAMPLES_DIR, 'index.json');
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));

  it('index.json has >= 30 valid bilingual entries with unique slugs across analog, digital, and mixed', () => {
    assert.ok(Array.isArray(index), 'index.json must be an array');
    assert.ok(index.length >= 30, `expected >= 30 examples, got ${index.length}`);

    const seenSlugs = new Set();
    const cats = new Set();
    for (const item of index) {
      assert.equal(typeof item.slug, 'string');
      assert.ok(item.slug.length > 0);
      assert.ok(!seenSlugs.has(item.slug), `duplicate slug: ${item.slug}`);
      seenSlugs.add(item.slug);

      assert.ok(['analog', 'digital', 'mixed'].includes(item.category), `${item.slug} invalid category ${item.category}`);
      cats.add(item.category);
      assert.ok(Number.isInteger(item.level) && item.level >= 1 && item.level <= 4, `${item.slug} invalid level`);
      assert.ok(item.title?.ar && item.title?.en, `${item.slug} missing bilingual title`);
      assert.ok(item.description?.ar && item.description?.en, `${item.slug} missing bilingual description`);
      assert.ok(Array.isArray(item.tags) && item.tags.length > 0, `${item.slug} missing tags`);
    }
    assert.ok(cats.has('analog') && cats.has('digital') && cats.has('mixed'), 'must cover analog, digital, and mixed');
  });

  it('every .barq example validates, compiles cleanly with zero errors/warnings, and has clean orthogonal geometry', () => {
    for (const item of index) {
      const filePath = path.join(EXAMPLES_DIR, `${item.slug}.barq`);
      assert.ok(fs.existsSync(filePath), `missing file ${item.slug}.barq`);
      const doc = JSON.parse(fs.readFileSync(filePath, 'utf8'));

      assert.equal(doc.parts.length, item.parts, `${item.slug} parts count mismatch in index.json`);

      const val = validateDoc(doc);
      assert.equal(val.ok, true, `${item.slug} validateDoc failed: ${JSON.stringify(val.errors)}`);

      const comp = compile(doc);
      assert.equal(comp.ok, true, `${item.slug} compile failed: ${JSON.stringify(comp.errors)}`);
      assert.equal(comp.warnings.length, 0, `${item.slug} compile warnings: ${JSON.stringify(comp.warnings)}`);

      for (const el of comp.analog.elements) {
        if (el.nodes.length >= 2) {
          assert.ok(
            new Set(el.nodes).size > 1,
            `${item.slug} element ${el.id} (${el.type}) has all pins shorted to ${el.nodes[0]}`
          );
        }
      }

      // Orthogonal integer wires & zero wire-through-pin collisions
      for (const w of doc.wires) {
        assert.ok(Array.isArray(w.points) && w.points.length >= 2, `${item.slug} wire ${w.id} too short`);
        for (let i = 0; i < w.points.length; i++) {
          const [x, y] = w.points[i];
          assert.ok(Number.isInteger(x) && Number.isInteger(y), `${item.slug} wire ${w.id} non-integer vertex`);
          if (i > 0) {
            const [px, py] = w.points[i - 1];
            assert.ok(x === px || y === py, `${item.slug} wire ${w.id} diagonal segment`);
            assert.ok(x !== px || y !== py, `${item.slug} wire ${w.id} zero-length segment`);
          }
        }
      }

      const bodyParts = doc.parts.filter((p) => p.type !== 'LABEL' && p.type !== 'GND' && p.type !== 'VCC');
      const boxes = bodyParts.map((p) => ({ p, b: partBBoxWorld(p) }));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const ox = Math.min(a.b.x + a.b.w, b.b.x + b.b.w) - Math.max(a.b.x, b.b.x);
          const oy = Math.min(a.b.y + a.b.h, b.b.y + b.b.h) - Math.max(a.b.y, b.b.y);
          assert.ok(ox <= 0 || oy <= 0, `${item.slug} overlapping part bodies ${a.p.id} and ${b.p.id}`);
        }
      }

      for (const w of doc.wires) {
        for (let i = 0; i < w.points.length - 1; i++) {
          const [x1, y1] = w.points[i];
          const [x2, y2] = w.points[i + 1];
          const wx1 = Math.min(x1, x2);
          const wx2 = Math.max(x1, x2);
          const wy1 = Math.min(y1, y2);
          const wy2 = Math.max(y1, y2);
          for (const { p, b } of boxes) {
            const ix1 = b.x + 1;
            const ix2 = b.x + b.w - 1;
            const iy1 = b.y + 1;
            const iy2 = b.y + b.h - 1;
            if (ix1 <= ix2 && iy1 <= iy2) {
              assert.ok(
                !(wx1 <= ix2 && wx2 >= ix1 && wy1 <= iy2 && wy2 >= iy1),
                `${item.slug} wire ${w.id} passes through body of ${p.id}`,
              );
            }
          }
        }
      }

      for (const p of doc.parts) {
        if (p.type === 'LABEL' || p.type === 'GND' || p.type === 'VCC') continue;
        const def = catalog[p.type];
        for (const pin of def.pins) {
          const [px, py] = pinWorld(p, pin.id);
          for (const w of doc.wires) {
            for (let i = 0; i < w.points.length - 1; i++) {
              const [x1, y1] = w.points[i];
              const [x2, y2] = w.points[i + 1];
              const onH = y1 === y2 && py === y1 && px > Math.min(x1, x2) && px < Math.max(x1, x2);
              const onV = x1 === x2 && px === x1 && py > Math.min(y1, y2) && py < Math.max(y1, y2);
              assert.ok(!onH && !onV, `${item.slug} wire ${w.id} passes through pin ${p.id}.${pin.id}`);
            }
          }
        }
      }
    }
  });

  it('every example simulates cleanly on A02+A03 analog and/or A04 digital engines', () => {
    for (const item of index) {
      const doc = JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, `${item.slug}.barq`), 'utf8'));
      const comp = compile(doc);

      if (comp.digital.gates.length > 0) {
        const d = createDigital(comp.digital);
        const events = d.advanceTo(0.25);
        assert.ok(Array.isArray(events), `${item.slug} digital advanceTo failed`);
      }

      if (comp.analog.elements.length > 0) {
        const ckt = createCircuit(comp.analog, { devices });
        const op = ckt.op();
        assert.equal(op.ok, true, `${item.slug} OP failed: ${JSON.stringify(op)}`);
      }
    }

    // Spot-check key nonlinear & oscillatory transient examples
    for (const [slug, net, tstop, tstep, minSpan] of [
      ['bridge-rectifier', 'vdc', 0.04, 1e-4, 0.2],
      ['wien-bridge-oscillator', 'vout', 0.02, 1e-5, 0.5],
      ['timer555-astable', 'vout', 0.004, 1e-5, 4.0],
      ['opamp-inverting', 'vout', 0.004, 1e-5, 8.0],
    ]) {
      const doc = JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, `${slug}.barq`), 'utf8'));
      const comp = compile(doc);
      const r = createCircuit(comp.analog, { devices }).tran({ tstop, tstep });
      assert.equal(r.ok, true, `${slug} tran failed: ${JSON.stringify(r)}`);
      const arr = r.v[net];
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = Math.floor(arr.length / 2); i < arr.length; i++) {
        if (arr[i] < lo) lo = arr[i];
        if (arr[i] > hi) hi = arr[i];
      }
      assert.ok(hi - lo >= minSpan, `${slug}.${net} span ${hi - lo} < ${minSpan}`);
    }

    // Spot-check all 6 digital examples functionally on compiled netlists
    const loadDigital = (slug) => {
      const doc = JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, `${slug}.barq`), 'utf8'));
      const comp = compile(doc);
      return createDigital(comp.digital);
    };

    {
      const d = loadDigital('half-adder');
      d.advanceTo(1e-6);
      assert.equal(d.display('OUT_S').value, 0);
      assert.equal(d.display('OUT_C').value, 1);
      d.setParam('IN_B', 'value', 0);
      d.advanceTo(2e-6);
      assert.equal(d.display('OUT_S').value, 1);
      assert.equal(d.display('OUT_C').value, 0);
    }

    {
      const d = loadDigital('sr-latch');
      d.advanceTo(1e-6);
      assert.equal(d.display('OUT_Q').value, 1);
      assert.equal(d.display('OUT_QN').value, 0);
      d.setParam('IN_S', 'value', 0);
      d.setParam('IN_R', 'value', 1);
      d.advanceTo(2e-6);
      assert.equal(d.display('OUT_Q').value, 0);
      assert.equal(d.display('OUT_QN').value, 1);
    }

    {
      const d = loadDigital('decoder-2to4');
      d.advanceTo(1e-6);
      assert.deepEqual(
        [0, 1, 2, 3].map((i) => d.display(`OUT_${i}`).value),
        [0, 1, 0, 0],
      );
    }

    {
      const d = loadDigital('clock-divider');
      // CLK1 = 8 Hz (rising edges at 62.5ms + k*125ms) -> after 5 rising edges (~0.6s), binary count = 5 (101)
      d.advanceTo(0.6);
      assert.deepEqual(
        [d.display('OUT_DIV2').value, d.display('OUT_DIV4').value, d.display('OUT_DIV8').value],
        [1, 0, 1],
      );
    }

    {
      const d = loadDigital('counter-7seg');
      // CLK1 = 2 Hz (rising edges at 0.25s, 0.75s, 1.25s, 1.75s, 2.25s -> count = 5)
      d.advanceTo(2.3);
      assert.equal(d.display('DISP1').hex, '5');
    }

    {
      const d = loadDigital('traffic-lights');
      d.advanceTo(0.1);
      assert.equal(d.display('OUT_G').value, 1);
      d.advanceTo(0.6);
      assert.equal(d.display('OUT_Y').value, 1);
      d.advanceTo(1.6);
      assert.equal(d.display('OUT_R').value, 1);
      d.advanceTo(2.6);
      assert.equal(d.display('OUT_G').value, 1);
    }
  });
});
