// DistriDash Screen Studio - Primary Compositor Fragment Shader (WebGPU WGSL)
// Combines procedural gradient backdrop, soft drop shadow, Heckbert projective 3D card warp,
// L^4 squircle SDF with 4-tap subpixel AA, 2.2x-2.8x rotated shrink-ring anti-shimmer filter,
// 16-tap dithered directional motion/zoom blur, FSR-1 RCAS contrast-adaptive sharpening on
// paused/settled frames, and liquid-glass specular rim lighting.

struct StageUniforms {
  outputSize: vec2<f32>,
  frameSize: vec2<f32>,
  cardCenter: vec2<f32>,
  cardHalfSize: vec2<f32>,
  // Normalized crop [u0, v0, u1, v1] inside source video texture
  cropBounds: vec4<f32>,
  // (cornerRadiusPx, squirclePower, shadowIntensity, liquidGlassRim)
  cardStyle: vec4<f32>,
  // (motionBlurStrength, motionVecX, motionVecY, zoomVelocity)
  motionParams: vec4<f32>,
  // (zoomCenterX, zoomCenterY, sharpenAmount, mirrorX)
  enhanceParams: vec4<f32>,
  // (bgStop0.rgb, bgMode) & (bgStop1.rgb, useLayerFiltersFlag)
  bgColor0: vec4<f32>,
  bgColor1: vec4<f32>,
  // Inverse 3x3 projective homography rows mapping stage UV -> card UV
  invH0: vec4<f32>,
  invH1: vec4<f32>,
  invH2: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: StageUniforms;
@group(0) @binding(1) var frameTex: texture_2d<f32>;
@group(0) @binding(2) var frameSampler: sampler;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  let p = positions[vid];
  var out: VsOut;
  out.pos = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>(p.x * 0.5 + 0.5, 1.0 - (p.y * 0.5 + 0.5));
  return out;
}

const MAX_ZOOM_RAY_UV: f32 = 0.10;
const PATH_ZOOM_TAPS: i32 = 16;

fn interleavedNoise(p: vec2<f32>) -> f32 {
  return fract(sin(dot(p, vec2<f32>(12.9898, 78.233))) * 43758.5453);
}

fn sdfSquircleRect(pPx: vec2<f32>, halfPx: vec2<f32>, r: f32, power: f32) -> f32 {
  let clampedR = min(r, min(halfPx.x, halfPx.y));
  let q = abs(pPx) - halfPx + vec2<f32>(clampedR);
  let outside = max(q, vec2<f32>(0.0));
  var outsideNorm = length(outside);
  if (power > 2.2) {
    outsideNorm = pow(pow(abs(outside.x), power) + pow(abs(outside.y), power), 1.0 / power);
  }
  return outsideNorm + min(max(q.x, q.y), 0.0) - clampedR;
}

fn coverage4Tap(pPx: vec2<f32>, halfPx: vec2<f32>, r: f32, power: f32) -> f32 {
  let aa = 1.0;
  let d = sdfSquircleRect(pPx, halfPx, r, power);
  if (d <= -aa) {
    return 1.0;
  }
  if (d >= aa) {
    return 0.0;
  }
  let sub = 0.25;
  var acc = 0.0;
  acc += 1.0 - smoothstep(-aa, aa, sdfSquircleRect(pPx + vec2<f32>(-sub, -sub), halfPx, r, power));
  acc += 1.0 - smoothstep(-aa, aa, sdfSquircleRect(pPx + vec2<f32>(sub, -sub), halfPx, r, power));
  acc += 1.0 - smoothstep(-aa, aa, sdfSquircleRect(pPx + vec2<f32>(-sub, sub), halfPx, r, power));
  acc += 1.0 - smoothstep(-aa, aa, sdfSquircleRect(pPx + vec2<f32>(sub, sub), halfPx, r, power));
  return acc * 0.25;
}

fn sampleClampedSource(uv: vec2<f32>) -> vec3<f32> {
  var suv = uv;
  if (u.enhanceParams.w > 0.5) {
    suv.x = 1.0 - suv.x;
  }
  let cropSize = max(u.cropBounds.zw - u.cropBounds.xy, vec2<f32>(1e-4));
  let texel = 1.0 / max(u.frameSize, vec2<f32>(1.0));
  let lo = u.cropBounds.xy + texel * 0.5;
  let hi = u.cropBounds.zw - texel * 0.5;
  let mapped = clamp(suv * cropSize + u.cropBounds.xy, lo, hi);
  return textureSampleLevel(frameTex, frameSampler, mapped, 0.0).rgb;
}

// Rotated 22-deg shrink-ring anti-shimmer sample for >2.2x minification ratios
fn sampleAntiShimmer(cardUv: vec2<f32>, fullPipeline: bool) -> vec3<f32> {
  if (!fullPipeline) {
    return sampleClampedSource(cardUv);
  }
  let cropSize = max(u.cropBounds.zw - u.cropBounds.xy, vec2<f32>(1e-4));
  let cardPx = max(u.cardHalfSize * 2.0, vec2<f32>(1.0));
  let scaleRatio = u.frameSize * cropSize / cardPx;
  let ratio = max(scaleRatio.x, scaleRatio.y);
  if (ratio <= 2.2) {
    return sampleClampedSource(cardUv);
  }
  let blend = smoothstep(2.2, 2.8, ratio);
  let angle = radians(45.0 - 23.0 * blend);
  let radius = 0.35355 + 0.09645 * blend;
  let footprint = 1.0 / cardPx;
  let nearOff = footprint * (radius * sin(angle));
  let farOff = footprint * (radius * cos(angle));

  let s1 = sampleClampedSource(cardUv + vec2<f32>(nearOff.x, farOff.y));
  let s2 = sampleClampedSource(cardUv + vec2<f32>(-farOff.x, nearOff.y));
  let s3 = sampleClampedSource(cardUv - vec2<f32>(nearOff.x, farOff.y));
  let s4 = sampleClampedSource(cardUv + vec2<f32>(farOff.x, -nearOff.y));
  let center = sampleClampedSource(cardUv);
  return mix((s1 + s2 + s3 + s4) * 0.25, center, 0.15 * blend);
}

// AMD FSR 1 style RCAS localized sharpening when canvas settles (paused / export)
fn sampleRetinaEnhanced(cardUv: vec2<f32>, fullPipeline: bool) -> vec3<f32> {
  let e = sampleAntiShimmer(cardUv, fullPipeline);
  if (!fullPipeline || u.enhanceParams.z <= 0.01) {
    return e;
  }
  let cardPx = max(u.cardHalfSize * 2.0, vec2<f32>(1.0));
  let dx = vec2<f32>(1.0 / cardPx.x, 0.0);
  let dy = vec2<f32>(0.0, 1.0 / cardPx.y);
  let b = sampleClampedSource(cardUv - dy);
  let d = sampleClampedSource(cardUv - dx);
  let f = sampleClampedSource(cardUv + dx);
  let h = sampleClampedSource(cardUv + dy);
  let min4 = min(min(b, d), min(f, h));
  let max4 = max(max(b, d), max(f, h));
  let hitMin = min4 / max(4.0 * max4, vec3<f32>(1e-5));
  let hitMax = (vec3<f32>(1.0) - max4) / min(4.0 * min4 - vec3<f32>(4.0), vec3<f32>(-1e-5));
  let lobeRgb = max(-hitMin, hitMax);
  let lobe = max(-0.1875, min(max(max(lobeRgb.x, lobeRgb.y), lobeRgb.z), 0.0)) * u.enhanceParams.z;
  return clamp((lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn evalBackground(stageUv: vec2<f32>) -> vec4<f32> {
  if (u.bgColor0.w > 1.5) {
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
  }
  let t = clamp(stageUv.x * 0.65 + stageUv.y * 0.35, 0.0, 1.0);
  return vec4<f32>(mix(u.bgColor0.rgb, u.bgColor1.rgb, t), 1.0);
}

fn compositeFragment(fragCoord: vec4<f32>, stageUv: vec2<f32>, fullPipeline: bool) -> vec4<f32> {
  var bg = evalBackground(stageUv);

  // Projective inverse homography maps output stage UV into unit card UV [0, 1]
  let hw = u.invH2.x * stageUv.x + u.invH2.y * stageUv.y + u.invH2.z;
  let cardUv = vec2<f32>(
    (u.invH0.x * stageUv.x + u.invH0.y * stageUv.y + u.invH0.z) / hw,
    (u.invH1.x * stageUv.x + u.invH1.y * stageUv.y + u.invH1.z) / hw
  );

  let cardSizePx = u.cardHalfSize * 2.0;
  let pPx = (cardUv - vec2<f32>(0.5)) * cardSizePx;

  // Ambient rounded card drop shadow
  let shadowAmt = u.cardStyle.z;
  if (shadowAmt > 0.01) {
    let shDist = sdfSquircleRect(pPx - vec2<f32>(0.0, 18.0), u.cardHalfSize, u.cardStyle.x, u.cardStyle.y);
    let shAlpha = (1.0 - smoothstep(0.0, 48.0, max(shDist, 0.0))) * shadowAmt * 0.58;
    bg = vec4<f32>(mix(bg.rgb, vec3<f32>(0.0), shAlpha), max(bg.a, shAlpha));
  }

  let cov = coverage4Tap(pPx, u.cardHalfSize, u.cardStyle.x, u.cardStyle.y);
  if (cov <= 0.001) {
    return bg;
  }

  var color = vec3<f32>(0.043, 0.051, 0.078);
  if (u.invH0.w > 0.5) {
    let blurStrength = u.motionParams.x;
    let panVec = u.motionParams.yz;
    let zoomVel = u.motionParams.w;
    if (fullPipeline && blurStrength > 0.01 && (length(panVec) > 0.0005 || abs(zoomVel) > 0.0005)) {
      let rawRay = panVec + (u.enhanceParams.xy - cardUv) * zoomVel;
      let rayLen = length(rawRay);
      let clampedRay = select(rawRay, normalize(rawRay) * MAX_ZOOM_RAY_UV, rayLen > MAX_ZOOM_RAY_UV) * blurStrength;
      let dither = interleavedNoise(fragCoord.xy);
      var accum = vec3<f32>(0.0);
      for (var i = 0; i < PATH_ZOOM_TAPS; i = i + 1) {
        let sUv = cardUv + clampedRay * ((f32(i) + dither) / f32(PATH_ZOOM_TAPS) - 0.5);
        accum += sampleRetinaEnhanced(sUv, fullPipeline);
      }
      color = accum / f32(PATH_ZOOM_TAPS);
    } else {
      color = sampleRetinaEnhanced(cardUv, fullPipeline);
    }
  }

  // Optional Liquid-Glass specular rim highlight around perimeter
  if (u.cardStyle.w > 0.5) {
    let innerDist = abs(sdfSquircleRect(pPx, u.cardHalfSize, u.cardStyle.x, u.cardStyle.y));
    let rim = (1.0 - smoothstep(0.0, 2.5, innerDist)) * (0.45 + 0.55 * clamp(1.0 - cardUv.y, 0.0, 1.0));
    color = mix(color, vec3<f32>(1.0), rim * 0.42);
  }

  return vec4<f32>(mix(bg.rgb, color, cov), mix(bg.a, 1.0, cov));
}

@fragment
fn fs_main_plain(@builtin(position) fragCoord: vec4<f32>, @location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  return compositeFragment(fragCoord, uv, false);
}

@fragment
fn fs_main_full(@builtin(position) fragCoord: vec4<f32>, @location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  return compositeFragment(fragCoord, uv, true);
}
