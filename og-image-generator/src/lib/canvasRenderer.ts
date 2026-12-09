import type { CardConfig, FontStyle, LogoRadius, LogoSize } from '../types/socialCard';
import { isDarkColor, parseHexRgb } from './contrast';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
export const SAFE_MARGIN = 56;

export interface WrappedTextResult {
  lines: string[];
  truncated: boolean;
}

/**
 * Pure, testable word-wrapping helper for HTML5 Canvas text blocks.
 * Respects explicit newlines and breaks overly long unspaced words cleanly.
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
    while (last.length > 1 && measureWidth(`${last}…`) > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    clamped[lastIdx] = `${last}…`;
    return { lines: clamped, truncated };
  }

  return { lines, truncated };
}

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
    ctx.fillStyle = card.bgColor1;
    ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);
    const grad = ctx.createRadialGradient(
      OG_WIDTH * 0.8,
      OG_HEIGHT * 0.2,
      40,
      OG_WIDTH * 0.65,
      OG_HEIGHT * 0.4,
      OG_WIDTH * 0.85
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
    460
  );
  accentSheen.addColorStop(0, hexWithAlpha(card.accentColor, 0.22));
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
    ctx.fillStyle = hexWithAlpha(ink, 0.09);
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
    ctx.strokeStyle = hexWithAlpha(ink, 0.07);
    ctx.lineWidth = 1;
    const step = 60;
    ctx.beginPath();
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
      520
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
  ctx.lineWidth = Math.max(3, size * 0.085);
  ctx.lineCap = 'round';
  const pad = size * 0.28;
  const lineW = size - pad * 2;
  ctx.beginPath();
  ctx.moveTo(x + pad, y + size * 0.34);
  ctx.lineTo(x + pad + lineW, y + size * 0.34);
  ctx.moveTo(x + pad, y + size * 0.52);
  ctx.lineTo(x + pad + lineW * 0.72, y + size * 0.52);
  ctx.moveTo(x + pad, y + size * 0.7);
  ctx.lineTo(x + pad + lineW * 0.45, y + size * 0.7);
  ctx.stroke();

  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.arc(x + pad + lineW * 0.86, y + size * 0.7, size * 0.095, 0, Math.PI * 2);
  ctx.fill();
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
  ctx.font = `600 22px ${getFontFamily('sans')}`;
  const label = text.trim();
  const metrics = ctx.measureText(label);
  const padX = 20;
  const pillW = Math.min(metrics.width + padX * 2, OG_WIDTH - SAFE_MARGIN * 2);
  const pillH = 44;

  drawRoundedRectPath(ctx, x, y, pillW, pillH, 999);
  ctx.fillStyle = hexWithAlpha(accentColor, isDarkBg ? 0.22 : 0.14);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = hexWithAlpha(accentColor, isDarkBg ? 0.55 : 0.35);
  ctx.stroke();

  ctx.fillStyle = isDarkBg ? '#ffffff' : textColor;
  ctx.textBaseline = 'middle';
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

  ctx.font = '600 16px ui-monospace, monospace';
  ctx.fillStyle = isDarkBg ? 'rgba(165, 180, 252, 0.9)' : 'rgba(67, 56, 202, 0.9)';
  ctx.textBaseline = 'top';
  ctx.fillText('SAFE ZONE (56px margin · 1200×630)', SAFE_MARGIN + 12, SAFE_MARGIN + 10);
  ctx.restore();
}

export interface RenderCardResult {
  headlineTruncated: boolean;
  subtextTruncated: boolean;
}

/**
 * Renders the 1200x630 social card onto an HTML5 Canvas 2D context.
 */
export function renderSocialCardToCanvas(
  ctx: CanvasRenderingContext2D,
  card: CardConfig,
  uploadedImg: HTMLImageElement | null,
  options: { showSafeGuides?: boolean } = {}
): RenderCardResult {
  ctx.clearRect(0, 0, OG_WIDTH, OG_HEIGHT);
  drawBackground(ctx, card);
  drawPattern(ctx, card);

  const darkBg = isDarkColor(card.bgColor1);
  const fontFamily = getFontFamily(card.fontStyle);
  const mutedText = hexWithAlpha(card.textColor, 0.78);
  const logoSize = getLogoPixelSize(card.logoSize);

  let headlineTruncated = false;
  let subtextTruncated = false;

  if (card.template === 'framed') {
    const pad = 44;
    const frameX = pad;
    const frameY = pad;
    const frameW = OG_WIDTH - pad * 2;
    const frameH = OG_HEIGHT - pad * 2;

    // Subtle elevated inner card
    ctx.save();
    drawRoundedRectPath(ctx, frameX, frameY, frameW, frameH, 28);
    ctx.fillStyle = darkBg ? 'rgba(9, 9, 11, 0.72)' : 'rgba(255, 255, 255, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hexWithAlpha(card.accentColor, 0.45);
    ctx.stroke();
    ctx.restore();

    const innerLeft = frameX + 52;
    const innerWidth = frameW - 104;
    const topY = frameY + 46;

    const hasLogo = drawLogo(ctx, card, uploadedImg, innerLeft, topY, logoSize);
    if (card.badge.trim()) {
      const pillX = hasLogo ? innerLeft + logoSize + 20 : innerLeft;
      const pillY = hasLogo ? topY + (logoSize - 44) / 2 : topY;
      drawPill(ctx, card.badge, pillX, pillY, card.accentColor, card.textColor, darkBg);
    }

    const headFontSize = 54;
    ctx.font = `700 ${headFontSize}px ${fontFamily}`;
    const wrappedHead = wrapTextLines(
      (t) => ctx.measureText(t).width,
      card.headline || 'Your Headline Goes Here',
      innerWidth,
      3
    );
    headlineTruncated = wrappedHead.truncated;
    ctx.fillStyle = card.textColor;
    const contentTop = topY + Math.max(hasLogo ? logoSize : 44, 44) + 34;
    const afterHeadY = drawTextBlock(ctx, wrappedHead.lines, innerLeft, contentTop, 66);

    if (card.subtext.trim()) {
      ctx.font = `400 26px ${fontFamily}`;
      const wrappedSub = wrapTextLines(
        (t) => ctx.measureText(t).width,
        card.subtext,
        innerWidth,
        2
      );
      subtextTruncated = wrappedSub.truncated;
      ctx.fillStyle = mutedText;
      drawTextBlock(ctx, wrappedSub.lines, innerLeft, afterHeadY + 18, 36);
    }

    if (card.footerBrand.trim()) {
      ctx.font = `600 22px ${getFontFamily('mono')}`;
      ctx.fillStyle = card.accentColor;
      ctx.textBaseline = 'bottom';
      ctx.fillText(card.footerBrand.trim(), innerLeft, frameY + frameH - 36);
    }
  } else if (card.template === 'split') {
    const leftX = SAFE_MARGIN + 8;
    const leftWidth = 650;
    const rightCardX = 760;
    const rightCardY = 64;
    const rightCardW = OG_WIDTH - rightCardX - SAFE_MARGIN;
    const rightCardH = OG_HEIGHT - 128;

    // Top badge
    const hasBadge = Boolean(card.badge.trim());
    if (hasBadge) {
      drawPill(ctx, card.badge, leftX, 74, card.accentColor, card.textColor, darkBg);
    }

    // Headline
    ctx.font = `700 54px ${fontFamily}`;
    const wrappedHead = wrapTextLines(
      (t) => ctx.measureText(t).width,
      card.headline || 'Your Headline Goes Here',
      leftWidth,
      4
    );
    headlineTruncated = wrappedHead.truncated;
    ctx.fillStyle = card.textColor;
    const afterHeadY = drawTextBlock(
      ctx,
      wrappedHead.lines,
      leftX,
      hasBadge ? 148 : 88,
      66
    );

    if (card.subtext.trim()) {
      ctx.font = `400 25px ${fontFamily}`;
      const wrappedSub = wrapTextLines(
        (t) => ctx.measureText(t).width,
        card.subtext,
        leftWidth,
        3
      );
      subtextTruncated = wrappedSub.truncated;
      ctx.fillStyle = mutedText;
      drawTextBlock(ctx, wrappedSub.lines, leftX, afterHeadY + 20, 35);
    }

    if (card.footerBrand.trim()) {
      ctx.font = `600 22px ${getFontFamily('mono')}`;
      ctx.fillStyle = mutedText;
      ctx.textBaseline = 'bottom';
      ctx.fillText(card.footerBrand.trim(), leftX, OG_HEIGHT - SAFE_MARGIN);
    }

    // Right accent panel
    ctx.save();
    drawRoundedRectPath(ctx, rightCardX, rightCardY, rightCardW, rightCardH, 28);
    ctx.fillStyle = darkBg ? 'rgba(255,255,255,0.06)' : 'rgba(9,9,11,0.05)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hexWithAlpha(card.accentColor, 0.45);
    ctx.stroke();
    ctx.restore();

    const previewLogoSize = Math.max(logoSize * 1.45, 92);
    const centerX = rightCardX + rightCardW / 2;
    const centerY = rightCardY + rightCardH / 2;

    const drewLogo = drawLogo(
      ctx,
      card,
      uploadedImg,
      centerX - previewLogoSize / 2,
      centerY - previewLogoSize / 2 - 30,
      previewLogoSize
    );

    // Decorative signal bars in right panel
    const barY = drewLogo ? centerY + previewLogoSize / 2 + 12 : centerY - 24;
    const barWidths = [160, 120, 90];
    barWidths.forEach((w, idx) => {
      ctx.save();
      drawRoundedRectPath(ctx, centerX - w / 2, barY + idx * 22, w, 10, 999);
      ctx.fillStyle =
        idx === 0
          ? card.accentColor
          : hexWithAlpha(card.textColor, idx === 1 ? 0.35 : 0.18);
      ctx.fill();
      ctx.restore();
    });
  } else if (card.template === 'terminal') {
    // Left vertical accent rail
    ctx.fillStyle = card.accentColor;
    ctx.fillRect(0, 0, 14, OG_HEIGHT);

    const contentX = SAFE_MARGIN + 22;
    const contentW = OG_WIDTH - contentX - SAFE_MARGIN;

    // Top bar: Logo + monospace badge
    const hasLogo = drawLogo(ctx, card, uploadedImg, contentX, 62, logoSize);
    const monoTag = card.badge.trim() || 'READY TO SHIP';
    ctx.font = `600 20px ${getFontFamily('mono')}`;
    const tagX = hasLogo ? contentX + logoSize + 20 : contentX;
    const tagY = hasLogo ? 62 + (logoSize - 38) / 2 : 66;
    drawPill(ctx, `> ${monoTag}`, tagX, tagY, card.accentColor, card.textColor, darkBg);

    // Headline
    ctx.font = `700 58px ${fontFamily}`;
    const wrappedHead = wrapTextLines(
      (t) => ctx.measureText(t).width,
      card.headline || 'Your Headline Goes Here',
      contentW,
      3
    );
    headlineTruncated = wrappedHead.truncated;
    ctx.fillStyle = card.textColor;
    const headTop = 62 + Math.max(hasLogo ? logoSize : 44, 44) + 42;
    const afterHeadY = drawTextBlock(ctx, wrappedHead.lines, contentX, headTop, 70);

    if (card.subtext.trim()) {
      ctx.font = `400 27px ${fontFamily}`;
      const wrappedSub = wrapTextLines(
        (t) => ctx.measureText(t).width,
        card.subtext,
        contentW,
        2
      );
      subtextTruncated = wrappedSub.truncated;
      ctx.fillStyle = mutedText;
      drawTextBlock(ctx, wrappedSub.lines, contentX, afterHeadY + 22, 38);
    }

    if (card.footerBrand.trim()) {
      ctx.font = `600 23px ${getFontFamily('mono')}`;
      ctx.fillStyle = card.accentColor;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`$ ${card.footerBrand.trim()}`, contentX, OG_HEIGHT - SAFE_MARGIN);
    }
  } else if (card.template === 'editorial') {
    const centerX = OG_WIDTH / 2;
    const maxW = OG_WIDTH - SAFE_MARGIN * 2 - 60;

    let cursorY = 78;
    const hasLogo = drawLogo(ctx, card, uploadedImg, centerX - logoSize / 2, cursorY, logoSize);
    if (hasLogo) {
      cursorY += logoSize + 24;
    }

    if (card.badge.trim()) {
      ctx.font = `600 22px ${getFontFamily('sans')}`;
      const pillW = Math.min(ctx.measureText(card.badge.trim()).width + 40, maxW);
      drawPill(ctx, card.badge, centerX - pillW / 2, cursorY, card.accentColor, card.textColor, darkBg);
      cursorY += 68;
    } else {
      cursorY += 16;
    }

    ctx.font = `700 60px ${fontFamily}`;
    const wrappedHead = wrapTextLines(
      (t) => ctx.measureText(t).width,
      card.headline || 'Your Headline Goes Here',
      maxW,
      3
    );
    headlineTruncated = wrappedHead.truncated;
    ctx.fillStyle = card.textColor;
    const afterHeadY = drawTextBlock(ctx, wrappedHead.lines, centerX, cursorY, 72, 'center');

    if (card.subtext.trim()) {
      ctx.font = `400 26px ${fontFamily}`;
      const wrappedSub = wrapTextLines((t) => ctx.measureText(t).width, card.subtext, maxW - 60, 2);
      subtextTruncated = wrappedSub.truncated;
      ctx.fillStyle = mutedText;
      drawTextBlock(ctx, wrappedSub.lines, centerX, afterHeadY + 20, 36, 'center');
    }

    if (card.footerBrand.trim()) {
      ctx.font = `600 22px ${getFontFamily('mono')}`;
      ctx.fillStyle = card.accentColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(card.footerBrand.trim(), centerX, OG_HEIGHT - SAFE_MARGIN);
      ctx.textAlign = 'left';
    }
  } else {
    // 'minimal' (default)
    const contentX = SAFE_MARGIN + 10;
    const contentW = OG_WIDTH - contentX * 2;
    const topY = SAFE_MARGIN + 10;

    const hasLogo = drawLogo(ctx, card, uploadedImg, contentX, topY, logoSize);
    if (card.badge.trim()) {
      const pillX = hasLogo ? contentX + logoSize + 20 : contentX;
      const pillY = hasLogo ? topY + (logoSize - 44) / 2 : topY;
      drawPill(ctx, card.badge, pillX, pillY, card.accentColor, card.textColor, darkBg);
    }

    ctx.font = `700 62px ${fontFamily}`;
    const wrappedHead = wrapTextLines(
      (t) => ctx.measureText(t).width,
      card.headline || 'Your Headline Goes Here',
      contentW,
      3
    );
    headlineTruncated = wrappedHead.truncated;
    ctx.fillStyle = card.textColor;
    const headTop = topY + Math.max(hasLogo ? logoSize : 44, 44) + 40;
    const afterHeadY = drawTextBlock(ctx, wrappedHead.lines, contentX, headTop, 74);

    if (card.subtext.trim()) {
      ctx.font = `400 28px ${fontFamily}`;
      const wrappedSub = wrapTextLines(
        (t) => ctx.measureText(t).width,
        card.subtext,
        contentW - 60,
        2
      );
      subtextTruncated = wrappedSub.truncated;
      ctx.fillStyle = mutedText;
      drawTextBlock(ctx, wrappedSub.lines, contentX, afterHeadY + 22, 39);
    }

    // Bottom footer bar with subtle accent dot
    if (card.footerBrand.trim()) {
      const footerY = OG_HEIGHT - SAFE_MARGIN - 8;
      ctx.fillStyle = card.accentColor;
      ctx.beginPath();
      ctx.arc(contentX + 6, footerY - 11, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `600 23px ${getFontFamily('mono')}`;
      ctx.fillStyle = mutedText;
      ctx.textBaseline = 'bottom';
      ctx.fillText(card.footerBrand.trim(), contentX + 24, footerY);
    }
  }

  if (options.showSafeGuides) {
    drawSafeGuidesOverlay(ctx, darkBg);
  }

  return { headlineTruncated, subtextTruncated };
}
