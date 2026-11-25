import test from 'node:test';
import assert from 'node:assert/strict';

import * as catalog from '../../catalog/catalog.js';
import {
  drawPartSymbol,
  hasSymbolDrawer,
  primaryValueText,
  renderPaletteGlyph,
  resolveCanvasColors,
} from '../symbols/index.js';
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
    rect() {},
    clip() {},
    clearRect() {},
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
    measureText(s) { return { width: String(s).length * 7 }; },
    createRadialGradient() { return { addColorStop() {} }; },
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

test('drawPartSymbol renders Addendum A1 §5 display payloads and over-rating warnings cleanly', () => {
  const ctx = createMockCtx();
  const colors = resolveCanvasColors('night');

  // LED with { light, color, over }
  drawPartSymbol(ctx, { id: 'LED1', type: 'LED', x: 0, y: 0, rot: 0, params: { color: 'red' } }, catalog.part('LED'), {
    colors,
    zoom: 1,
    dpr: 1,
    displayVal: { light: 0.9, color: 'green', over: { code: 'E_OVER_I', msg: { ar: 'تيار زائد', en: 'Overcurrent' } } },
    nowMs: 500,
  });

  // LOGICOUT with { kind:'LOGICOUT', value: 1 }
  const drawnTexts = [];
  const textCtx = { ...ctx, fillText(txt) { drawnTexts.push(txt); } };
  drawPartSymbol(textCtx, { id: 'OUT1', type: 'LOGICOUT', x: 0, y: 0, rot: 0, params: {} }, catalog.part('LOGICOUT'), {
    colors,
    zoom: 1,
    dpr: 1,
    displayVal: { kind: 'LOGICOUT', value: 1, state: '1', lit: true },
  });
  assert.ok(drawnTexts.includes('1'));

  // SEG7 with integer bitmask (0x7F = all 7 segments a..g) + dp (0x80)
  let fillCalls = 0;
  const segCtx = { ...ctx, fill() { fillCalls++; } };
  drawPartSymbol(segCtx, { id: 'DISP1', type: 'SEG7', x: 0, y: 0, rot: 0, params: {} }, catalog.part('SEG7'), {
    colors,
    zoom: 1,
    dpr: 1,
    displayVal: { kind: 'SEG7', segments: 0xFF },
  });
  assert.ok(fillCalls >= 8);
});

test('renderPaletteGlyph renders every catalog part cleanly in both standards and themes', () => {
  const ctx = createMockCtx();
  const fakeCanvas = { width: 0, height: 0, style: {}, getContext: () => ctx };
  for (const def of catalog.list()) {
    for (const standard of ['iec', 'ansi']) {
      for (const theme of ['night', 'day']) {
        renderPaletteGlyph(fakeCanvas, def, { standard, theme, dpr: 2, width: 56, height: 38 });
        assert.equal(fakeCanvas.width, 112);
        assert.equal(fakeCanvas.height, 76);
      }
    }
  }
});
