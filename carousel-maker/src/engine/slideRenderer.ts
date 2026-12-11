/**
 * @module engine/slideRenderer
 *
 * Unified Canvas 2D slide composition engine shared by live preview stages and
 * high-DPI PDF / native-resolution ZIP batch exporters.
 *
 * Role in app pipeline:
 * - Single visual renderer converting a `(CarouselDeck, slideIndex, BrandKit, PlatformSpec)`
 *   tuple into pixels on a `CanvasRenderingContext2D`, returning `RenderedSlideTelemetry`
 *   (word/font-size guardrail metrics plus `headlineBox`/`bodyBox` hit regions for click-to-edit).
 *
 * Inputs / Outputs:
 * - Inputs: pre-scaled `CanvasRenderingContext2D`, deck/brand/platform specs, pre-decoded
 *   `Map<string, HTMLImageElement>` (`preloadDeckImages`), optional `includeSafeZones`,
 *   and optional `precomputedQr` matrix.
 * - Outputs: `Promise<RenderedSlideTelemetry>` containing `TypographyGuardrailReport` and
 *   logical pixel bounding boxes.
 *
 * Critical invariants & gotchas:
 * - Coordinate space: Caller must already configure `ctx.setTransform(dpr, ...)` so drawing
 *   coordinates operate strictly in logical slide pixels `[0, spec.width] × [0, spec.height]`.
 * - Compact landscape mode: `spec.height <= 680` (e.g. `x-grid-2x1` 1200×600) tightens margins,
 *   lowers starting font sizes, suppresses author header/footer chrome, and lays out
 *   `myth-vs-fact` cards side-by-side (`isSideBySide` also activates for `1:1` square slides).
 * - Visible slide indexing: Progress indicators (`visibleIndex / totalVisible`) skip `hidden`
 *   slides so exported decks always show contiguous page counters.
 * - Panoramic split screenshots: `resolveCoverImage` pairs slide `i` (`spanNextSlide: true`)
 *   with slide `i + 1`, clipping the left half flush to the right canvas edge and the right
 *   half flush to `x = 0` for seamless swipe continuity.
 * - QR pixel snapping: `drawQrMatrix` rounds cumulative module edges (`Math.round(...)`) so
 *   adjacent dark QR squares never exhibit subpixel anti-aliased hairline gaps.
 */

import { getFontPairing } from '../presets/themes';
import { resolveEffectiveTemplate } from '../templates/registry';
import type { CarouselTemplate } from '../templates/types';
import type {
  BrandKit,
  CarouselDeck,
  PlatformSpec,
  SlideItem,
  TypographyGuardrailReport,
} from '../types/carousel';
import { drawRoundedRect, drawSlideBackground } from './backgrounds';
import { parseHexRgb, relativeLuminance } from './contrast';
import { countDeckWords } from './parsers';
import {
  buildTrackedCtaUrl,
  formatDisplayCtaUrl,
  generateQrMatrix,
  type QrMatrix,
} from './qrHelper';
import { fitStyledTextBlock, type WrappedLine } from './textLayout';

/**
 * Layout telemetry returned by `renderSlideToCanvas` in logical canvas pixels (`px`).
 */
export interface RenderedSlideTelemetry {
  /** Word-count and resolved font-size guardrail metrics + warnings. */
  report: TypographyGuardrailReport;
  /** Logical bounding box (`px`) of the rendered headline block for click-to-focus hit-testing. */
  headlineBox?: { x: number; y: number; w: number; h: number };
  /** Logical bounding box (`px`) of the rendered body/content block for click-to-focus hit-testing. */
  bodyBox?: { x: number; y: number; w: number; h: number };
}

/**
 * Pre-decodes all unique avatar and slide screenshot data URLs into `HTMLImageElement`s
 * keyed by original URL so synchronous `ctx.drawImage` calls never stall mid-render.
 */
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
  // Guard for headless Node/Vitest environments lacking global `Image`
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
        // Ignore unreadable image URI
      }
    })
  );
  return map;
}

/**
 * Selects high-contrast foreground text ink (`#09090B` dark vs `#FFFFFF` white) over a
 * solid accent fill using relative luminance threshold `0.42`.
 */
function getContrastingOnColor(bgHex: string): string {
  return relativeLuminance(bgHex) > 0.42 ? '#09090B' : '#FFFFFF';
}

/**
 * Draws a template-styled surface card container (`elevated-shadow`, `outlined`, `glass`, or `flat`)
 * with rounded corners (`tpl.chrome.cardRadius`) and optional semantic border override.
 */
function drawTemplateCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tpl: CarouselTemplate,
  overrideBorderColor?: string
): void {
  const { cardRadius, cardStyle, cardBorderWidth } = tpl.chrome;
  const { surface, border, background } = tpl.palette;
  const isLightTheme = relativeLuminance(background) > 0.4;

  // Fill card body inside `save()`/`restore()` so `shadow*` properties don't leak to border or text draws
  ctx.save();
  if (cardStyle === 'elevated-shadow') {
    ctx.shadowColor = isLightTheme ? 'rgba(15, 23, 42, 0.08)' : 'rgba(0, 0, 0, 0.36)';
    ctx.shadowBlur = isLightTheme ? 28 : 34;
    ctx.shadowOffsetY = 10;
  }

  ctx.fillStyle = surface;
  drawRoundedRect(ctx, x, y, w, h, cardRadius);
  ctx.fill();
  ctx.restore();

  // Stroke border for all card styles except `'flat'` (unless an explicit semantic border like myth/fact is requested)
  if (cardStyle !== 'flat' || overrideBorderColor) {
    ctx.save();
    ctx.strokeStyle = overrideBorderColor ?? border;
    ctx.lineWidth = overrideBorderColor ? Math.max(1.5, cardBorderWidth) : cardBorderWidth;
    drawRoundedRect(ctx, x, y, w, h, cardRadius);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Renders pre-wrapped `WrappedLine[]` top-aligned starting at `(startX, startY)`,
 * painting bold spans with either a translucent `highlighter-pill` backdrop or `accentColor` ink.
 * Returns the bottom `y` coordinate after the final line.
 */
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
  uppercase = false
): number {
  const accentRgb = parseHexRgb(accentColor) ?? { r: 79, g: 70, b: 229 };
  let curY = startY;

  ctx.textBaseline = 'top';
  for (const line of lines) {
    let curX = startX;
    for (const span of line.spans) {
      const txt = uppercase ? span.text.toUpperCase() : span.text;
      ctx.font = `${span.bold ? 800 : 500} ${fontSizePx}px ${fontFamily}`;
      const w = ctx.measureText(txt).width;

      if (span.bold && emphasisStyle === 'highlighter-pill') {
        // Draw soft rounded accent highlight slightly padded behind the bold span while keeping `textColor` legible
        ctx.save();
        ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.18)`;
        drawRoundedRect(ctx, curX - 4, curY - 1, w + 8, fontSizePx * 1.14, 6);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = textColor;
      } else if (span.bold) {
        ctx.fillStyle = accentColor;
      } else {
        ctx.fillStyle = textColor;
      }

      ctx.fillText(txt, curX, curY);
      curX += w;
    }
    curY += lineHeightPx;
  }
  return curY;
}

/**
 * Resolves the showcase image source and horizontal split mode (`'full'`, `'left'`, or `'right'`)
 * for slide `slideIndex`, supporting 2-slide panoramic splits when the current or previous slide
 * sets `spanNextSlide = true`.
 */
function resolveCoverImage(
  slides: SlideItem[],
  slideIndex: number
): { src: string | null; half: 'full' | 'left' | 'right' } {
  const current = slides[slideIndex];
  if (!current) return { src: null, half: 'full' };
  if (current.imageDataUrl) {
    return { src: current.imageDataUrl, half: current.spanNextSlide ? 'left' : 'full' };
  }
  // If this slide has no image of its own, inherit the right half of the preceding slide's spanning image
  const prev = slideIndex > 0 ? slides[slideIndex - 1] : undefined;
  if (prev?.spanNextSlide && prev.imageDataUrl) {
    return { src: prev.imageDataUrl, half: 'right' };
  }
  return { src: null, half: 'full' };
}

/**
 * Draws editor-only diagnostic overlays: translucent red outer unsafe bands, dashed green
 * safe-zone frame, amber Instagram 3:4 profile grid crop lines (on slide 1 only), and optional
 * simulated platform UI chrome bars (`showMockUi`). Never rendered during final PDF/ZIP export.
 */
function drawSafeZoneOverlay(
  ctx: CanvasRenderingContext2D,
  spec: PlatformSpec,
  isFirstVisibleSlide: boolean,
  showMockUi: boolean
): void {
  const { width: w, height: h, safeZone } = spec;
  ctx.save();

  // Shade the 4 non-overlapping outer inset bands outside the safe zone
  ctx.fillStyle = 'rgba(244, 63, 94, 0.13)';
  ctx.fillRect(0, 0, w, safeZone.top);
  ctx.fillRect(0, h - safeZone.bottom, w, safeZone.bottom);
  ctx.fillRect(0, safeZone.top, safeZone.left, h - safeZone.top - safeZone.bottom);
  ctx.fillRect(w - safeZone.right, safeZone.top, safeZone.right, h - safeZone.top - safeZone.bottom);

  // Dashed green safe-area boundary
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.9)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.strokeRect(
    safeZone.left,
    safeZone.top,
    w - safeZone.left - safeZone.right,
    h - safeZone.top - safeZone.bottom
  );

  // Instagram 3:4 profile grid crops only the cover slide (first visible slide) horizontally
  if (safeZone.gridCropSidePx && safeZone.gridCropSidePx > 0 && isFirstVisibleSlide) {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.95)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(safeZone.gridCropSidePx, 0);
    ctx.lineTo(safeZone.gridCropSidePx, h);
    ctx.moveTo(w - safeZone.gridCropSidePx, 0);
    ctx.lineTo(w - safeZone.gridCropSidePx, h);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = '#D97706';
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `IG 3:4 Grid Crop (-${safeZone.gridCropSidePx}px/side)`,
      safeZone.gridCropSidePx + 12,
      16
    );
  }

  // Optional mock platform overlay bars simulating LinkedIn document bar, IG chrome, or X tile border
  if (showMockUi) {
    ctx.setLineDash([]);
    if (spec.id === 'linkedin-4x5' || spec.id === 'universal-1x1') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(0, h - 68, w, 68);
      ctx.fillStyle = '#F1F5F9';
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('LinkedIn Document UI Bar', 32, h - 34);
    } else if (spec.id.startsWith('instagram')) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.6)';
      ctx.fillRect(0, 0, w, 92);
      ctx.fillRect(0, h - 96, w, 96);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('IG Overlay Margin', 32, 46);
      ctx.fillText('IG Actions / Caption Overlay', 32, h - 48);
    } else if (spec.id === 'x-grid-2x1') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    }
  }
  ctx.restore();
}

/**
 * Renders a crisp high-contrast QR matrix inside a white rounded quiet-zone card at `(x, y, sizePx)`.
 * Snaps module coordinates to integer pixels to prevent subpixel anti-aliased seams.
 */
function drawQrMatrix(
  ctx: CanvasRenderingContext2D,
  matrix: QrMatrix,
  x: number,
  y: number,
  sizePx: number
): void {
  // Enforce >=12px (or 8%) white quiet zone around dark modules so mobile cameras decode reliably on dark cards
  const pad = Math.max(12, Math.round(sizePx * 0.08));
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, x, y, sizePx, sizePx, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const innerSize = sizePx - pad * 2;
  const cellSize = innerSize / matrix.size;
  const originX = x + pad;
  const originY = y + pad;
  ctx.fillStyle = '#09090B';
  for (let row = 0; row < matrix.size; row++) {
    // Round adjacent grid boundaries independently so `x1 - x0` / `y1 - y0` tile without gaps
    const y0 = Math.round(originY + row * cellSize);
    const y1 = Math.round(originY + (row + 1) * cellSize);
    const mh = Math.max(1, y1 - y0);
    for (let col = 0; col < matrix.size; col++) {
      if (matrix.modules[row * matrix.size + col]) {
        const x0 = Math.round(originX + col * cellSize);
        const x1 = Math.round(originX + (col + 1) * cellSize);
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0), mh);
      }
    }
  }
  ctx.restore();
}

/**
 * Draws lightweight skeleton wireframes matching each `SlideArchetype` when a slide
 * contains zero user-entered text or media (`!hasUserText`), previewing layout structure cleanly.
 */
function drawArchetypeWireframe(
  ctx: CanvasRenderingContext2D,
  params: {
    archetype: SlideItem['archetype'];
    tpl: CarouselTemplate;
    padL: number;
    topY: number;
    contentW: number;
    bottomY: number;
    ctaShowQr: boolean;
    bodyFont: string;
    isCompactLandscape: boolean;
  }
): void {
  const { archetype, tpl, padL, topY, contentW, bottomY, ctaShowQr, bodyFont, isCompactLandscape } = params;
  const textRgb = parseHexRgb(tpl.palette.text) ?? { r: 15, g: 23, b: 42 };
  const accentRgb = parseHexRgb(tpl.palette.accent) ?? { r: 79, g: 70, b: 229 };
  const skHead = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.14)`;
  const skBody = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.08)`;
  const skAccent = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.24)`;
  const availH = Math.max(180, bottomY - topY);
  const r = Math.min(16, tpl.chrome.cardRadius || 2);

  if (archetype === 'cover-hook') {
    const cy = topY + availH * 0.24;
    ctx.fillStyle = skAccent;
    drawRoundedRect(ctx, padL, cy, 170, 26, r);
    ctx.fill();
    ctx.fillStyle = skHead;
    drawRoundedRect(ctx, padL, cy + 48, contentW * 0.88, 52, r);
    ctx.fill();
    drawRoundedRect(ctx, padL, cy + 112, contentW * 0.62, 52, r);
    ctx.fill();
    ctx.fillStyle = skBody;
    drawRoundedRect(ctx, padL, cy + 190, contentW * 0.8, 22, r);
    ctx.fill();
    drawRoundedRect(ctx, padL, cy + 224, contentW * 0.56, 22, r);
    ctx.fill();
  } else if (archetype === 'big-stat') {
    ctx.fillStyle = skAccent;
    drawRoundedRect(ctx, padL, topY + 28, 260, 96, r);
    ctx.fill();
    ctx.fillStyle = skHead;
    drawRoundedRect(ctx, padL, topY + 150, contentW * 0.78, 44, r);
    ctx.fill();
    ctx.fillStyle = skBody;
    drawRoundedRect(ctx, padL, topY + 218, contentW * 0.85, 22, r);
    ctx.fill();
    drawRoundedRect(ctx, padL, topY + 252, contentW * 0.62, 22, r);
    ctx.fill();
  } else if (archetype === 'myth-vs-fact') {
    ctx.fillStyle = skHead;
    drawRoundedRect(ctx, padL, topY + 8, contentW * 0.72, 42, r);
    ctx.fill();
    const y = topY + 76;
    const remH = Math.max(160, bottomY - y);
    const gap = 18;
    const cardH = isCompactLandscape ? remH : (remH - gap) / 2;
    const cardW = isCompactLandscape ? (contentW - gap) / 2 : contentW;
    drawTemplateCard(ctx, padL, y, cardW, cardH, tpl, tpl.palette.mythAccent);
    drawTemplateCard(
      ctx,
      isCompactLandscape ? padL + cardW + gap : padL,
      isCompactLandscape ? y : y + cardH + gap,
      cardW,
      cardH,
      tpl,
      tpl.palette.factAccent
    );
    ctx.fillStyle = skBody;
    drawRoundedRect(ctx, padL + 28, y + 60, cardW - 56, 20, 6);
    ctx.fill();
    const secondX = isCompactLandscape ? padL + cardW + gap + 28 : padL + 28;
    const secondY = isCompactLandscape ? y + 60 : y + cardH + gap + 60;
    drawRoundedRect(ctx, secondX, secondY, cardW - 56, 20, 6);
    ctx.fill();
  } else if (archetype === 'quote-callout') {
    const cardH = Math.min(availH, Math.max(280, availH * 0.82));
    const cardY = topY + (availH - cardH) / 2;
    drawTemplateCard(ctx, padL, cardY, contentW, cardH, tpl);
    ctx.fillStyle = tpl.palette.accent;
    drawRoundedRect(ctx, padL + 24, cardY + 32, 8, cardH - 64, 4);
    ctx.fill();
    ctx.fillStyle = skHead;
    drawRoundedRect(ctx, padL + 56, cardY + 78, contentW - 104, 34, 8);
    ctx.fill();
    drawRoundedRect(ctx, padL + 56, cardY + 126, (contentW - 104) * 0.78, 34, 8);
    ctx.fill();
    ctx.fillStyle = skBody;
    drawRoundedRect(ctx, padL + 56, cardY + 186, (contentW - 104) * 0.52, 22, 8);
    ctx.fill();
  } else if (archetype === 'checklist') {
    ctx.fillStyle = skHead;
    drawRoundedRect(ctx, padL, topY + 10, contentW * 0.72, 42, r);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      const ry = topY + 84 + i * 100;
      if (ry + 82 > bottomY) break;
      drawTemplateCard(ctx, padL, ry, contentW, 82, tpl);
      ctx.fillStyle = skAccent;
      ctx.beginPath();
      ctx.arc(padL + 36, ry + 41, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = skBody;
      drawRoundedRect(ctx, padL + 72, ry + 31, contentW * 0.65, 20, 8);
      ctx.fill();
    }
  } else if (archetype === 'image-showcase') {
    ctx.fillStyle = skHead;
    drawRoundedRect(ctx, padL, topY + 10, contentW * 0.66, 40, r);
    ctx.fill();
    const frameY = topY + 78;
    const frameH = Math.max(180, bottomY - frameY - 24);
    drawTemplateCard(ctx, padL, frameY, contentW, frameH, tpl);
    ctx.fillStyle = tpl.palette.muted;
    ctx.font = `600 22px ${bodyFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Upload screenshot in Write tab', padL + contentW / 2, frameY + frameH / 2);
    ctx.textAlign = 'left';
  } else if (archetype === 'cta-qr') {
    ctx.fillStyle = skHead;
    drawRoundedRect(ctx, padL, topY + 24, contentW * 0.82, 46, r);
    ctx.fill();
    ctx.fillStyle = skBody;
    drawRoundedRect(ctx, padL, topY + 88, contentW * 0.58, 22, 8);
    ctx.fill();
    const cardY = topY + 146;
    const cardH = Math.max(180, bottomY - cardY);
    drawTemplateCard(ctx, padL, cardY, contentW, cardH, tpl);
    ctx.fillStyle = skAccent;
    drawRoundedRect(ctx, padL + 32, cardY + cardH - 96, Math.min(260, contentW * 0.44), 48, 12);
    ctx.fill();
    if (ctaShowQr) {
      const qSize = Math.min(180, cardH - 48);
      ctx.fillStyle = skBody;
      drawRoundedRect(ctx, padL + contentW - qSize - 28, cardY + (cardH - qSize) / 2, qSize, qSize, 12);
      ctx.fill();
    }
  } else {
    ctx.fillStyle = skAccent;
    drawRoundedRect(ctx, padL, topY + 8, 92, 46, r);
    ctx.fill();
    ctx.fillStyle = skHead;
    drawRoundedRect(ctx, padL, topY + 76, contentW * 0.8, 46, r);
    ctx.fill();
    const cardY = topY + 150;
    const cardH = Math.max(180, bottomY - cardY - 24);
    drawTemplateCard(ctx, padL, cardY, contentW, cardH, tpl);
    ctx.fillStyle = skBody;
    drawRoundedRect(ctx, padL + 32, cardY + 38, contentW - 88, 22, 8);
    ctx.fill();
    drawRoundedRect(ctx, padL + 32, cardY + 76, contentW * 0.65, 22, 8);
    ctx.fill();
  }
}

/**
 * Renders a single carousel slide onto a pre-transformed `CanvasRenderingContext2D` in logical
 * `[0, spec.width] × [0, spec.height]` pixel coordinates and returns typography/hitbox telemetry.
 */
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
  // Progress counters are numbered exclusively across visible (`!hidden`) slides
  const visibleSlides = deck.slides.filter((s) => !s.hidden);
  const visibleIndex = Math.max(0, visibleSlides.findIndex((s) => s.id === slide.id));
  const totalVisible = Math.max(1, visibleSlides.length);

  // Merge structural template chrome with active BrandKit palette/texture/font overrides
  const tpl = resolveEffectiveTemplate(deck.templateId, brandKit);
  const { palette, chrome } = tpl;

  // Compute safe interior workspace padding (`24px` extra horizontal cushion inside platform safeZone)
  const w = spec.width;
  const h = spec.height;
  // Compact 2:1 landscape presets (e.g., X 1200x600 grid) require tighter margins and smaller type
  const isCompactLandscape = spec.height <= 680;
  const padL = spec.safeZone.left + 24;
  const padR = spec.safeZone.right + 24;
  const padT = spec.safeZone.top + (isCompactLandscape ? 10 : 20);
  const padB = spec.safeZone.bottom + (isCompactLandscape ? 12 : 24);
  const contentW = w - padL - padR;

  // Prepend custom uploaded font families ahead of the curated Google Fonts stack
  const pairing = getFontPairing(chrome.fontPairingId);
  const headingFont = brandKit.customHeadingFont?.name
    ? `"${brandKit.customHeadingFont.name}", ${pairing.headingFont}`
    : pairing.headingFont;
  const bodyFont = brandKit.customBodyFont?.name
    ? `"${brandKit.customBodyFont.name}", ${pairing.bodyFont}`
    : pairing.bodyFont;

  // Bind Canvas `ctx.measureText` to font-specific measurement callbacks for `fitStyledTextBlock`
  const measureWithFont =
    (fontFamily: string) =>
    (text: string, sizePx: number, bold: boolean): number => {
      ctx.font = `${bold ? 800 : 500} ${sizePx}px ${fontFamily}`;
      return ctx.measureText(text).width;
    };

  // Layer 1: Backdrop fill + procedural texture
  drawSlideBackground(ctx, w, h, {
    backgroundColor: palette.background,
    backgroundEnd: palette.backgroundEnd,
    surfaceColor: palette.surface,
    accentColor: palette.accent,
    texture: chrome.texture,
    textColor: palette.text,
  });

  const textRgb = parseHexRgb(palette.text) ?? { r: 15, g: 23, b: 42 };
  const accentRgb = parseHexRgb(palette.accent) ?? { r: 79, g: 70, b: 229 };
  const mutedText = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.68)`;

  // Layer 2: Optional author identity header (suppressed on compact 2:1 tiles and CTA slides)
  let topContentY = padT;
  const hasBrandAuthor = Boolean(
    brandKit.avatarDataUrl || brandKit.displayName.trim() || brandKit.handle.trim()
  );
  const showHeaderBrand =
    brandKit.showAuthorHeader && hasBrandAuthor && !isCompactLandscape && slide.archetype !== 'cta-qr';

  if (showHeaderBrand) {
    const avatarSize = 48;
    const avatarImg = brandKit.avatarDataUrl ? images.get(brandKit.avatarDataUrl) : undefined;
    if (avatarImg) {
      // Clip uploaded avatar square into a circular portrait badge
      ctx.save();
      ctx.beginPath();
      ctx.arc(padL + avatarSize / 2, padT + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avatarImg, padL, padT, avatarSize, avatarSize);
      ctx.restore();
    } else if (brandKit.displayName.trim()) {
      // Draw initial monogram badge when author name exists without an avatar image
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(padL + avatarSize / 2, padT + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = getContrastingOnColor(palette.accent);
      ctx.font = `800 20px ${headingFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        brandKit.displayName.trim().charAt(0).toUpperCase(),
        padL + avatarSize / 2,
        padT + avatarSize / 2 + 1
      );
      ctx.textAlign = 'left';
    }

    const nameX = avatarImg || brandKit.displayName.trim() ? padL + avatarSize + 14 : padL;
    if (brandKit.displayName.trim()) {
      ctx.fillStyle = palette.text;
      ctx.font = `700 20px ${bodyFont}`;
      ctx.textBaseline = 'top';
      ctx.fillText(brandKit.displayName.trim(), nameX, padT + 4);
    }
    if (brandKit.handle.trim() || brandKit.website.trim()) {
      ctx.fillStyle = mutedText;
      ctx.font = `500 17px ${bodyFont}`;
      ctx.textBaseline = 'top';
      ctx.fillText(
        brandKit.handle.trim() || brandKit.website.trim(),
        nameX,
        brandKit.displayName.trim() ? padT + 27 : padT + 14
      );
    }
    topContentY += avatarSize + 30;
  }

  // Detect blank starter slides so we render subtle wireframe skeletons instead of empty frames
  const hasUserText = Boolean(
    slide.eyebrow.trim() ||
      slide.headline.trim() ||
      slide.body.trim() ||
      slide.statValue.trim() ||
      slide.mythText.trim() ||
      slide.factText.trim() ||
      slide.quoteAuthor.trim() ||
      slide.imageCaption.trim() ||
      slide.imageDataUrl ||
      slide.ctaButtonText.trim() ||
      slide.ctaUrl.trim() ||
      slide.checklistItems.some((c) => c.trim().length > 0)
  );

  // Reserve vertical footer slot for progress indicator + swipe cue / author footer
  const footerH = isCompactLandscape ? 36 : 58;
  const contentBottomY = h - padB - footerH;
  const availH = Math.max(200, contentBottomY - topContentY);

  let resolvedHeadingPx = isCompactLandscape ? 52 : 60;
  let resolvedBodyPx = isCompactLandscape ? 26 : 32;
  let headlineBox: RenderedSlideTelemetry['headlineBox'];
  let bodyBox: RenderedSlideTelemetry['bodyBox'];

  /** Renders uppercased eyebrow kicker per template style and returns updated Y cursor. */
  const drawEyebrow = (y: number, label: string): number => {
    if (!label.trim()) return y;
    const text = label.toUpperCase();
    ctx.font = `700 17px ${bodyFont}`;
    const tw = ctx.measureText(text).width;

    if (chrome.eyebrowStyle === 'underline-bar') {
      ctx.fillStyle = palette.accent;
      ctx.textBaseline = 'top';
      ctx.fillText(text, padL, y);
      ctx.fillRect(padL, y + 24, Math.min(contentW, Math.max(40, tw)), 3);
      return y + 42;
    }
    if (chrome.eyebrowStyle === 'kicker-caps') {
      ctx.fillStyle = palette.accent;
      ctx.textBaseline = 'top';
      ctx.fillText(text, padL, y);
      return y + 34;
    }
    // Pill badge
    const pillW = Math.min(contentW, tw + 26);
    ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.14)`;
    drawRoundedRect(ctx, padL, y, pillW, 34, Math.min(17, chrome.cardRadius || 2));
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, padL + 13, y + 18);
    return y + 48;
  };

  /** Renders numeric slide badge (`01`, `/01`, etc.) per template style and returns updated Y cursor. */
  const drawIndex = (y: number, label: string): number => {
    if (!label.trim() || isCompactLandscape) return y;
    if (chrome.indexStyle === 'boxed-mono') {
      ctx.fillStyle = palette.accent;
      drawRoundedRect(ctx, padL, y, 56, 44, chrome.cardRadius > 0 ? 10 : 0);
      ctx.fill();
      ctx.fillStyle = getContrastingOnColor(palette.accent);
      ctx.font = `800 22px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, padL + 28, y + 23);
      ctx.textAlign = 'left';
      return y + 60;
    }
    if (chrome.indexStyle === 'pill-badge') {
      ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.14)`;
      drawRoundedRect(ctx, padL, y, 64, 38, 19);
      ctx.fill();
      ctx.fillStyle = palette.accent;
      ctx.font = `800 20px ${headingFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, padL + 32, y + 20);
      ctx.textAlign = 'left';
      return y + 54;
    }
    if (chrome.indexStyle === 'minimal-slash') {
      ctx.fillStyle = palette.accent;
      ctx.font = `700 24px "JetBrains Mono", monospace`;
      ctx.textBaseline = 'top';
      ctx.fillText(`/${label}`, padL, y);
      return y + 38;
    }
    // oversized-watermark
    ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.25)`;
    ctx.font = `800 92px ${headingFont}`;
    ctx.textBaseline = 'top';
    ctx.fillText(label, padL, y - 8);
    return y + 86;
  };

  // Guardrail warning thresholds vs auto-fit search lower bounds (`autoFitText` allows shrinking further to prevent clipping)
  const minFloorHeading = 36;
  const minFloorBody = 24;
  const bodyMinSearch = deck.autoFitText ? 18 : 26;
  const headMinSearch = deck.autoFitText ? 30 : 40;

  // Layer 3: Archetype-specific content layout
  if (!hasUserText) {
    drawArchetypeWireframe(ctx, {
      archetype: slide.archetype,
      tpl,
      padL,
      topY: topContentY,
      contentW,
      bottomY: contentBottomY,
      ctaShowQr: slide.ctaShowQr,
      bodyFont,
      isCompactLandscape,
    });
    headlineBox = { x: padL, y: topContentY, w: contentW, h: availH * 0.4 };
    bodyBox = { x: padL, y: topContentY + availH * 0.4, w: contentW, h: availH * 0.4 };
  } else if (slide.archetype === 'cover-hook') {
    // Cover Hook: vertically biased slightly above center (0.44 slack) for visual breathing room
    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 54 : 76,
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

    const pillH = slide.eyebrow.trim() ? 46 : 0;
    const blockTotalH =
      pillH +
      headFit.lines.length * headFit.lineHeightPx +
      24 +
      bodyFit.lines.length * bodyFit.lineHeightPx;
    let y = topContentY + Math.max(0, (availH - blockTotalH) * 0.44);

    if (pillH > 0) y = drawEyebrow(y, slide.eyebrow);
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      palette.text,
      palette.accent,
      chrome.emphasisStyle,
      Boolean(chrome.headingUppercase)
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
      palette.accent,
      chrome.emphasisStyle
    );
  } else if (slide.archetype === 'big-stat') {
    // Big Stat: oversized hero numeral (`92px`/`136px`) followed by headline, body, and bottom attribution
    const statPx = isCompactLandscape ? 92 : 136;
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
    y = drawEyebrow(y, slide.eyebrow);
    if (slide.statValue.trim()) {
      ctx.fillStyle = palette.accent;
      ctx.font = `800 ${statPx}px ${headingFont}`;
      ctx.textBaseline = 'top';
      ctx.fillText(slide.statValue.trim(), padL, y);
      y += statPx + 12;
    }

    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      palette.text,
      palette.accent,
      chrome.emphasisStyle,
      Boolean(chrome.headingUppercase)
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
      palette.accent,
      chrome.emphasisStyle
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

    let y = drawEyebrow(topContentY, slide.eyebrow);
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      palette.text,
      palette.accent,
      chrome.emphasisStyle,
      Boolean(chrome.headingUppercase)
    );
    y += 22;

    // Myth vs Fact: side-by-side columns on compact 2:1 or 1:1 canvases; stacked rows on tall 4:5 / 3:4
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
    // Report the tighter of the two comparison panels to guardrail telemetry
    resolvedBodyPx = Math.min(mythFit.fontSizePx, factFit.fontSizePx);

    const drawCompareCard = (
      cx: number,
      cy: number,
      title: string,
      badgeColor: string,
      fit: ReturnType<typeof fitStyledTextBlock>
    ) => {
      drawTemplateCard(ctx, cx, cy, cardW, cardH, tpl, badgeColor);
      ctx.fillStyle = badgeColor;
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
        palette.text,
        palette.accent,
        chrome.emphasisStyle
      );
    };

    drawCompareCard(padL, y, `✕ ${slide.mythLabel || 'Avoid'}`, palette.mythAccent, mythFit);
    drawCompareCard(
      isSideBySide ? padL + cardW + gap : padL,
      isSideBySide ? y : y + cardH + gap,
      `✓ ${slide.factLabel || 'Do This'}`,
      palette.factAccent,
      factFit
    );
    bodyBox = { x: padL, y, w: contentW, h: remH };
  } else if (slide.archetype === 'quote-callout') {
    // Quote Callout: centered surface card with left accent bar, oversized opening quote mark, and author line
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

    drawTemplateCard(ctx, padL, cardY, contentW, cardH, tpl);
    ctx.fillStyle = palette.accent;
    drawRoundedRect(ctx, padL + 24, cardY + 34, 8, cardH - 68, chrome.cardRadius > 0 ? 4 : 0);
    ctx.fill();

    let innerY = cardY + 42;
    ctx.fillStyle = palette.accent;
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
      palette.text,
      palette.accent,
      chrome.emphasisStyle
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
      palette.accent,
      chrome.emphasisStyle
    );

    if (slide.quoteAuthor.trim()) {
      ctx.fillStyle = palette.accent;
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

    let y = drawEyebrow(topContentY, slide.eyebrow);
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      palette.text,
      palette.accent,
      chrome.emphasisStyle,
      Boolean(chrome.headingUppercase)
    );
    y += 24;

    // Checklist: cap visible items at 5 cards so rows stay legible within mobile height budgets
    const items = slide.checklistItems.filter((c) => c.trim().length > 0).slice(0, 5);
    const remH = Math.max(180, contentBottomY - y);
    const rowGap = 14;
    const rowH = Math.min(118, (remH - rowGap * Math.max(0, items.length - 1)) / Math.max(1, items.length));
    let minItemFont = 30;

    items.forEach((item, idx) => {
      const ry = y + idx * (rowH + rowGap);
      drawTemplateCard(ctx, padL, ry, contentW, rowH, tpl);

      const badgeSize = 36;
      const badgeY = ry + rowH / 2;
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(padL + 36, badgeY, badgeSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = getContrastingOnColor(palette.accent);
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
        palette.text,
        palette.accent,
        chrome.emphasisStyle
      );
    });
    resolvedBodyPx = items.length > 0 ? minItemFont : 28;
    bodyBox = { x: padL, y, w: contentW, h: remH };
  } else if (slide.archetype === 'image-showcase') {
    // Image Showcase: supports full-frame contain-fit OR 2-slide seamless panoramic split (`spanNextSlide`)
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

    let y = drawEyebrow(topContentY, slide.eyebrow);
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      palette.text,
      palette.accent,
      chrome.emphasisStyle,
      Boolean(chrome.headingUppercase)
    );
    y += 20;

    // Bleed frame to right edge on `'left'` slice and from `x = 0` on `'right'` slice so adjacent slides stitch cleanly
    const frameX = cover.half === 'right' ? 0 : padL;
    const frameW =
      cover.half === 'left' ? w - padL : cover.half === 'right' ? w - padR : contentW;
    const captionH = slide.imageCaption.trim() ? 40 : 0;
    const frameH = Math.max(180, contentBottomY - y - captionH - 12);

    drawTemplateCard(ctx, frameX, y, frameW, frameH, tpl);
    ctx.save();
    drawRoundedRect(ctx, frameX, y, frameW, frameH, isPanoramicSlice ? 8 : chrome.cardRadius);
    ctx.clip();

    if (img) {
      if (cover.half === 'left') {
        // Left slice: crop `[0, naturalWidth/2]` and right-align against the slide seam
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
        // Right slice: crop `[naturalWidth/2, naturalWidth]` and left-align at `x = 0` to meet previous slide's right edge
        const halfImgW = img.naturalWidth / 2;
        const scale = Math.min(frameW / halfImgW, frameH / img.naturalHeight);
        const dw = halfImgW * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, halfImgW, 0, halfImgW, img.naturalHeight, 0, y + (frameH - dh) / 2, dw, dh);
      } else {
        // Standard single-slide contain-fit centered inside the showcase frame
        const scale = Math.min(frameW / img.naturalWidth, frameH / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, frameX + (frameW - dw) / 2, y + (frameH - dh) / 2, dw, dh);
      }
    } else {
      ctx.fillStyle = mutedText;
      ctx.font = `600 22px ${bodyFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Upload screenshot in Write tab', frameX + frameW / 2, y + frameH / 2);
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
    // CTA + QR: builds optional UTM-tagged URL for QR scanning while keeping displayed text URL clean
    const trackedUrl = buildTrackedCtaUrl(
      slide.ctaUrl,
      deck.platformId,
      deck.title || 'carousel',
      slide.trackWithDistriDash
    );
    // Reuse precomputed QR matrix from preview stage when supplied (`!== undefined`) to avoid async flicker
    const qrMatrix =
      slide.ctaShowQr && trackedUrl
        ? precomputedQr !== undefined
          ? precomputedQr
          : await generateQrMatrix(trackedUrl)
        : null;

    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 38 : 58,
      minFontPx: headMinSearch,
      maxWidth: contentW,
      maxHeight: availH * (isCompactLandscape ? 0.28 : 0.32),
      lineHeightRatio: 1.18,
      measure: measureWithFont(headingFont),
    });
    const bodyFit = fitStyledTextBlock({
      text: slide.body,
      startFontPx: isCompactLandscape ? 22 : 30,
      minFontPx: bodyMinSearch,
      maxWidth: contentW,
      maxHeight: availH * (isCompactLandscape ? 0.16 : 0.2),
      lineHeightRatio: 1.35,
      measure: measureWithFont(bodyFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;
    resolvedBodyPx = bodyFit.fontSizePx;

    const showCtaIdentity = Boolean(
      (brandKit.avatarDataUrl ? images.get(brandKit.avatarDataUrl) : undefined) ||
        brandKit.displayName.trim() ||
        brandKit.handle.trim() ||
        brandKit.website.trim()
    );
    const desiredCardH = isCompactLandscape
      ? 210
      : showCtaIdentity
        ? 272
        : 224;
    const headBlockH = headFit.lines.length * headFit.lineHeightPx;
    const bodyBlockH = bodyFit.lines.length * bodyFit.lineHeightPx;
    const eyebrowEstH = slide.eyebrow.trim() ? 48 : 0;
    const estTotalH =
      eyebrowEstH +
      headBlockH +
      (bodyBlockH > 0 ? 16 + bodyBlockH : 0) +
      28 +
      desiredCardH;
    // Distribute 35% of remaining vertical slack above the CTA block to keep card visually balanced
    const verticalSlack = Math.max(0, availH - estTotalH);
    let y = topContentY + (isCompactLandscape ? 2 : Math.round(verticalSlack * 0.35));

    y = drawEyebrow(y, slide.eyebrow);
    headlineBox = { x: padL, y, w: contentW, h: headBlockH };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      palette.text,
      palette.accent,
      chrome.emphasisStyle,
      Boolean(chrome.headingUppercase)
    );
    if (bodyFit.lines.length > 0) {
      y += 16;
      bodyBox = { x: padL, y, w: contentW, h: bodyBlockH };
      y = drawStyledLines(
        ctx,
        bodyFit.lines,
        padL,
        y,
        bodyFit.lineHeightPx,
        bodyFit.fontSizePx,
        bodyFont,
        mutedText,
        palette.accent,
        chrome.emphasisStyle
      );
    }
    y += isCompactLandscape ? 16 : 28;

    const maxAvailCardH = Math.max(132, contentBottomY - y);
    const cardH = Math.min(maxAvailCardH, Math.max(isCompactLandscape ? 132 : 210, desiredCardH));
    drawTemplateCard(ctx, padL, y, contentW, cardH, tpl);

    const hasQrSlot = Boolean(qrMatrix || slide.ctaShowQr);
    const qrSize = hasQrSlot
      ? Math.max(92, Math.min(isCompactLandscape ? 156 : 204, cardH - 36))
      : 0;
    const textColW = hasQrSlot ? contentW - qrSize - 84 : contentW - 64;
    const avatarSize = isCompactLandscape ? 46 : 56;
    const avatarImg = brandKit.avatarDataUrl ? images.get(brandKit.avatarDataUrl) : undefined;
    const ax = padL + 32;
    const contentBlockH =
      (showCtaIdentity ? avatarSize + 24 : 0) +
      (slide.ctaButtonText.trim() ? 54 : 0) +
      (slide.ctaUrl.trim() ? 26 : 0);
    const ay = y + Math.max(22, Math.round((cardH - contentBlockH) / 2));

    if (showCtaIdentity) {
      if (avatarImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(ax + avatarSize / 2, ay + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(avatarImg, ax, ay, avatarSize, avatarSize);
        ctx.restore();
      } else if (brandKit.displayName.trim()) {
        ctx.fillStyle = palette.accent;
        ctx.beginPath();
        ctx.arc(ax + avatarSize / 2, ay + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = getContrastingOnColor(palette.accent);
        ctx.font = `800 ${isCompactLandscape ? 18 : 22}px ${headingFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          brandKit.displayName.trim().charAt(0).toUpperCase(),
          ax + avatarSize / 2,
          ay + avatarSize / 2 + 1
        );
        ctx.textAlign = 'left';
      }

      const tx = avatarImg || brandKit.displayName.trim() ? ax + avatarSize + 16 : ax;
      if (brandKit.displayName.trim()) {
        ctx.fillStyle = palette.text;
        ctx.font = `700 ${isCompactLandscape ? 21 : 24}px ${bodyFont}`;
        ctx.textBaseline = 'top';
        ctx.fillText(brandKit.displayName.trim(), tx, ay + 2);
      }
      ctx.fillStyle = mutedText;
      ctx.font = `500 ${isCompactLandscape ? 17 : 19}px ${bodyFont}`;
      ctx.fillText(
        [brandKit.handle, brandKit.website].filter(Boolean).join(' · '),
        tx,
        brandKit.displayName.trim() ? ay + (isCompactLandscape ? 26 : 31) : ay + 12
      );
    }

    const btnY = showCtaIdentity
      ? ay + avatarSize + 20
      : ay;
    if (slide.ctaButtonText.trim()) {
      ctx.font = `700 22px ${bodyFont}`;
      const btnW = Math.min(textColW, ctx.measureText(slide.ctaButtonText).width + 44);
      ctx.fillStyle = palette.accent;
      drawRoundedRect(ctx, ax, btnY, btnW, 52, chrome.cardRadius > 0 ? 14 : 0);
      ctx.fill();
      ctx.fillStyle = getContrastingOnColor(palette.accent);
      ctx.textBaseline = 'middle';
      ctx.fillText(slide.ctaButtonText, ax + 22, btnY + 27);
    }

    const cleanDisplayUrl = formatDisplayCtaUrl(slide.ctaUrl);
    if (cleanDisplayUrl) {
      ctx.fillStyle = mutedText;
      ctx.font = `600 18px ${bodyFont}`;
      ctx.textBaseline = 'top';
      const urlY = slide.ctaButtonText.trim() ? btnY + 62 : btnY + 6;
      ctx.fillText(cleanDisplayUrl, ax, urlY);
    }

    const qx = padL + contentW - qrSize - 28;
    const qy = y + (cardH - qrSize) / 2;
    if (qrMatrix && qrSize > 80) {
      drawQrMatrix(ctx, qrMatrix, qx, qy, qrSize);
    } else if (slide.ctaShowQr && qrSize > 80) {
      // Dashed prompt box when QR toggle is enabled but no URL has been entered yet
      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.45)`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      drawRoundedRect(ctx, qx, qy, qrSize, qrSize, 14);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = mutedText;
      ctx.font = `600 15px ${bodyFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Add URL', qx + qrSize / 2, qy + qrSize / 2 - 10);
      ctx.fillText('for QR', qx + qrSize / 2, qy + qrSize / 2 + 12);
      ctx.restore();
      ctx.textAlign = 'left';
    }
  } else {
    // Classic Point
    const headFit = fitStyledTextBlock({
      text: slide.headline,
      startFontPx: isCompactLandscape ? 42 : 56,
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
      maxWidth: contentW - 56,
      maxHeight: availH * 0.42,
      lineHeightRatio: 1.4,
      measure: measureWithFont(bodyFont),
    });
    resolvedHeadingPx = headFit.fontSizePx;
    resolvedBodyPx = bodyFit.fontSizePx;

    let y = topContentY;
    y = drawIndex(y, slide.indexLabel);
    y = drawEyebrow(y, slide.eyebrow);
    headlineBox = { x: padL, y, w: contentW, h: headFit.lines.length * headFit.lineHeightPx };
    y = drawStyledLines(
      ctx,
      headFit.lines,
      padL,
      y,
      headFit.lineHeightPx,
      headFit.fontSizePx,
      headingFont,
      palette.text,
      palette.accent,
      chrome.emphasisStyle,
      Boolean(chrome.headingUppercase)
    );
    y += 28;

    const cardH = Math.min(contentBottomY - y, bodyFit.lines.length * bodyFit.lineHeightPx + 56);
    if (slide.body.trim()) {
      drawTemplateCard(ctx, padL, y, contentW, Math.max(120, cardH), tpl);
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
        palette.text,
        palette.accent,
        chrome.emphasisStyle
      );
    }
  }

  // Layer 4: Template-driven Progress Indicator & Swipe Cue
  const footerY = h - padB - (isCompactLandscape ? 22 : 34);
  if (deck.showProgressBar && totalVisible > 1) {
    if (chrome.progressStyle === 'segmented-dots') {
      // Cap dots at 12 so very long decks stay within left footer bounds
      const dotR = 4.5;
      const gap = 14;
      for (let i = 0; i < Math.min(12, totalVisible); i++) {
        const activeDot = i === visibleIndex;
        ctx.fillStyle = activeDot ? palette.accent : `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.2)`;
        ctx.beginPath();
        ctx.arc(padL + i * gap + dotR, footerY + 14, activeDot ? 6 : dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (chrome.progressStyle === 'minimal-fraction') {
      ctx.fillStyle = mutedText;
      ctx.font = `700 17px "JetBrains Mono", monospace`;
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `${String(visibleIndex + 1).padStart(2, '0')} / ${String(totalVisible).padStart(2, '0')}`,
        padL,
        footerY + 14
      );
    } else {
      const barW = Math.min(240, contentW * 0.34);
      const barY = footerY + 12;
      ctx.fillStyle = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.14)`;
      drawRoundedRect(ctx, padL, barY, barW, 5, chrome.cardRadius > 0 ? 3 : 0);
      ctx.fill();

      const fillRatio = (visibleIndex + 1) / totalVisible;
      ctx.fillStyle = palette.accent;
      drawRoundedRect(ctx, padL, barY, Math.max(12, barW * fillRatio), 5, chrome.cardRadius > 0 ? 3 : 0);
      ctx.fill();

      ctx.fillStyle = mutedText;
      ctx.font = `600 16px ${bodyFont}`;
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `${String(visibleIndex + 1).padStart(2, '0')} / ${String(totalVisible).padStart(2, '0')}`,
        padL + barW + 14,
        barY + 3
      );
    }
  }

  // Right-side footer shows "SWIPE →" on intermediate slides, falling back to author handle on the final slide
  if (deck.showSwipeCue && visibleIndex < totalVisible - 1) {
    const cueLabel = 'Swipe →';
    ctx.font = `700 17px ${bodyFont}`;
    const cueW = ctx.measureText(cueLabel).width + 26;
    const cueX = w - padR - cueW;

    if (chrome.swipeCueStyle === 'arrow-line') {
      ctx.fillStyle = palette.accent;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillText('SWIPE →', w - padR, footerY + 14);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.14)`;
      drawRoundedRect(ctx, cueX, footerY - 3, cueW, 34, Math.min(17, chrome.cardRadius || 2));
      ctx.fill();
      ctx.fillStyle = palette.accent;
      ctx.textBaseline = 'middle';
      ctx.fillText(cueLabel, cueX + 13, footerY + 15);
    }
  } else if (brandKit.showAuthorFooter && !isCompactLandscape && (brandKit.handle.trim() || brandKit.website.trim())) {
    ctx.fillStyle = mutedText;
    ctx.font = `500 18px ${bodyFont}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(brandKit.handle || brandKit.website, w - padR, footerY + 14);
    ctx.textAlign = 'left';
  }

  // Layer 5: Editor-only safe-zone and mock-platform overlays (disabled during final PDF/ZIP export)
  if (includeSafeZones && deck.showSafeZones) {
    drawSafeZoneOverlay(ctx, spec, visibleIndex === 0, deck.showMockPlatformUi);
  }

  // Layer 6: Compute density and minimum-legibility guardrail warnings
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
  if (hasUserText && slide.headline.trim() && resolvedHeadingPx < minFloorHeading) {
    warnings.push(`Headline shrank to ${resolvedHeadingPx}px (< ${minFloorHeading}px LinkedIn floor)`);
  }
  if (hasUserText && slide.body.trim() && resolvedBodyPx < minFloorBody) {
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
