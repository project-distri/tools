/**
 * @module export
 * @description Client-side PNG download and clipboard export helpers with graceful
 * fallbacks for non-secure contexts and sandboxed iframe embeds.
 */

/**
 * Exports an HTML5 `<canvas>` as a sanitized `*.png` download completely client-side.
 *
 * @param canvas - Rendered `1200×630` canvas element.
 * @param filenameSlug - User-provided filename slug (with or without `.png`); defaults to `'og-image'`.
 * @returns `true` if PNG blob encoding succeeded and download was triggered.
 */
export async function downloadCanvasAsPng(
  canvas: HTMLCanvasElement,
  filenameSlug: string
): Promise<boolean> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), 'image/png')
  );
  if (!blob) {
    return false;
  }

  // Strip user-typed `.png` suffix and unsafe path characters before building download name.
  const cleanedName = filenameSlug
    .trim()
    .replace(/\.png$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const finalName = `${cleanedName || 'og-image'}.png`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}

/**
 * Copies plain text to the system clipboard using the async Clipboard API when available,
 * falling back to an offscreen `<textarea>` + `document.execCommand('copy')` when blocked
 * by HTTP origins or restrictive iframe permissions.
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
