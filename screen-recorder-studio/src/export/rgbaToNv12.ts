/**
 * @module export/rgbaToNv12
 *
 * WebGPU WGSL compute shader + pure-TS BT.709 CPU reference converter packing
 * linearized/display RGBA pixels into tightly-packed 4:2:0 semi-planar NV12 buffers
 * (`Y` plane followed by interleaved 2x2 subsampled `UV` plane) for low-bandwidth
 * WebCodecs `VideoFrame` submission.
 */

export const RGBA_TO_NV12_WGSL = /* wgsl */ `
struct Dims {
  width: u32,
  height: u32,
};

@group(0) @binding(0) var rgba_input: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> y_plane: array<u32>;
@group(0) @binding(2) var<storage, read_write> uv_plane: array<u32>;
@group(0) @binding(3) var<uniform> dims: Dims;

fn luma_bt709(rgb: vec3<f32>) -> u32 {
  let y = 16.0 + (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) * 219.0;
  return u32(clamp(round(y), 16.0, 235.0));
}

fn chroma_cb_cr(avg: vec3<f32>) -> u32 {
  let cb = u32(clamp(round(128.0 + (-0.1146 * avg.r - 0.3854 * avg.g + 0.5000 * avg.b) * 224.0), 16.0, 240.0));
  let cr = u32(clamp(round(128.0 + (0.5000 * avg.r - 0.4542 * avg.g - 0.0458 * avg.b) * 224.0), 16.0, 240.0));
  return cb | (cr << 8u);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  // Each invocation packs a 4x2 quad: two packed u32 luma words (Y) + one packed u32 (CbCrCbCr) word.
  let px = gid.x * 4u;
  let py = gid.y * 2u;
  if (px + 3u >= dims.width || py + 1u >= dims.height) {
    return;
  }

  let c00 = textureLoad(rgba_input, vec2<i32>(i32(px), i32(py)), 0).rgb;
  let c10 = textureLoad(rgba_input, vec2<i32>(i32(px + 1u), i32(py)), 0).rgb;
  let c20 = textureLoad(rgba_input, vec2<i32>(i32(px + 2u), i32(py)), 0).rgb;
  let c30 = textureLoad(rgba_input, vec2<i32>(i32(px + 3u), i32(py)), 0).rgb;
  let c01 = textureLoad(rgba_input, vec2<i32>(i32(px), i32(py + 1u)), 0).rgb;
  let c11 = textureLoad(rgba_input, vec2<i32>(i32(px + 1u), i32(py + 1u)), 0).rgb;
  let c21 = textureLoad(rgba_input, vec2<i32>(i32(px + 2u), i32(py + 1u)), 0).rgb;
  let c31 = textureLoad(rgba_input, vec2<i32>(i32(px + 3u), i32(py + 1u)), 0).rgb;

  let yRow0 =
    luma_bt709(c00) |
    (luma_bt709(c10) << 8u) |
    (luma_bt709(c20) << 16u) |
    (luma_bt709(c30) << 24u);
  let yRow1 =
    luma_bt709(c01) |
    (luma_bt709(c11) << 8u) |
    (luma_bt709(c21) << 16u) |
    (luma_bt709(c31) << 24u);

  y_plane[(py * dims.width + px) >> 2u] = yRow0;
  y_plane[((py + 1u) * dims.width + px) >> 2u] = yRow1;

  let pair0 = chroma_cb_cr((c00 + c10 + c01 + c11) * 0.25);
  let pair1 = chroma_cb_cr((c20 + c30 + c21 + c31) * 0.25);
  uv_plane[((py >> 1u) * dims.width + px) >> 2u] = pair0 | (pair1 << 16u);
}
`;

/**
 * Pure-TS BT.709 video-range RGBA -> planar NV12 converter matching `RGBA_TO_NV12_WGSL`.
 * Dimensions must be even (`width % 2 === 0 && height % 2 === 0`).
 */
export function convertRgbaToNv12(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Uint8Array {
  if (width <= 0 || height <= 0 || width % 2 !== 0 || height % 2 !== 0) {
    throw new Error(`NV12 requires even non-zero dimensions, got ${width}x${height}`);
  }
  const ySize = width * height;
  const uvSize = (width * height) / 2;
  const nv12 = new Uint8Array(ySize + uvSize);

  const clampByte = (v: number, min: number, max: number) =>
    v < min ? min : v > max ? max : Math.round(v);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const p = (rowOffset + x) * 4;
      const r = (rgba[p] ?? 0) / 255;
      const g = (rgba[p + 1] ?? 0) / 255;
      const b = (rgba[p + 2] ?? 0) / 255;
      const luma = 16 + (0.2126 * r + 0.7152 * g + 0.0722 * b) * 219;
      nv12[rowOffset + x] = clampByte(luma, 16, 235);
    }
  }

  for (let y = 0; y < height; y += 2) {
    const uvRow = ySize + (y / 2) * width;
    for (let x = 0; x < width; x += 2) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const p = ((y + dy) * width + (x + dx)) * 4;
          rSum += rgba[p] ?? 0;
          gSum += rgba[p + 1] ?? 0;
          bSum += rgba[p + 2] ?? 0;
        }
      }
      const r = rSum / (4 * 255);
      const g = gSum / (4 * 255);
      const b = bSum / (4 * 255);
      const cb = 128 + (-0.1146 * r - 0.3854 * g + 0.5 * b) * 224;
      const cr = 128 + (0.5 * r - 0.4542 * g - 0.0458 * b) * 224;
      nv12[uvRow + x] = clampByte(cb, 16, 240);
      nv12[uvRow + x + 1] = clampByte(cr, 16, 240);
    }
  }

  return nv12;
}
