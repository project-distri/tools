// DistriDash Screen Studio - Color-Guided Filter Shader (WebGPU WGSL)
// Snaps low-resolution webcam segmentation masks to full-detail hair & shoulder edges by solving
// local linear ridge regression a = (Sigma + eps*I)^-1 * cov(I, p) over a 7x7 window (RADIUS = 3).

@group(0) @binding(0) var sourceTex: texture_2d<f32>;
@group(0) @binding(1) var maskTex: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;

const RADIUS: i32 = 3;
const EPSILON: f32 = 0.0001;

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

@fragment
fn fs_guide(in: VsOut) -> @location(0) vec4<f32> {
  let texel = fwidth(in.uv) * 0.25;
  var color = textureSampleLevel(sourceTex, linearSampler, in.uv + vec2<f32>(-texel.x, -texel.y), 0.0).rgb;
  color += textureSampleLevel(sourceTex, linearSampler, in.uv + vec2<f32>(texel.x, -texel.y), 0.0).rgb;
  color += textureSampleLevel(sourceTex, linearSampler, in.uv + vec2<f32>(-texel.x, texel.y), 0.0).rgb;
  color += textureSampleLevel(sourceTex, linearSampler, in.uv + vec2<f32>(texel.x, texel.y), 0.0).rgb;
  let mask = textureSampleLevel(maskTex, linearSampler, in.uv, 0.0).r;
  return vec4<f32>(color * 0.25, mask);
}

@fragment
fn fs_coefficients(in: VsOut) -> @location(0) vec4<f32> {
  let size = vec2<i32>(textureDimensions(sourceTex));
  let center = vec2<i32>(in.position.xy);
  var sumColor = vec3<f32>(0.0);
  var sumMask = 0.0;
  var sumSquares = vec3<f32>(0.0);
  var sumCross = vec3<f32>(0.0);
  var sumColorMask = vec3<f32>(0.0);

  for (var y = -RADIUS; y <= RADIUS; y += 1) {
    for (var x = -RADIUS; x <= RADIUS; x += 1) {
      let texel = textureLoad(sourceTex, clamp(center + vec2<i32>(x, y), vec2<i32>(0), size - 1), 0);
      let c = texel.rgb;
      let m = texel.a;
      sumColor += c;
      sumMask += m;
      sumSquares += c * c;
      sumCross += c.rrg * c.gbb;
      sumColorMask += c * m;
    }
  }

  let count = f32((2 * RADIUS + 1) * (2 * RADIUS + 1));
  let meanColor = sumColor / count;
  let meanMask = sumMask / count;
  let variance = sumSquares / count - meanColor * meanColor + vec3<f32>(EPSILON);
  let covariance = sumCross / count - meanColor.rrg * meanColor.gbb;
  let colorMask = sumColorMask / count - meanColor * meanMask;

  let rr = variance.x;
  let gg = variance.y;
  let bb = variance.z;
  let rg = covariance.x;
  let rb = covariance.y;
  let gb = covariance.z;

  let cRR = gg * bb - gb * gb;
  let cRG = rb * gb - rg * bb;
  let cRB = rg * gb - rb * gg;
  let cGG = rr * bb - rb * rb;
  let cGB = rb * rg - rr * gb;
  let cBB = rr * gg - rg * rg;
  let det = rr * cRR + rg * cRG + rb * cRB;

  let a = vec3<f32>(
    cRR * colorMask.x + cRG * colorMask.y + cRB * colorMask.z,
    cRG * colorMask.x + cGG * colorMask.y + cGB * colorMask.z,
    cRB * colorMask.x + cGB * colorMask.y + cBB * colorMask.z
  ) / max(abs(det), 1e-6);

  return vec4<f32>(a, meanMask - dot(a, meanColor));
}

fn smoothAlong(pos: vec4<f32>, stepDir: vec2<i32>) -> vec4<f32> {
  let size = vec2<i32>(textureDimensions(sourceTex));
  let center = vec2<i32>(pos.xy);
  var sum = vec4<f32>(0.0);
  for (var i = -RADIUS; i <= RADIUS; i += 1) {
    sum += textureLoad(sourceTex, clamp(center + stepDir * i, vec2<i32>(0), size - 1), 0);
  }
  return sum / f32(2 * RADIUS + 1);
}

@fragment
fn fs_smooth_horizontal(in: VsOut) -> @location(0) vec4<f32> {
  return smoothAlong(in.position, vec2<i32>(1, 0));
}

@fragment
fn fs_smooth_vertical(in: VsOut) -> @location(0) vec4<f32> {
  return smoothAlong(in.position, vec2<i32>(0, 1));
}
