/**
 * @module engine/cardRenderer
 * Pure HTML5 Canvas 2D Renderer for Build-in-Public MRR & Milestone Cards.
 *
 * Architectural Role:
 * - Drives both live interactive preview canvases AND crisp `2×` Retina PNG exports
 *   with exact visual parity. Avoids `html-to-image` / DOM SVG foreignObject pitfalls
 *   (notably Safari blank-logo export failures and cross-origin font drop-outs).
 * - Decouples visual chrome (`resolveCardTheme`) from content (`MilestoneCardState`)
 *   and adapts typography & chart geometry cleanly across Landscape (`16:9`), Square (`1:1`),
 *   and Vertical Portrait (`4:5`) aspect ratios (`RATIO_SPECS`).
 *
 * Coordinate Invariants:
 * - Caller configures DPR transform (`ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`) so every draw call
 *   operates strictly in logical `[0, ratio.width] × [0, ratio.height]` coordinates.
 * - When all user text fields are blank, `drawWireframeSkeleton()` paints a clean structural ghost
 *   preview showing card anatomy until the founder types or picks a Milestone Template.
 */
import { getRatioSpec } from '../presets/ratios';
import { resolveCardTheme } from '../presets/themes';
import type { CardThemeSpec, MilestoneCardState } from '../types/card';
import {
  classifyDelta,
  computeNormalizedChannels,
  formatChannelValueLabel,
} from './attributionMath';
import { getContrastingOnColor, hexWithAlpha, parseHexRgb } from './contrast';
import { buildSmoothSparklineGeometry, resolveCurvePoints } from './sparkline';

/** Traces a clamped rounded-rectangle subpath compatible across all Canvas 2D implementations. */
export function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  if (r === 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Shrinks font size iteratively until `text` fits inside `maxWidth`, enforcing readability floor. */
function fitSingleLineFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  startPx: number,
  minPx: number,
  fontWeight: number,
  fontFamily: string,
  maxWidth: number
): number {
  let size = startPx;
  while (size > minPx) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minPx;
}

/** Wraps text cleanly up to `maxLines` with single-pass word splitting. */
function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/** Paints gradient canvas backdrop + optional glow/dots/grid surface texture. */
function drawCanvasBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: CardThemeSpec,
  texture: MilestoneCardState['texture']
): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, theme.bgStart);
  grad.addColorStop(1, theme.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (texture === 'glow') {
    const g1 = ctx.createRadialGradient(w * 0.16, h * 0.14, 10, w * 0.16, h * 0.14, w * 0.65);
    g1.addColorStop(0, hexWithAlpha(theme.accent, theme.isDark ? 0.24 : 0.14));
    g1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(w * 0.86, h * 0.84, 10, w * 0.86, h * 0.84, w * 0.55);
    g2.addColorStop(0, hexWithAlpha(theme.accentSecondary, theme.isDark ? 0.18 : 0.11));
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);
  } else if (texture === 'dots') {
    ctx.save();
    ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(9,9,11,0.07)';
    const step = 28;
    for (let x = step; x < w; x += step) {
      for (let y = step; y < h; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  } else if (texture === 'grid') {
    ctx.save();
    ctx.strokeStyle = theme.isDark ? 'rgba(255,255,255,0.055)' : 'rgba(9,9,11,0.05)';
    ctx.lineWidth = 1;
    const step = 44;
    for (let x = step; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = step; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Draws clean circular/rounded product logo: uploaded bitmap, DistriDash geometric emblem, or monogram. */
function drawProductLogo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  state: MilestoneCardState,
  theme: CardThemeSpec,
  uploadedImg: HTMLImageElement | null
): void {
  if (state.logoMode === 'none') return;

  const radius = state.logoRadius === 'circle' ? size / 2 : Math.round(size * 0.24);
  ctx.save();
  if (state.logoBackdrop) {
    ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.96)' : '#FFFFFF';
    drawRoundedRectPath(ctx, x, y, size, size, radius);
    ctx.fill();
  }

  if (state.logoMode === 'uploaded' && uploadedImg) {
    const pad = state.logoBackdrop ? size * 0.12 : 0;
    drawRoundedRectPath(ctx, x, y, size, size, radius);
    ctx.clip();
    const scale = Math.min(
      (size - pad * 2) / Math.max(1, uploadedImg.naturalWidth),
      (size - pad * 2) / Math.max(1, uploadedImg.naturalHeight)
    );
    const dw = uploadedImg.naturalWidth * scale;
    const dh = uploadedImg.naturalHeight * scale;
    ctx.drawImage(uploadedImg, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
    ctx.restore();
    return;
  }

  if (state.logoMode === 'sample') {
    // Crisp built-in vector mark (no external SVG load dependency for Safari reliability)
    const grad = ctx.createLinearGradient(x, y, x + size, y + size);
    grad.addColorStop(0, theme.accent);
    grad.addColorStop(1, theme.accentSecondary);
    ctx.fillStyle = grad;
    drawRoundedRectPath(ctx, x, y, size, size, radius);
    ctx.fill();

    ctx.strokeStyle = getContrastingOnColor(theme.accent);
    ctx.lineWidth = Math.max(2.5, size * 0.085);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x + size * 0.24, y + size * 0.68);
    ctx.lineTo(x + size * 0.45, y + size * 0.47);
    ctx.lineTo(x + size * 0.58, y + size * 0.57);
    ctx.lineTo(x + size * 0.78, y + size * 0.32);
    ctx.stroke();

    ctx.fillStyle = '#10B981';
    ctx.beginPath();
    ctx.arc(x + size * 0.78, y + size * 0.32, size * 0.085, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Monogram badge using initial of productName (or '$' fallback)
  const initial = (state.productName.trim().charAt(0) || '$').toUpperCase();
  ctx.fillStyle = theme.accent;
  drawRoundedRectPath(ctx, x, y, size, size, radius);
  ctx.fill();
  ctx.fillStyle = getContrastingOnColor(theme.accent);
  ctx.font = `800 ${Math.round(size * 0.48)}px ${theme.fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initial, x + size / 2, y + size / 2 + 1);
  ctx.restore();
}

/** Measures the exact pixel width of a delta pill before drawing so layouts never crowd neighboring panels. */
function measureDeltaBadgeWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  heightPx: number,
  fontPx: number,
  theme: CardThemeSpec
): number {
  ctx.save();
  ctx.font = `700 ${fontPx}px ${theme.fontFamily}`;
  const tw = ctx.measureText(text).width;
  ctx.restore();
  const padX = Math.round(heightPx * 0.42);
  return tw + padX * 2;
}

/** Draws a semantic delta pill (`+42% MoM` green vs `-0.8%` rose vs neutral outline). */
function drawDeltaBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  heightPx: number,
  fontPx: number,
  theme: CardThemeSpec
): number {
  const polarity = classifyDelta(text);
  ctx.save();
  ctx.font = `700 ${fontPx}px ${theme.fontFamily}`;
  const tw = ctx.measureText(text).width;
  const padX = Math.round(heightPx * 0.42);
  const pillW = tw + padX * 2;

  ctx.fillStyle =
    polarity === 'positive'
      ? theme.positiveBg
      : polarity === 'negative'
        ? theme.negativeBg
        : hexWithAlpha(theme.textPrimary, 0.08);
  drawRoundedRectPath(ctx, x, y, pillW, heightPx, heightPx / 2);
  ctx.fill();

  ctx.fillStyle =
    polarity === 'positive'
      ? theme.positiveText
      : polarity === 'negative'
        ? theme.negativeText
        : theme.textMuted;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + padX, y + heightPx / 2 + 0.5);
  ctx.restore();
  return pillW;
}

/** Draws smooth Bezier sparkline chart + translucent area gradient fill + terminal dot pulse. */
function drawSparklinePanel(
  ctx: CanvasRenderingContext2D,
  bounds: { x: number; y: number; w: number; h: number },
  state: MilestoneCardState,
  theme: CardThemeSpec
): void {
  const points = resolveCurvePoints(state.curveMode, state.curvePreset, state.customSeriesInput);
  if (points.length < 2) return;

  const padTop = 18;
  const padBottom = 16;
  const padSide = 14;
  const geom = buildSmoothSparklineGeometry(points, {
    x: bounds.x + padSide,
    y: bounds.y + padTop,
    w: Math.max(40, bounds.w - padSide * 2),
    h: Math.max(40, bounds.h - padTop - padBottom),
  });
  if (!geom) return;

  ctx.save();

  // Subtle horizontal reference guidelines behind the growth curve
  ctx.strokeStyle = hexWithAlpha(theme.textPrimary, theme.isDark ? 0.06 : 0.07);
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  for (const frac of [0.25, 0.62, 0.96]) {
    const gy = bounds.y + padTop + (bounds.h - padTop - padBottom) * frac;
    ctx.beginPath();
    ctx.moveTo(bounds.x + padSide, gy);
    ctx.lineTo(bounds.x + bounds.w - padSide, gy);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Optional smooth area fill gradient anchored to bottom of plot region
  if (state.showCurveAreaFill) {
    const bottomY = bounds.y + bounds.h;
    ctx.beginPath();
    ctx.moveTo(geom.startX, bottomY);
    ctx.lineTo(geom.startX, geom.startY);
    for (const seg of geom.segments) {
      ctx.bezierCurveTo(seg.cp1x, seg.cp1y, seg.cp2x, seg.cp2y, seg.endX, seg.endY);
    }
    ctx.lineTo(geom.endX, bottomY);
    ctx.closePath();

    const areaGrad = ctx.createLinearGradient(0, bounds.y + padTop, 0, bottomY);
    areaGrad.addColorStop(0, hexWithAlpha(theme.accent, theme.isDark ? 0.34 : 0.22));
    areaGrad.addColorStop(1, hexWithAlpha(theme.accent, 0));
    ctx.fillStyle = areaGrad;
    ctx.fill();
  }

  // Primary cubic Bezier trajectory curve
  const lineGrad = ctx.createLinearGradient(geom.startX, 0, geom.endX, 0);
  lineGrad.addColorStop(0, theme.accent);
  lineGrad.addColorStop(1, theme.accentSecondary);
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(geom.startX, geom.startY);
  for (const seg of geom.segments) {
    ctx.bezierCurveTo(seg.cp1x, seg.cp1y, seg.cp2x, seg.cp2y, seg.endX, seg.endY);
  }
  ctx.stroke();

  // Subtle start node + prominent glowing endpoint node
  ctx.fillStyle = theme.accent;
  ctx.beginPath();
  ctx.arc(geom.startX, geom.startY, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = hexWithAlpha(theme.accentSecondary, 0.28);
  ctx.beginPath();
  ctx.arc(geom.endX, geom.endY, 13, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = theme.accentSecondary;
  ctx.beginPath();
  ctx.arc(geom.endX, geom.endY, 6.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(geom.endX, geom.endY, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Draws clean wireframe guide when all editable copy fields are blank so cold-start looks sleek. */
function drawWireframePreview(
  ctx: CanvasRenderingContext2D,
  inner: { x: number; y: number; w: number; h: number },
  theme: CardThemeSpec,
  layoutMode: MilestoneCardState['layoutMode'],
  cornerRadius: number
): void {
  const rgb = parseHexRgb(theme.textPrimary) ?? { r: 248, g: 250, b: 252 };
  const ghostStrong = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)`;
  const ghostSoft = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.08)`;
  const accentSoft = hexWithAlpha(theme.accent, 0.25);

  ctx.save();
  // Eyebrow badge ghost
  ctx.fillStyle = accentSoft;
  drawRoundedRectPath(ctx, inner.x, inner.y + 8, 190, 34, 17);
  ctx.fill();

  // Giant hero metric bar ghost
  ctx.fillStyle = ghostStrong;
  drawRoundedRectPath(ctx, inner.x, inner.y + 68, Math.min(440, inner.w * 0.56), 74, cornerRadius);
  ctx.fill();

  // Subtitle ghost
  ctx.fillStyle = ghostSoft;
  drawRoundedRectPath(ctx, inner.x, inner.y + 160, Math.min(340, inner.w * 0.44), 24, 8);
  ctx.fill();

  // Visual region ghost based on active layoutMode
  const chartY = inner.y + 216;
  const chartH = Math.max(120, inner.h - 280);
  if (layoutMode === 'attribution') {
    ctx.fillStyle = accentSoft;
    drawRoundedRectPath(ctx, inner.x, chartY + 12, inner.w * 0.48, 28, 8);
    ctx.fill();
    ctx.fillStyle = hexWithAlpha(theme.accentSecondary, 0.25);
    drawRoundedRectPath(ctx, inner.x + inner.w * 0.49, chartY + 12, inner.w * 0.34, 28, 8);
    ctx.fill();
    ctx.fillStyle = ghostSoft;
    drawRoundedRectPath(ctx, inner.x + inner.w * 0.84, chartY + 12, inner.w * 0.16, 28, 8);
    ctx.fill();
  } else {
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(inner.x, chartY + chartH * 0.8);
    ctx.bezierCurveTo(
      inner.x + inner.w * 0.35,
      chartY + chartH * 0.72,
      inner.x + inner.w * 0.62,
      chartY + chartH * 0.35,
      inner.x + inner.w,
      chartY + chartH * 0.14
    );
    ctx.stroke();
  }

  ctx.fillStyle = theme.textMuted;
  ctx.font = `500 20px ${theme.fontFamily}`;
  ctx.textBaseline = 'bottom';
  ctx.fillText('Type your milestone on the left or pick a preset →', inner.x, inner.y + inner.h);
  ctx.restore();
}

/**
 * Renders the complete milestone card onto a pre-configured `CanvasRenderingContext2D`.
 *
 * @param ctx - Target 2D context (caller handles `dpr` scaling transform).
 * @param state - Complete milestone card configuration state.
 * @param uploadedImg - Pre-decoded brand logo image element (when `logoMode === 'uploaded'`).
 */
export function renderMilestoneCard(
  ctx: CanvasRenderingContext2D,
  state: MilestoneCardState,
  uploadedImg: HTMLImageElement | null = null
): void {
  const ratio = getRatioSpec(state.ratioId);
  const theme = resolveCardTheme(state.themeId, state.customAccentHex);
  const w = ratio.width;
  const h = ratio.height;
  const isVertical = h > w;
  const isCompact = w <= 1200 && h <= 700;

  // 1. Backdrop gradient + subtle geometric/glow surface texture
  drawCanvasBackdrop(ctx, w, h, theme, state.texture);

  // 2. Elevated Inner Card Panel inside balanced canvas margin
  const outerPadX = Math.round(w * (isVertical ? 0.07 : 0.06));
  const outerPadY = Math.round(h * (isVertical ? 0.065 : 0.085));
  const cardX = outerPadX;
  const cardY = outerPadY;
  const cardW = w - outerPadX * 2;
  const cardH = h - outerPadY * 2;
  const cardRadius = state.cardCorner === 'rounded' ? (isCompact ? 24 : 32) : 4;

  ctx.save();
  ctx.shadowColor = theme.isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.10)';
  ctx.shadowBlur = theme.isDark ? 48 : 36;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = theme.surface;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, cardRadius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = theme.surfaceBorder;
  ctx.lineWidth = 1.5;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, cardRadius);
  ctx.stroke();
  ctx.restore();

  // Inner content box inside the card container
  const padX = Math.round(cardW * 0.065);
  const padY = Math.round(cardH * 0.085);
  const ix = cardX + padX;
  const iy = cardY + padY;
  const iw = cardW - padX * 2;
  const ih = cardH - padY * 2;

  const hasContent = Boolean(
    state.milestoneBadge.trim() ||
      state.heroMetric.trim() ||
      state.heroSubtitle.trim() ||
      state.productName.trim() ||
      state.statPills.some((p) => p.label.trim() && p.value.trim()) ||
      state.launchHighlights.some((l) => l.trim())
  );

  // 3. Top Header Row: Product Logo + Brand Name/Handle (Left) + Milestone Badge Pill (Right)
  const logoSize = isCompact ? 46 : 56;
  const hasBrandText = Boolean(state.productName.trim() || state.productHandle.trim());
  if (hasBrandText || state.logoMode !== 'none') {
    drawProductLogo(ctx, ix, iy, logoSize, state, theme, uploadedImg);
  }

  const brandTextX = state.logoMode !== 'none' ? ix + logoSize + 16 : ix;
  if (state.productName.trim()) {
    ctx.fillStyle = theme.textPrimary;
    ctx.font = `700 ${isCompact ? 22 : 25}px ${theme.fontFamily}`;
    ctx.textBaseline = 'top';
    ctx.fillText(state.productName.trim(), brandTextX, iy + (state.productHandle.trim() ? 4 : 14));
  }
  if (state.productHandle.trim()) {
    ctx.fillStyle = theme.textMuted;
    ctx.font = `500 ${isCompact ? 16 : 18}px ${theme.fontFamily}`;
    ctx.textBaseline = 'top';
    ctx.fillText(
      state.productHandle.trim(),
      brandTextX,
      iy + (state.productName.trim() ? (isCompact ? 28 : 34) : 16)
    );
  }

  if (state.milestoneBadge.trim()) {
    const badgeLabel = state.milestoneBadge.trim();
    ctx.font = `700 ${isCompact ? 15 : 17}px ${theme.fontFamily}`;
    const bw = ctx.measureText(badgeLabel).width + 34;
    const bh = isCompact ? 34 : 38;
    const bx = ix + iw - bw;
    const by = iy + (logoSize - bh) / 2;
    ctx.fillStyle = hexWithAlpha(theme.accent, theme.isDark ? 0.2 : 0.12);
    drawRoundedRectPath(ctx, bx, by, bw, bh, bh / 2);
    ctx.fill();
    ctx.strokeStyle = hexWithAlpha(theme.accent, 0.45);
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = theme.isDark ? theme.textPrimary : theme.accent;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(badgeLabel, bx + bw / 2, by + bh / 2 + 0.5);
    ctx.textAlign = 'left';
  }

  const bodyTop = iy + logoSize + (isVertical ? 40 : isCompact ? 22 : 30);
  const footerReservedH = state.statPills.some((p) => p.label.trim() && p.value.trim()) ? (isCompact ? 82 : 96) : 34;
  const contentBottom = iy + ih - footerReservedH;

  if (!hasContent) {
    drawWireframePreview(
      ctx,
      { x: ix, y: bodyTop, w: iw, h: ih - logoSize - 24 },
      theme,
      state.layoutMode,
      cardRadius
    );
  } else {
    // 4. Layout-Specific Body Composition
    const heroText = state.heroMetric.trim() || '$0';
    const splitSideBySide = !isVertical && state.layoutMode === 'hero-curve' && resolveCurvePoints(state.curveMode, state.curvePreset, state.customSeriesInput).length >= 2;
    const leftColW = splitSideBySide ? Math.round(iw * 0.54) : iw;

    // 4A. Hero Metric + Inline (or wrapped fallback) Delta Pill with exact chart gutter safety
    const heroMaxPx = isVertical ? 96 : isCompact ? 76 : splitSideBySide ? 84 : 92;
    const deltaH = isCompact ? 32 : 36;
    const deltaFontPx = isCompact ? 15 : 17;
    const deltaText = state.heroDelta.trim();
    const deltaPillW = deltaText
      ? measureDeltaBadgeWidth(ctx, deltaText, deltaH, deltaFontPx, theme)
      : 0;
    const fitsHeroMaxPx = fitSingleLineFontSize(
      ctx,
      heroText,
      heroMaxPx,
      44,
      800,
      theme.fontFamily,
      leftColW
    );
    ctx.fillStyle = theme.textPrimary;
    ctx.font = `800 ${fitsHeroMaxPx}px ${theme.fontFamily}`;
    ctx.textBaseline = 'top';
    const heroMetrics = ctx.measureText(heroText);
    const heroY = bodyTop;
    ctx.fillText(heroText, ix, heroY);

    let cursorY = heroY + fitsHeroMaxPx + 14;
    if (deltaText) {
      const inlineDeltaX = ix + heroMetrics.width + 16;
      const canPlaceInline = inlineDeltaX + deltaPillW <= ix + leftColW - 6;
      if (canPlaceInline) {
        drawDeltaBadge(
          ctx,
          inlineDeltaX,
          heroY + Math.max(8, (fitsHeroMaxPx - deltaH) / 2),
          deltaText,
          deltaH,
          deltaFontPx,
          theme
        );
      } else {
        drawDeltaBadge(ctx, ix, cursorY - 4, deltaText, deltaH, deltaFontPx, theme);
        cursorY += deltaH + 8;
      }
    }
    if (state.heroSubtitle.trim()) {
      ctx.fillStyle = theme.textMuted;
      const subPx = isCompact ? 20 : 24;
      ctx.font = `500 ${subPx}px ${theme.fontFamily}`;
      const subLines = wrapTextLines(ctx, state.heroSubtitle.trim(), leftColW, 2);
      for (const line of subLines) {
        ctx.fillText(line, ix, cursorY);
        cursorY += subPx * 1.32;
      }
    }

    if (state.timeWindow.trim()) {
      cursorY += 4;
      ctx.fillStyle = theme.accent;
      ctx.font = `600 ${isCompact ? 15 : 17}px ${theme.monoFontFamily}`;
      ctx.fillText(state.timeWindow.trim(), ix, cursorY);
      cursorY += 28;
    }

    // 4B. Layout Visual: Sparkline vs Revenue Channel Attribution Breakdown vs Launch Highlights
    if (state.layoutMode === 'hero-curve') {
      const chartBox = splitSideBySide
        ? {
            x: ix + leftColW + 28,
            y: bodyTop + 6,
            w: iw - leftColW - 28,
            h: Math.max(140, contentBottom - bodyTop - 16),
          }
        : {
            x: ix,
            y: cursorY + 18,
            w: iw,
            h: Math.max(140, contentBottom - cursorY - 28),
          };

      if (resolveCurvePoints(state.curveMode, state.curvePreset, state.customSeriesInput).length >= 2) {
        ctx.save();
        ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.03)' : 'rgba(9,9,11,0.025)';
        drawRoundedRectPath(ctx, chartBox.x, chartBox.y, chartBox.w, chartBox.h, 20);
        ctx.fill();
        ctx.strokeStyle = hexWithAlpha(theme.textPrimary, 0.08);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();

        drawSparklinePanel(ctx, chartBox, state, theme);
      }
    } else if (state.layoutMode === 'attribution') {
      const normalized = computeNormalizedChannels(state.channels);
      if (normalized.length > 0) {
        const barY = cursorY + (isCompact ? 16 : 24);
        const barH = isCompact ? 26 : 32;
        const gapPx = 4;

        // Stacked proportional horizontal channel bar with rounded outer clipping
        ctx.save();
        drawRoundedRectPath(ctx, ix, barY, iw, barH, barH / 2);
        ctx.clip();
        let segX = ix;
        const totalGap = gapPx * Math.max(0, normalized.length - 1);
        const usableW = Math.max(40, iw - totalGap);
        normalized.forEach((ch, idx) => {
          const sw = idx === normalized.length - 1 ? ix + iw - segX : Math.round(usableW * ch.ratio);
          ctx.fillStyle = ch.color;
          ctx.fillRect(segX, barY, Math.max(2, sw), barH);
          segX += sw + gapPx;
        });
        ctx.restore();

        // Channel breakdown legend grid below the stacked bar
        const legY = barY + barH + (isCompact ? 14 : 20);
        const cols = isVertical ? 1 : Math.min(3, normalized.length);
        const colGap = 14;
        const tileW = (iw - colGap * (cols - 1)) / cols;
        const tileH = isVertical ? 54 : isCompact ? 62 : 74;

        normalized.slice(0, isVertical ? 4 : 6).forEach((ch, idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const tx = ix + col * (tileW + colGap);
          const ty = legY + row * (tileH + 12);
          if (ty + tileH > contentBottom + 10) return;

          ctx.save();
          ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.035)' : 'rgba(9,9,11,0.03)';
          drawRoundedRectPath(ctx, tx, ty, tileW, tileH, 14);
          ctx.fill();
          ctx.strokeStyle = hexWithAlpha(theme.textPrimary, 0.08);
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = ch.color;
          ctx.beginPath();
          ctx.arc(tx + 18, ty + tileH / 2, 6, 0, Math.PI * 2);
          ctx.fill();

          if (isVertical) {
            ctx.fillStyle = theme.textPrimary;
            ctx.font = `600 18px ${theme.fontFamily}`;
            ctx.textBaseline = 'middle';
            ctx.fillText(ch.label, tx + 34, ty + tileH / 2);

            ctx.font = `700 18px ${theme.monoFontFamily}`;
            ctx.textAlign = 'right';
            ctx.fillText(formatChannelValueLabel(ch, state.channelUnit), tx + tileW - 18, ty + tileH / 2);
            ctx.textAlign = 'left';
          } else {
            ctx.fillStyle = theme.textMuted;
            ctx.font = `600 ${isCompact ? 13 : 15}px ${theme.fontFamily}`;
            ctx.textBaseline = 'top';
            ctx.fillText(ch.label, tx + 34, ty + 14);

            ctx.fillStyle = theme.textPrimary;
            ctx.font = `700 ${isCompact ? 18 : 22}px ${theme.monoFontFamily}`;
            ctx.fillText(formatChannelValueLabel(ch, state.channelUnit), tx + 34, ty + (isCompact ? 32 : 36));
          }
          ctx.restore();
        });
      }
    } else if (state.layoutMode === 'launch-update') {
      const bullets = state.launchHighlights.map((b) => b.trim()).filter(Boolean).slice(0, 4);
      const listY = cursorY + (isCompact ? 14 : 22);
      const rowH = isCompact ? 42 : 52;
      bullets.forEach((line, idx) => {
        const ry = listY + idx * (rowH + 10);
        if (ry + rowH > contentBottom + 8) return;

        ctx.save();
        ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.035)' : 'rgba(9,9,11,0.03)';
        drawRoundedRectPath(ctx, ix, ry, iw, rowH, 14);
        ctx.fill();

        ctx.fillStyle = theme.accentSecondary;
        ctx.beginPath();
        ctx.arc(ix + 24, ry + rowH / 2, 11, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = getContrastingOnColor(theme.accentSecondary);
        ctx.font = `800 14px ${theme.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓', ix + 24, ry + rowH / 2 + 0.5);
        ctx.textAlign = 'left';

        ctx.fillStyle = theme.textPrimary;
        ctx.font = `600 ${isCompact ? 17 : 20}px ${theme.fontFamily}`;
        ctx.fillText(line, ix + 48, ry + rowH / 2 + 0.5);
        ctx.restore();
      });
    }

    // 5. Supporting KPI Stat Pills at bottom of inner card (up to 3 pills)
    const activePills = state.statPills.filter((p) => p.label.trim() && p.value.trim()).slice(0, 3);
    if (activePills.length > 0) {
      const pillGap = 14;
      const pillW = (iw - pillGap * (activePills.length - 1)) / activePills.length;
      const pillH = isCompact ? 68 : 78;
      const pillY = iy + ih - pillH;

      activePills.forEach((pill, idx) => {
        const px = ix + idx * (pillW + pillGap);
        ctx.save();
        ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.04)' : 'rgba(9,9,11,0.03)';
        drawRoundedRectPath(ctx, px, pillY, pillW, pillH, 16);
        ctx.fill();
        ctx.strokeStyle = hexWithAlpha(theme.textPrimary, 0.08);
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = theme.textMuted;
        ctx.font = `600 ${isCompact ? 12 : 14}px ${theme.fontFamily}`;
        ctx.textBaseline = 'top';
        ctx.fillText(pill.label.trim().toUpperCase(), px + 18, pillY + 13);

        ctx.fillStyle = theme.textPrimary;
        ctx.font = `800 ${isCompact ? 22 : 26}px ${theme.fontFamily}`;
        const valW = ctx.measureText(pill.value.trim()).width;
        ctx.fillText(pill.value.trim(), px + 18, pillY + (isCompact ? 34 : 38));

        if (pill.delta?.trim() && 18 + valW + 12 < pillW - 54) {
          drawDeltaBadge(
            ctx,
            px + 18 + valW + 10,
            pillY + (isCompact ? 33 : 38),
            pill.delta.trim(),
            isCompact ? 22 : 25,
            isCompact ? 11 : 13,
            theme
          );
        }
        ctx.restore();
      });
    }
  }

  // 6. Optional subtle "Made with DistriDash" outer corner badge (OFF by default)
  if (state.showMadeWithDistriDash) {
    ctx.save();
    ctx.fillStyle = hexWithAlpha(theme.textPrimary, 0.45);
    ctx.font = `500 13px ${theme.fontFamily}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Made with distridash.com/tools', w - outerPadX, h - Math.round(outerPadY * 0.28));
    ctx.restore();
  }
}
