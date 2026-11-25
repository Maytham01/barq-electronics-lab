import test from 'node:test';
import assert from 'node:assert/strict';

import { getLab } from '../catalog/index.js';
import { renderRichMathHtml } from '../katex.js';
import { renderCircuitSvg } from '../schematic-svg.js';
import { buildReportHtml } from '../report.js';

test('katex.js: renders markdown, inline math, display math, and escapes HTML', () => {
  const html = renderRichMathHtml('**Bold** `<script>` and $V = I R$ and:\n$$f_c = \\frac{1}{2\\pi RC}$$');
  assert.ok(html.includes('<strong>Bold</strong>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('V = I R'));
  assert.ok(html.includes('bl-math-block'));
  assert.ok(!html.includes('<script>'));
});

test('schematic-svg.js: generates valid SVG with parts, wires, and labels in night & day themes', () => {
  const lab = getLab('rc-charging');
  const nightSvg = renderCircuitSvg(lab.circuit, { theme: 'night' });
  const daySvg = renderCircuitSvg(lab.circuit, { theme: 'day' });
  assert.ok(nightSvg.startsWith('<svg ') && nightSvg.includes('</svg>'));
  assert.ok(nightSvg.includes('#070A12'));
  assert.ok(daySvg.includes('#F4EFE4'));
  assert.ok(nightSvg.includes('R1') && nightSvg.includes('C1'));
});

test('report.js: generates printable A4 bilingual HTML report with schematic and graded steps', () => {
  const lab = getLab('ohms-law-series-parallel');
  const arHtml = buildReportHtml({
    lab,
    lang: 'ar',
    meta: { studentName: 'علي حسين', studentId: '2026-1042', university: 'جامعة بغداد' },
    stepStates: {
      [lab.steps[0].id]: { input: '12m', passed: true, result: { actual: 0.012, errorPct: 0.1 } },
    },
    questionStates: {
      0: { input: String(lab.questions[0].answer), passed: true, result: { ok: true } },
    },
    conclusion: 'تم التحقق من قانون أوم بدقة عالية.',
    elapsedSec: 125,
    scorePct: 80,
  });

  assert.ok(arHtml.includes('dir="rtl"'));
  assert.ok(arHtml.includes('[dir="rtl"] .brand { letter-spacing: 0; text-transform: none; }'));
  assert.ok(arHtml.includes('@page { size: A4;'));
  assert.ok(arHtml.includes('علي حسين'));
  assert.ok(arHtml.includes('<svg '));
  assert.ok(arHtml.includes('80%'));

  const enHtml = buildReportHtml({ lab, lang: 'en', scorePct: 100 });
  assert.ok(enHtml.includes('dir="ltr"'));
  assert.ok(enHtml.includes('Ohm'));
});
