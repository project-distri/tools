/**
 * @module tests/sparklineAndMath
 * Unit tests for growth sparkline parsing/interpolation, Largest-Remainder channel normalization,
 * +/- delta classification, and WCAG 2.1 contrast utilities.
 */
import { describe, expect, it } from 'vitest';
import {
  classifyDelta,
  computeNormalizedChannels,
  formatChannelValueLabel,
} from '../engine/attributionMath';
import {
  contrastRatio,
  getContrastingOnColor,
  parseHexRgb,
  relativeLuminance,
} from '../engine/contrast';
import {
  buildSmoothSparklineGeometry,
  parseSeriesInput,
  resolveCurvePoints,
} from '../engine/sparkline';

describe('sparkline growth curve engine', () => {
  it('parses comma/semicolon series with currency symbols and k/m magnitude suffixes', () => {
    expect(parseSeriesInput('0, $120, $450, 1.2k')).toEqual([0, 120, 450, 1200]);
    expect(parseSeriesInput('100; 250; 1.5m')).toEqual([100, 250, 1_500_000]);
    expect(parseSeriesInput('10 40 90')).toEqual([10, 40, 90]);
  });

  it('ignores non-numeric garbage safely and respects the 36-point cap', () => {
    expect(parseSeriesInput('   ')).toEqual([]);
    expect(parseSeriesInput('abc, xyz')).toEqual([]);
    const fortyNumbers = Array.from({ length: 45 }, (_, i) => i * 10).join(', ');
    expect(parseSeriesInput(fortyNumbers)).toHaveLength(36);
  });

  it('resolves empty curve when preset is none or custom series has fewer than 2 points', () => {
    expect(resolveCurvePoints('preset', 'none', '')).toEqual([]);
    expect(resolveCurvePoints('custom', 'steady-climb', '500')).toEqual([]);
    const hockey = resolveCurvePoints('preset', 'hockey-stick', '');
    expect(hockey).toHaveLength(8);
    expect(hockey[0]?.y).toBe(0);
    expect(hockey[hockey.length - 1]?.y).toBe(1);
  });

  it('keeps flat numeric series centered without NaN division', () => {
    const flat = resolveCurvePoints('custom', 'steady-climb', '500, 500, 500');
    expect(flat).toHaveLength(3);
    for (const pt of flat) {
      expect(Number.isFinite(pt.y)).toBe(true);
      expect(pt.y).toBeCloseTo(0.55, 4);
    }
  });

  it('clamps cubic bezier control point Y values inside chart bounds on steep spikes', () => {
    const points = resolveCurvePoints('custom', 'steady-climb', '0, 0, 10000, 10, 10000');
    const bounds = { x: 40, y: 100, w: 400, h: 160 };
    const geom = buildSmoothSparklineGeometry(points, bounds);

    expect(geom).not.toBeNull();
    for (const seg of geom!.segments) {
      expect(seg.cp1y).toBeGreaterThanOrEqual(bounds.y);
      expect(seg.cp1y).toBeLessThanOrEqual(bounds.y + bounds.h);
      expect(seg.cp2y).toBeGreaterThanOrEqual(bounds.y);
      expect(seg.cp2y).toBeLessThanOrEqual(bounds.y + bounds.h);
    }
  });
});

describe('attributionMath & delta classification', () => {
  it('classifies positive, negative, and neutral delta badges accurately', () => {
    expect(classifyDelta('+48% MoM')).toBe('positive');
    expect(classifyDelta('↑ 3.2x')).toBe('positive');
    expect(classifyDelta('Up 12%')).toBe('positive');

    expect(classifyDelta('-1.4% churn')).toBe('negative');
    expect(classifyDelta('↓ 18% bounce')).toBe('negative');
    expect(classifyDelta('Drop 5%')).toBe('negative');

    expect(classifyDelta('')).toBe('neutral');
    expect(classifyDelta('Baseline')).toBe('neutral');
  });

  it('normalizes arbitrary channel splits via Largest Remainder so integers always sum to 100%', () => {
    const equalThree = computeNormalizedChannels([
      { id: '1', label: 'X', value: 10, color: '#6366F1' },
      { id: '2', label: 'Reddit', value: 10, color: '#10B981' },
      { id: '3', label: 'SEO', value: 10, color: '#38BDF8' },
    ]);
    expect(equalThree.reduce((sum, s) => sum + s.pct, 0)).toBe(100);
    expect(equalThree.map((s) => s.pct)).toEqual([34, 33, 33]);

    const currencyWeighted = computeNormalizedChannels([
      { id: '1', label: 'X', value: 1120, color: '#6366F1' },
      { id: '2', label: 'Reddit', value: 780, color: '#10B981' },
      { id: '3', label: 'Show HN', value: 550, color: '#38BDF8' },
      { id: '4', label: 'Empty Row', value: 0, color: '#F59E0B' },
    ]);
    expect(currencyWeighted).toHaveLength(3);
    expect(currencyWeighted.reduce((sum, s) => sum + s.pct, 0)).toBe(100);
    expect(formatChannelValueLabel(currencyWeighted[0]!, 'currency')).toContain('$1,120');
    expect(formatChannelValueLabel(currencyWeighted[0]!, 'percent')).toMatch(/^\d+%$/);
  });
});

describe('WCAG 2.1 contrast helpers', () => {
  it('parses short and long hex strings and chooses high-contrast text ink', () => {
    expect(parseHexRgb('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseHexRgb('xyz')).toBeNull();
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 4);
    expect(contrastRatio('#FFFFFF', '#09090B')).toBeGreaterThan(15);
    expect(getContrastingOnColor('#FFFFFF')).toBe('#09090B');
    expect(getContrastingOnColor('#0F172A')).toBe('#FFFFFF');
  });
});
