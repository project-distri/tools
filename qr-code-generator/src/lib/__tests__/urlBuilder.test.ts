/**
 * @module __tests__/urlBuilder
 * Unit tests for `sanitizeUtmTag` and `buildQrTargetUrl` protocol prefixing, UTM replacement,
 * query/hash preservation, and unsafe scheme rejection.
 */
import { describe, expect, it } from 'vitest';
import { buildQrTargetUrl, sanitizeUtmTag } from '../urlBuilder';

describe('sanitizeUtmTag', () => {
  it('lowercases, removes unsafe characters, and normalizes separators', () => {
    expect(sanitizeUtmTag('  SaaS Conf #2026!  ')).toBe('saas-conf-2026');
    expect(sanitizeUtmTag('qr_slide')).toBe('qr_slide');
    expect(sanitizeUtmTag('Café Keynote')).toBe('cafe-keynote');
  });
});

describe('buildQrTargetUrl', () => {
  it('auto-prefixes https://, preserves existing query params and #hash, and omits UTMs when disabled', () => {
    const res = buildQrTargetUrl('launchflow.dev/demo?ref=card#signup', {
      enabled: false,
      campaign: 'conf',
      source: 'conference',
      medium: 'slides',
      content: 'qr_slide',
    });

    expect(res.isValid).toBe(true);
    expect(res.hasAutoProtocol).toBe(true);
    expect(res.finalUrl).toBe('https://launchflow.dev/demo?ref=card#signup');
  });

  it('appends sanitized UTMs cleanly while keeping non-managed query params and #hash', () => {
    const res = buildQrTargetUrl('https://launchflow.dev/demo?ref=card&utm_source=old#pricing', {
      enabled: true,
      campaign: 'SaaS Conf!',
      source: 'Conference',
      medium: 'slides',
      content: 'qr_slide',
    });

    expect(res.isValid).toBe(true);
    expect(res.finalUrl).toBe(
      'https://launchflow.dev/demo?ref=card&utm_source=conference&utm_medium=slides&utm_campaign=saas-conf&utm_content=qr_slide#pricing'
    );
  });

  it('rejects javascript: and incomplete single-word inputs', () => {
    expect(
      buildQrTargetUrl('javascript:alert(1)', {
        enabled: false,
        campaign: '',
        source: '',
        medium: '',
        content: '',
      }).isValid
    ).toBe(false);

    expect(
      buildQrTargetUrl('launchflow', {
        enabled: false,
        campaign: '',
        source: '',
        medium: '',
        content: '',
      }).isValid
    ).toBe(false);
  });
});
