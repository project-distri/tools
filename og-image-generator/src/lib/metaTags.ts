import type { CardConfig, MetaConfig } from '../types/socialCard';

export const RECOMMENDED_TITLE_LENGTH = 60;
export const RECOMMENDED_DESC_LENGTH = 155;

export interface MetaValidationResult {
  warnings: string[];
  normalizedHandle: string;
  effectiveTitle: string;
  effectiveDescription: string;
  effectiveAlt: string;
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeTsString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function normalizeTwitterHandle(handle: string): string {
  const trimmed = handle.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

/**
 * Validates Open Graph & X Card metadata against real-world crawler requirements.
 */
export function inspectMetaTags(card: CardConfig, meta: MetaConfig): MetaValidationResult {
  const warnings: string[] = [];
  const effectiveTitle = card.headline.trim() || 'Untitled Page';
  const effectiveDescription = card.subtext.trim();
  const effectiveAlt = meta.imageAlt.trim() || effectiveTitle;
  const normalizedHandle = normalizeTwitterHandle(meta.twitterHandle);

  const imageUrl = meta.imageUrl.trim();
  if (!imageUrl) {
    warnings.push('Set an absolute https:// URL for og:image before deploying.');
  } else if (!/^https?:\/\//i.test(imageUrl)) {
    warnings.push(
      'og:image must be a full https:// URL (relative paths like /og-image.png fail on X & LinkedIn).'
    );
  } else if (/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(imageUrl)) {
    warnings.push('Replace localhost with your public production domain before sharing.');
  }

  const pageUrl = meta.pageUrl.trim();
  if (pageUrl && !/^https?:\/\//i.test(pageUrl)) {
    warnings.push('og:url should start with https://.');
  }

  if (effectiveTitle.length > RECOMMENDED_TITLE_LENGTH) {
    warnings.push(`Headline is ${effectiveTitle.length} chars (X/Google truncate around ${RECOMMENDED_TITLE_LENGTH}–70).`);
  }

  if (effectiveDescription.length > RECOMMENDED_DESC_LENGTH) {
    warnings.push(`Description is ${effectiveDescription.length} chars (recommended ≤${RECOMMENDED_DESC_LENGTH}).`);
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
 * Generates ready-to-paste HTML <head> Open Graph & X Card meta tags.
 */
export function generateHtmlMetaTags(card: CardConfig, meta: MetaConfig): string {
  const { normalizedHandle, effectiveTitle, effectiveDescription, effectiveAlt } = inspectMetaTags(
    card,
    meta
  );

  const title = escapeHtmlAttr(effectiveTitle);
  const desc = escapeHtmlAttr(effectiveDescription);
  const pageUrl = escapeHtmlAttr(meta.pageUrl.trim() || 'https://example.com');
  const siteName = escapeHtmlAttr(meta.siteName.trim() || card.footerBrand.trim() || 'Brand');
  const imageUrl = escapeHtmlAttr(meta.imageUrl.trim() || 'https://example.com/og-image.png');
  const imageAlt = escapeHtmlAttr(effectiveAlt);

  const lines = [
    `<title>${title}</title>`,
    ...(desc ? [`<meta name="description" content="${desc}" />`] : []),
    '',
    '<!-- Open Graph / Facebook / LinkedIn / Slack -->',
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
 * Generates ready-to-paste Next.js App Router metadata object (layout.tsx / page.tsx).
 */
export function generateNextJsMetadata(card: CardConfig, meta: MetaConfig): string {
  const { normalizedHandle, effectiveTitle, effectiveDescription, effectiveAlt } = inspectMetaTags(
    card,
    meta
  );

  const title = escapeTsString(effectiveTitle);
  const desc = escapeTsString(effectiveDescription);
  const pageUrl = escapeTsString(meta.pageUrl.trim() || 'https://example.com');
  const siteName = escapeTsString(meta.siteName.trim() || card.footerBrand.trim() || 'Brand');
  const imageUrl = escapeTsString(meta.imageUrl.trim() || 'https://example.com/og-image.png');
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
