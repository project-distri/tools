/**
 * @module tests/textLayout
 * Unit tests for inline `**bold**` emphasis parsing, multi-span line wrapping, and adaptive
 * typography container auto-fitting.
 */
import { describe, expect, it } from 'vitest';
import {
  fitStyledTextBlock,
  parseInlineEmphasis,
  wrapStyledText,
} from '../engine/textLayout';

describe('Typography Layout Solver & Inline Bold Parser', () => {
  it('extracts **bold** accent segments cleanly without dropping spaces or punctuation', () => {
    const spans = parseInlineEmphasis('Write in **Markdown** before touching **slide spacing**.');
    expect(spans).toEqual([
      { text: 'Write in ', bold: false },
      { text: 'Markdown', bold: true },
      { text: ' before touching ', bold: false },
      { text: 'slide spacing', bold: true },
      { text: '.', bold: false },
    ]);
  });

  it('wraps long multi-span copy into crisp bounded lines preserving word order', () => {
    const lines = wrapStyledText(
      'Most creators lose **45 minutes** fixing manual text boxes inside generic suites.',
      30,
      480
    );
    expect(lines.length).toBeGreaterThan(1);
    const joined = lines.map((l) => l.spans.map((s) => s.text).join('')).join(' ');
    expect(joined).toBe('Most creators lose 45 minutes fixing manual text boxes inside generic suites.');
  });

  it('auto-fits long copy down to fit container height without dropping below min floor prematurely', () => {
    const shortFit = fitStyledTextBlock({
      text: 'Crisp **concise** headline.',
      startFontPx: 64,
      minFontPx: 30,
      maxWidth: 900,
      maxHeight: 280,
    });
    expect(shortFit.fontSizePx).toBe(64);
    expect(shortFit.clipped).toBe(false);

    const longCopy = Array(28).fill('meaningful focused words').join(' ');
    const tightFit = fitStyledTextBlock({
      text: longCopy,
      startFontPx: 40,
      minFontPx: 20,
      maxWidth: 640,
      maxHeight: 240,
    });
    expect(tightFit.fontSizePx).toBeLessThan(40);
  });
});
