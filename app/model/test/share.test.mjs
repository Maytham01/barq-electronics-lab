import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDoc } from '../doc.js';
import { encodeShare, decodeShare } from '../share.js';
import { compile } from '../compile.js';
import * as modelApi from '../index.js';

describe('share.js — encodeShare & decodeShare', () => {
  it('round-trips a bilingual circuit with negative coords, floats, probes, labels, and models', () => {
    const doc = createDoc({
      meta: {
        title: { ar: 'مقسّم الجهد التماثلي', en: 'Analog Voltage Divider' },
        description: { ar: 'دارة اختبار ثنائية اللغة', en: 'Bilingual test circuit' },
        author: 'BARQ Lab',
        tags: ['analog', 'divider'],
      },
      parts: [
        { id: 'V1', type: 'VDC', x: -10, y: 4, rot: 0, mirror: false, params: { V: 12.5 } },
        { id: 'R1', type: 'R', x: -4, y: -2, rot: 90, mirror: true, params: { R: 4700 }, label: { dx: 1, dy: -2 }, locked: true },
        { id: 'C1', type: 'C', x: 6, y: 0, rot: 0, mirror: false, params: { C: 4.7e-6, ic: 1.25 } },
        { id: 'V2', type: 'VPWL', x: 14, y: 4, params: { points: [[0, 0], [1e-3, 5], [2e-3, 0]] } },
        { id: 'GND1', type: 'GND', x: -10, y: 6 },
      ],
      wires: [
        { id: 'w1', points: [[-10, 2], [-4, 2], [-4, 0]] },
        { id: 'w2', points: [[-10, 6], [6, 6], [6, 2]] },
      ],
      probes: [
        { id: 'P1', kind: 'scope', target: { net: 'N001' }, ui: { ch: 1, vdiv: 2 } },
      ],
      sim: { mode: 'tran', speed: 0.5, tstop: 0.02, tstep: 5e-6 },
      view: { x: -24, y: -14, zoom: 1.5 },
    });

    const encoded = encodeShare(doc);
    assert.match(encoded, /^[A-Za-z0-9_-]+$/); // strict URL-safe base64url

    // Significantly smaller than raw JSON
    assert.ok(encoded.length < JSON.stringify(doc).length);

    const decoded = decodeShare(encoded);
    assert.deepEqual(decoded, doc);

    // Also accepts #c=..., #share=..., and full URLs
    assert.deepEqual(decodeShare(`#c=${encoded}`), doc);
    assert.deepEqual(decodeShare(`#share=${encoded}`), doc);
    assert.deepEqual(decodeShare(`https://barq.example/app/#c=${encoded}`), doc);
    assert.deepEqual(decodeShare(`https://barq.example/app/#share=${encoded}`), doc);
  });

  it('rejects corrupted or wrong-version payloads', () => {
    assert.throws(() => decodeShare('AAAA'));
    assert.throws(() => decodeShare('!!!invalid!!!'));
  });

  it('round-trips a digital counter + 7-segment doc and preserves compile/sim', () => {
    const doc = createDoc({
      meta: { title: { ar: 'عدّاد رقمي', en: 'Digital Counter' } },
      parts: [
        { id: 'CLK1', type: 'CLOCK', x: 2, y: 7, params: { f: 5, duty: 0.5 } },
        { id: 'U1', type: 'COUNTER4', x: 10, y: 8, params: { tpd: 2e-8 } },
        { id: 'U2', type: 'BCD7SEG', x: 20, y: 8, params: { tpd: 1e-8 } },
        { id: 'DISP1', type: 'SEG7', x: 30, y: 8, params: { common: 'cathode' } },
      ],
      wires: [
        { id: 'w0', points: [[4, 7], [7, 7]] },
        { id: 'w1', points: [[13, 5], [17, 5]] },
        { id: 'w2', points: [[13, 7], [17, 7]] },
        { id: 'w3', points: [[13, 9], [17, 9]] },
        { id: 'w4', points: [[13, 11], [17, 11]] },
        { id: 'w5', points: [[23, 5], [27, 5]] },
        { id: 'w6', points: [[23, 6], [27, 6]] },
        { id: 'w7', points: [[23, 7], [27, 7]] },
        { id: 'w8', points: [[23, 8], [27, 8]] },
        { id: 'w9', points: [[23, 9], [27, 9]] },
        { id: 'w10', points: [[23, 10], [27, 10]] },
        { id: 'w11', points: [[23, 11], [27, 11]] },
      ],
    });
    const decoded = decodeShare(`#c=${encodeShare(doc)}`);
    assert.deepEqual(decoded, doc);
    const comp = compile(decoded);
    assert.equal(comp.ok, true, JSON.stringify(comp.errors));
    assert.equal(comp.digital.gates.length, 4);
  });

  it('re-exports full public API from app/model/index.js', () => {
    for (const name of [
      'parseEng', 'formatEng', 'pinWorld', 'transformPoint',
      'createDoc', 'normalizeDoc', 'validateDoc', 'allocateId',
      'createHistory', 'connectivity', 'compile',
      'importSpice', 'exportSpice', 'encodeShare', 'decodeShare',
    ]) {
      assert.equal(typeof modelApi[name], 'function', `index.js missing ${name}`);
    }
    assert.equal(typeof compile, 'function');
  });
});
