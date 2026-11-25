/**
 * Current comet particle simulation & GPU instance packer for BARQ Flow.
 *
 * Implements:
 *   - Logarithmic speed and linear-density scaling: density ∝ log|I|, speed ∝ log|I|
 *   - Zero comets when |I| < I_MIN (wire still glows its voltage)
 *   - Seamless edge-to-edge handoff across bends, T-junctions, and 2-pin part bridges
 *   - Budget capping up to maxComets while preserving proportional log|I| distribution
 *   - Reduced-motion static mode
 *
 * Pure ES module (Node 22 compatible, zero DOM).
 */

export const I_MIN = 1e-7; // 0.1 uA floor below which current is treated as zero
export const MAX_COMETS = 4096;
export const FLOATS_PER_COMET = 8; // x, y, size, vNorm, dx, dy, tailLen, alpha

/**
 * Perceptual log10 magnitude above I_MIN.
 * 1 uA -> 1.0, 100 uA -> 3.0, 10 mA -> 5.0, 1 A -> 7.0.
 */
export function currentLogMag(absI) {
  if (!Number.isFinite(absI) || absI <= I_MIN) return 0;
  return Math.log10(absI / I_MIN);
}

/** World grid units per second. */
export function cometSpeedFromCurrent(absI, speedScale = 1.0) {
  const m = currentLogMag(absI);
  if (m <= 0) return 0;
  return (0.45 + 0.85 * m) * speedScale;
}

/** Comets per world grid unit (monotonic in log|I|, gently compressed at fault currents so comets stay distinct). */
export function cometDensityFromCurrent(absI) {
  const m = currentLogMag(absI);
  if (m <= 0) return 0;
  return m <= 6.0 ? 0.13 + 0.145 * m : 1.0 + 0.045 * (m - 6.0);
}

/** Tail length in world grid units (~6-12 px at zoom 1). */
export function cometTailFromCurrent(absI) {
  const m = currentLogMag(absI);
  if (m <= 0) return 0;
  return Math.min(0.64, 0.28 + 0.048 * m);
}

/**
 * Create a stateful comet particle system.
 * @param {{ maxComets?: number }} [opts]
 */
export function createCometSystem(opts = {}) {
  const capacity = Math.min(MAX_COMETS, Math.max(64, opts.maxComets || 2400));
  let activeBudget = capacity;

  // Particle pool stored in parallel typed/object arrays for minimal GC
  const pActive = new Uint8Array(capacity);
  const pEdge = new Int32Array(capacity).fill(-1);
  const pPos = new Float64Array(capacity); // arc-length along oriented edge [0..len]
  const pSign = new Int8Array(capacity); // +1 or -1 relative to base edge orientation
  const pFade = new Float32Array(capacity); // 0..1 smooth fade in/out
  const pDying = new Uint8Array(capacity);
  const pNext = new Int32Array(capacity).fill(-1);
  const freeStack = [];
  for (let i = capacity - 1; i >= 0; i--) freeStack.push(i);

  const instanceData = new Float32Array(capacity * FLOATS_PER_COMET);
  let activeCount = 0;
  let edgeStates = [];
  let edgeHead = new Int32Array(0);
  const slotTmpIds = [];
  const outgoingByNode = new Map();
  let prngState = 0x13579bdf;

  const nextRand = () => {
    prngState = (prngState * 1664525 + 1013904223) >>> 0;
    return prngState / 4294967296;
  };

  const allocParticle = (edgeIdx, pos, sign, fade = 1) => {
    if (freeStack.length === 0) return -1;
    const id = freeStack.pop();
    pActive[id] = 1;
    pEdge[id] = edgeIdx;
    pPos[id] = pos;
    pSign[id] = sign;
    pFade[id] = fade;
    pDying[id] = 0;
    return id;
  };

  const freeParticle = (id) => {
    if (!pActive[id]) return;
    pActive[id] = 0;
    pEdge[id] = -1;
    pDying[id] = 0;
    pNext[id] = -1;
    freeStack.push(id);
  };

  return {
    get capacity() {
      return capacity;
    },
    get activeCount() {
      return activeCount;
    },
    get instanceData() {
      return instanceData;
    },

    setBudget(budget) {
      activeBudget = Math.max(64, Math.min(capacity, Math.floor(budget)));
    },

    reset() {
      for (let i = 0; i < capacity; i++) {
        if (pActive[i]) freeParticle(i);
      }
      edgeStates = [];
      edgeHead.fill(-1);
      outgoingByNode.clear();
      activeCount = 0;
    },

    /**
     * Synchronize flow edges and update particle positions/counts.
     *
     * @param {Array<{
     *   x0:number, y0:number, x1:number, y1:number, len:number,
     *   uKey:string, vKey:string, current:number,
     *   vNormA?:number, vNormB?:number, vNorm?:number, isPart?:boolean
     * }>} edges
     * @param {number} dt Wall delta seconds
     * @param {{ reducedMotion?:boolean, speedScale?:number, simActive?:boolean, globalAlpha?:number }} [opts]
     * @returns {{ count:number, instanceData:Float32Array, desiredTotal:number }}
     */
    update(edges, dt, options = {}) {
      const reducedMotion = Boolean(options.reducedMotion);
      const speedScale = options.speedScale ?? 1.0;
      const simActive = options.simActive ?? true;
      const globalAlpha = options.globalAlpha ?? 1.0;

      if (!simActive || !edges || edges.length === 0 || globalAlpha <= 0.005) {
        if (activeCount > 0) this.reset();
        return { count: 0, instanceData, desiredTotal: 0 };
      }

      const topologyChanged = edges.length !== edgeStates.length;
      if (topologyChanged) {
        this.reset();
        edgeStates = new Array(edges.length);
        edgeHead = new Int32Array(edges.length).fill(-1);
      } else {
        edgeHead.fill(-1);
      }

      outgoingByNode.clear();
      let desiredTotal = 0;

      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const I = e.current || 0;
        const absI = Math.abs(I);
        const active = absI > I_MIN && e.len > 1e-5;
        const sign = I >= 0 ? 1 : -1;
        const sx = sign > 0 ? e.x0 : e.x1;
        const sy = sign > 0 ? e.y0 : e.y1;
        const ex = sign > 0 ? e.x1 : e.x0;
        const ey = sign > 0 ? e.y1 : e.y0;
        const startKey = sign > 0 ? e.uKey : e.vKey;
        const endKey = sign > 0 ? e.vKey : e.uKey;
        const dx = (ex - sx) / Math.max(e.len, 1e-6);
        const dy = (ey - sy) / Math.max(e.len, 1e-6);

        const speed = active ? cometSpeedFromCurrent(absI, speedScale) : 0;
        const density = active ? cometDensityFromCurrent(absI) : 0;
        const rawDesired = active ? e.len * density : 0;
        desiredTotal += rawDesired;

        const prev = edgeStates[i];
        const state = prev || {
          idx: i,
          count: 0,
          desired: 0,
          phase: (i * 0.61803398875) % 1,
          sign,
          hasIncoming: false,
          outCursor: 0,
        };

        state.x0 = sx;
        state.y0 = sy;
        state.x1 = ex;
        state.y1 = ey;
        state.dx = dx;
        state.dy = dy;
        state.len = e.len;
        state.startKey = startKey;
        state.endKey = endKey;
        state.absI = absI;
        state.active = active;
        state.speed = speed;
        state.rawDesired = rawDesired;
        state.tailLen = active ? cometTailFromCurrent(absI) : 0;
        state.vNormA = sign > 0 ? (e.vNormA ?? e.vNorm ?? 0) : (e.vNormB ?? e.vNorm ?? 0);
        state.vNormB = sign > 0 ? (e.vNormB ?? e.vNorm ?? 0) : (e.vNormA ?? e.vNorm ?? 0);
        state.isPart = Boolean(e.isPart);
        state.prevSign = prev ? prev.sign : sign;
        state.sign = sign;
        state.hasIncoming = false;
        state.straightIn = false;
        state.count = 0;

        edgeStates[i] = state;

        if (active) {
          let list = outgoingByNode.get(startKey);
          if (!list) {
            list = [];
            outgoingByNode.set(startKey, list);
          }
          list.push(state);
        }
      }

      // Mark edges that receive incoming flow and whether an incoming edge is collinear
      for (let i = 0; i < edgeStates.length; i++) {
        const st = edgeStates[i];
        if (!st.active) continue;
        const outs = outgoingByNode.get(st.endKey);
        if (outs) {
          for (let k = 0; k < outs.length; k++) {
            outs[k].hasIncoming = true;
            if (!st.isPart && !outs[k].isPart && (st.dx * outs[k].dx + st.dy * outs[k].dy) > 0.92) {
              outs[k].straightIn = true;
            }
          }
        }
      }

      // Scale desired counts uniformly when total exceeds activeBudget
      const budgetScale = desiredTotal > activeBudget ? activeBudget / desiredTotal : 1.0;
      for (let i = 0; i < edgeStates.length; i++) {
        edgeStates[i].desired = edgeStates[i].rawDesired * budgetScale;
      }

      const stepDt = reducedMotion ? 0 : Math.max(0, Math.min(0.08, dt));
      let totalActive = 0;

      // Step existing particles & handle sign reversals / seamless edge handoff
      for (let id = 0; id < capacity; id++) {
        if (!pActive[id]) continue;
        const ei = pEdge[id];
        if (ei < 0 || ei >= edgeStates.length) {
          freeParticle(id);
          continue;
        }
        let st = edgeStates[ei];
        if (!st.active) {
          if (stepDt === 0) {
            freeParticle(id);
            continue;
          }
          pDying[id] = 1;
        } else if (pDying[id] && stepDt === 0) {
          pDying[id] = 0;
          pFade[id] = 1;
        }

        // Handle smooth AC reversal without teleporting
        if (pSign[id] !== st.sign) {
          pPos[id] = Math.max(0, Math.min(st.len, st.len - pPos[id]));
          pSign[id] = st.sign;
        }

        if (pDying[id]) {
          pFade[id] -= Math.max(0.05, stepDt * 6);
          if (pFade[id] <= 0) {
            freeParticle(id);
            continue;
          }
        } else if (pFade[id] < 1) {
          pFade[id] = Math.min(1, pFade[id] + (stepDt > 0 ? stepDt * 6 : 1));
        }

        if (stepDt > 0 && st.active) {
          pPos[id] += st.speed * stepDt;
          let hops = 0;
          while (pPos[id] >= st.len && hops < 8) {
            const overshoot = pPos[id] - st.len;
            const outs = outgoingByNode.get(st.endKey);
            if (!outs || outs.length === 0) {
              // Reached terminal sink node
              freeParticle(id);
              st = null;
              break;
            }
            const nextEdge = pickOutgoingEdge(outs, st);
            if (!nextEdge) {
              freeParticle(id);
              st = null;
              break;
            }
            const remTime = overshoot / Math.max(st.speed, 1e-6);
            pEdge[id] = nextEdge.idx;
            pSign[id] = nextEdge.sign;
            pPos[id] = Math.min(nextEdge.len * 0.995, remTime * nextEdge.speed);
            st = nextEdge;
            hops++;
          }
          if (st && pPos[id] >= st.len) {
            pPos[id] = pPos[id] % Math.max(st.len, 1e-4);
          }
        } else if (st && pPos[id] > st.len) {
          pPos[id] = pPos[id] % Math.max(st.len, 1e-4);
        }

        if (st && pActive[id]) {
          const idx = st.idx;
          pNext[id] = edgeHead[idx];
          edgeHead[idx] = id;
          st.count++;
          totalActive++;
        }
      }

      // Maintain organic non-overlapping spacing on multi-comet edges during motion
      if (stepDt > 0) {
        for (let i = 0; i < edgeStates.length; i++) {
          const st = edgeStates[i];
          if (!st.active || st.count < 2) continue;
          slotTmpIds.length = 0;
          for (let pid = edgeHead[i]; pid !== -1; pid = pNext[pid]) {
            slotTmpIds.push(pid);
          }
          if (slotTmpIds.length < 2) continue;
          slotTmpIds.sort((a, b) => pPos[a] - pPos[b]);
          const minGap = Math.min(0.72, (st.len * 0.72) / slotTmpIds.length);
          for (let k = slotTmpIds.length - 2; k >= 0; k--) {
            const lead = slotTmpIds[k + 1];
            const trail = slotTmpIds[k];
            const gap = pPos[lead] - pPos[trail];
            if (gap < minGap) {
              pPos[trail] = Math.max(0.01, pPos[lead] - minGap * 0.65 - gap * 0.35);
            }
          }
        }
      }

      // Populate newly active edges with jittered spacing & fill deficits in open gaps
      let seedErr = 0.5;
      for (let i = 0; i < edgeStates.length; i++) {
        const st = edgeStates[i];
        if (!st.active || st.desired <= 0) continue;

        if (st.count === 0 && (st.desired >= 0.45 || (!st.hasIncoming && st.desired >= 0.18))) {
          const desiredWithErr = st.desired + seedErr;
          let targetN = Math.floor(desiredWithErr);
          seedErr = desiredWithErr - targetN;
          if (targetN === 0 && !st.hasIncoming && st.desired >= 0.18) targetN = 1;
          const capRemain = Math.max(0, Math.min(freeStack.length, activeBudget - totalActive));
          targetN = Math.min(targetN, capRemain);
          for (let k = 0; k < targetN; k++) {
            const u = (k + 0.22 + 0.56 * nextRand()) / targetN;
            const id = allocParticle(i, Math.min(st.len * 0.99, u * st.len), st.sign, 1);
            if (id < 0) break;
            pNext[id] = edgeHead[i];
            edgeHead[i] = id;
            st.count++;
            totalActive++;
          }
        } else if ((!reducedMotion || dt === 0) && st.count < st.desired - 0.35 && totalActive < activeBudget && freeStack.length > 0) {
          // Top up deficits inside largest open gap so comets never pile onto each other
          const deficit = st.desired - st.count;
          const capRemain = Math.max(0, Math.min(freeStack.length, activeBudget - totalActive));
          const maxAdd = stepDt === 0 ? Math.ceil(deficit) : 2;
          const toSpawn = Math.min(Math.ceil(deficit), maxAdd, capRemain);
          for (let k = 0; k < toSpawn; k++) {
            const spawnPos = pickOpenGapPos(st, edgeHead[i], pNext, pPos, nextRand);
            if (spawnPos < 0) break;
            const fade = stepDt === 0 ? 1 : (!st.hasIncoming ? 0.35 : 0.14);
            const id = allocParticle(i, spawnPos, st.sign, fade);
            if (id < 0) break;
            pNext[id] = edgeHead[i];
            edgeHead[i] = id;
            st.count++;
            totalActive++;
          }
        }
      }

      // Trim severe excess if current dropped sharply
      if (activeBudget > 0) {
        for (let id = 0; id < capacity; id++) {
          if (!pActive[id] || pDying[id]) continue;
          const st = edgeStates[pEdge[id]];
          if (st && st.count > st.desired + 1.8) {
            st.count--;
            if (stepDt === 0) {
              freeParticle(id);
            } else {
              pDying[id] = 1;
            }
          }
        }
      }

      // Pack GPU instance buffer (with optional viewport bounds culling)
      const bounds = options.bounds;
      const hasBounds = Boolean(bounds);
      const bMinX = hasBounds ? bounds.minX : -1e9;
      const bMaxX = hasBounds ? bounds.maxX : 1e9;
      const bMinY = hasBounds ? bounds.minY : -1e9;
      const bMaxY = hasBounds ? bounds.maxY : 1e9;

      let outIdx = 0;
      for (let id = 0; id < capacity; id++) {
        if (!pActive[id]) continue;
        const st = edgeStates[pEdge[id]];
        if (!st || st.len <= 1e-6) continue;
        const u = Math.max(0, Math.min(1, pPos[id] / st.len));
        const wx = st.x0 + (st.x1 - st.x0) * u;
        const wy = st.y0 + (st.y1 - st.y0) * u;
        if (hasBounds && (wx < bMinX || wx > bMaxX || wy < bMinY || wy > bMaxY)) continue;

        const vNorm = st.vNormA + (st.vNormB - st.vNormA) * u;

        // Smooth entry/exit attenuation at isolated terminals and through-part bodies
        let env = 1.0;
        if (st.isPart) {
          env = 1.0 - 0.68 * Math.sin(Math.PI * u);
        } else if (!st.hasIncoming && pPos[id] < 0.35) {
          env *= Math.min(1, 0.35 + (pPos[id] / 0.35) * 0.65);
        }

        let tail = reducedMotion ? Math.min(0.24, st.tailLen * 0.52) : st.tailLen;
        if (!st.straightIn && pPos[id] < tail) {
          tail = Math.max(0.08, pPos[id] + 0.05);
        }
        const alpha = Math.max(0, Math.min(1, pFade[id] * env * globalAlpha));
        const size = 0.72 + 0.045 * currentLogMag(st.absI);

        // Matches COMET_VS layout: a_posSizeV(x, y, size, vNorm), a_dirTailAlpha(dx, dy, tailLen, alpha)
        const base = outIdx * FLOATS_PER_COMET;
        instanceData[base] = wx;
        instanceData[base + 1] = wy;
        instanceData[base + 2] = size;
        instanceData[base + 3] = vNorm;
        instanceData[base + 4] = st.dx;
        instanceData[base + 5] = st.dy;
        instanceData[base + 6] = tail;
        instanceData[base + 7] = alpha;
        outIdx++;
      }

      activeCount = totalActive;
      return {
        count: outIdx,
        activeTotal: totalActive,
        instanceData,
        desiredTotal,
      };
    },
  };
}

/**
 * Choose next outgoing edge at a junction using deficit-weighted current splitting
 * so branch particle density remains faithful to log|I| while moving continuously.
 */
function pickOutgoingEdge(outs, fromEdge) {
  if (outs.length === 1) return outs[0];
  let best = outs[0];
  let bestScore = -1e9;
  const n = outs.length;
  const start = (fromEdge.outCursor++) % n;

  for (let k = 0; k < n; k++) {
    const candidate = outs[(start + k) % n];
    const deficit = candidate.desired - candidate.count;
    // Favor branches under target density, modulated softly by branch current
    const score = deficit * 2.0 + 0.15 * Math.log10(1 + candidate.absI * 1e6) - k * 0.01;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

const _gapPos = [];
function pickOpenGapPos(st, headId, pNext, pPos, nextRand) {
  if (headId === -1) {
    return !st.hasIncoming
      ? Math.min(st.len * 0.25, nextRand() * Math.min(0.4, st.len * 0.25))
      : nextRand() * st.len;
  }
  _gapPos.length = 0;
  for (let pid = headId; pid !== -1; pid = pNext[pid]) {
    _gapPos.push(pPos[pid]);
  }
  _gapPos.sort((a, b) => a - b);

  // If this edge is a terminal source with room at the start, prefer feeding near start
  if (!st.hasIncoming && _gapPos[0] >= 0.72) {
    return Math.min(st.len * 0.25, (0.2 + 0.55 * nextRand()) * Math.min(0.75, _gapPos[0]));
  }

  let bestA = 0;
  let bestB = _gapPos[0];
  let bestW = bestB - bestA;
  for (let k = 0; k < _gapPos.length - 1; k++) {
    const w = _gapPos[k + 1] - _gapPos[k];
    if (w > bestW) {
      bestW = w;
      bestA = _gapPos[k];
      bestB = _gapPos[k + 1];
    }
  }
  const tailW = st.len - _gapPos[_gapPos.length - 1];
  if (tailW > bestW) {
    bestW = tailW;
    bestA = _gapPos[_gapPos.length - 1];
    bestB = st.len;
  }
  if (bestW < 0.65) return -1;
  return bestA + (0.30 + 0.40 * nextRand()) * bestW;
}
