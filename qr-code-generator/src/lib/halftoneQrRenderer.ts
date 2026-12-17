/**
 * @module lib/halftoneQrRenderer
 * 3x3 Submodule Halftoning & Image Blending QR Engine (Paradigm #3 from AI QR Engineering Analysis).
 *
 * Architectural Role:
 * - Implements genuine scannable Photo / Artwork QR codes 100% client-side with zero cloud GPUs:
 *   1. Protects ISO/IEC 18004 "sacred geometry" (3 corner finder rings, separators, and alignment
 *      targets) so cameras lock reliably from any angle.
 *   2. Draws a vibrant photo or built-in procedural artwork behind the matrix, normalized with mild
 *      contrast cushioning (`photoOpacity`).
 *   3. Places precision center-probed submodules (`halftoneDotScale`: ~0.38..0.68 of module width)
 *      aligned right over the geometric center of every data cell—preserving ~65%–85% unobstructed
 *      image pixels while guaranteeing local luminance separation inside ZXing's HybridBinarizer.
 *   4. Optionally stamps a crisp padded center logo without overwriting finder patterns.
 */
import type { QrStyleConfig } from '../types/qr';
import { analyzeQrMatrix, resolveEffectiveEcLevel, type QrMatrixSnapshot } from './matrixAnalyzer';

/** Computes quiet-zone padding in modules matching MarginPreset (`compact: 2`, `standard: 4`, `print: 5`). */
export function getQuietZoneModules(preset: QrStyleConfig['marginPreset']): number {
  if (preset === 'compact') return 2;
  if (preset === 'print') return 5;
  return 4;
}

/**
 * Procedurally renders one of our curated offline artwork backdrops onto a Canvas 2D context.
 * Zero network fetches, deterministic across browsers, and safe for cross-origin canvas exports.
 */
export function drawProceduralArtBackdrop(
  ctx: CanvasRenderingContext2D,
  presetId: string,
  width: number,
  height: number
): void {
  ctx.save();
  if (presetId === 'sunset-dune') {
    const sky = ctx.createLinearGradient(0, 0, width * 0.4, height);
    sky.addColorStop(0, '#4c1d95');
    sky.addColorStop(0.45, '#be185d');
    sky.addColorStop(1, '#fb923c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Warm geometric sun disc
    const sunGrad = ctx.createRadialGradient(width * 0.65, height * 0.34, 8, width * 0.65, height * 0.34, width * 0.36);
    sunGrad.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
    sunGrad.addColorStop(0.55, 'rgba(251, 146, 60, 0.5)');
    sunGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, width, height);

    // Layered smooth desert dunes
    ctx.fillStyle = 'rgba(88, 28, 135, 0.55)';
    ctx.beginPath();
    ctx.moveTo(0, height * 0.68);
    ctx.quadraticCurveTo(width * 0.35, height * 0.52, width, height * 0.72);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(46, 16, 101, 0.65)';
    ctx.beginPath();
    ctx.moveTo(0, height * 0.82);
    ctx.quadraticCurveTo(width * 0.6, height * 0.66, width, height * 0.84);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();
  } else if (presetId === 'emerald-canopy') {
    const base = ctx.createLinearGradient(0, 0, width, height);
    base.addColorStop(0, '#022c22');
    base.addColorStop(0.5, '#065f46');
    base.addColorStop(1, '#6ee7b7');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    for (const [cx, cy, r, col] of [
      [0.2, 0.25, 0.45, 'rgba(52, 211, 153, 0.45)'],
      [0.78, 0.35, 0.42, 'rgba(167, 243, 208, 0.38)'],
      [0.52, 0.76, 0.5, 'rgba(4, 120, 87, 0.55)'],
    ] as const) {
      const g = ctx.createRadialGradient(width * cx, height * cy, 4, width * cx, height * cy, width * r);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }
  } else if (presetId === 'cyber-horizon') {
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#09090b');
    bg.addColorStop(0.58, '#1e1b4b');
    bg.addColorStop(1, '#db2777');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const glow = ctx.createRadialGradient(width * 0.5, height * 0.52, 10, width * 0.5, height * 0.52, width * 0.46);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.75)');
    glow.addColorStop(0.5, 'rgba(168, 85, 247, 0.42)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  } else if (presetId === 'cherry-blossom') {
    const wash = ctx.createLinearGradient(0, 0, width, height);
    wash.addColorStop(0, '#fff1f2');
    wash.addColorStop(0.5, '#fbcfe8');
    wash.addColorStop(1, '#f472b6');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);

    for (const [cx, cy, r, col] of [
      [0.28, 0.3, 0.35, 'rgba(251, 113, 133, 0.42)'],
      [0.72, 0.65, 0.42, 'rgba(244, 63, 94, 0.36)'],
      [0.5, 0.45, 0.3, 'rgba(255, 255, 255, 0.5)'],
    ] as const) {
      const g = ctx.createRadialGradient(width * cx, height * cy, 4, width * cx, height * cy, width * r);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    // Default: Nordic Aurora
    const aurora = ctx.createLinearGradient(0, 0, width, height);
    aurora.addColorStop(0, '#0f172a');
    aurora.addColorStop(0.45, '#1e3a8a');
    aurora.addColorStop(1, '#0d9488');
    ctx.fillStyle = aurora;
    ctx.fillRect(0, 0, width, height);

    const ribbon1 = ctx.createRadialGradient(width * 0.25, height * 0.3, 8, width * 0.25, height * 0.3, width * 0.52);
    ribbon1.addColorStop(0, 'rgba(56, 189, 248, 0.68)');
    ribbon1.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = ribbon1;
    ctx.fillRect(0, 0, width, height);

    const ribbon2 = ctx.createRadialGradient(width * 0.78, height * 0.72, 8, width * 0.78, height * 0.72, width * 0.48);
    ribbon2.addColorStop(0, 'rgba(167, 139, 250, 0.58)');
    ribbon2.addColorStop(1, 'rgba(167, 139, 250, 0)');
    ctx.fillStyle = ribbon2;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/** Draws sacred 7x7 corner finder ring cleanly aligned to ISO 1:1:3:1:1 geometry. */
function drawCornerFinderPattern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  mod: number,
  style: QrStyleConfig,
  platePadScale = 0.85
): void {
  const outerSize = mod * 7;
  const innerCut = mod * 5;
  const centerSize = mod * 3;
  const cornerKind = style.cornerSquareType;
  const dotKind = style.cornerDotType;

  // Solid protective separator plate underneath the 7x7 finder so dark photos never fuse with ring
  ctx.fillStyle = style.photoLightTint;
  const platePad = mod * platePadScale;
  const plateRadius = cornerKind === 'dot' ? outerSize / 2 + platePad : mod * 1.4;
  drawRoundedRectPath(
    ctx,
    x - platePad,
    y - platePad,
    outerSize + platePad * 2,
    outerSize + platePad * 2,
    plateRadius
  );
  ctx.fill();

  // Outer 7x7 dark square / ring
  ctx.fillStyle = style.photoDarkTint;
  const outerR = cornerKind === 'dot' ? outerSize / 2 : cornerKind === 'extra-rounded' ? mod * 1.7 : 0;
  drawRoundedRectPath(ctx, x, y, outerSize, outerSize, outerR);
  ctx.fill();

  // Middle 5x5 light cutout
  ctx.fillStyle = style.photoLightTint;
  const midR = cornerKind === 'dot' ? innerCut / 2 : cornerKind === 'extra-rounded' ? mod * 1.15 : 0;
  drawRoundedRectPath(ctx, x + mod, y + mod, innerCut, innerCut, midR);
  ctx.fill();

  // Inner 3x3 dark eye
  ctx.fillStyle = style.photoDarkTint;
  const eyeR = dotKind === 'dot' ? centerSize / 2 : mod * 0.35;
  drawRoundedRectPath(ctx, x + mod * 2, y + mod * 2, centerSize, centerSize, eyeR);
  ctx.fill();
}

/** Draws an individual data/timing/alignment submodule according to user shape and dotScale. */
function drawModuleSubcell(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  mod: number,
  scale: number,
  shape: QrStyleConfig['halftoneShape'],
  fill: string,
  alpha = 1
): void {
  const d = Math.max(1.2, mod * scale);
  if (alpha < 0.999) {
    ctx.save();
    ctx.globalAlpha = alpha;
  }
  ctx.fillStyle = fill;
  if (shape === 'dot') {
    ctx.beginPath();
    ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (shape === 'rounded') {
    drawRoundedRectPath(ctx, cx - d / 2, cy - d / 2, d, d, d * 0.28);
    ctx.fill();
  } else {
    ctx.fillRect(cx - d / 2, cy - d / 2, d, d);
  }
  if (alpha < 0.999) {
    ctx.restore();
  }
}

/** Inputs required to paint a center-probed Photo / Art QR symbol onto a Canvas 2D context. */
export interface PhotoQrRenderInputs {
  encodedData: string;
  style: QrStyleConfig;
  sizePx: number;
  photoImg?: HTMLImageElement | null;
  logoImg?: HTMLImageElement | null;
  /** Pre-computed matrix snapshot avoids duplicate work when verifier and canvas run in one pass. */
  snapshot?: QrMatrixSnapshot;
}

/** Samples exact per-module background luminance (0..1) via a micro-canvas aligned to matrix or full-bleed framing. */
function sampleBackdropModuleLuminance(
  size: number,
  presetId: string,
  photoOpacity: number,
  photoImg?: HTMLImageElement | null,
  quiet = 0
): Float32Array | null {
  if (typeof document === 'undefined' || size <= 0) return null;
  const total = size + quiet * 2;
  const micro = document.createElement('canvas');
  micro.width = total;
  micro.height = total;
  const mctx = micro.getContext('2d', { willReadFrequently: true });
  if (!mctx) return null;

  mctx.fillStyle = '#ffffff';
  mctx.fillRect(0, 0, total, total);
  mctx.globalAlpha = photoOpacity;
  if (photoImg && photoImg.naturalWidth > 0 && photoImg.naturalHeight > 0) {
    const scale = Math.max(total / photoImg.naturalWidth, total / photoImg.naturalHeight);
    const dw = photoImg.naturalWidth * scale;
    const dh = photoImg.naturalHeight * scale;
    mctx.drawImage(photoImg, (total - dw) / 2, (total - dh) / 2, dw, dh);
  } else {
    drawProceduralArtBackdrop(mctx, presetId, total, total);
  }

  const pixels = mctx.getImageData(0, 0, total, total).data;
  const lumas = new Float32Array(size * size);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const p = ((r + quiet) * total + (c + quiet)) * 4;
      lumas[r * size + c] =
        (0.299 * pixels[p]! + 0.587 * pixels[p + 1]! + 0.114 * pixels[p + 2]!) / 255;
    }
  }
  return lumas;
}

/**
 * Paints a center-probed Photo QR symbol directly onto a 2D canvas context.
 * Supports optional full-bleed outer margin (`photoBleedMargin`) and finer circular
 * micro-dot clarity (`photoClearDots`) while leaving default settings 100% preserved.
 */
export function renderPhotoQrToCanvas(
  ctx: CanvasRenderingContext2D,
  { encodedData, style, sizePx, photoImg, logoImg, snapshot: preSnapshot }: PhotoQrRenderInputs
): QrMatrixSnapshot {
  const ecLevel = resolveEffectiveEcLevel(style.ecLevel, style);
  const snapshot = preSnapshot ?? analyzeQrMatrix(encodedData, ecLevel);
  const quiet = getQuietZoneModules(style.marginPreset);
  const totalCells = snapshot.moduleCount + quiet * 2;
  const mod = sizePx / totalCells;
  const origin = quiet * mod;
  const matrixPx = snapshot.moduleCount * mod;
  const bleedMargin = Boolean(style.photoBleedMargin);
  const clearDots = Boolean(style.photoClearDots);

  // 1. Cushion plate underneath (also shines softly through outer edge if photoOpacity < 1)
  ctx.save();
  ctx.fillStyle = style.photoLightTint || '#ffffff';
  ctx.fillRect(0, 0, sizePx, sizePx);

  // 2. Render backdrop artwork or uploaded photo: either full-bleed across the outer margin or clipped to matrix
  const paintBackdrop = (targetOrigin: number, targetPx: number) => {
    if (photoImg && photoImg.naturalWidth > 0 && photoImg.naturalHeight > 0) {
      const scale = Math.max(targetPx / photoImg.naturalWidth, targetPx / photoImg.naturalHeight);
      const dw = photoImg.naturalWidth * scale;
      const dh = photoImg.naturalHeight * scale;
      ctx.globalAlpha = style.photoOpacity;
      ctx.drawImage(photoImg, targetOrigin + (targetPx - dw) / 2, targetOrigin + (targetPx - dh) / 2, dw, dh);
    } else {
      ctx.save();
      ctx.translate(targetOrigin, targetOrigin);
      ctx.globalAlpha = style.photoOpacity;
      drawProceduralArtBackdrop(ctx, style.photoPresetId || 'nordic-aurora', targetPx, targetPx);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  };

  if (bleedMargin) {
    paintBackdrop(0, sizePx);
  } else {
    ctx.save();
    drawRoundedRectPath(ctx, origin - mod * 0.5, origin - mod * 0.5, matrixPx + mod, matrixPx + mod, mod * 1.1);
    ctx.clip();
    paintBackdrop(origin, matrixPx);
    ctx.restore();
  }

  // Compute optional center logo exclusion box (skipping modules beneath padded plate)
  const hasLogo =
    style.logoMode === 'sample' ||
    (style.logoMode === 'uploaded' && Boolean(logoImg && logoImg.naturalWidth > 0));
  const logoSpan = hasLogo ? matrixPx * style.logoScale : 0;
  const logoPad = hasLogo ? mod * 0.85 : 0;
  const logoMin = sizePx / 2 - logoSpan / 2 - logoPad;
  const logoMax = sizePx / 2 + logoSpan / 2 + logoPad;

  // Sample N×N background brightness so data dots adapt to local photo shadows & highlights
  const moduleLumas = sampleBackdropModuleLuminance(
    snapshot.moduleCount,
    style.photoPresetId || 'nordic-aurora',
    style.photoOpacity,
    photoImg,
    bleedMargin ? quiet : 0
  );

  // 3. Draw structural cells & luminance-adaptive center-probed data dots (or micro-dots in Clear Image mode)
  const activeShape = clearDots ? 'dot' : style.halftoneShape;
  const rawScale = Math.max(0.36, Math.min(0.7, style.halftoneDotScale));
  const dataScale = clearDots
    ? Math.max(0.24, Math.min(0.46, rawScale * 0.58))
    : rawScale;
  const structuralScale = clearDots
    ? Math.min(0.68, Math.max(dataScale + 0.18, 0.54))
    : Math.min(0.88, Math.max(dataScale + 0.18, 0.72));

  for (let r = 0; r < snapshot.moduleCount; r++) {
    for (let c = 0; c < snapshot.moduleCount; c++) {
      const role = snapshot.roles[r]?.[c] ?? 'data';
      if (role === 'finder' || role === 'separator') {
        continue; // Rendered crisply via drawCornerFinderPattern below
      }

      const cx = origin + (c + 0.5) * mod;
      const cy = origin + (r + 0.5) * mod;

      if (hasLogo && cx >= logoMin && cx <= logoMax && cy >= logoMin && cy <= logoMax) {
        continue;
      }

      const isDark = Boolean(snapshot.matrix[r]?.[c]);
      const fill = isDark ? style.photoDarkTint : style.photoLightTint;

      if (role === 'alignment' || role === 'timing' || role === 'format') {
        drawModuleSubcell(ctx, cx, cy, mod, structuralScale, activeShape, fill);
      } else {
        const bgLuma = moduleLumas ? (moduleLumas[r * snapshot.moduleCount + c] ?? 0.5) : 0.5;
        // Measure how strongly the background opposes this bit (0 = agrees, 1 = complete clash)
        const clash = isDark ? bgLuma : 1 - bgLuma;
        // Scale center aperture smoothly when local artwork opposes polarity so downsampled cameras lock cleanly
        const adaptiveScale = clearDots
          ? Math.min(0.64, dataScale + clash * 0.22)
          : Math.min(0.84, dataScale + clash * 0.24);
        const dotAlpha = clearDots && !isDark && clash < 0.28 ? 0.85 : 1;
        drawModuleSubcell(ctx, cx, cy, mod, adaptiveScale, activeShape, fill, dotAlpha);
      }
    }
  }

  // 4. Crisp 3-corner finder landmarks preserving strict 1:1:3:1:1 geometry
  const finderPlatePad = clearDots && bleedMargin ? 0.55 : 0.85;
  drawCornerFinderPattern(ctx, origin, origin, mod, style, finderPlatePad);
  drawCornerFinderPattern(ctx, origin + (snapshot.moduleCount - 7) * mod, origin, mod, style, finderPlatePad);
  drawCornerFinderPattern(ctx, origin, origin + (snapshot.moduleCount - 7) * mod, mod, style, finderPlatePad);

  // 5. Optional centered brand emblem on rounded protective light plate
  if (hasLogo && logoImg && logoImg.naturalWidth > 0) {
    const plateSize = logoSpan + logoPad * 2;
    const plateX = sizePx / 2 - plateSize / 2;
    const plateY = sizePx / 2 - plateSize / 2;

    ctx.fillStyle = style.photoLightTint || '#ffffff';
    drawRoundedRectPath(ctx, plateX, plateY, plateSize, plateSize, mod * 1.4);
    ctx.fill();

    const lx = sizePx / 2 - logoSpan / 2;
    const ly = sizePx / 2 - logoSpan / 2;
    ctx.save();
    drawRoundedRectPath(ctx, lx, ly, logoSpan, logoSpan, mod * 0.9);
    ctx.clip();
    const s = Math.min(logoSpan / logoImg.naturalWidth, logoSpan / logoImg.naturalHeight);
    const dw = logoImg.naturalWidth * s;
    const dh = logoImg.naturalHeight * s;
    ctx.drawImage(logoImg, lx + (logoSpan - dw) / 2, ly + (logoSpan - dh) / 2, dw, dh);
    ctx.restore();
  }

  ctx.restore();
  return snapshot;
}

/**
 * Generates an SVG document wrapping the high-resolution Photo QR raster PNG cleanly so users
 * exporting SVG from Photo QR mode still get a crisp vector-wrapped print asset without losing imagery.
 */
export function buildEmbeddedPhotoQrSvgString(pngDataUrl: string, sizePx: number): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${sizePx} ${sizePx}">\n  <image href="${pngDataUrl}" width="${sizePx}" height="${sizePx}" preserveAspectRatio="none" />\n</svg>`;
}
