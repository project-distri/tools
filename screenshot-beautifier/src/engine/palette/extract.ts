/**
 * Perceptual Screenshot Palette & Edge Tone Extraction
 *
 * Role in DistriDash Screenshot Beautifier:
 * Analyzes an imported screenshot {@link PixelBuffer} in perceptual OKLab / OKLCH
 * color space to extract semantic swatches (`dominant`, `vibrant`, `muted`, `dark`,
 * `light`, `edge`), mean lightness, border ring lightness, and transparency ratio.
 *
 * Architectural pipeline position:
 * Run during screenshot asset ingestion (`src/state/assets.ts`), feeding the resulting
 * {@link Palette} into `suggestBackgrounds()` (`palette/suggest.ts`),
 * `generateBeautifyLooks()` (`palette/beautify.ts`), and `paletteStopSuggestions()`
 * (`presets/gradient.ts`).
 *
 * Invariants:
 * - {@link downsample} caps the longer image edge to `128 px` deterministically without
 *   needing a Canvas 2D context, keeping extraction fast and Worker-safe.
 * - Swatches whose OKLCH chroma falls below `CHROMA_MIN = 0.045` are treated as neutral;
 *   when all swatches are neutral, `achromatic` is `true` so downstream generators
 *   substitute balanced studio fallback hues instead of gray washes.
 *
 * Primary exports:
 * {@link PaletteSwatch}, {@link Palette}, {@link PixelBuffer}, {@link lchOf},
 * {@link downsample}, {@link edgeSummary}, {@link edgeColor}, {@link extractPalette}.
 */
import type { EnginePalette, EnginePaletteSwatch } from "../assets/types";
import { type OKLCH, colorToOklch, oklabToOklch, rgbToOklab, toHex } from "../math/color";
import { type Cluster, quantize } from "./quantize";

/** Extracted palette swatch enriched with perceptual OKLCH coordinates. */
export interface PaletteSwatch extends EnginePaletteSwatch {
  /** Representative `#rrggbb` sRGB hex color. */
  hex: string;
  /** Fraction of opaque pixels represented by this cluster in `(0, 1]`. */
  weight: number;
  /** Precomputed perceptual `{ L, C, h }` coordinates for fast downstream filtering. */
  lch?: OKLCH;
}

/**
 * Full palette analysis result extending {@link EnginePalette} with border and alpha metrics.
 */
export interface Palette extends EnginePalette {
  /** Quantized swatches sorted by descending pixel weight. */
  swatches: PaletteSwatch[];
  /** Mean OKLab lightness `L` across all opaque pixels (`0..1`). */
  meanLightness?: number;
  /** Mean OKLab lightness of the outermost pixel border ring, or `null` if mostly transparent. */
  edgeLightness?: number | null;
  /** Fraction of pixels with alpha `< 128` (`0` = opaque screenshot, `> 0.2` = cutout/sticker). */
  transparency?: number;
}

/** Raw RGBA pixel buffer accepted by palette analysis helpers. */
export interface PixelBuffer {
  /** Interleaved RGBA bytes (`width * height * 4`). */
  data: Uint8ClampedArray;
  /** Image width in pixels. */
  width: number;
  /** Image height in pixels. */
  height: number;
}

// Minimum OKLCH chroma distinguishing chromatic brand accents from neutral grays/whites.
const CHROMA_MIN = 0.045;

function toSwatch(c: Cluster): PaletteSwatch {
  return { hex: c.hex, weight: c.weight, lch: oklabToOklch(c.lab) };
}

/**
 * Convert a CSS hex color string into perceptual OKLCH `{ L, C, h }` coordinates.
 *
 * @param hex CSS color string (typically `#rrggbb`).
 * @returns Perceptual OKLCH triple.
 */
export function lchOf(hex: string): OKLCH {
  return colorToOklch(hex);
}

/**
 * Deterministic strided box downsample capping the longer side to `maxSide`
 * so OKLab quantization runs in bounded constant time even on 5K/6K retina captures.
 *
 * @param buf Source RGBA pixel buffer.
 * @param maxSide Maximum target dimension in pixels (default `128`).
 * @returns Original `buf` when already within `maxSide`, otherwise a downsampled buffer.
 */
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
      // Sub-sample up to a 4x4 grid inside large source cells to keep huge images O(maxSide^2).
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

/**
 * Sample the outermost 1-pixel perimeter ring of `buf` (ignoring transparent pixels `< 128` alpha)
 * to compute the mean border color and border OKLab lightness.
 *
 * @param buf Downsampled RGBA pixel buffer.
 * @returns Mean border `#rrggbb` hex color plus `edgeLightness` (`null` when `< 45%` of the ring is opaque).
 */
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
    // Require >= 45% opaque perimeter coverage before trusting `edgeLightness` for contrast guarding.
    edgeLightness: n >= totalRing * 0.45 ? lum / n : null,
  };
}

/**
 * Convenience wrapper returning only the mean perimeter `#rrggbb` hex color of `buf`.
 *
 * @param buf RGBA pixel buffer.
 * @returns Mean opaque border ring hex color (defaults to `"#ffffff"` if fully transparent).
 */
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

/**
 * Extract a complete perceptual {@link Palette} from an RGBA screenshot pixel buffer.
 * Downsamples to `128 px`, runs 10-cluster OKLab quantization, scores vibrant vs muted
 * semantic roles, and summarizes overall luminance, transparency, and border tone.
 *
 * @param input Source RGBA pixel buffer of the screenshot.
 * @returns Enriched {@link Palette} (falls back cleanly to white neutral palette on fully transparent images).
 */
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

  // Prefer mid-tone to bright chromatic accents while weighting lightly by cluster area (`weight^0.25`)
  // so small brand buttons beat huge near-white backgrounds without letting 1-pixel noise win.
  const vibrantPool = chromatic.filter((s) => {
    const L = getLch(s).L;
    return L > 0.3 && L < 0.92;
  });
  const vibrantSwatch =
    maxBy(vibrantPool.length ? vibrantPool : chromatic, (s) => getLch(s).C * Math.pow(s.weight, 0.25)) ??
    dominantSwatch;

  // Pick the largest low-chroma mid-tone surface color as the `muted` companion swatch.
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
