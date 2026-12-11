/**
 * @module engine/textLayout
 *
 * Inline `**bold**` Markdown tokenizer, greedy word-wrapper, and iterative font-size
 * auto-fitter for Canvas 2D and headless unit-test environments.
 *
 * Role in app pipeline:
 * - Parses bold emphasis tokens (`parseInlineEmphasis`), wraps styled spans cleanly across
 *   arbitrary width constraints (`wrapStyledText`), and computes the largest crisp font size
 *   that fits inside slide bounding boxes (`fitStyledTextBlock`).
 * - Used directly by `engine/slideRenderer.ts` with a real `ctx.measureText` callback, and
 *   tested headlessly via `estimateTextWidth`.
 *
 * Inputs / Outputs:
 * - Pure functions operating on strings, logical pixel dimensions (`px`), and `MeasureWidthFn`.
 *
 * Critical invariants & gotchas:
 * - `wrapStyledText` splits styled spans on `\n` paragraphs and `\S+|\s+` word/space tokens
 *   before wrapping so multi-word `**bold phrases**` can wrap mid-phrase across lines, then
 *   coalesces adjacent same-weight spans inside `flushLine` to minimize Canvas draw calls.
 * - Leading whitespace on newly wrapped lines is dropped (`isSpace && currentLine.length === 0`),
 *   and trailing whitespace on flushed lines is popped and subtracted from `currentWidth`.
 * - A single unbreakable word wider than `maxWidth` is kept intact on its own line (guarded by
 *   `currentLine.length > 0`) rather than infinite-looping or mid-word breaking.
 * - `fitStyledTextBlock` steps font size down in `2px` increments from `startFontPx` toward
 *   `minFontPx`; if even `minFontPx` exceeds `maxHeight`, it returns `clipped: true`.
 */

/** A contiguous text run sharing uniform regular (`500`) or bold (`800`) font weight. */
export interface InlineTextSpan {
  text: string;
  bold: boolean;
}

/** A single wrapped visual line with coalesced spans and measured total width (`px`). */
export interface WrappedLine {
  spans: InlineTextSpan[];
  width: number;
}

/**
 * Parses `**bold**` inline Markdown tokens cleanly without stripping punctuation or spaces.
 */
export function parseInlineEmphasis(input: string): InlineTextSpan[] {
  if (!input) return [];
  const spans: InlineTextSpan[] = [];
  // Non-greedy match captures multiple **bold** runs on the same line without spanning across pairs
  const regex = /\*\*(.+?)\*\*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    // Emit plain span preceding the bold delimiter match
    if (match.index > lastIdx) {
      spans.push({ text: input.slice(lastIdx, match.index), bold: false });
    }
    spans.push({ text: match[1] ?? '', bold: true });
    lastIdx = match.index + match[0].length;
  }

  // Emit any trailing plain text after the final bold match (or entire string if no matches)
  if (lastIdx < input.length) {
    spans.push({ text: input.slice(lastIdx), bold: false });
  }

  return spans.filter((s) => s.text.length > 0);
}

/**
 * Width-measurement callback (`px`) injected by callers (`ctx.measureText` in Canvas 2D,
 * `estimateTextWidth` in Node/Vitest tests).
 */
export type MeasureWidthFn = (text: string, fontSizePx: number, bold: boolean) => number;

/**
 * Heuristic monospace-free text width fallback when running outside Canvas DOM (e.g. Vitest Node checks).
 */
export function estimateTextWidth(text: string, fontSizePx: number, bold: boolean): number {
  return text.length * fontSizePx * (bold ? 0.56 : 0.52);
}

/**
 * Wraps styled `**bold**` spans cleanly across `maxWidth` while preserving spacing and word integrity.
 */
export function wrapStyledText(
  text: string,
  fontSizePx: number,
  maxWidth: number,
  measure: MeasureWidthFn = estimateTextWidth
): WrappedLine[] {
  const spans = parseInlineEmphasis(text);
  if (spans.length === 0) return [];

  interface WordAtom {
    text: string;
    bold: boolean;
    newlineBefore?: boolean;
  }

  // Flatten styled spans into atomic newline / whitespace / word tokens preserving bold flag per word
  const atoms: WordAtom[] = [];
  spans.forEach((span) => {
    const paragraphs = span.text.split('\n');
    paragraphs.forEach((para, pIdx) => {
      if (pIdx > 0) {
        atoms.push({ text: '', bold: span.bold, newlineBefore: true });
      }
      const tokens = para.match(/\S+|\s+/g) ?? [];
      tokens.forEach((tok) => {
        atoms.push({ text: tok, bold: span.bold });
      });
    });
  });

  const lines: WrappedLine[] = [];
  let currentLine: InlineTextSpan[] = [];
  let currentWidth = 0;

  const flushLine = () => {
    // Strip trailing whitespace tokens from wrapped line ends and subtract their measured width
    while (currentLine.length > 0 && /^\s+$/.test(currentLine[currentLine.length - 1]!.text)) {
      const removed = currentLine.pop()!;
      currentWidth -= measure(removed.text, fontSizePx, removed.bold);
    }
    if (currentLine.length > 0) {
      // Merge consecutive spans sharing the same bold style only at flush time
      const merged: InlineTextSpan[] = [];
      for (const sp of currentLine) {
        if (merged.length > 0 && merged[merged.length - 1]!.bold === sp.bold) {
          merged[merged.length - 1]!.text += sp.text;
        } else {
          merged.push({ ...sp });
        }
      }
      lines.push({ spans: merged, width: Math.max(0, currentWidth) });
    }
    currentLine = [];
    currentWidth = 0;
  };

  for (const atom of atoms) {
    if (atom.newlineBefore) {
      flushLine();
      continue;
    }

    const isSpace = /^\s+$/.test(atom.text);
    // Drop leading spaces when starting a fresh line
    if (isSpace && currentLine.length === 0) continue;

    const atomWidth = measure(atom.text, fontSizePx, atom.bold);
    // Wrap only on non-space word tokens when adding the word overflows `maxWidth`
    if (!isSpace && currentLine.length > 0 && currentWidth + atomWidth > maxWidth) {
      flushLine();
    }

    currentLine.push({ text: atom.text, bold: atom.bold });
    currentWidth += atomWidth;
  }

  flushLine();
  return lines;
}

/**
 * Solved typography layout metrics returned by `fitStyledTextBlock`.
 */
export interface AutoFitResult {
  /** Selected font size in logical pixels (`px`). */
  fontSizePx: number;
  /** Computed vertical line stride (`Math.round(fontSizePx * lineHeightRatio)` in `px`). */
  lineHeightPx: number;
  /** Wrapped styled lines at `fontSizePx`. */
  lines: WrappedLine[];
  /** `true` if the block still exceeds `maxHeight` even at `minFontPx`. */
  clipped: boolean;
}

/**
 * Solves the crispest font size fitting inside `(maxWidth, maxHeight)` down to `minFontPx`.
 */
export function fitStyledTextBlock(options: {
  text: string;
  startFontPx: number;
  minFontPx: number;
  maxWidth: number;
  maxHeight: number;
  lineHeightRatio?: number;
  measure?: MeasureWidthFn;
}): AutoFitResult {
  const {
    text,
    startFontPx,
    minFontPx,
    maxWidth,
    maxHeight,
    lineHeightRatio = 1.32,
    measure = estimateTextWidth,
  } = options;

  // Step down by 2px until total wrapped height fits `maxHeight` or we hit the floor `minFontPx`
  let fontSizePx = startFontPx;
  while (fontSizePx >= minFontPx) {
    const lines = wrapStyledText(text, fontSizePx, maxWidth, measure);
    const lineHeightPx = Math.round(fontSizePx * lineHeightRatio);
    const totalH = lines.length * lineHeightPx;
    if (totalH <= maxHeight || fontSizePx <= minFontPx) {
      return {
        fontSizePx,
        lineHeightPx,
        lines,
        clipped: totalH > maxHeight,
      };
    }
    fontSizePx -= 2;
  }

  // Fallback when `startFontPx < minFontPx` on entry
  const fallbackLines = wrapStyledText(text, minFontPx, maxWidth, measure);
  const lineHeightPx = Math.round(minFontPx * lineHeightRatio);
  return {
    fontSizePx: minFontPx,
    lineHeightPx,
    lines: fallbackLines,
    clipped: fallbackLines.length * lineHeightPx > maxHeight,
  };
}
