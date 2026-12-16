/**
 * @fileoverview Deterministic Inverse-Homography Perspective Warp for 3D Card Tilt
 *
 * Performs CPU-side projective texture mapping for tilted cards and floor reflections
 * in DistriDash Screenshot Beautifier (`render.ts`), ensuring bit-identical output across
 * DOM canvases, OffscreenCanvas workers, and 4K exports without WebGL context limits or
 * diagonal triangle-mesh seams.
 *
 * Key Numerical & Rendering Invariants:
 * - **Premultiplied Alpha**: Straight-alpha bilinear interpolation bleeds transparent black
 *   `(0, 0, 0, 0)` into anti-aliased edge pixels, producing dark fringes. Converting to
 *   premultiplied alpha before box-mipmap downsampling and bilinear sampling keeps curved
 *   corners and shadows clean.
 * - **Jacobian-Driven Trilinear Mipmapping**: For each destination pixel center, the local
 *   minification ratio is `sqrt(|det(M)| / sw^3)`, derived from the determinant of the
 *   2D homography Jacobian. This selects and linearly blends adjacent 2x-halved mip levels
 *   (`0..4`) so foreshortened back edges never alias or shimmer during 3D animations.
 * - **Tight Clipped Bounding Box**: Projects source corners forward to clip the output
 *   buffer to `[0, destW) x [0, destH)`, avoiding allocations for offscreen tilt overhangs.
 */
import { type Mat3, applyMat3, invert } from "../math/matrix";
import { boundsOfPoints } from "../math/geometry";
import { type CanvasLike, type RenderEnvironment, get2d, makeImageData } from "./env";

/** One mipmap pyramid level storing premultiplied RGBA pixels. */
interface Level {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

/** Converts straight RGBA pixel bytes into premultiplied RGBA bytes (`r, g, b` scaled by `a / 255`). */
function premultiply(src: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3]!;
    if (a === 0) continue;
    if (a === 255) {
      out[i] = src[i]!;
      out[i + 1] = src[i + 1]!;
      out[i + 2] = src[i + 2]!;
      out[i + 3] = 255;
      continue;
    }
    const f = a / 255;
    out[i] = src[i]! * f + 0.5;
    out[i + 1] = src[i + 1]! * f + 0.5;
    out[i + 2] = src[i + 2]! * f + 0.5;
    out[i + 3] = a;
  }
  return out;
}

/** Builds the next coarser 2x box-filtered mipmap level with rounded integer averaging (`+ 2 >> 2`). */
function halve(l: Level): Level {
  const w = Math.max(1, l.w >> 1);
  const h = Math.max(1, l.h >> 1);
  const out = new Uint8ClampedArray(w * h * 4);
  const s = l.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.min(l.h - 1, y * 2);
    const y1 = Math.min(l.h - 1, y * 2 + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.min(l.w - 1, x * 2);
      const x1 = Math.min(l.w - 1, x * 2 + 1);
      const a = (y0 * l.w + x0) * 4;
      const b = (y0 * l.w + x1) * 4;
      const c = (y1 * l.w + x0) * 4;
      const d = (y1 * l.w + x1) * 4;
      const o = (y * w + x) * 4;
      out[o] = (s[a]! + s[b]! + s[c]! + s[d]! + 2) >> 2;
      out[o + 1] = (s[a + 1]! + s[b + 1]! + s[c + 1]! + s[d + 1]! + 2) >> 2;
      out[o + 2] = (s[a + 2]! + s[b + 2]! + s[c + 2]! + s[d + 2]! + 2) >> 2;
      out[o + 3] = (s[a + 3]! + s[b + 3]! + s[c + 3]! + s[d + 3]! + 2) >> 2;
    }
  }
  return { data: out, w, h };
}

/**
 * Performs zero-padded premultiplied bilinear sampling at pixel-center coordinates `(u, v)`
 * on mip level `l`, writing `[r, g, b, a]` into reusable scratch array `out`.
 */
function sample(l: Level, u: number, v: number, out: Float64Array): void {
  // Shift by -0.5 so integer indices align with pixel centers `(i + 0.5, j + 0.5)`.
  const x = u - 0.5;
  const y = v - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const w = l.w;
  const h = l.h;
  const d = l.data;
  out[0] = out[1] = out[2] = out[3] = 0;
  for (let j = 0; j < 2; j++) {
    const yy = y0 + j;
    // Out-of-bounds texels contribute 0 premultiplied RGBA for smooth external edge anti-aliasing.
    if (yy < 0 || yy >= h) continue;
    const wy = j ? fy : 1 - fy;
    for (let i = 0; i < 2; i++) {
      const xx = x0 + i;
      if (xx < 0 || xx >= w) continue;
      const wgt = wy * (i ? fx : 1 - fx);
      if (wgt === 0) continue;
      const k = (yy * w + xx) * 4;
      out[0] += d[k]! * wgt;
      out[1] += d[k + 1]! * wgt;
      out[2] += d[k + 2]! * wgt;
      out[3] += d[k + 3]! * wgt;
    }
  }
}

/** Cached premultiplied mipmap pyramid built once per static card raster (`levels[0..4]`). */
export interface WarpPyramid {
  /** Base raster width in physical pixels (`levels[0].w`). */
  sw: number;
  /** Base raster height in physical pixels (`levels[0].h`). */
  sh: number;
  /** Progressively halved premultiplied RGBA levels (`0` = base, `1..4` lazily built on demand). */
  levels: Level[];
}

/** Returns exact backing byte footprint across all currently materialized mip levels. */
export function warpPyramidBytes(pyramid: WarpPyramid): number {
  let bytes = 0;
  for (const lvl of pyramid.levels) bytes += lvl.data.byteLength;
  return bytes;
}

/**
 * Extracts and premultiplies the base RGBA buffer from `src` into a reusable {@link WarpPyramid}.
 * Mip levels `1..4` are populated lazily on demand so flat cards without steep minification pay zero upfront mip cost.
 */
export function buildWarpPyramid(
  src: CanvasLike,
  srcW: number,
  srcH: number,
): WarpPyramid {
  const raw = get2d(src, { willReadFrequently: true }).getImageData(0, 0, srcW, srcH).data;
  return {
    sw: srcW,
    sh: srcH,
    levels: [{ data: premultiply(raw), w: srcW, h: srcH }],
  };
}

/**
 * Tight cropped output canvas and its integer top-left placement offset inside destination space.
 */
export interface WarpResult {
  /** Rasterized canvas sized to the clipped projected bounding box (`ow x oh`). */
  canvas: CanvasLike;
  /** Destination X offset in physical pixels where `canvas` should be blitted. */
  x: number;
  /** Destination Y offset in physical pixels where `canvas` should be blitted. */
  y: number;
}

/**
 * Projects a precomputed {@link WarpPyramid} into `[0, destW) x [0, destH)` under homography
 * `destFromSrc`.
 *
 * When `interactive` is `true` (active 3D joystick/slider drag), uses single-mip bilinear
 * sampling without per-pixel `sqrt`/`log2` evaluations for ~4× higher frame throughput while
 * leaving full-precision trilinear sampling active for resting frames and exports.
 */
export function warpPerspectiveFromPyramid(
  env: RenderEnvironment,
  pyramid: WarpPyramid,
  destFromSrc: Mat3,
  destW: number,
  destH: number,
  interactive = false,
): WarpResult | null {
  const { sw: srcW, sh: srcH, levels } = pyramid;
  const M = invert(destFromSrc);
  if (!M) return null;
  const corners = [
    applyMat3(destFromSrc, { x: 0, y: 0 }),
    applyMat3(destFromSrc, { x: srcW, y: 0 }),
    applyMat3(destFromSrc, { x: srcW, y: srcH }),
    applyMat3(destFromSrc, { x: 0, y: srcH }),
  ];
  const bb = boundsOfPoints(corners);
  const x0 = Math.max(0, Math.floor(bb.x));
  const y0 = Math.max(0, Math.floor(bb.y));
  const x1 = Math.min(destW, Math.ceil(bb.x + bb.width));
  const y1 = Math.min(destH, Math.ceil(bb.y + bb.height));
  const ow = x1 - x0;
  const oh = y1 - y0;
  if (ow <= 0 || oh <= 0) return null;

  const out = new Uint8ClampedArray(ow * oh * 4);
  const s0 = new Float64Array(4);
  const s1 = new Float64Array(4);
  const getLevel = (n: number): Level => {
    while (levels.length <= n) levels.push(halve(levels[levels.length - 1]!));
    return levels[n]!;
  };
  const MAX_LEVEL = 4;

  if (interactive) {
    // Interactive fast path: select one coarse mip once per card instead of computing sqrt/log2 per pixel.
    const edgeRatio = Math.max(srcW / Math.max(1, bb.width), srcH / Math.max(1, bb.height));
    const fastIdx = edgeRatio >= 3.2 ? 2 : edgeRatio >= 1.7 ? 1 : 0;
    const fastLvl = getLevel(fastIdx);
    const scaleU = fastLvl.w / srcW;
    const scaleV = fastLvl.h / srcH;

    for (let y = 0; y < oh; y++) {
      const py = y0 + y + 0.5;
      let sx = M[0] * (x0 + 0.5) + M[1] * py + M[2];
      let sy = M[3] * (x0 + 0.5) + M[4] * py + M[5];
      let sw = M[6] * (x0 + 0.5) + M[7] * py + M[8];
      for (let x = 0; x < ow; x++, sx += M[0], sy += M[3], sw += M[6]) {
        if (sw <= 1e-9) continue;
        const u = sx / sw;
        const v = sy / sw;
        if (u < -1 || v < -1 || u > srcW + 1 || v > srcH + 1) continue;
        sample(fastLvl, u * scaleU, v * scaleV, s0);
        const a = s0[3]!;
        if (a < 0.5) continue;
        const o = (y * ow + x) * 4;
        const inv = 255 / a;
        out[o] = s0[0]! * inv + 0.5;
        out[o + 1] = s0[1]! * inv + 0.5;
        out[o + 2] = s0[2]! * inv + 0.5;
        out[o + 3] = a + 0.5;
      }
    }

    const canvas = env.createCanvas(ow, oh);
    get2d(canvas).putImageData(makeImageData(env, out, ow, oh), 0, 0);
    return { canvas, x: x0, y: y0 };
  }

  // Determinant of inverse homography M drives local Jacobian area magnification/minification.
  const detM = Math.abs(
    M[0] * (M[4] * M[8] - M[5] * M[7]) -
      M[1] * (M[3] * M[8] - M[5] * M[6]) +
      M[2] * (M[3] * M[7] - M[4] * M[6]),
  );

  for (let y = 0; y < oh; y++) {
    const py = y0 + y + 0.5;
    // Incremental scanline evaluation of homogeneous coordinates `(sx, sy, sw) = M * (x + 0.5, py, 1)`.
    let sx = M[0] * (x0 + 0.5) + M[1] * py + M[2];
    let sy = M[3] * (x0 + 0.5) + M[4] * py + M[5];
    let sw = M[6] * (x0 + 0.5) + M[7] * py + M[8];
    for (let x = 0; x < ow; x++, sx += M[0], sy += M[3], sw += M[6]) {
      // Skip pixels on or behind the projective horizon (`w <= 0`).
      if (sw <= 1e-9) continue;
      const u = sx / sw;
      const v = sy / sw;
      if (u < -1 || v < -1 || u > srcW + 1 || v > srcH + 1) continue;
      // Local isotropic source-texels-per-dest-pixel scale: sqrt(|det(J_M)|) = sqrt(|det(M)| / sw^3).
      const scale = Math.sqrt(detM / (sw * sw * sw));
      let r: number;
      let g: number;
      let b: number;
      let a: number;
      if (scale <= 1.15) {
        sample(levels[0]!, u, v, s0);
        [r, g, b, a] = [s0[0]!, s0[1]!, s0[2]!, s0[3]!];
      } else {
        // Trilinear blend between mip level `n` and `n + 1` along continuous `log2(scale)`.
        const lod = Math.min(MAX_LEVEL, Math.log2(scale));
        const n = Math.floor(lod);
        const t = lod - n;
        const la = getLevel(n);
        sample(la, (u * la.w) / srcW, (v * la.h) / srcH, s0);
        if (t > 0.001 && n < MAX_LEVEL) {
          const lb = getLevel(n + 1);
          sample(lb, (u * lb.w) / srcW, (v * lb.h) / srcH, s1);
          r = s0[0]! + (s1[0]! - s0[0]!) * t;
          g = s0[1]! + (s1[1]! - s0[1]!) * t;
          b = s0[2]! + (s1[2]! - s0[2]!) * t;
          a = s0[3]! + (s1[3]! - s0[3]!) * t;
        } else {
          [r, g, b, a] = [s0[0]!, s0[1]!, s0[2]!, s0[3]!];
        }
      }
      if (a < 0.5) continue;
      const o = (y * ow + x) * 4;
      // Un-premultiply back into straight RGBA bytes for standard Canvas ImageData output.
      const inv = 255 / a;
      out[o] = r * inv + 0.5;
      out[o + 1] = g * inv + 0.5;
      out[o + 2] = b * inv + 0.5;
      out[o + 3] = a + 0.5;
    }
  }
  const canvas = env.createCanvas(ow, oh);
  get2d(canvas).putImageData(makeImageData(env, out, ow, oh), 0, 0);
  return { canvas, x: x0, y: y0 };
}

/**
 * Projects a flat offscreen `src` card canvas (`srcW x srcH`) into `[0, destW) x [0, destH)`
 * under 3x3 homography `destFromSrc` via inverse mapping (`M = invert(destFromSrc)`).
 */
export function warpPerspective(
  env: RenderEnvironment,
  src: CanvasLike,
  srcW: number,
  srcH: number,
  destFromSrc: Mat3,
  destW: number,
  destH: number,
  interactive = false,
): WarpResult | null {
  const pyramid = buildWarpPyramid(src, srcW, srcH);
  return warpPerspectiveFromPyramid(env, pyramid, destFromSrc, destW, destH, interactive);
}
