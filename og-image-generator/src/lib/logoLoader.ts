/**
 * @module logoLoader
 * @description Client-side brand logo ingestion, SVG intrinsic-dimension normalization,
 * and taint-free Data URL decoding for HTML5 Canvas rendering.
 */

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);

// Caps decoded uploads to keep FileReader memory and localStorage persistence bounded.
const MAX_LOGO_BYTES = 5 * 1024 * 1024; // 5MB

/**
 * Ensures uploaded SVG markup includes explicit numeric `width` and `height` attributes
 * on the root `<svg>` element so `CanvasRenderingContext2D.drawImage()` never reads
 * `naturalWidth === 0` or draws `0×0` in Chromium/Firefox.
 *
 * Infers dimensions from a 4-part `viewBox` when available and falls back to `256×256`.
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

/**
 * Reads a user-selected image `File` completely client-side into a self-contained Data URL.
 *
 * SVGs are normalized and serialized as UTF-8 `data:image/svg+xml;charset=utf-8,...` rather
 * than `blob:` URLs so the logo remains serializable across sessions and keeps the HTML5
 * Canvas origin-clean (avoiding `SecurityError` on `toDataURL()` / `toBlob()`).
 *
 * @throws {Error} When the MIME type is unsupported or the file exceeds `5 MB`.
 */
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
        reject(new Error('Could not read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Decodes a Data URL into an `HTMLImageElement` ready for synchronous Canvas drawing.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode logo image.'));
    img.src = src;
  });
}
