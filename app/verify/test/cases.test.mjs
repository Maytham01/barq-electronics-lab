/**
 * @fileoverview Unit & sanity tests for BARQ analytic verification suite (A10).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { allCases } from '../cases/index.mjs';
import { buildBarqDoc, resolveNet } from '../cases/builder.mjs';
import { checkScalar, checkPoints, sampleAt } from '../cases/metrics.mjs';
import { runVerificationSuite } from '../run.mjs';
import { generateAccuracyMarkdown } from '../gen-docs.mjs';
import * as catalogMod from '../../catalog/catalog.js';
import { connectivity } from '../../model/connectivity.js';
import { validateDoc } from '../../model/doc.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');

test('analytic cases metadata & coverage completeness', () => {
  assert.ok(allCases.length >= 24, `Expected >= 24 analytic cases, got ${allCases.length}`);
  const ids = new Set();
  for (const c of allCases) {
    assert.ok(c.id && typeof c.id === 'string', 'case missing string id');
    assert.ok(!ids.has(c.id), `duplicate case id: ${c.id}`);
    ids.add(c.id);

    assert.ok(c.category, `case ${c.id} missing category`);
    assert.ok(c.title?.ar && c.title?.en, `case ${c.id} missing bilingual title`);
    assert.ok(c.description?.ar && c.description?.en, `case ${c.id} missing bilingual description`);
    assert.ok(c.formula && typeof c.formula === 'string', `case ${c.id} missing formula`);
    assert.ok(c.metric && typeof c.metric === 'string', `case ${c.id} missing metric`);
    assert.ok(c.tolerance && typeof c.tolerance === 'object', `case ${c.id} missing tolerance`);
    assert.ok(Array.isArray(c.requiredModules) && c.requiredModules.length > 0, `case ${c.id} missing requiredModules`);
    assert.equal(typeof c.run, 'function', `case ${c.id} missing run()`);
  }

  // Ensure all required prompt categories are represented
  const expectedIds = [
    'dc-wheatstone-balanced',
    'dc-wheatstone-unbalanced',
    'dc-r2r-ladder',
    'dc-superposition',
    'tran-rc-step',
    'tran-rl-step',
    'tran-rlc-underdamped',
    'ac-rc-lowpass',
    'ac-sallen-key-butterworth',
    'ac-rlc-resonance-q',
    'ac-opamp-gains',
    'ac-opamp-gbw',
    'ac-transformer-ratio',
    'semi-diode-shockley',
    'semi-zener-regulation',
    'semi-halfwave-ripple',
    'semi-bjt-bias',
    'semi-mosfet-squarelaw',
    'ic-555-astable',
    'dig-truth-tables',
    'dig-dff-timing',
    'dig-counter4',
    'mixed-logic-led',
  ];
  for (const reqId of expectedIds) {
    assert.ok(ids.has(reqId), `Missing required analytic case: ${reqId}`);
  }
});

test('metrics helpers: checkScalar, checkPoints, and sampleAt', () => {
  const passRes = checkScalar(10.0, 10.005, { relPct: 0.1, abs: 1e-6 });
  assert.equal(passRes.pass, true);
  assert.ok(Math.abs(passRes.relErrorPct - 0.05) < 1e-9);

  const failRes = checkScalar(10.0, 10.2, { relPct: 1.0, abs: 1e-6 });
  assert.equal(failRes.pass, false);

  const nanRes = checkScalar(1.0, NaN, { relPct: 5, abs: 0.1 });
  assert.equal(nanRes.pass, false);

  const pts = checkPoints([
    { label: 'p1', expected: 5, got: 5.001, tolerance: { relPct: 1 } },
    { label: 'p2', expected: 10, got: 10.5, tolerance: { relPct: 1 } },
  ]);
  assert.equal(pts.pass, false);
  assert.equal(pts.expected, 10);
  assert.equal(pts.got, 10.5);

  const t = new Float64Array([0, 1, 2, 4]);
  const y = new Float64Array([0, 10, 20, 40]);
  assert.equal(sampleAt(t, y, -1), 0);
  assert.equal(sampleAt(t, y, 1.5), 15);
  assert.equal(sampleAt(t, y, 3.0), 30);
  assert.equal(sampleAt(t, y, 10), 40);
});

test('builder.mjs constructs valid .barq v1 docs with exact A05 connectivity', () => {
  const spec = {
    title: { ar: 'اختبار توصيل', en: 'Builder Connectivity Test' },
    parts: [
      { id: 'V1', type: 'VDC', params: { V: 12 } },
      { id: 'R1', type: 'R', params: { R: 1000 } },
      { id: 'D1', type: 'D', params: { model: '1N4148' } },
      { id: 'Q1', type: 'NPN', params: { model: '2N2222' } },
      { id: 'U1', type: 'OPAMP', params: { model: 'ideal' } },
      { id: 'T1', type: 'TIMER555', params: {} },
    ],
    nets: {
      '0': ['V1.n', 'Q1.e', 'T1.gnd'],
      VIN: ['V1.p', 'R1.a', 'U1.inp'],
      N1: ['R1.b', 'D1.a', 'Q1.b'],
      N2: ['D1.k', 'Q1.c', 'U1.inn', 'T1.thr', 'T1.trig'],
      OUT: ['U1.out', 'T1.out'],
    },
  };

  const doc = buildBarqDoc(spec, catalogMod);
  const val = validateDoc(doc);
  assert.equal(val.ok, true, `validateDoc errors: ${JSON.stringify(val.errors)}`);

  const conn = connectivity(doc);
  assert.equal(resolveNet(conn, 'V1.n'), '0');
  assert.equal(resolveNet(conn, 'Q1.e'), '0');
  assert.equal(resolveNet(conn, 'T1.gnd'), '0');

  assert.equal(resolveNet(conn, 'V1.p'), resolveNet(conn, 'R1.a'));
  assert.equal(resolveNet(conn, 'R1.a'), resolveNet(conn, 'U1.inp'));
  assert.equal(resolveNet(conn, 'R1.b'), resolveNet(conn, 'D1.a'));
  assert.equal(resolveNet(conn, 'D1.a'), resolveNet(conn, 'Q1.b'));
  assert.equal(resolveNet(conn, 'U1.out'), resolveNet(conn, 'T1.out'));
  assert.notEqual(resolveNet(conn, 'V1.p'), resolveNet(conn, 'R1.b'));
});

test('runVerificationSuite executes cleanly without inventing results and renders markdown', async () => {
  const results = await runVerificationSuite({ writeFiles: false });
  assert.equal(results.schema, 'barq-verify-results-v1');
  assert.equal(results.cases.length, allCases.length);
  assert.equal(
    results.summary.passed + results.summary.failed + results.summary.skipped,
    results.summary.total
  );

  // Every skipped case must carry an explicit reason and null measurements
  for (const c of results.cases) {
    if (c.status === 'skipped') {
      assert.ok(c.reason && c.reason.length > 0, `Skipped case ${c.id} must explain reason`);
      assert.equal(c.expected, null);
      assert.equal(c.got, null);
    } else {
      assert.equal(c.status === 'pass' || c.status === 'fail', true);
    }
  }

  const md = generateAccuracyMarkdown(results);
  assert.ok(md.includes('# BARQ'), 'ACCURACY.md must have heading');
  assert.ok(md.includes(`| Total Cases | ${results.summary.total} |`));
});

test('on-disk results.json and docs/ACCURACY.md exist and are valid', () => {
  const resPath = path.join(REPO_ROOT, 'app/verify/results.json');
  const docPath = path.join(REPO_ROOT, 'docs/ACCURACY.md');
  assert.ok(fs.existsSync(resPath), 'app/verify/results.json must exist');
  assert.ok(fs.existsSync(docPath), 'docs/ACCURACY.md must exist');

  const parsed = JSON.parse(fs.readFileSync(resPath, 'utf8'));
  assert.equal(parsed.schema, 'barq-verify-results-v1');
  assert.ok(Array.isArray(parsed.cases) && parsed.cases.length >= 24);
});
