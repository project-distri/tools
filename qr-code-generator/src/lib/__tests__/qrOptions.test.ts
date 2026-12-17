/**
 * @module __tests__/qrOptions
 * Unit tests for `buildQrStylingOptions` center-logo error correction boosting and gradient mapping.
 */
import { describe, expect, it } from 'vitest';
import { createInitialToolState } from '../../data/presets';
import { buildQrStylingOptions } from '../qrOptions';

describe('buildQrStylingOptions', () => {
  it('uses medium error correction when no center logo is set and high (H) when a logo is embedded', () => {
    const initial = createInitialToolState();
    const noLogoOpts = buildQrStylingOptions('https://launchflow.dev', initial.style, 512, 'svg');
    expect(noLogoOpts.qrOptions?.errorCorrectionLevel).toBe('M');
    expect(noLogoOpts.image).toBeUndefined();

    const withLogoOpts = buildQrStylingOptions(
      'https://launchflow.dev',
      { ...initial.style, logoMode: 'sample' },
      512,
      'svg'
    );
    expect(withLogoOpts.qrOptions?.errorCorrectionLevel).toBe('H');
    expect(withLogoOpts.image).toContain('data:image/svg+xml');
  });

  it('includes gradient config only when fgGradientEnabled is true', () => {
    const initial = createInitialToolState();
    const solidOpts = buildQrStylingOptions('https://launchflow.dev', initial.style, 512);
    expect(solidOpts.dotsOptions?.gradient).toBeUndefined();

    const gradOpts = buildQrStylingOptions(
      'https://launchflow.dev',
      { ...initial.style, fgGradientEnabled: true, fgColor: '#4f46e5', fgColor2: '#7c3aed' },
      512
    );
    expect(gradOpts.dotsOptions?.gradient?.colorStops).toHaveLength(2);
  });
});
