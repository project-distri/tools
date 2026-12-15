/// <reference types="vite/client" />
/**
 * @file Vite Client Types & `gifenc` Ambient Augmentation (`vite-env.d.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Loads Vite's asset/CSS/env client type definitions via `/// <reference types="vite/client" />`
 *   and augments the `"gifenc"` module declaration with the function-style `GIFEncoder()`
 *   factory and `applyPalette()` helper consumed by `engine/animation/gif`.
 *
 * Note:
 *   Keep the `/// <reference types="vite/client" />` directive on line 1 so TypeScript
 *   processes it as a valid triple-slash reference directive.
 */

declare module 'gifenc' {
  /** Quantizes raw RGBA bytes into an RGB palette array of up to `maxColors` colors. */
  export function quantize(
    rgba: Uint8ClampedArray | Uint8Array,
    maxColors: number,
    options?: { format?: 'rgb565' | 'rgb444' | 'rgba4444' }
  ): number[][];

  /** Maps raw RGBA bytes to palette indices using Euclidean nearest-color lookup. */
  export function applyPalette(
    rgba: Uint8ClampedArray | Uint8Array,
    palette: number[][],
    format?: 'rgb565' | 'rgb444' | 'rgba4444'
  ): Uint8Array;

  /** Instantiates a streaming GIF89a frame encoder. */
  export function GIFEncoder(): {
    writeFrame: (
      index: Uint8Array,
      width: number,
      height: number,
      options?: { palette?: number[][]; delay?: number; repeat?: number }
    ) => void;
    finish: () => void;
    bytes: () => Uint8Array;
  };
}
