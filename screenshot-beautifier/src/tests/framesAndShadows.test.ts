import { describe, expect, it } from 'vitest';
import { rgbToHsl } from '../engine/analysis';
import { resolveEffectiveTheme } from '../engine/frames';
import { buildSixShadowSteps, computeGlowShadowRgb, computeTintedShadowRgb } from '../engine/shadows';
import { createDefaultSubject } from '../state/store';

describe('Frames & Multi-Layer Tinted Shadow Engine', () => {
  it('computes dark backdrop-tinted shadows keeping hue while capping saturation <= 45% and luminance low', () => {
    const indigo = computeTintedShadowRgb('#6366F1');
    const hsl = rgbToHsl(indigo.r, indigo.g, indigo.b);
    expect(hsl.s).toBeLessThanOrEqual(46);
    expect(hsl.l).toBeGreaterThanOrEqual(10);
    expect(hsl.l).toBeLessThanOrEqual(18);

    const gray = computeTintedShadowRgb('#808080');
    expect(gray.r).toBeCloseTo(gray.g, 0);
    expect(gray.g).toBeCloseTo(gray.b, 0);
  });

  it('generates 6 monotonically expanding shadow stops in full quality and 2 stops in fast preview', () => {
    const spreadSteps = buildSixShadowSteps({
      preset: 'spread',
      elevation: 60,
      angleDeg: 90,
      opacity: 0.8,
      tintFromBackdrop: true,
      customColor: '#090D16',
    });
    expect(spreadSteps.length).toBe(6);
    for (let i = 1; i < spreadSteps.length; i++) {
      expect(spreadSteps[i]!.blur).toBeGreaterThan(spreadSteps[i - 1]!.blur);
      expect(spreadSteps[i]!.dy).toBeGreaterThan(spreadSteps[i - 1]!.dy);
    }

    const fastSteps = buildSixShadowSteps(
      {
        preset: 'spread',
        elevation: 60,
        angleDeg: 90,
        opacity: 0.8,
        tintFromBackdrop: true,
        customColor: '#090D16',
      },
      true
    );
    expect(fastSteps.length).toBe(2);

    const glowSteps = buildSixShadowSteps({
      preset: 'glow',
      elevation: 50,
      angleDeg: 135,
      opacity: 0.9,
      tintFromBackdrop: true,
      customColor: '#000000',
    });
    expect(glowSteps.length).toBe(6);
    expect(glowSteps.every((s) => s.dx === 0 && s.dy === 0)).toBe(true);

    expect(
      buildSixShadowSteps({
        preset: 'none',
        elevation: 60,
        angleDeg: 90,
        opacity: 0.8,
        tintFromBackdrop: true,
        customColor: '#000000',
      })
    ).toEqual([]);
  });

  it('resolves Auto-Tint macOS chrome contrast from bright vs dark screenshot top scanlines', () => {
    const sub = createDefaultSubject({ frameStyle: 'macos-autotint' });
    const lightTop = resolveEffectiveTheme(sub, '#F8FAFC');
    expect(lightTop.isDark).toBe(false);
    expect(lightTop.titleBg).toBe('#F8FAFC');

    const darkTop = resolveEffectiveTheme(sub, '#0B0C10');
    expect(darkTop.isDark).toBe(true);
    expect(darkTop.titleBg).toBe('#0B0C10');

    expect(resolveEffectiveTheme(createDefaultSubject({ frameStyle: 'macos-light' }), '#000').isDark).toBe(false);
    expect(resolveEffectiveTheme(createDefaultSubject({ frameStyle: 'windows11-dark' }), '#FFF').isDark).toBe(true);
  });

  it('produces luminous glow halos, suppresses opacity=0 shadows, and keeps dark-backdrop directional contrast', () => {
    const glowRgb = computeGlowShadowRgb('#6366F1');
    const tintedRgb = computeTintedShadowRgb('#6366F1');
    const glowHsl = rgbToHsl(glowRgb.r, glowRgb.g, glowRgb.b);
    const tintedHsl = rgbToHsl(tintedRgb.r, tintedRgb.g, tintedRgb.b);
    expect(glowHsl.l).toBeGreaterThan(tintedHsl.l);
    expect(glowHsl.l).toBeGreaterThanOrEqual(40);

    expect(
      buildSixShadowSteps({
        preset: 'hug',
        elevation: 50,
        angleDeg: 90,
        opacity: 0,
        tintFromBackdrop: true,
        customColor: '#000000',
      })
    ).toEqual([]);

    const spreadSteps = buildSixShadowSteps({
      preset: 'spread',
      elevation: 60,
      angleDeg: 90,
      opacity: 0.8,
      tintFromBackdrop: true,
      customColor: '#090D16',
    });
    expect(spreadSteps[0]!.alpha).toBeGreaterThanOrEqual(0.15);
  });
});
