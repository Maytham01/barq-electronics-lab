/**
 * @fileoverview BARQ Analytic Verification Runner (A10).
 * Executes all analytic validation cases through the real BARQ modules
 * (A05 compile -> A02/A03/A04 engines) and writes `app/verify/results.json`
 * plus `docs/ACCURACY.md`.
 *
 * Never invents or hand-edits numbers; cases whose required modules are not
 * yet implemented are marked `skipped` with an explicit reason.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { allCases } from './cases/index.mjs';
import { writeAccuracyDocs } from './gen-docs.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const RESULTS_PATH = path.join(__dirname, 'results.json');

async function probeModule(relPath, checkFn) {
  const fullPath = path.join(APP_DIR, relPath);
  const displayPath = `app/${relPath}`;
  if (!fs.existsSync(fullPath)) {
    return { ready: false, path: displayPath, reason: 'file not created yet', mod: null, mtime: null, sizeBytes: 0 };
  }
  const stat = fs.statSync(fullPath);
  const baseInfo = {
    path: displayPath,
    mtime: stat.mtime.toISOString(),
    sizeBytes: stat.size,
  };
  try {
    // Cache-busting only if needed during long-running tests? Keep pure file URL for determinism.
    const mod = await import(pathToFileURL(fullPath).href);
    const problem = checkFn(mod);
    if (problem) {
      return { ready: false, ...baseInfo, reason: problem, mod };
    }
    return { ready: true, ...baseInfo, reason: null, mod };
  } catch (err) {
    return { ready: false, ...baseInfo, reason: `import error: ${err.message}`, mod: null };
  }
}

export async function loadEnvironment() {
  const [catProbe, connProbe, compProbe, anaProbe, devProbe, digProbe, rtProbe] = await Promise.all([
    probeModule('catalog/catalog.js', (m) => (typeof m.part === 'function' ? null : 'missing part()')),
    probeModule('model/connectivity.js', (m) => (typeof m.connectivity === 'function' ? null : 'missing connectivity()')),
    probeModule('model/compile.js', (m) => (typeof m.compile === 'function' ? null : 'missing compile()')),
    probeModule('engine/analog/index.js', (m) => (typeof m.createCircuit === 'function' ? null : 'missing createCircuit()')),
    probeModule('engine/devices/index.js', (m) => (m.devices && m.devices.R ? null : 'missing devices.R')),
    probeModule('engine/digital/index.js', (m) => (typeof m.createDigital === 'function' && m.parts ? null : 'missing createDigital/parts')),
    probeModule('runtime/scheduler.js', (m) => (m ? null : 'empty')),
  ]);

  const a05Ready = catProbe.ready && connProbe.ready && compProbe.ready;
  const a05Reasons = [
    !catProbe.ready ? `catalog (${catProbe.reason})` : null,
    !connProbe.ready ? `connectivity (${connProbe.reason})` : null,
    !compProbe.ready ? `compile (${compProbe.reason})` : null,
  ].filter(Boolean);

  const modules = {
    A05_catalog: { ready: catProbe.ready, path: catProbe.path, mtime: catProbe.mtime, sizeBytes: catProbe.sizeBytes, reason: catProbe.reason },
    A05_connectivity: { ready: connProbe.ready, path: connProbe.path, mtime: connProbe.mtime, sizeBytes: connProbe.sizeBytes, reason: connProbe.reason },
    A05_compile: { ready: compProbe.ready, path: compProbe.path, mtime: compProbe.mtime, sizeBytes: compProbe.sizeBytes, reason: compProbe.reason },
    A02_analog: { ready: anaProbe.ready, path: anaProbe.path, mtime: anaProbe.mtime, sizeBytes: anaProbe.sizeBytes, reason: anaProbe.reason },
    A03_devices: { ready: devProbe.ready, path: devProbe.path, mtime: devProbe.mtime, sizeBytes: devProbe.sizeBytes, reason: devProbe.reason },
    A04_digital: { ready: digProbe.ready, path: digProbe.path, mtime: digProbe.mtime, sizeBytes: digProbe.sizeBytes, reason: digProbe.reason },
    A12_runtime: { ready: rtProbe.ready, path: rtProbe.path, mtime: rtProbe.mtime, sizeBytes: rtProbe.sizeBytes, reason: rtProbe.reason },
  };

  const readiness = {
    A05: a05Ready ? null : `A05 [${a05Reasons.join(', ')}]`,
    A02: anaProbe.ready ? null : `A02 [${anaProbe.reason}]`,
    A03: devProbe.ready ? null : `A03 [${devProbe.reason}]`,
    A04: digProbe.ready ? null : `A04 [${digProbe.reason}]`,
    A12: rtProbe.ready ? null : `A12 [${rtProbe.reason}]`,
  };

  const env = {
    catalog: catProbe.mod,
    connectivity: connProbe.mod?.connectivity,
    compile: compProbe.mod?.compile,
    analog: anaProbe.mod,
    devices: devProbe.mod,
    digital: digProbe.mod,
    runtime: rtProbe.mod,
  };

  return { modules, readiness, env };
}

function median(arr) {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 0 ? 0.5 * (sorted[mid - 1] + sorted[mid]) : sorted[mid];
}

function sanitizeNumber(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return v;
}

function sanitizeCurve(curve) {
  if (!curve) return undefined;
  return {
    ...curve,
    x: curve.x.map(sanitizeNumber),
    expected: curve.expected.map(sanitizeNumber),
    got: curve.got.map(sanitizeNumber),
    ...(curve.expected2 ? { expected2: curve.expected2.map(sanitizeNumber) } : {}),
    ...(curve.got2 ? { got2: curve.got2.map(sanitizeNumber) } : {}),
  };
}

export async function runVerificationSuite({ writeFiles = true } = {}) {
  const suiteStart = performance.now();
  const { modules, readiness, env } = await loadEnvironment();

  const resultsList = [];
  for (const c of allCases) {
    const missing = (c.requiredModules || [])
      .map((m) => readiness[m])
      .filter(Boolean);
    const missingDevs = (c.requiredDevices || [])
      .filter((d) => !env.devices?.devices?.[d]);
    if (missingDevs.length > 0 && !readiness.A03) {
      missing.push(`A03 devices [${missingDevs.join(', ')}] not implemented yet`);
    }

    if (missing.length > 0) {
      resultsList.push({
        id: c.id,
        category: c.category,
        reference: c.reference || 'exact',
        ...(c.referenceNote ? { referenceNote: c.referenceNote } : {}),
        title: c.title,
        description: c.description,
        formula: c.formula,
        metric: c.metric,
        unit: c.unit,
        tolerance: c.tolerance,
        requiredModules: c.requiredModules,
        status: 'skipped',
        reason: `Waiting for ${missing.join('; ')}`,
        expected: null,
        got: null,
        absError: null,
        relErrorPct: null,
        timingMs: 0,
      });
      continue;
    }

    const t0 = performance.now();
    try {
      const outcome = await c.run(env);
      const timingMs = performance.now() - t0;
      resultsList.push({
        id: c.id,
        category: c.category,
        reference: c.reference || 'exact',
        ...(c.referenceNote ? { referenceNote: c.referenceNote } : {}),
        title: c.title,
        description: c.description,
        formula: c.formula,
        metric: c.metric,
        unit: c.unit,
        tolerance: c.tolerance,
        requiredModules: c.requiredModules,
        status: outcome.pass ? 'pass' : 'fail',
        reason: outcome.pass ? null : (outcome.detail || 'tolerance exceeded'),
        expected: sanitizeNumber(outcome.expected),
        got: sanitizeNumber(outcome.got),
        absError: sanitizeNumber(outcome.absError),
        relErrorPct: sanitizeNumber(outcome.relErrorPct),
        timingMs: Number(timingMs.toFixed(3)),
        ...(outcome.points ? {
          points: outcome.points.map((p) => ({
            ...p,
            expected: sanitizeNumber(p.expected),
            got: sanitizeNumber(p.got),
            absError: sanitizeNumber(p.absError),
            relErrorPct: sanitizeNumber(p.relErrorPct),
          })),
        } : {}),
        ...(outcome.curve ? { curve: sanitizeCurve(outcome.curve) } : {}),
      });
    } catch (err) {
      const timingMs = performance.now() - t0;
      resultsList.push({
        id: c.id,
        category: c.category,
        reference: c.reference || 'exact',
        ...(c.referenceNote ? { referenceNote: c.referenceNote } : {}),
        title: c.title,
        description: c.description,
        formula: c.formula,
        metric: c.metric,
        unit: c.unit,
        tolerance: c.tolerance,
        requiredModules: c.requiredModules,
        status: 'fail',
        reason: err?.message || String(err),
        expected: null,
        got: null,
        absError: null,
        relErrorPct: null,
        timingMs: Number(timingMs.toFixed(3)),
      });
    }
  }

  const passed = resultsList.filter((r) => r.status === 'pass').length;
  const failed = resultsList.filter((r) => r.status === 'fail').length;
  const skipped = resultsList.filter((r) => r.status === 'skipped').length;
  const exactCases = resultsList.filter((r) => r.reference !== 'approximation');
  const approxCases = resultsList.filter((r) => r.reference === 'approximation');
  const exactExecutedErrors = exactCases
    .filter((r) => r.status !== 'skipped' && r.relErrorPct !== null)
    .map((r) => r.relErrorPct);
  const allExecutedErrors = resultsList
    .filter((r) => r.status !== 'skipped' && r.relErrorPct !== null)
    .map((r) => r.relErrorPct);

  const summary = {
    total: resultsList.length,
    exactTotal: exactCases.length,
    approxTotal: approxCases.length,
    passed,
    failed,
    skipped,
    executed: passed + failed,
    passRateOfExecutedPct: passed + failed > 0 ? Number(((passed / (passed + failed)) * 100).toFixed(2)) : null,
    maxRelErrorPct: exactExecutedErrors.length ? Number(Math.max(...exactExecutedErrors).toFixed(6)) : null,
    medianRelErrorPct: exactExecutedErrors.length ? Number(median(exactExecutedErrors).toFixed(6)) : null,
    allCasesMaxRelErrorPct: allExecutedErrors.length ? Number(Math.max(...allExecutedErrors).toFixed(6)) : null,
    allCasesMedianRelErrorPct: allExecutedErrors.length ? Number(median(allExecutedErrors).toFixed(6)) : null,
  };

  const payload = {
    schema: 'barq-verify-results-v1',
    generatedAt: new Date().toISOString(),
    nodeVersion: process.version,
    platform: process.platform,
    durationMs: Number((performance.now() - suiteStart).toFixed(2)),
    modules,
    summary,
    cases: resultsList,
  };

  if (writeFiles) {
    fs.writeFileSync(RESULTS_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    writeAccuracyDocs(payload);
  }

  return payload;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const strict = process.argv.includes('--strict');
  const results = await runVerificationSuite({ writeFiles: true });
  const s = results.summary;
  console.log(`BARQ Verify: ${s.passed} passed, ${s.failed} failed, ${s.skipped} skipped (${s.total} total) in ${results.durationMs} ms`);
  for (const c of results.cases) {
    const tag = c.status === 'pass' ? 'PASS' : c.status === 'fail' ? 'FAIL' : 'SKIP';
    const extra = c.status === 'skipped'
      ? c.reason
      : c.status === 'fail'
        ? `${c.reason} (exp=${c.expected}, got=${c.got})`
        : `err=${c.relErrorPct !== null ? c.relErrorPct.toFixed(4) + '%' : c.absError}`;
    console.log(`  [${tag}] ${c.id.padEnd(28)} ${extra}`);
  }
  if (s.failed > 0 || (strict && s.skipped > 0)) {
    process.exitCode = 1;
  }
}
