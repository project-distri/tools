/**
 * @module engine/qrHelper
 *
 * CTA URL normalization, DistriDash/GA4 UTM attribution tagging, display truncation,
 * and client-side QR matrix generation.
 *
 * Role in app pipeline:
 * - Invoked by `engine/slideRenderer.ts` when composing `'cta-qr'` slides (to generate
 *   the tracked QR payload via `buildTrackedCtaUrl` + `generateQrMatrix`, and the clean
 *   card caption URL via `formatDisplayCtaUrl`).
 * - Can also be precomputed by live preview hosts and passed via `precomputedQr` so
 *   Canvas renders stay synchronous across slider drags.
 *
 * Inputs / Outputs:
 * - Pure URL string transformers (`buildTrackedCtaUrl`, `formatDisplayCtaUrl`).
 * - Async `generateQrMatrix(url)` returning `{ size, modules: Uint8Array }` or `null`.
 *
 * Critical invariants & gotchas:
 * - `buildTrackedCtaUrl` delegates query encoding to the WHATWG `URL` parser so existing
 *   query parameters and `#hash` fragments are preserved without string concatenation bugs.
 * - `generateQrMatrix` dynamically `import('qrcode')` (handling both ESM named `create`
 *   and CommonJS `default.create` bundler shapes) with error-correction level `'M'` (15%)
 *   and memoizes results in `qrCache` keyed by trimmed URL string.
 * - `QrMatrix.modules` is a row-major `Uint8Array` of length `size * size` where non-zero
 *   entries denote dark QR modules (`modules[row * size + col]`).
 */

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
  // Prepend https:// if user entered a bare domain like `distridash.com`
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!trackWithDistriDash) return withProtocol;

  try {
    const parsed = new URL(withProtocol);
    // Collapse platform variants into canonical `utm_source` channel names
    const source =
      platformId === 'x-thread' || platformId === 'x-grid-2x1'
        ? 'x'
        : platformId.startsWith('instagram')
          ? 'instagram'
          : 'linkedin';
    // Sanitize deck title into a <=36-char snake_case `utm_campaign` identifier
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
    // Return normalized protocol URL untouched if URL constructor rejects invalid characters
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
    // Strip root trailing `/` while preserving deeper path segments, dropping `?query` / `#hash`
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    const combined = `${parsed.host}${path}`;
    return combined.length > 44 ? `${combined.slice(0, 41)}…` : combined;
  } catch {
    const stripped = trimmed.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return stripped.length > 44 ? `${stripped.slice(0, 41)}…` : stripped;
  }
}

/**
 * Square row-major boolean bitmap representing a generated QR symbol.
 */
export interface QrMatrix {
  /** Number of QR modules along one edge (width === height === `size`). */
  size: number;
  /** Row-major module array (`length === size * size`; truthy values indicate dark modules). */
  modules: Uint8Array;
}

/** Session-wide memoization cache keyed by trimmed URL string to avoid redundant QR encoding. */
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
    // Dynamic import keeps the QR encoder out of the initial critical-path bundle;
    // support both ESM named exports and CJS default interop shapes across Vite/Vitest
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
    // Error-correction level 'M' (~15% damage recovery) balances dense module scan reliability vs QR size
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
