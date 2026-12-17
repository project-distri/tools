/**
 * @module contrast.test
 * @description Unit tests verifying hex RGB parsing, WCAG 2.1 contrast ratios,
 * two-stop gradient readability evaluation, and dark/light background detection.
 */
import { describe, expect, it } from 'vitest';
import { evaluateCardContrast, getContrastRatio, isDarkColor, parseHexRgb } from '../contrast';

describe('parseHexRgb', () => {
  it('supports 3-digit and 6-digit hex colors and rejects invalid strings', () => {
    expect(parseHexRgb('#fff')).toEqual([255, 255, 255]);
    expect(parseHexRgb('0f172a')).toEqual([15, 23, 42]);
    expect(parseHexRgb('not-a-color')).toBeNull();
  });
});

describe('getContrastRatio & evaluateCardContrast', () => {
  it('returns 21:1 AAA for black on white and flags low contrast pairs', () => {
    expect(getContrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
    expect(evaluateCardContrast('#0f172a', '#1e1b4b', '#f8fafc', true)).toMatchObject({
      level: 'AAA',
      isReadable: true,
    });
    expect(evaluateCardContrast('#ffffff', '#e2e8f0', '#cbd5e1', true)).toMatchObject({
      level: 'Low',
      isReadable: false,
    });
  });

  it('detects dark vs light colors accurately', () => {
    expect(isDarkColor('#09090b')).toBe(true);
    expect(isDarkColor('#ffffff')).toBe(false);
  });
});
