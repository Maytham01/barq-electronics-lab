import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '..');

test('theme.css defines all required tokens for night and day and vendored fonts', async () => {
  const css = await fs.readFile(path.join(UI_DIR, 'theme.css'), 'utf8');
  const requiredTokens = [
    '--sky-0', '--sky-1', '--sky-2', '--ink', '--ink-2',
    '--brass', '--brass-2', '--line',
    '--v-neg', '--v-zero', '--v-teal', '--v-gold', '--v-pos',
    '--comet-core', '--heat-low', '--heat-high',
    '--ok', '--warn', '--error', '--info',
    '--ch-1', '--ch-2', '--ch-3', '--ch-4',
    '--font-sans', '--font-mono',
  ];
  for (const token of requiredTokens) {
    assert.ok(css.includes(token), `Missing token ${token} in theme.css`);
  }
  assert.ok(css.includes('[data-theme="night"]'), 'Missing night theme selector');
  assert.ok(css.includes('[data-theme="day"]'), 'Missing day theme selector');
  assert.ok(css.includes('ibm-plex-sans-arabic'), 'Missing IBM Plex Sans Arabic @font-face');
  assert.ok(css.includes('jetbrains-mono'), 'Missing JetBrains Mono @font-face');
  assert.ok(css.includes('prefers-reduced-motion'), 'Missing reduced-motion media query');
  assert.ok(!/https?:\/\//i.test(css), 'theme.css must not reference external URLs');
});

test('kit.css uses logical properties and has no forbidden patterns', async () => {
  const css = await fs.readFile(path.join(UI_DIR, 'kit.css'), 'utf8');
  const requiredClasses = [
    '.bq-panel', '.bq-card', '.bq-btn', '.bq-icon-btn', '.bq-seg',
    '.bq-input', '.bq-unit-input', '.bq-select', '.bq-toggle', '.bq-slider',
    '.bq-knob', '.bq-tabs', '.bq-tooltip', '.bq-menu', '.bq-sheet',
    '.bq-modal', '.bq-toast', '.bq-badge', '.bq-kbd', '.bq-empty',
  ];
  for (const cls of requiredClasses) {
    assert.ok(css.includes(cls), `Missing component class ${cls}`);
  }
  assert.ok(css.includes('padding-inline'), 'Expected logical padding-inline property');
  assert.ok(!/backdrop-filter\s*:/i.test(css), 'Avoid glassmorphism backdrop-filter by default');
});

test('icons.svg has valid unique symbols on 24px grid with 1.5px strokes', async () => {
  const svg = await fs.readFile(path.join(UI_DIR, 'icons.svg'), 'utf8');
  const ids = [...svg.matchAll(/<symbol\s+id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 45, `Expected comprehensive icon sprite, got ${ids.length}`);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate symbol IDs found in icons.svg');
  const required = [
    'ico-select', 'ico-wire', 'ico-pan', 'ico-rotate', 'ico-delete',
    'ico-play', 'ico-pause', 'ico-step', 'ico-reset', 'ico-river',
    'ico-probe', 'ico-scope', 'ico-dmm', 'ico-fgen', 'ico-psu', 'ico-bode', 'ico-logic', 'ico-curve',
    'ico-cat-passive', 'ico-cat-sources', 'ico-cat-semis', 'ico-cat-ics', 'ico-cat-logic', 'ico-cat-io', 'ico-cat-meta',
    'ico-theme-night', 'ico-theme-day', 'ico-lang', 'ico-labs',
  ];
  for (const id of required) {
    assert.ok(ids.includes(id), `Missing required sprite icon ${id}`);
  }
  assert.ok(svg.includes('viewBox="0 0 24 24"'));
  assert.ok(svg.includes('stroke-width="1.5"'));
});

test('brand SVGs exist and contain valid vector geometry without external refs', async () => {
  for (const name of ['logo.svg', 'favicon.svg', 'wordmark-ar.svg', 'wordmark-en.svg', 'wordmark-lockup.svg']) {
    const content = await fs.readFile(path.join(UI_DIR, name), 'utf8');
    assert.ok(content.includes('<svg') && content.includes('</svg>'), `Invalid SVG ${name}`);
    assert.ok(!/<text[\s>]/i.test(content), `${name} must use hand-built paths, not <text>`);
    assert.ok(!/https?:\/\/(?!www\.w3\.org)/i.test(content), `${name} must not link external URLs`);
  }
});

test('kit.js exports all documented helpers cleanly in Node 22', async () => {
  const mod = await import('../kit.js');
  const expected = [
    'icon', 'setTheme', 'getTheme', 'prefersReducedMotion', 'createSpring',
    'toast', 'clearToasts', 'openMenu', 'closeMenus', 'openModal',
    'attachTooltip', 'createKnob', 'createScrubInput', 'attachScrub',
    'ui', 'mount',
  ];
  for (const key of expected) {
    assert.ok(key in mod, `Missing export ${key} in kit.js`);
  }
  assert.equal(mod.prefersReducedMotion(), false);
  const spring = mod.createSpring({ value: 0.25 });
  assert.equal(spring.value, 0.25);
  spring.stop();
});
