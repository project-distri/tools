/**
 * @module compositor/webgl/overlayRenderer
 *
 * Shared Canvas 2D overlay layer stacked atop both {@link WebGpuCompositor} and
 * {@link WebglFallbackCompositor}. Draws four depth-ordered passes per frame:
 * 1. Privacy masks (`pixelate`, `blur`, `solid`) & spotlight `highlight` cutouts in footage space
 * 2. Optional macOS / Browser top window chrome attached to the projected card top edge
 * 3. Cached high-DPI (`1024 px`) vector pointer sprites with velocity sway & click ripples
 * 4. Bottom-right webcam bubble with center-square crop, mirror flip, and zoom auto-shrink
 */
import type { PointTuple, FootageQuad } from "../maskHomography";
import type { SmoothedCursorFrame } from "../../physics/cursorPipeline";
import type { CanvasAppearance, CursorSample, MaskRegion } from "../../schema/project";
import type { CompositorWebcamInput } from "../types";

// Rasterizing cursor geometry once at 1024x1024 keeps pointers razor-sharp at 4K/upscaled
// exports without re-tessellating vector paths on every frame.
const CURSOR_BITMAP_SIZE = 1024;
const cursorCache = new Map<CursorSample["shape"], HTMLCanvasElement>();

/**
 * Returns a cached `1024x1024` offscreen canvas sprite for the given cursor shape, or
 * rasterizes it on first use (`null` in non-DOM SSR environments).
 */
function getOrRasterizeVectorCursor(shape: CursorSample["shape"]): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const cached = cursorCache.get(shape);
  if (cached) return cached;

  const c = document.createElement("canvas");
  c.width = CURSOR_BITMAP_SIZE;
  c.height = CURSOR_BITMAP_SIZE;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  const s = CURSOR_BITMAP_SIZE;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = s * 0.05;
  ctx.shadowOffsetY = s * 0.025;

  if (shape === "text") {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = s * 0.09;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(s * 0.35, s * 0.16);
    ctx.lineTo(s * 0.65, s * 0.16);
    ctx.moveTo(s * 0.5, s * 0.16);
    ctx.lineTo(s * 0.5, s * 0.84);
    ctx.moveTo(s * 0.35, s * 0.84);
    ctx.lineTo(s * 0.65, s * 0.84);
    ctx.stroke();

    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "#09090b";
    ctx.lineWidth = s * 0.045;
    ctx.stroke();
  } else if (shape === "crosshair") {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = s * 0.09;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.14);
    ctx.lineTo(s * 0.5, s * 0.86);
    ctx.moveTo(s * 0.14, s * 0.5);
    ctx.lineTo(s * 0.86, s * 0.5);
    ctx.stroke();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "#09090b";
    ctx.lineWidth = s * 0.045;
    ctx.stroke();
  } else {
    // High-DPI vector macOS-style arrow / pointer path rendered cleanly at 1024px
    const drawArrow = () => {
      ctx.beginPath();
      ctx.moveTo(s * 0.22, s * 0.12);
      ctx.lineTo(s * 0.22, s * 0.86);
      ctx.lineTo(s * 0.41, s * 0.68);
      ctx.lineTo(s * 0.56, s * 0.92);
      ctx.lineTo(s * 0.67, s * 0.86);
      ctx.lineTo(s * 0.52, s * 0.62);
      ctx.lineTo(s * 0.78, s * 0.62);
      ctx.closePath();
    };
    // Fill first with drop shadow, then clear shadow before stroking the white outline so the
    // halo does not muddy the border, and re-fill to keep interior edges crisp.
    drawArrow();
    ctx.fillStyle = shape === "pointer" ? "#111827" : "#09090b";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineJoin = "round";
    ctx.lineWidth = s * 0.055;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fill();
  }

  ctx.restore();
  cursorCache.set(shape, c);
  return c;
}

/** Projects normalized `[0, 1]` stage polygon vertices into canvas pixels and closes the path. */
function traceQuadPolygon(
  ctx: CanvasRenderingContext2D,
  pts: readonly PointTuple[],
  width: number,
  height: number
): void {
  ctx.beginPath();
  pts.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x * width, y * height);
    else ctx.lineTo(x * width, y * height);
  });
  ctx.closePath();
}

/**
 * Draws all synchronized 2D stage overlays onto the paired overlay canvas after the primary
 * GPU/2D screen frame has been rendered.
 *
 * @param options.zoomCrop - Active normalized source crop `[u0, v0]..[u1, v1]` used to convert
 *   raw source `[0, 1]` mask/cursor coordinates into card `[0, 1]` space before projecting.
 * @param options.mapFootagePoint - Projects normalized card UV `(u, v)` into stage `(x, y)`
 *   through the active Heckbert homography / quad warp.
 */
export function drawStageOverlaysCanvas2D(options: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  cardQuad: FootageQuad;
  screenRect: { x: number; y: number; width: number; height: number };
  zoomCrop: { u0: number; v0: number; u1: number; v1: number };
  screenSource: CanvasImageSource | null;
  appearance: CanvasAppearance;
  masks: readonly MaskRegion[];
  timeMs: number;
  cursor: SmoothedCursorFrame | null;
  webcam: CompositorWebcamInput | null;
  mapFootagePoint: (u: number, v: number) => PointTuple;
}): void {
  const {
    ctx,
    width,
    height,
    screenRect,
    zoomCrop,
    screenSource,
    appearance,
    masks,
    timeMs,
    cursor,
    webcam,
    mapFootagePoint,
  } = options;

  // Map a source normalized coordinate [0..1] into card coordinate space under current zoomCrop
  const srcToCard = (su: number, sv: number): PointTuple => {
    const cu = (su - zoomCrop.u0) / Math.max(1e-4, zoomCrop.u1 - zoomCrop.u0);
    const cv = (sv - zoomCrop.v0) / Math.max(1e-4, zoomCrop.v1 - zoomCrop.v0);
    return mapFootagePoint(cu, cv);
  };

  // 1. Render Active Privacy Masks & Highlight Spotlights inside footage coordinates
  for (const mask of masks) {
    if (timeMs < mask.startMs || timeMs > mask.endMs) continue;
    const pts = mask.quad.map((q) => srcToCard(q.x, q.y));

    if (mask.mode === "highlight") {
      // Trace outer footage boundary + reversed inner mask polygon and fill with "evenodd"
      // winding so everything outside the spotlight quad dims cleanly.
      ctx.save();
      traceQuadPolygon(ctx, [mapFootagePoint(0, 0), mapFootagePoint(1, 0), mapFootagePoint(1, 1), mapFootagePoint(0, 1)], width, height);
      ctx.moveTo(pts[0]![0] * width, pts[0]![1] * height);
      for (let i = pts.length - 1; i >= 0; i--) {
        ctx.lineTo(pts[i]![0] * width, pts[i]![1] * height);
      }
      ctx.closePath();
      ctx.fillStyle = `rgba(9, 9, 11, ${(0.55 * mask.intensity).toFixed(2)})`;
      ctx.fill("evenodd");
      ctx.restore();
      continue;
    }

    ctx.save();
    traceQuadPolygon(ctx, pts, width, height);
    ctx.clip();

    const xs = pts.map((p) => p[0] * width);
    const ys = pts.map((p) => p[1] * height);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const boxW = Math.max(4, Math.max(...xs) - minX);
    const boxH = Math.max(4, Math.max(...ys) - minY);

    if (mask.mode === "solid") {
      ctx.fillStyle = mask.color || "#09090b";
      ctx.globalAlpha = Math.max(0.15, Math.min(1, mask.intensity));
      ctx.fillRect(minX, minY, boxW, boxH);
    } else if (mask.mode === "pixelate" && screenSource) {
      // Downsample onto a tiny scratch grid then upscale with smoothing disabled for crisp blocks.
      const cellsX = Math.max(3, Math.round(boxW / Math.max(8, 28 * mask.intensity)));
      const cellsY = Math.max(3, Math.round(boxH / Math.max(8, 28 * mask.intensity)));
      const tiny = document.createElement("canvas");
      tiny.width = cellsX;
      tiny.height = cellsY;
      const tCtx = tiny.getContext("2d");
      if (tCtx) {
        tCtx.drawImage(screenSource, 0, 0, cellsX, cellsY);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tiny, minX, minY, boxW, boxH);
      }
    } else {
      ctx.fillStyle = "rgba(18, 18, 24, 0.72)";
      ctx.fillRect(minX, minY, boxW, boxH);
      if (screenSource) {
        ctx.filter = `blur(${Math.round(6 + mask.intensity * 16)}px)`;
        ctx.drawImage(screenSource, minX, minY, boxW, boxH);
        ctx.filter = "none";
      }
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.08 + mask.intensity * 0.14).toFixed(2)})`;
      ctx.fillRect(minX, minY, boxW, boxH);
    }
    ctx.restore();
  }

  // 2. Render Optional macOS / Browser Top Window Chrome attached to top edge of cardQuad.
  // Requires padding > 0.015 so full-bleed recordings don't place the title bar off-canvas.
  if (appearance.deviceFrame !== "none" && appearance.padding > 0.015) {
    const tl = mapFootagePoint(0, 0);
    const tr = mapFootagePoint(1, 0);
    const barH = Math.max(18, Math.round(screenRect.height * 0.042));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tl[0] * width, tl[1] * height - barH);
    ctx.lineTo(tr[0] * width, tr[1] * height - barH);
    ctx.lineTo(tr[0] * width, tr[1] * height);
    ctx.lineTo(tl[0] * width, tl[1] * height);
    ctx.closePath();
    ctx.fillStyle =
      appearance.deviceFrame === "macos" ? "rgba(24, 24, 27, 0.94)" : "rgba(39, 39, 46, 0.95)";
    ctx.fill();

    const dotY = tl[1] * height - barH * 0.5;
    const dotX = tl[0] * width + 14;
    const dotColors = ["#ef4444", "#f59e0b", "#10b981"];
    dotColors.forEach((col, i) => {
      ctx.beginPath();
      ctx.arc(dotX + i * 14, dotY, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    });

    if (appearance.deviceFrame === "browser") {
      const pillW = Math.min(260, screenRect.width * 0.36);
      const pillX = (tl[0] + tr[0]) * 0.5 * width - pillW * 0.5;
      ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
      ctx.beginPath();
      ctx.roundRect(pillX, dotY - 7, pillW, 14, 7);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Render High-DPI Vector Cursor + Click Ripple
  if (cursor && cursor.opacity > 0.01 && appearance.cursorMode !== "hidden") {
    const mapped = srcToCard(cursor.x, cursor.y);
    const cx = mapped[0] * width;
    const cy = mapped[1] * height;

    if (
      mapped[0] >= -0.05 &&
      mapped[0] <= 1.05 &&
      mapped[1] >= -0.05 &&
      mapped[1] <= 1.05
    ) {
      if (cursor.rippleAgeMs !== null && cursor.rippleAgeMs >= 0 && cursor.rippleAgeMs <= 450) {
        const p = cursor.rippleAgeMs / 450;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, 8 + p * 34, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(99, 102, 241, ${(1 - p) * 0.85})`;
        ctx.lineWidth = Math.max(1.5, 3.5 * (1 - p));
        ctx.stroke();
        ctx.restore();
      }

      const sprite = getOrRasterizeVectorCursor(cursor.shape);
      if (sprite) {
        const sizePx = Math.max(18, Math.round(30 * (width / 1280) * cursor.scale));
        ctx.save();
        ctx.globalAlpha = cursor.opacity;
        ctx.translate(cx, cy);
        ctx.rotate(cursor.rotationRad);
        // Offset by (-0.22, -0.12) * sizePx so the arrow tip hotspot sits exactly on (cx, cy).
        ctx.drawImage(sprite, -sizePx * 0.22, -sizePx * 0.12, sizePx, sizePx);
        ctx.restore();
      }
    }
  }

  // 4. Render Webcam Corner Bubble with Dynamic Auto-Shrink During Active Zooms
  if (webcam?.source && webcam.width > 0 && webcam.height > 0) {
    // Shrink bubble up to 32% when zoomActivity -> 1 so zoomed screen content stays unobstructed.
    const shrinkFactor = 1 - 0.32 * Math.max(0, Math.min(1, webcam.zoomActivity));
    const baseSize = Math.round(Math.min(width, height) * appearance.webcamSize * shrinkFactor);
    const margin = Math.max(16, Math.round(width * 0.022));
    const wx = width - baseSize - margin;
    const wy = height - baseSize - margin;
    const radius =
      appearance.webcamShape === "circle"
        ? baseSize / 2
        : appearance.webcamShape === "squircle"
          ? Math.round(baseSize * 0.28)
          : 12;

    // Center-crop rectangular webcam feeds into a 1:1 square before masking.
    const cropSide = Math.min(webcam.width, webcam.height);
    const sx = (webcam.width - cropSide) * 0.5;
    const sy = (webcam.height - cropSide) * 0.5;

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.beginPath();
    ctx.roundRect(wx, wy, baseSize, baseSize, radius);
    ctx.fillStyle = "#09090b";
    ctx.fill();
    ctx.shadowColor = "transparent";

    ctx.beginPath();
    ctx.roundRect(wx, wy, baseSize, baseSize, radius);
    ctx.clip();

    if (webcam.mirrored) {
      ctx.translate(wx + baseSize, wy);
      ctx.scale(-1, 1);
      ctx.drawImage(webcam.source, sx, sy, cropSide, cropSide, 0, 0, baseSize, baseSize);
    } else {
      ctx.drawImage(webcam.source, sx, sy, cropSide, cropSide, wx, wy, baseSize, baseSize);
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = Math.max(2, Math.round(baseSize * 0.018));
    ctx.beginPath();
    ctx.roundRect(wx, wy, baseSize, baseSize, radius);
    ctx.stroke();
    ctx.restore();
  }
}
