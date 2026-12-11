/**
 * @module OutlineEditor
 *
 * Role in app pipeline:
 *   Primary slide-content authoring form inside the left-rail "Write" tab.
 *   Binds the currently selected `SlideItem` (`deck.activeSlideId`) to archetype-specific
 *   editors (`cover-hook`, `classic-point`, `big-stat`, `myth-vs-fact`, `quote-callout`,
 *   `checklist`, `image-showcase`, `cta-qr`), deck title metadata, quick importer modals
 *   (`Blueprints`, `Markdown`, `BYO AI`, `CSV`), and live Canvas guardrail telemetry.
 *
 * Inputs / Outputs:
 *   - Reads `deck`, `brandKits`, and `ui.focusField` from `useCarouselStore`.
 *   - Consumes `guardrailReport: TypographyGuardrailReport | null` computed by `SlideStage`.
 *   - Emits slide mutations via `updateActiveSlide`, `addSlide`, `duplicateSlide`, `deleteSlide`.
 *
 * Critical Invariants & Gotchas:
 *   - Inline accent markup uses `**phrase**`; `wrapSelectionBold` injects `**...**` around the
 *     current textarea selection (or `'key phrase'` if collapsed) for `textLayout.ts` parsing.
 *   - `ui.focusField` acts as a one-shot command signal from canvas click hit-testing in
 *     `SlideStage.tsx`; the effect immediately focuses the matching `<textarea>` and clears `focusField`.
 *   - Checklist rows cap at 5 items; pressing `Enter` navigates to the next input or appends a row
 *     using a 20ms timeout so React mounts the new `<input>` ref before calling `.focus()`.
 *   - On `image-showcase`, enabling `spanNextSlide` renders the left half of `imageDataUrl` on the
 *     current slide and automatically maps the right half onto `slideIndex + 1` in `slideRenderer.ts`.
 */

import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  CopyPlus,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  ListOrdered,
  Plus,
  QrCode,
  Quote,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildTrackedCtaUrl } from '../../engine/qrHelper';
import { fileToBase64DataUrl } from '../../state/persistence';
import { useCarouselStore } from '../../state/store';
import type { SlideArchetype, TypographyGuardrailReport } from '../../types/carousel';

/** Ordered archetype buttons exposed in the quick layout switcher grid. */
const QUICK_ARCHETYPES: Array<{ id: SlideArchetype; label: string; icon: typeof LayoutGrid }> = [
  { id: 'cover-hook', label: 'Cover', icon: LayoutGrid },
  { id: 'classic-point', label: 'Point', icon: ListOrdered },
  { id: 'big-stat', label: 'Stat', icon: BarChart3 },
  { id: 'myth-vs-fact', label: 'Compare', icon: Columns2 },
  { id: 'quote-callout', label: 'Quote', icon: Quote },
  { id: 'checklist', label: 'Checklist', icon: CheckSquare },
  { id: 'image-showcase', label: 'Image', icon: ImageIcon },
  { id: 'cta-qr', label: 'CTA + QR', icon: QrCode },
];

/** Props accepted by {@link OutlineEditor}. */
interface OutlineEditorProps {
  /** Latest typography auto-fit and word-count diagnostics from the live Canvas stage. */
  guardrailReport: TypographyGuardrailReport | null;
}

/**
 * Form editor for the active carousel slide, quick archetype switching, importer launch,
 * tracked CTA/QR configuration, and live LinkedIn typography guardrail indicators.
 */
export function OutlineEditor({ guardrailReport }: OutlineEditorProps) {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const focusField = useCarouselStore((s) => s.ui.focusField);
  const updateActiveSlide = useCarouselStore((s) => s.updateActiveSlide);
  const setActiveSlide = useCarouselStore((s) => s.setActiveSlide);
  const addSlide = useCarouselStore((s) => s.addSlide);
  const duplicateSlide = useCarouselStore((s) => s.duplicateSlide);
  const deleteSlide = useCarouselStore((s) => s.deleteSlide);
  const setDeck = useCarouselStore((s) => s.setDeck);
  const setUi = useCarouselStore((s) => s.setUi);

  // Store guarantees >= 1 BrandKit and >= 1 SlideItem; clamp active index safely >= 0.
  const activeKit = brandKits.find((k) => k.id === deck.brandKitId) ?? brandKits[0]!;
  const activeSlideIdx = Math.max(
    0,
    deck.slides.findIndex((s) => s.id === deck.activeSlideId)
  );
  const slide = deck.slides[activeSlideIdx] ?? deck.slides[0]!;

  const headlineRef = useRef<HTMLTextAreaElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const slideImageRef = useRef<HTMLInputElement | null>(null);
  const checklistRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [copiedCta, setCopiedCta] = useState(false);

  // Consume one-shot focus requests emitted when the user clicks headline/body regions on Canvas.
  useEffect(() => {
    if (focusField === 'headline') {
      headlineRef.current?.focus();
      setUi({ focusField: null });
    } else if (focusField === 'body') {
      bodyRef.current?.focus();
      setUi({ focusField: null });
    }
  }, [focusField, setUi]);

  /**
   * Wraps the currently highlighted substring in `headline` or `body` with `**...**`
   * accent markers (or inserts `**key phrase**` at the caret when no text is selected).
   */
  const wrapSelectionBold = (field: 'headline' | 'body') => {
    const el = field === 'headline' ? headlineRef.current : bodyRef.current;
    const current = slide[field];
    if (!el) return;
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const selected = current.slice(start, end) || 'key phrase';
    const next = `${current.slice(0, start)}**${selected}**${current.slice(end)}`;
    updateActiveSlide({ [field]: next });
  };

  // Compute live destination URL encoded into the CTA QR matrix (adds UTM params when tracking is on).
  const trackedCta = buildTrackedCtaUrl(
    slide.ctaUrl,
    deck.platformId,
    deck.title,
    slide.trackWithDistriDash
  );

  /** Converts a local screenshot/graphic upload into a Base64 data URL stored on the active slide. */
  const handleSlideImageUpload = async (file: File | undefined) => {
    if (!file) return;
    const base64 = await fileToBase64DataUrl(file);
    updateActiveSlide({ imageDataUrl: base64 });
  };

  const wordCount = guardrailReport?.wordCount ?? 0;
  // Strip `**` accent markers before counting headline words against the 8-word cover hook target.
  const coverWords = slide.headline.replace(/\*\*/g, '').trim().split(/\s+/).filter(Boolean).length;

  return (
    <div className="space-y-3 p-3">
      {/* Inline Slide Navigator Bar (prevents bouncing back and forth to bottom filmstrip) */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200/90 bg-zinc-50/80 px-2.5 py-1.5 dark:border-zinc-800 dark:bg-zinc-950/60">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={activeSlideIdx === 0}
            aria-label="Previous slide"
            onClick={() => {
              const prev = deck.slides[activeSlideIdx - 1];
              if (prev) setActiveSlide(prev.id);
            }}
            className="studio-focus rounded-md p-1 text-zinc-600 transition hover:bg-zinc-200/70 disabled:opacity-30 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono-num px-1 text-[11px] font-bold text-zinc-900 dark:text-zinc-100">
            Slide {activeSlideIdx + 1} / {deck.slides.length}
          </span>
          <button
            type="button"
            disabled={activeSlideIdx >= deck.slides.length - 1}
            aria-label="Next slide"
            onClick={() => {
              const next = deck.slides[activeSlideIdx + 1];
              if (next) setActiveSlide(next.id);
            }}
            className="studio-focus rounded-md p-1 text-zinc-600 transition hover:bg-zinc-200/70 disabled:opacity-30 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => addSlide(slide.id)}
            title="Insert new slide after current"
            className="studio-focus inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50/70 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
          >
            <Plus className="h-3 w-3" />
            <span>Add</span>
          </button>
          <button
            type="button"
            onClick={() => duplicateSlide(slide.id)}
            aria-label="Duplicate active slide"
            title="Duplicate current slide"
            className="studio-focus rounded-md p-1 text-zinc-500 transition hover:bg-zinc-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <CopyPlus className="h-3.5 w-3.5" />
          </button>
          {deck.slides.length > 1 && (
            <button
              type="button"
              onClick={() => deleteSlide(slide.id)}
              aria-label="Delete active slide"
              title="Delete current slide"
              className="studio-focus rounded-md p-1 text-rose-500 transition hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Importers & Blueprints Toolbar */}
      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={() => setUi({ blueprintModalOpen: true })}
          className="studio-focus flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <BookOpen className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
          <span>Blueprints</span>
        </button>

        <button
          type="button"
          onClick={() => setUi({ markdownModalOpen: true })}
          className="studio-focus flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <FileText className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
          <span>Markdown</span>
        </button>

        <button
          type="button"
          onClick={() => setUi({ byoAiOpen: true })}
          className="studio-focus flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <Bot className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
          <span>BYO AI</span>
        </button>

        <button
          type="button"
          onClick={() => setUi({ csvModalOpen: true })}
          className="studio-focus flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
          <span>CSV</span>
        </button>
      </div>

      {/* Deck Name */}
      <div>
        <label
          htmlFor="carousel-deck-title"
          className="mb-1 block text-[11px] font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          Deck Title (Export Filename &amp; UTM Slug)
        </label>
        <input
          id="carousel-deck-title"
          name="carousel-deck-title"
          type="text"
          value={deck.title}
          placeholder="e.g. Product Launch Playbook"
          onChange={(e) =>
            setDeck((d) => {
              d.title = e.target.value;
            })
          }
          className="studio-focus h-8 w-full rounded-lg px-2.5 text-xs placeholder:opacity-50"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        />
      </div>

      {/* Quick Slide Layout Switcher Right Inside Write Tab */}
      <div>
        <span className="mb-1.5 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Slide Layout Archetype
        </span>
        <div className="grid grid-cols-4 gap-1">
          {QUICK_ARCHETYPES.map((arch) => {
            const active = slide.archetype === arch.id;
            const Icon = arch.icon;
            return (
              <button
                key={arch.id}
                type="button"
                onClick={() => updateActiveSlide({ archetype: arch.id })}
                className={`studio-focus flex flex-col items-center justify-center gap-1 rounded-lg border py-1.5 text-[10px] font-medium transition ${
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{arch.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Dynamic Slide Content Fields */}
      <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1">
            <label
              htmlFor="slide-eyebrow"
              className="mb-1 block text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Eyebrow / Tag
            </label>
            <input
              id="slide-eyebrow"
              type="text"
              value={slide.eyebrow}
              onChange={(e) => updateActiveSlide({ eyebrow: e.target.value })}
              placeholder="e.g. STEP 01"
              className="studio-focus h-8 w-full rounded-lg px-2.5 text-xs"
              style={{
                backgroundColor: 'var(--surface-canvas)',
                border: '1px solid var(--border-hairline)',
              }}
            />
          </div>

          {slide.archetype === 'classic-point' && (
            <div className="w-20">
              <label
                htmlFor="slide-index"
                className="mb-1 block text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Number
              </label>
              <input
                id="slide-index"
                name="slide-index"
                type="text"
                placeholder="01"
                value={slide.indexLabel}
                onChange={(e) => updateActiveSlide({ indexLabel: e.target.value })}
                className="font-mono-num studio-focus h-8 w-full rounded-lg px-2 text-center text-xs placeholder:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>
          )}
        </div>

        {slide.archetype === 'big-stat' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="slide-stat-val"
                className="mb-1 block text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Big Stat / Metric
              </label>
              <input
                id="slide-stat-val"
                name="slide-stat-val"
                type="text"
                value={slide.statValue}
                placeholder="e.g. 21.8%"
                onChange={(e) => updateActiveSlide({ statValue: e.target.value })}
                className="font-mono-num studio-focus h-8 w-full rounded-lg px-2.5 text-xs font-bold placeholder:font-normal placeholder:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>
            <div>
              <label
                htmlFor="slide-stat-attr"
                className="mb-1 block text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Source / Footnote
              </label>
              <input
                id="slide-stat-attr"
                name="slide-stat-attr"
                type="text"
                value={slide.statAttribution}
                placeholder="e.g. Q4 Industry Report"
                onChange={(e) => updateActiveSlide({ statAttribution: e.target.value })}
                className="studio-focus h-8 w-full rounded-lg px-2.5 text-xs placeholder:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>
          </div>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label
              htmlFor="slide-headline"
              className="text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {slide.archetype === 'quote-callout' ? 'Quote Copy' : 'Headline'}
            </label>
            <div className="flex items-center gap-1.5">
              {slide.archetype === 'cover-hook' && (
                <span
                  className="font-mono-num text-[10px]"
                  style={{
                    color: coverWords <= 8 ? 'var(--status-success)' : 'var(--status-warning)',
                  }}
                >
                  {coverWords}/8w hook
                </span>
              )}
              <button
                type="button"
                onClick={() => wrapSelectionBold('headline')}
                title="Highlight selected text using **accent**"
                className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                style={{ backgroundColor: 'var(--surface-raised)' }}
              >
                **Accent**
              </button>
            </div>
          </div>
          <textarea
            id="slide-headline"
            name="slide-headline"
            ref={headlineRef}
            rows={2}
            value={slide.headline}
            placeholder={
              slide.archetype === 'cover-hook'
                ? 'e.g. How **8-Slide Carousels** Win 6.8× Reach'
                : 'Write a crisp headline (use **word** for accent)...'
            }
            onChange={(e) => updateActiveSlide({ headline: e.target.value })}
            className="studio-focus w-full resize-none rounded-lg px-2.5 py-2 text-xs leading-relaxed placeholder:opacity-50"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-hairline)',
            }}
          />
        </div>

        {slide.archetype === 'quote-callout' && (
          <div>
            <label
              htmlFor="slide-quote-author"
              className="mb-1 block text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Quote Attribution
            </label>
            <input
              id="slide-quote-author"
              type="text"
              value={slide.quoteAuthor}
              onChange={(e) => updateActiveSlide({ quoteAuthor: e.target.value })}
              className="studio-focus h-8 w-full rounded-lg px-2.5 text-xs"
              style={{
                backgroundColor: 'var(--surface-canvas)',
                border: '1px solid var(--border-hairline)',
              }}
            />
          </div>
        )}

        {/* Archetype-specific primary body region: Compare cards | Checklist | Image upload | Prose body */}
        {slide.archetype === 'myth-vs-fact' ? (
          <div className="space-y-2.5">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="slide-myth-title"
                  className="text-[11px] font-medium text-rose-500"
                >
                  Left Card Title &amp; Copy
                </label>
                <input
                  id="slide-myth-title"
                  name="slide-myth-title"
                  type="text"
                  value={slide.mythLabel}
                  placeholder="Avoid"
                  onChange={(e) => updateActiveSlide({ mythLabel: e.target.value })}
                  className="studio-focus h-6 w-28 rounded px-1.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--surface-canvas)',
                    border: '1px solid var(--border-hairline)',
                  }}
                />
              </div>
              <textarea
                id="slide-myth-label"
                rows={2}
                value={slide.mythText}
                placeholder="Describe the old way or pitfall..."
                onChange={(e) => updateActiveSlide({ mythText: e.target.value })}
                className="studio-focus w-full resize-none rounded-lg px-2.5 py-1.5 text-xs placeholder:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="slide-fact-title"
                  className="text-[11px] font-medium text-emerald-500"
                >
                  Right Card Title &amp; Copy
                </label>
                <input
                  id="slide-fact-title"
                  name="slide-fact-title"
                  type="text"
                  value={slide.factLabel}
                  placeholder="Do This"
                  onChange={(e) => updateActiveSlide({ factLabel: e.target.value })}
                  className="studio-focus h-6 w-28 rounded px-1.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--surface-canvas)',
                    border: '1px solid var(--border-hairline)',
                  }}
                />
              </div>
              <textarea
                id="slide-fact-label"
                rows={2}
                value={slide.factText}
                placeholder="Describe the recommended approach..."
                onChange={(e) => updateActiveSlide({ factText: e.target.value })}
                className="studio-focus w-full resize-none rounded-lg px-2.5 py-1.5 text-xs placeholder:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>
          </div>
        ) : slide.archetype === 'checklist' ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Checklist Rows (up to 5 · Enter adds next)
              </span>
              {slide.checklistItems.length < 5 && (
                <button
                  type="button"
                  onClick={() =>
                    updateActiveSlide({
                      checklistItems: [...slide.checklistItems, ''],
                    })
                  }
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium"
                  style={{ backgroundColor: 'var(--surface-raised)' }}
                >
                  <Plus className="h-3 w-3" /> Add Row
                </button>
              )}
            </div>
            {slide.checklistItems.map((item, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  ref={(el) => {
                    checklistRefs.current[idx] = el;
                  }}
                  id={`checklist-row-${idx}`}
                  name={`checklist-row-${idx}`}
                  type="text"
                  aria-label={`Checklist item ${idx + 1}`}
                  value={item}
                  placeholder={`Item ${idx + 1}...`}
                  onChange={(e) => {
                    const next = [...slide.checklistItems];
                    next[idx] = e.target.value;
                    updateActiveSlide({ checklistItems: next });
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    if (idx + 1 < slide.checklistItems.length) {
                      checklistRefs.current[idx + 1]?.focus();
                    } else if (slide.checklistItems.length < 5) {
                      updateActiveSlide({ checklistItems: [...slide.checklistItems, ''] });
                      // Defer focus until React commits the newly appended input element ref.
                      setTimeout(() => checklistRefs.current[idx + 1]?.focus(), 20);
                    }
                  }}
                  className="studio-focus h-8 flex-1 rounded-lg px-2.5 text-xs placeholder:opacity-50"
                  style={{
                    backgroundColor: 'var(--surface-canvas)',
                    border: '1px solid var(--border-hairline)',
                  }}
                />
                {slide.checklistItems.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove item ${idx + 1}`}
                    onClick={() =>
                      updateActiveSlide({
                        checklistItems: slide.checklistItems.filter((_, i) => i !== idx),
                      })
                    }
                    className="rounded p-1.5 opacity-60 hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : slide.archetype === 'image-showcase' ? (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => slideImageRef.current?.click()}
              className="studio-focus flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px dashed var(--border-strong)',
              }}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{slide.imageDataUrl ? 'Replace Screenshot / Graphic' : 'Upload Image (Base64 Local)'}</span>
            </button>
            {/* Hidden image file picker; cleared after read so replacing with a modified file works */}
            <input
              id="slide-image-upload"
              name="slide-image-upload"
              ref={slideImageRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleSlideImageUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {/* Panoramic split toggle: renderer crops left 50% here and right 50% onto next slide */}
            <label className="flex items-center justify-between text-[11px]">
              <span style={{ color: 'var(--text-secondary)' }}>Span Panoramic Across Next Slide</span>
              <input
                id="slide-span-panoramic"
                name="slide-span-panoramic"
                type="checkbox"
                checked={slide.spanNextSlide}
                onChange={(e) => updateActiveSlide({ spanNextSlide: e.target.checked })}
              />
            </label>

            <div>
              <label
                htmlFor="slide-img-cap"
                className="mb-1 block text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Image Caption
              </label>
              <input
                id="slide-img-cap"
                type="text"
                value={slide.imageCaption}
                onChange={(e) => updateActiveSlide({ imageCaption: e.target.value })}
                className="studio-focus h-8 w-full rounded-lg px-2.5 text-xs"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="slide-body"
                className="text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Body Copy (wrap **word** to accent)
              </label>
              <button
                type="button"
                onClick={() => wrapSelectionBold('body')}
                className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                style={{ backgroundColor: 'var(--surface-raised)' }}
              >
                **Accent**
              </button>
            </div>
            <textarea
              id="slide-body"
              name="slide-body"
              ref={bodyRef}
              rows={3}
              value={slide.body}
              placeholder="Write 30–50 words explaining one clear point. Wrap key phrases in **bold**..."
              onChange={(e) => updateActiveSlide({ body: e.target.value })}
              className="studio-focus w-full resize-none rounded-lg px-2.5 py-2 text-xs leading-relaxed placeholder:opacity-50"
              style={{
                backgroundColor: 'var(--surface-canvas)',
                border: '1px solid var(--border-hairline)',
              }}
            />
          </div>
        )}

        {/* CTA + QR Fields */}
        {slide.archetype === 'cta-qr' && (
          <div
            className="space-y-2 rounded-lg p-2.5"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div>
              <label
                htmlFor="cta-btn-text"
                className="mb-1 block text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                CTA Button Text
              </label>
              <input
                id="cta-btn-text"
                name="cta-btn-text"
                type="text"
                value={slide.ctaButtonText}
                placeholder="e.g. Try It Free ->"
                onChange={(e) => updateActiveSlide({ ctaButtonText: e.target.value })}
                className="studio-focus h-8 w-full rounded-lg px-2.5 text-xs placeholder:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="cta-url-input"
                  className="text-[11px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Destination URL
                </label>
                {!slide.ctaUrl.trim() && activeKit.website.trim() && (
                  <button
                    type="button"
                    onClick={() => updateActiveSlide({ ctaUrl: activeKit.website.trim() })}
                    className="text-[10px] font-semibold text-indigo-600 underline dark:text-indigo-400"
                  >
                    Use {activeKit.website.trim()}
                  </button>
                )}
              </div>
              <input
                id="cta-url-input"
                name="cta-url-input"
                type="url"
                value={slide.ctaUrl}
                onChange={(e) => updateActiveSlide({ ctaUrl: e.target.value })}
                placeholder="https://yourdomain.com"
                className="studio-focus h-8 w-full rounded-lg px-2.5 text-xs placeholder:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>

            <label className="flex items-center justify-between text-[11px]">
              <span style={{ color: 'var(--text-secondary)' }}>Show Free Static QR Code</span>
              <input
                id="cta-show-qr"
                name="cta-show-qr"
                type="checkbox"
                checked={slide.ctaShowQr}
                onChange={(e) => updateActiveSlide({ ctaShowQr: e.target.checked })}
              />
            </label>

            {/* In-Editor Attribution Bridge Toggle (Sec 5.1) */}
            <label
              className="flex cursor-pointer items-start gap-2 rounded-lg p-2 text-[11px] leading-snug"
              style={{
                backgroundColor: 'var(--surface-canvas)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <input
                id="cta-track-distridash"
                name="cta-track-distridash"
                type="checkbox"
                className="mt-0.5 shrink-0"
                checked={slide.trackWithDistriDash}
                onChange={(e) => updateActiveSlide({ trackWithDistriDash: e.target.checked })}
              />
              <span style={{ color: 'var(--text-secondary)' }}>
                Want to see if this carousel converts to signups and revenue?{' '}
                <span style={{ color: 'var(--accent-primary)' }} className="font-semibold">
                  Generate a DistriDash-tracked QR &amp; UTM link →
                </span>
              </span>
            </label>

            {/* Tracked URL preview + copy action when destination URL is non-empty */}
            {trackedCta ? (
              <div className="space-y-1 text-[10px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 truncate font-mono-num opacity-80" title={trackedCta}>
                    QR encodes: {trackedCta}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(trackedCta);
                        setCopiedCta(true);
                        setTimeout(() => setCopiedCta(false), 1500);
                      } catch {
                        // Clipboard unavailable
                      }
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
                    style={{ backgroundColor: 'var(--surface-canvas)' }}
                  >
                    {copiedCta ? <Check className="h-2.5 w-2.5 text-emerald-500" /> : <Copy className="h-2.5 w-2.5" />}
                    <span>{copiedCta ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                {slide.trackWithDistriDash && (
                  <a
                    href="https://distridash.com/?utm_source=tools&utm_medium=carousel_cta&utm_campaign=carousel_maker"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block font-semibold underline"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    Open DistriDash Attribution Dashboard →
                  </a>
                )}
              </div>
            ) : (
              slide.ctaShowQr && (
                <div className="text-[10px] text-amber-600 dark:text-amber-400">
                  Enter a Destination URL above to generate your scannable static QR code.
                </div>
              )
            )}
          </div>
        )}
      </div>

      {/* Live Guardrail Health Pills */}
      {guardrailReport && (
        <div
          className="space-y-1.5 rounded-lg p-2.5 text-[11px]"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {/* Word-count & auto-fitted font-size telemetry pills (floors: 36px heading, 24px body) */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-mono-num rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--surface-raised)',
                color:
                  wordCount === 0
                    ? 'var(--text-secondary)'
                    : wordCount <= 55
                      ? 'var(--status-success)'
                      : 'var(--status-warning)',
              }}
            >
              {wordCount} words (30–50 ideal)
            </span>
            <span
              className="font-mono-num rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--surface-raised)',
                color:
                  guardrailReport.resolvedHeadingPx >= 36
                    ? 'var(--status-success)'
                    : 'var(--status-warning)',
              }}
            >
              Head {guardrailReport.resolvedHeadingPx}px
            </span>
            <span
              className="font-mono-num rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--surface-raised)',
                color:
                  guardrailReport.resolvedBodyPx >= 24
                    ? 'var(--status-success)'
                    : 'var(--status-warning)',
              }}
            >
              Body {guardrailReport.resolvedBodyPx}px
            </span>
          </div>

          {wordCount === 0 ? (
            <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              Empty slide — type your copy above or click <strong>Try Example</strong>.
            </div>
          ) : guardrailReport.warnings.length === 0 ? (
            <div className="flex items-center gap-1.5 text-[10px]" style={{ color: 'var(--status-success)' }}>
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span>Passes LinkedIn mobile typography &amp; pacing guardrails</span>
            </div>
          ) : (
            <div className="space-y-1">
              {guardrailReport.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-1.5 text-[10px]"
                  style={{ color: 'var(--status-warning)' }}
                >
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
