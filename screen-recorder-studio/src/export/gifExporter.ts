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

/** Frame rate, palette quantization, and transparent-canvas options for GIF export. */
export interface GifExportOptions {
  width: number;
  height: number;
  fps?: number;
  durationMs: number;
  maxColors?: number;
  /** Enables 1-bit transparency via `rgba4444` quantization when background is `"transparent"`. */
  transparent?: boolean;
  /** Async or sync frame callback drawing frame time `timeMs` onto an RGBA pixel array. */
  renderRgbaFrame: (timeMs: number, frameIndex: number) => Promise<Uint8Array | Uint8ClampedArray> | Uint8Array | Uint8ClampedArray;
  onProgress?: (fraction: number, status: string) => void;
  isCancelled?: () => boolean;
}

/** Encoded animated GIF Blob and realized dimensions/frame count. */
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

  // Sample up to 6 spread frames into a tightly bounded reservoir (<= 450k pixels) so 4K/long
  // exports never spike RAM AND quantize() receives an exact aligned Uint8Array with valid alpha.
  options.onProgress?.(0.05, "Sampling palette colors for GIF...");
  const sampleCount = Math.min(frameCount, 6);
  const maxSamplePixels = 450_000;
  const pixelsPerFrame = width * height;
  const totalPixelsAcrossSamples = pixelsPerFrame * sampleCount;
  const stride = Math.max(1, Math.ceil(totalPixelsAcrossSamples / maxSamplePixels));
  const collected = new Uint8Array(Math.ceil(totalPixelsAcrossSamples / stride) * 4);
  let outIdx = 0;
  let hasAlphaPixels = Boolean(options.transparent);

  for (let s = 0; s < sampleCount; s++) {
    if (options.isCancelled?.()) throw new Error("Export cancelled");
    const sampleIdx =
      sampleCount === 1 ? 0 : Math.round((s / (sampleCount - 1)) * (frameCount - 1));
    const timeMs = (sampleIdx / fps) * 1000;
    const pixels = await options.renderRgbaFrame(timeMs, sampleIdx);
    const framePx = Math.min(pixelsPerFrame, Math.floor(pixels.length / 4));
    for (let p = 0; p < framePx && outIdx + 3 < collected.length; p += stride) {
      const srcOff = p * 4;
      const a = pixels[srcOff + 3] ?? 255;
      if (a < 128) hasAlphaPixels = true;
      collected[outIdx] = pixels[srcOff] ?? 0;
      collected[outIdx + 1] = pixels[srcOff + 1] ?? 0;
      collected[outIdx + 2] = pixels[srcOff + 2] ?? 0;
      collected[outIdx + 3] = a;
      outIdx += 4;
    }
  }

  // Copy exact active slice so gifenc's internal `new Uint32Array(rgba.buffer)` sees zero trailing garbage.
  const quantizeInput = outIdx === collected.length ? collected : collected.slice(0, outIdx);
  const paletteFormat: "rgb565" | "rgba4444" = hasAlphaPixels ? "rgba4444" : "rgb565";
  const globalPalette = hasAlphaPixels
    ? quantize(quantizeInput, maxColors, { format: "rgba4444", oneBitAlpha: true })
    : quantize(quantizeInput, maxColors);
  const transparentIndex = hasAlphaPixels
    ? globalPalette.findIndex((c) => (c[3] ?? 255) < 128)
    : -1;

  for (let f = 0; f < frameCount; f++) {
    if (options.isCancelled?.()) throw new Error("Export cancelled");
    const timeMs = Math.min(durationMs - 1, Math.round((f / fps) * 1000));
    const rgba = await options.renderRgbaFrame(timeMs, f);
    const indexed = applyPalette(rgba, globalPalette, paletteFormat);
    encoder.writeFrame(indexed, width, height, {
      palette: f === 0 ? globalPalette : undefined,
      delay: delayMs,
      ...(transparentIndex >= 0 ? { transparent: true, transparentIndex } : {}),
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
