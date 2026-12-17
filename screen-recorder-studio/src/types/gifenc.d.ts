/**
 * @file Ambient TypeScript Declarations for `gifenc`
 */
declare module "gifenc" {
  export type GifPalette = number[][];

  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    options?: { format?: "rgb565" | "rgb444" | "rgba4444" }
  ): GifPalette;

  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: GifPalette
  ): Uint8Array;

  export interface GifFrameOptions {
    palette?: GifPalette;
    delay?: number;
    repeat?: number;
    transparent?: boolean;
    transparentIndex?: number;
    dispose?: number;
  }

  export function GIFEncoder(options?: { auto?: boolean }): {
    writeFrame(
      index: Uint8Array | Uint16Array,
      width: number,
      height: number,
      options?: GifFrameOptions
    ): void;
    finish(): void;
    bytes(): Uint8Array;
  };
}
