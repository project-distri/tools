import {
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  CheckSquare,
  Columns2,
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
import { useEffect, useRef } from 'react';
import { buildTrackedCtaUrl } from '../../engine/qrHelper';
import { fileToBase64DataUrl } from '../../state/persistence';
import { useCarouselStore } from '../../state/store';
import type { SlideArchetype, TypographyGuardrailReport } from '../../types/carousel';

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

interface OutlineEditorProps {
  guardrailReport: TypographyGuardrailReport | null;
}

export function OutlineEditor({ guardrailReport }: OutlineEditorProps) {
  const deck = useCarouselStore((s) => s.deck);
  const focusField = useCarouselStore((s) => s.ui.focusField);
  const updateActiveSlide = useCarouselStore((s) => s.updateActiveSlide);
  const setDeck = useCarouselStore((s) => s.setDeck);
  const setUi = useCarouselStore((s) => s.setUi);

  const slide =
    deck.slides.find((s) => s.id === deck.activeSlideId) ?? deck.slides[0]!;

  const headlineRef = useRef<HTMLTextAreaElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const slideImageRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusField === 'headline') {
      headlineRef.current?.focus();
      setUi({ focusField: null });
    } else if (focusField === 'body') {
      bodyRef.current?.focus();
      setUi({ focusField: null });
    }
  }, [focusField, setUi]);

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

  const trackedCta = buildTrackedCtaUrl(
    slide.ctaUrl,
    deck.platformId,
    deck.title,
    slide.trackWithDistriDash
  );

  const handleSlideImageUpload = async (file: File | undefined) => {
    if (!file) return;
    const base64 = await fileToBase64DataUrl(file);
    updateActiveSlide({ imageDataUrl: base64 });
  };

  const wordCount = guardrailReport?.wordCount ?? 0;
  const coverWords = slide.headline.replace(/\*\*/g, '').trim().split(/\s+/).filter(Boolean).length;

  return (
    <div className="space-y-3 p-3">
      {/* Quick Importers Toolbar */}
      <div className="grid grid-cols-3 gap-1.5">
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
          <span>CSV Bulk</span>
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

        {slide.archetype === 'myth-vs-fact' ? (
          <div className="space-y-2">
            <div>
              <label
                htmlFor="slide-myth-label"
                className="mb-1 block text-[11px] font-medium text-rose-400"
              >
                Left / Avoid Card ({slide.mythLabel || 'Avoid'})
              </label>
              <textarea
                id="slide-myth-label"
                rows={2}
                value={slide.mythText}
                onChange={(e) => updateActiveSlide({ mythText: e.target.value })}
                className="studio-focus w-full resize-none rounded-lg px-2.5 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>
            <div>
              <label
                htmlFor="slide-fact-label"
                className="mb-1 block text-[11px] font-medium text-emerald-400"
              >
                Right / Recommended Card ({slide.factLabel || 'Recommended'})
              </label>
              <textarea
                id="slide-fact-label"
                rows={2}
                value={slide.factText}
                onChange={(e) => updateActiveSlide({ factText: e.target.value })}
                className="studio-focus w-full resize-none rounded-lg px-2.5 py-1.5 text-xs"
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
                Checklist Rows (up to 5)
              </span>
              {slide.checklistItems.length < 5 && (
                <button
                  type="button"
                  onClick={() =>
                    updateActiveSlide({
                      checklistItems: [...slide.checklistItems, 'Next actionable point'],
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
                  id={`checklist-row-${idx}`}
                  name={`checklist-row-${idx}`}
                  type="text"
                  aria-label={`Checklist item ${idx + 1}`}
                  value={item}
                  placeholder={`Step ${idx + 1}...`}
                  onChange={(e) => {
                    const next = [...slide.checklistItems];
                    next[idx] = e.target.value;
                    updateActiveSlide({ checklistItems: next });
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
              <label
                htmlFor="cta-url-input"
                className="mb-1 block text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Destination URL
              </label>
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

            {slide.trackWithDistriDash && (
              <div className="space-y-1 text-[10px]">
                <div className="truncate font-mono-num opacity-80" title={trackedCta}>
                  QR Target: {trackedCta}
                </div>
                <a
                  href="https://distridash.com/?utm_source=tools&utm_medium=carousel_cta&utm_campaign=carousel_maker"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block font-semibold underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Open DistriDash Attribution Dashboard →
                </a>
              </div>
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
