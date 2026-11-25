import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

test('site/index.html and site/docs/index.html have zero external CDNs and load relative assets', async () => {
  const [siteHtml, docsHtml] = await Promise.all([
    fs.readFile(path.join(repoRoot, 'site', 'index.html'), 'utf8'),
    fs.readFile(path.join(repoRoot, 'site', 'docs', 'index.html'), 'utf8'),
  ]);

  for (const html of [siteHtml, docsHtml]) {
    assert.ok(!/https?:\/\/[^\s"']*cdn/i.test(html), 'must not reference external CDNs');
    assert.ok(html.includes('theme.css'), 'must load theme.css');
    assert.ok(html.includes('kit.css'), 'must load kit.css');
  }
  assert.ok(siteHtml.includes('src="./site.js"'));
  assert.ok(docsHtml.includes('src="./docs.js"'));
});

test('site/site.js and site/docs/docs.js contain matching AR and EN dictionaries and read results.json', async () => {
  const [siteJs, docsJs] = await Promise.all([
    fs.readFile(path.join(repoRoot, 'site', 'site.js'), 'utf8'),
    fs.readFile(path.join(repoRoot, 'site', 'docs', 'docs.js'), 'utf8'),
  ]);

  assert.ok(siteJs.includes('../app/verify/results.json'), 'site.js must load verify results.json');
  assert.ok(siteJs.includes('../app/labs/catalog/index.js'), 'site.js must load labs catalog');
  assert.ok(siteJs.includes('hero-vector-fallback'), 'site.js must provide vector fallback');
  assert.ok(siteJs.includes('ar:') && siteJs.includes('en:'), 'site.js must define AR & EN strings');
  assert.ok(docsJs.includes('ar:') && docsJs.includes('en:'), 'docs.js must define AR & EN strings');
  assert.ok(docsJs.includes("params") || docsJs.includes("get('theme')"), 'docs.js must support ?theme= query parameter');
  assert.ok(!docsJs.includes('</span>.'), 'Arabic step1B must not end with a dangling period after LTR span');
});

test('app/sw.js uses BARQ prefix and network-first for index/code', async () => {
  const sw = await fs.readFile(path.join(repoRoot, 'app', 'sw.js'), 'utf8');
  assert.ok(sw.includes("CACHE_PREFIX = 'barq-cache-'"));
  assert.ok(sw.includes('isIndexRequest'));
  assert.ok(sw.includes("startsWith(CACHE_PREFIX)"));
});
