/**
 * @fileoverview Screenshot Tone, Edge-Color Sampling, and Upscale Advice for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Reads decoded {@link AssetSource} rasters through {@link RenderEnvironment} and memoizes tiny
 *   fixed-grid sampling results in {@link RenderCache}. Consumed by `src/engine/render/render.ts`
 *   (to resolve `frame.theme === "auto"`), `src/engine/render/card.ts` (to fill `inset.color === "auto"`
 *   and tall-screenshot fades), and UI upscaling/advice badges.
 *
 * Invariants:
 * - {@link topBandLightness} and {@link sampleEdgeColor} downsample onto fixed `64×6` and `48×48`
 *   scratch canvases regardless of display zoom or export multiplier so preview and export agree.
 * - Scratch 2D contexts request `{ willReadFrequently: true }` so Chromium/Firefox keep backing stores
 *   in CPU memory instead of triggering expensive GPU readbacks on `getImageData`.
 *
 * Primary exports:
 * - {@link DARK_TOP_THRESHOLD}, {@link topBandLightness}, {@link themeForLightness}
 * - {@link sampleEdgeColor}, {@link SourceAdvice}, {@link sourceAdvice}
 */
import { type AssetSource, pickImage } from "../assets/types";
import { rgbToOklab, toHex } from "../math/color";
import type { RenderCache } from "../render/cache";
import { type RenderEnvironment, get2d } from "../render/env";
import type { CropRect, FrameTheme } from "../scene/types";

/** OKLab lightness threshold below which a screenshot's top band reads as a dark UI. */
export const DARK_TOP_THRESHOLD = 0.6;

/**
 * Compute alpha-weighted mean OKLab lightness (`0..1`) across the top 5% band of the visible crop,
 * or `null` when that band is mostly transparent. Sampled onto a fixed `64×6` grid so interactive
 * stage preview and scaled export always select identical frame themes.
 *
 * @param env Cross-environment Canvas factory.
 * @param cache Byte-budgeted render cache keyed by asset ID, mip width, and crop bounds.
 * @param src Source image asset descriptor.
 * @param crop Normalized `[0..1]` active crop rectangle.
 * @returns Mean OKLab lightness in `[0..1]`, or `null` when unavailable or predominantly transparent.
 */
export function topBandLightness(
  env: RenderEnvironment,
  cache: RenderCache,
  src: AssetSource,
  crop: CropRect,
): number | null {
  const img = pickImage(src, 0);
  if (!img) return null;
  const key = `tone:${src.id}:${img.width}:${crop.x},${crop.y},${crop.width},${crop.height}`;
  return cache.get(key, () => {
    const W = 64;
    const H = 6;
    const sx = crop.x * img.width;
    const sy = crop.y * img.height;
    const sw = Math.max(1, crop.width * img.width);
    // Clamp top band height to at least 2px (and never taller than the crop) so very short strips stay valid.
    const sh = Math.max(
      1,
      Math.min(crop.height * img.height, Math.max(2, 0.05 * crop.height * img.height)),
    );
    const c = env.createCanvas(W, H);
    const g = get2d(c, { willReadFrequently: true });
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(img.image, sx, sy, sw, sh, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < d.length; i += 4) {
      const a = (d[i + 3] ?? 0) / 255;
      if (a < 0.05) continue;
      sum += rgbToOklab(d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0).L * a;
      weight += a;
    }
    // Require at least 25% opaque coverage before trusting the sampled top-band tone.
    const value = weight < W * H * 0.25 ? null : sum / weight;
    return { value, bytes: 64 };
  });
}

/**
 * Resolve `"light"` or `"dark"` window/device chrome for a top-band OKLab lightness `L`.
 *
 * @param L Mean top-band lightness from {@link topBandLightness}, or `null` (defaults to `"light"`).
 * @returns Resolved {@link FrameTheme} (`"dark"` when `L < DARK_TOP_THRESHOLD`, otherwise `"light"`).
 */
export function themeForLightness(L: number | null): FrameTheme {
  return L !== null && L < DARK_TOP_THRESHOLD ? "dark" : "light";
}

/**
 * Sample the average color along the 1px outer perimeter ring of the visible crop, memoized in `cache`.
 * Used for laptop letterboxing (`screenFill: "edge"`), tall-capture bottom fades, and `"auto"` inset matte color.
 *
 * @param env Cross-environment Canvas factory.
 * @param cache Byte-budgeted render cache.
 * @param src Source image asset descriptor.
 * @param crop Normalized `[0..1]` active crop rectangle.
 * @returns Hex color string (`"#ffffff"` fallback when asset is missing or transparent).
 */
export function sampleEdgeColor(
  env: RenderEnvironment,
  cache: RenderCache,
  src: AssetSource,
  crop: CropRect,
): string {
  const img = pickImage(src, 0);
  if (!img) return "#ffffff";
  const key = `edge:${src.id}:${img.width}:${crop.x},${crop.y},${crop.width},${crop.height}`;
  return cache.get(key, () => {
    const N = 48;
    const sx = crop.x * img.width;
    const sy = crop.y * img.height;
    const sw = Math.max(1, crop.width * img.width);
    const sh = Math.max(1, crop.height * img.height);
    const c = env.createCanvas(N, N);
    const g = get2d(c, { willReadFrequently: true });
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(img.image, sx, sy, sw, sh, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data;
    let r = 0;
    let gr = 0;
    let b = 0;
    let n = 0;
    const add = (x: number, y: number) => {
      const i = (y * N + x) * 4;
      // Ignore transparent/semi-transparent pixels along anti-aliased window captures.
      if ((d[i + 3] ?? 0) < 128) return;
      r += d[i] ?? 0;
      gr += d[i + 1] ?? 0;
      b += d[i + 2] ?? 0;
      n++;
    };
    // Walk top/bottom rows and left/right columns (excluding corners on vertical pass so corners are weighted once).
    for (let x = 0; x < N; x++) {
      add(x, 0);
      add(x, N - 1);
    }
    for (let y = 1; y < N - 1; y++) {
      add(0, y);
      add(N - 1, y);
    }
    const hex = n > 0 ? toHex({ r: r / n, g: gr / n, b: b / n, a: 1 }) : "#ffffff";
    return { value: hex, bytes: 64 };
  });
}

/** Diagnostic metadata describing whether a small screenshot benefits from integer crisp upscaling. */
export interface SourceAdvice {
  /** `true` when the longer edge is under `1000px`. */
  small: boolean;
  /** Recommended integer/ceil upscale multiplier (`1..8`) matching layout `upscaleFactor()`. */
  upscale: number;
  /** `true` when `upscale >= 2` (nearest-neighbor / crisp scaling advice applies). */
  crisp: boolean;
  /** Human-readable status banner message, or `null` when source resolution is sufficient. */
  message: string | null;
}

/**
 * Evaluate source screenshot dimensions and recommend automatic crisp upscaling when `< 1000px`.
 * Mirrors `upscaleFactor()` in `src/engine/layout/layout.ts` (`ceil(1200 / long)` capped at `8`).
 *
 * @param size Natural pixel dimensions of the imported screenshot.
 * @returns Structured {@link SourceAdvice} summary.
 */
export function sourceAdvice(size: { width: number; height: number }): SourceAdvice {
  const long = Math.max(size.width, size.height);
  if (long >= 1000) return { small: false, upscale: 1, crisp: false, message: null };
  const upscale = Math.min(8, Math.max(1, Math.ceil(1200 / Math.max(1, long))));
  return {
    small: true,
    upscale,
    crisp: upscale >= 2,
    message: `Small image: upscaled ${upscale}× with crisp pixels`,
  };
}
