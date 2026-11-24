// shot-service.mjs — BARQ visual verification service (Windows side; started detached by launch-svc.ps1).
// 1) Static server for the repo root on http://localhost:8990/ (no-cache, correct MIME types).
// 2) Queue worker: .orchestra/shots/queue/<name>.json → .orchestra/shots/out/<name>.png + <name>.json
//    job: { url, w=1600, h=1000, wait=4000, scale=1, eval?, clicks?:[[x,y]...], keys?:[...], colorScheme?:'dark'|'light' }
//    Processed jobs are moved to queue/done/. One persistent headless Edge, a fresh tab per job.
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const Q = path.join(ROOT, '.orchestra', 'shots', 'queue');
const OUT = path.join(ROOT, '.orchestra', 'shots', 'out');
const DONE = path.join(Q, 'done');
const LOG = path.join(ROOT, '.orchestra', 'svc', 'shot-service.log');
const PORT = 8990;
for (const d of [Q, OUT, DONE]) fs.mkdirSync(d, { recursive: true });
const log = (...a) => fs.appendFileSync(LOG, new Date().toISOString() + ' ' + a.join(' ') + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- static server ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json', '.barq': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json' };
http.createServer((req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = path.normalize(path.join(ROOT, p));
    if (!f.startsWith(ROOT) || f.includes(`${path.sep}.orchestra${path.sep}prompts`)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
      if (!p.endsWith('/')) { res.writeHead(301, { Location: p + '/' }); return res.end(); }
      f = path.join(f, 'index.html');
    }
    if (!fs.existsSync(f)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('404 ' + p); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    fs.createReadStream(f).pipe(res);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
}).listen(PORT, '0.0.0.0', () => log('static server on', PORT, 'root', ROOT));

// ---------- headless Edge ----------
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
let browser = null; // { proc, port }
async function ensureBrowser() {
  if (browser) {
    try { await (await fetch(`http://127.0.0.1:${browser.port}/json/version`)).json(); return browser; } catch { try { browser.proc.kill(); } catch {} browser = null; }
  }
  const port = 9600 + Math.floor(Math.random() * 300);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'barq-shot-'));
  const proc = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist',
    '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await sleep(250); try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); browser = { proc, port }; log('edge up', port); return browser; } catch {} }
  try { proc.kill(); } catch {}
  throw new Error('edge did not start');
}
function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl); let id = 0; const pending = new Map(); const handlers = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) handlers.forEach((h) => h(m)); });
  const ready = new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  return { ready, send, on: (h) => handlers.push(h), close: () => ws.close() };
}
async function runJob(name, job) {
  const b = await ensureBrowser();
  const w = +(job.w || 1600), h = +(job.h || 1000), wait = Math.min(+(job.wait ?? 4000), 20000), scale = +(job.scale || 1);
  let url = String(job.url || '/app/');
  if (url.startsWith('/')) url = `http://localhost:${PORT}${url}`;
  if (!/^http:\/\/(localhost|127\.0\.0\.1):8990\//.test(url)) throw new Error('only http://localhost:8990/ URLs are allowed');
  const t = await (await fetch(`http://127.0.0.1:${b.port}/json/new?about:blank`, { method: 'PUT' })).json();
  const c = cdp(t.webSocketDebuggerUrl); await c.ready;
  const consoleMsgs = [], errors = [];
  c.on((m) => {
    if (m.method === 'Runtime.consoleAPICalled') consoleMsgs.push(`[${m.params.type}] ` + m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ').slice(0, 500));
    if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errors.push(`${d.exception?.description || d.text} @ ${d.url || ''}:${d.lineNumber}`.slice(0, 1500)); }
    if (m.method === 'Log.entryAdded' && (m.params.entry.level === 'error' || m.params.entry.level === 'warning')) consoleMsgs.push(`[log:${m.params.entry.level}] ${m.params.entry.text} ${m.params.entry.url || ''}`.slice(0, 500));
  });
  try {
    await c.send('Runtime.enable'); await c.send('Log.enable'); await c.send('Page.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: w < 600 });
    if (job.colorScheme) await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: job.colorScheme }] });
    await c.send('Page.navigate', { url });
    await sleep(wait);
    for (const [x, y] of job.clicks || []) {
      for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await sleep(400);
    }
    for (const k of job.keys || []) {
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k.length === 1 ? k : undefined });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k }); await sleep(300);
    }
    if ((job.clicks || []).length || (job.keys || []).length) await sleep(Math.min(+(job.after ?? 1500), 10000));
    let evalResult = null;
    if (job.eval) {
      const r = await c.send('Runtime.evaluate', { expression: String(job.eval), awaitPromise: true, returnByValue: true, timeout: 10000 });
      evalResult = r.result?.exceptionDetails ? { error: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text } : r.result?.result?.value ?? null;
    }
    const shot = await c.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(shot.result.data, 'base64'));
    fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify({ ok: true, url, at: new Date().toISOString(), console: consoleMsgs.slice(0, 200), errors: errors.slice(0, 100), eval: evalResult }, null, 2));
  } finally {
    c.close();
    try { await fetch(`http://127.0.0.1:${b.port}/json/close/${t.id}`); } catch {}
  }
}

async function loop() {
  for (;;) {
    let files = [];
    try { files = fs.readdirSync(Q).filter((f) => f.endsWith('.json')).map((f) => ({ f, t: fs.statSync(path.join(Q, f)).mtimeMs })).sort((a, b) => a.t - b.t).map((x) => x.f); } catch {}
    for (const f of files) {
      const name = f.replace(/\.json$/, '').replace(/[^\w.\-]/g, '_');
      const src = path.join(Q, f);
      let job;
      try { await sleep(150); job = JSON.parse(fs.readFileSync(src, 'utf8')); } catch (e) { job = null; }
      try { fs.renameSync(src, path.join(DONE, `${name}.${Date.now()}.json`)); } catch {}
      const t0 = Date.now();
      try {
        if (!job) throw new Error('job is not valid JSON');
        await Promise.race([runJob(name, job), sleep(45000).then(() => { throw new Error('job timeout 45 s'); })]);
        log('ok', name, Date.now() - t0, 'ms');
      } catch (e) {
        log('fail', name, e.message);
        fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify({ ok: false, error: String(e.message || e), at: new Date().toISOString() }, null, 2));
        if (/edge|WebSocket|timeout/i.test(String(e.message))) { try { browser?.proc.kill(); } catch {} browser = null; }
      }
    }
    await sleep(700);
  }
}
loop();
