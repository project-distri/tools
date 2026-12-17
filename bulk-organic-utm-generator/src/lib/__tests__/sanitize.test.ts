/**
 * @module lib/__tests__/sanitize.test
 * @description Unit tests covering GA4 parameter sanitization, bulk subreddit token parsing,
 * custom X placement slugification, and 100-character length checks.
 */

import { describe, expect, it } from 'vitest';
import {
  isGa4LengthSafe,
  parseCustomXPlacement,
  parseSubredditTokens,
  sanitizeUtmValue,
} from '../sanitize';

describe('sanitizeUtmValue', () => {
  it('lowercases, strips emojis/punctuation, and normalizes whitespace with hyphen separator', () => {
    expect(sanitizeUtmValue('  🚀 V2 Launch Week #2!  ')).toBe('v2-launch-week-2');
    expect(sanitizeUtmValue('Show HN: Dec / 2026 & Beyond?')).toBe('show-hn-dec-2026-beyond');
  });

  it('preserves existing underscores and respects underscore separator mode', () => {
    expect(sanitizeUtmValue('r_saas')).toBe('r_saas');
    expect(sanitizeUtmValue('Cold Outreach #1', { separator: '_' })).toBe('cold_outreach_1');
  });

  it('strips diacritics and returns empty string when only punctuation exists', () => {
    expect(sanitizeUtmValue('Café Launch')).toBe('cafe-launch');
    expect(sanitizeUtmValue('!!!---___')).toBe('');
  });

  it('supports preserving case when lowercase is disabled', () => {
    expect(sanitizeUtmValue('LaunchWeek V2', { lowercase: false })).toBe('LaunchWeek-V2');
  });
});

describe('parseSubredditTokens', () => {
  it('parses plain names, r/ prefixes, full URLs, and deduplicates case-insensitively', () => {
    const parsed = parseSubredditTokens(
      'r/SaaS, /r/indiehackers/, https://www.reddit.com/r/SideProject/comments/abc/post, saas\nnextjs'
    );

    expect(parsed).toEqual([
      { slug: 'saas', display: 'r/SaaS' },
      { slug: 'indiehackers', display: 'r/indiehackers' },
      { slug: 'sideproject', display: 'r/SideProject' },
      { slug: 'nextjs', display: 'r/nextjs' },
    ]);
  });

  it('ignores empty or punctuation-only fragments', () => {
    expect(parseSubredditTokens(' , ; /// r/ ')).toEqual([]);
  });
});

describe('parseCustomXPlacement', () => {
  it('strips leading @ or # and creates a clean content slug', () => {
    expect(parseCustomXPlacement('  @Quote Tweet  ')).toEqual({
      label: 'Quote Tweet',
      contentSlug: 'quote-tweet',
    });
    expect(parseCustomXPlacement('###')).toBeNull();
  });
});

describe('isGa4LengthSafe', () => {
  it('flags values longer than 100 characters', () => {
    expect(isGa4LengthSafe('a'.repeat(100))).toBe(true);
    expect(isGa4LengthSafe('a'.repeat(101))).toBe(false);
  });
});
