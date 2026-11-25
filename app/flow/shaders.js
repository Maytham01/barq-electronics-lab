/**
 * GLSL ES 3.00 shaders for BARQ Flow:
 *   - Grid of stars (live-net proximity glow)
 *   - Zero-overlap mitered wire voltage-light ribbons
 *   - Uber SDF part-effects (ember heat, cap plates, inductor rings, LED bloom,
 *     lamp warmth, junction pulse, over-rating fault halo, switch sparks, logic glow)
 *   - GPU-instanced current comets (warm core + voltage-tinted tapered tail)
 *   - Dual-filter Kawase HDR bloom + filmic tone-mapped premultiplied composite
 */

const COMMON_VIEW_GLSL = /* glsl */ `
uniform vec2 u_view;
uniform float u_zoom;
uniform vec2 u_viewport;

vec2 worldToCss(vec2 w) {
  return (w - u_view) * (u_zoom * 20.0);
}

vec2 cssToNdc(vec2 s) {
  return vec2((s.x / max(1.0, u_viewport.x)) * 2.0 - 1.0, 1.0 - (s.y / max(1.0, u_viewport.y)) * 2.0);
}
`;

const COMMON_LUT_GLSL = /* glsl */ `
uniform sampler2D u_voltageLut;
uniform float u_themeMix; // 0.0 = night, 1.0 = day

vec3 sampleVoltageSrgb(float vNorm) {
  float u = clamp(vNorm * 0.5 + 0.5, 0.002, 0.998);
  vec3 nightC = texture(u_voltageLut, vec2(u, 0.25)).rgb;
  vec3 dayC   = texture(u_voltageLut, vec2(u, 0.75)).rgb;
  return mix(nightC, dayC, u_themeMix);
}

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

// Convert visual color to render-target space: linear HDR in night, sRGB ink in day
vec3 toRenderSpace(vec3 srgbCol, float hdrGain) {
  vec3 lin = srgbToLin(srgbCol) * hdrGain;
  return mix(lin, srgbCol, u_themeMix);
}
`;

export const GRID_STAR_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_quad;       // [-1, 1]^2
layout(location = 1) in vec4 a_star;       // x, y, vNorm, intensity

${COMMON_VIEW_GLSL}

out vec2 v_local;
out float v_vNorm;
out float v_intensity;
out float v_zoomFade;

void main() {
  vec2 centerCss = worldToCss(a_star.xy);
  float scale = clamp(sqrt(u_zoom), 0.7, 1.55);
  float radiusPx = (3.4 + 3.2 * clamp(a_star.w, 0.0, 1.0)) * scale;
  vec2 posCss = centerCss + a_quad * radiusPx;
  gl_Position = vec4(cssToNdc(posCss), 0.0, 1.0);
  v_local = a_quad;
  v_vNorm = a_star.z;
  v_intensity = a_star.w;
  v_zoomFade = smoothstep(0.32, 0.68, u_zoom);
}
`;

export const GRID_STAR_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_LUT_GLSL}

in vec2 v_local;
in float v_vNorm;
in float v_intensity;
in float v_zoomFade;

out vec4 fragColor;

void main() {
  float r2 = dot(v_local, v_local);
  if (r2 > 1.0 || v_intensity <= 0.002 || v_zoomFade <= 0.002) discard;

  float pinpoint = exp(-r2 * 16.0);
  float halo = 0.28 * exp(-r2 * 3.8);
  float strength = (pinpoint + halo) * v_intensity * v_zoomFade;

  vec3 srgbCol = sampleVoltageSrgb(v_vNorm);
  vec3 nightCol = srgbToLin(mix(srgbCol, vec3(1.0, 0.97, 0.90), 0.22 * pinpoint)) * strength * 0.72;
  float lum = dot(srgbCol, vec3(0.299, 0.587, 0.114));
  vec3 dayCol = mix(srgbCol, vec3(lum) * 0.82, 0.28) * 0.88;
  float dayAlpha = clamp(pinpoint * v_intensity * v_zoomFade * 0.55, 0.0, 0.65);

  vec3 rgb = mix(nightCol, dayCol * dayAlpha, u_themeMix);
  float a = mix(clamp(strength * 0.35, 0.0, 0.7), dayAlpha, u_themeMix);
  fragColor = vec4(rgb, a);
}
`;

export const WIRE_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec4 a_ab;         // ax, ay, bx, by
layout(location = 1) in vec4 a_segMeta;    // len, miterStart, miterEnd, capStart
layout(location = 2) in vec4 a_vertMeta;   // capEnd, endSign, sideSign, netIdx
layout(location = 3) in float a_hover;     // optional per-wire hover hint

${COMMON_VIEW_GLSL}

uniform sampler2D u_netStateTex; // width = maxNets, texel: (vNorm, energized, hover, isDigital)
uniform float u_themeMix;

out vec2 v_uvSeg;      // local (alongPx, perpPx) from A
out float v_lenPx;
out float v_vNorm;
out float v_energy;
out float v_hover;

void main() {
  vec2 A = a_ab.xy;
  vec2 B = a_ab.zw;
  float len = max(a_segMeta.x, 1e-5);
  vec2 t = (B - A) / len;
  vec2 n = vec2(-t.y, t.x);

  int netIdx = int(a_vertMeta.w + 0.5);
  vec4 netState = texelFetch(u_netStateTex, ivec2(max(0, netIdx), 0), 0);
  float vNorm = netState.r;
  float energy = netState.g;
  float hover = max(netState.b, a_hover);

  float zoomScale = clamp(sqrt(u_zoom), 0.72, 1.48);
  float padPx = mix(12.5, 3.6, u_themeMix) * zoomScale * (1.0 + 0.2 * hover);
  float pxPerWorld = u_zoom * 20.0;
  float padW = padPx / pxPerWorld;

  float endSign = a_vertMeta.y;
  float sideSign = a_vertMeta.z;
  float v = sideSign * padW;
  float u;

  if (endSign < 0.0) {
    u = (a_segMeta.w > 0.5) ? -padW : (v * a_segMeta.y);
  } else {
    u = (a_vertMeta.x > 0.5) ? (len + padW) : (len + v * a_segMeta.z);
  }

  vec2 worldPos = A + u * t + v * n;
  gl_Position = vec4(cssToNdc(worldToCss(worldPos)), 0.0, 1.0);

  v_uvSeg = vec2(u, v) * pxPerWorld;
  v_lenPx = len * pxPerWorld;
  v_vNorm = vNorm;
  v_energy = energy;
  v_hover = hover;
}
`;

export const WIRE_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_LUT_GLSL}

uniform float u_zoom;
uniform float u_globalAlpha;

in vec2 v_uvSeg;
in float v_lenPx;
in float v_vNorm;
in float v_energy;
in float v_hover;

out vec4 fragColor;

void main() {
  float alphaGate = v_energy * u_globalAlpha;
  if (alphaGate <= 0.002) discard;

  float dAlong = 0.0;
  if (v_uvSeg.x < 0.0) dAlong = -v_uvSeg.x;
  else if (v_uvSeg.x > v_lenPx) dAlong = v_uvSeg.x - v_lenPx;
  float dPx = length(vec2(dAlong, v_uvSeg.y));

  float zoomScale = clamp(sqrt(u_zoom), 0.72, 1.48);
  float coreW = mix(1.55, 0.88, u_themeMix) * zoomScale * (1.0 + 0.18 * v_hover);
  float core = 1.0 - smoothstep(coreW - 0.58, coreW + 0.58, dPx);

  float vMag = abs(v_vNorm);
  float haloSigma = mix(4.2, 1.8, u_themeMix) * zoomScale * (0.85 + 0.35 * vMag + 0.25 * v_hover);
  float halo = exp(-(dPx * dPx) / max(0.25, haloSigma * haloSigma));

  vec3 baseSrgb = sampleVoltageSrgb(v_vNorm);

  // Night chart: linear HDR glow (0V remains cold indigo, energized wires radiate cleanly)
  float nightBoost = mix(0.38, 0.96, vMag) + 0.32 * v_hover;
  vec3 nightCoreCol = mix(baseSrgb, vec3(1.0, 0.96, 0.88), 0.14 * vMag);
  vec3 nightLin = srgbToLin(nightCoreCol) * core * nightBoost * 1.05
                + srgbToLin(baseSrgb) * halo * mix(0.14, 0.56, vMag) * (1.0 + 0.4 * v_hover);
  float nightAlpha = clamp((core * mix(0.55, 0.92, vMag) + halo * mix(0.10, 0.40, vMag)) * alphaGate, 0.0, 1.0);

  // Day chart: crisp engraved ~1.5-2 px drafting ink on paper (lower saturation, no glow halos)
  float baseLum = dot(baseSrgb, vec3(0.299, 0.587, 0.114));
  vec3 dayInk = mix(baseSrgb, vec3(baseLum) * 0.82, 0.30) * 0.86;
  float dayHoverAura = v_hover * halo * 0.18;
  float dayAlpha = clamp((core * mix(0.76, 0.95, vMag) + dayHoverAura) * alphaGate, 0.0, 0.96);
  vec3 dayCol = mix(dayInk, dayInk * 0.82, core * 0.22);

  vec3 outRgb = mix(nightLin * alphaGate, dayCol * dayAlpha, u_themeMix);
  float outA = mix(nightAlpha, dayAlpha, u_themeMix);
  fragColor = vec4(outRgb, outA);
}
`;

export const EFFECT_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_quad; // [-1, 1]^2
layout(location = 1) in vec4 a_posRotRx;  // x, y, rotRad, rx
layout(location = 2) in vec4 a_ryTypeIntAux; // ry, type, intensity, aux0
layout(location = 3) in vec4 a_auxCol; // aux1, r, g, b

${COMMON_VIEW_GLSL}

out vec2 v_local;
out float v_type;
out float v_intensity;
out float v_aux0;
out float v_aux1;
out vec3 v_color;
out vec2 v_sizePx;

void main() {
  float c = cos(a_posRotRx.z);
  float s = sin(a_posRotRx.z);
  vec2 localW = vec2(a_quad.x * a_posRotRx.w, a_quad.y * a_ryTypeIntAux.x);
  vec2 rotW = vec2(c * localW.x - s * localW.y, s * localW.x + c * localW.y);
  vec2 worldPos = a_posRotRx.xy + rotW;

  gl_Position = vec4(cssToNdc(worldToCss(worldPos)), 0.0, 1.0);
  v_local = a_quad;
  v_type = a_ryTypeIntAux.y;
  v_intensity = a_ryTypeIntAux.z;
  v_aux0 = a_ryTypeIntAux.w;
  v_aux1 = a_auxCol.x;
  v_color = a_auxCol.yzw;
  v_sizePx = vec2(a_posRotRx.w, a_ryTypeIntAux.x) * (u_zoom * 20.0);
}
`;

export const EFFECT_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_LUT_GLSL}

uniform float u_time;
uniform float u_reducedMotion;
uniform float u_globalAlpha;

in vec2 v_local;
in float v_type;
in float v_intensity;
in float v_aux0;
in float v_aux1;
in vec3 v_color;
in vec2 v_sizePx;

out vec4 fragColor;

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  int t = int(v_type + 0.5);
  float inten = v_intensity * u_globalAlpha;
  if (inten <= 0.002) discard;

  vec3 nightLin = vec3(0.0);
  float nightA = 0.0;
  vec3 dayCol = vec3(0.0);
  float dayA = 0.0;
  float r2 = dot(v_local, v_local);
  float r = sqrt(r2);

  if (t == 0) {
    // Resistor / Potentiometer ember heat (#FF6A3D -> #FFB36B, never pure red)
    float body = exp(-v_local.x * v_local.x * 2.3 - v_local.y * v_local.y * 3.0);
    float core = exp(-v_local.x * v_local.x * 5.8 - v_local.y * v_local.y * 7.2);
    float ripple = 0.92 + 0.08 * sin(v_local.x * 18.0);
    vec3 emberLow = vec3(1.0, 0.415, 0.239);   // #FF6A3D
    vec3 emberHigh = vec3(1.0, 0.702, 0.420);  // #FFB36B
    vec3 col = mix(emberLow, emberHigh, clamp(inten * 0.78 + core * 0.35, 0.0, 1.0));
    float f = (body * 0.92 + core * 0.52) * inten * ripple;
    nightLin = srgbToLin(col) * f * 1.25;
    nightA = clamp(f * 0.48, 0.0, 0.82);
    dayCol = mix(vec3(0.79, 0.27, 0.11), vec3(0.90, 0.52, 0.20), core);
    dayA = clamp(f * 0.36, 0.0, 0.48);
  } else if (t == 1) {
    // Capacitor luminous plates + dielectric field shimmer
    float dA = sdBox(v_local - vec2(-0.22, 0.0), vec2(0.055, 0.58));
    float dB = sdBox(v_local - vec2(0.22, 0.0), vec2(0.055, 0.58));
    float plateA = exp(-max(0.0, dA) * 14.0);
    float plateB = exp(-max(0.0, dB) * 14.0);
    float gap = exp(-v_local.x * v_local.x * 16.0 - v_local.y * v_local.y * 2.2) * 0.32;
    vec3 colA = sampleVoltageSrgb(v_aux0);
    vec3 colB = sampleVoltageSrgb(v_aux1);
    vec3 mixed = colA * plateA + colB * plateB + mix(colA, colB, 0.5) * gap;
    float weight = clamp((plateA + plateB + gap) * inten, 0.0, 1.5);
    nightLin = srgbToLin(mixed) * inten * 0.95;
    nightA = clamp(weight * 0.45, 0.0, 0.8);
    dayCol = mixed / max(0.001, plateA + plateB + gap);
    dayA = clamp(weight * 0.48, 0.0, 0.65);
  } else if (t == 2) {
    // Inductor concentric breathing magnetic field rings
    float er = length(vec2(v_local.x * 0.9, v_local.y * 1.15));
    if (er > 1.0) discard;
    float anim = (1.0 - u_reducedMotion) * u_time * (0.45 + 0.6 * inten);
    float rings = 0.0;
    for (int k = 0; k < 3; k++) {
      float phase = fract(float(k) * 0.3333 + anim * 0.45);
      float targetR = mix(0.26, 0.92, phase);
      float edgeFade = sin(phase * 3.14159265);
      float ring = exp(-pow((er - targetR) * 18.0, 2.0)) * edgeFade;
      rings += ring;
    }
    if (u_reducedMotion > 0.5) {
      rings = exp(-pow((er - 0.42) * 16.0, 2.0)) * 0.7
            + exp(-pow((er - 0.68) * 16.0, 2.0)) * 0.55
            + exp(-pow((er - 0.90) * 16.0, 2.0)) * 0.35;
    }
    float f = rings * inten * smoothstep(0.12, 0.25, er);
    vec3 colN = mix(v_color, vec3(0.90, 0.78, 0.53), 0.25);
    vec3 colD = vec3(0.11, 0.47, 0.58);
    nightLin = srgbToLin(colN) * f * 0.85;
    nightA = clamp(f * 0.42, 0.0, 0.7);
    dayCol = colD;
    dayA = clamp(f * 0.38, 0.0, 0.52);
  } else if (t == 3) {
    // LED coloured bloom (keeps core translucent enough so engraved brass diode shows inside)
    if (r > 1.0) discard;
    float core = exp(-r2 * 14.0);
    float mid = exp(-r2 * 4.2);
    float outer = exp(-r2 * 1.7) * smoothstep(1.0, 0.42, r);
    vec3 coreCol = mix(v_color, vec3(1.0, 0.97, 0.92), 0.48);
    nightLin = (srgbToLin(coreCol) * core * 1.15 + srgbToLin(v_color) * (mid * 0.72 + outer * 0.38)) * inten;
    nightA = clamp((core * 0.62 + mid * 0.44 + outer * 0.20) * inten, 0.0, 0.82);
    dayCol = mix(v_color, coreCol, core * 0.25);
    dayA = clamp((core * 0.30 + mid * 0.18 + outer * 0.08) * inten, 0.0, 0.44);
  } else if (t == 4) {
    // Lamp blackbody warmth
    if (r > 1.0) discard;
    float core = exp(-r2 * 12.5);
    float halo = exp(-r2 * 2.5) * smoothstep(1.0, 0.38, r);
    vec3 warmCore = mix(v_color, vec3(1.0, 0.96, 0.88), 0.58 * min(1.0, inten));
    nightLin = (srgbToLin(warmCore) * core * 1.18 + srgbToLin(v_color) * halo * 0.68) * inten;
    nightA = clamp((core * 0.64 + halo * 0.38) * inten, 0.0, 0.84);
    dayCol = mix(v_color, vec3(1.0, 0.95, 0.82), core * 0.26);
    dayA = clamp((core * 0.32 + halo * 0.16) * inten, 0.0, 0.46);
  } else if (t == 5) {
    // Junction pulse where current splits (calibrated ~30% softer than wires so junctions read cleanly)
    if (r > 1.0) discard;
    float pulse = mix(1.0, 0.82 + 0.18 * sin(u_time * 4.6 + v_aux1), 1.0 - u_reducedMotion);
    float dotCore = exp(-r2 * 17.5);
    float ring = exp(-pow((r - 0.48 * pulse) * 8.0, 2.0)) * 0.40;
    vec3 vCol = sampleVoltageSrgb(v_aux0);
    vec3 col = mix(vCol, vec3(1.0, 0.965, 0.878), dotCore * 0.32);
    float f = (dotCore + ring) * inten * pulse;
    nightLin = srgbToLin(col) * f * 0.76;
    nightA = clamp(f * 0.54, 0.0, 0.72);
    dayCol = mix(vCol, vec3(0.42, 0.29, 0.09), dotCore * 0.28);
    dayA = clamp(f * 0.46, 0.0, 0.62);
  } else if (t == 6) {
    // Over-rating error halo (#FF5D73 flickering)
    if (r > 1.0) discard;
    float flicker = 0.65 + 0.35 * sin(u_time * 13.0 + v_aux0) * cos(u_time * 21.0 + v_aux0 * 1.7);
    float anim = mix(flicker, 0.88, u_reducedMotion);
    float ring = exp(-pow((r - 0.70) * 11.0, 2.0));
    float wash = exp(-r2 * 2.8) * 0.32 * smoothstep(1.0, 0.3, r);
    float f = (ring + wash) * anim * clamp(inten, 0.6, 1.4);
    vec3 errNight = vec3(1.0, 0.365, 0.451); // #FF5D73
    vec3 errDay = vec3(0.85, 0.17, 0.28);
    nightLin = srgbToLin(errNight) * f * 1.35;
    nightA = clamp(f * 0.78, 0.0, 0.95);
    dayCol = errDay;
    dayA = clamp(f * 0.72, 0.0, 0.88);
  } else if (t == 7) {
    // Switch toggle micro-spark burst
    if (r > 1.0) discard;
    float progress = clamp(1.0 - v_intensity, 0.0, 1.0);
    float ang = atan(v_local.y, v_local.x) + v_aux0;
    float rays = pow(max(0.0, cos(ang * 6.0)), 10.0);
    float ringDist = abs(r - (0.12 + 0.72 * progress));
    float sparkRays = rays * exp(-ringDist * 14.0) * (1.0 - progress);
    float flash = exp(-r2 * 18.0) * pow(v_intensity, 1.8);
    float f = sparkRays * 1.4 + flash * 1.6;
    vec3 col = mix(vec3(1.0, 0.82, 0.45), vec3(1.0, 0.97, 0.90), flash);
    nightLin = srgbToLin(col) * f * 1.5;
    nightA = clamp(f * 0.85, 0.0, 1.0);
    dayCol = mix(vec3(0.54, 0.39, 0.14), vec3(1.0, 0.92, 0.65), flash);
    dayA = clamp(f * 0.7, 0.0, 0.9);
  } else {
    // Logic output indicator glow
    if (r > 1.0) discard;
    float pulse = (v_aux0 > 0.5 && u_reducedMotion < 0.5) ? (0.65 + 0.35 * sin(u_time * 7.0 + v_aux1)) : 1.0;
    float glow = (exp(-r2 * 10.0) * 0.9 + exp(-r2 * 3.0) * 0.4) * inten * pulse;
    nightLin = srgbToLin(v_color) * glow * 1.15;
    nightA = clamp(glow * 0.72, 0.0, 0.92);
    dayCol = v_color * 0.72;
    dayA = clamp(glow * 0.55, 0.0, 0.78);
  }

  vec3 outRgb = mix(nightLin, dayCol * dayA, u_themeMix);
  float outA = mix(nightA, dayA, u_themeMix);
  fragColor = vec4(outRgb, outA);
}
`;

export const COMET_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_quad;         // [-1, 1]^2
layout(location = 1) in vec4 a_posSizeV;     // wx, wy, size, vNorm
layout(location = 2) in vec4 a_dirTailAlpha; // dx, dy, tailLen, alpha

${COMMON_VIEW_GLSL}

uniform float u_themeMix;

out float v_along;
out float v_perp;
out float v_tailLen;
out float v_headR;
out float v_vNorm;
out float v_alpha;

void main() {
  vec2 headW = a_posSizeV.xy;
  float size = a_posSizeV.z;
  float vNorm = a_posSizeV.w;
  vec2 dir = a_dirTailAlpha.xy;
  float tailW = a_dirTailAlpha.z;
  float alpha = a_dirTailAlpha.w;

  float pxPerWorld = u_zoom * 20.0;
  float zoomScale = clamp(sqrt(u_zoom), 0.72, 1.48);

  float headR = (mix(1.85, 2.05, u_themeMix) * zoomScale * size) / pxPerWorld;
  float headPad = headR * 1.9;
  float halfWidth = headR * 2.2;
  float effTail = max(tailW, headR * 2.2);

  vec2 perp = vec2(-dir.y, dir.x);
  // a_quad.x = -1 -> back of tail, +1 -> front of head
  float sMin = -effTail - headR * 0.8;
  float sMax = headPad;
  float s = mix(sMin, sMax, a_quad.x * 0.5 + 0.5);
  float w = a_quad.y * halfWidth;

  vec2 worldPos = headW + dir * s + perp * w;
  gl_Position = vec4(cssToNdc(worldToCss(worldPos)), 0.0, 1.0);

  // v_along >= 0 means behind the head along the tail
  v_along = -s;
  v_perp = w;
  v_tailLen = effTail;
  v_headR = headR;
  v_vNorm = vNorm;
  v_alpha = alpha;
}
`;

export const COMET_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_LUT_GLSL}

in float v_along;
in float v_perp;
in float v_tailLen;
in float v_headR;
in float v_vNorm;
in float v_alpha;

out vec4 fragColor;

void main() {
  if (v_alpha <= 0.004) discard;

  float headStretch = v_along < 0.0 ? 1.28 : 0.92;
  float headD = length(vec2(v_along * headStretch, v_perp)) / max(1e-5, v_headR);
  float headCore = exp(-headD * headD * 4.5);
  float headHalo = 0.20 * exp(-headD * headD * 1.45);

  float tail = 0.0;
  float tailU = clamp(v_along / max(1e-5, v_tailLen), 0.0, 1.0);
  if (v_along >= -0.25 * v_headR && v_along <= v_tailLen) {
    float tailEntry = smoothstep(-0.25 * v_headR, 0.35 * v_headR, v_along);
    float width = v_headR * mix(0.88, 0.12, pow(tailU, 0.68));
    float lat = exp(-(v_perp * v_perp) / max(1e-8, width * width * 0.48));
    float lon = pow(1.0 - tailU, 1.32) * tailEntry;
    tail = lat * lon;
  }

  float energy = headCore + headHalo + tail;
  if (energy <= 0.004) discard;

  vec3 vCol = sampleVoltageSrgb(v_vNorm);
  vec3 warmCore = vec3(1.0, 0.965, 0.878); // #FFF6E0

  // Night chart: crisp warm-white pinpoint head + luminous voltage-tinted tapered tail
  vec3 tailTint = mix(warmCore, vCol, smoothstep(0.0, 0.24, tailU));
  vec3 nightLin = (srgbToLin(warmCore) * (headCore * 1.42 + headHalo * 0.42)
                 + srgbToLin(tailTint) * (tail * 1.18)) * v_alpha;
  float nightA = clamp((headCore * 0.94 + headHalo * 0.28 + tail * 0.84) * v_alpha, 0.0, 1.0);

  // Day chart: burnished-brass / voltage-ink elongated droplet with crisp ivory glint
  vec3 dayBrassDeep = vec3(0.360, 0.240, 0.060);
  vec3 dayBrass = vec3(0.541, 0.392, 0.141);     // #8A6424
  vec3 dayGlint = vec3(1.0, 0.992, 0.965);       // #FFFDF6
  vec3 dayHeadInk = mix(dayBrassDeep, dayGlint, exp(-headD * headD * 7.2) * 0.92);
  vec3 dayTailInk = mix(dayBrassDeep, mix(vCol * 0.78, dayBrass, 0.35), smoothstep(0.0, 0.38, tailU));
  float wHead = headCore + headHalo * 0.30;
  float wTail = tail * 1.15;
  vec3 dayCol = (dayHeadInk * wHead + dayTailInk * wTail) / max(1e-4, wHead + wTail);
  float dayA = clamp((headCore * 0.98 + headHalo * 0.26 + tail * 0.86) * v_alpha, 0.0, 0.96);

  vec3 outRgb = mix(nightLin, dayCol * dayA, u_themeMix);
  float outA = mix(nightA, dayA, u_themeMix);
  fragColor = vec4(outRgb, outA);
}
`;

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  // Single full-screen triangle covering clip space [-1, 3]
  float x = float((gl_VertexID & 1) << 2) - 1.0;
  float y = float((gl_VertexID & 2) << 1) - 1.0;
  v_uv = vec2(x, y) * 0.5 + 0.5;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

export const BLOOM_PREFILTER_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_texelSize;
uniform float u_threshold;
uniform float u_knee;
uniform float u_themeMix;

in vec2 v_uv;
out vec4 fragColor;

void main() {
  if (u_themeMix > 0.98) {
    fragColor = vec4(0.0);
    return;
  }
  // 4-tap box prefilter to avoid single-pixel fireflies
  vec2 d = u_texelSize * 0.5;
  vec3 c = 0.25 * (
    texture(u_tex, v_uv + vec2(-d.x, -d.y)).rgb +
    texture(u_tex, v_uv + vec2( d.x, -d.y)).rgb +
    texture(u_tex, v_uv + vec2(-d.x,  d.y)).rgb +
    texture(u_tex, v_uv + vec2( d.x,  d.y)).rgb
  );

  float lum = max(c.r, max(c.g, c.b));
  float soft = lum - u_threshold + u_knee;
  soft = clamp(soft, 0.0, 2.0 * u_knee);
  soft = (soft * soft) / max(1e-5, 4.0 * u_knee);
  float contrib = max(soft, lum - u_threshold) / max(1e-5, lum);
  vec3 outCol = c * max(0.0, contrib) * (1.0 - 0.85 * u_themeMix);
  fragColor = vec4(outCol, 1.0);
}
`;

export const BLOOM_DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_texelSize;

in vec2 v_uv;
out vec4 fragColor;

void main() {
  vec2 hp = u_texelSize;
  vec3 sum = texture(u_tex, v_uv).rgb * 4.0;
  sum += texture(u_tex, v_uv - hp).rgb;
  sum += texture(u_tex, v_uv + hp).rgb;
  sum += texture(u_tex, v_uv + vec2(hp.x, -hp.y)).rgb;
  sum += texture(u_tex, v_uv + vec2(-hp.x, hp.y)).rgb;
  fragColor = vec4(sum * 0.125, 1.0);
}
`;

export const BLOOM_UP_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_texelSize;

in vec2 v_uv;
out vec4 fragColor;

void main() {
  vec2 hp = u_texelSize;
  vec3 sum = vec3(0.0);
  sum += texture(u_tex, v_uv + vec2(-hp.x * 2.0, 0.0)).rgb;
  sum += texture(u_tex, v_uv + vec2(-hp.x, hp.y)).rgb * 2.0;
  sum += texture(u_tex, v_uv + vec2(0.0, hp.y * 2.0)).rgb;
  sum += texture(u_tex, v_uv + vec2(hp.x, hp.y)).rgb * 2.0;
  sum += texture(u_tex, v_uv + vec2(hp.x * 2.0, 0.0)).rgb;
  sum += texture(u_tex, v_uv + vec2(hp.x, -hp.y)).rgb * 2.0;
  sum += texture(u_tex, v_uv + vec2(0.0, -hp.y * 2.0)).rgb;
  sum += texture(u_tex, v_uv + vec2(-hp.x, -hp.y)).rgb * 2.0;
  fragColor = vec4(sum / 12.0, 1.0);
}
`;

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_sceneTex;
uniform sampler2D u_bloomTex;
uniform float u_bloomStrength;
uniform float u_themeMix;

in vec2 v_uv;
out vec4 fragColor;

void main() {
  vec4 scene = texture(u_sceneTex, v_uv);
  vec3 bloom = texture(u_bloomTex, v_uv).rgb;

  // Night: tone-map linear HDR + additive bloom, then sRGB encode
  vec3 hdr = scene.rgb + bloom * u_bloomStrength;
  vec3 mapped = hdr / (vec3(1.0) + hdr * 0.58);
  vec3 nightSrgb = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2));
  float bloomLum = max(bloom.r, max(bloom.g, bloom.b)) * u_bloomStrength;
  float nightA = clamp(max(scene.a, bloomLum * 0.75), 0.0, 1.0);
  // Ensure valid premultiplied alpha so browser compositor never clamps rgb > alpha
  nightA = max(nightA, max(nightSrgb.r, max(nightSrgb.g, nightSrgb.b)));
  nightSrgb = min(nightSrgb, vec3(nightA));

  // Day: crisp ink compositing with zero glow haze on paper
  vec3 dayRgb = clamp(scene.rgb, 0.0, 1.0);
  float dayA = clamp(scene.a, 0.0, 1.0);
  dayA = max(dayA, max(dayRgb.r, max(dayRgb.g, dayRgb.b)));
  dayRgb = min(dayRgb, vec3(dayA));

  vec3 finalRgb = mix(nightSrgb, dayRgb, u_themeMix);
  float finalA = mix(nightA, dayA, u_themeMix);
  if (finalA <= 0.001) discard;
  fragColor = vec4(finalRgb, finalA);
}
`;
