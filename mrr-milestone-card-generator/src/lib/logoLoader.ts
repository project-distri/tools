/**
 * @module lib/logoLoader
 * Client-Side Product Logo Validation & HTMLImageElement Decoder.
 *
 * Architectural Role:
 * - Reads PNG, JPEG, WebP, or SVG product logos locally via `FileReader` and decodes them
 *   asynchronously into `HTMLImageElement` objects ready for Canvas `drawImage()`.
 * - Guards against oversized (> 4 MB) uploads so `localStorage` state limits aren't exceeded.
 */

const MAX_LOGO_BYTES = 4 * 1024 * 1024;

export function readLogoFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a PNG, JPG, WebP, or SVG image.'));
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      reject(new Error('Logo file is larger than 4 MB. Please use a lighter asset.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to decode logo data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read logo file.'));
    reader.readAsDataURL(file);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode uploaded logo bitmap.'));
    img.src = src;
  });
}
