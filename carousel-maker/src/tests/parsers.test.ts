/**
 * @module tests/parsers
 * Unit tests for bidirectional Markdown outline parsing/serialization, RFC-4180 CSV row parsing,
 * and carousel word counting.
 */
import { describe, expect, it } from 'vitest';
import {
  countDeckWords,
  parseCsvRows,
  parseCsvToSlides,
  parseMarkdownOutlineToSlides,
  serializeSlidesToMarkdown,
} from '../engine/parsers';

describe('Markdown Outline & CSV Bulk Importers', () => {
  it('parses --- separated Markdown outlines into typed Cover, Stats, Myth/Fact, Checklist & CTA slides', () => {
    const md = `# Launch Faster With **Zero Clutter**
Stop wrestling slide boxes manually.

---
# 21.8% Higher Engagement
Native carousels hold **18-32s dwell**.

---
# Old Way vs New Way
Don't: Spend 60 minutes dragging boxes in generic tools.
Do: Write clean Markdown and export crisp **2x PDFs**.

---
# Pre-Publish Checklist
- [ ] <= 8-word cover hook
- [ ] Clear 80px safe zones
- [ ] >= 4.5:1 WCAG contrast

---
# Try It Free Today
Start your next carousel cleanly.
CTA: https://example.com/start`;

    const slides = parseMarkdownOutlineToSlides(md);
    expect(slides.length).toBe(5);
    expect(slides[0]!.archetype).toBe('cover-hook');
    expect(slides[1]!.archetype).toBe('big-stat');
    expect(slides[1]!.statValue).toBe('21.8%');
    expect(slides[2]!.archetype).toBe('myth-vs-fact');
    expect(slides[2]!.mythText).toContain('60 minutes');
    expect(slides[2]!.factText).toContain('**2x PDFs**');
    expect(slides[3]!.archetype).toBe('checklist');
    expect(slides[3]!.checklistItems.length).toBe(3);
    expect(slides[4]!.archetype).toBe('cta-qr');
    expect(slides[4]!.ctaUrl).toBe('https://example.com/start');

    const serialized = serializeSlidesToMarkdown(slides);
    expect(serialized).toContain('# Launch Faster With **Zero Clutter**');
    const reparsed = parseMarkdownOutlineToSlides(serialized);
    expect(reparsed.length).toBe(slides.length);
  });

  it('splits by # Heading boundaries when --- delimiters are omitted', () => {
    const md = `# First Cover Hook
Subline

# 01. Second Point
Concise breakdown

# Save & Follow
CTA: example.org/docs`;

    const slides = parseMarkdownOutlineToSlides(md);
    expect(slides.length).toBe(3);
    expect(slides[0]!.archetype).toBe('cover-hook');
    expect(slides[1]!.archetype).toBe('classic-point');
    expect(slides[1]!.indexLabel).toBe('01');
    expect(slides[2]!.archetype).toBe('cta-qr');
    expect(slides[2]!.ctaUrl).toBe('https://example.org/docs');
  });

  it('parses RFC-4180 CSV with quoted commas, escaped quotes, and literal newlines', () => {
    const csv = `archetype,eyebrow,headline,body
cover-hook,GROWTH,"Scale ""Zero-Upload"" Tools, Fast","Step 1\\nStep 2"
big-stat,DATA,3.7x Dwell,High completion rate`;

    const rows = parseCsvRows(csv);
    expect(rows.length).toBe(3);
    expect(rows[1]![2]).toBe('Scale "Zero-Upload" Tools, Fast');

    const slides = parseCsvToSlides(csv);
    expect(slides.length).toBe(2);
    expect(slides[0]!.archetype).toBe('cover-hook');
    expect(slides[1]!.archetype).toBe('big-stat');
    expect(countDeckWords(slides[0]!)).toBeGreaterThanOrEqual(6);
  });
});
