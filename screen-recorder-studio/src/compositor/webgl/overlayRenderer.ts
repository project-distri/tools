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
import { hexToRgba01 } from "../presets";
import { computeWebcamTileRect } from "../webcamLayout";

// Rasterizing cursor geometry once at 1024x1024 keeps pointers razor-sharp at 4K/upscaled
// exports without re-tessellating vector paths on every frame.
const CURSOR_BITMAP_SIZE = 1024;
const cursorCache = new Map<CursorSample["shape"], HTMLCanvasElement>();
let pixelateScratchCanvas: HTMLCanvasElement | null = null;
let blurScratchCanvas: HTMLCanvasElement | null = null;
let blurLowPassCanvas: HTMLCanvasElement | null = null;

function getPixelateScratchCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (!pixelateScratchCanvas) {
    pixelateScratchCanvas = document.createElement("canvas");
  }
  if (pixelateScratchCanvas.width !== width) pixelateScratchCanvas.width = width;
  if (pixelateScratchCanvas.height !== height) pixelateScratchCanvas.height = height;
  return pixelateScratchCanvas;
}

function getBlurScratchCanvases(
  w: number,
  h: number,
  lowW: number,
  lowH: number
): { scratch: HTMLCanvasElement; low: HTMLCanvasElement } | null {
  if (typeof document === "undefined") return null;
  if (!blurScratchCanvas) blurScratchCanvas = document.createElement("canvas");
  if (blurScratchCanvas.width !== w) blurScratchCanvas.width = w;
  if (blurScratchCanvas.height !== h) blurScratchCanvas.height = h;
  if (!blurLowPassCanvas) blurLowPassCanvas = document.createElement("canvas");
  if (blurLowPassCanvas.width !== lowW) blurLowPassCanvas.width = lowW;
  if (blurLowPassCanvas.height !== lowH) blurLowPassCanvas.height = lowH;
  return { scratch: blurScratchCanvas, low: blurLowPassCanvas };
}

function isDrawableSource(source: CanvasImageSource | null | undefined): source is CanvasImageSource {
  if (!source) return false;
  const s = source as {
    readyState?: number;
    complete?: boolean;
    videoWidth?: number;
    naturalWidth?: number;
    width?: number;
    displayWidth?: number;
    codedWidth?: number;
  };
  if (typeof s.readyState === "number" && s.readyState < 2) return false;
  if (typeof s.complete === "boolean" && !s.complete) return false;
  if (typeof s.videoWidth === "number" && s.videoWidth <= 0) return false;
  if (typeof s.naturalWidth === "number" && s.naturalWidth <= 0) return false;
  if (typeof s.codedWidth === "number" && s.codedWidth <= 0) return false;
  if (typeof s.width === "number" && s.width <= 0) return false;
  return true;
}

function safeDrawImage(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): boolean {
  if (!isDrawableSource(source)) return false;
  try {
    ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
    return true;
  } catch {
    return false;
  }
}

function safeDrawImageFull(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): boolean {
  if (!isDrawableSource(source)) return false;
  try {
    ctx.drawImage(source, dx, dy, dw, dh);
    return true;
  } catch {
    return false;
  }
}

function getSourceDimensions(source: CanvasImageSource): { width: number; height: number } {
  const s = source as {
    videoWidth?: number;
    videoHeight?: number;
    naturalWidth?: number;
    naturalHeight?: number;
    width?: number;
    height?: number;
  };
  const width = s.videoWidth || s.naturalWidth || (typeof s.width === "number" ? s.width : 0) || 0;
  const height = s.videoHeight || s.naturalHeight || (typeof s.height === "number" ? s.height : 0) || 0;
  return { width, height };
}

/**
 * Returns normalized `[x, y]` hotspot fractions within the `1024x1024` vector cursor sprite so
 * centered shapes (`"text"` I-beam, `"crosshair"`) align around `(0.5, 0.5)` while directional
 * pointers anchor at the tip `(0.22, 0.12)`.
 */
export function getCursorHotspotNormalized(shape: CursorSample["shape"]): [number, number] {
  if (shape === "text" || shape === "crosshair") {
    return [0.5, 0.5];
  }
  return [0.22, 0.12];
}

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
 * Traces a mask boundary (`rect`, `rounded`, or `oval`) in pixel coordinates.
 * Pass `beginPath = false, reverse = true` when cutting an interior `"evenodd"` spotlight hole.
 */
function traceMaskShape(
  ctx: CanvasRenderingContext2D,
  shape: MaskRegion["shape"] | undefined,
  pts: readonly PointTuple[],
  width: number,
  height: number,
  beginPath = true,
  reverse = false
): void {
  const ordered = reverse ? [...pts].reverse() : pts;
  const px = ordered.map((p) => [p[0] * width, p[1] * height] as const);
  if (beginPath) ctx.beginPath();

  if (shape === "oval" && px.length >= 4) {
    const cx = (px[0]![0] + px[1]![0] + px[2]![0] + px[3]![0]) * 0.25;
    const cy = (px[0]![1] + px[1]![1] + px[2]![1] + px[3]![1]) * 0.25;
    const p0 = pts[0]!;
    const p1 = pts[1]!;
    const p2 = pts[2]!;
    const edgeW = Math.hypot((p1[0] - p0[0]) * width, (p1[1] - p0[1]) * height);
    const edgeH = Math.hypot((p2[0] - p1[0]) * width, (p2[1] - p1[1]) * height);
    const rx = Math.max(2, edgeW * 0.5);
    const ry = Math.max(2, edgeH * 0.5);
    const rot = Math.atan2((p1[1] - p0[1]) * height, (p1[0] - p0[0]) * width);
    if (!beginPath) {
      ctx.moveTo(cx + Math.cos(rot) * rx, cy + Math.sin(rot) * rx);
    }
    ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2, reverse);
    ctx.closePath();
    return;
  }

  if (shape === "rounded" && px.length >= 3) {
    const k = 0.2;
    const n = px.length;
    const lerpPt = (
      a: readonly [number, number],
      b: readonly [number, number],
      t: number
    ): readonly [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

    const start = lerpPt(px[0]!, px[n - 1]!, k);
    ctx.moveTo(start[0], start[1]);

    for (let i = 0; i < n; i++) {
      const prev = px[(i + n - 1) % n]!;
      const curr = px[i]!;
      const next = px[(i + 1) % n]!;
      const entry = lerpPt(curr, prev, k);
      const exit = lerpPt(curr, next, k);
      if (i > 0) ctx.lineTo(entry[0], entry[1]);
      ctx.quadraticCurveTo(curr[0], curr[1], exit[0], exit[1]);
    }
    ctx.closePath();
    return;
  }

  px.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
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

  const cardBoundaryPts: PointTuple[] = [
    mapFootagePoint(0, 0),
    mapFootagePoint(1, 0),
    mapFootagePoint(1, 1),
    mapFootagePoint(0, 1),
  ];

  // 1. Render Active Privacy Masks & Highlight Spotlights inside footage coordinates
  for (const mask of masks) {
    if (timeMs < mask.startMs || timeMs > mask.endMs) continue;
    const pts = mask.quad.map((q) => srcToCard(q.x, q.y));

    if (mask.mode === "highlight") {
      // Trace outer footage boundary + reversed inner mask shape and fill with "evenodd"
      // winding so everything outside the spotlight hole dims cleanly.
      ctx.save();
      traceQuadPolygon(ctx, cardBoundaryPts, width, height);
      traceMaskShape(ctx, mask.shape, pts, width, height, false, true);
      ctx.fillStyle = `rgba(9, 9, 11, ${(0.55 * mask.intensity).toFixed(2)})`;
      ctx.fill("evenodd");
      ctx.restore();
      continue;
    }

    ctx.save();
    // Clip to outer footage card quad first so zoomed masks cannot spill onto backdrop wallpaper.
    traceQuadPolygon(ctx, cardBoundaryPts, width, height);
    ctx.clip();
    traceMaskShape(ctx, mask.shape, pts, width, height, true, false);
    ctx.clip();

    const xs = pts.map((p) => p[0] * width);
    const ys = pts.map((p) => p[1] * height);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const boxW = Math.max(4, Math.max(...xs) - minX);
    const boxH = Math.max(4, Math.max(...ys) - minY);

    // 3D-tilted quad tangent vectors (tl -> tr edge, tl -> bl edge) in output canvas pixels
    const p0x = pts[0]![0] * width;
    const p0y = pts[0]![1] * height;
    const p1x = pts[1]![0] * width;
    const p1y = pts[1]![1] * height;
    const p3x = pts[3]![0] * width;
    const p3y = pts[3]![1] * height;
    const qMinX = Math.max(0, Math.min(...mask.quad.map((q) => q.x)));
    const qMaxX = Math.min(1, Math.max(...mask.quad.map((q) => q.x)));
    const qMinY = Math.max(0, Math.min(...mask.quad.map((q) => q.y)));
    const qMaxY = Math.min(1, Math.max(...mask.quad.map((q) => q.y)));

    if (mask.mode === "solid") {
      ctx.fillStyle = mask.color || "#09090b";
      ctx.globalAlpha = Math.max(0.15, Math.min(1, mask.intensity));
      ctx.fillRect(minX, minY, boxW, boxH);
    } else if (mask.mode === "pixelate" && isDrawableSource(screenSource)) {
      const srcDims = getSourceDimensions(screenSource);
      const cellsX = Math.max(3, Math.round(boxW / Math.max(8, 28 * mask.intensity)));
      const cellsY = Math.max(3, Math.round(boxH / Math.max(8, 28 * mask.intensity)));
      const tiny = getPixelateScratchCanvas(cellsX, cellsY);
      const tCtx = tiny?.getContext("2d");
      if (tiny && tCtx) {
        tCtx.clearRect(0, 0, cellsX, cellsY);
        const drew =
          srcDims.width > 0 && srcDims.height > 0
            ? safeDrawImage(
                tCtx,
                screenSource,
                qMinX * srcDims.width,
                qMinY * srcDims.height,
                Math.max(2, (qMaxX - qMinX) * srcDims.width),
                Math.max(2, (qMaxY - qMinY) * srcDims.height),
                0,
                0,
                cellsX,
                cellsY
              )
            : safeDrawImageFull(tCtx, screenSource, 0, 0, cellsX, cellsY);
        if (drew) {
          ctx.save();
          ctx.transform(p1x - p0x, p1y - p0y, p3x - p0x, p3y - p0y, p0x, p0y);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(tiny, 0, 0, 1, 1);
          ctx.restore();
        }
      }
    } else {
      ctx.fillStyle = "rgba(18, 18, 24, 0.78)";
      ctx.fillRect(minX, minY, boxW, boxH);
      if (isDrawableSource(screenSource)) {
        const srcDims = getSourceDimensions(screenSource);
        const blurPx = Math.round(6 + mask.intensity * 16);
        const scratchW = Math.max(16, Math.min(320, Math.round(boxW)));
        const scratchH = Math.max(16, Math.min(320, Math.round(boxH)));
        const lowW = Math.max(3, Math.round(scratchW / Math.max(6, 10 + mask.intensity * 10)));
        const lowH = Math.max(3, Math.round(scratchH / Math.max(6, 10 + mask.intensity * 10)));
        const canvases = getBlurScratchCanvases(scratchW, scratchH, lowW, lowH);
        const sCtx = canvases?.scratch.getContext("2d");
        const lCtx = canvases?.low.getContext("2d");
        if (canvases && sCtx && lCtx) {
          sCtx.clearRect(0, 0, scratchW, scratchH);
          lCtx.clearRect(0, 0, lowW, lowH);

          const hasDims = srcDims.width > 0 && srcDims.height > 0;
          const padNormX = Math.max(0.015, blurPx / Math.max(1, width));
          const padNormY = Math.max(0.015, blurPx / Math.max(1, height));
          const pMinX = Math.max(0, qMinX - padNormX);
          const pMaxX = Math.min(1, qMaxX + padNormX);
          const pMinY = Math.max(0, qMinY - padNormY);
          const pMaxY = Math.min(1, qMaxY + padNormY);

          // Step A: Strong low-pass downsample so sensitive text is unreadable even when ctx.filter is ignored
          const lowDrew = hasDims
            ? safeDrawImage(
                lCtx,
                screenSource,
                pMinX * srcDims.width,
                pMinY * srcDims.height,
                Math.max(2, (pMaxX - pMinX) * srcDims.width),
                Math.max(2, (pMaxY - pMinY) * srcDims.height),
                0,
                0,
                lowW,
                lowH
              )
            : safeDrawImageFull(lCtx, screenSource, 0, 0, lowW, lowH);

          if (lowDrew) {
            sCtx.save();
            sCtx.imageSmoothingEnabled = true;
            sCtx.imageSmoothingQuality = "high";
            const filterSupported = typeof sCtx.filter === "string";
            if (filterSupported) {
              sCtx.filter = `blur(${blurPx}px)`;
              const padOutX = Math.round(scratchW * 0.12);
              const padOutY = Math.round(scratchH * 0.12);
              sCtx.drawImage(
                canvases.low,
                -padOutX,
                -padOutY,
                scratchW + padOutX * 2,
                scratchH + padOutY * 2
              );
              sCtx.filter = "none";
            } else {
              sCtx.drawImage(canvases.low, 0, 0, scratchW, scratchH);
            }
            sCtx.restore();

            ctx.save();
            ctx.transform(p1x - p0x, p1y - p0y, p3x - p0x, p3y - p0y, p0x, p0y);
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(canvases.scratch, 0, 0, 1, 1);
            ctx.restore();
          }
        }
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
    const tlPxX = tl[0] * width;
    const tlPxY = tl[1] * height;
    const trPxX = tr[0] * width;
    const trPxY = tr[1] * height;
    const edgeDx = trPxX - tlPxX;
    const edgeDy = trPxY - tlPxY;
    const edgeLen = Math.hypot(edgeDx, edgeDy);
    if (edgeLen > 8) {
      const edgeAngle = Math.atan2(edgeDy, edgeDx);
      const barH = Math.max(18, Math.round(screenRect.height * 0.042));
      const topR = Math.max(0, Math.min(appearance.cornerRadius, barH * 0.65, edgeLen * 0.12));

      ctx.save();
      ctx.translate(tlPxX, tlPxY);
      ctx.rotate(edgeAngle);
      ctx.beginPath();
      ctx.roundRect(0, -barH, edgeLen, barH, [topR, topR, 0, 0]);
      ctx.clip();
      ctx.fillStyle =
        appearance.deviceFrame === "macos" ? "rgba(24, 24, 27, 0.94)" : "rgba(39, 39, 46, 0.95)";
      ctx.fillRect(0, -barH, edgeLen, barH);

      const dotY = -barH * 0.5;
      const dotColors = ["#ef4444", "#f59e0b", "#10b981"];
      dotColors.forEach((col, i) => {
        ctx.beginPath();
        ctx.arc(14 + i * 14, dotY, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
      });

      if (appearance.deviceFrame === "browser" && edgeLen >= 90) {
        const pillW = Math.min(260, edgeLen * 0.36);
        const pillX = edgeLen * 0.5 - pillW * 0.5;
        ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
        ctx.beginPath();
        ctx.roundRect(pillX, dotY - 7, pillW, 14, 7);
        ctx.fill();
      }
      ctx.restore();
    }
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
      const clickEffect = appearance.cursorClickEffect ?? "ring";
      if (
        clickEffect !== "none" &&
        cursor.rippleAgeMs !== null &&
        cursor.rippleAgeMs >= 0 &&
        cursor.rippleAgeMs <= 450
      ) {
        const p = cursor.rippleAgeMs / 450;
        const [cr, cg, cb] = hexToRgba01(appearance.cursorClickColor ?? "#6366f1");
        const rgb = `${Math.round(cr * 255)}, ${Math.round(cg * 255)}, ${Math.round(cb * 255)}`;
        ctx.save();
        if (clickEffect === "pulse") {
          ctx.beginPath();
          ctx.arc(cx, cy, 10 + p * 38, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${rgb}, ${(1 - p) * 0.36})`;
          ctx.fill();
          ctx.strokeStyle = `rgba(${rgb}, ${(1 - p) * 0.85})`;
          ctx.lineWidth = Math.max(1.2, 2.5 * (1 - p));
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(cx, cy, 8 + p * 34, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${rgb}, ${(1 - p) * 0.85})`;
          ctx.lineWidth = Math.max(1.5, 3.5 * (1 - p));
          ctx.stroke();
        }
        ctx.restore();
      }

      const sprite = getOrRasterizeVectorCursor(cursor.shape);
      if (sprite) {
        const sizePx = Math.max(18, Math.round(30 * (width / 1280) * cursor.scale));
        const [hx, hy] = getCursorHotspotNormalized(cursor.shape);
        ctx.save();
        ctx.globalAlpha = cursor.opacity;
        ctx.translate(cx, cy);
        ctx.rotate(cursor.rotationRad);
        ctx.drawImage(sprite, -sizePx * hx, -sizePx * hy, sizePx, sizePx);
        ctx.restore();
      }
    }
  }

  // 4. Render Webcam Corner Bubble with Anchor Grid, Shape Roundness, Mirroring & Zoom Auto-Shrink
  if (webcam?.source && webcam.width > 0 && webcam.height > 0) {
    const camRect = computeWebcamTileRect({
      width,
      height,
      appearance,
      zoomActivity: webcam.zoomActivity,
    });
    const baseSize = camRect.size;
    const wx = camRect.x;
    const wy = camRect.y;
    const radius = camRect.radius;
    const useMirror = appearance.webcamMirror ?? webcam.mirrored;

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

    if (useMirror) {
      ctx.translate(wx + baseSize, wy);
      ctx.scale(-1, 1);
      safeDrawImage(ctx, webcam.source, sx, sy, cropSide, cropSide, 0, 0, baseSize, baseSize);
    } else {
      safeDrawImage(ctx, webcam.source, sx, sy, cropSide, cropSide, wx, wy, baseSize, baseSize);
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
