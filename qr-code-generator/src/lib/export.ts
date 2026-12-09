import QRCodeStyling from 'qr-code-styling';
import type { QrStyleConfig } from '../types/qr';
import { buildQrStylingOptions } from './qrOptions';

function cleanFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\.(png|svg)$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'qr-code';
}

async function renderQrBlob(
  encodedUrl: string,
  style: QrStyleConfig,
  sizePx: number,
  extension: 'svg' | 'png'
): Promise<Blob | null> {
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
  URL.revokeObjectURL(objectUrl);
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
    const blob = await renderQrBlob(encodedUrl, style, sizePx, 'png');
    if (!blob) {
      return false;
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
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
