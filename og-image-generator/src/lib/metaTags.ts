/**
 * @module metaTags
 * @description Open Graph, X (`summary_large_image`), and Next.js App Router `Metadata`
 * validation and code generation helpers with strict attribute/string escaping.
 */
import type { CardConfig, MetaConfig } from '../types/socialCard';

/** Recommended headline budget before X and Google SERP titles begin truncating. */
export const RECOMMENDED_TITLE_LENGTH = 60;

/** Recommended meta description budget before feed unfurls clamp copy. */
export const RECOMMENDED_DESC_LENGTH = 155;

/** Computed metadata values and crawler-readiness warnings produced by {@link inspectMetaTags}. */
export interface MetaValidationResult {
  /** Human-readable warnings for relative URLs, localhost links, or oversized title/description copy. */
  warnings: string[];
  /** Creator handle guaranteed to begin with `@`, or `''` when unset. */
  normalizedHandle: string;
  /** Trimmed card headline or `'Your Page Title'` fallback. */
  effectiveTitle: string;
  /** Trimmed card description copy (may be empty). */
  effectiveDescription: string;
  /** Accessible `og:image:alt` text falling back to `effectiveTitle`. */
  effectiveAlt: string;
}

/**
 * Escapes HTML special characters (`&`, `"`, `<`, `>`) for safe double-quoted
 * HTML attribute and `<title>` interpolation.
 */
export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Escapes backslashes and single quotes for single-quoted TypeScript string literals.
function escapeTsString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Normalizes an X / Twitter handle so non-empty values always start with `@`.
 */
export function normalizeTwitterHandle(handle: string): string {
  const trimmed = handle.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

/**
 * Validates Open Graph & X Card metadata against common social crawler pitfalls
 * (relative `og:image` paths, localhost URLs, and character-length truncation).
 */
export function inspectMetaTags(card: CardConfig, meta: MetaConfig): MetaValidationResult {
  const warnings: string[] = [];
  const effectiveTitle = card.headline.trim() || 'Your Page Title';
  const effectiveDescription = card.subtext.trim();
  const effectiveAlt = meta.imageAlt.trim() || effectiveTitle;
  const normalizedHandle = normalizeTwitterHandle(meta.twitterHandle);

  const imageUrl = meta.imageUrl.trim();
  if (imageUrl && !/^https?:\/\//i.test(imageUrl)) {
    warnings.push(
      'og:image must be a full https:// URL (relative paths like /og-image.png fail on X & LinkedIn).'
    );
  } else if (imageUrl && /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(imageUrl)) {
    warnings.push('Replace localhost with your public domain before deploying.');
  }

  const pageUrl = meta.pageUrl.trim();
  if (pageUrl && !/^https?:\/\//i.test(pageUrl)) {
    warnings.push('Page URL should start with https://.');
  }

  if (card.headline.trim().length > RECOMMENDED_TITLE_LENGTH) {
    warnings.push(
      `Headline is ${card.headline.trim().length} chars (X and Google trim around ${RECOMMENDED_TITLE_LENGTH}–70).`
    );
  }

  if (effectiveDescription.length > RECOMMENDED_DESC_LENGTH) {
    warnings.push(
      `Description is ${effectiveDescription.length} chars (recommended ≤${RECOMMENDED_DESC_LENGTH}).`
    );
  }

  return {
    warnings,
    normalizedHandle,
    effectiveTitle,
    effectiveDescription,
    effectiveAlt,
  };
}

/**
 * Generates ready-to-paste HTML `<head>` Open Graph (`1200×630`) and X `summary_large_image` tags.
 * Description tags are omitted when `card.subtext` is blank, and `twitter:creator` is included
 * only when a handle is provided.
 */
export function generateHtmlMetaTags(card: CardConfig, meta: MetaConfig): string {
  const { normalizedHandle, effectiveTitle, effectiveDescription, effectiveAlt } = inspectMetaTags(
    card,
    meta
  );

  const title = escapeHtmlAttr(effectiveTitle);
  const desc = escapeHtmlAttr(effectiveDescription);
  const pageUrl = escapeHtmlAttr(meta.pageUrl.trim() || 'https://yourdomain.com');
  const siteName = escapeHtmlAttr(meta.siteName.trim() || card.footerBrand.trim() || 'YourBrand');
  const imageUrl = escapeHtmlAttr(meta.imageUrl.trim() || 'https://yourdomain.com/og-image.png');
  const imageAlt = escapeHtmlAttr(effectiveAlt);

  const lines = [
    `<title>${title}</title>`,
    ...(desc ? [`<meta name="description" content="${desc}" />`] : []),
    '',
    '<!-- Open Graph / LinkedIn / Slack / Discord -->',
    '<meta property="og:type" content="website" />',
    `<meta property="og:url" content="${pageUrl}" />`,
    `<meta property="og:site_name" content="${siteName}" />`,
    `<meta property="og:title" content="${title}" />`,
    ...(desc ? [`<meta property="og:description" content="${desc}" />`] : []),
    `<meta property="og:image" content="${imageUrl}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:image:alt" content="${imageAlt}" />`,
    '',
    '<!-- X (Twitter) -->',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:url" content="${pageUrl}" />`,
    `<meta name="twitter:title" content="${title}" />`,
    ...(desc ? [`<meta name="twitter:description" content="${desc}" />`] : []),
    `<meta name="twitter:image" content="${imageUrl}" />`,
    ...(normalizedHandle
      ? [`<meta name="twitter:creator" content="${escapeHtmlAttr(normalizedHandle)}" />`]
      : []),
  ];

  return lines.join('\n');
}

/**
 * Generates a ready-to-paste Next.js App Router `Metadata` export (`layout.tsx` / `page.tsx`)
 * matching the same escaped fallback rules as {@link generateHtmlMetaTags}.
 */
export function generateNextJsMetadata(card: CardConfig, meta: MetaConfig): string {
  const { normalizedHandle, effectiveTitle, effectiveDescription, effectiveAlt } = inspectMetaTags(
    card,
    meta
  );

  const title = escapeTsString(effectiveTitle);
  const desc = escapeTsString(effectiveDescription);
  const pageUrl = escapeTsString(meta.pageUrl.trim() || 'https://yourdomain.com');
  const siteName = escapeTsString(meta.siteName.trim() || card.footerBrand.trim() || 'YourBrand');
  const imageUrl = escapeTsString(meta.imageUrl.trim() || 'https://yourdomain.com/og-image.png');
  const imageAlt = escapeTsString(effectiveAlt);
  const creatorLine = normalizedHandle
    ? `\n    creator: '${escapeTsString(normalizedHandle)}',`
    : '';

  return `import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: '${title}',
  description: '${desc}',
  openGraph: {
    type: 'website',
    url: '${pageUrl}',
    siteName: '${siteName}',
    title: '${title}',
    description: '${desc}',
    images: [
      {
        url: '${imageUrl}',
        width: 1200,
        height: 630,
        alt: '${imageAlt}',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',${creatorLine}
    title: '${title}',
    description: '${desc}',
    images: ['${imageUrl}'],
  },
};`;
}
