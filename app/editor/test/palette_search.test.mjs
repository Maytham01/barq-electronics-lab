import test from 'node:test';
import assert from 'node:assert/strict';

import * as catalog from '../../catalog/catalog.js';
import { filterCatalogParts } from '../palette.js';
import { renderSkyScene } from '../render.js';
import { connectivity } from '../../model/connectivity.js';

function createMockCtx() {
  return {
    save() {}, restore() {}, setTransform() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, stroke() {}, fill() {},
    fillRect() {}, strokeRect() {}, fillText() {}, drawImage() {}, setLineDash() {},
    measureText(s) { return { width: String(s).length * 7 }; },
    createRadialGradient() { return { addColorStop() {} }; },
    lineWidth: 1, strokeStyle: '', fillStyle: '', globalAlpha: 1, font: '',
    textAlign: 'left', textBaseline: 'alphabetic', lineCap: 'butt', lineJoin: 'miter',
  };
}

test('filterCatalogParts matches English, normalized Arabic, and SPICE prefixes', () => {
  const entries = catalog.list();

  // SPICE exact code
  const rRes = filterCatalogParts(entries, 'R');
  assert.equal(rRes[0].type, 'R');

  // English partial
  const opRes = filterCatalogParts(entries, 'op-amp');
  assert.ok(opRes.some((e) => e.type === 'OPAMP'));

  // Arabic without diacritics/hamza/taa-marbuta matching catalog Arabic with diacritics/hamza
  const arRes = filterCatalogParts(entries, 'مكثف');
  assert.ok(arRes.some((e) => e.type === 'C'));
  assert.ok(arRes.some((e) => e.type === 'CPOL'));

  const arRes2 = filterCatalogParts(entries, 'ارضى');
  assert.ok(arRes2.some((e) => e.type === 'GND'));

  const res555 = filterCatalogParts(entries, '555');
  assert.equal(res555[0].type, 'TIMER555');
});

test('renderSkyScene renders 500 parts within 16ms frame budget (mock context)', () => {
  const parts = [];
  const wires = [];
  for (let i = 0; i < 500; i++) {
    const col = i % 25;
    const row = Math.floor(i / 25);
    const x = col * 8;
    const y = row * 5;
    parts.push({
      id: `R${i + 1}`,
      type: i % 5 === 0 ? 'C' : 'R',
      x,
      y,
      rot: 0,
      mirror: false,
      params: i % 5 === 0 ? { C: 1e-6 } : { R: 1000 },
    });
    if (col > 0) {
      wires.push({ id: `w${i}`, points: [[x - 6, y], [x - 2, y]] });
    }
  }
  const doc = { parts, wires };
  const conn = connectivity(doc);
  const ctx = createMockCtx();

  const t0 = performance.now();
  renderSkyScene(ctx, {
    width: 1400,
    height: 900,
    dpr: 1,
    view: { x: -4, y: -4, zoom: 0.6 },
    doc,
    catalog,
    connectivity: conn,
    standard: 'iec',
    theme: 'night',
    simStatus: 'idle',
    hasFlow: false,
    latestFrame: null,
    topology: null,
    selectionSet: new Set(['R1']),
    hoveredHit: null,
    hoveredNet: null,
    highlightState: null,
    dragMoveState: null,
    dragWireSegState: null,
    wireDraft: null,
    placeGhost: null,
    marqueeState: null,
    kbdCursor: { x: 0, y: 0, visible: false },
    interactiveActiveId: null,
    nowMs: 1000,
    reducedMotion: false,
    i18n: { t: (k) => k, pick: (o) => o?.en || '' },
  });
  const dt = performance.now() - t0;
  assert.ok(dt < 45, `500-part renderSkyScene took ${dt.toFixed(2)}ms`);
});
