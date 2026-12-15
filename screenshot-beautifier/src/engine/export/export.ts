/**
 * @fileoverview Client-Side Static Export Pipeline (`PNG`, `WebP`, `JPEG` + Clipboard Copy) for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Terminal static-image output boundary consuming {@link Scene} and {@link AssetResolver},
 *   invoking `renderToCanvas` (`src/engine/render/render.ts`) so exported pixels match the
 *   interactive Stage preview 1:1.
 *
 * Resource & browser invariants:
 * - Allocates an isolated 64 MiB {@link RenderCache} per export job and clears it inside `finally`
 *   to release offscreen canvas backing stores immediately after encoding.
 * - Forces an opaque `#ffffff` matte for `"jpeg"` exports since JPEG does not support alpha transparency.
 * - Abstracts `OffscreenCanvas.convertToBlob` and `HTMLCanvasElement.toBlob` uniformly.
 * - Defers `URL.revokeObjectURL` by 4 seconds in {@link triggerBlobDownload} so browsers reliably initiate
 *   asynchronous file downloads before the blob URL is invalidated.
 *
 * Primary exports:
 * - {@link ExportFormat}, {@link ExportOptions}
 * - {@link exportSceneBlob}, {@link triggerBlobDownload}, {@link copySceneToClipboard}
 */
import type { AssetResolver } from "../assets/types";
import type { Scene } from "../scene/types";
import { RenderCache } from "../render/cache";
import { renderToCanvas } from "../render/render";

/** Supported static image container formats for export. */
export type ExportFormat = "png" | "webp" | "jpeg";

/** Configuration controlling output format, resolution multiplier, and lossy quality. */
export interface ExportOptions {
  format: ExportFormat;
  /** Resolution multiplier relative to `1x` canvas layout dimensions. */
  scale: 1 | 2 | 3 | 4;
  /** Lossy compression quality `[0..1]` for WebP/JPEG (defaults to `0.94`). */
  quality?: number;
}

const MIME_MAP: Record<ExportFormat, string> = {
  png: "image/png",
  webp: "image/webp",
  jpeg: "image/jpeg",
};

// Unify OffscreenCanvas (`convertToBlob`) and DOM HTMLCanvasElement (`toBlob`) encoding paths.
async function canvasToBlobAsync(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  mime: string,
  quality: number,
): Promise<Blob> {
  if ("convertToBlob" in canvas && typeof canvas.convertToBlob === "function") {
    return canvas.convertToBlob({ type: mime, quality });
  }
  return new Promise<Blob>((resolve, reject) => {
    (canvas as HTMLCanvasElement).toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode exported canvas."))),
      mime,
      quality,
    );
  });
}

/**
 * Render `scene` offscreen at `opts.scale` and encode the resulting image into a {@link Blob}.
 *
 * @param scene Scene graph to render and export.
 * @param assets Synchronous asset resolver holding decoded screenshots and hardware/overlay assets.
 * @param opts Export format, resolution scale, and optional lossy quality.
 * @returns Encoded image {@link Blob} alongside exact pixel `width` and `height`.
 */
export async function exportSceneBlob(
  scene: Scene,
  assets: AssetResolver,
  opts: ExportOptions,
): Promise<{ blob: Blob; width: number; height: number }> {
  // Use a dedicated 64 MiB scratch cache cleared immediately afterward so large exports leave zero VRAM residue.
  const cache = new RenderCache(64 * 1024 * 1024);
  try {
    const { canvas, width, height } = renderToCanvas(scene, assets, {
      scale: opts.scale,
      cache,
      // JPEG lacks an alpha channel; composite onto white so transparent margins never turn black.
      matte: opts.format === "jpeg" ? "#ffffff" : null,
    });
    const blob = await canvasToBlobAsync(
      canvas,
      MIME_MAP[opts.format],
      opts.quality ?? 0.94,
    );
    return { blob, width, height };
  } finally {
    cache.clear();
  }
}

/**
 * Trigger a browser file download for an exported {@link Blob} via a temporary object URL.
 *
 * @param blob Encoded image or archive blob.
 * @param filename Suggested download filename including extension.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Keep object URL alive briefly so Safari/Firefox finish reading the blob stream after `click()`.
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Render `scene` as PNG at `scale` and write it directly to the browser system clipboard.
 *
 * @param scene Scene graph to render.
 * @param assets Synchronous asset resolver.
 * @param scale PNG scale factor (`1` or `2`, defaults to `2`).
 * @returns Pixel `width` and `height` of the copied PNG image.
 * @throws Error when `ClipboardItem` or `navigator.clipboard.write` is unavailable in the current browser context.
 */
export async function copySceneToClipboard(
  scene: Scene,
  assets: AssetResolver,
  scale: 1 | 2 = 2,
): Promise<{ width: number; height: number }> {
  const { blob, width, height } = await exportSceneBlob(scene, assets, {
    format: "png",
    scale,
  });
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("Clipboard image write is not supported in this browser — use Export PNG.");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  return { width, height };
}
