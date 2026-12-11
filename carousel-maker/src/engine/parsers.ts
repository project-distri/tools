/**
 * @module engine/parsers
 *
 * Bidirectional Markdown / RFC-4180 CSV outline parsers and copy word counters.
 *
 * Role in app pipeline:
 * - Converts pasted LLM/creator outlines (`parseMarkdownOutlineToSlides`) and tabular
 *   spreadsheets (`parseCsvToSlides`) into normalized `SlideItem[]` consumed by `store.replaceSlides`.
 * - Round-trips structured `SlideItem[]` back into clean `---`-delimited Markdown
 *   (`serializeSlidesToMarkdown`) for bulk editing.
 * - Counts visible slide words (`countDeckWords`) for `TypographyGuardrailReport` in
 *   `engine/slideRenderer.ts`.
 *
 * Inputs / Outputs:
 * - Pure deterministic string-to-`SlideItem[]` and `SlideItem[]`-to-string functions.
 *
 * Critical invariants & gotchas:
 * - Chunk splitting in `parseMarkdownOutlineToSlides` follows strict priority:
 *   1) `---` horizontal rules on their own lines, else
 *   2) `# ` H1 headings via lookahead split, else
 *   3) double-newline (`\n{2,}`) paragraph blocks.
 * - Ordering of archetype heuristics matters: numbered list prefixes (`01. `, `1) `) are
 *   extracted BEFORE `big-stat` matching so `"01. Build Systems"` becomes `classic-point`
 *   with `indexLabel: '01'` instead of misreading `"01"` as a hero statistic!
 * - `checklist` requires at least 2 parsed bullet items (`checklistItems.length >= 2`) to
 *   avoid turning a single bulleted note into a checklist card.
 * - `parseCsvToSlides` requires a header row + at least 1 data row (`rows.length >= 2`)
 *   and unescapes literal `\n` sequences inside cells before scanning checklist items.
 */

import { createEmptySlide } from '../presets/starterDeck';
import type { SlideArchetype, SlideItem } from '../types/carousel';

/** Generates a timestamp-scoped unique slide ID for imported chunks. */
function makeSlideId(idx: number): string {
  return `slide-imp-${Date.now()}-${idx}`;
}

/**
 * Parses rough creator notes separated by `---` horizontal dividers OR `# Heading` markers
 * into structured slides:
 * - Slide 1 -> `cover-hook`
 * - Middle slides -> heuristically classified (`checklist`, `myth-vs-fact`, `big-stat`, `quote-callout`, or `classic-point`)
 * - Last slide (>=2 slides) -> `cta-qr` (preserving trailing CTA URL if found)
 */
export function parseMarkdownOutlineToSlides(rawInput: string): SlideItem[] {
  const normalized = rawInput.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Select slide delimiter strategy by highest-signal Markdown boundary present
  let chunks: string[];
  if (/^\s*---\s*$/m.test(normalized)) {
    chunks = normalized
      .split(/^\s*---\s*$/m)
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (/^\s*#\s+/m.test(normalized)) {
    // Positive lookahead keeps each `# Heading` attached to its following slide chunk
    chunks = normalized
      .split(/(?=^\s*#\s+)/m)
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    chunks = normalized
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  if (chunks.length === 0) return [];

  return chunks.map((chunk, idx) => {
    const lines = chunk
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    // Extract any inline http(s) URL first, then allow an explicit `CTA:` / `Link:` / `URL:` line to override & strip itself from body copy
    const urlMatch = chunk.match(/https?:\/\/[^\s)]+/i);
    const ctaLineIdx = lines.findIndex((l) => /^(?:cta|link|url)\s*:/i.test(l));
    let extractedCtaUrl = urlMatch ? urlMatch[0] : '';
    if (ctaLineIdx >= 0) {
      const afterColon = lines[ctaLineIdx]!.replace(/^(?:cta|link|url)\s*:/i, '').trim();
      if (afterColon) {
        extractedCtaUrl = /^https?:\/\//i.test(afterColon) ? afterColon : `https://${afterColon}`;
      }
      lines.splice(ctaLineIdx, 1);
    }

    // Optional explicit [archetype] directive e.g. "# Title" or "EYEBROW:"
    let headline = 'Slide Takeaway';
    const bodyLines: string[] = [];
    const checklistItems: string[] = [];

    for (const line of lines) {
      if (headline === 'Slide Takeaway' && /^#{1,3}\s+/.test(line)) {
        headline = line.replace(/^#{1,3}\s+/, '').trim();
      } else if (/^[-*]\s*\[[ xX]\]\s+/.test(line) || /^[-*✓]\s+/.test(line)) {
        // Capture Markdown task items (`- [ ]`, `* [x]`) and bullet/checkmark lines
        checklistItems.push(line.replace(/^[-*✓]\s*(\[[ xX]\]\s*)?/, '').trim());
      } else if (headline === 'Slide Takeaway') {
        // First plain line acts as fallback headline when no `#` heading exists
        headline = line;
      } else {
        bodyLines.push(line);
      }
    }

    // Strip leading "01." / "1)" list prefix cleanly BEFORE big-stat detection so "01. Step" stays classic-point
    let indexLabel = String(idx).padStart(2, '0');
    const explicitNumberMatch = headline.match(/^(\d{1,2})[.)]\s+(.+)$/);
    if (explicitNumberMatch) {
      indexLabel = explicitNumberMatch[1]!.padStart(2, '0');
      headline = explicitNumberMatch[2]!.trim();
    }

    const body = bodyLines.join(' ').trim();
    const isFirst = idx === 0;
    const isLast = chunks.length >= 2 && idx === chunks.length - 1;

    let archetype: SlideArchetype = 'classic-point';
    let statValue = '3.7×';
    let mythText = '';
    let factText = '';
    let quoteAuthor = '';

    // Classify slide archetype in decreasing specificity order
    if (isFirst) {
      archetype = 'cover-hook';
    } else if (isLast || /(?:cta\b|follow|bookmark|subscribe|visit)/i.test(chunk)) {
      archetype = 'cta-qr';
    } else if (checklistItems.length >= 2) {
      archetype = 'checklist';
    } else if (/^(?:don'?t|myth|before|avoid)\s*:/im.test(chunk) && /^(?:do|fact|after|instead)\s*:/im.test(chunk)) {
      // Paired negative + positive prefix lines trigger side-by-side / stacked `myth-vs-fact`
      archetype = 'myth-vs-fact';
      const mythLine = lines.find((l) => /^(?:don'?t|myth|before|avoid)\s*:/i.test(l));
      const factLine = lines.find((l) => /^(?:do|fact|after|instead)\s*:/i.test(l));
      mythText = mythLine ? mythLine.replace(/^[^:]+:\s*/, '') : body;
      factText = factLine ? factLine.replace(/^[^:]+:\s*/, '') : '';
    } else if (/^[>"“]/.test(headline) || /^quote\s*:/i.test(headline)) {
      archetype = 'quote-callout';
      headline = headline.replace(/^quote\s*:\s*/i, '').replace(/^[>"“]+|[”"]$/g, '').trim();
      quoteAuthor = body || 'Founder Note';
    } else if (!explicitNumberMatch) {
      // Detect leading currency/multiplier/percentage metrics (e.g., "$42k", "3.4x", "99.9%") when paired with body context
      const statMatch = headline.match(
        /^(\$?\d+(?:[.,]\d+)?(?:\s*(?:%|x|×|k|m|b|\+))+|\$\d+(?:[.,]\d+)?)(?=\s|$)/i
      );
      if (statMatch && statMatch[1] && body.length > 0) {
        archetype = 'big-stat';
        statValue = statMatch[1].trim();
        const strippedHeadline = headline.slice(statMatch[0].length).replace(/^[:–—-\s]+/, '').trim();
        if (strippedHeadline) headline = strippedHeadline;
      }
    }

    return createEmptySlide(makeSlideId(idx), {
      archetype,
      eyebrow: isFirst ? 'PLAYBOOK' : isLast ? 'NEXT STEP' : `POINT ${indexLabel}`,
      indexLabel,
      headline,
      body: body || (isFirst ? 'Swipe through for the concise breakdown.' : ''),
      statValue,
      statAttribution: 'Founder Benchmark',
      mythText: mythText || undefined,
      factText: factText || undefined,
      quoteAuthor: quoteAuthor || 'Field Note',
      checklistItems:
        checklistItems.length > 0
          ? checklistItems
          : createEmptySlide(makeSlideId(idx)).checklistItems,
      ctaButtonText: archetype === 'cta-qr' && extractedCtaUrl ? 'Learn More →' : '',
      ctaUrl: extractedCtaUrl,
      ctaShowQr: archetype === 'cta-qr',
    });
  });
}

/**
 * Serializes existing carousel slides back into clean `---` Markdown for rapid bulk editing.
 */
export function serializeSlidesToMarkdown(slides: SlideItem[]): string {
  return slides
    .map((s) => {
      const lines: string[] = [];
      // Re-attach numeric index prefix on classic points so re-importing preserves `indexLabel`
      const prefix = s.archetype === 'classic-point' && s.indexLabel.trim() ? `${s.indexLabel.trim()}. ` : '';
      // Prepend `statValue` to big-stat headlines unless already present at start of headline
      const head =
        s.archetype === 'big-stat' &&
        s.statValue.trim() &&
        !s.headline.trim().toLowerCase().startsWith(s.statValue.trim().toLowerCase())
          ? `${s.statValue.trim()} ${s.headline.trim()}`.trim()
          : s.headline.trim() || 'Slide Headline';
      lines.push(`# ${prefix}${head}`);
      if (s.archetype === 'checklist') {
        for (const item of s.checklistItems) {
          if (item.trim()) lines.push(`- [ ] ${item.trim()}`);
        }
      } else if (s.archetype === 'myth-vs-fact') {
        lines.push(`${s.mythLabel || 'Avoid'}: ${s.mythText || ''}`);
        lines.push(`${s.factLabel || 'Do'}: ${s.factText || ''}`);
      } else if (s.body.trim()) {
        lines.push(s.body.trim());
      }
      if (s.archetype === 'cta-qr' && s.ctaUrl.trim()) {
        lines.push(`CTA: ${s.ctaUrl.trim()}`);
      }
      return lines.join('\n');
    })
    .join('\n\n---\n\n');
}

/**
 * Standard RFC-4180 CSV parser supporting quoted fields, embedded commas, escaped quotes (""),
 * and literal `\n` escapes inside cells.
 */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const text = csvText.replace(/\r\n/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      // RFC-4180 doubled quotes inside a quoted field decode to a literal `"`
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      // Skip completely empty rows (trailing newlines or blank spacer lines)
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  // Flush final row if CSV did not end with a trailing newline
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

/** Allowed explicit `archetype` column values recognized by `parseCsvToSlides`. */
const VALID_ARCHETYPES = new Set<SlideArchetype>([
  'cover-hook',
  'classic-point',
  'big-stat',
  'myth-vs-fact',
  'quote-callout',
  'checklist',
  'image-showcase',
  'cta-qr',
]);

/**
 * Maps a CSV string (header row + >=1 data rows) into `SlideItem[]` using fuzzy header matching
 * (`archetype`/`type`/`layout`, `eyebrow`/`tag`/`kicker`, `headline`/`title`, `body`/`content`, etc.).
 */
export function parseCsvToSlides(csvText: string): SlideItem[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headers = rows[0]!.map((h) => h.toLowerCase().trim());
  const colIndex = (candidates: string[], fallback = -1) => {
    const idx = headers.findIndex((h) => candidates.some((c) => h.includes(c)));
    return idx >= 0 ? idx : fallback;
  };

  const archIdx = colIndex(['archetype', 'type', 'layout']);
  const eyebrowIdx = colIndex(['eyebrow', 'tag', 'kicker', 'label']);
  const headlineIdx = colIndex(['headline', 'title', 'heading'], 0);
  const bodyIdx = colIndex(['body', 'content', 'copy', 'text'], Math.min(1, headers.length - 1));
  const statIdx = colIndex(['stat', 'metric', 'number']);
  const urlIdx = colIndex(['url', 'link', 'cta_url']);

  return rows.slice(1).map((cols, idx) => {
    const rawArch = (archIdx >= 0 ? cols[archIdx] : '')?.toLowerCase().trim() as SlideArchetype;
    const isFirst = idx === 0;
    // `rows.length - 2` accounts for header row + 0-based `rows.slice(1)` indexing
    const isLast = rows.length >= 3 && idx === rows.length - 2;
    const archetype: SlideArchetype = VALID_ARCHETYPES.has(rawArch)
      ? rawArch
      : isFirst
        ? 'cover-hook'
        : isLast
          ? 'cta-qr'
          : 'classic-point';

    // Convert escaped `\n` sequences inside spreadsheet cells into real newlines for checklist parsing
    const rawBody = (bodyIdx >= 0 ? cols[bodyIdx] : '')?.replace(/\\n/g, '\n') ?? '';
    const checklistLines = rawBody
      .split('\n')
      .map((l) => l.replace(/^[-*✓]\s*(\[[ xX]\]\s*)?/, '').trim())
      .filter(Boolean);

    return createEmptySlide(makeSlideId(idx + 100), {
      archetype,
      indexLabel: String(idx).padStart(2, '0'),
      eyebrow: (eyebrowIdx >= 0 ? cols[eyebrowIdx] : '') || (isFirst ? 'SERIES' : `SLIDE ${idx + 1}`),
      headline: (headlineIdx >= 0 ? cols[headlineIdx] : '') || `Slide ${idx + 1}`,
      body: rawBody.replace(/\n+/g, ' '),
      statValue: (statIdx >= 0 ? cols[statIdx] : '') || '3.7×',
      checklistItems:
        checklistLines.length >= 2 ? checklistLines : createEmptySlide(makeSlideId(idx)).checklistItems,
      ctaUrl: (urlIdx >= 0 ? cols[urlIdx] : '') || 'https://example.com',
    });
  });
}

/**
 * Counts visible copy words on a slide (headline + body + archetype-specific myth/fact or checklist items),
 * stripping `**` emphasis markers before tokenizing on whitespace.
 */
export function countDeckWords(slide: SlideItem): number {
  const joined = [
    slide.headline,
    slide.body,
    slide.archetype === 'myth-vs-fact' ? `${slide.mythText} ${slide.factText}` : '',
    slide.archetype === 'checklist' ? slide.checklistItems.join(' ') : '',
  ]
    .join(' ')
    .replace(/\*\*/g, '');
  return joined.trim().split(/\s+/).filter(Boolean).length;
}
