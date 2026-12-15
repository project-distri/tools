/**
 * Screenshot Border & Top-Band Tone Analysis
 * Adapted directly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Determines automatic Light/Dark frame chrome and edge fill colors deterministically.
 */
import { type AssetSource, pickImage } from "../assets/types";
import { rgbToOklab, toHex } from "../math/color";
import type { RenderCache } from "../render/cache";
import { type RenderEnvironment, get2d } from "../render/env";
import type { CropRect, FrameTheme } from "../scene/types";

/** OKLab lightness below which the top band reads as a dark UI. */
export const DARK_TOP_THRESHOLD = 0.6;

/**
 * Mean OKLab lightness (0..1) of the top 5% band of the visible crop, or null
 * when mostly transparent. Sampled at a fixed 64x6 grid so preview & export agree.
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
    const value = weight < W * H * 0.25 ? null : sum / weight;
    return { value, bytes: 64 };
  });
}

/**
 * Light or dark window chrome for a screenshot whose top band has OKLab lightness L.
 */
export function themeForLightness(L: number | null): FrameTheme {
  return L !== null && L < DARK_TOP_THRESHOLD ? "dark" : "light";
}

/**
 * Average colour of the 1px outer border ring of the visible crop, cached per asset + crop.
 * Used for laptop letterboxing (`screenFill: "edge"`), tall-capture fades, and auto inset.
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
      if ((d[i + 3] ?? 0) < 128) return;
      r += d[i] ?? 0;
      gr += d[i + 1] ?? 0;
      b += d[i + 2] ?? 0;
      n++;
    };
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

export interface SourceAdvice {
  small: boolean;
  upscale: number;
  crisp: boolean;
  message: string | null;
}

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
