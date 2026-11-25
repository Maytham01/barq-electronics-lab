/**
 * BARQ | بَرْق — Living-Circuit Renderer (A07 Flow)
 *
 * Mounts the transparent WebGL2 overlay (#barq-flow, pointer-events: none)
 * above the #barq-ink schematic canvas, with graceful Canvas2D fallback.
 *
 * Named export only: `mount(el, app) -> api` (CONTRACT §7).
 */

import {
  createVoltageRanger,
  sampleVoltageSrgb,
  srgbToHex,
  sampleLedColor,
  sampleLampColor,
} from './palette.js';
import { registerFlowStrings } from './strings.js';
import { buildNetGraphs, solveNetCurrents, buildPartBridges } from './solver.js';
import { createCometSystem } from './comets.js';
import {
  resolveCircuitGeometry,
  buildWireRibbonGeometry,
  buildGridStarMap,
  evaluateEffects,
  packEffectsBuffer,
  FLOATS_PER_EFFECT,
  FLOATS_PER_STAR,
} from './scene.js';
import { createWebGL2Renderer } from './webgl2.js';
import { createCanvas2DRenderer } from './canvas2d.js';

const SWITCH_TYPES = new Set(['SW', 'PB', 'SPDT']);

/**
 * Mount BARQ Flow onto `#barq-flow` (either a <canvas> or container <div>).
 * @param {HTMLElement} el
 * @param {object} [app]
 * @returns {object} Flow public API
 */
export function mount(el, app = {}) {
  if (!el) throw new Error('mount(el, app): el is required');

  registerFlowStrings(app.i18n);

  const isCanvasEl = el.tagName === 'CANVAS';
  el.style.pointerEvents = 'none';

  const makeManagedCanvas = () => {
    const c = isCanvasEl ? el : document.createElement('canvas');
    if (!isCanvasEl) {
      c.style.position = 'absolute';
      c.style.inset = '0';
      c.style.width = '100%';
      c.style.height = '100%';
      c.style.display = 'block';
      c.style.pointerEvents = 'none';
      el.appendChild(c);
    }
    c.setAttribute('aria-hidden', 'true');
    return c;
  };

  let canvas = makeManagedCanvas();

  let userOpts = {
    quality: 'auto', // 'auto' | 1 | 0.75 | 0.5
    reducedMotion: null, // null = follow OS media query
    forceCanvas2D: false,
    showStars: true,
    showComets: true,
    showEffects: true,
    paused: false,
  };

  let hasCanvasContext = false;
  const ensureFreshCanvas = () => {
    if (!isCanvasEl && hasCanvasContext) {
      const nextCanvas = makeManagedCanvas();
      if (canvas.parentElement === el) el.removeChild(canvas);
      canvas = nextCanvas;
      hasCanvasContext = false;
    }
  };

  const createBackendRenderer = (force2D) => {
    if (!force2D) {
      ensureFreshCanvas();
      const gl2 = createWebGL2Renderer(canvas);
      if (gl2) {
        hasCanvasContext = true;
        return gl2;
      }
      hasCanvasContext = true; // failed webgl2 probe taints canvas in some browsers
    }
    ensureFreshCanvas();
    const c2d = createCanvas2DRenderer(canvas);
    if (c2d) hasCanvasContext = true;
    return c2d;
  };

  let renderer = createBackendRenderer(false);

  // State tracked from store & bus
  const store = app.store;
  const bus = app.bus;
  const getStore = (k, fallback) => (store && typeof store.get === 'function' ? (store.get(k) ?? fallback) : fallback);

  let view = { x: 0, y: 0, zoom: 1, ...getStore('view', {}) };
  let theme = getStore('theme', 'night') === 'day' ? 'day' : 'night';
  let themeMix = theme === 'day' ? 1 : 0;
  let targetThemeMix = themeMix;
  let simState = getStore('sim', { status: 'idle', t: 0, speed: 1 });
  let simStatus = simState?.status || 'idle';
  let explicitIdle = simStatus === 'idle';
  let currentDoc = app.history?.doc || null;
  let currentTopology = app.session?.topology || null;
  let latestFrame = app.session?.frame || null;
  let hoveredNet = null;
  let hoveredWireId = null;

  const updateBlendCss = () => {
    canvas.style.mixBlendMode = themeMix >= 0.5 ? 'normal' : 'screen';
  };
  updateBlendCss();

  // Reduced motion media query
  const mql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let osReducedMotion = Boolean(mql?.matches);
  const isReducedMotion = () => (userOpts.reducedMotion !== null ? Boolean(userOpts.reducedMotion) : osReducedMotion);

  // Core simulation visualization modules
  const ranger = createVoltageRanger({ minScale: 0.25, defaultScale: 5.0 });
  const comets = createCometSystem({ maxComets: 2400 });

  // Cached compiled geometry & preallocated GPU staging buffers
  let geomDirty = true;
  let frameDirty = true;
  let starsDirty = true;
  let renderDirty = true;
  let compiledNetGraphs = null;
  let partBridges = [];
  let flowEdges = [];
  let wireMesh = null;
  let netIds = [];
  let netToIndex = new Map();
  let starEntries = [];
  let starData = new Float32Array(4096 * FLOATS_PER_STAR);
  let starCount = 0;
  let netStateData = new Float32Array(256 * 4);
  let effectData = new Float32Array(512 * FLOATS_PER_EFFECT);
  let effectCount = 0;
  let currentFaults = [];
  let activeJunctions = [];
  let sparks = [];
  let prevSwitchStates = new Map();
  const prevSwitchCurrents = new Map();
  const lastSparkAt = new Map();

  // Cached frame maps
  const netVoltages = new Map();
  const pinCurrents = new Map();
  const partPower = new Map();
  let pinNetMap = new Map();
  let pinWorldMap = new Map();

  // Animation & adaptive quality timing
  let globalAlpha = simStatus === 'running' || (simStatus === 'paused' && latestFrame) ? 1 : 0;
  let rafId = 0;
  let lastNow = 0;
  let simVisTime = 0;
  let isIdle = true;
  let currentQuality = 1.0;
  let emaFrameMs = 16.6;
  let emaWorkMs = 2.0;
  let lowPerfFrames = 0;
  let highPerfFrames = 0;
  let fpsEstimate = 60;
  let cssWidth = Math.max(1, el.clientWidth || canvas.clientWidth || 1);
  let cssHeight = Math.max(1, el.clientHeight || canvas.clientHeight || 1);

  const syncCanvasSize = () => {
    const rect = (isCanvasEl ? canvas : el).getBoundingClientRect();
    cssWidth = Math.max(1, Math.round(rect.width || el.clientWidth || 1));
    cssHeight = Math.max(1, Math.round(rect.height || el.clientHeight || 1));
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    const effQuality = typeof userOpts.quality === 'number' ? userOpts.quality : currentQuality;
    renderer?.resize(cssWidth, cssHeight, dpr, effQuality);
    starsDirty = true;
    renderDirty = true;
  };

  const getViewportBounds = (marginGrid = 3.0) => {
    const pxPerWorld = Math.max(1e-3, (view.zoom || 1) * 20);
    const vx = view.x || 0;
    const vy = view.y || 0;
    return {
      minX: vx - marginGrid,
      maxX: vx + cssWidth / pxPerWorld + marginGrid,
      minY: vy - marginGrid,
      maxY: vy + cssHeight / pxPerWorld + marginGrid,
    };
  };

  const emitSwitchSpark = (part, nowMs) => {
    if (isReducedMotion()) return;
    const last = lastSparkAt.get(part.id) ?? -1e9;
    if (nowMs - last < 160) return;
    lastSparkAt.set(part.id, nowMs);
    sparks.push({ x: part.x || 0, y: part.y || 0, life: 1.0, seed: (sparks.length + 1) * 1.37 + (nowMs % 7) * 0.21 });
  };

  const readSwitchStateKey = (part) => {
    const eff = typeof app.editor?.getEffectivePart === 'function' ? app.editor.getEffectivePart(part) : part;
    return eff.type === 'SPDT'
      ? String(eff.params?.pos ?? 'a')
      : String(Boolean(eff.params?.closed ?? eff.params?.pressed));
  };

  const detectSwitchChanges = (doc, checkLiveCurrents = false, nowMs = performance.now()) => {
    if (!doc?.parts) return;
    const next = new Map();
    for (const part of doc.parts) {
      if (!SWITCH_TYPES.has(part.type)) continue;
      const stateKey = readSwitchStateKey(part);
      next.set(part.id, stateKey);
      const prev = prevSwitchStates.get(part.id);
      let sparked = false;
      if (prev !== undefined && prev !== stateKey) {
        emitSwitchSpark(part, nowMs);
        sparked = true;
      }
      if (checkLiveCurrents) {
        const pinA = part.type === 'SPDT' ? `${part.id}.c` : `${part.id}.a`;
        const pinB = part.type === 'SPDT' ? `${part.id}.a` : `${part.id}.b`;
        const ia = pinCurrents.get(pinA) ?? 0;
        const ib = pinCurrents.get(pinB) ?? 0;
        const mag = Math.max(Math.abs(ia), Math.abs(ib));
        const prevMag = prevSwitchCurrents.get(part.id);
        prevSwitchCurrents.set(part.id, mag);
        if (!sparked && prevMag !== undefined) {
          const openedOrClosed =
            (prevMag < 1e-7 && mag > 5e-5) ||
            (prevMag > 5e-5 && mag < 1e-7);
          if (openedOrClosed) {
            emitSwitchSpark(part, nowMs);
          }
        }
      }
    }
    prevSwitchStates = next;
  };

  const rebuildGeometry = () => {
    geomDirty = false;
    if (!currentDoc && app.history?.doc) {
      currentDoc = app.history.doc;
    }
    if (!currentDoc) {
      compiledNetGraphs = null;
      partBridges = [];
      flowEdges = [];
      wireMesh = null;
      netIds = [];
      netToIndex = new Map();
      starEntries = [];
      starCount = 0;
      renderer?.uploadWireGeometry(new Float32Array(0), new Uint32Array(0), [], netToIndex);
      return;
    }

    const resolved = resolveCircuitGeometry({
      doc: currentDoc,
      catalog: app.catalog,
      editor: app.editor,
      model: app.model,
      topology: currentTopology,
    });

    pinWorldMap = resolved.pinWorldMap;
    pinNetMap = new Map();
    const netSet = new Set(['0']);
    for (const w of resolved.wires) netSet.add(w.net || 'N000');
    for (const p of resolved.pins) {
      pinNetMap.set(p.key, p.net || 'N000');
      netSet.add(p.net || 'N000');
    }
    if (currentTopology?.nets) {
      for (const n of currentTopology.nets) netSet.add(n);
    }

    netIds = Array.from(netSet);
    netToIndex = new Map();
    for (let i = 0; i < netIds.length; i++) netToIndex.set(netIds[i], i);

    if (netIds.length * 4 > netStateData.length) {
      netStateData = new Float32Array(Math.max(256, netIds.length * 2) * 4);
    }

    compiledNetGraphs = buildNetGraphs(resolved.wires, resolved.pins, {
      weighting: 'length',
      activePinKeys: resolved.activePinKeys,
    });
    partBridges = buildPartBridges(currentDoc.parts || [], pinWorldMap);

    // Pre-allocate unified flowEdges array (wire edges followed by part bridges)
    flowEdges = new Array(compiledNetGraphs.edges.length + partBridges.length);
    for (let i = 0; i < compiledNetGraphs.edges.length; i++) {
      const e = compiledNetGraphs.edges[i];
      flowEdges[i] = {
        x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, len: e.len,
        uKey: e.uKey, vKey: e.vKey, current: 0,
        vNorm: 0, vNormA: 0, vNormB: 0, isPart: false,
        netId: e.netId,
      };
    }
    for (let i = 0; i < partBridges.length; i++) {
      const pb = partBridges[i];
      flowEdges[compiledNetGraphs.edges.length + i] = {
        x0: pb.x0, y0: pb.y0, x1: pb.x1, y1: pb.y1, len: pb.len,
        uKey: pb.uKey, vKey: pb.vKey, current: 0,
        vNorm: 0, vNormA: 0, vNormB: 0, isPart: true,
        partBridge: pb,
      };
    }

    wireMesh = buildWireRibbonGeometry(resolved.wires, netToIndex);
    renderer?.uploadWireGeometry(wireMesh.vertices, wireMesh.indices, resolved.wires, netToIndex);

    starEntries = buildGridStarMap(resolved.wires, netToIndex, 3.45);
    if (starEntries.length * FLOATS_PER_STAR > starData.length) {
      starData = new Float32Array(Math.max(4096, starEntries.length * 2) * FLOATS_PER_STAR);
    }

    frameDirty = true;
  };

  const evaluateFrameData = (dt, immediateRange = false) => {
    frameDirty = false;
    netVoltages.clear();
    pinCurrents.clear();
    partPower.clear();

    const frame = latestFrame;
    const topo = currentTopology;
    const simActive = globalAlpha > 0.005 && frame != null;

    if (frame && topo) {
      const tNets = topo.nets || [];
      if (frame.v) {
        for (let i = 0; i < tNets.length && i < frame.v.length; i++) {
          netVoltages.set(tNets[i], frame.v[i]);
        }
      }
      if (frame.dig) {
        // Digital-only nets without analog voltage: map 1 -> 5V, 0 -> 0V, X -> 2.5V
        for (let i = 0; i < tNets.length && i < frame.dig.length; i++) {
          const d = frame.dig[i];
          if (d !== 255 && !netVoltages.has(tNets[i])) {
            netVoltages.set(tNets[i], d === 1 ? 5.0 : d === 2 ? 2.5 : 0.0);
          }
        }
      }
      const tPins = topo.pins || [];
      if (frame.pinI) {
        for (let i = 0; i < tPins.length && i < frame.pinI.length; i++) {
          const pair = tPins[i];
          pinCurrents.set(`${pair[0]}.${pair[1]}`, frame.pinI[i]);
        }
      }
      const tParts = topo.parts || [];
      if (frame.p) {
        for (let i = 0; i < tParts.length && i < frame.p.length; i++) {
          partPower.set(tParts[i], frame.p[i]);
        }
      }
    }

    // Update smooth voltage auto-ranger
    if (simActive && frame?.v) {
      ranger.update(frame.v, dt, immediateRange || simStatus === 'replay' || isReducedMotion());
    }

    // Populate netStateData texture rows
    const digMap = new Map();
    if (frame?.dig && topo?.nets) {
      for (let i = 0; i < topo.nets.length && i < frame.dig.length; i++) {
        digMap.set(topo.nets[i], frame.dig[i] !== 255 ? 1 : 0);
      }
    }

    for (let i = 0; i < netIds.length; i++) {
      const nid = netIds[i];
      const v = netVoltages.get(nid) ?? 0;
      const vNorm = simActive ? ranger.normalize(v) : 0;
      const off = i * 4;
      netStateData[off] = vNorm;
      netStateData[off + 1] = simActive ? 1.0 : 0.0;
      netStateData[off + 2] = hoveredNet && hoveredNet === nid ? 1.0 : 0.0;
      netStateData[off + 3] = digMap.get(nid) || 0;
    }

    // Solve wire graph currents & update flowEdges
    if (compiledNetGraphs && simActive) {
      const solved = solveNetCurrents(compiledNetGraphs, (k) => pinCurrents.get(k) ?? 0);
      activeJunctions = solved.junctions;

      const wireCount = compiledNetGraphs.edges.length;
      for (let i = 0; i < wireCount; i++) {
        const fe = flowEdges[i];
        fe.current = solved.edgeCurrents[i];
        const vN = ranger.normalize(netVoltages.get(fe.netId) ?? 0);
        fe.vNorm = vN;
        fe.vNormA = vN;
        fe.vNormB = vN;
      }
      for (let i = 0; i < partBridges.length; i++) {
        const pb = partBridges[i];
        const fe = flowEdges[wireCount + i];
        let cur = 0;
        if (pb.singlePin) {
          const raw = pinCurrents.get(pb.singlePin) ?? 0;
          cur = pb.invertSingle ? -raw : raw;
        } else {
          const ia = pinCurrents.get(pb.pinA) ?? 0;
          const ib = pinCurrents.get(pb.pinB) ?? 0;
          cur = 0.5 * (ia - ib);
        }
        fe.current = cur;
        fe.vNormA = ranger.normalize(netVoltages.get(pinNetMap.get(pb.pinA)) ?? 0);
        fe.vNormB = ranger.normalize(netVoltages.get(pinNetMap.get(pb.pinB)) ?? 0);
        fe.vNorm = 0.5 * (fe.vNormA + fe.vNormB);
      }
    } else {
      activeJunctions = [];
      for (let i = 0; i < flowEdges.length; i++) flowEdges[i].current = 0;
    }

    const packStars = (simActive) => {
      starsDirty = false;
      if (simActive && userOpts.showStars) {
        const b = getViewportBounds(2.0);
        let sIdx = 0;
        for (let i = 0; i < starEntries.length; i++) {
          const st = starEntries[i];
          if (st.x < b.minX || st.x > b.maxX || st.y < b.minY || st.y > b.maxY) continue;
          const v0 = netStateData[st.n0 * 4];
          const e0 = Math.min(1, Math.abs(v0) * 1.15) * st.w0;
          let e1 = 0;
          let v1 = 0;
          if (st.n1 >= 0) {
            v1 = netStateData[st.n1 * 4];
            e1 = Math.min(1, Math.abs(v1) * 1.15) * st.w1;
          }
          const totalInten = Math.min(1, (e0 + e1) * globalAlpha);
          if (totalInten <= 0.015) continue;
          const vBlend = e0 + e1 > 1e-5 ? (v0 * e0 + v1 * e1) / (e0 + e1) : v0;
          const base = sIdx * FLOATS_PER_STAR;
          starData[base] = st.x;
          starData[base + 1] = st.y;
          starData[base + 2] = vBlend;
          starData[base + 3] = totalInten;
          sIdx++;
        }
        starCount = sIdx;
      } else {
        starCount = 0;
      }
    };

    // Update grid star instance array (viewport-culled)
    packStars(simActive);

    // Detect live switch toggles (editor liveOverrides or pin-current step transitions)
    if (simActive && currentDoc) {
      detectSwitchChanges(currentDoc, true);
    }

    // Evaluate part effects, junctions, faults, sparks
    const evalRes = evaluateEffects({
      doc: currentDoc,
      frame,
      topology: currentTopology,
      pinNetMap,
      netVoltages,
      pinCurrents,
      partPower,
      junctions: activeJunctions,
      sparks,
      ranger,
      theme,
      simActive,
      ledColorFn: sampleLedColor,
      lampColorFn: sampleLampColor,
    });
    currentFaults = evalRes.faults;
    if (evalRes.effects.length * FLOATS_PER_EFFECT > effectData.length) {
      effectData = new Float32Array(Math.max(512, evalRes.effects.length * 2) * FLOATS_PER_EFFECT);
    }
    effectCount = packEffectsBuffer(evalRes.effects, effectData);
  };

  const updateAdaptiveQuality = (dtMs, workMs) => {
    if (typeof userOpts.quality === 'number') return;
    emaFrameMs = emaFrameMs * 0.9 + dtMs * 0.1;
    emaWorkMs = emaWorkMs * 0.9 + workMs * 0.1;
    fpsEstimate = Math.round(1000 / Math.max(1, emaFrameMs));

    if (emaFrameMs > 24 || emaWorkMs > 12) {
      lowPerfFrames++;
      highPerfFrames = 0;
      if (lowPerfFrames >= 18) {
        lowPerfFrames = 0;
        const nextQ = currentQuality > 0.8 ? 0.75 : currentQuality > 0.6 ? 0.5 : 0.5;
        if (nextQ !== currentQuality) {
          currentQuality = nextQ;
          comets.setBudget(currentQuality >= 0.9 ? 2400 : currentQuality >= 0.7 ? 1600 : 1000);
          syncCanvasSize();
        }
      }
    } else if (emaFrameMs < 18.5 && emaWorkMs < 5.5) {
      highPerfFrames++;
      lowPerfFrames = 0;
      if (highPerfFrames >= 90 && currentQuality < 1.0) {
        highPerfFrames = 0;
        currentQuality = currentQuality < 0.6 ? 0.75 : 1.0;
        comets.setBudget(currentQuality >= 0.9 ? 2400 : currentQuality >= 0.7 ? 1600 : 1000);
        syncCanvasSize();
      }
    } else {
      lowPerfFrames = Math.max(0, lowPerfFrames - 1);
      highPerfFrames = Math.max(0, highPerfFrames - 1);
    }
  };

  const needsContinuousLoop = () => {
    if (userOpts.paused) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    const reduced = isReducedMotion();
    const targetAlpha = (!explicitIdle && latestFrame != null) ? 1 : 0;
    if (Math.abs(globalAlpha - targetAlpha) > 0.01) return true;
    if (Math.abs(themeMix - targetThemeMix) > 0.005) return true;
    if (sparks.length > 0) return true;
    if (!reduced && !ranger.settled && globalAlpha > 0.01) return true;
    if (!reduced && simStatus === 'running' && globalAlpha > 0.01) return true;
    if (!reduced && currentFaults.length > 0 && globalAlpha > 0.01) return true;
    return false;
  };

  const tick = (now) => {
    rafId = 0;
    const workStart = performance.now();
    const rawDt = lastNow > 0 ? (now - lastNow) / 1000 : 0.016;
    lastNow = now;
    const dt = Math.max(0, Math.min(0.1, rawDt));
    const reduced = isReducedMotion();

    // Advance theme cross-fade (600 ms DESIGN.md §1, instant when reduced motion)
    if (themeMix !== targetThemeMix) {
      if (reduced || dt <= 0) {
        themeMix = targetThemeMix;
      } else {
        const step = dt / 0.6;
        if (themeMix < targetThemeMix) themeMix = Math.min(targetThemeMix, themeMix + step);
        else themeMix = Math.max(targetThemeMix, themeMix - step);
      }
      updateBlendCss();
      renderDirty = true;
    }

    // Advance active sim visibility alpha
    const targetAlpha = (!explicitIdle && latestFrame != null) ? 1 : 0;
    if (globalAlpha !== targetAlpha) {
      if (reduced || dt <= 0) {
        globalAlpha = targetAlpha;
      } else {
        const step = dt / 0.18;
        if (globalAlpha < targetAlpha) globalAlpha = Math.min(targetAlpha, globalAlpha + step);
        else globalAlpha = Math.max(targetAlpha, globalAlpha - step);
      }
      frameDirty = true;
      renderDirty = true;
    }

    // Advance switch micro-sparks
    if (sparks.length > 0) {
      const decay = reduced ? 1 : dt / 0.22;
      for (let i = sparks.length - 1; i >= 0; i--) {
        sparks[i].life -= decay;
        if (sparks[i].life <= 0) sparks.splice(i, 1);
      }
      frameDirty = true;
      renderDirty = true;
    }

    if (geomDirty) rebuildGeometry();
    if (frameDirty || (!reduced && !ranger.settled && globalAlpha > 0.01)) {
      evaluateFrameData(dt, false);
      renderDirty = true;
    } else if (starsDirty && globalAlpha > 0.005 && latestFrame != null && userOpts.showStars) {
      starsDirty = false;
      const b = getViewportBounds(2.0);
      let sIdx = 0;
      for (let i = 0; i < starEntries.length; i++) {
        const st = starEntries[i];
        if (st.x < b.minX || st.x > b.maxX || st.y < b.minY || st.y > b.maxY) continue;
        const v0 = netStateData[st.n0 * 4];
        const e0 = Math.min(1, Math.abs(v0) * 1.15) * st.w0;
        let e1 = 0;
        let v1 = 0;
        if (st.n1 >= 0) {
          v1 = netStateData[st.n1 * 4];
          e1 = Math.min(1, Math.abs(v1) * 1.15) * st.w1;
        }
        const totalInten = Math.min(1, (e0 + e1) * globalAlpha);
        if (totalInten <= 0.015) continue;
        const vBlend = e0 + e1 > 1e-5 ? (v0 * e0 + v1 * e1) / (e0 + e1) : v0;
        const base = sIdx * FLOATS_PER_STAR;
        starData[base] = st.x;
        starData[base + 1] = st.y;
        starData[base + 2] = vBlend;
        starData[base + 3] = totalInten;
        sIdx++;
      }
      starCount = sIdx;
      renderDirty = true;
    }

    if (explicitIdle && globalAlpha <= 0.005 && !ranger.settled) {
      ranger.reset();
    }

    if (!reduced && simStatus === 'running') {
      simVisTime += dt;
    }

    // Update comet particles
    const simRunningOrPaused = globalAlpha > 0.005 && latestFrame != null;
    const cometDt = (!reduced && simStatus === 'running' && !userOpts.paused) ? dt : 0;
    const cometResult = comets.update(flowEdges, cometDt, {
      reducedMotion: reduced,
      simActive: simRunningOrPaused && userOpts.showComets,
      globalAlpha,
      speedScale: 1.0,
      bounds: getViewportBounds(2.5),
    });

    if (renderDirty || (!reduced && simStatus === 'running') || (!reduced && currentFaults.length > 0)) {
      renderer?.render({
        view,
        themeMix,
        time: simVisTime,
        reducedMotion: reduced,
        globalAlpha,
        netStateData,
        netCount: netIds.length,
        starData,
        starCount,
        effectData,
        effectCount,
        cometData: cometResult.instanceData,
        cometCount: cometResult.count,
        showStars: userOpts.showStars,
        showComets: userOpts.showComets,
        showEffects: userOpts.showEffects,
      });
      renderDirty = false;
    }

    const workMs = performance.now() - workStart;
    if (simStatus === 'running' && !reduced) {
      updateAdaptiveQuality(rawDt * 1000, workMs);
    }

    if (needsContinuousLoop()) {
      isIdle = false;
      rafId = requestAnimationFrame(tick);
    } else {
      isIdle = true;
      lastNow = 0;
    }
  };

  const wake = () => {
    renderDirty = true;
    if (!rafId && !userOpts.paused) {
      isIdle = false;
      rafId = requestAnimationFrame(tick);
    }
  };

  // Wire up subscriptions
  const unsubs = [];
  if (store && typeof store.sub === 'function') {
    unsubs.push(store.sub('view', (v) => {
      if (v) {
        view = { ...view, ...v };
        starsDirty = true;
        wake();
      }
    }));
    unsubs.push(store.sub('theme', (t) => {
      theme = t === 'day' ? 'day' : 'night';
      targetThemeMix = theme === 'day' ? 1 : 0;
      frameDirty = true;
      wake();
    }));
    unsubs.push(store.sub('sim', (s) => {
      if (!s) return;
      simState = s;
      simStatus = s.status || simStatus;
      explicitIdle = simStatus === 'idle';
      if (explicitIdle && globalAlpha <= 0.005) ranger.reset();
      frameDirty = true;
      wake();
    }));
  }

  if (bus && typeof bus.on === 'function') {
    unsubs.push(bus.on('view:changed', (v) => {
      if (v) {
        view = { ...view, ...v };
        starsDirty = true;
        wake();
      }
    }));
    unsubs.push(bus.on('theme:changed', ({ theme: t } = {}) => {
      theme = t === 'day' ? 'day' : 'night';
      targetThemeMix = theme === 'day' ? 1 : 0;
      frameDirty = true;
      wake();
    }));
    unsubs.push(bus.on('doc:loaded', ({ doc } = {}) => {
      currentDoc = doc || app.history?.doc || currentDoc;
      prevSwitchStates.clear();
      prevSwitchCurrents.clear();
      detectSwitchChanges(currentDoc);
      geomDirty = true;
      wake();
    }));
    unsubs.push(bus.on('doc:changed', ({ doc } = {}) => {
      currentDoc = doc || app.history?.doc || currentDoc;
      detectSwitchChanges(currentDoc);
      geomDirty = true;
      wake();
    }));
    unsubs.push(bus.on('sim:topology', (topo) => {
      currentTopology = topo || app.session?.topology || currentTopology;
      geomDirty = true;
      wake();
    }));
    unsubs.push(bus.on('sim:status', (s) => {
      if (!s) return;
      simStatus = s.status || simStatus;
      explicitIdle = simStatus === 'idle';
      if (explicitIdle && globalAlpha <= 0.005) ranger.reset();
      frameDirty = true;
      wake();
    }));
    unsubs.push(bus.on('sim:frame', (frame) => {
      latestFrame = frame;
      if (explicitIdle && simStatus === 'idle' && !store) {
        // Standalone harness emitting sim:frame directly without store
        simStatus = 'running';
        explicitIdle = false;
      }
      frameDirty = true;
      wake();
    }));
    unsubs.push(bus.on('editor:hover', (info) => {
      const nextNet = info?.net || null;
      const nextWire = info?.kind === 'wire' ? (info.id || null) : null;
      if (nextNet !== hoveredNet || nextWire !== hoveredWireId) {
        hoveredNet = nextNet;
        hoveredWireId = nextWire;
        frameDirty = true;
        wake();
      }
    }));
  }

  if (app.history && typeof app.history.onChange === 'function' && !bus) {
    unsubs.push(app.history.onChange((payload) => {
      currentDoc = payload?.doc || payload;
      detectSwitchChanges(currentDoc);
      geomDirty = true;
      wake();
    }));
  }

  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => {
      syncCanvasSize();
      wake();
    });
    ro.observe(isCanvasEl ? canvas : el);
  }
  const onWinResize = () => { syncCanvasSize(); wake(); };
  window.addEventListener('resize', onWinResize);

  const onMqlChange = (e) => {
    osReducedMotion = Boolean(e.matches);
    frameDirty = true;
    wake();
  };
  if (mql) {
    if (typeof mql.addEventListener === 'function') mql.addEventListener('change', onMqlChange);
    else if (typeof mql.addListener === 'function') mql.addListener(onMqlChange);
  }

  const onVisChange = () => {
    if (!document.hidden) wake();
  };
  document.addEventListener('visibilitychange', onVisChange);

  // Initial sync
  detectSwitchChanges(currentDoc);
  syncCanvasSize();
  wake();

  const api = {
    /** Voltage color legend for shell / Time River / accessibility UI. */
    legend() {
      return ranger.legend(theme);
    },

    /** Return exact mapped hex color for any voltage V in current scale + theme. */
    colorForVoltage(v) {
      return srgbToHex(sampleVoltageSrgb(ranger.normalize(v), theme));
    },

    /** List of currently detected over-rating faults with bilingual messages. */
    faults() {
      return currentFaults.map((f) => ({ ...f, msg: { ...f.msg } }));
    },

    /** Live diagnostic & performance stats. */
    stats() {
      return {
        backend: renderer?.backend || 'none',
        fps: isIdle ? 0 : fpsEstimate,
        frameTimeMs: Number(emaWorkMs.toFixed(2)),
        wires: wireMesh?.segments?.length || 0,
        segments: compiledNetGraphs?.edges?.length || 0,
        comets: comets.activeCount,
        stars: starCount,
        effects: effectCount,
        quality: typeof userOpts.quality === 'number' ? userOpts.quality : currentQuality,
        idle: isIdle,
        reducedMotion: isReducedMotion(),
        theme,
        scale: Number(ranger.scale.toFixed(3)),
      };
    },

    /** Update runtime options (quality, reducedMotion, forceCanvas2D, visibility toggles, fixedRange). */
    setOptions(opts = {}) {
      if ('forceCanvas2D' in opts && Boolean(opts.forceCanvas2D) !== userOpts.forceCanvas2D) {
        userOpts.forceCanvas2D = Boolean(opts.forceCanvas2D);
        renderer?.dispose();
        renderer = createBackendRenderer(userOpts.forceCanvas2D);
        updateBlendCss();
        geomDirty = true;
        syncCanvasSize();
      }
      if ('quality' in opts) {
        userOpts.quality = opts.quality;
        syncCanvasSize();
      }
      if ('reducedMotion' in opts) userOpts.reducedMotion = opts.reducedMotion;
      if ('showStars' in opts) userOpts.showStars = Boolean(opts.showStars);
      if ('showComets' in opts) userOpts.showComets = Boolean(opts.showComets);
      if ('showEffects' in opts) userOpts.showEffects = Boolean(opts.showEffects);
      if ('fixedRange' in opts) ranger.setFixedRange(opts.fixedRange);
      if ('paused' in opts) userOpts.paused = Boolean(opts.paused);
      frameDirty = true;
      wake();
    },

    /** Force immediate geometry + frame re-evaluation and redraw. */
    invalidate() {
      geomDirty = true;
      frameDirty = true;
      wake();
    },

    /** Clean up all listeners, timers, and GPU resources. */
    destroy() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      for (const off of unsubs) {
        if (typeof off === 'function') off();
      }
      ro?.disconnect();
      window.removeEventListener('resize', onWinResize);
      document.removeEventListener('visibilitychange', onVisChange);
      if (mql) {
        if (typeof mql.removeEventListener === 'function') mql.removeEventListener('change', onMqlChange);
        else if (typeof mql.removeListener === 'function') mql.removeListener(onMqlChange);
      }
      renderer?.dispose();
      renderer = null;
      if (!isCanvasEl && canvas.parentElement === el) {
        el.removeChild(canvas);
      }
    },
  };

  return api;
}
