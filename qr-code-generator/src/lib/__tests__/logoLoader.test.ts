/**
 * @module __tests__/logoLoader
 * Unit tests for `normalizeSvgMarkup` dimension extraction from `viewBox` attributes.
 */
import { describe, expect, it } from 'vitest';
import { normalizeSvgMarkup } from '../logoLoader';

describe('normalizeSvgMarkup', () => {
  it('injects numeric width and height from viewBox when omitted', () => {
    const raw = '<svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="30"/></svg>';
    const normalized = normalizeSvgMarkup(raw);
    expect(normalized).toContain('width="80"');
    expect(normalized).toContain('height="80"');
  });

  it('preserves existing width and height attributes', () => {
    const raw = '<svg width="48" height="48" viewBox="0 0 48 48"></svg>';
    expect(normalizeSvgMarkup(raw)).toBe(raw);
  });
});
