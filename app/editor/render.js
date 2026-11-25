/**
 * Canvas2D Sky Renderer for `#barq-ink` (`app/editor/render.js`).
 * Renders the Grid of Stars, orthogonal wires & net hover glow, auto-junctions,
 * bitmap-cached engraved parts, rotating brass Astrolabe selection rings,
 * highlight beacons, live placement ghosts, and wire routing previews.
 */

import {
  allPinsWorld,
  buildObstacles,
  computeJunctionDots,
  partWorldBBox,
  rubberBandWire,
  screenToWorld,
  transformLocalDir,
  worldToScreen,
} from './geometry.js';
import { drawPartSymbol, resolveCanvasColors } from './symbols/index.js';
import { formatEng } from './adapter.js';
import { voltageLightColor } from './inspector.js';

export function renderSkyScene(ctx, state) {
  const {
    width,
    height,
    dpr,
    view,
    doc,
    catalog,
    connectivity,
    standard,
    theme,
    simStatus,
    hasFlow,
    latestFrame,
    topology,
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
    nowMs,
    reducedMotion,
    i18n,
  } = state;

  const styleSource = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null;
  const colors = resolveCanvasColors(theme, styleSource);

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Sky background
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, width, height);

  const zoom = view.zoom || 1;
  const pxPerGrid = zoom * 20;
  const [wMinX, wMinY] = screenToWorld([0, 0], view);
  const [wMaxX, wMaxY] = screenToWorld([width, height], view);

  // 2. Grid of Stars (DESIGN.md §2: tiny dots, no graph-paper lines)
  drawStarGrid(ctx, { width, height, view, wMinX, wMinY, wMaxX, wMaxY, colors, pxPerGrid });

  // Switch to world coordinate transform
  ctx.save();
  ctx.scale(pxPerGrid, pxPerGrid);
  ctx.translate(-view.x, -view.y);

  const parts = doc?.parts ?? [];
  const wires = doc?.wires ?? [];

  // 3. Empty sky calm astrolabe engraving
  if (parts.length === 0 && wires.length === 0 && !placeGhost && !wireDraft) {
    drawEmptySkyFigure(ctx, colors, i18n, width, height, view);
  }

  // Build effective part list (incorporating live drag move preview & interactive overrides)
  const effectiveParts = parts.map((p) => {
    let ep = state.getEffectivePart ? state.getEffectivePart(p) : p;
    if (dragMoveState && selectionSet.has(p.id) && !p.locked) {
      ep = { ...ep, x: ep.x + dragMoveState.dx, y: ep.y + dragMoveState.dy };
    }
    return ep;
  });

  // Build rubber-banded preview map for wires while dragging parts
  let movedPinMap = null;
  let rubberObstacles = null;
  if (dragMoveState && (dragMoveState.dx !== 0 || dragMoveState.dy !== 0)) {
    movedPinMap = new Map();
    for (const p of parts) {
      if (!selectionSet.has(p.id) || p.locked) continue;
      const def = catalog?.part?.(p.type);
      if (!def?.pins) continue;
      const movedP = effectiveParts.find((ep) => ep.id === p.id);
      const oldPins = allPinsWorld(p, def);
      const newPins = allPinsWorld(movedP, def);
      for (let i = 0; i < oldPins.length; i++) {
        movedPinMap.set(`${oldPins[i].x},${oldPins[i].y}`, [newPins[i].x, newPins[i].y]);
      }
    }
    rubberObstacles = buildObstacles({ parts: effectiveParts }, catalog);
  }

  // Compute effective wires (moved, rubber-banded, or segment-dragged) once per frame
  const effectiveWires = wires.map((w) => {
    let pts = w.points;
    if (dragMoveState && selectionSet.has(w.id)) {
      pts = pts.map(([x, y]) => [x + dragMoveState.dx, y + dragMoveState.dy]);
    } else if (movedPinMap) {
      pts = rubberBandWire(w, movedPinMap, rubberObstacles);
    } else if (dragWireSegState && dragWireSegState.wireId === w.id) {
      pts = dragWireSegState.previewPoints;
    }
    return { w, pts };
  });

  // Exact grid coincidence check for pin dots (indexed O(P + W) for 500+ parts at 60 fps)
  const gridPinWireCheck = buildGridOccupancy(effectiveParts, effectiveWires, catalog);

  // Digital net state lookup & node voltage lookup from latestFrame
  const { netV, netDig } = extractFrameMaps(latestFrame, topology);

  // 4. Wires
  const wireStrokeUnits = (simStatus !== 'idle' && hasFlow ? 1.1 : 1.55) / pxPerGrid;
  const highlightSet = highlightState?.ids || new Set();
  const isFlowActive = simStatus !== 'idle' && hasFlow;

  for (const { w, pts } of effectiveWires) {
    if (!pts || pts.length < 2) continue;

    // Frustum culling per wire bbox
    if (!polylineIntersectsBounds(pts, wMinX - 2, wMinY - 2, wMaxX + 2, wMaxY + 2)) continue;

    const netId = connectivity?.wireNet?.[w.id];
    const isSelected = selectionSet.has(w.id);
    const isNetHovered = hoveredNet && netId === hoveredNet;
    const isHighlighted = highlightSet.has(w.id) || (netId && highlightSet.has(netId));

    // Glow halo when selected, hovered-net, or highlighted
    if (isSelected || isNetHovered || isHighlighted) {
      ctx.save();
      ctx.strokeStyle = isHighlighted ? colors.strokeBright : colors.stroke;
      ctx.globalAlpha = isSelected ? 0.34 : 0.28;
      ctx.lineWidth = (isSelected ? 7 : 6) / pxPerGrid;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      strokePolyline(ctx, pts);
      ctx.restore();
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (isSelected || isNetHovered || isHighlighted) {
      ctx.strokeStyle = colors.strokeBright;
      ctx.lineWidth = 2.2 / pxPerGrid;
      ctx.globalAlpha = 1;
    } else if (isFlowActive) {
      // Subtle under-stroke beneath A07 WebGL2 comets/voltage glow
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = wireStrokeUnits;
      ctx.globalAlpha = 0.25;
    } else {
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = wireStrokeUnits;
      ctx.globalAlpha = 0.78;
    }
    strokePolyline(ctx, pts);
    ctx.restore();

    // Segment midpoint & vertex handles on single selected wire
    if (isSelected && selectionSet.size === 1) {
      ctx.save();
      ctx.fillStyle = colors.strokeBright;
      ctx.strokeStyle = colors.bg;
      ctx.lineWidth = 1 / pxPerGrid;
      const r = 3.2 / pxPerGrid;
      for (let i = 0; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2;
        const my = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.fillRect(mx - r, my - r, r * 2, r * 2);
      }
      ctx.restore();
    }
  }

  // 5. Auto-junction dots
  const junctions = computeJunctionDots({ parts: effectiveParts, wires }, catalog, dragMoveState ? null : connectivity);
  if (junctions.length > 0) {
    const jr = Math.max(0.14, 3.3 / pxPerGrid);
    ctx.save();
    for (const [jx, jy] of junctions) {
      if (jx < wMinX - 1 || jx > wMaxX + 1 || jy < wMinY - 1 || jy > wMaxY + 1) continue;
      ctx.beginPath();
      ctx.arc(jx, jy, jr, 0, Math.PI * 2);
      ctx.fillStyle = colors.stroke;
      ctx.fill();
    }
    ctx.restore();
  }

  // 6. Parts (culled & bitmap-cached!)
  const hoverPin = hoveredHit?.kind === 'pin' ? hoveredHit : null;
  for (const part of effectiveParts) {
    const def = catalog?.part?.(part.type);
    if (!def) continue;
    const box = partWorldBBox(part, def);
    if (box.x + box.w + 3 < wMinX || box.x - 3 > wMaxX || box.y + box.h + 3 < wMinY || box.y - 3 > wMaxY) {
      continue;
    }

    // Determine digital state for LOGICOUT if connected
    let netDigitalVal;
    if (part.type === 'LOGICOUT') {
      const nid = connectivity?.pinNet?.[`${part.id}.a`];
      if (nid) netDigitalVal = netDig.get(nid);
    }

    // Determine if a LABEL's flag direction collides with a wire stub or another part's body -> lift cleanly
    let labelLift = false;
    if (part.type === 'LABEL') {
      const [dx, dy] = transformLocalDir(1, 0, part);
      const probeX = part.x + dx * 0.5;
      const probeY = part.y + dy * 0.5;
      const bodyProbeX = part.x + dx * 1.1;
      const bodyProbeY = part.y + dy * 1.1;
      labelLift = effectiveWires.some(({ pts }) => {
        for (let i = 0; i < (pts?.length ?? 0) - 1; i++) {
          const [ax, ay] = pts[i];
          const [bx, by] = pts[i + 1];
          const minX = Math.min(ax, bx), maxX = Math.max(ax, bx);
          const minY = Math.min(ay, by), maxY = Math.max(ay, by);
          if (probeX >= minX - 0.05 && probeX <= maxX + 0.05 && probeY >= minY - 0.05 && probeY <= maxY + 0.05) {
            return true;
          }
        }
        return false;
      }) || effectiveParts.some((other) => {
        if (other.id === part.id || other.type === 'LABEL') return false;
        const oDef = catalog?.part?.(other.type);
        const oBox = partWorldBBox(other, oDef);
        return bodyProbeX > oBox.x + 0.15 && bodyProbeX < oBox.x + oBox.w - 0.15 &&
               bodyProbeY > oBox.y + 0.15 && bodyProbeY < oBox.y + oBox.h - 0.15;
      });
    }

    drawPartSymbol(ctx, part, def, {
      standard,
      colors,
      zoom,
      dpr,
      selected: selectionSet.has(part.id),
      connectedPinKeys: gridPinWireCheck,
      hoverPin,
      displayVal: latestFrame?.display?.[part.id],
      netDigitalVal,
      interactiveActive: interactiveActiveId === part.id,
      labelLift,
      nowMs,
      reducedMotion,
    });
  }

  // 7. Astrolabe Selection Rings (DESIGN.md §2: rotating brass dial, 8s/turn)
  const spinAngle = reducedMotion ? 0 : ((nowMs / 1000) * (Math.PI * 2)) / 8;
  for (const part of effectiveParts) {
    if (!selectionSet.has(part.id)) continue;
    const def = catalog?.part?.(part.type);
    if (!def) continue;
    drawAstrolabeRing(ctx, part, def, colors, pxPerGrid, spinAngle);
  }

  // 8. Highlight Beacons (API highlight(ids, { style }))
  if (highlightState && highlightState.ids.size > 0) {
    const pulseT = reducedMotion ? 0.5 : (Math.sin((nowMs / 180)) * 0.5 + 0.5);
    for (const part of effectiveParts) {
      if (!highlightState.ids.has(part.id)) continue;
      const def = catalog?.part?.(part.type);
      const box = partWorldBBox(part, def);
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      const baseR = Math.hypot(box.w, box.h) * 0.55 + 0.4;
      const r = highlightState.style === 'pulse' ? baseR + pulseT * 0.45 : baseR + 0.25;
      ctx.save();
      ctx.strokeStyle = colors.strokeBright;
      ctx.lineWidth = 2.2 / pxPerGrid;
      ctx.globalAlpha = highlightState.style === 'pulse' ? 0.55 + 0.45 * (1 - pulseT) : 0.9;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 9. Active Wire Tool Preview
  if (wireDraft && wireDraft.previewPoints?.length >= 2) {
    ctx.save();
    ctx.strokeStyle = colors.strokeBright;
    ctx.lineWidth = 2 / pxPerGrid;
    ctx.setLineDash([0.28, 0.18]);
    strokePolyline(ctx, wireDraft.previewPoints);
    ctx.setLineDash([]);
    const endPt = wireDraft.previewPoints[wireDraft.previewPoints.length - 1];
    ctx.beginPath();
    ctx.arc(endPt[0], endPt[1], 0.24, 0, Math.PI * 2);
    ctx.fillStyle = colors.strokeBright;
    ctx.fill();
    ctx.restore();
  }

  // 10. Place Ghost Preview
  if (placeGhost && placeGhost.def) {
    const ghostPart = {
      id: placeGhost.def.prefix,
      type: placeGhost.type,
      x: placeGhost.x,
      y: placeGhost.y,
      rot: placeGhost.rot || 0,
      mirror: Boolean(placeGhost.mirror),
      params: Object.fromEntries((placeGhost.def.params || []).map((p) => [p.key, p.default])),
    };
    drawPartSymbol(ctx, ghostPart, placeGhost.def, {
      standard,
      colors,
      zoom,
      dpr,
      ghost: true,
      connectedPinKeys: new Set(),
    });
    // Magnetic pin crosshairs on ghost
    const gPins = allPinsWorld(ghostPart, placeGhost.def);
    ctx.save();
    ctx.strokeStyle = colors.strokeBright;
    ctx.lineWidth = 1.2 / pxPerGrid;
    for (const gp of gPins) {
      if (gridPinWireCheck.has(`${gp.x},${gp.y}`) || isPointOnWire(wires, gp.x, gp.y)) {
        ctx.beginPath();
        ctx.arc(gp.x, gp.y, 0.34, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 11. Keyboard accessibility grid cursor
  if (kbdCursor?.visible) {
    ctx.save();
    ctx.strokeStyle = colors.strokeBright;
    ctx.lineWidth = 1.25 / pxPerGrid;
    const cx = kbdCursor.x;
    const cy = kbdCursor.y;
    const arm = 0.45;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy); ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm); ctx.lineTo(cx, cy + arm);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 12. Marquee Selection Box
  if (marqueeState) {
    const mx = Math.min(marqueeState.x0, marqueeState.x1);
    const my = Math.min(marqueeState.y0, marqueeState.y1);
    const mw = Math.abs(marqueeState.x1 - marqueeState.x0);
    const mh = Math.abs(marqueeState.y1 - marqueeState.y0);
    ctx.save();
    ctx.fillStyle = theme === 'day' ? 'rgba(138, 100, 36, 0.10)' : 'rgba(200, 161, 90, 0.09)';
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeStyle = colors.stroke;
    ctx.lineWidth = 1.2 / pxPerGrid;
    ctx.setLineDash([0.24, 0.16]);
    ctx.strokeRect(mx, my, mw, mh);
    ctx.restore();
  }

  ctx.restore(); // end world transform

  // 13. Floating Hover Net / Live Voltage Badge (in crisp CSS px)
  if (hoveredNet && hoveredHit?.world && !dragMoveState && !marqueeState) {
    const [sx, sy] = worldToScreen(hoveredHit.world, view);
    const v = netV.get(hoveredNet);
    const d = netDig.get(hoveredNet);
    const digStr = d !== undefined && d !== 255 ? ` · ${['0', '1', 'X', 'Z'][d] ?? d}` : '';
    const vStr = Number.isFinite(v) ? ` · ${formatEng(v, 'V')}` : '';
    const label = `${hoveredNet}${vStr}${digStr}`;

    ctx.save();
    ctx.font = '600 11px "JetBrains Mono", monospace';
    const tw = ctx.measureText(label).width;
    const bx = Math.min(width - tw - 28, Math.max(8, sx + 14));
    const by = Math.max(12, sy - 26);
    const bw = tw + 20;
    const bh = 22;

    ctx.fillStyle = colors.panel;
    ctx.strokeStyle = colors.stroke;
    ctx.lineWidth = 1;
    roundRectPath(ctx, bx, by, bw, bh, 6);
    ctx.fill();
    ctx.stroke();

    // Small perceptual voltage dot
    ctx.beginPath();
    ctx.arc(bx + 9, by + bh / 2, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = Number.isFinite(v) ? voltageLightColor(v, theme) : colors.stroke;
    ctx.fill();

    ctx.fillStyle = colors.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 16, by + bh / 2 + 0.5);
    ctx.restore();
  }

  ctx.restore(); // end DPR transform
}

function drawStarGrid(ctx, { width, height, view, wMinX, wMinY, wMaxX, wMaxY, colors, pxPerGrid }) {
  const zoom = view.zoom || 1;
  const step = zoom < 0.42 ? 4 : zoom < 0.68 ? 2 : 1;
  const startX = Math.floor(wMinX / step) * step;
  const endX = Math.ceil(wMaxX / step) * step;
  const startY = Math.floor(wMinY / step) * step;
  const endY = Math.ceil(wMaxY / step) * step;

  const isDay = colors.themeKey === 'day';
  const minorColor = isDay ? 'rgba(27, 26, 23, 0.21)' : 'rgba(233, 228, 216, 0.16)';
  const majorColor = isDay ? 'rgba(138, 100, 36, 0.34)' : 'rgba(200, 161, 90, 0.30)';

  ctx.save();
  ctx.fillStyle = minorColor;
  for (let gx = startX; gx <= endX; gx += step) {
    const sx = (gx - view.x) * pxPerGrid;
    if (sx < -2 || sx > width + 2) continue;
    const rx = Math.round(sx);
    const majorX = gx % 5 === 0;
    for (let gy = startY; gy <= endY; gy += step) {
      if (majorX && gy % 5 === 0) continue;
      const sy = (gy - view.y) * pxPerGrid;
      if (sy < -2 || sy > height + 2) continue;
      ctx.fillRect(rx, Math.round(sy), 1, 1);
    }
  }

  // Subtle brass major constellation stars every 5 cells
  const majorStep = 5;
  const mStartX = Math.floor(wMinX / majorStep) * majorStep;
  const mStartY = Math.floor(wMinY / majorStep) * majorStep;
  ctx.fillStyle = majorColor;
  for (let gx = mStartX; gx <= wMaxX; gx += majorStep) {
    const sx = Math.round((gx - view.x) * pxPerGrid);
    if (sx < -2 || sx > width + 2) continue;
    for (let gy = mStartY; gy <= wMaxY; gy += majorStep) {
      const sy = Math.round((gy - view.y) * pxPerGrid);
      if (sy < -2 || sy > height + 2) continue;
      ctx.fillRect(sx - 0.5, sy - 0.5, 1.8, 1.8);
    }
  }
  ctx.restore();
}

function drawAstrolabeRing(ctx, part, def, colors, pxPerGrid, spinAngle) {
  const box = partWorldBBox(part, def);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const r = Math.max(box.w, box.h) * 0.54 + 0.55;

  ctx.save();
  ctx.translate(cx, cy);

  // Soft inner glow halo
  ctx.strokeStyle = colors.stroke;
  ctx.globalAlpha = 0.24;
  ctx.lineWidth = 4 / pxPerGrid;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.rotate(spinAngle);
  ctx.globalAlpha = 0.92;
  ctx.strokeStyle = colors.strokeBright;
  ctx.lineWidth = 1.25 / pxPerGrid;

  // Main brass ring
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // Inner concentric hairline ring
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 0.85 / pxPerGrid;
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.14, 0, Math.PI * 2);
  ctx.stroke();

  // 24 precision astrolabe degree ticks + 4 cardinal notches
  ctx.globalAlpha = 0.9;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const isCardinal = i % 6 === 0;
    const len = isCardinal ? 0.22 : i % 2 === 0 ? 0.13 : 0.08;
    ctx.lineWidth = (isCardinal ? 1.5 : 0.9) / pxPerGrid;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r - len * 0.5), Math.sin(a) * (r - len * 0.5));
    ctx.lineTo(Math.cos(a) * (r + len * 0.7), Math.sin(a) * (r + len * 0.7));
    ctx.stroke();
  }

  ctx.restore();
}

function drawEmptySkyFigure(ctx, colors, i18n, width, height, view) {
  const [cx, cy] = screenToWorld([width / 2, height / 2], view);
  const pxPerGrid = (view.zoom || 1) * 20;

  ctx.save();
  ctx.translate(cx, cy - 1);
  ctx.strokeStyle = colors.hairline;
  ctx.lineWidth = 1.2 / pxPerGrid;

  // Concentric astrolabe rings
  ctx.beginPath();
  ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([0.18, 0.18]);
  ctx.beginPath();
  ctx.arc(0, 0, 2.3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Minimal brass lightning mark in center
  ctx.strokeStyle = colors.stroke;
  ctx.lineWidth = 1.6 / pxPerGrid;
  ctx.beginPath();
  ctx.moveTo(0.35, -1.15);
  ctx.lineTo(-0.55, 0.15);
  ctx.lineTo(0.1, 0.15);
  ctx.lineTo(-0.35, 1.15);
  ctx.lineTo(0.55, -0.15);
  ctx.lineTo(-0.1, -0.15);
  ctx.closePath();
  ctx.stroke();

  ctx.scale(1 / pxPerGrid, 1 / pxPerGrid);
  ctx.textAlign = 'center';
  ctx.fillStyle = colors.ink;
  ctx.font = '600 15px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(i18n.t('canvas.empty.title'), 0, 3.2 * pxPerGrid + 24);
  ctx.fillStyle = colors.ink2;
  ctx.font = '400 13px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(i18n.t('canvas.empty.subtitle'), 0, 3.2 * pxPerGrid + 48);
  ctx.restore();
}

function buildGridOccupancy(parts, effectiveWires, catalog) {
  const pointSet = new Map();
  const horizByY = new Map();
  const vertByX = new Map();

  const bump = (x, y) => {
    const k = `${x},${y}`;
    pointSet.set(k, (pointSet.get(k) ?? 0) + 1);
  };

  for (const item of effectiveWires) {
    const pts = item.pts ?? item.points ?? [];
    for (let i = 0; i < pts.length; i++) {
      bump(Math.round(pts[i][0]), Math.round(pts[i][1]));
      if (i < pts.length - 1) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        if (ay === by) {
          let list = horizByY.get(ay);
          if (!list) { list = []; horizByY.set(ay, list); }
          list.push([Math.min(ax, bx), Math.max(ax, bx)]);
        } else if (ax === bx) {
          let list = vertByX.get(ax);
          if (!list) { list = []; vertByX.set(ax, list); }
          list.push([Math.min(ay, by), Math.max(ay, by)]);
        }
      }
    }
  }

  for (const p of parts) {
    const def = catalog?.part?.(p.type);
    if (!def?.pins) continue;
    for (const pin of allPinsWorld(p, def)) {
      bump(pin.x, pin.y);
    }
  }

  const hitsWireSeg = (x, y) => {
    const hs = horizByY.get(y);
    if (hs) {
      for (let i = 0; i < hs.length; i++) {
        if (x >= hs[i][0] && x <= hs[i][1]) return true;
      }
    }
    const vs = vertByX.get(x);
    if (vs) {
      for (let i = 0; i < vs.length; i++) {
        if (y >= vs[i][0] && y <= vs[i][1]) return true;
      }
    }
    return false;
  };

  const connected = new Set();
  for (const p of parts) {
    const def = catalog?.part?.(p.type);
    if (!def?.pins) continue;
    for (const pin of allPinsWorld(p, def)) {
      const k = `${pin.x},${pin.y}`;
      if ((pointSet.get(k) ?? 0) >= 2 || hitsWireSeg(pin.x, pin.y)) {
        connected.add(`${p.id}.${pin.id}`);
        connected.add(k);
      }
    }
  }
  return connected;
}

function isPointOnWire(wires, x, y) {
  for (const w of wires) {
    const pts = w.points ?? [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const minX = Math.min(ax, bx), maxX = Math.max(ax, bx);
      const minY = Math.min(ay, by), maxY = Math.max(ay, by);
      if (ax === bx && x === ax && y >= minY && y <= maxY) return true;
      if (ay === by && y === ay && x >= minX && x <= maxX) return true;
    }
  }
  return false;
}

function polylineIntersectsBounds(pts, minX, minY, maxX, maxY) {
  let pMinX = Infinity, pMinY = Infinity, pMaxX = -Infinity, pMaxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < pMinX) pMinX = x;
    if (y < pMinY) pMinY = y;
    if (x > pMaxX) pMaxX = x;
    if (y > pMaxY) pMaxY = y;
  }
  return pMaxX >= minX && pMinX <= maxX && pMaxY >= minY && pMinY <= maxY;
}

function strokePolyline(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function extractFrameMaps(frame, topo) {
  const netV = new Map();
  const netDig = new Map();
  if (!frame || !topo?.nets) return { netV, netDig };
  for (let i = 0; i < topo.nets.length; i++) {
    const nid = topo.nets[i];
    if (frame.v && i < frame.v.length) netV.set(nid, frame.v[i]);
    if (frame.dig && i < frame.dig.length && frame.dig[i] !== 255) netDig.set(nid, frame.dig[i]);
  }
  return { netV, netDig };
}
