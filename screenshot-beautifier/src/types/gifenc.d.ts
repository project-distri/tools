/**
 * @file Ambient TypeScript Declarations for `gifenc` (`gifenc.d.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Provides static TypeScript signatures for the untyped `gifenc` runtime dependency
 *   used by `engine/animation/gif` to quantize RGBA frames into 256-color palettes and
 *   encode looping GIF89a byte streams inside the browser.
 *
 * Primary Exports (Ambient Module `"gifenc"`):
 *   - `GifPalette`, `GifFrameOptions`
 *   - `quantize`, `nearestColorIndex`, `GIFEncoder`
 */
declare module "gifenc" {
  /** Indexed RGB/RGBA color palette entries produced by `quantize`. */
  export type GifPalette = number[][];

  /** Quantizes a raw RGBA pixel buffer into up to `maxColors` palette entries. */
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    options?: { format?: "rgb565" | "rgb444" | "rgba4444" },
  ): GifPalette;

  /** Finds the nearest palette index for an `[r, g, b]` tuple. */
  export function nearestColorIndex(palette: GifPalette, rgb: [number, number, number]): number;

  /** Per-frame GIF89a control block options passed to `GIFEncoder.writeFrame`. */
  export interface GifFrameOptions {
    palette?: GifPalette;
    delay?: number;
    repeat?: number;
    transparent?: boolean;
    transparentIndex?: number;
    dispose?: number;
  }

  /** Streaming GIF89a encoder accumulating indexed frames into an output `Uint8Array`. */
  export class GIFEncoder {
    constructor(options?: { auto?: boolean });
    writeFrame(
      index: Uint8Array | Uint16Array,
      width: number,
      height: number,
      options?: GifFrameOptions,
    ): void;
    finish(): void;
    bytes(): Uint8Array;
  }
}
