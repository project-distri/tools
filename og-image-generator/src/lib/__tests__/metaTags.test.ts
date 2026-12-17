/**
 * @module metaTags.test
 * @description Unit tests verifying HTML attribute escaping, crawler URL/handle warnings,
 * HTML `<head>` meta tag output, and Next.js App Router `Metadata` code generation.
 */
import { describe, expect, it } from 'vitest';
import { createExampleToolState, createInitialToolState } from '../../data/presets';
import {
  escapeHtmlAttr,
  generateHtmlMetaTags,
  generateNextJsMetadata,
  inspectMetaTags,
} from '../metaTags';

describe('escapeHtmlAttr', () => {
  it('escapes quotes, ampersands, and angle brackets cleanly', () => {
    expect(escapeHtmlAttr('A & B "Launch" <v2>')).toBe('A &amp; B &quot;Launch&quot; &lt;v2&gt;');
  });
});

describe('inspectMetaTags', () => {
  it('flags relative og:image paths and localhost URLs while normalizing @handles', () => {
    const { card, meta } = createInitialToolState();
    const res = inspectMetaTags(card, {
      ...meta,
      imageUrl: '/og-image.png',
      twitterHandle: 'founder',
    });

    expect(res.normalizedHandle).toBe('@founder');
    expect(res.warnings.some((w) => w.includes('full https:// URL'))).toBe(true);

    const localRes = inspectMetaTags(card, {
      ...meta,
      imageUrl: 'http://localhost:3000/og.png',
    });
    expect(localRes.warnings.some((w) => w.includes('localhost'))).toBe(true);
  });
});

describe('generateHtmlMetaTags & generateNextJsMetadata', () => {
  it('outputs escaped HTML Open Graph and summary_large_image X tags with 1200x630 dimensions', () => {
    const { card, meta } = createExampleToolState();
    card.headline = 'Ship "Faster" & Earn';
    const html = generateHtmlMetaTags(card, meta);

    expect(html).toContain('<meta property="og:title" content="Ship &quot;Faster&quot; &amp; Earn" />');
    expect(html).toContain('<meta property="og:image:width" content="1200" />');
    expect(html).toContain('<meta property="og:image:height" content="630" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html).toContain('<meta name="twitter:creator" content="@distridash" />');
  });

  it('outputs valid Next.js Metadata snippet', () => {
    const { card, meta } = createExampleToolState();
    card.headline = "Founder's Launch";
    const nextCode = generateNextJsMetadata(card, meta);

    expect(nextCode).toContain("import type { Metadata } from 'next';");
    expect(nextCode).toContain("title: 'Founder\\'s Launch'");
    expect(nextCode).toContain("card: 'summary_large_image'");
    expect(nextCode).toContain('width: 1200');
    expect(nextCode).toContain('height: 630');
  });
});
