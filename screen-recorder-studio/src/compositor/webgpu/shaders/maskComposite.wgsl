// DistriDash Screen Studio - Bicubic B-Spline Matte Composite & Edge Color Unmixing (WGSL)
// Evaluates smoothed guided-filter coefficients at full resolution with cubic B-spline filtering
// and subtracts wall/backdrop bleed via bounded foreground color unmixing ([-0.25, +0.25]).

@group(0) @binding(0) var sharpTex: texture_2d<f32>;
@group(0) @binding(1) var blurredTex: texture_2d<f32>;
@group(0) @binding(2) var maskTex: texture_2d<f32>;
@group(0) @binding(3) var texSampler: sampler;
@group(0) @binding(4) var matteTex: texture_2d<f32>;

const MATTE_LOW: f32 = 0.25;
const MATTE_HIGH: f32 = 0.90;

struct VsOut {
  @builtin(position) position: vec4<f32>,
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
  out.position = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>(p.x * 0.5 + 0.5, 1.0 - (p.y * 0.5 + 0.5));
  return out;
}

fn cubicBSpline(t: f32) -> vec4<f32> {
  let t2 = t * t;
  let t3 = t2 * t;
  let inv = 1.0 - t;
  return vec4<f32>(
    inv * inv * inv,
    3.0 * t3 - 6.0 * t2 + 4.0,
    -3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0,
    t3
  ) / 6.0;
}

fn sampleMatteCoefficients(uv: vec2<f32>) -> vec4<f32> {
  let size = vec2<f32>(textureDimensions(matteTex));
  let position = uv * size - 0.5;
  let base = floor(position);
  let fraction = position - base;
  let wx = cubicBSpline(fraction.x);
  let wy = cubicBSpline(fraction.y);
  let gx = vec2<f32>(wx.x + wx.y, wx.z + wx.w);
  let gy = vec2<f32>(wy.x + wy.y, wy.z + wy.w);
  let x = (base.x + vec2<f32>(-0.5, 1.5) + vec2<f32>(wx.y, wx.w) / gx) / size.x;
  let y = (base.y + vec2<f32>(-0.5, 1.5) + vec2<f32>(wy.y, wy.w) / gy) / size.y;
  let top = textureSampleLevel(matteTex, texSampler, vec2<f32>(x.x, y.x), 0.0) * gx.x
    + textureSampleLevel(matteTex, texSampler, vec2<f32>(x.y, y.x), 0.0) * gx.y;
  let bottom = textureSampleLevel(matteTex, texSampler, vec2<f32>(x.x, y.y), 0.0) * gx.x
    + textureSampleLevel(matteTex, texSampler, vec2<f32>(x.y, y.y), 0.0) * gx.y;
  return top * gy.x + bottom * gy.y;
}

fn foregroundAlpha(uv: vec2<f32>, color: vec3<f32>) -> f32 {
  let coeffs = sampleMatteCoefficients(uv);
  let matte = dot(coeffs.rgb, color) + coeffs.a;
  let t = clamp((matte - MATTE_LOW) / (MATTE_HIGH - MATTE_LOW), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

@fragment
fn fs_background(in: VsOut) -> @location(0) vec4<f32> {
  let sharp = textureSampleLevel(sharpTex, texSampler, in.uv, 0.0);
  let texel = fwidth(in.uv);
  var fg = textureSampleLevel(maskTex, texSampler, in.uv, 0.0).r;
  fg = max(fg, textureSampleLevel(maskTex, texSampler, in.uv + vec2<f32>(texel.x, 0.0), 0.0).r);
  fg = max(fg, textureSampleLevel(maskTex, texSampler, in.uv - vec2<f32>(texel.x, 0.0), 0.0).r);
  fg = max(fg, textureSampleLevel(maskTex, texSampler, in.uv + vec2<f32>(0.0, texel.y), 0.0).r);
  fg = max(fg, textureSampleLevel(maskTex, texSampler, in.uv - vec2<f32>(0.0, texel.y), 0.0).r);
  let bg = 1.0 - fg;
  return vec4<f32>(sharp.rgb * bg, bg);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let sharp = textureSampleLevel(sharpTex, texSampler, in.uv, 0.0);
  let blurred = textureSampleLevel(blurredTex, texSampler, in.uv, 0.0);
  let alpha = foregroundAlpha(in.uv, sharp.rgb);
  let bg = select(sharp.rgb, blurred.rgb / max(blurred.a, 0.0001), blurred.a > 0.0001);
  return vec4<f32>(mix(bg, sharp.rgb, alpha), sharp.a);
}

@fragment
fn fs_cutout(in: VsOut) -> @location(0) vec4<f32> {
  let sharp = textureSampleLevel(sharpTex, texSampler, in.uv, 0.0);
  let alpha = foregroundAlpha(in.uv, sharp.rgb);
  let bg = textureSampleLevel(blurredTex, texSampler, in.uv, 0.0);
  var color = sharp.rgb;
  if (alpha > 0.0 && alpha < 1.0 && bg.a > 0.01) {
    let unmixed = (sharp.rgb - (1.0 - alpha) * bg.rgb / bg.a) / alpha;
    let shift = clamp(unmixed - sharp.rgb, vec3<f32>(-0.25), vec3<f32>(0.25));
    color = clamp(sharp.rgb + shift * smoothstep(0.2, 0.6, alpha), vec3<f32>(0.0), vec3<f32>(1.0));
  }
  return vec4<f32>(color, sharp.a * alpha);
}
