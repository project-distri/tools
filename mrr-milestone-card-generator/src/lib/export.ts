/**
 * @module lib/export
 * 2x Retina Offscreen Canvas PNG Exporter & Safari-Safe Clipboard Copy Helper.
 *
 * Architectural Role:
 * - Awaits `document.fonts.ready` before painting offscreen at `2×` ratio resolution so Inter
 *   and JetBrains Mono metrics never shift mid-export.
 * - Uses Promise-wrapped `ClipboardItem({ 'image/png': renderPngBlob() })` synchronously inside user
 *   click events so Safari iOS/macOS preserves clipboard user-gesture authorization.
 */
import { renderMilestoneCard } from '../engine/cardRenderer';
import { getRatioSpec } from '../presets/ratios';
import type { MilestoneCardState } from '../types/card';

/** Sanitizes founder card title/metric into a safe lowercase PNG filename without extension. */
export function sanitizeExportFilename(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'milestone-card';
}

/**
 * Renders the active card onto an offscreen canvas at `scale` (default `2×` Retina) and encodes to PNG.
 */
export async function renderMilestonePngBlob(
  state: MilestoneCardState,
  uploadedImg: HTMLImageElement | null,
  scale = 2
): Promise<{ blob: Blob; width: number; height: number }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const ratio = getRatioSpec(state.ratioId);
  const width = Math.round(ratio.width * scale);
  const height = Math.round(ratio.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D Canvas export context');
  }

  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  renderMilestoneCard(ctx, state, uploadedImg);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('PNG export encoding failed'))),
      'image/png'
    );
  });

  return { blob, width, height };
}

/** Triggers programmatic file download via temporary Object URL, revoking cleanly after handoff. */
export function triggerPngDownload(blob: Blob, filename: string): void {
  const safeName = `${sanitizeExportFilename(filename)}.png`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Safari-compatible async Clipboard API image copy using Promise-wrapped `ClipboardItem`.
 * Returns `'copied'` on success or `'fallback-needed'` when permissions/browser support block it.
 */
export async function copyPngToClipboardSafe(
  renderBlobPromise: () => Promise<Blob>
): Promise<'copied' | 'fallback-needed'> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    return 'fallback-needed';
  }
  const supportsFn = (ClipboardItem as unknown as { supports?: (m: string) => boolean }).supports;
  if (typeof supportsFn === 'function' && !supportsFn('image/png')) {
    return 'fallback-needed';
  }
  try {
    const item = new ClipboardItem({ 'image/png': renderBlobPromise() });
    await navigator.clipboard.write([item]);
    return 'copied';
  } catch {
    return 'fallback-needed';
  }
}

/** Generic clipboard helper for Companion Post Writer strings & bookmarkable URLs. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard?.writeText(text);
    return true;
  } catch {
    return false;
  }
}
