import { buildTrackedCtaUrl, generateQrMatrix, type QrMatrix } from './qrHelper';
import { getFontPairing } from '../presets/themes';
import type {
  BrandKit,
  CarouselDeck,
  PlatformSpec,
  SlideItem,
  TypographyGuardrailReport,
} from '../types/carousel';
import { drawRoundedRect, drawSlideBackground } from './backgrounds';
import { parseHexRgb } from './contrast';
import { countDeckWords } from './parsers';
import { fitStyledTextBlock, type WrappedLine } from './textLayout';

export interface ImageCache {
  get: (dataUrl: string) => HTMLImageElement | undefined;
}

export interface RenderedSlideTelemetry {
  report: TypographyGuardrailReport;
  headlineBox?: { x: number; y: number; w: number; h: number };
  bodyBox?: { x: number; y: number; w: number; h: number };
}

export async function preloadDeckImages(
  slides: SlideItem[],
  brandKit: BrandKit
): Promise<Map<string, HTMLImageElement>> {
  const urls = new Set<string>();
  if (brandKit.avatarDataUrl) urls.add(brandKit.avatarDataUrl);
  for (const s of slides) {
    if (s.imageDataUrl) urls.add(s.imageDataUrl);
  }

  const map = new Map<string, HTMLImageElement>();
  if (typeof Image === 'undefined') return map;

  await Promise.all(
    Array.from(urls).map(async (src) => {
      try {
        const img = new Image();
        img.decoding = 'async';
        img.src = src;
        await img.decode();
        map.set(src, img);
      } catch {
        // Skip broken data URL cleanly without stalling render
      }
    })
  );
  return map;
}

function drawStyledLines(
  ctx: CanvasRenderingContext2D,
  lines: WrappedLine[],
  startX: number,
  startY: number,
  lineHeightPx: number,
  fontSizePx: number,
  fontFamily: string,
  textColor: string,
  accentColor: string,
  emphasisStyle: BrandKit['emphasisStyle'],
  align: 'left' | 'center' = 'left'
): number {
  const accentRgb = parseHexRgb(accentColor) ?? { r: 99, g: 102, b: 241 };
  let curY = startY;

  ctx.textBaseline = 'top';
  for (const line of lines) {
    let curX = align === 'center' ? startX - line.width / 2 : startX;
    for (const span of line.spans) {
      ctx.font = `${span.bold ? 800 : 500} ${fontSizePx}px ${fontFamily}`;
      const w = ctx.measureText(span.text).width;

      if (span.bold && emphasisStyle === 'highlighter-pill') {
        ctx.save();
        ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.22)`;
        drawRoundedRect(ctx, curX - 4, curY - 2, w + 8, fontSizePx * 1.14, 8);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = textColor;
      } else if (span.bold) {
        ctx.fillStyle = accentColor;
      } else {
        ctx.fillStyle = textColor;
      }

      ctx.fillText(span.text, curX, curY);
      curX += w;
    }
    curY += lineHeightPx;
  }
  return curY;
}

function resolveCoverImage(
  slides: SlideItem[],
  slideIndex: number
): { src: string | null; half: 'full' | 'left' | 'right' } {
  const current = slides[slideIndex];
  if (!current) return { src: null, half: 'full' };

  if (current.imageDataUrl) {
    return {
      src: current.imageDataUrl,
      half: current.spanNextSlide ? 'left' : 'full',
    };
  }

  const prev = slideIndex > 0 ? slides[slideIndex - 1] : undefined;
  if (prev?.spanNextSlide && prev.imageDataUrl) {
    return { src: prev.imageDataUrl, half: 'right' };
  }

  return { src: null, half: 'full' };
}

function drawSafeZoneAndPlatformOverlay(
  ctx: CanvasRenderingContext2D,
  spec: PlatformSpec,
  isFirstVisibleSlide: boolean,
  showMockUi: boolean
): void {
  const { width: w, height: h, safeZone } = spec;
  ctx.save();

  // Translucent warning bands for UI occlusion zones
  ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
  ctx.fillRect(0, 0, w, safeZone.top);
  ctx.fillRect(0, h - safeZone.bottom, w, safeZone.bottom);
  ctx.fillRect(0, safeZone.top, safeZone.left, h - safeZone.top - safeZone.bottom);
  ctx.fillRect(
    w - safeZone.right,
    safeZone.top,
    safeZone.right,
    h - safeZone.top - safeZone.bottom
  );

  // Inner Safe Zone frame
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.9)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.strokeRect(
    safeZone.left,
    safeZone.top,
    w - safeZone.left - safeZone.right,
    h - safeZone.top - safeZone.bottom
  );

  // IG 3:4 profile grid crop warning (34px/side on 4:5, 135px/side on 1:1)
  if (safeZone.gridCropSidePx && safeZone.gridCropSidePx > 0 && isFirstVisibleSlide) {
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.95)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(safeZone.gridCropSidePx, 0);
    ctx.lineTo(safeZone.gridCropSidePx, h);
    ctx.moveTo(w - safeZone.gridCropSidePx, 0);
    ctx.lineTo(w - safeZone.gridCropSidePx, h);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.92)';
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `IG 3:4 Profile Crop (-${safeZone.gridCropSidePx}px/side)`,
      safeZone.gridCropSidePx + 12,
      16
    );
  }

  // Mock platform chrome simulation
  if (showMockUi) {
    ctx.setLineDash([]);
    if (spec.id === 'linkedin-4x5' || spec.id === 'universal-1x1') {
      // LinkedIn document bottom bar pill (page dots & fullscreen icons)
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(0, h - 68, w, 68);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('LinkedIn PDF Bar · Keep text above', 32, h - 34);
    } else if (spec.id.startsWith('instagram')) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
      ctx.fillRect(0, 0, w, 92);
      ctx.fillRect(0, h - 96, w, 96);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('IG Story / Feed Top Chrome (100px)', 32, 46);
      ctx.fillText('IG Likes / Caption / Progress Overlay', 32, h - 48);
    } else if (spec.id === 'x-grid-2x1') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      drawRoundedRect(ctx, w / 2 - 190, 14, 380, 32, 16);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.font = '700 16px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('X 2:1 Tile Safe Area (Centered Copy)', w / 2, 30);
    }
  }

  ctx.restore();
}

function drawQrMatrix(
  ctx: CanvasRenderingContext2D,
  matrix: QrMatrix,
  x: number,
  y: number,
  sizePx: number
): void {
  const pad = 16;
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, x, y, sizePx, sizePx, 18);
  ctx.fill();

  const innerSize = sizePx - pad * 2;
  const cellSize = innerSize / matrix.size;
  ctx.fillStyle = '#0F172A';
  for (let row = 0; row < matrix.size; row++) {
    for (let col = 0; col < matrix.size; col++) {
      if (matrix.modules[row * matrix.size + col]) {
        ctx.fillRect(
          x + pad + col * cellSize,
          y + pad + row * cellSize,
          Math.ceil(cellSize),
          Math.ceil(cellSize)
        );
      }
    }
  }
  ctx.restore();
}

export async function renderSlideToCanvas(
  ctx: CanvasRenderingContext2D,
  params: {
    deck: CarouselDeck;
    slideIndex: number;
    brandKit: BrandKit;
    spec: PlatformSpec;
    images: Map<string, HTMLImageElement>;
    includeSafeZones?: boolean;
    precomputedQr?: QrMatrix | null;
  }
): Promise<RenderedSlideTelemetry> {
  const { deck, slideIndex, brandKit, spec, images, includeSafeZones = true, precomputedQr } = params;
  const slide = deck.slides[slideIndex] ?? deck.slides[0]!;
  const visibleSlides = deck.slides.filter((s) => !s.hidden);
  const visibleIndex = Math.max(0, visibleSlides.findIndex((s) => s.id === slide.id));
  const totalVisible = Math.max(1, visibleSlides.length);

  const w = spec.width;
  const h = spec.height;
  const isCompactLandscape = spec.height <= 680;
  const padL = spec.safeZone.left + 20;
  const padR = spec.safeZone.right + 20;
  const padT = spec.safeZone.top + (isCompactLandscape ? 10 : 20);
  const padB = spec.safeZone.bottom + (isCompactLandscape ? 12 : 24);
  const contentW = w - padL - padR;

  const pairing = getFontPairing(brandKit.fontPairingId);
  const headingFont = brandKit.customHeadingFont?.name
    ? `"${brandKit.customHeadingFont.name}", ${pairing.headingFont}`
    : pairing.headingFont;
  const bodyFont = brandKit.customBodyFont?.name
    ? `"${brandKit.customBodyFont.name}", ${pairing.bodyFont}`
    : pairing.bodyFont;

  const measureWithFont =
    (fontFamily: string) =>
    (text: string, sizePx: number, bold: boolean): number => {
      ctx.font = `${bold ? 800 : 500} ${sizePx}px ${fontFamily}`;
      return ctx.measureText(text).width;
    };

  drawSlideBackground(ctx, w, h, {
    backgroundColor: brandKit.backgroundColor,
    surfaceColor: brandKit.surfaceColor,
    accentColor: brandKit.accentColor,
    texture: brandKit.texture,
    textColor: brandKit.textColor,
  });

  const textRgb = parseHexRgb(brandKit.textColor) ?? { r: 248, g: 250, b: 252 };
  const accentRgb = parseHexRgb(brandKit.accentColor) ?? { r: 56, g: 189, b: 248 };
  const mutedText = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.68)`;

  // Top Header Row (Author mini-chip or Eyebrow)
  let topContentY = padT;
  const showHeaderBrand =
    brandKit.showAuthorHeader && !isCompactLandscape && slide.archetype !== 'cta-qr';

  if (showHeaderBrand) {
    const avatarSize = 48;
    const avatarImg = brandKit.avatarDataUrl ? images.get(brandKit.avatarDataUrl) : undefined;
    if (avatarImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(padL + avatarSize / 2, padT + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avatarImg, padL, padT, avatarSize, avatarSize);
      ctx.restore();
    } else {
      ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.18)`;
      ctx.beginPath();
      ctx.arc(padL + avatarSize / 2, padT + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = brandKit.accentColor;
      ctx.font = `800 20px ${headingFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        (brandKit.displayName || 'A').trim().charAt(0).toUpperCase(),
        padL + avatarSize / 2,
        padT + avatarSize / 2 + 1
      );
      ctx.textAlign = 'left';
    }

    const nameX = padL + avatarSize + 14;
    ctx.fillStyle = brandKit.textColor;
    ctx.font = `700 20px ${bodyFont}`;
    ctx.textBaseline = 'top';
    ctx.fillText(brandKit.displayName || 'Creator', nameX, padT + 4);
    ctx.fillStyle = mutedText;
    ctx.font = `500 17px ${bodyFont}`;
    ctx.fillText(brandKit.handle || brandKit.website || '', nameX, padT + 27);
    topContentY += avatarSize + 32;
  }

  // Footer reservation
  const footerH = isCompactLandscape ? 36 : 58;
  const contentBottomY = h - padB - footerH;
  const availH = Math.max(200, contentBottomY - topContentY);

  let resolvedHeadingPx = isCompactLandscape ? 52 : 60;
  let resolvedBodyPx = isCompactLandscape ? 26 : 32;
  let headlineBox: RenderedSlideTelemetry['headlineBox'];
  let bodyBox: RenderedSlideTelemetry['bodyBox'];

  const drawEyebrowPill = (y: number, label: string): number => {
    if (!label.trim()) return y;
    ctx.font = `700 18px ${bodyFont}`;
    const tw = ctx.measureText(label.toUpperCase()).width;
    const pillW = Math.min(contentW, tw + 28);
    ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.15)`;
    drawRoundedRect(ctx, padL, y, pillW, 34, 17);
    ctx.fill();
    ctx.fillStyle = brandKit.accentColor;
    ctx.textBaseline = 'middle';
    ctx.fillText(label.toUpperCase(), padL + 14, y + 18);
    return y + 48;
  };

  const minFloorHeading = 36;
  const minFloorBody = 24;
  const bodyMinSearch = deck.autoFitText ? 18 : 26;
  const headMinSearch = deck.autoFitText ? 30 : 40;

  // Render Archetype Body
  if (slide.archetype === 'cover-hook') {
    const startHeadPx = isCompactLandscape ? 56 : 78;
    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: startHeadPx,
      minFontPx: headMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.56,
      lineHeightRatio: 1.15,
      measure: measureWithFont(headingFont),
    });
    const bodyFit = fitStyledTextBlock({
      text: slide.body,
      startFontPx: isCompactLandscape ? 26 : 34,
      minFontPx: bodyMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.28,
      lineHeightRatio: 1.38,
      measure: measureWithFont(bodyFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;
    resolvedBodyPx = bodyFit.fontSizePx;

    const pillH = slide.eyebrow.trim() ? 48 : 0;
    const blockTotalH =
      pillH +
      headFit.lines.length * headFit.lineHeightPx +
      24 +
      bodyFit.lines.length * bodyFit.lineHeightPx;
    let y = topContentY + Math.max(0, (availH - blockTotalH) * 0.44);

    if (pillH > 0) y = drawEyebrowPill(y, slide.eyebrow);
    headlineBox = {
      x: padL,
      y,
      w: contentW,
      h: headFit.lines.length * headFit.lineHeightPx,
    };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    y += 24;
    bodyBox = { x: padL, y, w: contentW, h: bodyFit.lines.length * bodyFit.lineHeightPx };
    drawStyledLines(
      ctx,
      bodyFit.lines,
      padL,
      y,
      bodyFit.lineHeightPx,
      bodyFit.fontSizePx,
      bodyFont,
      mutedText,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
  } else if (slide.archetype === 'big-stat') {
    const statPx = isCompactLandscape ? 92 : 138;
    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 42 : 54,
      minFontPx: headMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.26,
      lineHeightRatio: 1.2,
      measure: measureWithFont(headingFont),
    });
    const bodyFit = fitStyledTextBlock({
      text: slide.body,
      startFontPx: isCompactLandscape ? 25 : 32,
      minFontPx: bodyMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.28,
      lineHeightRatio: 1.38,
      measure: measureWithFont(bodyFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;
    resolvedBodyPx = bodyFit.fontSizePx;

    let y = topContentY + (isCompactLandscape ? 4 : 18);
    y = drawEyebrowPill(y, slide.eyebrow || 'KEY METRIC');
    ctx.fillStyle = brandKit.accentColor;
    ctx.font = `800 ${statPx}px ${headingFont}`;
    ctx.textBaseline = 'top';
    ctx.fillText(slide.statValue || '21.8%', padL, y);
    y += statPx + 12;

    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    y += 18;
    bodyBox = { x: padL, y, w: contentW, h: bodyFit.lines.length * bodyFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      bodyFit.lines,
      padL,
      y,
      bodyFit.lineHeightPx,
      bodyFit.fontSizePx,
      bodyFont,
      mutedText,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    if (slide.statAttribution.trim() && !isCompactLandscape) {
      ctx.fillStyle = mutedText;
      ctx.font = `500 20px ${bodyFont}`;
      ctx.fillText(slide.statAttribution, padL, Math.min(contentBottomY - 28, y + 26));
    }
  } else if (slide.archetype === 'myth-vs-fact') {
    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 38 : 50,
      minFontPx: headMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.24,
      lineHeightRatio: 1.2,
      measure: measureWithFont(headingFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;

    let y = drawEyebrowPill(topContentY, slide.eyebrow);
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    y += 22;

    const remH = Math.max(160, contentBottomY - y);
    const gap = 20;
    const isSideBySide = isCompactLandscape || spec.ratioLabel === '1:1';
    const cardW = isSideBySide ? (contentW - gap) / 2 : contentW;
    const cardH = isSideBySide ? remH : (remH - gap) / 2;

    const mythFit = fitStyledTextBlock({
      text: slide.mythText,
      startFontPx: isCompactLandscape ? 24 : 30,
      minFontPx: bodyMinSearch,
      maxWidth: cardW - 56,
      maxHeight: cardH - 72,
      lineHeightRatio: 1.35,
      measure: measureWithFont(bodyFont),
    });
    const factFit = fitStyledTextBlock({
      text: slide.factText,
      startFontPx: isCompactLandscape ? 24 : 30,
      minFontPx: bodyMinSearch,
      maxWidth: cardW - 56,
      maxHeight: cardH - 72,
      lineHeightRatio: 1.35,
      measure: measureWithFont(bodyFont),
    });
    resolvedBodyPx = Math.min(mythFit.fontSizePx, factFit.fontSizePx);

    const drawCompareCard = (
      cx: number,
      cy: number,
      title: string,
      badgeRgb: string,
      fit: ReturnType<typeof fitStyledTextBlock>
    ) => {
      ctx.fillStyle = brandKit.surfaceColor;
      drawRoundedRect(ctx, cx, cy, cardW, cardH, 24);
      ctx.fill();
      ctx.strokeStyle = badgeRgb;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = badgeRgb;
      ctx.font = `700 20px ${bodyFont}`;
      ctx.textBaseline = 'top';
      ctx.fillText(title.toUpperCase(), cx + 28, cy + 24);

      drawStyledLines(
        ctx,
        fit.lines,
        cx + 28,
        cy + 62,
        fit.lineHeightPx,
        fit.fontSizePx,
        bodyFont,
        brandKit.textColor,
        brandKit.accentColor,
        brandKit.emphasisStyle
      );
    };

    drawCompareCard(padL, y, `✕ ${slide.mythLabel}`, '#F87171', mythFit);
    drawCompareCard(
      isSideBySide ? padL + cardW + gap : padL,
      isSideBySide ? y : y + cardH + gap,
      `✓ ${slide.factLabel}`,
      '#34D399',
      factFit
    );
    bodyBox = { x: padL, y, w: contentW, h: remH };
  } else if (slide.archetype === 'quote-callout') {
    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 40 : 54,
      minFontPx: headMinSearch,
      maxWidth: contentW - 88,
      maxHeight: availH * 0.48,
      lineHeightRatio: 1.25,
      measure: measureWithFont(headingFont),
    });
    const bodyFit = fitStyledTextBlock({
      text: slide.body,
      startFontPx: isCompactLandscape ? 24 : 30,
      minFontPx: bodyMinSearch,
      maxWidth: contentW - 88,
      maxHeight: availH * 0.24,
      lineHeightRatio: 1.38,
      measure: measureWithFont(bodyFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;
    resolvedBodyPx = bodyFit.fontSizePx;

    const cardH = Math.min(availH, Math.max(300, availH * 0.84));
    const cardY = topContentY + (availH - cardH) / 2;

    ctx.fillStyle = brandKit.surfaceColor;
    drawRoundedRect(ctx, padL, cardY, contentW, cardH, 28);
    ctx.fill();
    ctx.fillStyle = brandKit.accentColor;
    drawRoundedRect(ctx, padL + 24, cardY + 34, 8, cardH - 68, 4);
    ctx.fill();

    let innerY = cardY + 42;
    ctx.fillStyle = brandKit.accentColor;
    ctx.font = `800 58px ${headingFont}`;
    ctx.fillText('“', padL + 56, innerY - 12);
    innerY += 46;

    headlineBox = { x: padL + 56, y: innerY, w: contentW - 88, h: headFit.lines.length * headFit.lineHeightPx };
    innerY = drawStyledLines(
      ctx,
      headFit.lines,
      padL + 56,
      innerY,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    innerY += 20;
    bodyBox = { x: padL + 56, y: innerY, w: contentW - 88, h: bodyFit.lines.length * bodyFit.lineHeightPx };
    drawStyledLines(
      ctx,
      bodyFit.lines,
      padL + 56,
      innerY,
      bodyFit.lineHeightPx,
      bodyFit.fontSizePx,
      bodyFont,
      mutedText,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );

    if (slide.quoteAuthor.trim()) {
      ctx.fillStyle = brandKit.accentColor;
      ctx.font = `700 22px ${bodyFont}`;
      ctx.fillText(`— ${slide.quoteAuthor}`, padL + 56, cardY + cardH - 58);
    }
  } else if (slide.archetype === 'checklist') {
    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 38 : 54,
      minFontPx: headMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.22,
      lineHeightRatio: 1.2,
      measure: measureWithFont(headingFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;

    let y = drawEyebrowPill(topContentY, slide.eyebrow || 'CHECKLIST');
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    y += 24;

    const items = slide.checklistItems.slice(0, 5);
    const remH = Math.max(180, contentBottomY - y);
    const rowGap = 14;
    const rowH = Math.min(118, (remH - rowGap * Math.max(0, items.length - 1)) / Math.max(1, items.length));
    let minItemFont = 30;

    items.forEach((item, idx) => {
      const ry = y + idx * (rowH + rowGap);
      ctx.fillStyle = brandKit.surfaceColor;
      drawRoundedRect(ctx, padL, ry, contentW, rowH, 18);
      ctx.fill();

      const badgeSize = 36;
      const badgeY = ry + rowH / 2;
      ctx.fillStyle = brandKit.accentColor;
      ctx.beginPath();
      ctx.arc(padL + 36, badgeY, badgeSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = brandKit.backgroundColor;
      ctx.font = `800 20px ${bodyFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✓', padL + 36, badgeY + 1);
      ctx.textAlign = 'left';

      const itemFit = fitStyledTextBlock({
        text: item,
        startFontPx: isCompactLandscape ? 24 : 29,
        minFontPx: bodyMinSearch,
        maxWidth: contentW - 102,
        maxHeight: rowH - 20,
        lineHeightRatio: 1.25,
        measure: measureWithFont(bodyFont),
      });
      minItemFont = Math.min(minItemFont, itemFit.fontSizePx);
      const itemH = itemFit.lines.length * itemFit.lineHeightPx;
      drawStyledLines(
        ctx,
        itemFit.lines,
        padL + 74,
        ry + Math.max(10, (rowH - itemH) / 2),
        itemFit.lineHeightPx,
        itemFit.fontSizePx,
        bodyFont,
        brandKit.textColor,
        brandKit.accentColor,
        brandKit.emphasisStyle
      );
    });
    resolvedBodyPx = minItemFont;
    bodyBox = { x: padL, y, w: contentW, h: remH };
  } else if (slide.archetype === 'image-showcase') {
    const cover = resolveCoverImage(deck.slides, slideIndex);
    const img = cover.src ? images.get(cover.src) : undefined;
    const isPanoramicSlice = cover.half === 'left' || cover.half === 'right';

    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 36 : 48,
      minFontPx: headMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.2,
      lineHeightRatio: 1.2,
      measure: measureWithFont(headingFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;

    let y = drawEyebrowPill(topContentY, slide.eyebrow || (isPanoramicSlice ? 'PANORAMIC SHOWCASE' : 'PRODUCT PROOF'));
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    y += 20;

    const frameX = cover.half === 'right' ? 0 : padL;
    const frameW =
      cover.half === 'left'
        ? w - padL
        : cover.half === 'right'
          ? w - padR
          : contentW;
    const captionH = slide.imageCaption.trim() ? 40 : 0;
    const frameH = Math.max(180, contentBottomY - y - captionH - 12);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = brandKit.surfaceColor;
    drawRoundedRect(ctx, frameX, y, frameW, frameH, isPanoramicSlice ? 12 : 24);
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, frameX, y, frameW, frameH, isPanoramicSlice ? 12 : 24);
    ctx.clip();

    if (img) {
      if (cover.half === 'left') {
        const halfImgW = img.naturalWidth / 2;
        const scale = Math.min(frameW / halfImgW, frameH / img.naturalHeight);
        const dw = halfImgW * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(
          img,
          0,
          0,
          halfImgW,
          img.naturalHeight,
          frameX + frameW - dw,
          y + (frameH - dh) / 2,
          dw,
          dh
        );
      } else if (cover.half === 'right') {
        const halfImgW = img.naturalWidth / 2;
        const scale = Math.min(frameW / halfImgW, frameH / img.naturalHeight);
        const dw = halfImgW * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(
          img,
          halfImgW,
          0,
          halfImgW,
          img.naturalHeight,
          0,
          y + (frameH - dh) / 2,
          dw,
          dh
        );
      } else {
        const scale = Math.min(frameW / img.naturalWidth, frameH / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, frameX + (frameW - dw) / 2, y + (frameH - dh) / 2, dw, dh);
      }
    } else {
      ctx.fillStyle = mutedText;
      ctx.font = `600 26px ${bodyFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Upload or paste a screenshot in Right Panel', frameX + frameW / 2, y + frameH / 2);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    if (slide.imageCaption.trim()) {
      ctx.fillStyle = mutedText;
      ctx.font = `500 24px ${bodyFont}`;
      ctx.textBaseline = 'top';
      ctx.fillText(slide.imageCaption, padL, y + frameH + 14);
      resolvedBodyPx = 24;
    }
    bodyBox = { x: padL, y: y + frameH, w: contentW, h: captionH };
  } else if (slide.archetype === 'cta-qr') {
    const trackedUrl = buildTrackedCtaUrl(
      slide.ctaUrl,
      deck.platformId,
      deck.title,
      slide.trackWithDistriDash
    );
    const qrMatrix = slide.ctaShowQr
      ? precomputedQr !== undefined
        ? precomputedQr
        : await generateQrMatrix(trackedUrl)
      : null;

    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 42 : 62,
      minFontPx: headMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.34,
      lineHeightRatio: 1.18,
      measure: measureWithFont(headingFont),
    });
    const bodyFit = fitStyledTextBlock({
      text: slide.body,
      startFontPx: isCompactLandscape ? 24 : 30,
      minFontPx: bodyMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.22,
      lineHeightRatio: 1.35,
      measure: measureWithFont(bodyFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;
    resolvedBodyPx = bodyFit.fontSizePx;

    let y = topContentY + (isCompactLandscape ? 4 : 18);
    y = drawEyebrowPill(y, slide.eyebrow || 'NEXT STEP');
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    y += 16;
    bodyBox = { x: padL, y, w: contentW, h: bodyFit.lines.length * bodyFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      bodyFit.lines,
      padL,
      y,
      bodyFit.lineHeightPx,
      bodyFit.fontSizePx,
      bodyFont,
      mutedText,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    y += 28;

    const cardH = Math.max(180, contentBottomY - y);
    ctx.fillStyle = brandKit.surfaceColor;
    drawRoundedRect(ctx, padL, y, contentW, cardH, 28);
    ctx.fill();
    ctx.strokeStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.32)`;
    ctx.lineWidth = 2;
    ctx.stroke();

    const qrSize = qrMatrix ? Math.min(200, cardH - 40) : 0;
    const textColW = qrMatrix ? contentW - qrSize - 80 : contentW - 64;

    // Author block + CTA pill button + clean URL
    const avatarSize = 56;
    const avatarImg = brandKit.avatarDataUrl ? images.get(brandKit.avatarDataUrl) : undefined;
    const ax = padL + 32;
    const ay = y + 32;
    if (avatarImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ax + avatarSize / 2, ay + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avatarImg, ax, ay, avatarSize, avatarSize);
      ctx.restore();
    } else {
      ctx.fillStyle = brandKit.accentColor;
      ctx.beginPath();
      ctx.arc(ax + avatarSize / 2, ay + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = brandKit.backgroundColor;
      ctx.font = `800 22px ${headingFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        (brandKit.displayName || 'A').trim().charAt(0).toUpperCase(),
        ax + avatarSize / 2,
        ay + avatarSize / 2 + 1
      );
      ctx.textAlign = 'left';
    }

    ctx.fillStyle = brandKit.textColor;
    ctx.font = `700 24px ${bodyFont}`;
    ctx.textBaseline = 'top';
    ctx.fillText(brandKit.displayName || 'Creator', ax + avatarSize + 16, ay + 2);
    ctx.fillStyle = mutedText;
    ctx.font = `500 20px ${bodyFont}`;
    ctx.fillText(
      [brandKit.handle, brandKit.website].filter(Boolean).join(' · '),
      ax + avatarSize + 16,
      ay + 32
    );

    // CTA Pill Button
    const btnY = Math.min(y + cardH - 110, ay + avatarSize + 28);
    ctx.font = `700 22px ${bodyFont}`;
    const btnW = Math.min(textColW, ctx.measureText(slide.ctaButtonText).width + 44);
    ctx.fillStyle = brandKit.accentColor;
    drawRoundedRect(ctx, ax, btnY, btnW, 54, 14);
    ctx.fill();
    ctx.fillStyle = brandKit.backgroundColor;
    ctx.textBaseline = 'middle';
    ctx.fillText(slide.ctaButtonText, ax + 22, btnY + 28);

    ctx.fillStyle = mutedText;
    ctx.font = `500 18px ${bodyFont}`;
    ctx.textBaseline = 'top';
    const displayUrl = trackedUrl.replace(/^https?:\/\//i, '').slice(0, 48);
    ctx.fillText(displayUrl, ax, btnY + 66);

    if (qrMatrix && qrSize > 80) {
      drawQrMatrix(
        ctx,
        qrMatrix,
        padL + contentW - qrSize - 28,
        y + (cardH - qrSize) / 2,
        qrSize
      );
    }
  } else {
    // Classic Point (Big Number + Body)
    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 42 : 58,
      minFontPx: headMinSearch,
      maxWidth: contentW,
      maxHeight: availH * 0.36,
      lineHeightRatio: 1.2,
      measure: measureWithFont(headingFont),
    });
    const bodyFit = fitStyledTextBlock({
      text: slide.body,
      startFontPx: isCompactLandscape ? 25 : 34,
      minFontPx: bodyMinSearch,
      maxWidth: contentW - 48,
      maxHeight: availH * 0.42,
      lineHeightRatio: 1.4,
      measure: measureWithFont(bodyFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;
    resolvedBodyPx = bodyFit.fontSizePx;

    let y = topContentY;
    if (slide.indexLabel.trim() && !isCompactLandscape) {
      ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.25)`;
      ctx.font = `800 96px ${headingFont}`;
      ctx.textBaseline = 'top';
      ctx.fillText(slide.indexLabel, padL, y - 10);
      y += 88;
    }

    y = drawEyebrowPill(y, slide.eyebrow);
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
    y += 28;

    const cardH = Math.min(
      contentBottomY - y,
      bodyFit.lines.length * bodyFit.lineHeightPx + 56
    );
    ctx.fillStyle = brandKit.surfaceColor;
    drawRoundedRect(ctx, padL, y, contentW, Math.max(120, cardH), 24);
    ctx.fill();

    bodyBox = {
      x: padL + 28,
      y: y + 28,
      w: contentW - 56,
      h: bodyFit.lines.length * bodyFit.lineHeightPx,
    };
    drawStyledLines(
      ctx,
      bodyFit.lines,
      padL + 28,
      y + 28,
      bodyFit.lineHeightPx,
      bodyFit.fontSizePx,
      bodyFont,
      brandKit.textColor,
      brandKit.accentColor,
      brandKit.emphasisStyle
    );
  }

  // Continuous Progress Bar + Slide Counter + Swipe Cue
  const footerY = h - padB - (isCompactLandscape ? 22 : 34);
  if (deck.showProgressBar && totalVisible > 1) {
    const barW = Math.min(260, contentW * 0.35);
    const barY = footerY + 12;
    ctx.fillStyle = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.16)`;
    drawRoundedRect(ctx, padL, barY, barW, 6, 3);
    ctx.fill();

    const fillRatio = (visibleIndex + 1) / totalVisible;
    ctx.fillStyle = brandKit.accentColor;
    drawRoundedRect(ctx, padL, barY, Math.max(12, barW * fillRatio), 6, 3);
    ctx.fill();

    ctx.fillStyle = mutedText;
    ctx.font = `600 17px ${bodyFont}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `${String(visibleIndex + 1).padStart(2, '0')} / ${String(totalVisible).padStart(2, '0')}`,
      padL + barW + 14,
      barY + 3
    );
  } else if (brandKit.showAuthorFooter && !isCompactLandscape) {
    ctx.fillStyle = mutedText;
    ctx.font = `500 18px ${bodyFont}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(brandKit.website || brandKit.handle, padL, footerY + 14);
  }

  if (deck.showSwipeCue && visibleIndex < totalVisible - 1) {
    const cueLabel = 'Swipe →';
    ctx.font = `700 18px ${bodyFont}`;
    const cueW = ctx.measureText(cueLabel).width + 26;
    const cueX = w - padR - cueW;
    ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.16)`;
    drawRoundedRect(ctx, cueX, footerY - 3, cueW, 34, 17);
    ctx.fill();
    ctx.fillStyle = brandKit.accentColor;
    ctx.textBaseline = 'middle';
    ctx.fillText(cueLabel, cueX + 13, footerY + 15);
  } else if (brandKit.showAuthorFooter && !isCompactLandscape) {
    ctx.fillStyle = mutedText;
    ctx.font = `500 18px ${bodyFont}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(brandKit.handle || brandKit.website, w - padR, footerY + 14);
    ctx.textAlign = 'left';
  }

  // Optional live Safe Zone & Mock Platform Chrome overlays (never baked into downloads unless toggled off explicitly; caller passes includeSafeZones: false on export!)
  if (includeSafeZones && deck.showSafeZones) {
    drawSafeZoneAndPlatformOverlay(
      ctx,
      spec,
      visibleIndex === 0,
      deck.showMockPlatformUi
    );
  }

  // Compute slide typography & word count guardrails
  const wordCount = countDeckWords(slide);
  const coverWordCount =
    slide.archetype === 'cover-hook'
      ? slide.headline.replace(/\*\*/g, '').trim().split(/\s+/).filter(Boolean).length
      : 0;
  const warnings: string[] = [];
  if (slide.archetype === 'cover-hook' && coverWordCount > 8) {
    warnings.push(`Cover headline is ${coverWordCount} words (target <= 8 words)`);
  }
  if (wordCount > 60) {
    warnings.push(`Slide copy has ${wordCount} words (recommended 30–50, max 60)`);
  }
  if (resolvedHeadingPx < minFloorHeading) {
    warnings.push(`Headline shrank to ${resolvedHeadingPx}px (< ${minFloorHeading}px LinkedIn floor)`);
  }
  if (resolvedBodyPx < minFloorBody) {
    warnings.push(`Body copy shrank to ${resolvedBodyPx}px (< ${minFloorBody}px mobile floor)`);
  }

  return {
    report: {
      wordCount,
      coverWordCount,
      resolvedHeadingPx,
      resolvedBodyPx,
      warnings,
    },
    headlineBox,
    bodyBox,
  };
}
