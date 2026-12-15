/**
 * @module lib/logoLoader
 * Client-Side Center Brand Logo & Photo QR Backdrop Loader, SVG Dimension Normalizer,
 * and Canvas Bitmap Resizer (`<= 1024px` downscaling for oversized camera photos).
 */
const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);

const MAX_LOGO_BYTES = 5 * 1024 * 1024; // 5MB

/** Generates an inline SVG DistriDash spark emblem tinted to match the active QR accent ink. */
export function createSampleCenterLogoDataUrl(accentHex: string): string {
  const safeHex = /^#[0-9a-fA-F]{3,6}$/.test(accentHex) ? accentHex : '#4f46e5';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="36" fill="${safeHex}"/><path d="M44 98 L70 64 L94 84 L116 54" stroke="#ffffff" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Ensures SVG files include explicit numeric width/height attributes for reliable Canvas export.
 */
export function normalizeSvgMarkup(svgText: string): string {
  const hasWidth = /<svg\b[^>]*\bwidth\s*=/i.test(svgText);
  const hasHeight = /<svg\b[^>]*\bheight\s*=/i.test(svgText);
  if (hasWidth && hasHeight) {
    return svgText;
  }

  let fallbackWidth = '256';
  let fallbackHeight = '256';
  const viewBoxMatch = svgText.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  if (viewBoxMatch?.[1]) {
    const parts = viewBoxMatch[1].trim().split(/[\s,]+/);
    if (parts.length === 4) {
      const w = Number(parts[2]);
      const h = Number(parts[3]);
      if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
        fallbackWidth = String(w);
        fallbackHeight = String(h);
      }
    }
  }

  return svgText.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
    const addW = hasWidth ? '' : ` width="${fallbackWidth}"`;
    const addH = hasHeight ? '' : ` height="${fallbackHeight}"`;
    return `<svg${attrs}${addW}${addH}>`;
  });
}

/** Validates and converts user-uploaded center logo files (PNG/JPG/WebP/SVG <= 5MB) into Data URLs. */
export async function readLogoFileToDataUrl(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Upload a PNG, JPG, WebP, or SVG logo.');
  }
  if (file.size > MAX_LOGO_BYTES) {
    throw new Error('Logo file must be 5 MB or smaller.');
  }

  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    const normalized = normalizeSvgMarkup(text);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalized)}`;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read logo file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read logo file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Decodes any DataURL/URL string safely into an HTMLImageElement for HTML5 Canvas composition.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (!src || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Reads a user-selected Photo QR background image (`<= 12 MB`), downscaling oversized camera files
 * cleanly to `<= 1024px` max dimension so live Canvas halftone blending stays instantaneous and safe.
 */
export async function readPhotoFileToDataUrl(file: File): Promise<string> {
  const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
  if (!allowed.has(file.type)) {
    throw new Error('Upload a PNG, JPG, WebP, or SVG image for Photo QR.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Background image must be 12 MB or smaller.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Could not read image file.'));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/svg+xml' || typeof document === 'undefined') {
    return rawDataUrl;
  }

  const img = await loadImageElement(rawDataUrl);
  if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) {
    return rawDataUrl;
  }

  const maxSide = 1024;
  if (img.naturalWidth <= maxSide && img.naturalHeight <= maxSide) {
    return rawDataUrl;
  }

  const scale = maxSide / Math.max(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.88);
}
