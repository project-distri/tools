/**
 * @module compositor/cropMath
 *
 * Pure geometric helpers composing non-destructive source video crop rectangles (`cropRect`)
 * with 125 Hz normalized camera zoom `SegmentBounds`. Shared by WebGPU, WebGL2/Canvas2D,
 * stage overlays, and offline export so cropped aspect fitting and mask/cursor UV projection
 * stay pixel-aligned across every backend.
 */
import type { SegmentBounds } from "../physics/cameraMath";

/** Normalized `[0..1]` source frame sub-rectangle for non-destructive crop. */
export interface CropRectNorm {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Clamps crop origin and extents within `[0..0.9]` and `>= 0.08` minimum box size. */
export function clampCropRect(rect?: Partial<CropRectNorm> | null): CropRectNorm {
  const x = Math.max(0, Math.min(0.9, rect?.x ?? 0));
  const y = Math.max(0, Math.min(0.9, rect?.y ?? 0));
  const w = Math.max(0.08, Math.min(1 - x, rect?.w ?? 1));
  const h = Math.max(0.08, Math.min(1 - y, rect?.h ?? 1));
  return { x, y, w, h };
}

/** Returns true when `cropRect` covers practically the full uncropped frame (`<= 0.002` tolerance). */
export function isFullCropRect(rect?: Partial<CropRectNorm> | null): boolean {
  if (!rect) return true;
  return (
    Math.abs(rect.x ?? 0) < 0.002 &&
    Math.abs(rect.y ?? 0) < 0.002 &&
    Math.abs((rect.w ?? 1) - 1) < 0.002 &&
    Math.abs((rect.h ?? 1) - 1) < 0.002
  );
}

/**
 * Fits the cropped source rectangle into the padded stage canvas and combines source crop
 * with camera `zoomBounds` into raw video texture UVs `[u0, v0]..[u1, v1]` plus inverse
 * `effectiveBounds` for 1:1 DOM mask/cursor/zoom coordinate mapping.
 */
export function resolveCroppedCardGeometry(options: {
  srcWidth: number;
  srcHeight: number;
  dstWidth: number;
  dstHeight: number;
  padding: number;
  zoomBounds: SegmentBounds;
  cropRect?: Partial<CropRectNorm> | null;
}) {
  const crop = clampCropRect(options.cropRect);
  const effectiveSrcW = Math.max(1, options.srcWidth * crop.w);
  const effectiveSrcH = Math.max(1, options.srcHeight * crop.h);
  const availW = Math.max(0.05, 1 - options.padding * 2);
  const availH = Math.max(0.05, 1 - options.padding * 2);
  const srcAspect = effectiveSrcW / effectiveSrcH;
  const dstAspect = Math.max(1e-3, options.dstWidth / Math.max(1, options.dstHeight));

  let cardW = availW;
  let cardH = availH;
  if (srcAspect > dstAspect) {
    cardH = cardW * (dstAspect / srcAspect);
  } else {
    cardW = cardH * (srcAspect / dstAspect);
  }
  const cardX = (1 - cardW) * 0.5;
  const cardY = (1 - cardH) * 0.5;

  const spanX = Math.max(1e-4, options.zoomBounds.bottomRight.x - options.zoomBounds.topLeft.x);
  const spanY = Math.max(1e-4, options.zoomBounds.bottomRight.y - options.zoomBounds.topLeft.y);
  const zu0 = -options.zoomBounds.topLeft.x / spanX;
  const zv0 = -options.zoomBounds.topLeft.y / spanY;
  const zu1 = (1 - options.zoomBounds.topLeft.x) / spanX;
  const zv1 = (1 - options.zoomBounds.topLeft.y) / spanY;

  const u0 = crop.x + zu0 * crop.w;
  const v0 = crop.y + zv0 * crop.h;
  const u1 = crop.x + zu1 * crop.w;
  const v1 = crop.y + zv1 * crop.h;

  const effSpanX = 1 / Math.max(1e-4, u1 - u0);
  const effSpanY = 1 / Math.max(1e-4, v1 - v0);

  const effectiveBounds: SegmentBounds = {
    topLeft: { x: -u0 * effSpanX, y: -v0 * effSpanY },
    bottomRight: { x: (1 - u0) * effSpanX, y: (1 - v0) * effSpanY },
  };

  return {
    crop,
    cardRect: { x: cardX, y: cardY, width: cardW, height: cardH },
    uvCrop: { u0, v0, u1, v1 },
    effectiveBounds,
    effectiveSrcW,
    effectiveSrcH,
  };
}
