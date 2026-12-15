/**
 * Client-Side Export Pipeline (`PNG`, `WebP`, `JPEG` + Clipboard Copy)
 * Uses ShotCandy's deterministic `renderToCanvas` so exported pixels match Stage 1:1.
 */
import type { AssetResolver } from "../assets/types";
import type { Scene } from "../scene/types";
import { RenderCache } from "../render/cache";
import { renderToCanvas } from "../render/render";

export type ExportFormat = "png" | "webp" | "jpeg";

export interface ExportOptions {
  format: ExportFormat;
  scale: 1 | 2 | 3 | 4;
  quality?: number;
}

const MIME_MAP: Record<ExportFormat, string> = {
  png: "image/png",
  webp: "image/webp",
  jpeg: "image/jpeg",
};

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

export async function exportSceneBlob(
  scene: Scene,
  assets: AssetResolver,
  opts: ExportOptions,
): Promise<{ blob: Blob; width: number; height: number }> {
  const cache = new RenderCache(64 * 1024 * 1024);
  try {
    const { canvas, width, height } = renderToCanvas(scene, assets, {
      scale: opts.scale,
      cache,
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

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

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
