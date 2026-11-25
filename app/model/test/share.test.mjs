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
