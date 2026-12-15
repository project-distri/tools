/**
 * @fileoverview Backdrop Surface Finishing & Procedural Overlays
 *
 * Implements the surface polish passes invoked by `src/engine/render/background.ts`
 * in the DistriDash Screenshot Beautifier Canvas 2D pipeline:
 * 1. **Ordered Triangular-PDF LSB Dither (`ditherRegion`)**: Eliminates visible 8-bit
 *    quantization banding across smooth linear, radial, conic, OKLab mesh, and CSS gradients.
 * 2. **Procedural Surface Textures (`drawTexture`)**: Cached seamless `paper`, `canvas`
 *    weave, and `halftone` pattern tiles composited in `"overlay"` mode.
 * 3. **Geometric Pattern Overlays (`drawPattern`)**: Vector `grid`, `dots`, and diagonal
 *    `lines` overlays scaled uniformly with canvas resolution.
 * 4. **Radial Vignette & Spotlight (`drawVignette`)**: Focus-centered edge darkening and
 *    optional `"screen"`-blended center glow anchored behind the primary card quad.
 *
 * Primary exports:
 * - {@link ditherRegion}
 * - {@link drawTexture}
 * - {@link drawPattern}
 * - {@link drawVignette}
 */
import { mulberry32 } from "../math/random";
import { toCss } from "../math/color";
import type { BackgroundPatternSpec, TextureSpec, VignetteSpec } from "../scene/types";
import type { RenderCache } from "./cache";
import { type Ctx2D, type RenderEnvironment, get2d, makeImageData } from "./env";

/** Tile side length (power of two so modulo indexing reduces to bitmask `& 63`). */
const DITHER_SIZE = 64;

/**
 * Precomputed 64x64 triangular-PDF dither table in `[-0.75, +0.75]` LSB.
 * Summing two independent uniform `[0, 1)` PRNG samples produces a triangular
 * distribution whose perceptual variance removes Mach banding with minimal noise floor.
 */
const DITHER_TABLE = /* @__PURE__ */ (() => {
  const rng = mulberry32(0x4f1bbcdc);
  const t = new Float32Array(DITHER_SIZE * DITHER_SIZE);
  for (let i = 0; i < t.length; i++) {
    t[i] = (rng() + rng() - 1) * 0.75;
  }
  return t;
})();

/**
 * Applies subtle `±0.75` LSB triangular-PDF ordered dithering directly onto the RGB
 * channels of an offscreen `w x h` canvas buffer to prevent 8-bit gradient banding.
 * Alpha channel (`idx + 3`) is left untouched.
 *
 * @param ctx - 2D context of the offscreen gradient canvas (preferably created with `willReadFrequently: true`).
 * @param w - Canvas width in physical pixels.
 * @param h - Canvas height in physical pixels.
 */
export function ditherRegion(ctx: Ctx2D, w: number, h: number): void {
  if (w <= 0 || h <= 0) return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    // Bitmask wraps modulo 64 without branching.
    const rowOffset = (y & (DITHER_SIZE - 1)) * DITHER_SIZE;
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const noise = DITHER_TABLE[rowOffset + (x & (DITHER_SIZE - 1))]!;
      d[idx] = d[idx]! + noise;
      d[idx + 1] = d[idx + 1]! + noise;
      d[idx + 2] = d[idx + 2]! + noise;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Generates (and caches in `deps.cache`) a seamless procedural texture tile (`paper`,
 * `canvas`, or `halftone`) and composites it across `w x h` using `"overlay"` blending.
 *
 * @param ctx - Destination 2D context.
 * @param spec - Texture kind (`"paper" | "canvas" | "halftone"`), strength, and PRNG seed.
 * @param w - Destination width in physical pixels.
 * @param h - Destination height in physical pixels.
 * @param deps - Render environment, cache, and canvas export scale factor.
 */
export function drawTexture(
  ctx: Ctx2D,
  spec: TextureSpec,
  w: number,
  h: number,
  deps: { env: RenderEnvironment; cache: RenderCache; scale: number },
): void {
  if (spec.strength <= 0.001) return;
  // Halftone dot spacing scales with output resolution; paper/canvas remain crisp 128px noise tiles.
  const tile = spec.kind === "halftone" ? Math.max(12, Math.round(14 * deps.scale)) : 128;
  const seed = spec.seed ?? 1337;
  const key = `tex:${spec.kind}:${seed}:${spec.strength.toFixed(3)}:${tile}`;
  const tileCanvas = deps.cache.get(key, () => {
    const c = deps.env.createCanvas(tile, tile);
    const g = get2d(c);
    if (spec.kind === "halftone") {
      g.fillStyle = "rgba(0,0,0,0)";
      g.clearRect(0, 0, tile, tile);
      const r = tile * 0.22;
      // Alternating highlight and shadow dot pairs on opposing quadrants form a 45-degree halftone grid.
      g.fillStyle = `rgba(255,255,255,${Math.min(0.45, spec.strength * 0.4)})`;
      for (const [cx, cy] of [
        [tile * 0.25, tile * 0.25],
        [tile * 0.75, tile * 0.75],
      ] as const) {
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = `rgba(0,0,0,${Math.min(0.35, spec.strength * 0.35)})`;
      for (const [cx, cy] of [
        [tile * 0.75, tile * 0.25],
        [tile * 0.25, tile * 0.75],
      ] as const) {
        g.beginPath();
        g.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      const data = new Uint8ClampedArray(tile * tile * 4);
      const rng = mulberry32(seed);
      const amp = Math.min(1, spec.strength) * (spec.kind === "paper" ? 36 : 48);
      for (let y = 0; y < tile; y++) {
        for (let x = 0; x < tile; x++) {
          let v = 128 + (rng() - 0.5) * amp;
          if (spec.kind === "canvas") {
            // 2x2 woven checkerboard modulation mimics linen/canvas warp & weft threads.
            const weave = (x % 4 < 2 ? 1 : -1) * (y % 4 < 2 ? 1 : -1) * amp * 0.35;
            v += weave;
          }
          const idx = (y * tile + x) * 4;
          data[idx] = data[idx + 1] = data[idx + 2] = Math.max(0, Math.min(255, v));
          data[idx + 3] = 255;
        }
      }
      g.putImageData(makeImageData(deps.env, data, tile, tile), 0, 0);
    }
    return { value: c, bytes: tile * tile * 4 };
  });

  const pat = ctx.createPattern(tileCanvas, "repeat");
  if (!pat) return;
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = spec.kind === "halftone" ? Math.min(1, spec.strength) : Math.min(0.85, spec.strength);
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/**
 * Draws a crisp vector geometric pattern overlay (`"grid"`, `"dots"`, or diagonal `"lines"`)
 * across the full `w x h` backdrop.
 *
 * @param ctx - Destination 2D context.
 * @param pattern - Pattern kind, spacing (in logical units), opacity, and stroke/fill color.
 * @param w - Canvas width in physical pixels.
 * @param h - Canvas height in physical pixels.
 * @param scale - Render scale multiplier mapping logical spacing to physical pixels.
 */
export function drawPattern(
  ctx: Ctx2D,
  pattern: BackgroundPatternSpec,
  w: number,
  h: number,
  scale: number,
): void {
  if (pattern.kind === "none" || pattern.opacity <= 0.001) return;
  const step = Math.max(8, pattern.spacing * scale);
  ctx.save();
  ctx.globalAlpha = Math.min(1, pattern.opacity);
  ctx.strokeStyle = toCss(pattern.color);
  ctx.fillStyle = toCss(pattern.color);
  ctx.lineWidth = Math.max(1, scale);

  if (pattern.kind === "grid") {
    ctx.beginPath();
    for (let x = step / 2; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = step / 2; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  } else if (pattern.kind === "lines") {
    ctx.beginPath();
    // Sweep across [-h, w + h) so 45-degree diagonal lines cover all four canvas corners.
    for (let d = -h; d < w + h; d += step) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d - h, h);
    }
    ctx.stroke();
  } else if (pattern.kind === "dots") {
    const r = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    for (let y = step / 2; y < h; y += step) {
      for (let x = step / 2; x < w; x += step) {
        // Explicit moveTo before arc avoids unintended connecting lines between dots.
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Renders a radial edge vignette and/or `"screen"`-blended spotlight centered at `focus`.
 *
 * @param ctx - Destination 2D context.
 * @param spec - Vignette darkness strength, tint color, and optional spotlight boost.
 * @param w - Canvas width in physical pixels.
 * @param h - Canvas height in physical pixels.
 * @param focus - Focal point in physical pixels (typically the centroid of the primary card quad).
 */
export function drawVignette(
  ctx: Ctx2D,
  spec: VignetteSpec,
  w: number,
  h: number,
  focus: { x: number; y: number },
): void {
  if (spec.strength <= 0.001 && (!spec.spotlight || spec.spotlight <= 0.001)) return;
  const rOuter = Math.hypot(w, h) * 0.65;
  if (spec.strength > 0.001) {
    const g = ctx.createRadialGradient(focus.x, focus.y, rOuter * 0.25, focus.x, focus.y, rOuter);
    g.addColorStop(0, toCss(spec.color, 0));
    g.addColorStop(1, toCss(spec.color, Math.min(0.85, spec.strength)));
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  if (spec.spotlight && spec.spotlight > 0.001) {
    const g = ctx.createRadialGradient(focus.x, focus.y, 0, focus.x, focus.y, rOuter * 0.72);
    g.addColorStop(0, `rgba(255,255,255,${Math.min(0.35, spec.spotlight * 0.35)})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
