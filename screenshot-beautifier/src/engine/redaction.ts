/**
 * @module engine/redaction
 *
 * Irreversible pixel-buffer secret redaction, spotlight focus dimming, and magnified
 * zoom loupe rendering for screenshot annotations.
 *
 * Role in app pipeline:
 * - Called by `drawSingleFramedSubject` (`engine/renderer2d.ts`) whenever `'redact'`,
 *   `'spotlight'`, or `'loupe'` annotation layers are visible.
 * - `applyIrreversibleRedactionToImageData` operates directly on raw `ImageData` bytes
 *   so exported bitmaps permanently destroy redacted pixels rather than layering reversible
 *   DOM overlays or translucent blur filters that leak original pixels.
 *
 * Inputs / Outputs:
 * - `applyIrreversibleRedactionToImageData`: mutates `imgData.data` in place.
 * - `drawSpotlightDimmer` & `drawZoomLoupeLayer`: paint onto `CanvasRenderingContext2D`.
 *
 * Critical Invariants & Gotchas:
 * - **Zero Secret Leakage Guarantee**: `sampleStrictExteriorPerimeterColors` builds an
 *   `excludeUnion` of ALL visible redaction boxes and refuses to read any pixel inside
 *   any box, guaranteeing overlapping or adjacent redactions cannot contaminate one another
 *   or reflect secret glyph colors into frosted/mosaic fills!
 * - `applyIrreversibleRedactionToImageData` clones `origSnapshot` before mutating `out`
 *   so earlier boxes never alter perimeter samples read by subsequent boxes.
 * - `seededUnitRandom` provides deterministic hash noise so frosted grain and mosaic
 *   tiles do not shimmer during interactive drags or multi-frame exports.
 */
import type { AnnotationLayer, ProgressiveBlurMode } from '../types/studio';
import { clampCrop, type SubjectRenderBox } from './geometry';

type RedactLayer = Extract<AnnotationLayer, { type: 'redact' }>;
type SpotlightLayer = Extract<AnnotationLayer, { type: 'spotlight' }>;
type LoupeLayer = Extract<AnnotationLayer, { type: 'loupe' }>;

/**
 * Deterministic 2D spatial integer hash (Murmur3-inspired bit mixing) returning
 * a repeatable pseudo-random float in `[0, 1]` for coordinates `(x, y)` and `seed`.
 */
export function seededUnitRandom(x: number, y: number, seed: number): number {
  let n = (x * 374761393 + y * 668265263 + seed * 1274126177) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 0xffffffff;
}

/** Integer pixel-space rectangle `[x, y, w, h]` within an `ImageData` buffer. */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Computes strictly exterior 4px perimeter ring colors around a redaction rectangle.
 * Skips any pixel inside ANY redaction box in the exclusion union — guaranteeing
 * overlapping or edge-touching redactions are 100% independent of covered secrets.
 * Searches up to `12px` outward along top/bottom/left/right bands, falling back
 * to neutral slate `[36, 38, 44]` when a box is completely surrounded.
 */
export function sampleStrictExteriorPerimeterColors(
  sourceData: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  excludeUnion: PixelRect[] = [{ x: rx, y: ry, w: rw, h: rh }]
): { top: [number, number, number]; bottom: [number, number, number]; left: [number, number, number]; right: [number, number, number] } {
  const insideAnyRedaction = (px: number, py: number) =>
    excludeUnion.some((b) => px >= b.x && px < b.x + b.w && py >= b.y && py < b.y + b.h);

  const avgBand = (x0: number, y0: number, x1: number, y1: number): [number, number, number] => {
    const sx0 = Math.max(0, Math.min(imgW - 1, Math.floor(x0)));
    const sy0 = Math.max(0, Math.min(imgH - 1, Math.floor(y0)));
    const sx1 = Math.max(sx0 + 1, Math.min(imgW, Math.ceil(x1)));
    const sy1 = Math.max(sy0 + 1, Math.min(imgH, Math.ceil(y1)));
    let sr = 0, sg = 0, sb = 0, cnt = 0;
    for (let y = sy0; y < sy1; y++) {
      for (let x = sx0; x < sx1; x++) {
        if (insideAnyRedaction(x, y)) continue;
        const idx = (y * imgW + x) * 4;
        sr += sourceData[idx] ?? 0;
        sg += sourceData[idx + 1] ?? 0;
        sb += sourceData[idx + 2] ?? 0;
        cnt++;
      }
    }
    if (cnt === 0) return [36, 38, 44];
    return [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)];
  };

  // Search outward up to 12px along edges so even fully surrounded overlap bands find clean exterior
  return {
    top: avgBand(rx - 4, Math.max(0, ry - 12), rx + rw + 4, ry),
    bottom: avgBand(rx - 4, ry + rh, rx + rw + 4, Math.min(imgH, ry + rh + 12)),
    left: avgBand(Math.max(0, rx - 12), ry - 4, rx, ry + rh + 4),
    right: avgBand(rx + rw, ry - 4, Math.min(imgW, rx + rw + 12), ry + rh + 4),
  };
}

/**
 * Pure pixel buffer irreversible redactor (used by both live canvas & deterministic CI tests!).
 * Maps normalized `[0, 1]` redaction boxes through `crop` onto `imgData` pixel coordinates
 * and overwrites every covered pixel (with opaque `alpha = 255`) using `'solid'`,
 * `10px` exterior-palette `'mosaic'`, or bilinearly-interpolated `'frosted'` synthesis.
 */
export function applyIrreversibleRedactionToImageData(
  imgData: ImageData,
  crop: { x: number; y: number; w: number; h: number },
  redactions: RedactLayer[]
): void {
  if (redactions.length === 0) return;
  const safeCrop = clampCrop(crop);
  const w = imgData.width;
  const h = imgData.height;

  const visibleBoxes = redactions
    .filter((b) => b.visible)
    .map((box) => {
      const rx = Math.max(0, Math.floor((safeCrop.x + box.x * safeCrop.w) * w));
      const ry = Math.max(0, Math.floor((safeCrop.y + box.y * safeCrop.h) * h));
      const rw = Math.max(1, Math.min(w - rx, Math.ceil(box.w * safeCrop.w * w)));
      const rh = Math.max(1, Math.min(h - ry, Math.ceil(box.h * safeCrop.h * h)));
      return { box, rect: { x: rx, y: ry, w: rw, h: rh } };
    });

  const unionRects = visibleBoxes.map((v) => v.rect);

  // Read-only reference snapshot BEFORE modifying pixels
  const origSnapshot = new Uint8ClampedArray(imgData.data);
  const out = imgData.data;

  for (const { box, rect } of visibleBoxes) {
    const { x: rx, y: ry, w: rw, h: rh } = rect;

    if (box.style === 'solid') {
      const clean = box.solidColor.replace('#', '');
      const sr = parseInt(clean.slice(0, 2) || '18', 16) || 24;
      const sg = parseInt(clean.slice(2, 4) || '18', 16) || 24;
      const sb = parseInt(clean.slice(4, 6) || '1B', 16) || 27;
      for (let py = ry; py < ry + rh; py++) {
        for (let px = rx; px < rx + rw; px++) {
          const idx = (py * w + px) * 4;
          out[idx] = sr;
          out[idx + 1] = sg;
          out[idx + 2] = sb;
          out[idx + 3] = 255;
        }
      }
      continue;
    }

    const perim = sampleStrictExteriorPerimeterColors(
      origSnapshot,
      w,
      h,
      rx,
      ry,
      rw,
      rh,
      unionRects
    );

    if (box.style === 'mosaic') {
      // Synthesize 10x10px tiles purely from exterior perimeter colors + deterministic jitter
      const tileSize = 10;
      const palette = [perim.top, perim.bottom, perim.left, perim.right];
      for (let py = ry; py < ry + rh; py += tileSize) {
        for (let px = rx; px < rx + rw; px += tileSize) {
          const tx = Math.floor((px - rx) / tileSize);
          const ty = Math.floor((py - ry) / tileSize);
          const rnd = seededUnitRandom(tx, ty, box.seed);
          const base = palette[Math.floor(rnd * palette.length) % palette.length]!;
          const delta = Math.round((rnd - 0.5) * 28);
          const cr = Math.max(0, Math.min(255, base[0] + delta));
          const cg = Math.max(0, Math.min(255, base[1] + delta));
          const cb = Math.max(0, Math.min(255, base[2] + delta));

          for (let dy = 0; dy < tileSize && py + dy < ry + rh; dy++) {
            for (let dx = 0; dx < tileSize && px + dx < rx + rw; dx++) {
              const idx = ((py + dy) * w + (px + dx)) * 4;
              out[idx] = cr;
              out[idx + 1] = cg;
              out[idx + 2] = cb;
              out[idx + 3] = 255;
            }
          }
        }
      }
      continue;
    }

    // Frosted mode: bilinearly interpolate strictly exterior colors + deterministic grain
    for (let py = ry; py < ry + rh; py++) {
      const ty = rh > 1 ? (py - ry) / (rh - 1) : 0.5;
      for (let px = rx; px < rx + rw; px++) {
        const tx = rw > 1 ? (px - rx) / (rw - 1) : 0.5;
        const vertR = perim.top[0] * (1 - ty) + perim.bottom[0] * ty;
        const vertG = perim.top[1] * (1 - ty) + perim.bottom[1] * ty;
        const vertB = perim.top[2] * (1 - ty) + perim.bottom[2] * ty;

        const horizR = perim.left[0] * (1 - tx) + perim.right[0] * tx;
        const horizG = perim.left[1] * (1 - tx) + perim.right[1] * tx;
        const horizB = perim.left[2] * (1 - tx) + perim.right[2] * tx;

        // 2x2px coarse frosted grain (`px >> 1, py >> 1`) slightly brightened (+8) to emulate frosted glass
        const noise = (seededUnitRandom(px >> 1, py >> 1, box.seed) - 0.5) * 24 + 8;
        const idx = (py * w + px) * 4;
        out[idx] = Math.max(0, Math.min(255, Math.round((vertR + horizR) * 0.5 + noise)));
        out[idx + 1] = Math.max(0, Math.min(255, Math.round((vertG + horizG) * 0.5 + noise)));
        out[idx + 2] = Math.max(0, Math.min(255, Math.round((vertB + horizB) * 0.5 + noise)));
        out[idx + 3] = 255;
      }
    }
  }
}

/**
 * Renders a dark spotlight scrim over the screenshot image while punching out rounded
 * highlight apertures via an offscreen `destination-out` mask so focused regions stay crisp.
 */
export function drawSpotlightDimmer(
  ctx: CanvasRenderingContext2D,
  box: SubjectRenderBox,
  spotlights: SpotlightLayer[]
): void {
  const visible = spotlights.filter((s) => s.visible && s.regions.length > 0);
  if (visible.length === 0 || typeof document === 'undefined') return;

  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.ceil(box.imageWidth));
  off.height = Math.max(1, Math.ceil(box.imageHeight));
  const oCtx = off.getContext('2d');
  if (!oCtx) return;

  const maxOpacity = visible.reduce((m, s) => Math.max(m, s.dimOpacity), 0.55);
  oCtx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.15, Math.min(0.88, maxOpacity))})`;
  oCtx.fillRect(0, 0, off.width, off.height);

  // Carve un-dimmed spotlight windows out of the dark scrim
  oCtx.globalCompositeOperation = 'destination-out';
  oCtx.fillStyle = '#000000';
  for (const sp of visible) {
    for (const r of sp.regions) {
      oCtx.beginPath();
      oCtx.roundRect?.(
        r.x * off.width,
        r.y * off.height,
        r.w * off.width,
        r.h * off.height,
        r.radius
      );
      oCtx.fill();
    }
  }

  ctx.drawImage(off, box.imageX, box.imageY, box.imageWidth, box.imageHeight);
}

/**
 * Renders callout magnifying-glass loupe lenses (`circle` or `rounded-rect`) with optional
 * dashed connector line from `(sourceX, sourceY)` to `(targetX, targetY)`.
 * Samples directly from full-resolution `sourceImage` so magnified details stay sharp.
 */
export function drawZoomLoupeLayer(
  ctx: CanvasRenderingContext2D,
  sourceImage: CanvasImageSource,
  srcW: number,
  srcH: number,
  crop: { x: number; y: number; w: number; h: number },
  box: SubjectRenderBox,
  loupes: LoupeLayer[]
): void {
  const safeCrop = clampCrop(crop);
  for (const loupe of loupes) {
    if (!loupe.visible) continue;
    const srcPx = box.imageX + loupe.sourceX * box.imageWidth;
    const srcPy = box.imageY + loupe.sourceY * box.imageHeight;
    const tgtPx = box.imageX + loupe.targetX * box.imageWidth;
    const tgtPy = box.imageY + loupe.targetY * box.imageHeight;
    const radiusPx = Math.max(24, loupe.radius * Math.min(box.imageWidth, box.imageHeight));

    if (loupe.showConnector) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(srcPx, srcPy);
      ctx.lineTo(tgtPx, tgtPy);
      ctx.strokeStyle = loupe.borderColor || '#4A9EFF';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.beginPath();
    if (loupe.shape === 'rounded-rect') {
      ctx.roundRect?.(tgtPx - radiusPx, tgtPy - radiusPx, radiusPx * 2, radiusPx * 2, radiusPx * 0.35);
    } else {
      ctx.arc(tgtPx, tgtPy, radiusPx, 0, Math.PI * 2);
    }
    ctx.fillStyle = '#121214';
    ctx.fill();
    ctx.clip();

    // Map magnified patch from source image cleanly: divide lens diameter by (zoom * renderedToSourceScale)
    const patchW = (radiusPx * 2) / (loupe.zoom * (box.imageWidth / (safeCrop.w * srcW)));
    const patchH = (radiusPx * 2) / (loupe.zoom * (box.imageHeight / (safeCrop.h * srcH)));
    const srcCenterX = (safeCrop.x + loupe.sourceX * safeCrop.w) * srcW;
    const srcCenterY = (safeCrop.y + loupe.sourceY * safeCrop.h) * srcH;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      sourceImage,
      srcCenterX - patchW / 2,
      srcCenterY - patchH / 2,
      patchW,
      patchH,
      tgtPx - radiusPx,
      tgtPy - radiusPx,
      radiusPx * 2,
      radiusPx * 2
    );
    ctx.restore();

    // Re-stroke lens rim outside the clipped drawImage pass
    ctx.save();
    ctx.beginPath();
    if (loupe.shape === 'rounded-rect') {
      ctx.roundRect?.(tgtPx - radiusPx, tgtPy - radiusPx, radiusPx * 2, radiusPx * 2, radiusPx * 0.35);
    } else {
      ctx.arc(tgtPx, tgtPy, radiusPx, 0, Math.PI * 2);
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = loupe.borderColor || '#FFFFFF';
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Returns normalized `[offset, alpha]` stops modeling progressive depth-of-field edge blur.
 * Used cleanly by both `drawProgressiveEdgeBlur()` and headless unit tests.
 */
export function getProgressiveBlurAlphaMaskStops(
  mode: ProgressiveBlurMode
): Array<{ offset: number; alpha: number }> {
  if (mode === 'bottom-up') {
    return [
      { offset: 0, alpha: 0 },
      { offset: 0.56, alpha: 0 },
      { offset: 0.82, alpha: 0.65 },
      { offset: 1, alpha: 1 },
    ];
  }
  if (mode === 'top-down') {
    return [
      { offset: 0, alpha: 1 },
      { offset: 0.18, alpha: 0.65 },
      { offset: 0.44, alpha: 0 },
      { offset: 1, alpha: 0 },
    ];
  }
  if (mode === 'radial') {
    return [
      { offset: 0, alpha: 0 },
      { offset: 0.48, alpha: 0 },
      { offset: 0.78, alpha: 0.62 },
      { offset: 1, alpha: 1 },
    ];
  }
  return [];
}

/**
 * Renders a smooth depth-of-field progressive blur over edges (`top-down`, `bottom-up`, or `radial`)
 * on an isolated scratch buffer so the sharp central UI remains unaffected.
 */
export function drawProgressiveEdgeBlur(
  ctx: CanvasRenderingContext2D,
  sourceImage: CanvasImageSource,
  srcW: number,
  srcH: number,
  crop: { x: number; y: number; w: number; h: number },
  box: SubjectRenderBox,
  mode: ProgressiveBlurMode,
  radiusPx = 10
): void {
  if (mode === 'none' || radiusPx <= 0.5 || typeof document === 'undefined') return;
  const stops = getProgressiveBlurAlphaMaskStops(mode);
  if (stops.length === 0) return;

  const w = Math.max(1, Math.round(box.imageWidth));
  const h = Math.max(1, Math.round(box.imageHeight));
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const oCtx = off.getContext('2d');
  if (!oCtx) return;

  const safeCrop = clampCrop(crop);
  oCtx.save();
  oCtx.filter = `blur(${Math.max(2, Math.min(24, radiusPx))}px)`;
  // Slightly overdraw by `radiusPx` inside clip bounds so blur kernels never fade dark at outer borders
  const bleed = Math.round(radiusPx * 1.2);
  oCtx.drawImage(
    sourceImage,
    safeCrop.x * srcW,
    safeCrop.y * srcH,
    safeCrop.w * srcW,
    safeCrop.h * srcH,
    -bleed,
    -bleed,
    w + bleed * 2,
    h + bleed * 2
  );
  oCtx.restore();

  oCtx.globalCompositeOperation = 'destination-in';
  const mask =
    mode === 'radial'
      ? oCtx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.16, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.52)
      : oCtx.createLinearGradient(0, 0, 0, h);
  for (const s of stops) {
    mask.addColorStop(s.offset, `rgba(0, 0, 0, ${s.alpha})`);
  }
  oCtx.fillStyle = mask;
  oCtx.fillRect(0, 0, w, h);

  ctx.drawImage(off, box.imageX, box.imageY, box.imageWidth, box.imageHeight);
}
