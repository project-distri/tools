/**
 * @module lib/export
 * Unified SVG/PNG Renderer, Clipboard Copy, and 512px RGBA Pixel Buffer Extractor for Stress Verification.
 */
import QRCodeStyling from 'qr-code-styling';
import type { PreviewCardCopy, QrStyleConfig } from '../types/qr';
import {
  buildEmbeddedPhotoQrSvgString,
  renderPhotoQrToCanvas,
} from './halftoneQrRenderer';
import { createSampleCenterLogoDataUrl, loadImageElement } from './logoLoader';
import type { QrMatrixSnapshot } from './matrixAnalyzer';
import { buildQrStylingOptions } from './qrOptions';

function cleanFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\.(png|svg)$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'qr-code';
}

async function resolveStyleBitmaps(style: QrStyleConfig): Promise<{
  photoImg: HTMLImageElement | null;
  logoImg: HTMLImageElement | null;
}> {
  const logoSrc =
    style.logoMode === 'uploaded' && style.uploadedLogoDataUrl
      ? style.uploadedLogoDataUrl
      : style.logoMode === 'sample'
        ? createSampleCenterLogoDataUrl(style.renderMode === 'photo' ? style.photoDarkTint : style.fgColor)
        : '';

  const [photoImg, logoImg] = await Promise.all([
    style.renderMode === 'photo' && style.photoDataUrl
      ? loadImageElement(style.photoDataUrl)
      : Promise.resolve(null),
    logoSrc ? loadImageElement(logoSrc) : Promise.resolve(null),
  ]);

  return { photoImg, logoImg };
}

/** Renders Classic OR Photo QR onto a crisp offscreen square HTMLCanvasElement. */
async function renderQrToCanvas(
  encodedUrl: string,
  style: QrStyleConfig,
  sizePx: number,
  snapshot?: QrMatrixSnapshot
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = sizePx;
  canvas.height = sizePx;
  // Request read-back-friendly backing store because verify buffer extraction calls getImageData
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  if (style.renderMode === 'photo') {
    const { photoImg, logoImg } = await resolveStyleBitmaps(style);
    renderPhotoQrToCanvas(ctx, {
      encodedData: encodedUrl,
      style,
      sizePx,
      photoImg,
      logoImg,
      snapshot,
    });
    return canvas;
  }

  const options = buildQrStylingOptions(encodedUrl, style, sizePx, 'canvas');
  const instance = new QRCodeStyling(options);
  const raw = await instance.getRawData('png');
  if (!raw) {
    throw new Error('Could not rasterize QR symbol');
  }
  const blob = raw instanceof Blob ? raw : new Blob([new Uint8Array(raw)], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(url);
    if (!img) throw new Error('Raster image decode failed');
    ctx.fillStyle = style.bgColor || '#ffffff';
    ctx.fillRect(0, 0, sizePx, sizePx);
    ctx.drawImage(img, 0, 0, sizePx, sizePx);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Renders the current classic OR Photo QR symbol onto a `sizePx × sizePx` offscreen Canvas and extracts
 * exact RGBA pixels for the closed-loop 6-axis `jsQR` stress verifier.
 */
export async function renderQrToRgbaForVerification(
  encodedUrl: string,
  style: QrStyleConfig,
  sizePx: number,
  snapshot: QrMatrixSnapshot
): Promise<Uint8ClampedArray> {
  const canvas = await renderQrToCanvas(encodedUrl, style, sizePx, snapshot);
  // Request read-back-friendly backing store because verify buffer extraction calls getImageData
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for verification');
  }
  return ctx.getImageData(0, 0, sizePx, sizePx).data;
}

async function renderQrBlob(
  encodedUrl: string,
  style: QrStyleConfig,
  sizePx: number,
  extension: 'svg' | 'png'
): Promise<Blob | null> {
  if (style.renderMode === 'photo') {
    const canvas = await renderQrToCanvas(encodedUrl, style, sizePx);

    if (extension === 'svg') {
      // Photo QR uses pixel-blended halftone art, so wrap the high-res raster inside an SVG viewport
      const pngUrl = canvas.toDataURL('image/png');
      const svgMarkup = buildEmbeddedPhotoQrSvgString(pngUrl, sizePx);
      return new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    }

    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  const options = buildQrStylingOptions(
    encodedUrl,
    style,
    sizePx,
    extension === 'svg' ? 'svg' : 'canvas'
  );
  const instance = new QRCodeStyling(options);
  const raw = await instance.getRawData(extension);
  if (!raw) {
    return null;
  }
  return raw instanceof Blob ? raw : new Blob([new Uint8Array(raw)]);
}

/** Interpolates `{domain}` template tokens cleanly while preserving fallback text. */
export function formatCardTemplateText(template: string, domain: string): string {
  return template.replace(/\{domain\}/gi, domain);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = words[0]!;
  for (let i = 1; i < words.length; i++) {
    const candidate = `${line} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = words[i]!;
    }
  }
  lines.push(line);
  return lines;
}

function roundRectClip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

/**
 * Exports a crisp standalone Keynote Slide (`1600×900`) or Print Flyer (`1080×1350`) PNG
 * containing the user's edited card copy alongside the rendered Classic or Photo QR code.
 */
export async function downloadFramedCardPng(options: {
  context: 'slide' | 'flyer';
  encodedUrl: string;
  style: QrStyleConfig;
  cardCopy: PreviewCardCopy;
  filename: string;
}): Promise<boolean> {
  const { context, encodedUrl, style, cardCopy, filename } = options;
  let host = 'yourdomain.com';
  try {
    host = new URL(encodedUrl).hostname.replace(/^www\./, '');
  } catch {
    host = 'yourdomain.com';
  }

  const qrSize = context === 'slide' ? 520 : 620;
  const qrCanvas = await renderQrToCanvas(encodedUrl, style, qrSize);
  const frameBg =
    style.renderMode === 'photo' ? style.photoLightTint || '#ffffff' : style.bgColor || '#ffffff';

  const out = document.createElement('canvas');
  if (context === 'slide') {
    out.width = 1600;
    out.height = 900;
  } else {
    out.width = 1080;
    out.height = 1350;
  }
  const ctx = out.getContext('2d');
  if (!ctx) return false;

  if (context === 'slide') {
    const grad = ctx.createLinearGradient(0, 0, out.width, out.height);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.5, '#18181b');
    grad.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, out.width, out.height);

    // Subtle ambient glow
    const glow = ctx.createRadialGradient(1220, 450, 40, 1220, 450, 520);
    glow.addColorStop(0, 'rgba(99, 102, 241, 0.22)');
    glow.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, out.width, out.height);

    const padX = 110;
    const textMaxW = 740;
    const badge = formatCardTemplateText(cardCopy.slideBadge || 'Keynote Slide', host).toUpperCase();
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    const badgeW = Math.min(540, ctx.measureText(badge).width + 48);
    ctx.fillStyle = 'rgba(99, 102, 241, 0.22)';
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.45)';
    ctx.lineWidth = 2;
    roundRectClip(ctx, padX, 190, badgeW, 50, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#c7d2fe';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, padX + 24, 215, badgeW - 48);

    // Headline
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'top';
    ctx.font = '800 66px Inter, system-ui, sans-serif';
    const headLines = wrapCanvasText(
      ctx,
      formatCardTemplateText(cardCopy.slideHeadline || 'Try the live demo right now', host),
      textMaxW
    ).slice(0, 4);
    let cursorY = 286;
    for (const line of headLines) {
      ctx.fillText(line, padX, cursorY, textMaxW);
      cursorY += 80;
    }

    // Subtitle
    ctx.fillStyle = '#d4d4d8';
    ctx.font = '400 32px Inter, system-ui, sans-serif';
    const subLines = wrapCanvasText(
      ctx,
      formatCardTemplateText(cardCopy.slideSubtitle || `Point your phone camera at the QR code to open ${host}`, host),
      textMaxW
    ).slice(0, 4);
    cursorY += 20;
    for (const line of subLines) {
      ctx.fillText(line, padX, cursorY, textMaxW);
      cursorY += 46;
    }

    // Right QR Card
    // Full-bleed Photo QR extends artwork to the outer edge, so omit the extra card plate padding
    const cardPad = style.renderMode === 'photo' && style.photoBleedMargin ? 0 : 28;
    const plateSize = qrSize + cardPad * 2;
    const rx = out.width - padX - plateSize;
    const ry = (out.height - plateSize) / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 44;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = frameBg;
    roundRectClip(ctx, rx, ry, plateSize, plateSize, 32);
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectClip(ctx, rx + cardPad, ry + cardPad, qrSize, qrSize, cardPad === 0 ? 32 : 20);
    ctx.clip();
    ctx.drawImage(qrCanvas, rx + cardPad, ry + cardPad, qrSize, qrSize);
    ctx.restore();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#4f46e5';
    ctx.font = '700 28px Inter, system-ui, sans-serif';
    ctx.fillText(
      formatCardTemplateText(cardCopy.flyerBadge || 'Scan To Open', host).toUpperCase(),
      out.width / 2,
      118,
      out.width - 140
    );

    ctx.fillStyle = '#09090b';
    ctx.font = '700 44px Inter, system-ui, sans-serif';
    ctx.fillText(host, out.width / 2, 174, out.width - 140);

    // Full-bleed Photo QR extends artwork to the outer edge, so omit the extra card plate padding
    const cardPad = style.renderMode === 'photo' && style.photoBleedMargin ? 0 : 28;
    const plateSize = qrSize + cardPad * 2;
    const rx = (out.width - plateSize) / 2;
    const ry = 290;

    ctx.save();
    ctx.fillStyle = frameBg;
    ctx.strokeStyle = '#e4e4e7';
    ctx.lineWidth = 3;
    roundRectClip(ctx, rx, ry, plateSize, plateSize, 32);
    ctx.fill();
    if (cardPad > 0) ctx.stroke();
    ctx.restore();

    ctx.save();
    roundRectClip(ctx, rx + cardPad, ry + cardPad, qrSize, qrSize, cardPad === 0 ? 32 : 20);
    ctx.clip();
    ctx.drawImage(qrCanvas, rx + cardPad, ry + cardPad, qrSize, qrSize);
    ctx.restore();

    ctx.fillStyle = '#71717a';
    ctx.font = '500 30px Inter, system-ui, sans-serif';
    const subLines = wrapCanvasText(
      ctx,
      formatCardTemplateText(cardCopy.flyerSubtitle || 'Direct link · Never expires', host),
      out.width - 160
    ).slice(0, 3);
    let cy = ry + plateSize + 64;
    for (const line of subLines) {
      ctx.fillText(line, out.width / 2, cy, out.width - 160);
      cy += 42;
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => out.toBlob((b) => resolve(b), 'image/png'));
  if (!blob) return false;
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `${cleanFilename(filename)}-${context}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Delay revocation slightly so Chromium/Safari finish initiating the async download stream
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1200);
  return true;
}

/**
 * Renders the active Classic or Photo QR code to a `Blob` (`svg` or `png`) and triggers a browser download.
 */
export async function downloadQrFile(
  encodedUrl: string,
  style: QrStyleConfig,
  sizePx: number,
  filename: string,
  extension: 'svg' | 'png'
): Promise<boolean> {
  const blob = await renderQrBlob(encodedUrl, style, sizePx, extension);
  if (!blob) {
    return false;
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `${cleanFilename(filename)}.${extension}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1200);
  return true;
}

/**
 * Copies the rendered QR code as `image/png` to the system clipboard.
 * Passes an unresolved PNG `Promise<Blob>` directly into `ClipboardItem` so Safari preserves
 * user-gesture activation across asynchronous canvas rendering.
 */
export async function copyQrPngToClipboard(
  encodedUrl: string,
  style: QrStyleConfig,
  sizePx: number
): Promise<boolean> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    return false;
  }

  try {
    const item = new ClipboardItem({
      'image/png': renderQrBlob(encodedUrl, style, sizePx, 'png').then((b) => {
        if (!b) throw new Error('PNG render failed');
        return b;
      }),
    });
    await navigator.clipboard.write([item]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copies plain text (encoded URL or `#s=` bookmark link) to the clipboard, falling back to an
 * offscreen `readonly` textarea + `document.execCommand('copy')` on non-secure origins or older browsers.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) {
    return false;
  }

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea copy
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
