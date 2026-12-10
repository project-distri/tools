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
    <div className="border-t border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="studio-scroll flex items-center gap-2.5 overflow-x-auto pb-2">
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
              className={`flex w-32 shrink-0 cursor-pointer flex-col justify-between rounded-xl border p-2 text-left transition ${
                active
                  ? 'border-indigo-600 bg-indigo-50/40 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-500/10'
                  : 'border-zinc-200 bg-zinc-50 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-700'
              } ${slide.hidden ? 'opacity-45' : ''}`}
            >
              <div className="mb-1 flex items-center justify-between gap-1">
                <span className="font-mono-num text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                  #{idx + 1} · {slide.archetype.split('-')[0]}
                </span>
                <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    aria-label={`Move slide ${idx + 1} left`}
                    disabled={idx === 0}
                    onClick={() => reorderSlides(idx, idx - 1)}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-200/70 disabled:opacity-25 dark:hover:bg-zinc-800"
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move slide ${idx + 1} right`}
                    disabled={idx === deck.slides.length - 1}
                    onClick={() => reorderSlides(idx, idx + 1)}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-200/70 disabled:opacity-25 dark:hover:bg-zinc-800"
                  >
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="line-clamp-2 min-h-[28px] text-[11px] font-medium leading-tight text-zinc-800 dark:text-zinc-200">
                {slide.headline.replace(/\*\*/g, '') || (
                  <span className="text-zinc-400 dark:text-zinc-500">
                    {slide.archetype === 'cover-hook'
                      ? 'Cover Hook'
                      : slide.archetype === 'cta-qr'
                        ? 'Final CTA'
                        : `Slide ${idx + 1}`}
                  </span>
                )}
              </div>

              <div
                className="mt-1.5 flex items-center justify-end gap-1 border-t border-zinc-200/80 pt-1 dark:border-zinc-800"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  title="Duplicate slide"
                  aria-label={`Duplicate slide ${idx + 1}`}
                  onClick={() => duplicateSlide(slide.id)}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                >
                  <CopyPlus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title={slide.hidden ? 'Show slide in export' : 'Hide slide from export'}
                  aria-label={slide.hidden ? `Show slide ${idx + 1}` : `Hide slide ${idx + 1}`}
                  onClick={() => toggleHideSlide(slide.id)}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                >
                  {slide.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </button>
                {deck.slides.length > 1 && (
                  <button
                    type="button"
                    title="Delete slide"
                    aria-label={`Delete slide ${idx + 1}`}
                    onClick={() => deleteSlide(slide.id)}
                    className="rounded p-1 text-rose-500 hover:bg-rose-500/10"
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
          className="studio-focus flex h-[92px] w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 text-[11px] font-semibold text-indigo-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-indigo-400 dark:hover:bg-zinc-800"
        >
          <Plus className="h-4 w-4" />
          <span>Add Slide</span>
        </button>
      </div>

      {/* Footer Slide-Count Guidance Bar */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
            inSweetSpot
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
              : 'border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              inSweetSpot ? 'bg-emerald-500' : 'bg-zinc-400'
            }`}
          />
          <span>
            Sweet Spot: 7–12 slides ({visibleCount} active · ~{estDwellSec}s est. dwell)
          </span>
        </span>

        <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
          Unlimited slides · Drag to reorder
        </span>
      </div>
    </div>
  );
}
