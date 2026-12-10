import {
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Eye,
  EyeOff,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useCarouselStore } from '../../state/store';

export function Filmstrip() {
  const deck = useCarouselStore((s) => s.deck);
  const setActiveSlide = useCarouselStore((s) => s.setActiveSlide);
  const addSlide = useCarouselStore((s) => s.addSlide);
  const duplicateSlide = useCarouselStore((s) => s.duplicateSlide);
  const toggleHideSlide = useCarouselStore((s) => s.toggleHideSlide);
  const deleteSlide = useCarouselStore((s) => s.deleteSlide);
  const reorderSlides = useCarouselStore((s) => s.reorderSlides);

  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const visibleCount = deck.slides.filter((s) => !s.hidden).length;
  const estDwellSec = Math.round(visibleCount * 3.5);
  const inSweetSpot = visibleCount >= 7 && visibleCount <= 12;

  return (
    <div
      className="shrink-0 border-t px-3 py-2"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Horizontal Scrollable Slide Cards */}
      <div className="studio-scroll flex items-center gap-2 overflow-x-auto pb-1.5">
        {deck.slides.map((slide, idx) => {
          const active = slide.id === deck.activeSlideId;
          return (
            <div
              key={slide.id}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIdx !== null && dragIdx !== idx) {
                  reorderSlides(dragIdx, idx);
                }
                setDragIdx(null);
              }}
              onDragEnd={() => setDragIdx(null)}
              onClick={() => setActiveSlide(slide.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveSlide(slide.id);
                }
              }}
              className="group relative flex w-36 shrink-0 cursor-pointer flex-col justify-between rounded-xl p-2 text-left transition"
              style={{
                backgroundColor: active ? 'var(--surface-raised)' : 'var(--surface-canvas)',
                border: active
                  ? '2px solid var(--accent-primary)'
                  : '1px solid var(--border-hairline)',
                opacity: slide.hidden ? 0.45 : 1,
              }}
            >
              <div className="mb-1 flex items-center justify-between gap-1">
                <span className="font-mono-num text-[10px] font-bold" style={{ color: 'var(--accent-primary)' }}>
                  #{idx + 1} · {slide.archetype.split('-')[0]}
                </span>
                <div
                  className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    aria-label={`Move slide ${idx + 1} left`}
                    disabled={idx === 0}
                    onClick={() => reorderSlides(idx, idx - 1)}
                    className="rounded p-0.5 hover:bg-white/10 disabled:opacity-25"
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move slide ${idx + 1} right`}
                    disabled={idx === deck.slides.length - 1}
                    onClick={() => reorderSlides(idx, idx + 1)}
                    className="rounded p-0.5 hover:bg-white/10 disabled:opacity-25"
                  >
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="line-clamp-2 min-h-[28px] text-[11px] font-medium leading-tight">
                {slide.headline.replace(/\*\*/g, '') || 'Untitled Slide'}
              </div>

              <div
                className="mt-1.5 flex items-center justify-end gap-1 border-t pt-1"
                style={{ borderColor: 'var(--border-hairline)' }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  title="Duplicate slide"
                  aria-label={`Duplicate slide ${idx + 1}`}
                  onClick={() => duplicateSlide(slide.id)}
                  className="rounded p-1 hover:bg-white/10"
                >
                  <CopyPlus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title={slide.hidden ? 'Unhide slide in export' : 'Hide slide from export'}
                  aria-label={slide.hidden ? `Show slide ${idx + 1}` : `Hide slide ${idx + 1}`}
                  onClick={() => toggleHideSlide(slide.id)}
                  className="rounded p-1 hover:bg-white/10"
                >
                  {slide.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </button>
                {deck.slides.length > 1 && (
                  <button
                    type="button"
                    title="Delete slide"
                    aria-label={`Delete slide ${idx + 1}`}
                    onClick={() => deleteSlide(slide.id)}
                    className="rounded p-1 text-rose-400 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => addSlide(deck.activeSlideId)}
          className="studio-focus flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px dashed var(--border-strong)',
            color: 'var(--accent-primary)',
          }}
        >
          <Plus className="h-4 w-4" />
          <span>Add Slide</span>
        </button>
      </div>

      {/* Footer Status Pill (Slide-Count Engine Rule) */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
            style={{
              backgroundColor: 'var(--surface-raised)',
              color: inSweetSpot ? 'var(--status-success)' : 'var(--text-secondary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: inSweetSpot ? 'var(--status-success)' : 'var(--text-muted)',
              }}
            />
            <span>
              Sweet Spot: 7–12 slides ({visibleCount} active · ~{estDwellSec}s est. dwell)
            </span>
          </span>
        </div>

        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          Unlimited slides · Drag cards to reorder · Hidden slides skipped on export
        </span>
      </div>
    </div>
  );
}
