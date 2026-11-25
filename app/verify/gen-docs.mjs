/**
 * @fileoverview Generates `docs/ACCURACY.md` strictly from `app/verify/results.json`.
 * Never hardcodes or invents numbers.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RESULTS_PATH = path.join(__dirname, 'results.json');
const DOCS_PATH = path.resolve(__dirname, '../../docs/ACCURACY.md');

function fmtNum(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e4 || abs < 1e-3) return val.toExponential(4);
  return Number(val.toPrecision(5)).toString();
}

function fmtTol(tol) {
  if (!tol) return '—';
  const parts = [];
  if (tol.relPct !== undefined) parts.push(`±${tol.relPct}%`);
  if (tol.abs !== undefined) parts.push(`±${fmtNum(tol.abs)}`);
  return parts.join(' + ') || '—';
}

export function generateAccuracyMarkdown(results) {
  const s = results.summary;
  const lines = [];
  lines.push('# BARQ | بَرْق — Analytic Verification & Accuracy Report');
  lines.push('');
  lines.push('> Auto-generated from [`app/verify/results.json`](../app/verify/results.json) by [`app/verify/run.mjs`](../app/verify/run.mjs).');
  lines.push('> No hand-edited numbers. Unready modules are reported honestly as `skipped`.');
  lines.push('');
  lines.push(`- **Generated:** \`${results.generatedAt}\``);
  lines.push(`- **Node:** \`${results.nodeVersion}\` (${results.platform})`);
  lines.push(`- **Total Suite Runtime:** \`${results.durationMs.toFixed(2)} ms\``);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('|---|---|');
  lines.push(`| Total Cases | ${s.total} |`);
  lines.push(`| Exact Closed-Form Cases | ${s.exactTotal ?? s.total} |`);
  lines.push(`| First-Order Engineering Approximations | ${s.approxTotal ?? 0} |`);
  lines.push(`| Passed | ${s.passed} |`);
  lines.push(`| Failed | ${s.failed} |`);
  lines.push(`| Skipped (awaiting upstream modules) | ${s.skipped} |`);
  lines.push(`| Worst Relative Error (exact closed-form cases) | ${s.maxRelErrorPct !== null ? s.maxRelErrorPct.toFixed(4) + '%' : '—'} |`);
  lines.push(`| Median Relative Error (exact closed-form cases) | ${s.medianRelErrorPct !== null ? s.medianRelErrorPct.toFixed(4) + '%' : '—'} |`);
  lines.push('');
  lines.push('## Module Readiness');
  lines.push('');
  lines.push('| Module | Entry File | Status | Modified |');
  lines.push('|---|---|---|---|');
  for (const [id, info] of Object.entries(results.modules)) {
    const status = info.ready ? 'READY' : `NOT READY (${info.reason || 'missing'})`;
    lines.push(`| ${id} | \`${info.path}\` | ${status} | ${info.mtime || '—'} |`);
  }
  lines.push('');

  const formatRow = (c) => {
    const errStr = c.relErrorPct !== null && c.relErrorPct !== undefined
      ? `${c.relErrorPct.toFixed(4)}%`
      : (c.absError !== null && c.absError !== undefined ? fmtNum(c.absError) : '—');
    const unit = c.unit ? ` ${c.unit}` : '';
    const expStr = c.expected !== null && c.expected !== undefined ? `${fmtNum(c.expected)}${unit}` : '—';
    const gotStr = c.got !== null && c.got !== undefined ? `${fmtNum(c.got)}${unit}` : '—';
    const statusStr = c.status === 'pass'
      ? 'PASS'
      : c.status === 'fail'
        ? `FAIL${c.reason ? `: ${c.reason}` : ''}`
        : `SKIPPED (${c.reason || 'unready'})`;
    return `| \`${c.id}\` | ${c.category} | ${c.title.en} | \`${c.metric}\` | ${expStr} | ${gotStr} | ${errStr} | ${fmtTol(c.tolerance)} | ${c.timingMs.toFixed(2)} | ${statusStr} |`;
  };

  const exactList = results.cases.filter((c) => c.reference !== 'approximation');
  const approxList = results.cases.filter((c) => c.reference === 'approximation');

  lines.push('## Exact Closed-Form Validation Cases');
  lines.push('');
  lines.push('| ID | Category | Case | Metric | Expected | Got | Rel Error | Tolerance | Time (ms) | Status |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const c of exactList) {
    lines.push(formatRow(c));
  }
  lines.push('');

  if (approxList.length) {
    lines.push('## First-Order Engineering Approximations');
    lines.push('');
    lines.push('> These benchmarks compare full nonlinear simulation against textbook first-order approximations and are excluded from the exact closed-form worst/median error summary.');
    lines.push('');
    lines.push('| ID | Category | Case | Metric | Approx Expected | Got | Diff | Tolerance | Time (ms) | Status |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const c of approxList) {
      lines.push(formatRow(c));
    }
    lines.push('');
    for (const c of approxList) {
      if (c.referenceNote?.en) {
        lines.push(`- **\`${c.id}\`**: ${c.referenceNote.en}`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function writeAccuracyDocs(results) {
  const data = results || JSON.parse(fs.readFileSync(RESULTS_PATH, 'utf8'));
  fs.mkdirSync(path.dirname(DOCS_PATH), { recursive: true });
  fs.writeFileSync(DOCS_PATH, generateAccuracyMarkdown(data), 'utf8');
  return DOCS_PATH;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = writeAccuracyDocs();
  console.log(`Generated ${out}`);
}
