/**
 * @module lib/__tests__/urlBuilder.test
 * @description Unit tests covering destination URL validation, query/`#hash` preservation,
 * `existingUtmPolicy` handling, deduplicated bulk link generation, and row overrides.
 */

import { describe, expect, it } from 'vitest';
import { createInitialToolState } from '../../data/channels';
import { buildUtmUrl, generateAllLinks, inspectDestinationUrl } from '../urlBuilder';

describe('inspectDestinationUrl', () => {
  it('auto-prefixes https:// for bare domains and http:// for localhost', () => {
    const prod = inspectDestinationUrl('distridash.com/pricing?ref=ph#faq');
    expect(prod.isValid).toBe(true);
    expect(prod.hasAutoProtocol).toBe(true);
    expect(prod.normalizedBase).toBe('https://distridash.com/pricing?ref=ph#faq');
    expect(prod.preservedQueryKeys).toEqual(['ref']);
    expect(prod.hasHash).toBe(true);
    expect(prod.hashValue).toBe('#faq');

    const local = inspectDestinationUrl('localhost:3000/test');
    expect(local.isValid).toBe(true);
    expect(local.normalizedBase).toBe('http://localhost:3000/test');
  });

  it('rejects dangerous schemes and incomplete single-word domains', () => {
    expect(inspectDestinationUrl('javascript:alert(1)').isValid).toBe(false);
    expect(inspectDestinationUrl('data:text/html,hi').isValid).toBe(false);
    expect(inspectDestinationUrl('distridash').isValid).toBe(false);
  });

  it('detects existing managed utm_* keys separately from non-managed params like ref or utm_id', () => {
    const parsed = inspectDestinationUrl(
      'https://distridash.com/?ref=alpha&utm_source=old&utm_id=camp_42&plan=pro#top'
    );
    expect(parsed.isValid).toBe(true);
    expect(parsed.preservedQueryKeys).toEqual(['ref', 'utm_id', 'plan']);
    expect(parsed.existingUtmKeys).toEqual(['utm_source']);
  });
});

describe('buildUtmUrl', () => {
  it('preserves existing query params and trailing #hash while replacing stale utm_* params', () => {
    const parsed = inspectDestinationUrl('https://distridash.com/app?ref=launch&utm_source=stale&plan=pro#pricing');
    const result = buildUtmUrl(
      parsed,
      {
        utmSource: 'reddit',
        utmMedium: 'social',
        utmCampaign: 'v2-launch',
        utmContent: 'r_saas',
        utmTerm: '',
      },
      'overwrite'
    );

    expect(result.rawUrl).toBe(
      'https://distridash.com/app?ref=launch&plan=pro&utm_source=reddit&utm_medium=social&utm_campaign=v2-launch&utm_content=r_saas#pricing'
    );
    expect(
      `${result.segments.originAndPath}${result.segments.preservedQuery}${result.segments.utmQuery}${result.segments.hash}`
    ).toBe(result.rawUrl);
  });

  it('keeps existing utm_* keys when policy is set to preserve', () => {
    const parsed = inspectDestinationUrl('https://distridash.com/?utm_source=existing_src#hero');
    const result = buildUtmUrl(
      parsed,
      {
        utmSource: 'reddit',
        utmMedium: 'social',
        utmCampaign: 'dec-launch',
        utmContent: 'r_saas',
        utmTerm: '',
      },
      'preserve'
    );

    expect(result.rawUrl).toBe(
      'https://distridash.com/?utm_source=existing_src&utm_medium=social&utm_campaign=dec-launch&utm_content=r_saas#hero'
    );
  });
});

describe('generateAllLinks', () => {
  it('generates standardized links across presets, custom subs (deduped), X placements, and custom rows', () => {
    const state = createInitialToolState();
    state.destinationUrl = 'https://distridash.com/?via=founder#demo';
    state.campaign = 'Launch Week 1!';
    state.selectedPresetIds = ['reddit-saas', 'x-thread', 'hn-show', 'email-newsletter'];
    state.customSubreddits = [
      { slug: 'saas', display: 'r/SaaS', selected: true }, // duplicates reddit-saas preset, should be deduped
      { slug: 'nextjs', display: 'r/nextjs', selected: true },
    ];
    state.customXPlacements = [
      { id: 'x-custom-1', label: 'Quote Tweet', contentSlug: 'quote-tweet', selected: true },
    ];
    state.customRows = [
      {
        id: 'row-1',
        label: 'Discord Launch',
        utmSource: 'discord',
        utmMedium: 'community',
        utmContent: 'showcase',
        utmTerm: '',
        enabled: true,
      },
    ];

    const parsed = inspectDestinationUrl(state.destinationUrl);
    const links = generateAllLinks(state, parsed);

    expect(links.map((l) => `${l.groupLabel}:${l.label}`)).toEqual([
      'Reddit:r/SaaS',
      'X:Thread / Post',
      'HN:Show HN Post',
      'Email:Newsletter',
      'Reddit:r/nextjs',
      'X:Quote Tweet',
      'Custom:Discord Launch',
    ]);

    const nextjsLink = links.find((l) => l.label === 'r/nextjs');
    expect(nextjsLink?.rawUrl).toBe(
      'https://distridash.com/?via=founder&utm_source=reddit&utm_medium=social&utm_campaign=launch-week-1&utm_content=r_nextjs#demo'
    );
  });

  it('supports Reddit post+comment variants and row-level overrides', () => {
    const state = createInitialToolState();
    state.destinationUrl = 'distridash.com';
    state.campaign = 'launch';
    state.selectedPresetIds = ['reddit-saas'];
    state.options.includeRedditCommentVariant = true;
    state.rowOverrides['reddit-saas'] = { utmContent: 'Custom Hook!' };

    const parsed = inspectDestinationUrl(state.destinationUrl);
    const links = generateAllLinks(state, parsed);

    expect(links).toHaveLength(2);
    expect(links[0]?.utmContent).toBe('custom-hook');
    expect(links[0]?.isOverridden).toBe(true);
    expect(links[1]?.utmContent).toBe('r_saas_comment');
  });
});
