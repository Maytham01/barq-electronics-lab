/**
 * WebGL2 rendering pipeline for BARQ Flow.
 *
 * Passes:
 *   1. Scene HDR FBO (RGBA16F, or RGBA8 fallback):
 *      - Grid of stars brightening near energized nets
 *      - Anti-aliased mitered voltage-light wire ribbons
 *      - Part effects (resistor ember, cap plates, inductor rings, LED bloom,
 *        lamp warmth, junction pulses, fault halos, switch sparks, logic glow)
 *      - GPU-instanced current comets
 *   2. Dual-filter Kawase HDR bloom (prefilter -> 4x downsample -> 3x upsample)
 *   3. Filmic tone-mapped composite onto the transparent #barq-flow canvas
 */

import { buildVoltageLutData } from './palette.js';
import { FLOATS_PER_COMET } from './comets.js';
import { FLOATS_PER_EFFECT, FLOATS_PER_STAR, FLOATS_PER_WIRE_VERT } from './scene.js';
import {
  GRID_STAR_VS,
  GRID_STAR_FS,
  WIRE_VS,
  WIRE_FS,
  EFFECT_VS,
  EFFECT_FS,
  COMET_VS,
  COMET_FS,
  FULLSCREEN_VS,
  BLOOM_PREFILTER_FS,
  BLOOM_DOWN_FS,
  BLOOM_UP_FS,
  COMPOSITE_FS,
} from './shaders.js';

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || 'shader compile error';
    gl.deleteShader(sh);
    throw new Error(log);
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'program link error';
    gl.deleteProgram(prog);
    throw new Error(log);
  }
  return prog;
}

function getUniforms(gl, prog, names) {
  const out = {};
  for (const name of names) out[name] = gl.getUniformLocation(prog, name);
  return out;
}

function createFbo(gl, width, height, internalFormat, type) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    return null;
  }
  return { fbo, tex, width, height };
}

function destroyFbo(gl, target) {
  if (!target) return;
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.tex);
}

/**
 * Create WebGL2 Flow renderer on `canvas`, or return null if WebGL2 is unavailable.
 * @param {HTMLCanvasElement} canvas
 */
export function createWebGL2Renderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  let disposed = false;
  let contextLost = false;
  let resources = null;

  const initResources = () => {
    const extFloat = gl.getExtension('EXT_color_buffer_float');
    const extHalf = gl.getExtension('EXT_color_buffer_half_float');
    let useHalfFloat = Boolean(extFloat || extHalf);

    // Probe RGBA16F FBO completeness once
    if (useHalfFloat) {
      const probe = createFbo(gl, 4, 4, gl.RGBA16F, gl.HALF_FLOAT);
      if (!probe) useHalfFloat = false;
      else destroyFbo(gl, probe);
    }

    const starProg = linkProgram(gl, GRID_STAR_VS, GRID_STAR_FS);
    const wireProg = linkProgram(gl, WIRE_VS, WIRE_FS);
    const effectProg = linkProgram(gl, EFFECT_VS, EFFECT_FS);
    const cometProg = linkProgram(gl, COMET_VS, COMET_FS);
    const prefilterProg = linkProgram(gl, FULLSCREEN_VS, BLOOM_PREFILTER_FS);
    const downProg = linkProgram(gl, FULLSCREEN_VS, BLOOM_DOWN_FS);
    const upProg = linkProgram(gl, FULLSCREEN_VS, BLOOM_UP_FS);
    const compositeProg = linkProgram(gl, FULLSCREEN_VS, COMPOSITE_FS);

    const starU = getUniforms(gl, starProg, ['u_view', 'u_zoom', 'u_viewport', 'u_voltageLut', 'u_themeMix']);
    const wireU = getUniforms(gl, wireProg, [
      'u_view', 'u_zoom', 'u_viewport', 'u_voltageLut', 'u_netStateTex', 'u_themeMix', 'u_globalAlpha',
    ]);
    const effectU = getUniforms(gl, effectProg, [
      'u_view', 'u_zoom', 'u_viewport', 'u_voltageLut', 'u_themeMix', 'u_time', 'u_reducedMotion', 'u_globalAlpha',
    ]);
    const cometU = getUniforms(gl, cometProg, [
      'u_view', 'u_zoom', 'u_viewport', 'u_voltageLut', 'u_themeMix',
    ]);
    const preU = getUniforms(gl, prefilterProg, ['u_tex', 'u_texelSize', 'u_threshold', 'u_knee', 'u_themeMix']);
    const downU = getUniforms(gl, downProg, ['u_tex', 'u_texelSize']);
    const upU = getUniforms(gl, upProg, ['u_tex', 'u_texelSize']);
    const compU = getUniforms(gl, compositeProg, ['u_sceneTex', 'u_bloomTex', 'u_bloomStrength', 'u_themeMix']);

    // Shared quad [-1, 1]^2 VBO
    const quadVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    // Voltage LUT texture (256x2 RGBA8)
    const lutTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, buildVoltageLutData());

    // Net state texture (width = netStateCap, height = 1, RGBA32F NEAREST)
    let netStateCap = 256;
    const netStateTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, netStateTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, netStateCap, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(netStateCap * 4));

    // VAOs & dynamic instance VBOs
    const emptyVao = gl.createVertexArray();

    // 1. Stars VAO
    const starVao = gl.createVertexArray();
    const starInstVbo = gl.createBuffer();
    gl.bindVertexArray(starVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, starInstVbo);
    gl.bufferData(gl.ARRAY_BUFFER, 4096 * FLOATS_PER_STAR * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, FLOATS_PER_STAR * 4, 0);
    gl.vertexAttribDivisor(1, 1);

    // 2. Wire Ribbon VAO
    const wireVao = gl.createVertexArray();
    const wireVbo = gl.createBuffer();
    const wireIbo = gl.createBuffer();
    gl.bindVertexArray(wireVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, wireVbo);
    const wStride = FLOATS_PER_WIRE_VERT * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, wStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, wStride, 16);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, wStride, 32);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, wStride, 48);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireIbo);

    // 3. Part Effects VAO
    const effectVao = gl.createVertexArray();
    const effectInstVbo = gl.createBuffer();
    gl.bindVertexArray(effectVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, effectInstVbo);
    gl.bufferData(gl.ARRAY_BUFFER, 1024 * FLOATS_PER_EFFECT * 4, gl.DYNAMIC_DRAW);
    const eStride = FLOATS_PER_EFFECT * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, eStride, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, eStride, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, eStride, 32);
    gl.vertexAttribDivisor(3, 1);

    // 4. Comets VAO
    const cometVao = gl.createVertexArray();
    const cometInstVbo = gl.createBuffer();
    gl.bindVertexArray(cometVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, cometInstVbo);
    gl.bufferData(gl.ARRAY_BUFFER, 4096 * FLOATS_PER_COMET * 4, gl.DYNAMIC_DRAW);
    const cStride = FLOATS_PER_COMET * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, cStride, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, cStride, 16);
    gl.vertexAttribDivisor(2, 1);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    resources = {
      useHalfFloat,
      starProg, wireProg, effectProg, cometProg,
      prefilterProg, downProg, upProg, compositeProg,
      starU, wireU, effectU, cometU, preU, downU, upU, compU,
      quadVbo, lutTex, netStateTex, netStateCap,
      emptyVao,
      starVao, starInstVbo, starCap: 4096,
      wireVao, wireVbo, wireIbo, wireIndexCount: 0,
      effectVao, effectInstVbo, effectCap: 1024,
      cometVao, cometInstVbo, cometCap: 4096,
      sceneFbo: null,
      bloomDown: [],
      bloomUp: [],
      fbWidth: 0,
      fbHeight: 0,
      cssWidth: 1,
      cssHeight: 1,
      bloomLevels: 4,
    };
  };

  try {
    initResources();
  } catch (err) {
    console.warn('[barq/flow] WebGL2 init failed, falling back to Canvas2D:', err);
    return null;
  }

  const rebuildFbos = (w, h, bloomLevels) => {
    const r = resources;
    destroyFbo(gl, r.sceneFbo);
    for (const f of r.bloomDown) destroyFbo(gl, f);
    for (const f of r.bloomUp) destroyFbo(gl, f);
    r.bloomDown = [];
    r.bloomUp = [];

    const fmt = r.useHalfFloat ? gl.RGBA16F : gl.RGBA8;
    const type = r.useHalfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    r.sceneFbo = createFbo(gl, w, h, fmt, type);
    if (!r.sceneFbo && r.useHalfFloat) {
      r.useHalfFloat = false;
      r.sceneFbo = createFbo(gl, w, h, gl.RGBA8, gl.UNSIGNED_BYTE);
    }

    const bFmt = r.useHalfFloat ? gl.RGBA16F : gl.RGBA8;
    const bType = r.useHalfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    let bw = Math.max(2, w >> 1);
    let bh = Math.max(2, h >> 1);
    for (let i = 0; i < bloomLevels; i++) {
      r.bloomDown.push(createFbo(gl, bw, bh, bFmt, bType));
      if (i < bloomLevels - 1) {
        r.bloomUp.push(createFbo(gl, bw, bh, bFmt, bType));
      }
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
    }
    r.fbWidth = w;
    r.fbHeight = h;
    r.bloomLevels = bloomLevels;
  };

  const onLost = (e) => {
    e.preventDefault();
    contextLost = true;
  };
  const onRestored = () => {
    contextLost = false;
    try {
      initResources();
    } catch {
      contextLost = true;
    }
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    backend: 'webgl2',

    resize(cssW, cssH, dpr = 1, quality = 1) {
      if (disposed || contextLost || !resources) return;
      const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
      const effDpr = quality >= 0.9 ? Math.min(dpr, 2.0) : quality >= 0.7 ? Math.min(dpr, 1.25) : 1.0;
      const w = Math.max(1, Math.min(maxTex, Math.round(cssW * effDpr)));
      const h = Math.max(1, Math.min(maxTex, Math.round(cssH * effDpr)));
      const levels = quality >= 0.9 ? 4 : quality >= 0.7 ? 3 : 2;

      resources.cssWidth = Math.max(1, cssW);
      resources.cssHeight = Math.max(1, cssH);

      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (resources.fbWidth !== w || resources.fbHeight !== h || resources.bloomLevels !== levels) {
        rebuildFbos(w, h, levels);
      }
    },

    uploadWireGeometry(vertices, indices) {
      if (disposed || contextLost || !resources) return;
      const r = resources;
      gl.bindBuffer(gl.ARRAY_BUFFER, r.wireVbo);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.wireIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      r.wireIndexCount = indices.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    },

    render({
      view,
      themeMix,
      time,
      reducedMotion,
      globalAlpha,
      netStateData,
      netCount,
      starData,
      starCount,
      effectData,
      effectCount,
      cometData,
      cometCount,
      showStars = true,
      showComets = true,
      showEffects = true,
    }) {
      if (disposed || contextLost || !resources || !resources.sceneFbo) return;
      const r = resources;
      const { fbWidth, fbHeight, cssWidth, cssHeight } = r;

      // Update net state texture
      if (netCount > 0 && netStateData) {
        gl.bindTexture(gl.TEXTURE_2D, r.netStateTex);
        if (netCount > r.netStateCap) {
          r.netStateCap = Math.max(netCount, r.netStateCap * 2);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.netStateCap, 1, 0, gl.RGBA, gl.FLOAT, null);
        }
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, netCount, 1, gl.RGBA, gl.FLOAT, netStateData.subarray(0, netCount * 4));
      }

      // Pass 1: Draw scene into HDR sceneFbo
      gl.bindFramebuffer(gl.FRAMEBUFFER, r.sceneFbo.fbo);
      gl.viewport(0, 0, fbWidth, fbHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.enable(gl.BLEND);
      if (themeMix < 0.5) {
        // Additive radiance in Night mode
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        // Clean premultiplied ink over paper in Day mode
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, r.lutTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, r.netStateTex);

      const vx = view.x || 0;
      const vy = view.y || 0;
      const zoom = view.zoom || 1;

      // 1A. Energized grid stars
      if (showStars && starCount > 0 && starData) {
        gl.useProgram(r.starProg);
        gl.uniform2f(r.starU.u_view, vx, vy);
        gl.uniform1f(r.starU.u_zoom, zoom);
        gl.uniform2f(r.starU.u_viewport, cssWidth, cssHeight);
        gl.uniform1i(r.starU.u_voltageLut, 0);
        gl.uniform1f(r.starU.u_themeMix, themeMix);

        gl.bindVertexArray(r.starVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, r.starInstVbo);
        if (starCount > r.starCap) {
          r.starCap = Math.max(starCount, r.starCap * 2);
          gl.bufferData(gl.ARRAY_BUFFER, r.starCap * FLOATS_PER_STAR * 4, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, starData.subarray(0, starCount * FLOATS_PER_STAR));
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, starCount);
      }

      // 1B. Voltage-light wire ribbons
      if (r.wireIndexCount > 0 && globalAlpha > 0.002) {
        gl.useProgram(r.wireProg);
        gl.uniform2f(r.wireU.u_view, vx, vy);
        gl.uniform1f(r.wireU.u_zoom, zoom);
        gl.uniform2f(r.wireU.u_viewport, cssWidth, cssHeight);
        gl.uniform1i(r.wireU.u_voltageLut, 0);
        gl.uniform1i(r.wireU.u_netStateTex, 1);
        gl.uniform1f(r.wireU.u_themeMix, themeMix);
        gl.uniform1f(r.wireU.u_globalAlpha, globalAlpha);

        gl.bindVertexArray(r.wireVao);
        gl.drawElements(gl.TRIANGLES, r.wireIndexCount, gl.UNSIGNED_INT, 0);
      }

      // 1C. Part effects + junctions + faults + sparks
      if (showEffects && effectCount > 0 && effectData && globalAlpha > 0.002) {
        gl.useProgram(r.effectProg);
        gl.uniform2f(r.effectU.u_view, vx, vy);
        gl.uniform1f(r.effectU.u_zoom, zoom);
        gl.uniform2f(r.effectU.u_viewport, cssWidth, cssHeight);
        gl.uniform1i(r.effectU.u_voltageLut, 0);
        gl.uniform1f(r.effectU.u_themeMix, themeMix);
        gl.uniform1f(r.effectU.u_time, time);
        gl.uniform1f(r.effectU.u_reducedMotion, reducedMotion ? 1.0 : 0.0);
        gl.uniform1f(r.effectU.u_globalAlpha, globalAlpha);

        gl.bindVertexArray(r.effectVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, r.effectInstVbo);
        if (effectCount > r.effectCap) {
          r.effectCap = Math.max(effectCount, r.effectCap * 2);
          gl.bufferData(gl.ARRAY_BUFFER, r.effectCap * FLOATS_PER_EFFECT * 4, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, effectData.subarray(0, effectCount * FLOATS_PER_EFFECT));
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, effectCount);
      }

      // 1D. GPU-instanced current comets
      if (showComets && cometCount > 0 && cometData && globalAlpha > 0.002) {
        gl.useProgram(r.cometProg);
        gl.uniform2f(r.cometU.u_view, vx, vy);
        gl.uniform1f(r.cometU.u_zoom, zoom);
        gl.uniform2f(r.cometU.u_viewport, cssWidth, cssHeight);
        gl.uniform1i(r.cometU.u_voltageLut, 0);
        gl.uniform1f(r.cometU.u_themeMix, themeMix);

        gl.bindVertexArray(r.cometVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, r.cometInstVbo);
        if (cometCount > r.cometCap) {
          r.cometCap = Math.max(cometCount, r.cometCap * 2);
          gl.bufferData(gl.ARRAY_BUFFER, r.cometCap * FLOATS_PER_COMET * 4, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, cometData.subarray(0, cometCount * FLOATS_PER_COMET));
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cometCount);
      }

      // Pass 2: Dual-filter Kawase HDR bloom
      gl.disable(gl.BLEND);
      gl.bindVertexArray(r.emptyVao);

      let bloomOutTex = r.sceneFbo.tex;
      if (r.bloomDown.length > 0 && r.bloomDown[0]) {
        // 2A. Prefilter bright pass -> bloomDown[0]
        const d0 = r.bloomDown[0];
        gl.bindFramebuffer(gl.FRAMEBUFFER, d0.fbo);
        gl.viewport(0, 0, d0.width, d0.height);
        gl.useProgram(r.prefilterProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, r.sceneFbo.tex);
        gl.uniform1i(r.preU.u_tex, 0);
        gl.uniform2f(r.preU.u_texelSize, 1 / fbWidth, 1 / fbHeight);
        gl.uniform1f(r.preU.u_threshold, 0.24);
        gl.uniform1f(r.preU.u_knee, 0.26);
        gl.uniform1f(r.preU.u_themeMix, themeMix);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        // 2B. Downsample mip chain
        gl.useProgram(r.downProg);
        gl.uniform1i(r.downU.u_tex, 0);
        for (let i = 1; i < r.bloomDown.length; i++) {
          const prev = r.bloomDown[i - 1];
          const cur = r.bloomDown[i];
          if (!prev || !cur) break;
          gl.bindFramebuffer(gl.FRAMEBUFFER, cur.fbo);
          gl.viewport(0, 0, cur.width, cur.height);
          gl.bindTexture(gl.TEXTURE_2D, prev.tex);
          gl.uniform2f(r.downU.u_texelSize, 1 / prev.width, 1 / prev.height);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        // 2C. Upsample tent filter chain
        gl.useProgram(r.upProg);
        gl.uniform1i(r.upU.u_tex, 0);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        let src = r.bloomDown[r.bloomDown.length - 1];
        for (let i = r.bloomUp.length - 1; i >= 0; i--) {
          const dst = r.bloomUp[i];
          const matchDown = r.bloomDown[i];
          if (!dst || !src) break;
          gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
          gl.viewport(0, 0, dst.width, dst.height);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          // Draw accumulated downsample level + upsampled coarser mip
          gl.bindTexture(gl.TEXTURE_2D, src.tex);
          gl.uniform2f(r.upU.u_texelSize, 1 / src.width, 1 / src.height);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          if (matchDown) {
            gl.bindTexture(gl.TEXTURE_2D, matchDown.tex);
            gl.uniform2f(r.upU.u_texelSize, 1 / matchDown.width, 1 / matchDown.height);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }
          src = dst;
        }
        gl.disable(gl.BLEND);
        bloomOutTex = src ? src.tex : d0.tex;
      }

      // Pass 3: Final tone-mapped composite to canvas
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, fbWidth, fbHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(r.compositeProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, r.sceneFbo.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bloomOutTex);
      gl.uniform1i(r.compU.u_sceneTex, 0);
      gl.uniform1i(r.compU.u_bloomTex, 1);
      gl.uniform1f(r.compU.u_bloomStrength, 0.58);
      gl.uniform1f(r.compU.u_themeMix, themeMix);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindVertexArray(null);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      if (!resources) return;
      const r = resources;
      destroyFbo(gl, r.sceneFbo);
      for (const f of r.bloomDown) destroyFbo(gl, f);
      for (const f of r.bloomUp) destroyFbo(gl, f);
      gl.deleteBuffer(r.quadVbo);
      gl.deleteBuffer(r.starInstVbo);
      gl.deleteBuffer(r.wireVbo);
      gl.deleteBuffer(r.wireIbo);
      gl.deleteBuffer(r.effectInstVbo);
      gl.deleteBuffer(r.cometInstVbo);
      gl.deleteTexture(r.lutTex);
      gl.deleteTexture(r.netStateTex);
      gl.deleteVertexArray(r.emptyVao);
      gl.deleteVertexArray(r.starVao);
      gl.deleteVertexArray(r.wireVao);
      gl.deleteVertexArray(r.effectVao);
      gl.deleteVertexArray(r.cometVao);
      gl.deleteProgram(r.starProg);
      gl.deleteProgram(r.wireProg);
      gl.deleteProgram(r.effectProg);
      gl.deleteProgram(r.cometProg);
      gl.deleteProgram(r.prefilterProg);
      gl.deleteProgram(r.downProg);
      gl.deleteProgram(r.upProg);
      gl.deleteProgram(r.compositeProg);
      resources = null;
    },
  };
}
