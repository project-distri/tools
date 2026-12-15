/**
 * Quantized Palette Sampler & Indexed GIF Frame Encoder built atop `gifenc`
 *
 * Role in DistriDash Screenshot Beautifier:
 * Samples representative pixels across animation or video frames to quantize a single
 * global RGB palette, maps per-frame RGBA buffers to indexed pixels with fast RGB565 LUT
 * caching and optional 8x8 Bayer ordered dithering, and writes looping `GIF89a` streams.
 *
 * Architectural pipeline position:
 * Consumed by both `engine/animation/export.ts` (motion presets on static/code/post scenes)
 * and `engine/video/export.ts` (screen-recording-to-GIF pipeline).
 *
 * Data flow, color math & invariants:
 * - {@link PaletteSampler} spreads a fixed pixel budget (`budget`, default `360_000` pixels)
 *   across sampled frames while rotating the starting stride offset per frame (`chunks.length % step`)
 *   so regular UI stripes/grids are sampled uniformly without spatial aliasing.
 * - {@link PaletteMapper} caches quantized color indices in a 65,536-entry `Int16Array` keyed
 *   by 16-bit RGB565 (`5-6-5` bits) using bin-center reconstruction (`| 4` / `| 2`) and applies
 *   an 8x8 normalized Bayer threshold matrix scaled by `spread` (`10..28`) to smooth gradients
 *   without temporal Floyd-Steinberg error-diffusion shimmer.
 *
 * Primary exports:
 * {@link GifColors}, {@link PaletteSampler}, {@link PaletteMapper}, {@link encodeGifFrames}.
 */
import { GIFEncoder, type GifPalette, nearestColorIndex, quantize } from "gifenc";

/** Supported global color-table capacities for animated GIF exports. */
export type GifColors = 32 | 64 | 128 | 256;

// Classic 8x8 Bayer ordered-dither threshold matrix (values 0..63).
const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

/**
 * Memory-bounded pixel accumulator that collects evenly strided RGBA samples across
 * multiple frames and quantizes a single shared GIF palette.
 */
export class PaletteSampler {
  private readonly chunks: Uint8Array[] = [];
  private totalBytes = 0;

  /**
   * Create a sampler calibrated for `frames` frames within an aggregate `budget`.
   *
   * @param frames Expected number of frames that will be passed to {@link add}.
   * @param budget Maximum total sampled pixels accumulated across all frames (default `360_000`).
   */
  constructor(
    private readonly frames: number,
    private readonly budget = 360_000,
  ) {}

  /**
   * Stride-sample pixels from one RGBA frame buffer and retain opaque RGB24/A255 samples.
   *
   * @param rgba Source frame pixel buffer (`width * height * 4` bytes).
   */
  add(rgba: Uint8ClampedArray | Uint8Array): void {
    const px = rgba.length >> 2;
    const want = Math.max(1, Math.floor(this.budget / Math.max(1, this.frames)));
    const step = Math.max(1, Math.floor(px / want));
    const out = new Uint8Array(Math.ceil(px / step) * 4);
    let o = 0;
    // Rotate starting pixel phase by chunk count so fixed sampling strides don't miss repeating patterns.
    for (let i = this.chunks.length % step; i < px; i += step) {
      const j = i << 2;
      out[o++] = rgba[j]!;
      out[o++] = rgba[j + 1]!;
      out[o++] = rgba[j + 2]!;
      // Force alpha = 255 since GIF frames are rendered against an opaque matte backdrop.
      out[o++] = 255;
    }
    this.chunks.push(out.subarray(0, o));
    this.totalBytes += o;
  }

  /**
   * Quantize all accumulated pixel chunks into a global GIF color table.
   *
   * @param colors Target palette size (`32 | 64 | 128 | 256`).
   * @returns Quantized RGB palette containing at least 2 entries as required by GIF89a.
   */
  palette(colors: GifColors): GifPalette {
    const combined = new Uint8Array(this.totalBytes);
    let offset = 0;
    for (const c of this.chunks) {
      combined.set(c, offset);
      offset += c.length;
    }
    const p = quantize(combined, colors, { format: "rgb565" });
    // GIF global color tables must define at least 2 colors (1-bit minimum code size).
    while (p.length < 2) p.push([0, 0, 0]);
    return p;
  }
}

/**
 * Fast RGB565-cached palette index mapper with optional 8x8 Bayer ordered dithering.
 */
export class PaletteMapper {
  // 2^16-entry LUT mapping RGB565 keys directly to palette indices (`-1` = uncached).
  private readonly lut = new Int16Array(65536).fill(-1);
  private readonly spread: number;

  /**
   * Initialize a mapper bound to a fixed global `palette`.
   *
   * @param palette Quantized RGB palette returned by {@link PaletteSampler.palette}.
   * @param dither Whether to apply 8x8 Bayer ordered dithering before palette quantization.
   */
  constructor(
    private readonly palette: GifPalette,
    private readonly dither: boolean,
  ) {
    const n = palette.length;
    // Widen dither amplitude when fewer palette entries are available to mask coarse quantization bands.
    this.spread = n >= 256 ? 10 : n >= 128 ? 14 : n >= 64 ? 20 : 28;
  }

  private lookup(r: number, g: number, b: number): number {
    const key = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
    let idx = this.lut[key]!;
    if (idx < 0) {
      // Reconstruct bin center (`| 4` for 5-bit R/B, `| 2` for 6-bit G) for unbiased nearest-color match.
      idx = nearestColorIndex(this.palette, [
        ((r >> 3) << 3) | 4,
        ((g >> 2) << 2) | 2,
        ((b >> 3) << 3) | 4,
      ]);
      this.lut[key] = idx;
    }
    return idx;
  }

  /**
   * Quantize a full RGBA frame buffer into an indexed byte plane matching `palette`.
   *
   * @param rgba Source frame pixel buffer (`width * height * 4` bytes).
   * @param width Frame width in pixels.
   * @param height Frame height in pixels.
   * @returns Indexed color buffer (`width * height` bytes) ready for `GIFEncoder.writeFrame()`.
   */
  map(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
    const out = new Uint8Array(width * height);
    if (!this.dither) {
      for (let i = 0, p = 0; p < out.length; p++, i += 4) {
        out[p] = this.lookup(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!);
      }
      return out;
    }
    const clamp8 = (n: number) => (n < 0 ? 0 : n > 255 ? 255 : n);
    for (let y = 0; y < height; y++) {
      const row = BAYER8;
      const yShift = (y & 7) << 3;
      const rowOffset = y * width;
      for (let x = 0; x < width; x++) {
        const p = rowOffset + x;
        const i = p << 2;
        // Center Bayer value around zero (`[-0.5, +0.5]`) and scale by palette spread.
        const d = (row[yShift + (x & 7)]! / 63.5 - 0.5) * this.spread;
        out[p] = this.lookup(clamp8(rgba[i]! + d), clamp8(rgba[i + 1]! + d), clamp8(rgba[i + 2]! + d));
      }
    }
    return out;
  }
}

/**
 * Convenience batch encoder taking an array of pre-rendered RGBA frames and producing a
 * complete looping `GIF89a` byte stream.
 *
 * @param frames Ordered list of RGBA frame buffers all sized `width x height`.
 * @param width Frame width in pixels.
 * @param height Frame height in pixels.
 * @param delaysCs Per-frame display durations in centiseconds (`1/100s`), aligned with `frames`.
 * @param colors Global palette size (`32 | 64 | 128 | 256`).
 * @param dither Whether to enable 8x8 Bayer ordered dithering.
 * @returns Complete `GIF89a` file bytes (`repeat: 0` infinite loop).
 */
export function encodeGifFrames(
  frames: readonly (Uint8ClampedArray | Uint8Array)[],
  width: number,
  height: number,
  delaysCs: readonly number[],
  colors: GifColors,
  dither: boolean,
): Uint8Array {
  const sampleStride = Math.max(1, Math.floor(frames.length / 10));
  const sampler = new PaletteSampler(Math.ceil(frames.length / sampleStride));
  for (let i = 0; i < frames.length; i += sampleStride) {
    sampler.add(frames[i]!);
  }
  const palette = sampler.palette(colors);
  const mapper = new PaletteMapper(palette, dither);
  const encoder = new GIFEncoder();
  for (let i = 0; i < frames.length; i++) {
    const idx = mapper.map(frames[i]!, width, height);
    encoder.writeFrame(idx, width, height, {
      palette,
      delay: delaysCs[i] ?? 4,
      ...(i === 0 ? { repeat: 0 } : {}),
    });
  }
  encoder.finish();
  return encoder.bytes();
}
