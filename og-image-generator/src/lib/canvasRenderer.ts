/**
 * @module canvasRenderer
 * @description Deterministic HTML5 Canvas 2D rendering pipeline for `1200×630`
 * Open Graph / X social share cards across 5 templates (`minimal`, `split`, `framed`,
 * `terminal`, `editorial`), 3 background modes, 4 backdrop overlays, and smart text wrapping.
 */
import type { CardConfig, FontStyle, LogoRadius, LogoSize } from '../types/socialCard';
import { isDarkColor, parseHexRgb } from './contrast';

/** Standard Open Graph canvas width in pixels. */
export const OG_WIDTH = 1200;

/** Standard Open Graph canvas height in pixels (`1.904:1` aspect ratio). */
export const OG_HEIGHT = 630;

/** Outer safe-margin inset (`56px`) keeping critical copy clear of feed crop edges. */
export const SAFE_MARGIN = 56;

/** Line-wrapped text layout output and overflow status returned by {@link wrapTextLines}. */
export interface WrappedTextResult {
  /** Final wrapped lines (at most `maxLines`), with a trailing `…` on overflow. */
  lines: string[];
  /** True when the input exceeded `maxLines` and was clamped with an ellipsis. */
  truncated: boolean;
}

/**
 * Pure, testable word-wrapping helper for HTML5 Canvas text blocks.
 * Respects explicit newlines and breaks overly long unspaced words cleanly.
 *
 * @param measureWidth - Callback returning rendered pixel width for a candidate string.
 * @param rawText - Unwrapped input copy (CRLF is normalized to LF).
 * @param maxWidth - Maximum line width in canvas pixels.
 * @param maxLines - Maximum allowed lines before clamping with a trailing ellipsis (`…`).
 */
export function wrapTextLines(
  measureWidth: (text: string) => number,
  rawText: string,
  maxWidth: number,
  maxLines: number
): WrappedTextResult {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { lines: [], truncated: false };
  }

  const paragraphs = normalized.split('\n');
  const lines: string[] = [];
  let truncated = false;

  const pushWrappedToken = (token: string): string => {
    let current = '';
    for (const char of token) {
      const candidate = current + char;
      // Always accept at least one glyph per line (`current.length === 0`) so ultra-narrow widths never stall.
      if (measureWidth(candidate) <= maxWidth || current.length === 0) {
        current = candidate;
      } else {
        lines.push(current);
        current = char;
      }
    }
    return current;
  };

  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      continue;
    }

    let currentLine = '';
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (measureWidth(candidate) <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = '';
        }
        if (measureWidth(word) > maxWidth) {
          currentLine = pushWrappedToken(word);
        } else {
          currentLine = word;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  if (lines.length > maxLines) {
    truncated = true;
    const clamped = lines.slice(0, maxLines);
    const lastIdx = clamped.length - 1;
    let last = clamped[lastIdx] ?? '';
    // Preserve at least 1 leading character before appending the ellipsis.
    while (last.length > 1 && measureWidth(`${last}…`) > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    clamped[lastIdx] = `${last}…`;
    return { lines: clamped, truncated };
  }

  return { lines, truncated };
}

// Mirrors UI font stacks in `src/index.css` with web-safe fallbacks so Canvas never blocks on font loading.
function getFontFamily(style: FontStyle): string {
  switch (style) {
    case 'serif':
      return 'Georgia, "Times New Roman", Times, serif';
    case 'mono':
      return '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    case 'sans':
    default:
      return 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  }
}

// Falls back to translucent white if a user-provided color string cannot be parsed.
function hexWithAlpha(hex: string, alpha: number): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) {
    return `rgba(255, 255, 255, ${alpha})`;
  }
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  // Clamp corner radius to half the shorter edge so Canvas `arcTo` stays well-formed on pill shapes (`radius=999`).
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function getLogoPixelSize(size: LogoSize): number {
  switch (size) {
    case 'sm':
      return 48;
    case 'lg':
      return 84;
    case 'md':
    default:
      return 64;
  }
}

function drawBackground(ctx: CanvasRenderingContext2D, card: CardConfig): void {
  if (card.backgroundMode === 'solid') {
    ctx.fillStyle = card.bgColor1;
    ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);
  } else if (card.backgroundMode === 'radial') {
    // Paint solid base first so regions outside the off-center radial falloff match `bgColor1`.
    ctx.fillStyle = card.bgColor1;
    ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);
    const grad = ctx.createRadialGradient(
      OG_WIDTH * 0.82,
      OG_HEIGHT * 0.18,
      40,
      OG_WIDTH * 0.65,
      OG_HEIGHT * 0.4,
      OG_WIDTH * 0.9
    );
    grad.addColorStop(0, card.bgColor2);
    grad.addColorStop(1, card.bgColor1);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);
  } else {
    const grad = ctx.createLinearGradient(0, 0, OG_WIDTH, OG_HEIGHT);
    grad.addColorStop(0, card.bgColor1);
    grad.addColorStop(1, card.bgColor2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);
  }

  // Subtle ambient accent sheen
  const accentSheen = ctx.createRadialGradient(
    OG_WIDTH * 0.88,
    OG_HEIGHT * 0.14,
    10,
    OG_WIDTH * 0.88,
    OG_HEIGHT * 0.14,
    500
  );
  accentSheen.addColorStop(0, hexWithAlpha(card.accentColor, 0.24));
  accentSheen.addColorStop(1, hexWithAlpha(card.accentColor, 0));
  ctx.fillStyle = accentSheen;
  ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);
}

function drawPattern(ctx: CanvasRenderingContext2D, card: CardConfig): void {
  if (card.pattern === 'none') {
    return;
  }

  const ink = isDarkColor(card.bgColor1) ? '#ffffff' : '#09090b';

  if (card.pattern === 'dots') {
    ctx.fillStyle = hexWithAlpha(ink, 0.085);
    const spacing = 36;
    for (let x = 24; x < OG_WIDTH; x += spacing) {
      for (let y = 24; y < OG_HEIGHT; y += spacing) {
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (card.pattern === 'grid') {
    ctx.strokeStyle = hexWithAlpha(ink, 0.065);
    ctx.lineWidth = 1;
    const step = 60;
    ctx.beginPath();
    // Snap `1px` lines onto `.5` pixel centers so Canvas renders crisp hairlines without anti-alias blur.
    for (let x = 0; x <= OG_WIDTH; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, OG_HEIGHT);
    }
    for (let y = 0; y <= OG_HEIGHT; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(OG_WIDTH, y + 0.5);
    }
    ctx.stroke();
    return;
  }

  if (card.pattern === 'glow') {
    const orb = ctx.createRadialGradient(
      OG_WIDTH * 0.18,
      OG_HEIGHT * 0.86,
      20,
      OG_WIDTH * 0.18,
      OG_HEIGHT * 0.86,
      540
    );
    orb.addColorStop(0, hexWithAlpha(card.accentColor, 0.26));
    orb.addColorStop(1, hexWithAlpha(card.accentColor, 0));
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);
  }
}

function drawSampleLogoMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  accentColor: string
): void {
  ctx.save();
  drawRoundedRectPath(ctx, x, y, size, size, size * 0.24);
  ctx.fillStyle = accentColor;
  ctx.fill();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(3, size * 0.09);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const pad = size * 0.28;
  const inner = size - pad * 2;
  ctx.beginPath();
  ctx.moveTo(x + pad, y + pad + inner * 0.65);
  ctx.lineTo(x + pad + inner * 0.4, y + pad + inner * 0.25);
  ctx.lineTo(x + pad + inner * 0.68, y + pad + inner * 0.52);
  ctx.lineTo(x + pad + inner, y + pad + inner * 0.15);
  ctx.stroke();
  ctx.restore();
}

function getLogoCornerRadius(radius: LogoRadius, size: number): number {
  switch (radius) {
    case 'none':
      return 0;
    case 'circle':
      return size / 2;
    case 'rounded':
    default:
      return size * 0.22;
  }
}

function drawLogo(
  ctx: CanvasRenderingContext2D,
  card: CardConfig,
  uploadedImg: HTMLImageElement | null,
  x: number,
  y: number,
  size: number
): boolean {
  if (card.logoMode === 'none') {
    return false;
  }

  // Guard `naturalWidth > 0` so failed or still-decoding images never trigger `InvalidStateError`.
  if (card.logoMode === 'uploaded' && uploadedImg && uploadedImg.naturalWidth > 0) {
    ctx.save();
    const cornerR = getLogoCornerRadius(card.logoRadius, size);

    if (card.logoBackdrop) {
      drawRoundedRectPath(ctx, x, y, size, size, cornerR);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
    }

    drawRoundedRectPath(ctx, x, y, size, size, cornerR);
    ctx.clip();

    // Inset dark logos slightly inside the frosted plate so edges never touch the clipped border.
    const innerPad = card.logoBackdrop ? size * 0.12 : 0;
    const avail = size - innerPad * 2;
    const scale = Math.min(avail / uploadedImg.naturalWidth, avail / uploadedImg.naturalHeight);
    const drawW = uploadedImg.naturalWidth * scale;
    const drawH = uploadedImg.naturalHeight * scale;
    const drawX = x + innerPad + (avail - drawW) / 2;
    const drawY = y + innerPad + (avail - drawH) / 2;
    ctx.drawImage(uploadedImg, drawX, drawY, drawW, drawH);
    ctx.restore();
    return true;
  }

  if (card.logoMode === 'sample') {
    drawSampleLogoMark(ctx, x, y, size, card.accentColor);
    return true;
  }

  return false;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  accentColor: string,
  textColor: string,
  isDarkBg: boolean
): number {
  if (!text.trim()) {
    return 0;
  }

  ctx.save();
  ctx.font = `600 21px ${getFontFamily('sans')}`;
  const label = text.trim();
  const metrics = ctx.measureText(label);
  const padX = 20;
  const pillW = Math.min(metrics.width + padX * 2, OG_WIDTH - SAFE_MARGIN * 2);
  const pillH = 42;

  drawRoundedRectPath(ctx, x, y, pillW, pillH, 999);
  ctx.fillStyle = hexWithAlpha(accentColor, isDarkBg ? 0.2 : 0.12);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = hexWithAlpha(accentColor, isDarkBg ? 0.5 : 0.35);
  ctx.stroke();

  ctx.fillStyle = isDarkBg ? '#ffffff' : textColor;
  ctx.textBaseline = 'middle';
  // Pass maxWidth so very long single-line badges compress cleanly instead of overflowing the pill border.
  ctx.fillText(label, x + padX, y + pillH / 2 + 1, pillW - padX * 2);
  ctx.restore();

  return pillW;
}

function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  startY: number,
  lineHeight: number,
  align: CanvasTextAlign = 'left'
): number {
  ctx.textBaseline = 'top';
  ctx.textAlign = align;
  let y = startY;
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
  // Reset alignment so centered templates (`editorial`) do not bleed into subsequent left-aligned draws.
  ctx.textAlign = 'left';
  return y;
}

function drawSafeGuidesOverlay(ctx: CanvasRenderingContext2D, isDarkBg: boolean): void {
  ctx.save();
  ctx.strokeStyle = isDarkBg ? 'rgba(129, 140, 248, 0.55)' : 'rgba(79, 70, 229, 0.5)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.strokeRect(
    SAFE_MARGIN,
    SAFE_MARGIN,
    OG_WIDTH - SAFE_MARGIN * 2,
    OG_HEIGHT - SAFE_MARGIN * 2
  );
  ctx.setLineDash([]);

  ctx.font = '600 15px ui-monospace, monospace';
  ctx.fillStyle = isDarkBg ? 'rgba(165, 180, 252, 0.9)' : 'rgba(67, 56, 202, 0.9)';
  ctx.textBaseline = 'top';
  ctx.fillText('SAFE MARGIN (1200×630)', SAFE_MARGIN + 12, SAFE_MARGIN + 10);
  ctx.restore();
}

/** Truncation flags reported back to the editor so overflow warnings can be displayed. */
export interface RenderCardResult {
  /** True when the rendered headline exceeded the template's max line budget. */
  headlineTruncated: boolean;
  /** True when the rendered description exceeded the template's max line budget. */
  subtextTruncated: boolean;
}

/**
 * Renders the complete `1200×630` social card onto an HTML5 Canvas 2D context.
 *
 * Layer order: clear canvas -> background fill + ambient accent sheen -> backdrop pattern ->
 * selected template layout (`framed` | `split` | `terminal` | `editorial` | `minimal`) ->
 * optional `56px` safe-margin overlay. When all text inputs are blank and `showSampleWhenEmpty`
 * is true (default), renders muted placeholder copy for visual orientation.
 */
export function renderSocialCardToCanvas(
  ctx: CanvasRenderingContext2D,
  card: CardConfig,
  uploadedImg: HTMLImageElement | null,
  options: { showSafeGuides?: boolean; showSampleWhenEmpty?: boolean } = {}
): RenderCardResult {
  ctx.clearRect(0, 0, OG_WIDTH, OG_HEIGHT);
  drawBackground(ctx, card);
  drawPattern(ctx, card);

  const hasUserText = Boolean(
    card.badge.trim() ||
      card.headline.trim() ||
      card.subtext.trim() ||
      card.footerBrand.trim()
  );
  const useSample = !hasUserText && (options.showSampleWhenEmpty ?? true);

  const effectiveBadge = useSample ? 'New Release' : card.badge;
  const effectiveHeadline = useSample
    ? 'Your headline goes here'
    : card.headline;
  const effectiveSubtext = useSample
    ? 'Add a crisp one-line summary so people know why to click.'
    : card.subtext;
  const effectiveFooter = useSample ? 'yourdomain.com' : card.footerBrand;

  const darkBg = isDarkColor(card.bgColor1);
  const fontFamily = getFontFamily(card.fontStyle);
  const primaryText = useSample ? hexWithAlpha(card.textColor, 0.65) : card.textColor;
  const mutedText = hexWithAlpha(card.textColor, useSample ? 0.48 : 0.78);
  const logoSize = getLogoPixelSize(card.logoSize);

  let headlineTruncated = false;
  let subtextTruncated = false;

  if (card.template === 'framed') {
    // Inset glass/paper container framed inside a 44px margin with an accent-tinted border.
    const pad = 44;
    const frameX = pad;
    const frameY = pad;
    const frameW = OG_WIDTH - pad * 2;
    const frameH = OG_HEIGHT - pad * 2;

    ctx.save();
    drawRoundedRectPath(ctx, frameX, frameY, frameW, frameH, 28);
    ctx.fillStyle = darkBg ? 'rgba(9, 9, 11, 0.74)' : 'rgba(255, 255, 255, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hexWithAlpha(card.accentColor, 0.45);
    ctx.stroke();
    ctx.restore();

    const innerLeft = frameX + 52;
    const innerWidth = frameW - 104;
    const topY = frameY + 46;

    const hasLogo = drawLogo(ctx, card, uploadedImg, innerLeft, topY, logoSize);
    if (effectiveBadge.trim()) {
      const pillX = hasLogo ? innerLeft + logoSize + 20 : innerLeft;
      const pillY = hasLogo ? topY + (logoSize - 42) / 2 : topY;
      drawPill(ctx, effectiveBadge, pillX, pillY, card.accentColor, card.textColor, darkBg);
    }

    if (effectiveHeadline.trim()) {
      ctx.font = `700 54px ${fontFamily}`;
      const wrappedHead = wrapTextLines(
        (t) => ctx.measureText(t).width,
        effectiveHeadline,
        innerWidth,
        3
      );
      headlineTruncated = wrappedHead.truncated;
      ctx.fillStyle = primaryText;
      const headerOffset = hasLogo || effectiveBadge.trim() ? Math.max(hasLogo ? logoSize : 42, 42) + 34 : 18;
      const afterHeadY = drawTextBlock(ctx, wrappedHead.lines, innerLeft, topY + headerOffset, 66);

      if (effectiveSubtext.trim()) {
        ctx.font = `400 26px ${fontFamily}`;
        const wrappedSub = wrapTextLines(
          (t) => ctx.measureText(t).width,
          effectiveSubtext,
          innerWidth,
          2
        );
        subtextTruncated = wrappedSub.truncated;
        ctx.fillStyle = mutedText;
        drawTextBlock(ctx, wrappedSub.lines, innerLeft, afterHeadY + 18, 36);
      }
    } else if (effectiveSubtext.trim()) {
      ctx.font = `400 28px ${fontFamily}`;
      const wrappedSub = wrapTextLines((t) => ctx.measureText(t).width, effectiveSubtext, innerWidth, 3);
      subtextTruncated = wrappedSub.truncated;
      ctx.fillStyle = mutedText;
      drawTextBlock(ctx, wrappedSub.lines, innerLeft, topY + 110, 38);
    }

    if (effectiveFooter.trim()) {
      ctx.font = `600 22px ${getFontFamily('mono')}`;
      ctx.fillStyle = card.accentColor;
      ctx.textBaseline = 'bottom';
      ctx.fillText(effectiveFooter.trim(), innerLeft, frameY + frameH - 36);
    }
  } else if (card.template === 'split') {
    // Two-column composition: left editorial copy paired with a decorative right-hand brand mockup card.
    const leftX = SAFE_MARGIN + 8;
    const leftWidth = 650;
    const rightCardX = 760;
    const rightCardY = 64;
    const rightCardW = OG_WIDTH - rightCardX - SAFE_MARGIN;
    const rightCardH = OG_HEIGHT - 128;

    const hasBadge = Boolean(effectiveBadge.trim());
    if (hasBadge) {
      drawPill(ctx, effectiveBadge, leftX, 74, card.accentColor, card.textColor, darkBg);
    }

    if (effectiveHeadline.trim()) {
      ctx.font = `700 54px ${fontFamily}`;
      const wrappedHead = wrapTextLines(
        (t) => ctx.measureText(t).width,
        effectiveHeadline,
        leftWidth,
        4
      );
      headlineTruncated = wrappedHead.truncated;
      ctx.fillStyle = primaryText;
      const afterHeadY = drawTextBlock(
        ctx,
        wrappedHead.lines,
        leftX,
        hasBadge ? 148 : 88,
        66
      );

      if (effectiveSubtext.trim()) {
        ctx.font = `400 25px ${fontFamily}`;
        const wrappedSub = wrapTextLines(
          (t) => ctx.measureText(t).width,
          effectiveSubtext,
          leftWidth,
          3
        );
        subtextTruncated = wrappedSub.truncated;
        ctx.fillStyle = mutedText;
        drawTextBlock(ctx, wrappedSub.lines, leftX, afterHeadY + 20, 35);
      }
    }

    if (effectiveFooter.trim()) {
      ctx.font = `600 22px ${getFontFamily('mono')}`;
      ctx.fillStyle = mutedText;
      ctx.textBaseline = 'bottom';
      ctx.fillText(effectiveFooter.trim(), leftX, OG_HEIGHT - SAFE_MARGIN);
    }

    // Right accent mockup frame
    ctx.save();
    drawRoundedRectPath(ctx, rightCardX, rightCardY, rightCardW, rightCardH, 28);
    ctx.fillStyle = darkBg ? 'rgba(255,255,255,0.06)' : 'rgba(9,9,11,0.04)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hexWithAlpha(card.accentColor, 0.4);
    ctx.stroke();

    // Soft window dots top-left of right card
    const dotY = rightCardY + 28;
    [0, 1, 2].forEach((idx) => {
      ctx.beginPath();
      ctx.arc(rightCardX + 28 + idx * 18, dotY, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = hexWithAlpha(card.textColor, 0.24);
      ctx.fill();
    });
    ctx.restore();

    const previewLogoSize = Math.max(logoSize * 1.45, 92);
    const centerX = rightCardX + rightCardW / 2;
    const centerY = rightCardY + rightCardH / 2 + 6;

    const drewLogo = drawLogo(
      ctx,
      card,
      uploadedImg,
      centerX - previewLogoSize / 2,
      centerY - previewLogoSize / 2 - 28,
      previewLogoSize
    );

    const barY = drewLogo ? centerY + previewLogoSize / 2 + 16 : centerY - 24;
    const barWidths = [164, 118, 86];
    barWidths.forEach((w, idx) => {
      ctx.save();
      drawRoundedRectPath(ctx, centerX - w / 2, barY + idx * 22, w, 10, 999);
      ctx.fillStyle =
        idx === 0
          ? card.accentColor
          : hexWithAlpha(card.textColor, idx === 1 ? 0.34 : 0.16);
      ctx.fill();
      ctx.restore();
    });
  } else if (card.template === 'terminal') {
    // Developer-oriented layout with a 14px left accent rail and CLI-prefixed badge (`>`) & footer (`$`).
    ctx.fillStyle = card.accentColor;
    ctx.fillRect(0, 0, 14, OG_HEIGHT);

    const contentX = SAFE_MARGIN + 22;
    const contentW = OG_WIDTH - contentX - SAFE_MARGIN;

    const hasLogo = drawLogo(ctx, card, uploadedImg, contentX, 62, logoSize);
    const monoTag = effectiveBadge.trim();
    if (monoTag) {
      const tagX = hasLogo ? contentX + logoSize + 20 : contentX;
      const tagY = hasLogo ? 62 + (logoSize - 42) / 2 : 66;
      drawPill(ctx, `> ${monoTag}`, tagX, tagY, card.accentColor, card.textColor, darkBg);
    }

    if (effectiveHeadline.trim()) {
      ctx.font = `700 58px ${fontFamily}`;
      const wrappedHead = wrapTextLines(
        (t) => ctx.measureText(t).width,
        effectiveHeadline,
        contentW,
        3
      );
      headlineTruncated = wrappedHead.truncated;
      ctx.fillStyle = primaryText;
      const headTop = 62 + (hasLogo || monoTag ? Math.max(hasLogo ? logoSize : 42, 42) + 42 : 18);
      const afterHeadY = drawTextBlock(ctx, wrappedHead.lines, contentX, headTop, 70);

      if (effectiveSubtext.trim()) {
        ctx.font = `400 27px ${fontFamily}`;
        const wrappedSub = wrapTextLines(
          (t) => ctx.measureText(t).width,
          effectiveSubtext,
          contentW,
          2
        );
        subtextTruncated = wrappedSub.truncated;
        ctx.fillStyle = mutedText;
        drawTextBlock(ctx, wrappedSub.lines, contentX, afterHeadY + 22, 38);
      }
    }

    if (effectiveFooter.trim()) {
      ctx.font = `600 23px ${getFontFamily('mono')}`;
      ctx.fillStyle = card.accentColor;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`$ ${effectiveFooter.trim()}`, contentX, OG_HEIGHT - SAFE_MARGIN);
    }
  } else if (card.template === 'editorial') {
    // Symmetrically centered layout anchored along `OG_WIDTH / 2`.
    const centerX = OG_WIDTH / 2;
    const maxW = OG_WIDTH - SAFE_MARGIN * 2 - 60;

    let cursorY = 78;
    const hasLogo = drawLogo(ctx, card, uploadedImg, centerX - logoSize / 2, cursorY, logoSize);
    if (hasLogo) {
      cursorY += logoSize + 24;
    }

    if (effectiveBadge.trim()) {
      ctx.font = `600 21px ${getFontFamily('sans')}`;
      const pillW = Math.min(ctx.measureText(effectiveBadge.trim()).width + 40, maxW);
      drawPill(
        ctx,
        effectiveBadge,
        centerX - pillW / 2,
        cursorY,
        card.accentColor,
        card.textColor,
        darkBg
      );
      cursorY += 66;
    } else {
      cursorY += 16;
    }

    if (effectiveHeadline.trim()) {
      ctx.font = `700 60px ${fontFamily}`;
      const wrappedHead = wrapTextLines(
        (t) => ctx.measureText(t).width,
        effectiveHeadline,
        maxW,
        3
      );
      headlineTruncated = wrappedHead.truncated;
      ctx.fillStyle = primaryText;
      const afterHeadY = drawTextBlock(ctx, wrappedHead.lines, centerX, cursorY, 72, 'center');

      if (effectiveSubtext.trim()) {
        ctx.font = `400 26px ${fontFamily}`;
        const wrappedSub = wrapTextLines(
          (t) => ctx.measureText(t).width,
          effectiveSubtext,
          maxW - 60,
          2
        );
        subtextTruncated = wrappedSub.truncated;
        ctx.fillStyle = mutedText;
        drawTextBlock(ctx, wrappedSub.lines, centerX, afterHeadY + 20, 36, 'center');
      }
    }

    if (effectiveFooter.trim()) {
      ctx.font = `600 22px ${getFontFamily('mono')}`;
      ctx.fillStyle = card.accentColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(effectiveFooter.trim(), centerX, OG_HEIGHT - SAFE_MARGIN);
      ctx.textAlign = 'left';
    }
  } else {
    // 'minimal' (default)
    const contentX = SAFE_MARGIN + 10;
    const contentW = OG_WIDTH - contentX * 2;
    const topY = SAFE_MARGIN + 10;

    const hasLogo = drawLogo(ctx, card, uploadedImg, contentX, topY, logoSize);
    if (effectiveBadge.trim()) {
      const pillX = hasLogo ? contentX + logoSize + 20 : contentX;
      const pillY = hasLogo ? topY + (logoSize - 42) / 2 : topY;
      drawPill(ctx, effectiveBadge, pillX, pillY, card.accentColor, card.textColor, darkBg);
    }

    if (effectiveHeadline.trim()) {
      ctx.font = `700 62px ${fontFamily}`;
      const wrappedHead = wrapTextLines(
        (t) => ctx.measureText(t).width,
        effectiveHeadline,
        contentW,
        3
      );
      headlineTruncated = wrappedHead.truncated;
      ctx.fillStyle = primaryText;
      const topGap = hasLogo || effectiveBadge.trim() ? Math.max(hasLogo ? logoSize : 42, 42) + 42 : 24;
      const afterHeadY = drawTextBlock(ctx, wrappedHead.lines, contentX, topY + topGap, 74);

      if (effectiveSubtext.trim()) {
        ctx.font = `400 28px ${fontFamily}`;
        const wrappedSub = wrapTextLines(
          (t) => ctx.measureText(t).width,
          effectiveSubtext,
          contentW - 60,
          2
        );
        subtextTruncated = wrappedSub.truncated;
        ctx.fillStyle = mutedText;
        drawTextBlock(ctx, wrappedSub.lines, contentX, afterHeadY + 22, 39);
      }
    }

    if (effectiveFooter.trim()) {
      const footerY = OG_HEIGHT - SAFE_MARGIN - 8;
      ctx.fillStyle = card.accentColor;
      ctx.beginPath();
      ctx.arc(contentX + 6, footerY - 11, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `600 23px ${getFontFamily('mono')}`;
      ctx.fillStyle = mutedText;
      ctx.textBaseline = 'bottom';
      ctx.fillText(effectiveFooter.trim(), contentX + 24, footerY);
    }
  }

  if (options.showSafeGuides) {
    drawSafeGuidesOverlay(ctx, darkBg);
  }

  return { headlineTruncated, subtextTruncated };
}
