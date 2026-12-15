/**
 * Perceptual Palette Extraction (Unified ShotCandy + Screenshot-Studio Analysis)
 * Produces an OKLab-clustered palette (`EnginePalette`) enriched with OKLCH coordinates,
 * mean border lightness, transparency ratio, and edge color for contrast-guarded styling.
 */
import type { EnginePalette, EnginePaletteSwatch } from "../assets/types";
import { type OKLCH, colorToOklch, oklabToOklch, rgbToOklab, toHex } from "../math/color";
import { type Cluster, quantize } from "./quantize";

export interface PaletteSwatch extends EnginePaletteSwatch {
  hex: string;
  weight: number;
  lch?: OKLCH;
}

export interface Palette extends EnginePalette {
  swatches: PaletteSwatch[];
  meanLightness?: number;
  edgeLightness?: number | null;
  transparency?: number;
}

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const CHROMA_MIN = 0.045;

function toSwatch(c: Cluster): PaletteSwatch {
  return { hex: c.hex, weight: c.weight, lch: oklabToOklch(c.lab) };
}

export function lchOf(hex: string): OKLCH {
  return colorToOklch(hex);
}

/** Deterministic box downsample so palette clustering runs in O(1) ms. */
export function downsample(buf: PixelBuffer, maxSide = 128): PixelBuffer {
  const { width: w, height: h, data } = buf;
  const s = Math.max(w, h) / maxSide;
  if (s <= 1) return buf;
  const ow = Math.max(1, Math.round(w / s));
  const oh = Math.max(1, Math.round(h / s));
  const out = new Uint8ClampedArray(ow * oh * 4);
  for (let oy = 0; oy < oh; oy++) {
    const y0 = Math.floor((oy * h) / oh);
    const y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * h) / oh));
    for (let ox = 0; ox < ow; ox++) {
      const x0 = Math.floor((ox * w) / ow);
      const x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * w) / ow));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      const sy = Math.max(1, Math.floor((y1 - y0) / 4));
      const sx = Math.max(1, Math.floor((x1 - x0) / 4));
      for (let y = y0; y < y1; y += sy) {
        for (let x = x0; x < x1; x += sx) {
          const i = (y * w + x) * 4;
          r += data[i] ?? 0;
          g += data[i + 1] ?? 0;
          b += data[i + 2] ?? 0;
          a += data[i + 3] ?? 0;
          n++;
        }
      }
      const o = (oy * ow + ox) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = a / n;
    }
  }
  return { data: out, width: ow, height: oh };
}

/** Mean colour & OKLab lightness of the outermost pixel border ring. */
export function edgeSummary(buf: PixelBuffer): { edge: string; edgeLightness: number | null } {
  const { width: w, height: h, data } = buf;
  let r = 0;
  let g = 0;
  let b = 0;
  let lum = 0;
  let n = 0;
  const totalRing = Math.max(1, 2 * (w + h));
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if ((data[i + 3] ?? 0) < 128) return;
    const rr = data[i] ?? 0;
    const gg = data[i + 1] ?? 0;
    const bb = data[i + 2] ?? 0;
    r += rr;
    g += gg;
    b += bb;
    lum += rgbToOklab(rr, gg, bb).L;
    n++;
  };
  for (let x = 0; x < w; x++) {
    add(x, 0);
    if (h > 1) add(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    add(0, y);
    if (w > 1) add(w - 1, y);
  }
  if (!n) return { edge: "#ffffff", edgeLightness: null };
  return {
    edge: toHex({ r: r / n, g: g / n, b: b / n, a: 1 }),
    edgeLightness: n >= totalRing * 0.45 ? lum / n : null,
  };
}

export function edgeColor(buf: PixelBuffer): string {
  return edgeSummary(buf).edge;
}

function maxBy<T>(list: T[], f: (t: T) => number): T | undefined {
  let best: T | undefined;
  let bestV = -Infinity;
  for (const t of list) {
    const v = f(t);
    if (v > bestV) {
      bestV = v;
      best = t;
    }
  }
  return best;
}

function minBy<T>(list: T[], f: (t: T) => number): T | undefined {
  return maxBy(list, (t) => -f(t));
}

export function extractPalette(input: PixelBuffer): Palette {
  const small = downsample(input, 128);
  const clusters = quantize(small.data, { k: 10 });
  const swatches = clusters.map(toSwatch);

  let transparentCount = 0;
  let lSum = 0;
  let opaqueCount = 0;
  const totalPixels = small.width * small.height;
  for (let i = 0; i < small.data.length; i += 4) {
    if ((small.data[i + 3] ?? 0) < 128) {
      transparentCount++;
    } else {
      lSum += rgbToOklab(small.data[i] ?? 0, small.data[i + 1] ?? 0, small.data[i + 2] ?? 0).L;
      opaqueCount++;
    }
  }
  const transparency = totalPixels > 0 ? transparentCount / totalPixels : 1;
  const meanLightness = opaqueCount > 0 ? lSum / opaqueCount : 0.9;

  if (swatches.length === 0) {
    return {
      swatches: [{ hex: "#ffffff", weight: 1, lch: { L: 1, C: 0, h: 0 } }],
      dominant: "#ffffff",
      vibrant: "#ffffff",
      muted: "#ffffff",
      dark: "#ffffff",
      light: "#ffffff",
      edge: "#ffffff",
      achromatic: true,
      meanLightness: 1,
      edgeLightness: null,
      transparency: 1,
    };
  }

  const dominantSwatch = swatches[0]!;
  const getLch = (s: PaletteSwatch): OKLCH => s.lch ?? lchOf(s.hex);
  const chromatic = swatches.filter((s) => getLch(s).C >= CHROMA_MIN);
  const achromatic = chromatic.length === 0;

  const vibrantPool = chromatic.filter((s) => {
    const L = getLch(s).L;
    return L > 0.3 && L < 0.92;
  });
  const vibrantSwatch =
    maxBy(vibrantPool.length ? vibrantPool : chromatic, (s) => getLch(s).C * Math.pow(s.weight, 0.25)) ??
    dominantSwatch;

  const mutedSwatch =
    maxBy(
      swatches.filter((s) => {
        const lch = getLch(s);
        return lch.C < 0.08 && lch.L > 0.25 && lch.L < 0.9;
      }),
      (s) => s.weight,
    ) ?? dominantSwatch;

  const darkSwatch = minBy(swatches, (s) => getLch(s).L) ?? dominantSwatch;
  const lightSwatch = maxBy(swatches, (s) => getLch(s).L) ?? dominantSwatch;
  const { edge, edgeLightness } = edgeSummary(small);

  return {
    swatches,
    dominant: dominantSwatch.hex,
    vibrant: vibrantSwatch.hex,
    muted: mutedSwatch.hex,
    dark: darkSwatch.hex,
    light: lightSwatch.hex,
    edge,
    achromatic,
    meanLightness,
    edgeLightness,
    transparency,
  };
}
