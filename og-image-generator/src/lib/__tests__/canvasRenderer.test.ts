/**
 * @module canvasRenderer.test
 * @description Unit tests verifying `wrapTextLines` newline handling, character splitting
 * on oversized tokens, `maxLines` ellipsis clamping, and blank input handling.
 */
import { describe, expect, it } from 'vitest';
import { wrapTextLines } from '../canvasRenderer';

const monoMeasure = (text: string): number => text.length * 10;

describe('wrapTextLines', () => {
  it('wraps text at spaces without exceeding maxWidth and preserves explicit newlines', () => {
    const result = wrapTextLines(monoMeasure, 'Ship faster today\nTrack MRR', 120, 4);
    expect(result).toEqual({
      lines: ['Ship faster', 'today', 'Track MRR'],
      truncated: false,
    });
  });

  it('splits overly long unspaced tokens gracefully', () => {
    const result = wrapTextLines(monoMeasure, 'supercalifragilistic', 80, 4);
    expect(result.lines).toEqual(['supercal', 'ifragili', 'stic']);
    expect(result.truncated).toBe(false);
  });

  it('clamps to maxLines and appends ellipsis when overflowing', () => {
    const result = wrapTextLines(
      monoMeasure,
      'One two three four five six seven eight nine ten',
      100,
      2
    );
    expect(result.truncated).toBe(true);
    expect(result.lines).toHaveLength(2);
    expect(result.lines[1]?.endsWith('…')).toBe(true);
    expect(monoMeasure(result.lines[1] ?? '')).toBeLessThanOrEqual(100);
  });

  it('returns empty lines for whitespace-only input', () => {
    expect(wrapTextLines(monoMeasure, '   \n  ', 200, 3)).toEqual({
      lines: [],
      truncated: false,
    });
  });
});
