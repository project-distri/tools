/**
 * @module lib/urlBuilder
 * Destination URL Validator, Protocol Auto-Prefixer & Query/Hash-Preserving UTM Tag Builder.
 *
 * Architectural Role:
 * - Produces the exact canonical URL string baked into the static QR matrix (zero redirect server).
 * - Rejects unsafe schemes (`javascript:`, `data:`, `vbscript:`, `file:`, `mailto:`, `tel:`, `blob:`)
 *   and incomplete hostnames, auto-prefixes `http://` for local dev targets vs `https://` for public
 *   domains, preserves non-UTM query parameters and `#hash` fragments, and strips diacritics/symbols
 *   from UTM tags via `sanitizeUtmTag`.
 */
import type { UtmConfig } from '../types/qr';

const DISALLOWED_SCHEMES_RE = /^(javascript|data|vbscript|file|mailto|tel|blob):/i;
const EXPLICIT_SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//;
const LOCALHOST_HOST_RE = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i;
const MANAGED_UTM_KEYS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
]);

/** Structured validation and URL composition telemetry consumed by `App.tsx` and `QrControls.tsx`. */
export interface UrlBuildResult {
  isValid: boolean;
  error: string | null;
  hasAutoProtocol: boolean;
  finalUrl: string;
  preservedQueryKeys: string[];
  hasHash: boolean;
  hashValue: string;
}

/**
 * Normalizes a UTM field value into clean lowercase URL-safe characters.
 * Strips combining diacritics (`NFKD`), collapses invalid characters into hyphens, and preserves `_` / `-`.
 */
export function sanitizeUtmTag(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
}

/**
 * Validates and constructs the static destination URL encoded inside the QR matrix.
 * Preserves existing non-managed query parameters and trailing `#hash` anchors; when `utm.enabled`
 * is `true`, replaces any stale `utm_*` keys cleanly with sanitized studio values.
 */
export function buildQrTargetUrl(rawUrl: string, utm: UtmConfig): UrlBuildResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      isValid: false,
      error: null,
      hasAutoProtocol: false,
      finalUrl: '',
      preservedQueryKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  if (DISALLOWED_SCHEMES_RE.test(trimmed)) {
    return {
      isValid: false,
      error: 'Enter a valid http:// or https:// web URL.',
      hasAutoProtocol: false,
      finalUrl: '',
      preservedQueryKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  const hasExplicitScheme = EXPLICIT_SCHEME_RE.test(trimmed);
  let candidate = trimmed;
  let hasAutoProtocol = false;

  if (!hasExplicitScheme) {
    // Use plain HTTP for local loopbacks so developers testing local servers don't get broken TLS scans
    const proto = LOCALHOST_HOST_RE.test(trimmed) ? 'http://' : 'https://';
    candidate = `${proto}${trimmed}`;
    hasAutoProtocol = true;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      isValid: false,
      error: 'Check your URL formatting.',
      hasAutoProtocol: false,
      finalUrl: '',
      preservedQueryKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      isValid: false,
      error: 'Only http:// and https:// URLs are supported.',
      hasAutoProtocol: false,
      finalUrl: '',
      preservedQueryKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  const host = parsed.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host.startsWith('[');
  // Require at least one dot on non-local hosts so bare partial words don't trigger premature QR updates
  if (!host || (!isLocal && !host.includes('.'))) {
    return {
      isValid: false,
      error: 'Include a full domain name (e.g. yourdomain.com).',
      hasAutoProtocol: false,
      finalUrl: '',
      preservedQueryKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  const preservedEntries: Array<[string, string]> = [];
  const preservedQueryKeys: string[] = [];

  for (const [key, value] of parsed.searchParams.entries()) {
    // Only strip stale utm_* params when UTM builder is active; keep user's original URL intact otherwise
    if (utm.enabled && MANAGED_UTM_KEYS.has(key.toLowerCase())) {
      continue;
    }
    preservedEntries.push([key, value]);
    if (!preservedQueryKeys.includes(key)) {
      preservedQueryKeys.push(key);
    }
  }

  const params = new URLSearchParams();
  for (const [key, value] of preservedEntries) {
    params.append(key, value);
  }

  if (utm.enabled) {
    const source = sanitizeUtmTag(utm.source);
    const medium = sanitizeUtmTag(utm.medium);
    const campaign = sanitizeUtmTag(utm.campaign);
    const content = sanitizeUtmTag(utm.content);

    if (source) params.set('utm_source', source);
    if (medium) params.set('utm_medium', medium);
    if (campaign) params.set('utm_campaign', campaign);
    if (content) params.set('utm_content', content);
  }

  const queryStr = params.toString();
  const finalUrl = `${parsed.origin}${parsed.pathname}${queryStr ? `?${queryStr}` : ''}${parsed.hash}`;

  return {
    isValid: true,
    error: null,
    hasAutoProtocol,
    finalUrl,
    preservedQueryKeys,
    hasHash: Boolean(parsed.hash),
    hashValue: parsed.hash,
  };
}
