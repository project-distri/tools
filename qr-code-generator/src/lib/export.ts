/**
 * @module lib/export
 * Unified SVG/PNG Renderer, Clipboard Copy, and 512px RGBA Pixel Buffer Extractor for Stress Verification.
 */
import QRCodeStyling from 'qr-code-styling';
import type { QrStyleConfig } from '../types/qr';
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
  const canvas = document.createElement('canvas');
  canvas.width = sizePx;
  canvas.height = sizePx;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for verification');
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
    return ctx.getImageData(0, 0, sizePx, sizePx).data;
  }

  // Render classic vector QR via qr-code-styling onto a PNG blob, then decode cleanly onto offscreen canvas
  const options = buildQrStylingOptions(encodedUrl, style, sizePx, 'canvas');
  const instance = new QRCodeStyling(options);
  const raw = await instance.getRawData('png');
  if (!raw) {
    throw new Error('Could not rasterize QR symbol for verification');
  }
  const blob = raw instanceof Blob ? raw : new Blob([new Uint8Array(raw)], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(url);
    if (!img) throw new Error('Raster image decode failed');
    ctx.fillStyle = style.bgColor || '#ffffff';
    ctx.fillRect(0, 0, sizePx, sizePx);
    ctx.drawImage(img, 0, 0, sizePx, sizePx);
    return ctx.getImageData(0, 0, sizePx, sizePx).data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function renderQrBlob(
  encodedUrl: string,
  style: QrStyleConfig,
  sizePx: number,
  extension: 'svg' | 'png'
): Promise<Blob | null> {
  if (style.renderMode === 'photo') {
    const canvas = document.createElement('canvas');
    canvas.width = sizePx;
    canvas.height = sizePx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const { photoImg, logoImg } = await resolveStyleBitmaps(style);
    renderPhotoQrToCanvas(ctx, {
      encodedData: encodedUrl,
      style,
      sizePx,
      photoImg,
      logoImg,
    });

    if (extension === 'svg') {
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
