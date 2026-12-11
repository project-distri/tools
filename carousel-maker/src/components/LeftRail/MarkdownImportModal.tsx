/**
 * @module MarkdownImportModal
 *
 * Role in app pipeline:
 *   Bidirectional Markdown outline editor & importer modal (`---` slide separators or `#` headings).
 *   Converts plain Markdown outlines into structured `SlideItem[]` archetypes via
 *   `parseMarkdownOutlineToSlides`, and can also round-trip the user's current deck back into
 *   Markdown text via `serializeSlidesToMarkdown` ("Load Current Deck").
 *
 * Inputs / Outputs:
 *   - Reads `ui.markdownModalOpen` and `deck.slides` from `useCarouselStore`.
 *   - Calls `replaceSlides(previewSlides)` and closes on submit.
 *
 * Critical Invariants & Gotchas:
 *   - `previewSlides` is parsed live on every keystroke; keep `SAMPLE_MD` aligned with
 *     `parseMarkdownOutlineToSlides` heuristics (`#` cover, `01.` classic point, numeric stat,
 *     `- [ ]` checklist, and `CTA:` footer detection).
 *   - Also auto-opened on boot when URL contains `?preset=markdown` (`App.tsx` + `bootPresets.ts`).
 */

import { X } from 'lucide-react';
import { useState } from 'react';
import { parseMarkdownOutlineToSlides, serializeSlidesToMarkdown } from '../../engine/parsers';
import { useCarouselStore } from '../../state/store';

/** Default starter Markdown outline showcasing Cover, Point, Stat, Checklist, and CTA syntax. */
const SAMPLE_MD = `# How **Solo Founders** Ship 10x Faster
Turn raw rough notes into clean PDF carousels in under a minute.

---
# 01. Write Text First, Not Boxes
Draft your points as a clean Markdown outline before touching layout spacing.

---
# 21.8% Median LinkedIn Engagement
Carousels deliver **3x to 6x higher dwell** than text posts or plain link drops.

---
# My Checklist Before Exporting
- [ ] Cover hook fits in <= 8 words
- [ ] Every slide holds **1 core idea**
- [ ] Verify 80px Safe Zones are clear

---
# Save This Playbook
Grab the weekly teardown notes below.
CTA: https://example.com`;

/**
 * Modal dialog for pasting or round-trip editing a carousel deck in Markdown outline syntax.
 */
export function MarkdownImportModal() {
  const open = useCarouselStore((s) => s.ui.markdownModalOpen);
  const slides = useCarouselStore((s) => s.deck.slides);
  const replaceSlides = useCarouselStore((s) => s.replaceSlides);
  const setUi = useCarouselStore((s) => s.setUi);
  const [text, setText] = useState(SAMPLE_MD);

  if (!open) return null;

  // Live-parse editor text so the detected slide count & button state reflect validity immediately.
  const previewSlides = parseMarkdownOutlineToSlides(text);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div
        className="w-full max-w-xl rounded-2xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--surface-panel)',
          border: '1px solid var(--border-strong)',
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold">Paste Outline / Markdown (--- or # Headings)</h2>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Auto-maps Slide 1 to Cover Hook, middle slides to structured cards/checklists/stats, and final slide to CTA.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Markdown modal"
            onClick={() => setUi({ markdownModalOpen: false })}
            className="rounded-lg p-1.5 hover:opacity-80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <textarea
          rows={12}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="font-mono-num studio-focus w-full resize-none rounded-xl p-3 text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs" style={{ color: 'var(--status-success)' }}>
              Detected <strong>{previewSlides.length}</strong> slides
            </span>
            {/* Round-trip serialize current store slides back into editable Markdown */}
            <button
              type="button"
              onClick={() => setText(serializeSlidesToMarkdown(slides))}
              className="rounded-lg border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Load Current Deck
            </button>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setUi({ markdownModalOpen: false })}
              className="rounded-lg px-3 py-1.5 text-xs font-medium"
              style={{ backgroundColor: 'var(--surface-raised)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={previewSlides.length === 0}
              onClick={() => {
                replaceSlides(previewSlides);
                setUi({ markdownModalOpen: false });
              }}
              className="rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-foreground)',
              }}
            >
              Generate {previewSlides.length} Slides
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
