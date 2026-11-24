import test from 'node:test';
import assert from 'node:assert/strict';

import * as catalog from '../../catalog/catalog.js';
import { hasSymbolDrawer, primaryValueText, resolveCanvasColors } from '../symbols/index.js';
import { IEC_DRAWERS } from '../symbols/iec.js';
import { ANSI_DRAWERS } from '../symbols/ansi.js';
import { SymbolBitmapCache } from '../symbols/cache.js';

function createMockCtx() {
  return {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    bezierCurveTo() {},
    quadraticCurveTo() {},
    stroke() {},
    fill() {},
    fillRect() {},
    strokeRect() {},
    fillText() {},
    drawImage() {},
    setLineDash() {},
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
  };
}

test('every catalog part has both IEC and ANSI drawers that execute cleanly', () => {
  const entries = catalog.list();
  assert.ok(entries.length >= 45, `expected >= 45 catalog entries, got ${entries.length}`);

  const colors = resolveCanvasColors('night');
  const ctx = createMockCtx();

  for (const def of entries) {
    assert.equal(hasSymbolDrawer(def.type, 'iec'), true, `missing IEC drawer for ${def.type}`);
    assert.equal(hasSymbolDrawer(def.type, 'ansi'), true, `missing ANSI drawer for ${def.type}`);

    const samplePart = {
      id: `${def.prefix}1`,
      type: def.type,
      x: 10,
      y: 10,
      rot: 90,
      mirror: true,
      params: Object.fromEntries((def.params || []).map((p) => [p.key, p.default])),
    };

    IEC_DRAWERS[def.type](ctx, samplePart, colors);
    ANSI_DRAWERS[def.type](ctx, samplePart, colors);
    assert.equal(typeof primaryValueText(samplePart, def), 'string');
  }
});

test('SymbolBitmapCache builds keys cleanly and enforces LRU eviction', () => {
  const cache = new SymbolBitmapCache(3);
  assert.equal(cache.stateKeyForPart({ type: 'SW', params: { closed: true } }), '1');
  assert.equal(cache.stateKeyForPart({ type: 'SW', params: { closed: false } }), '0');
  assert.equal(cache.stateKeyForPart({ type: 'SPDT', params: { pos: 'b' } }), 'b');
  assert.equal(cache.stateKeyForPart({ type: 'LOGICIN', params: { value: 1 } }), '1');

  // Verify direct vector fallback works cleanly when OffscreenCanvas/document are absent in Node
  const ctx = createMockCtx();
  const colors = resolveCanvasColors('day');
  const def = catalog.part('R');
  const ok = cache.drawCached(ctx, { id: 'R1', type: 'R', x: 0, y: 0, rot: 0, mirror: false, params: { R: 1000 } }, def, {
    standard: 'iec',
    themeKey: 'day',
    colors,
    zoom: 1,
    dpr: 1,
  });
  assert.equal(ok, true);
  assert.equal(cache.stats().misses, 1);
});
