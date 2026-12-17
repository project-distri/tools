/**
 * @module __tests__/contrast
 * Unit tests for `evaluateQrScannability` contrast ratio validation and polarity inversion detection.
 */
import { describe, expect, it } from 'vitest';
import { evaluateQrScannability } from '../contrast';

describe('evaluateQrScannability', () => {
  it('passes high contrast dark-on-light and light-on-dark palettes', () => {
    expect(evaluateQrScannability('#09090b', '#09090b', false, '#ffffff')).toMatchObject({
      isScannable: true,
      isInverted: false,
    });
    expect(evaluateQrScannability('#f8fafc', '#e2e8f0', true, '#09090b')).toMatchObject({
      isScannable: true,
      isInverted: true,
    });
  });

  it('flags low contrast gradient stops below 3.5:1', () => {
    const check = evaluateQrScannability('#09090b', '#e2e8f0', true, '#ffffff');
    expect(check.isScannable).toBe(false);
    expect(check.warning).toContain('Low contrast');
  });
});
