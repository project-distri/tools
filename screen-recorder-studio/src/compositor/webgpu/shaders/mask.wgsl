// DistriDash Screen Studio - Privacy Mask & Highlight Fragment Shader (WebGPU WGSL)
// Evaluates Pixelate, Gaussian-like Box Blur, Solid Redact, and Spotlight Highlight regions
// in card/footage coordinate space with isotropic feathering.

struct MaskUniforms {
  outputSize: vec2<f32>,
  // Normalized center (cx, cy) and half-size (hx, hy) inside stage UV
  rectCenter: vec2<f32>,
  rectHalfSize: vec2<f32>,
  // (mode: 0=pixelate,1=blur,2=solid,3=highlight | intensity | feather | darkOutside)
  params: vec4<f32>,
  solidColor: vec4<f32>,
};

@group(0) @binding(0) var<uniform> m: MaskUniforms;
@group(0) @binding(1) var sceneTex: texture_2d<f32>;
@group(0) @binding(2) var sceneSampler: sampler;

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

@fragment
fn fs_mask(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let base = textureSampleLevel(sceneTex, sceneSampler, uv, 0.0);
  let delta = abs(uv - m.rectCenter) - m.rectHalfSize;
  let dist = length(max(delta, vec2<f32>(0.0))) + min(max(delta.x, delta.y), 0.0);
  let feather = max(m.params.z, 0.002);
  let inside = 1.0 - smoothstep(-feather, feather, dist);
  let mode = u32(round(m.params.x));

  if (mode == 3u) {
    // Spotlight highlight dims outside the focus rectangle
    let dimFactor = clamp(m.params.y * 0.65, 0.0, 0.85);
    return vec4<f32>(mix(base.rgb * (1.0 - dimFactor), base.rgb, inside), base.a);
  }

  if (inside <= 0.001) {
    return base;
  }

  if (mode == 2u) {
    // Solid fill redaction
    return vec4<f32>(mix(base.rgb, m.solidColor.rgb, inside * clamp(m.params.y, 0.0, 1.0)), base.a);
  }

  if (mode == 0u) {
    // Mosaic pixelation clamped strictly inside mask box
    let blockPx = mix(6.0, 36.0, clamp(m.params.y, 0.0, 1.0));
    let grid = max(m.outputSize / blockPx, vec2<f32>(2.0));
    let qUv = clamp(
      (floor(uv * grid) + vec2<f32>(0.5)) / grid,
      m.rectCenter - m.rectHalfSize,
      m.rectCenter + m.rectHalfSize
    );
    let pix = textureSampleLevel(sceneTex, sceneSampler, qUv, 0.0).rgb;
    return vec4<f32>(mix(base.rgb, pix, inside), base.a);
  }

  // Soft multi-tap redaction blur
  let radius = mix(4.0, 22.0, clamp(m.params.y, 0.0, 1.0)) / max(m.outputSize, vec2<f32>(1.0));
  var sum = vec3<f32>(0.0);
  var w = 0.0;
  for (var x = -2; x <= 2; x = x + 1) {
    for (var y = -2; y <= 2; y = y + 1) {
      let tapUv = clamp(
        uv + vec2<f32>(f32(x), f32(y)) * radius,
        m.rectCenter - m.rectHalfSize,
        m.rectCenter + m.rectHalfSize
      );
      sum += textureSampleLevel(sceneTex, sceneSampler, tapUv, 0.0).rgb;
      w += 1.0;
    }
  }
  return vec4<f32>(mix(base.rgb, sum / max(w, 1.0), inside), base.a);
}
