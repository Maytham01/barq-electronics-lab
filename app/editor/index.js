/**
 * BARQ | بَرْق — Schematic Canvas & Editor Controller (`app/editor/index.js`).
 * Named export `mount(el, app) -> editorApi` per CONTRACT §7 (no default export).
 *
 * Implements:
 * - HiDPI Canvas2D sky rendering (`#barq-ink`), grid of stars, astrolabe rings
 * - Full CONTRACT §7 editor API: hitTest, worldToScreen, screenToWorld,
 *   highlight, select, fit, wireGeometry, pinWorld
 * - Smooth pan & zoom-at-cursor with inertia
 * - Select / marquee / move with live orthogonal wire rubber-banding & connect-on-drop
 * - Smart orthogonal wire auto-routing, segment drag, auto-junctions, net hover glow
 * - Clipboard JSON copy/paste (with cross-tab fallback) & undo/redo via app.history
 * - Live interactive parts while running (`SW`, `PB`, `SPDT`, `POT`, `LOGICIN`)
 * - Full keyboard navigation & ARIA live bilingual announcements
 */

import {
  CELL_PX,
  MAX_ZOOM,
  MIN_ZOOM,
  allPinsWorld,
  buildObstacles,
  clamp,
  dragWireSegmentPoints,
  fitDocumentView,
  hitTestDoc,
  pinOutwardDir,
  pinWorldFromDef,
  routeOrthogonalWire,
  screenToWorld,
  selectInMarquee,
  snapScalar,
  snapToGrid,
  worldToScreen,
} from './geometry.js';
import { getCatalog, getConnectivity, getDocApi, formatEng } from './adapter.js';
import { initEditorI18n } from './strings.js';
import {
  buildAddWireOp,
  buildDeleteOps,
  buildMirrorOps,
  buildMoveOps,
  buildPasteOps,
  buildPlacePartOps,
  buildRotateOps,
  parseClipboard,
  serializeClipboard,
} from './ops.js';
import { renderSkyScene } from './render.js';
import { mount as mountPalette } from './palette.js';
import { mount as mountInspector } from './inspector.js';

const CLIPBOARD_STORAGE_KEY = 'barq.clipboard.v1';

function ensureStylesheet(onLoad) {
  if (typeof document === 'undefined') return;
  const href = new URL('./editor.css', import.meta.url).href;
  const existing = [...document.querySelectorAll('link[rel="stylesheet"]')].find((l) => l.href === href);
  if (!existing) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    if (onLoad) link.addEventListener('load', onLoad, { once: true });
    document.head.appendChild(link);
  }
}

export function mount(el, app = {}) {
  if (!el) throw new Error('editor.mount(el, app): target element is required');
  let onStylesheetLoaded = null;
  ensureStylesheet(() => onStylesheetLoaded?.());

  const catalog = getCatalog(app);
  const docApi = getDocApi(app);
  const i18n = initEditorI18n(app);
  const store = app.store;
  const bus = app.bus;

  // Build canvas & accessible host inside `el` without touching outside DOM
  const isCanvasEl = el.tagName === 'CANVAS';
  const host = isCanvasEl ? (el.parentElement || el) : el;
  if (!isCanvasEl) el.classList.add('barq-ink-host');

  const canvas = isCanvasEl ? el : document.createElement('canvas');
  canvas.className = 'barq-ink-canvas';
  // Ensure full stage fill immediately even before external editor.css finishes loading
  if (!isCanvasEl) {
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
  }
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', i18n.t('canvas.ariaLabel'));

  const liveRegion = document.createElement('div');
  liveRegion.className = 'barq-sr-only';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');

  const liveTip = document.createElement('div');
  liveTip.className = 'barq-live-tip';

  // Subtle bottom HUD bar (tool hint, coords, zoom)
  const hud = document.createElement('div');
  hud.className = 'barq-canvas-hud';
  const hudHint = document.createElement('div');
  hudHint.className = 'barq-hud-pill';
  const hudRight = document.createElement('div');
  hudRight.className = 'barq-hud-pill';
  const coordsEl = document.createElement('span');
  coordsEl.className = 'barq-hud-mono';
  coordsEl.textContent = '0, 0';
  const zoomOutBtn = document.createElement('button');
  zoomOutBtn.type = 'button';
  zoomOutBtn.className = 'barq-hud-btn';
  zoomOutBtn.textContent = '−';
  const zoomLbl = document.createElement('button');
  zoomLbl.type = 'button';
  zoomLbl.className = 'barq-hud-btn';
  zoomLbl.textContent = '100%';
  const zoomInBtn = document.createElement('button');
  zoomInBtn.type = 'button';
  zoomInBtn.className = 'barq-hud-btn';
  zoomInBtn.textContent = '+';
  hudRight.append(coordsEl, zoomOutBtn, zoomLbl, zoomInBtn);
  hud.append(hudHint, hudRight);

  if (!isCanvasEl) {
    el.replaceChildren(canvas, liveRegion, liveTip, hud);
  } else {
    host.append(liveRegion);
  }

  // Runtime & view state
  let view = { x: -24, y: -14, zoom: 1, ...(store?.get?.('view') || {}) };
  let width = 800;
  let height = 600;
  let dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;

  let cachedDoc = null;
  let cachedConn = { nets: [], pinNet: {}, wireNet: {} };
  let latestFrame = app.session?.frame || null;
  let currentTopology = app.session?.topology || null;

  // Live param override map during simulation (prevents doc:changed recompile jitter)
  const liveOverrides = new Map(); // partId -> { key: value }

  // Interaction state
  let selectionSet = new Set(store?.get?.('selection') || []);
  let hoveredHit = null;
  let hoveredNet = null;
  let highlightState = null; // { ids: Set, style, until }
  let dragMoveState = null;
  let dragWireSegState = null;
  let wireDraft = null; // { anchors: [[x,y], ...], preferredBend: 'auto'|'hv'|'vh', previewPoints }
  let placeGhost = null; // { type, def, x, y, rot, mirror }
  let marqueeState = null;
  let panState = null;
  let interactiveDrag = null; // { kind: 'pb'|'pot', partId, startX, startVal }
  let interactiveActiveId = null;
  let kbdCursor = { x: 0, y: 0, visible: false };
  let spacePanDown = false;
  let lastPointerWorld = [0, 0];
  let pasteStreak = 0;
  let userAdjustedView = false;
  let pendingAutoFit = false;
  let lastFitOpts = {};
  let fitSettleDeadline = 0;

  // Pan/zoom inertia state
  let inertia = null; // { vx, vy, zoomTarget, anchorSx, anchorSy }
  let rafId = 0;
  let dirty = true;

  function reducedMotion() {
    return typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  function currentDoc() {
    return app.history?.doc ?? { format: 'barq', version: 1, parts: [], wires: [], probes: [] };
  }

  function getConnectivityInfo() {
    const doc = currentDoc();
    if (doc !== cachedDoc) {
      cachedDoc = doc;
      cachedConn = getConnectivity(doc, app);
    }
    return cachedConn;
  }

  function getEffectivePart(part) {
    const ov = liveOverrides.get(part.id);
    if (!ov) return part;
    return { ...part, params: { ...part.params, ...ov } };
  }

  function announce(key, vars) {
    const msg = i18n.t(key, vars);
    liveRegion.textContent = '';
    requestAnimationFrame(() => {
      liveRegion.textContent = msg;
    });
  }

  function showLiveTip(text) {
    liveTip.textContent = text;
    liveTip.classList.add('is-visible');
  }

  function hideLiveTip() {
    liveTip.classList.remove('is-visible');
  }

  function setView(nextView, { emit = true, fromUser = true } = {}) {
    if (fromUser) {
      userAdjustedView = true;
      pendingAutoFit = false;
    }
    const clampedZoom = clamp(nextView.zoom, MIN_ZOOM, MAX_ZOOM);
    view = { x: nextView.x, y: nextView.y, zoom: clampedZoom };
    if (store?.set) store.set('view', view);
    if (emit) bus?.emit?.('view:changed', view);
    zoomLbl.textContent = `${Math.round(view.zoom * 100)}%`;
    scheduleDraw();
  }

  function select(ids = []) {
    const list = [...new Set(Array.isArray(ids) ? ids : [])];
    selectionSet = new Set(list);
    if (store?.set) store.set('selection', list);
    bus?.emit?.('selection:changed', { ids: list });
    scheduleDraw();
  }

  function applyHistoryOp(op) {
    if (!op) return;
    if (app.history?.apply) {
      app.history.apply(op);
    }
    cachedDoc = null;
    scheduleDraw();
  }

  // ── Canvas sizing & Render Loop ─────────────────────────────────────────────────────────────
  function updateCanvasSize() {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.max(1, Math.round(rect.width));
    const nextH = Math.max(1, Math.round(rect.height));
    const nextDpr = typeof window !== 'undefined' ? Math.min(3, window.devicePixelRatio || 1) : 1;
    if (nextW !== width || nextH !== height || nextDpr !== dpr ||
        canvas.width !== Math.round(nextW * nextDpr) || canvas.height !== Math.round(nextH * nextDpr)) {
      width = nextW;
      height = nextH;
      dpr = nextDpr;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      dirty = true;
    }
  }

  function needsContinuousAnimation(now) {
    if (inertia) return true;
    if (highlightState && now < highlightState.until) return true;
    if (selectionSet.size > 0 && !reducedMotion()) {
      const doc = currentDoc();
      const hasSelectedPart = (doc.parts ?? []).some((p) => selectionSet.has(p.id));
      if (hasSelectedPart) return true;
    }
    return false;
  }

  function drawFrame(now = performance.now()) {
    rafId = 0;
    updateCanvasSize();

    // Advance zoom/pan inertia
    if (inertia) {
      if (inertia.zoomTarget != null) {
        const dz = inertia.zoomTarget - view.zoom;
        if (Math.abs(dz) < 0.002 || reducedMotion()) {
          zoomAtScreenPoint(inertia.zoomTarget, inertia.anchorSx, inertia.anchorSy);
          inertia.zoomTarget = null;
        } else {
          zoomAtScreenPoint(view.zoom + dz * 0.28, inertia.anchorSx, inertia.anchorSy);
        }
      }
      if (Math.abs(inertia.vx) > 0.01 || Math.abs(inertia.vy) > 0.01) {
        setView({
          x: view.x - inertia.vx / (view.zoom * CELL_PX),
          y: view.y - inertia.vy / (view.zoom * CELL_PX),
          zoom: view.zoom,
        });
        inertia.vx *= 0.84;
        inertia.vy *= 0.84;
      } else {
        inertia.vx = 0;
        inertia.vy = 0;
      }
      if (!inertia.zoomTarget && inertia.vx === 0 && inertia.vy === 0) {
        inertia = null;
      }
    }

    // Expire highlights
    if (highlightState && highlightState.until !== Infinity && now >= highlightState.until) {
      highlightState = null;
    }

    const ctx = canvas.getContext('2d');
    renderSkyScene(ctx, {
      width,
      height,
      dpr,
      view,
      doc: currentDoc(),
      catalog,
      connectivity: getConnectivityInfo(),
      standard: store?.get?.('symbols') || 'iec',
      theme: store?.get?.('theme') || 'night',
      simStatus: store?.get?.('sim')?.status || 'idle',
      hasFlow: Boolean(app.flow),
      latestFrame,
      topology: currentTopology,
      selectionSet,
      hoveredHit,
      hoveredNet,
      highlightState,
      dragMoveState,
      dragWireSegState,
      wireDraft,
      placeGhost,
      marqueeState,
      kbdCursor,
      interactiveActiveId,
      nowMs: now,
      reducedMotion: reducedMotion(),
      i18n,
      getEffectivePart,
    });

    dirty = false;
    if (needsContinuousAnimation(now)) {
      rafId = requestAnimationFrame(drawFrame);
    }
  }

  function scheduleDraw() {
    dirty = true;
    if (!rafId && typeof requestAnimationFrame !== 'undefined') {
      rafId = requestAnimationFrame(drawFrame);
    }
  }

  function zoomAtScreenPoint(nextZoom, sx, sy) {
    const clamped = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    const [wx, wy] = screenToWorld([sx, sy], view);
    const scale = clamped * CELL_PX;
    setView({
      x: wx - sx / scale,
      y: wy - sy / scale,
      zoom: clamped,
    });
  }

  // ── Tool synchronization & HUD ──────────────────────────────────────────────────────────────
  function updateToolHud() {
    const tool = store?.get?.('tool') || 'select';
    if (tool.startsWith('place:')) {
      const type = tool.slice(6);
      const def = catalog.part?.(type);
      if (def) {
        if (!placeGhost || placeGhost.type !== type) {
          const [sx, sy] = snapToGrid(lastPointerWorld[0], lastPointerWorld[1]);
          placeGhost = { type, def, x: sx, y: sy, rot: 0, mirror: false };
        }
        canvas.style.cursor = 'crosshair';
        hudHint.textContent = i18n.t('canvas.placeHint');
      }
      wireDraft = null;
    } else if (tool === 'wire') {
      placeGhost = null;
      canvas.style.cursor = 'crosshair';
      hudHint.textContent = i18n.t('canvas.wireHint');
    } else if (tool === 'pan') {
      placeGhost = null;
      wireDraft = null;
      canvas.style.cursor = panState ? 'grabbing' : 'grab';
      hudHint.textContent = i18n.t('tool.pan');
    } else {
      placeGhost = null;
      wireDraft = null;
      canvas.style.cursor = panState ? 'grabbing' : 'default';
      hudHint.textContent = `${i18n.t('tool.select')} · R/X/W/F`;
    }
    scheduleDraw();
  }

  // ── Pointer Helpers ─────────────────────────────────────────────────────────────────────────
  function eventStagePos(e) {
    const rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  function updateWirePreview(wx, wy) {
    if (!wireDraft || wireDraft.anchors.length === 0) return;
    const doc = currentDoc();
    const lastAnchor = wireDraft.anchors[wireDraft.anchors.length - 1];
    let target = snapToGrid(wx, wy);

    // Snap target cleanly if hovering a pin
    const hit = hitTestDoc(doc, catalog, getConnectivityInfo(), ...worldToScreen([wx, wy], view), view);
    let endDir = null;
    if (hit.kind === 'pin' && hit.pinPos) {
      target = hit.pinPos;
      const p = (doc.parts ?? []).find((item) => item.id === hit.id);
      endDir = pinOutwardDir(p, catalog.part?.(p?.type), hit.pin);
    }

    const obstacles = buildObstacles(doc, catalog);
    const tail = routeOrthogonalWire(lastAnchor, target, obstacles, {
      preferredBend: wireDraft.preferredBend,
      startDir: wireDraft.startDir,
      endDir,
    });
    wireDraft.previewPoints = [...wireDraft.anchors.slice(0, -1), ...tail];
  }

  function finishWire() {
    if (!wireDraft) return;
    const pts = wireDraft.previewPoints;
    const doc = currentDoc();
    if (pts && pts.length >= 2) {
      const added = buildAddWireOp(doc, catalog, pts);
      if (added) {
        applyHistoryOp(added.op);
        const net = getConnectivityInfo().wireNet?.[added.wireId] || '—';
        announce('announce.wired', { net });
      }
    }
    wireDraft = null;
    scheduleDraw();
  }

  function handleInteractivePartClick(part, def) {
    const isRunning = store?.get?.('sim')?.status === 'running';
    const eff = getEffectivePart(part);
    if (part.type === 'SW') {
      const next = !eff.params?.closed;
      if (isRunning && app.session?.setParam) {
        app.session.setParam(part.id, 'closed', next);
        setLiveParamOverride(part.id, 'closed', next);
      } else {
        applyHistoryOp({ op: 'set', id: part.id, path: 'params.closed', value: next });
      }
      announce('announce.switchToggled', { id: part.id, state: i18n.t(next ? 'announce.on' : 'announce.off') });
      return true;
    }
    if (part.type === 'SPDT') {
      const next = eff.params?.pos === 'b' ? 'a' : 'b';
      if (isRunning && app.session?.setParam) {
        app.session.setParam(part.id, 'pos', next);
        setLiveParamOverride(part.id, 'pos', next);
      } else {
        applyHistoryOp({ op: 'set', id: part.id, path: 'params.pos', value: next });
      }
      return true;
    }
    if (part.type === 'LOGICIN') {
      const next = Number(eff.params?.value) ? 0 : 1;
      if (isRunning && app.session?.setParam) {
        app.session.setParam(part.id, 'value', next);
        setLiveParamOverride(part.id, 'value', next);
      } else {
        applyHistoryOp({ op: 'set', id: part.id, path: 'params.value', value: next });
      }
      return true;
    }
    return false;
  }

  // ── Pointer Events ──────────────────────────────────────────────────────────────────────────
  let pointerStartScreen = null;
  let pendingInteractiveClick = null;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true });
    const [sx, sy] = eventStagePos(e);
    const world = screenToWorld([sx, sy], view);
    lastPointerWorld = world;
    const [gx, gy] = snapToGrid(world[0], world[1]);

    // Cancel inertia immediately on pointer contact
    inertia = null;

    // Middle mouse button OR Space+left OR pan tool -> Pan
    const tool = store?.get?.('tool') || 'select';
    if (e.button === 1 || (e.button === 0 && (spacePanDown || tool === 'pan'))) {
      e.preventDefault();
      panState = {
        pointerId: e.pointerId,
        lastSx: sx,
        lastSy: sy,
        vx: 0,
        vy: 0,
        lastT: performance.now(),
        moved: false,
      };
      canvas.style.cursor = 'grabbing';
      canvas.setPointerCapture?.(e.pointerId);
      return;
    }

    // Right-click cancels active tool or wire draft
    if (e.button === 2) {
      e.preventDefault();
      if (wireDraft) {
        wireDraft = null;
        scheduleDraw();
      } else if (tool !== 'select') {
        store?.set?.('tool', 'select');
      }
      return;
    }

    if (e.button !== 0) return;
    const doc = currentDoc();
    const conn = getConnectivityInfo();
    const hit = hitTestDoc(doc, catalog, conn, sx, sy, view);

    // 1. Place tool
    if (tool.startsWith('place:') && placeGhost) {
      const res = buildPlacePartOps(doc, catalog, placeGhost.type, gx, gy, {
        rot: placeGhost.rot,
        mirror: placeGhost.mirror,
      });
      if (res?.op) {
        applyHistoryOp(res.op);
        select([res.partId]);
        paletteApi?.recordRecent?.(placeGhost.type);
        announce('announce.placed', { name: i18n.pick(placeGhost.def?.name), id: res.partId });
      }
      return;
    }

    // 2. Wire tool
    if (tool === 'wire') {
      let startPt = [gx, gy];
      let startDir = null;
      if (hit.kind === 'pin' && hit.pinPos) {
        startPt = hit.pinPos;
        const p = (doc.parts ?? []).find((item) => item.id === hit.id);
        startDir = pinOutwardDir(p, catalog.part?.(p?.type), hit.pin);
      }

      if (!wireDraft) {
        wireDraft = {
          anchors: [startPt],
          preferredBend: 'auto',
          startDir,
          previewPoints: [startPt],
          dragStartTime: performance.now(),
        };
        canvas.setPointerCapture?.(e.pointerId);
      } else {
        // Complete on pin or existing wire endpoint/segment, or add waypoint
        updateWirePreview(world[0], world[1]);
        if (hit.kind === 'pin' || hit.kind === 'wire') {
          finishWire();
        } else {
          const curPts = wireDraft.previewPoints;
          if (curPts.length >= 2) {
            wireDraft.anchors = curPts;
          }
        }
      }
      scheduleDraw();
      return;
    }

    // 3. Select & Interactive parts tool
    pointerStartScreen = [sx, sy];
    const isRunning = store?.get?.('sim')?.status === 'running';

    if (hit.kind === 'part') {
      const part = (doc.parts ?? []).find((p) => p.id === hit.id);
      const def = catalog.part?.(part?.type);

      // Momentary Push Button (PB) holds closed while pressed during simulation!
      if (part && def?.interactive === 'press' && isRunning && !e.shiftKey) {
        interactiveActiveId = part.id;
        interactiveDrag = { kind: 'pb', partId: part.id };
        if (app.session?.setParam) {
          app.session.setParam(part.id, 'closed', true);
        }
        setLiveParamOverride(part.id, 'closed', true);
        select([part.id]);
        canvas.setPointerCapture?.(e.pointerId);
        showLiveTip(i18n.t('interactive.pressButton'));
        scheduleDraw();
        return;
      }

      // Potentiometer (POT) interactive wiper knob drag while running (unless Shift held to move part)
      if (part && def?.interactive === 'knob' && isRunning && !e.shiftKey) {
        const eff = getEffectivePart(part);
        interactiveActiveId = part.id;
        interactiveDrag = {
          kind: 'pot',
          partId: part.id,
          startX: sx,
          startPos: Number(eff.params?.pos ?? 0.5),
        };
        select([part.id]);
        canvas.setPointerCapture?.(e.pointerId);
        showLiveTip(`${part.id}: ${Math.round(interactiveDrag.startPos * 100)}%`);
        scheduleDraw();
        return;
      }

      if (e.shiftKey) {
        const next = new Set(selectionSet);
        if (next.has(hit.id)) next.delete(hit.id);
        else next.add(hit.id);
        select([...next]);
      } else if (!selectionSet.has(hit.id)) {
        select([hit.id]);
      }

      if (part && def?.interactive === 'toggle') {
        pendingInteractiveClick = { part, def };
      }

      dragMoveState = {
        startWorld: world,
        dx: 0,
        dy: 0,
        started: false,
      };
      canvas.setPointerCapture?.(e.pointerId);
      return;
    }

    if (hit.kind === 'pin') {
      const part = (doc.parts ?? []).find((p) => p.id === hit.id);
      if (e.shiftKey) {
        const next = new Set(selectionSet);
        if (next.has(hit.id)) next.delete(hit.id);
        else next.add(hit.id);
        select([...next]);
      } else {
        select([hit.id]);
      }
      if (part) {
        dragMoveState = { startWorld: world, dx: 0, dy: 0, started: false };
        canvas.setPointerCapture?.(e.pointerId);
      }
      return;
    }

    if (hit.kind === 'wire') {
      if (e.shiftKey) {
        const next = new Set(selectionSet);
        if (next.has(hit.id)) next.delete(hit.id);
        else next.add(hit.id);
        select([...next]);
        return;
      }
      select([hit.id]);
      const wire = (doc.wires ?? []).find((w) => w.id === hit.id);
      if (wire && hit.segIndex !== undefined) {
        dragWireSegState = {
          wireId: wire.id,
          segIndex: hit.segIndex,
          origPoints: wire.points.map(([px, py]) => [px, py]),
          previewPoints: wire.points.map(([px, py]) => [px, py]),
          started: false,
        };
        canvas.setPointerCapture?.(e.pointerId);
      }
      return;
    }

    // Empty sky -> Marquee selection (unless Shift held)
    if (!e.shiftKey) select([]);
    marqueeState = {
      x0: world[0],
      y0: world[1],
      x1: world[0],
      y1: world[1],
      additive: e.shiftKey,
      baseSet: new Set(e.shiftKey ? selectionSet : []),
    };
    canvas.setPointerCapture?.(e.pointerId);
    scheduleDraw();
  });

  canvas.addEventListener('pointermove', (e) => {
    const [sx, sy] = eventStagePos(e);
    const world = screenToWorld([sx, sy], view);
    lastPointerWorld = world;
    const [gx, gy] = snapToGrid(world[0], world[1]);
    coordsEl.textContent = `${gx}, ${gy}`;

    // Active pan
    if (panState) {
      const dx = sx - panState.lastSx;
      const dy = sy - panState.lastSy;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) panState.moved = true;
      const now = performance.now();
      const dt = Math.max(8, now - panState.lastT);
      panState.vx = (dx / dt) * 16;
      panState.vy = (dy / dt) * 16;
      panState.lastSx = sx;
      panState.lastSy = sy;
      panState.lastT = now;
      setView({
        x: view.x - dx / (view.zoom * CELL_PX),
        y: view.y - dy / (view.zoom * CELL_PX),
        zoom: view.zoom,
      });
      return;
    }

    // Active Potentiometer knob drag
    if (interactiveDrag?.kind === 'pot') {
      const dx = sx - interactiveDrag.startX;
      const nextPos = clamp(Math.round((interactiveDrag.startPos + dx / 120) * 100) / 100, 0, 1);
      if (app.session?.setParam) app.session.setParam(interactiveDrag.partId, 'pos', nextPos);
      setLiveParamOverride(interactiveDrag.partId, 'pos', nextPos);
      showLiveTip(`${interactiveDrag.partId}: ${Math.round(nextPos * 100)}%`);
      scheduleDraw();
      return;
    }

    // Active Place ghost tracking
    if (placeGhost) {
      if (placeGhost.x !== gx || placeGhost.y !== gy) {
        placeGhost.x = gx;
        placeGhost.y = gy;
        scheduleDraw();
      }
      return;
    }

    // Active Wire drawing
    if (wireDraft) {
      updateWirePreview(world[0], world[1]);
      scheduleDraw();
      return;
    }

    // Active Part move drag
    if (dragMoveState) {
      if (!dragMoveState.started && pointerStartScreen) {
        if (Math.hypot(sx - pointerStartScreen[0], sy - pointerStartScreen[1]) > 4) {
          dragMoveState.started = true;
          pendingInteractiveClick = null;
        }
      }
      if (dragMoveState.started) {
        const dx = Math.round(world[0] - dragMoveState.startWorld[0]);
        const dy = Math.round(world[1] - dragMoveState.startWorld[1]);
        if (dx !== dragMoveState.dx || dy !== dragMoveState.dy) {
          dragMoveState.dx = dx;
          dragMoveState.dy = dy;
          scheduleDraw();
        }
      }
      return;
    }

    // Active Wire segment drag
    if (dragWireSegState) {
      if (!dragWireSegState.started && pointerStartScreen) {
        if (Math.hypot(sx - pointerStartScreen[0], sy - pointerStartScreen[1]) > 4) {
          dragWireSegState.started = true;
        }
      }
      if (dragWireSegState.started) {
        dragWireSegState.previewPoints = dragWireSegmentPoints(
          dragWireSegState.origPoints,
          dragWireSegState.segIndex,
          world,
        );
        scheduleDraw();
      }
      return;
    }

    // Active Marquee box
    if (marqueeState) {
      marqueeState.x1 = world[0];
      marqueeState.y1 = world[1];
      const inside = selectInMarquee(currentDoc(), catalog, marqueeState.x0, marqueeState.y0, marqueeState.x1, marqueeState.y1);
      const next = new Set(marqueeState.baseSet);
      for (const id of inside) next.add(id);
      selectionSet = next;
      scheduleDraw();
      return;
    }

    // Idle Hover Hit-test & Net Highlight
    const doc = currentDoc();
    const conn = getConnectivityInfo();
    const hit = hitTestDoc(doc, catalog, conn, sx, sy, view);
    const prevNet = hoveredNet;
    const prevKind = hoveredHit?.kind;
    const prevId = hoveredHit?.id;
    const prevPin = hoveredHit?.pin;

    hoveredHit = hit;
    hoveredNet = (hit.kind === 'pin' || hit.kind === 'wire') ? (hit.net || null) : null;

    // Interactive cursor & tip on hover over SW/PB/POT/LOGICIN or over-rating warning
    if (hit.kind === 'part') {
      const p = (doc.parts ?? []).find((item) => item.id === hit.id);
      const def = catalog.part?.(p?.type);
      const faultOver = latestFrame?.display?.[p?.id]?.over;
      if (faultOver) {
        interactiveActiveId = null;
        canvas.style.cursor = def?.interactive ? (def.interactive === 'knob' ? 'ew-resize' : 'pointer') : 'default';
        showLiveTip(i18n.pick(faultOver.msg) || faultOver.code || i18n.t('inspector.overFault'));
      } else if (def?.interactive) {
        interactiveActiveId = p.id;
        canvas.style.cursor = def.interactive === 'knob' ? 'ew-resize' : 'pointer';
        const tipKey = def.interactive === 'knob'
          ? 'interactive.dragPot'
          : def.interactive === 'press'
            ? 'interactive.pressButton'
            : p.type === 'LOGICIN'
              ? 'interactive.toggleLogic'
              : 'interactive.toggleSwitch';
        showLiveTip(i18n.t(tipKey));
      } else {
        interactiveActiveId = null;
        canvas.style.cursor = 'default';
        hideLiveTip();
      }
    } else {
      interactiveActiveId = null;
      const tool = store?.get?.('tool') || 'select';
      canvas.style.cursor = tool === 'pan' ? 'grab' : tool === 'wire' ? 'crosshair' : 'default';
      hideLiveTip();
    }

    if (prevNet !== hoveredNet || prevKind !== hit.kind || prevId !== hit.id || prevPin !== hit.pin) {
      bus?.emit?.('editor:hover', {
        kind: hit.kind,
        id: hit.id,
        pin: hit.pin,
        net: hoveredNet || undefined,
      });
      scheduleDraw();
    } else if (hoveredNet) {
      scheduleDraw();
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    const [sx, sy] = eventStagePos(e);

    if (panState) {
      if (panState.moved && !reducedMotion()) {
        inertia = { vx: panState.vx, vy: panState.vy, zoomTarget: null };
      }
      panState = null;
      updateToolHud();
      return;
    }

    if (interactiveDrag) {
      if (interactiveDrag.kind === 'pb') {
        const isRunning = store?.get?.('sim')?.status === 'running';
        if (isRunning && app.session?.setParam) {
          app.session.setParam(interactiveDrag.partId, 'closed', false);
        }
        clearLiveParamOverride(interactiveDrag.partId, 'closed');
        hideLiveTip();
      }
      interactiveDrag = null;
      scheduleDraw();
      return;
    }

    // Wire drag-release support: if user dragged in Wire tool for > 180ms or > 18px, complete on release
    if (wireDraft && pointerStartScreen) {
      const world = screenToWorld([sx, sy], view);
      const dist = Math.hypot(sx - pointerStartScreen[0], sy - pointerStartScreen[1]);
      if (dist > 22 && performance.now() - wireDraft.dragStartTime > 160) {
        updateWirePreview(world[0], world[1]);
        finishWire();
        return;
      }
    }

    if (dragMoveState) {
      if (dragMoveState.started && (dragMoveState.dx !== 0 || dragMoveState.dy !== 0)) {
        const op = buildMoveOps(currentDoc(), catalog, [...selectionSet], dragMoveState.dx, dragMoveState.dy);
        if (op) {
          applyHistoryOp(op);
          announce('announce.moved', { dx: dragMoveState.dx, dy: dragMoveState.dy });
        }
      } else if (pendingInteractiveClick) {
        handleInteractivePartClick(pendingInteractiveClick.part, pendingInteractiveClick.def);
      }
      pendingInteractiveClick = null;
      dragMoveState = null;
      scheduleDraw();
      return;
    }

    if (dragWireSegState) {
      if (dragWireSegState.started &&
          JSON.stringify(dragWireSegState.previewPoints) !== JSON.stringify(dragWireSegState.origPoints)) {
        applyHistoryOp({
          op: 'set',
          id: dragWireSegState.wireId,
          path: 'points',
          value: dragWireSegState.previewPoints,
        });
      }
      dragWireSegState = null;
      scheduleDraw();
      return;
    }

    if (marqueeState) {
      const finalIds = [...selectionSet];
      marqueeState = null;
      select(finalIds);
      if (finalIds.length > 0) announce('announce.selected', { count: finalIds.length });
      return;
    }
  });

  canvas.addEventListener('dblclick', (e) => {
    const tool = store?.get?.('tool') || 'select';
    if (tool === 'wire' && wireDraft) {
      finishWire();
      return;
    }
    const [sx, sy] = eventStagePos(e);
    const hit = hitTestDoc(currentDoc(), catalog, getConnectivityInfo(), sx, sy, view);
    if (hit.kind === 'part') {
      select([hit.id]);
      inspectorApi?.focus?.();
    }
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Wheel: smooth zoom-at-cursor with inertia (or 2-finger pan when horizontal delta present)
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [sx, sy] = eventStagePos(e);
    const isPinchOrWheelZoom = e.ctrlKey || Math.abs(e.deltaX) < 1;

    if (isPinchOrWheelZoom) {
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
      const baseTarget = inertia?.zoomTarget ?? view.zoom;
      const targetZoom = clamp(baseTarget * factor, MIN_ZOOM, MAX_ZOOM);
      if (reducedMotion()) {
        zoomAtScreenPoint(targetZoom, sx, sy);
      } else {
        inertia = {
          vx: 0,
          vy: 0,
          zoomTarget: targetZoom,
          anchorSx: sx,
          anchorSy: sy,
        };
        scheduleDraw();
      }
    } else {
      // 2-finger trackpad pan
      setView({
        x: view.x + e.deltaX / (view.zoom * CELL_PX),
        y: view.y + e.deltaY / (view.zoom * CELL_PX),
        zoom: view.zoom,
      });
    }
  }, { passive: false });

  // HTML5 Drag & Drop from Palette onto Sky Canvas
  canvas.addEventListener('dragover', (e) => {
    const type = e.dataTransfer?.types?.includes('application/x-barq-part')
      ? store?.get?.('tool')?.replace('place:', '')
      : null;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    const [sx, sy] = eventStagePos(e);
    const world = screenToWorld([sx, sy], view);
    const [gx, gy] = snapToGrid(world[0], world[1]);
    if (type) {
      const def = catalog.part?.(type);
      if (def) {
        placeGhost = { type, def, x: gx, y: gy, rot: placeGhost?.rot || 0, mirror: placeGhost?.mirror || false };
        scheduleDraw();
      }
    }
  });

  canvas.addEventListener('drop', (e) => {
    e.preventDefault();
    const type = e.dataTransfer?.getData('application/x-barq-part') || e.dataTransfer?.getData('text/plain');
    if (!type || !catalog.part?.(type)) return;
    const [sx, sy] = eventStagePos(e);
    const world = screenToWorld([sx, sy], view);
    const [gx, gy] = snapToGrid(world[0], world[1]);
    const res = buildPlacePartOps(currentDoc(), catalog, type, gx, gy, {
      rot: placeGhost?.rot || 0,
      mirror: placeGhost?.mirror || false,
    });
    if (res?.op) {
      applyHistoryOp(res.op);
      select([res.partId]);
      paletteApi?.recordRecent?.(type);
      announce('announce.placed', { name: i18n.pick(catalog.part(type)?.name), id: res.partId });
    }
    store?.set?.('tool', 'select');
    placeGhost = null;
    scheduleDraw();
  });

  // ── Actions (Rotate, Mirror, Delete, Copy/Cut/Paste, Duplicate) ─────────────────────────────
  function rotateSelection() {
    if (placeGhost) {
      placeGhost.rot = (placeGhost.rot + 90) % 360;
      scheduleDraw();
      return;
    }
    if (selectionSet.size === 0) return;
    const op = buildRotateOps(currentDoc(), catalog, [...selectionSet], 90);
    if (op) {
      applyHistoryOp(op);
      announce('announce.rotated', { count: selectionSet.size });
    }
  }

  function mirrorSelection() {
    if (placeGhost) {
      placeGhost.mirror = !placeGhost.mirror;
      scheduleDraw();
      return;
    }
    if (selectionSet.size === 0) return;
    const op = buildMirrorOps(currentDoc(), catalog, [...selectionSet]);
    if (op) {
      applyHistoryOp(op);
      announce('announce.mirrored', { count: selectionSet.size });
    }
  }

  function deleteSelection() {
    if (selectionSet.size === 0) return;
    const count = selectionSet.size;
    const op = buildDeleteOps(currentDoc(), [...selectionSet]);
    if (op) {
      applyHistoryOp(op);
      select([]);
      announce('announce.deleted', { count });
    }
  }

  function duplicateSelection() {
    if (selectionSet.size === 0) return;
    const clip = serializeClipboard(currentDoc(), [...selectionSet]);
    const res = buildPasteOps(currentDoc(), catalog, clip, [2, 2]);
    if (res?.op) {
      applyHistoryOp(res.op);
      select(res.pastedIds);
      announce('announce.duplicated', { count: res.pastedIds.length });
    }
  }

  async function copySelection({ cut = false } = {}) {
    if (selectionSet.size === 0) return;
    pasteStreak = 0;
    const count = selectionSet.size;
    const json = serializeClipboard(currentDoc(), [...selectionSet]);
    try { localStorage.setItem(CLIPBOARD_STORAGE_KEY, json); } catch {}
    try { await navigator.clipboard?.writeText?.(json); } catch {}
    if (cut) deleteSelection();
    else announce('announce.copied', { count });
  }

  async function pasteClipboard() {
    let text = null;
    try {
      const clipText = await navigator.clipboard?.readText?.();
      if (parseClipboard(clipText)) text = clipText;
    } catch {}
    if (!text) {
      try { text = localStorage.getItem(CLIPBOARD_STORAGE_KEY); } catch {}
    }
    const parsed = parseClipboard(text);
    if (!parsed) return;
    pasteStreak += 1;
    const step = 2 * pasteStreak;
    const res = buildPasteOps(currentDoc(), catalog, parsed, [step, step]);
    if (res?.op) {
      applyHistoryOp(res.op);
      select(res.pastedIds);
      announce('announce.pasted', { count: res.pastedIds.length });
    }
  }

  // ── Keyboard Shortcuts & Accessibility Navigation ───────────────────────────────────────────
  const QUICK_PART_KEYS = {
    r: 'R',
    c: 'C',
    g: 'GND',
    d: 'D',
    n: 'NPN',
    o: 'OPAMP',
    s: 'SW',
    p: 'POT',
    q: 'NMOS',
    a: 'AMMETER',
    b: 'BAT',
    i: 'IDC',
  };

  function isEditableElement(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  function onKeyDown(e) {
    if (isEditableElement(e.target)) return;
    if (document.querySelector('.bq-backdrop')) return;

    const mod = e.ctrlKey || e.metaKey;
    const key = (e.key || '').toLowerCase();

    // Clipboard & Duplicate & Select All
    if (mod && key === 'c') { e.preventDefault(); e.stopPropagation(); copySelection({ cut: false }); return; }
    if (mod && key === 'x') { e.preventDefault(); e.stopPropagation(); copySelection({ cut: true }); return; }
    if (mod && key === 'v') { e.preventDefault(); e.stopPropagation(); pasteClipboard(); return; }
    if (mod && key === 'd') { e.preventDefault(); e.stopPropagation(); duplicateSelection(); return; }
    if (mod && key === 'a') {
      e.preventDefault();
      e.stopPropagation();
      const doc = currentDoc();
      select([...(doc.parts ?? []).map((p) => p.id), ...(doc.wires ?? []).map((w) => w.id)]);
      return;
    }
    // Undo/Redo (when not already bound by shell commands)
    if (mod && !app.commands && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) app.history?.redo?.();
      else app.history?.undo?.();
      return;
    }
    if (mod && !app.commands && key === 'y') {
      e.preventDefault();
      app.history?.redo?.();
      return;
    }

    if (mod || e.altKey) return;

    // Wire bend flip / Space pan
    if (e.code === 'Space' || key === ' ') {
      if (wireDraft) {
        e.preventDefault();
        e.stopPropagation();
        const order = ['auto', 'hv', 'vh'];
        wireDraft.preferredBend = order[(order.indexOf(wireDraft.preferredBend) + 1) % order.length];
        updateWirePreview(lastPointerWorld[0], lastPointerWorld[1]);
        scheduleDraw();
        return;
      }
      if (document.activeElement === canvas) {
        spacePanDown = true;
        canvas.style.cursor = 'grab';
      }
      return;
    }

    if (key === '/' && wireDraft) {
      e.preventDefault();
      const order = ['auto', 'hv', 'vh'];
      wireDraft.preferredBend = order[(order.indexOf(wireDraft.preferredBend) + 1) % order.length];
      updateWirePreview(lastPointerWorld[0], lastPointerWorld[1]);
      scheduleDraw();
      return;
    }

    if (key === '/' && paletteApi) {
      e.preventDefault();
      paletteApi.focusSearch();
      return;
    }

    if (key === 'escape') {
      if (wireDraft) {
        wireDraft = null;
        scheduleDraw();
        return;
      }
      if ((store?.get?.('tool') || 'select') !== 'select') {
        store?.set?.('tool', 'select');
        return;
      }
      if (selectionSet.size > 0) select([]);
      kbdCursor.visible = false;
      scheduleDraw();
      return;
    }

    if (key === 'delete' || key === 'backspace') {
      if (selectionSet.size > 0) {
        e.preventDefault();
        e.stopPropagation();
        deleteSelection();
      }
      return;
    }

    if (key === 'r') {
      if (selectionSet.size > 0 || placeGhost) {
        e.preventDefault();
        e.stopPropagation();
        rotateSelection();
        return;
      }
    }

    if (key === 'x') {
      if (selectionSet.size > 0 || placeGhost) {
        e.preventDefault();
        e.stopPropagation();
        mirrorSelection();
        return;
      }
    }

    // Shift+L -> Inductor, Shift+V -> VDC, Shift+T -> Net Label (avoiding shell V/L/T bindings)
    if (e.shiftKey && key === 'l') { e.preventDefault(); e.stopPropagation(); store?.set?.('tool', 'place:L'); return; }
    if (e.shiftKey && key === 'v') { e.preventDefault(); e.stopPropagation(); store?.set?.('tool', 'place:VDC'); return; }
    if (e.shiftKey && key === 't') { e.preventDefault(); e.stopPropagation(); store?.set?.('tool', 'place:LABEL'); return; }

    // Quick part keys when idle in select mode
    if (!e.shiftKey && QUICK_PART_KEYS[key] && (store?.get?.('tool') === 'select' || !store)) {
      e.preventDefault();
      e.stopPropagation();
      store?.set?.('tool', `place:${QUICK_PART_KEYS[key]}`);
      return;
    }

    // Fallback tool keys if shell commands aren't mounted (e.g., dev harness)
    if (!app.commands) {
      if (key === 'w') { e.preventDefault(); store?.set?.('tool', 'wire'); return; }
      if (key === 'v') { e.preventDefault(); store?.set?.('tool', 'select'); return; }
      if (key === 'h') { e.preventDefault(); store?.set?.('tool', 'pan'); return; }
      if (key === 'f') { e.preventDefault(); fit({ animate: true }); return; }
      if (key === 'l') { e.preventDefault(); store?.set?.('tool', 'place:L'); return; }
    }

    // Arrow keys: move selection (or move accessible keyboard cursor)
    const step = e.shiftKey ? 5 : 1;
    let dx = 0, dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    if (dx !== 0 || dy !== 0) {
      e.preventDefault();
      if (selectionSet.size > 0) {
        const op = buildMoveOps(currentDoc(), catalog, [...selectionSet], dx, dy);
        if (op) {
          applyHistoryOp(op);
          announce('announce.moved', { dx, dy });
        }
      } else {
        kbdCursor.visible = true;
        kbdCursor.x += dx;
        kbdCursor.y += dy;
        if (placeGhost) {
          placeGhost.x = kbdCursor.x;
          placeGhost.y = kbdCursor.y;
        } else if (wireDraft) {
          updateWirePreview(kbdCursor.x, kbdCursor.y);
        }
        coordsEl.textContent = `${kbdCursor.x}, ${kbdCursor.y}`;
        scheduleDraw();
      }
      return;
    }

    // Enter: open inspector, wire via keyboard cursor, place at cursor, select under cursor, or toggle
    if (e.key === 'Enter' && document.activeElement === canvas) {
      e.preventDefault();
      if (placeGhost) {
        const res = buildPlacePartOps(currentDoc(), catalog, placeGhost.type, kbdCursor.x, kbdCursor.y, {
          rot: placeGhost.rot,
          mirror: placeGhost.mirror,
        });
        if (res?.op) {
          applyHistoryOp(res.op);
          select([res.partId]);
          announce('announce.placed', { name: i18n.pick(placeGhost.def?.name), id: res.partId });
        }
        return;
      }
      if ((store?.get?.('tool') || 'select') === 'wire') {
        const pt = [kbdCursor.x, kbdCursor.y];
        const [sx, sy] = worldToScreen(pt, view);
        const hit = hitTestDoc(currentDoc(), catalog, getConnectivityInfo(), sx, sy, view);
        if (!wireDraft) {
          kbdCursor.visible = true;
          wireDraft = { anchors: [pt], preferredBend: 'auto', startDir: null, previewPoints: [pt] };
        } else {
          updateWirePreview(pt[0], pt[1]);
          if (hit.kind === 'pin' || hit.kind === 'wire' ||
              (wireDraft.anchors.length > 0 && wireDraft.anchors.at(-1)[0] === pt[0] && wireDraft.anchors.at(-1)[1] === pt[1])) {
            finishWire();
          } else if (wireDraft.previewPoints?.length >= 2) {
            wireDraft.anchors = wireDraft.previewPoints;
          }
        }
        scheduleDraw();
        return;
      }
      if (selectionSet.size === 0 && kbdCursor.visible) {
        const [sx, sy] = worldToScreen([kbdCursor.x, kbdCursor.y], view);
        const hit = hitTestDoc(currentDoc(), catalog, getConnectivityInfo(), sx, sy, view);
        if (hit.kind === 'part' || hit.kind === 'pin' || hit.kind === 'wire') {
          select([hit.id]);
          announce('announce.selected', { count: 1 });
          return;
        }
      }
      if (selectionSet.size === 1) {
        const id = [...selectionSet][0];
        const part = (currentDoc().parts ?? []).find((p) => p.id === id);
        if (part && store?.get?.('sim')?.status === 'running') {
          if (handleInteractivePartClick(part, catalog.part?.(part.type))) return;
        }
        if (store?.get?.('panels')?.inspector === false) {
          store?.patch?.('panels', { inspector: true });
        }
        setTimeout(() => inspectorApi?.focus?.(), 0);
      }
    }
  }

  function onKeyUp(e) {
    if (e.code === 'Space' || e.key === ' ') {
      spacePanDown = false;
      updateToolHud();
    }
  }

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp);

  // HUD zoom button handlers
  zoomOutBtn.addEventListener('click', () => zoomAtScreenPoint(view.zoom / 1.25, width / 2, height / 2));
  zoomInBtn.addEventListener('click', () => zoomAtScreenPoint(view.zoom * 1.25, width / 2, height / 2));
  zoomLbl.addEventListener('click', () => fit({ animate: true }));

  // ResizeObserver for crisp layout transitions (e.g., stylesheet load, panel toggle)
  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      const prevW = width;
      const prevH = height;
      updateCanvasSize();
      if (pendingAutoFit && !userAdjustedView && (width !== prevW || height !== prevH)) {
        if ((prevW <= 320 && prevH <= 200) || performance.now() <= fitSettleDeadline) {
          fit({ ...lastFitOpts, animate: false });
          return;
        }
      }
      scheduleDraw();
    });
    resizeObserver.observe(canvas);
  }

  onStylesheetLoaded = () => {
    updateCanvasSize();
    if (pendingAutoFit && !userAdjustedView) {
      fit({ ...lastFitOpts, animate: false });
    } else {
      scheduleDraw();
    }
  };

  // Subscribe to store & bus events
  const unsubs = [];
  if (app.history?.onChange) {
    unsubs.push(app.history.onChange(({ source }) => {
      cachedDoc = null;
      if (source === 'undo') announce('announce.undone');
      else if (source === 'redo') announce('announce.redone');
      scheduleDraw();
    }));
  }
  if (store?.sub) {
    unsubs.push(store.sub('tool', updateToolHud));
    unsubs.push(store.sub('selection', (ids) => {
      selectionSet = new Set(ids || []);
      scheduleDraw();
    }));
    unsubs.push(store.sub('symbols', () => scheduleDraw()));
    unsubs.push(store.sub('theme', () => scheduleDraw()));
    unsubs.push(store.sub('view', (v) => {
      if (v && (v.x !== view.x || v.y !== view.y || v.zoom !== view.zoom)) {
        view = { ...v };
        zoomLbl.textContent = `${Math.round(view.zoom * 100)}%`;
        scheduleDraw();
      }
    }));
  }
  if (bus?.on) {
    unsubs.push(bus.on('doc:changed', () => { cachedDoc = null; scheduleDraw(); }));
    unsubs.push(bus.on('doc:loaded', () => {
      cachedDoc = null;
      liveOverrides.clear();
      userAdjustedView = false;
      pendingAutoFit = true;
      fit({ animate: false });
      if (typeof requestAnimationFrame !== 'undefined') {
        requestAnimationFrame(() => {
          if (!userAdjustedView) fit({ animate: false });
        });
      }
    }));
    unsubs.push(bus.on('sim:status', ({ status }) => {
      if (status === 'idle') liveOverrides.clear();
      scheduleDraw();
    }));
    unsubs.push(bus.on('sim:topology', (topo) => {
      currentTopology = topo;
      scheduleDraw();
    }));
    unsubs.push(bus.on('sim:frame', (frame) => {
      latestFrame = frame;
      scheduleDraw();
    }));
    unsubs.push(bus.on('lang:changed', () => {
      canvas.setAttribute('aria-label', i18n.t('canvas.ariaLabel'));
      updateToolHud();
    }));
    unsubs.push(bus.on('theme:changed', () => scheduleDraw()));
  }

  // Register editor commands in command palette if shell provides commands
  if (app.commands?.register) {
    const catEdit = { ar: 'تحرير', en: 'Edit' };
    app.commands.register({ id: 'editor.rotate', title: { ar: 'تدوير 90°', en: 'Rotate 90°' }, category: catEdit, keys: 'R', icon: 'ico-rotate', run: rotateSelection });
    app.commands.register({ id: 'editor.mirror', title: { ar: 'عكس أفقي', en: 'Mirror' }, category: catEdit, keys: 'X', icon: 'ico-mirror', run: mirrorSelection });
    app.commands.register({ id: 'editor.duplicate', title: { ar: 'تكرار', en: 'Duplicate' }, category: catEdit, keys: 'Mod+D', icon: 'ico-copy', run: duplicateSelection });
    app.commands.register({ id: 'editor.delete', title: { ar: 'حذف التحديد', en: 'Delete Selection' }, category: catEdit, keys: 'Delete', icon: 'ico-delete', run: deleteSelection });
    app.commands.register({ id: 'editor.copy', title: { ar: 'نسخ', en: 'Copy' }, category: catEdit, keys: 'Mod+C', icon: 'ico-copy', run: () => copySelection({ cut: false }) });
    app.commands.register({ id: 'editor.paste', title: { ar: 'لصق', en: 'Paste' }, category: catEdit, keys: 'Mod+V', run: () => pasteClipboard() });
  }

  // ── Public Editor API (CONTRACT §7) ─────────────────────────────────────────────────────────
  function setLiveParamOverride(partId, key, val) {
    let entry = liveOverrides.get(partId);
    if (!entry) {
      entry = {};
      liveOverrides.set(partId, entry);
    }
    entry[key] = val;
    inspectorApi?.syncLiveValues?.(partId);
    scheduleDraw();
  }

  function clearLiveParamOverride(partId, key) {
    const entry = liveOverrides.get(partId);
    if (!entry) return;
    if (key === undefined) liveOverrides.delete(partId);
    else {
      delete entry[key];
      if (Object.keys(entry).length === 0) liveOverrides.delete(partId);
    }
    inspectorApi?.syncLiveValues?.(partId);
    scheduleDraw();
  }

  function fit(opts = {}) {
    updateCanvasSize();
    userAdjustedView = false;
    pendingAutoFit = true;
    lastFitOpts = opts;
    fitSettleDeadline = performance.now() + 900;
    const target = fitDocumentView(currentDoc(), catalog, width, height, opts.padding);
    if (opts.animate && !reducedMotion()) {
      // Quick smooth interpolation
      const start = { ...view };
      const t0 = performance.now();
      const dur = 220;
      const stepFit = (now) => {
        if (userAdjustedView) return;
        const u = Math.min(1, (now - t0) / dur);
        const ease = 1 - Math.pow(1 - u, 3);
        setView({
          x: start.x + (target.x - start.x) * ease,
          y: start.y + (target.y - start.y) * ease,
          zoom: start.zoom + (target.zoom - start.zoom) * ease,
        }, { fromUser: false });
        if (u < 1) requestAnimationFrame(stepFit);
      };
      requestAnimationFrame(stepFit);
    } else {
      setView(target, { fromUser: false });
    }
    announce('announce.fit');
    return target;
  }

  const editorApi = {
    hitTest(sx, sy) {
      const hit = hitTestDoc(currentDoc(), catalog, getConnectivityInfo(), sx, sy, view);
      return {
        kind: hit.kind,
        ...(hit.id !== undefined ? { id: hit.id } : {}),
        ...(hit.pin !== undefined ? { pin: hit.pin } : {}),
        ...(hit.net !== undefined ? { net: hit.net } : {}),
        world: hit.world,
      };
    },

    worldToScreen(pt) {
      return worldToScreen(pt, view);
    },

    screenToWorld(pt) {
      return screenToWorld(pt, view);
    },

    highlight(ids, opts = {}) {
      const arr = Array.isArray(ids) ? ids : (ids ? [ids] : []);
      if (arr.length === 0) {
        highlightState = null;
        scheduleDraw();
        return;
      }
      const style = opts.style === 'focus' ? 'focus' : 'pulse';
      const ms = opts.ms ?? (style === 'pulse' ? 2400 : 4000);
      highlightState = {
        ids: new Set(arr),
        style,
        until: Number.isFinite(ms) ? performance.now() + ms : Infinity,
      };
      scheduleDraw();
    },

    select,

    fit,

    wireGeometry() {
      const doc = currentDoc();
      const conn = getConnectivityInfo();
      return (doc.wires ?? []).map((w) => ({
        wireId: w.id,
        net: conn.wireNet?.[w.id] ?? null,
        points: (w.points ?? []).map(([x, y]) => [x, y]),
      }));
    },

    pinWorld(partId, pinId) {
      const part = (currentDoc().parts ?? []).find((p) => p.id === partId);
      const def = catalog.part?.(part?.type);
      return pinWorldFromDef(part, def, pinId);
    },

    // Helpful methods for palette/inspector/diagnostics
    rotateSelection,
    mirrorSelection,
    deleteSelection,
    duplicateSelection,
    copySelection,
    pasteClipboard,
    getEffectivePart,
    setLiveParamOverride,
    clearLiveParamOverride,
    redraw: scheduleDraw,
    getStats() {
      return {
        width,
        height,
        dpr,
        view: { ...view },
        parts: currentDoc().parts?.length ?? 0,
        wires: currentDoc().wires?.length ?? 0,
      };
    },
    destroy() {
      if (rafId) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect?.();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      for (const off of unsubs) off?.();
      paletteApi?.destroy?.();
      inspectorApi?.destroy?.();
    },
  };

  // Expose editorApi early on `app.editor` so palette & inspector can access it immediately
  app.editor = editorApi;

  // Auto-mount Palette and Inspector inside #barq-palette and #barq-inspector if present
  const paletteEl = typeof document !== 'undefined' ? document.getElementById('barq-palette') : null;
  const inspectorEl = typeof document !== 'undefined' ? document.getElementById('barq-inspector') : null;
  const paletteApi = paletteEl ? mountPalette(paletteEl, app) : null;
  const inspectorApi = inspectorEl ? mountInspector(inspectorEl, app) : null;

  updateCanvasSize();
  updateToolHud();
  scheduleDraw();

  return editorApi;
}
