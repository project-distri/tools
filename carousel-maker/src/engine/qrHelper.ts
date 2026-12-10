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
  if (!trimmed) return '';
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

/**
 * Formats CTA URL cleanly for slide display (strips protocol and noisy UTM params already encoded in QR).
 */
export function formatDisplayCtaUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    const combined = `${parsed.host}${path}`;
    return combined.length > 44 ? `${combined.slice(0, 41)}…` : combined;
  } catch {
    const stripped = trimmed.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return stripped.length > 44 ? `${stripped.slice(0, 41)}…` : stripped;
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
    const mod = (await import('qrcode')) as unknown as {
      create?: (text: string, opts?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }) => {
        modules: { size: number; data: ArrayLike<number> };
      };
      default?: {
        create?: (text: string, opts?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }) => {
          modules: { size: number; data: ArrayLike<number> };
        };
      };
    };
    const createFn = mod.create ?? mod.default?.create;
    if (!createFn) return null;
    const created = createFn(key, { errorCorrectionLevel: 'M' });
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
