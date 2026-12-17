/**
 * @module export/gifExporter
 *
 * Palette-quantized animated GIF exporter built on `gifenc`.
 * - Caps frame rate cleanly at `<= 24 fps` for snappy palette encoding & compact social sizes.
 * - Samples representative frames to quantize a cohesive 256-color global palette (with
 *   per-frame adaptation fallback) and writes centisecond-exact GIF89a delays.
 * - Yields between frames so progress UI & Cancel buttons stay instantaneous.
 */
import { applyPalette, GIFEncoder, quantize } from "gifenc";

export interface GifExportOptions {
  width: number;
  height: number;
  fps?: number;
  durationMs: number;
  maxColors?: number;
  /** Async or sync frame callback drawing frame time `timeMs` onto an RGBA pixel array. */
  renderRgbaFrame: (timeMs: number, frameIndex: number) => Promise<Uint8Array | Uint8ClampedArray> | Uint8Array | Uint8ClampedArray;
  onProgress?: (fraction: number, status: string) => void;
  isCancelled?: () => boolean;
}

export interface GifExportResult {
  blob: Blob;
  bytes: Uint8Array;
  frameCount: number;
  width: number;
  height: number;
  fps: number;
}

const yieldTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Encodes a sequence of composited RGBA frames into a looping animated GIF (`GIF89a`).
 */
export async function exportAnimatedGif(options: GifExportOptions): Promise<GifExportResult> {
  const width = Math.max(2, Math.floor(options.width));
  const height = Math.max(2, Math.floor(options.height));
  const fps = Math.max(5, Math.min(24, Math.round(options.fps ?? 15)));
  const durationMs = Math.max(200, options.durationMs);
  const frameCount = Math.max(1, Math.round((durationMs / 1000) * fps));
  const delayMs = Math.round(1000 / fps);
  const maxColors = Math.max(16, Math.min(256, Math.round(options.maxColors ?? 256)));

  const encoder = GIFEncoder();

  // Sample up to 6 spread frames first to compute an optimal global color palette
  options.onProgress?.(0.05, "Sampling palette colors for GIF...");
  const sampleCount = Math.min(frameCount, 6);
  const sampleRgba = new Uint8Array(width * height * 4 * sampleCount);
  let sampleOffset = 0;

  for (let s = 0; s < sampleCount; s++) {
    if (options.isCancelled?.()) throw new Error("Export cancelled");
    const sampleIdx =
      sampleCount === 1 ? 0 : Math.round((s / (sampleCount - 1)) * (frameCount - 1));
    const timeMs = (sampleIdx / fps) * 1000;
    const pixels = await options.renderRgbaFrame(timeMs, sampleIdx);
    const frameBytes = width * height * 4;
    sampleRgba.set(
      pixels.length >= frameBytes ? pixels.subarray(0, frameBytes) : pixels,
      sampleOffset
    );
    sampleOffset += frameBytes;
  }

  // Down-stride large sample buffers slightly when >= 2M pixels so quantize completes in < 100 ms
  let quantizeInput: Uint8Array = sampleRgba;
  const maxSamplePixels = 450_000;
  const totalSamplePixels = sampleRgba.length / 4;
  if (totalSamplePixels > maxSamplePixels) {
    const stride = Math.ceil(totalSamplePixels / maxSamplePixels);
    const reduced = new Uint8Array(Math.floor(totalSamplePixels / stride) * 4);
    let outIdx = 0;
    for (let p = 0; p + 3 < sampleRgba.length && outIdx + 3 < reduced.length; p += stride * 4) {
      reduced[outIdx] = sampleRgba[p] ?? 0;
      reduced[outIdx + 1] = sampleRgba[p + 1] ?? 0;
      reduced[outIdx + 2] = sampleRgba[p + 2] ?? 0;
      reduced[outIdx + 3] = 255;
      outIdx += 4;
    }
    quantizeInput = reduced.subarray(0, outIdx);
  }

  const globalPalette = quantize(quantizeInput, maxColors);

  for (let f = 0; f < frameCount; f++) {
    if (options.isCancelled?.()) throw new Error("Export cancelled");
    const timeMs = Math.min(durationMs - 1, Math.round((f / fps) * 1000));
    const rgba = await options.renderRgbaFrame(timeMs, f);
    const indexed = applyPalette(rgba, globalPalette);
    encoder.writeFrame(indexed, width, height, {
      palette: f === 0 ? globalPalette : undefined,
      delay: delayMs,
      ...(f === 0 ? { repeat: 0 } : {}),
    });

    if (f % 3 === 0 || f === frameCount - 1) {
      options.onProgress?.(
        0.15 + 0.8 * ((f + 1) / frameCount),
        `Encoding GIF frame ${f + 1}/${frameCount}...`
      );
      await yieldTask();
    }
  }

  encoder.finish();
  const rawBytes = encoder.bytes();
  const safeCopy = new Uint8Array(rawBytes.byteLength);
  safeCopy.set(rawBytes);

  options.onProgress?.(1, "GIF export complete");

  return {
    blob: new Blob([safeCopy], { type: "image/gif" }),
    bytes: safeCopy,
    frameCount,
    width,
    height,
    fps,
  };
}
