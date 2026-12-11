/**
 * @module resize.worker
 * High-quality multi-pass image resampling helper powered by `pica`.
 *
 * Architectural Role:
 * - Prevents staircase aliasing / blurriness when downscaling Retina (2x/3x) screenshots
 *   inside the export pipeline (`engine/exportPipeline.ts`) compared to raw browser
 *   bilinear `ctx.drawImage()`.
 * - Uses Lanczos / MKS2013 convolution kernels with subtle unsharp masking to keep
 *   1px UI hairlines and crisp IDE typography sharp after DPI scaling.
 */
import pica from 'pica';

/**
 * Shared singleton Pica instance initialized once with progressive capability hints:
 * - `js`: always-available pure JS fallback
 * - `wasm`: faster SIMD/WASM pixel convolutions when permitted
 * - `ww`: Web Worker offloading to keep the main thread responsive during export
 */
const resizer = pica({ features: ['js', 'wasm', 'ww'] });

/**
 * Resamples an `HTMLCanvasElement` or `ImageBitmap` to exact target pixel dimensions.
 *
 * @param source - Source high-resolution bitmap or offscreen canvas.
 * @param targetWidth - Output pixel width (clamped >= 1px and rounded to integer).
 * @param targetHeight - Output pixel height (clamped >= 1px and rounded to integer).
 * @param filter - Resampling kernel (`'mks2013'` default for sharper edges, or `'lanczos3'`).
 * @returns Newly allocated `HTMLCanvasElement` containing the resampled RGBA buffer.
 */
export async function resampleHighDpiBitmap(
  source: HTMLCanvasElement | ImageBitmap,
  targetWidth: number,
  targetHeight: number,
  filter: 'lanczos3' | 'mks2013' = 'mks2013'
): Promise<HTMLCanvasElement> {
  const dest = document.createElement('canvas');
  // Prevent 0-byte / WebGL-invalid canvas dimensions when aspect math underflows.
  dest.width = Math.max(1, Math.round(targetWidth));
  dest.height = Math.max(1, Math.round(targetHeight));

  // Pica accepts HTMLCanvasElement/HTMLImageElement sources; wrap standalone ImageBitmaps first.
  let srcCanvas: HTMLCanvasElement;
  if (source instanceof HTMLCanvasElement) {
    srcCanvas = source;
  } else {
    srcCanvas = document.createElement('canvas');
    srcCanvas.width = source.width;
    srcCanvas.height = source.height;
    srcCanvas.getContext('2d')?.drawImage(source, 0, 0);
  }

  // Subtle unsharp mask recovers thin crisp strokes softened by high-ratio downscaling
  // without introducing bright halos (`unsharpThreshold: 2` ignores flat backgrounds).
  await resizer.resize(srcCanvas, dest, {
    quality: 3,
    filter,
    unsharpAmount: 35,
    unsharpRadius: 0.5,
    unsharpThreshold: 2,
  });

  return dest;
}
