import type { PlatformPresetId } from '../types/carousel';

/**
 * Appends GA4/DistriDash-compatible attribution query parameters cleanly onto CTA URLs
 * without corrupting existing search params or hash fragments.
 */
export function buildTrackedCtaUrl(
  rawUrl: string,
  platformId: PlatformPresetId,
  deckTitle: string,
  trackWithDistriDash: boolean
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'https://example.com';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!trackWithDistriDash) return withProtocol;

  try {
    const parsed = new URL(withProtocol);
    const source =
      platformId === 'x-thread' || platformId === 'x-grid-2x1'
        ? 'x'
        : platformId.startsWith('instagram')
          ? 'instagram'
          : 'linkedin';
    const slug =
      deckTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 36) || 'carousel';

    parsed.searchParams.set('utm_source', source);
    parsed.searchParams.set('utm_medium', 'carousel');
    parsed.searchParams.set('utm_campaign', slug);
    return parsed.toString();
  } catch {
    return withProtocol;
  }
}

export interface QrMatrix {
  size: number;
  modules: Uint8Array;
}

const qrCache = new Map<string, QrMatrix>();

/**
 * Lazily computes and caches QR boolean matrix locally via `qrcode` (zero server roundtrips).
 */
export async function generateQrMatrix(url: string): Promise<QrMatrix | null> {
  const key = url.trim();
  if (!key) return null;
  const cached = qrCache.get(key);
  if (cached) return cached;

  try {
    const QRCode = await import('qrcode');
    const created = QRCode.create(key, { errorCorrectionLevel: 'M' });
    const matrix: QrMatrix = {
      size: created.modules.size,
      modules: new Uint8Array(created.modules.data),
    };
    qrCache.set(key, matrix);
    return matrix;
  } catch {
    return null;
  }
}
