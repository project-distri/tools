/**
 * @module tests/contrast
 * Unit tests for WCAG 2.2 contrast ratios, `autoFixBrandContrast` remediation, and curated
 * theme/template accessibility compliance across `EDITORIAL_THEMES` and `CAROUSEL_TEMPLATES`.
 */
import { describe, expect, it } from 'vitest';
import {
  auditBrandContrast,
  autoFixBrandContrast,
  contrastRatio,
} from '../engine/contrast';
import { EDITORIAL_THEMES } from '../presets/themes';
import { CAROUSEL_TEMPLATES } from '../templates/registry';

describe('WCAG 2.2 Contrast Math & Auto-Fix Guardrails', () => {
  it('computes accurate relative contrast ratios for pure extremes', () => {
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 1);
    expect(contrastRatio('#334155', '#334155')).toBeCloseTo(1, 2);
  });

  it('flags low-contrast combinations < 4.5:1 and auto-fixes them cleanly', () => {
    const broken = auditBrandContrast('#94A3B8', '#CBD5E1', '#E2E8F0');
    expect(broken.passesWcagAa).toBe(false);

    const fixed = autoFixBrandContrast({
      backgroundColor: '#CBD5E1',
      surfaceColor: '#E2E8F0',
      textColor: '#94A3B8',
      accentColor: '#93C5FD',
    });

    const after = auditBrandContrast(
      fixed.textColor,
      fixed.backgroundColor,
      fixed.surfaceColor
    );
    expect(after.passesWcagAa).toBe(true);
    expect(after.minRatio).toBeGreaterThanOrEqual(4.5);
  });

  it('verifies all curated editorial themes and 10 CAROUSEL_TEMPLATES pass >= 4.5:1 WCAG contrast', () => {
    expect(EDITORIAL_THEMES.length).toBe(12);
    for (const theme of EDITORIAL_THEMES) {
      const report = auditBrandContrast(
        theme.textColor,
        theme.backgroundColor,
        theme.surfaceColor
      );
      expect(report.passesWcagAa).toBe(true);
    }

    expect(CAROUSEL_TEMPLATES.length).toBe(10);
    for (const tpl of CAROUSEL_TEMPLATES) {
      const report = auditBrandContrast(
        tpl.palette.text,
        tpl.palette.background,
        tpl.palette.surface
      );
      expect(report.passesWcagAa).toBe(true);
    }
  });
});
