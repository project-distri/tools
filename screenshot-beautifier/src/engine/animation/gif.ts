/**
 * Animated GIF Encoder via `gifenc` (MIT License)
 * Quantizes one global palette across evenly distributed frames and applies optional
 * 8×8 Bayer ordered dithering so gradients export cleanly without frame-to-frame flicker.
 */
import { GIFEncoder, type GifPalette, nearestColorIndex, quantize } from "gifenc";

export type GifColors = 32 | 64 | 128 | 256;

const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

export class PaletteSampler {
  private readonly chunks: Uint8Array[] = [];
  private totalBytes = 0;

  constructor(
    private readonly frames: number,
    private readonly budget = 360_000,
  ) {}

  add(rgba: Uint8ClampedArray | Uint8Array): void {
    const px = rgba.length >> 2;
    const want = Math.max(1, Math.floor(this.budget / Math.max(1, this.frames)));
    const step = Math.max(1, Math.floor(px / want));
    const out = new Uint8Array(Math.ceil(px / step) * 4);
    let o = 0;
    for (let i = this.chunks.length % step; i < px; i += step) {
      const j = i << 2;
      out[o++] = rgba[j]!;
      out[o++] = rgba[j + 1]!;
      out[o++] = rgba[j + 2]!;
      out[o++] = 255;
    }
    this.chunks.push(out.subarray(0, o));
    this.totalBytes += o;
  }

  palette(colors: GifColors): GifPalette {
    const combined = new Uint8Array(this.totalBytes);
    let offset = 0;
    for (const c of this.chunks) {
      combined.set(c, offset);
      offset += c.length;
    }
    const p = quantize(combined, colors, { format: "rgb565" });
    while (p.length < 2) p.push([0, 0, 0]);
    return p;
  }
}

export class PaletteMapper {
  private readonly lut = new Int16Array(65536).fill(-1);
  private readonly spread: number;

  constructor(
    private readonly palette: GifPalette,
    private readonly dither: boolean,
  ) {
    const n = palette.length;
    this.spread = n >= 256 ? 10 : n >= 128 ? 14 : n >= 64 ? 20 : 28;
  }

  private lookup(r: number, g: number, b: number): number {
    const key = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
    let idx = this.lut[key]!;
    if (idx < 0) {
      idx = nearestColorIndex(this.palette, [
        ((r >> 3) << 3) | 4,
        ((g >> 2) << 2) | 2,
        ((b >> 3) << 3) | 4,
      ]);
      this.lut[key] = idx;
    }
    return idx;
  }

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
        const d = (row[yShift + (x & 7)]! / 63.5 - 0.5) * this.spread;
        out[p] = this.lookup(clamp8(rgba[i]! + d), clamp8(rgba[i + 1]! + d), clamp8(rgba[i + 2]! + d));
      }
    }
    return out;
  }
}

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
