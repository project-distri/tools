/**
 * @module logoLoader.test
 * @description Unit tests verifying SVG intrinsic `width`/`height` normalization from
 * `viewBox`, `256×256` fallback injection, and preservation of explicit dimensions.
 */
import { describe, expect, it } from 'vitest';
import { normalizeSvgMarkup } from '../logoLoader';

describe('normalizeSvgMarkup', () => {
  it('injects numeric width and height from viewBox when missing', () => {
    const raw = '<svg viewBox="0 0 64 48" xmlns="http://www.w3.org/2000/svg"><rect /></svg>';
    const normalized = normalizeSvgMarkup(raw);
    expect(normalized).toContain('width="64"');
    expect(normalized).toContain('height="48"');
  });

  it('falls back to 256x256 when neither width/height nor viewBox exists', () => {
    const raw = '<svg><circle cx="10" cy="10" r="8"/></svg>';
    const normalized = normalizeSvgMarkup(raw);
    expect(normalized).toContain('width="256"');
    expect(normalized).toContain('height="256"');
  });

  it('leaves SVGs untouched when width and height already exist', () => {
    const raw = '<svg width="32" height="32" viewBox="0 0 32 32"></svg>';
    expect(normalizeSvgMarkup(raw)).toBe(raw);
  });
});
