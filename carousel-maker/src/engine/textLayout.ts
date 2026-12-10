export interface InlineTextSpan {
  text: string;
  bold: boolean;
}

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
  const regex = /\*\*(.+?)\*\*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIdx) {
      spans.push({ text: input.slice(lastIdx, match.index), bold: false });
    }
    spans.push({ text: match[1] ?? '', bold: true });
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < input.length) {
    spans.push({ text: input.slice(lastIdx), bold: false });
  }

  return spans.filter((s) => s.text.length > 0);
}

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
    if (isSpace && currentLine.length === 0) continue;

    const atomWidth = measure(atom.text, fontSizePx, atom.bold);
    if (!isSpace && currentLine.length > 0 && currentWidth + atomWidth > maxWidth) {
      flushLine();
    }

    currentLine.push({ text: atom.text, bold: atom.bold });
    currentWidth += atomWidth;
  }

  flushLine();
  return lines;
}

export interface AutoFitResult {
  fontSizePx: number;
  lineHeightPx: number;
  lines: WrappedLine[];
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

  const fallbackLines = wrapStyledText(text, minFontPx, maxWidth, measure);
  const lineHeightPx = Math.round(minFontPx * lineHeightRatio);
  return {
    fontSizePx: minFontPx,
    lineHeightPx,
    lines: fallbackLines,
    clipped: fallbackLines.length * lineHeightPx > maxHeight,
  };
}
