import {
  BarChart3,
  CheckSquare,
  Columns2,
  Image as ImageIcon,
  LayoutGrid,
  ListOrdered,
  QrCode,
  Quote,
} from 'lucide-react';
import { useCarouselStore } from '../../state/store';
import type { SlideArchetype } from '../../types/carousel';

const ARCHETYPES: Array<{
  id: SlideArchetype;
  label: string;
  desc: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'cover-hook', label: 'Cover Hook', desc: 'Slide 1', icon: LayoutGrid },
  { id: 'classic-point', label: 'Classic Point', desc: '01 + Card', icon: ListOrdered },
  { id: 'big-stat', label: 'Big Stat', desc: 'Proof Metric', icon: BarChart3 },
  { id: 'myth-vs-fact', label: 'Myth vs Fact', desc: 'Do / Not That', icon: Columns2 },
  { id: 'quote-callout', label: 'Quote Card', desc: 'Pull Quote', icon: Quote },
  { id: 'checklist', label: 'Checklist', desc: 'Recap Steps', icon: CheckSquare },
  { id: 'image-showcase', label: 'Image Slot', desc: 'UI Screenshot', icon: ImageIcon },
  { id: 'cta-qr', label: 'CTA + QR', desc: 'Final Slide', icon: QrCode },
];

export function LayoutSwitcher() {
  const deck = useCarouselStore((s) => s.deck);
  const updateActiveSlide = useCarouselStore((s) => s.updateActiveSlide);
  const setDeck = useCarouselStore((s) => s.setDeck);

  const slide = deck.slides.find((s) => s.id === deck.activeSlideId) ?? deck.slides[0]!;

  return (
    <div className="space-y-3 pt-1">
      <div>
        <span
          className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide"
          style={{ color: 'var(--text-secondary)' }}
        >
          Slide Layout Archetype
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {ARCHETYPES.map((arch) => {
            const active = slide.archetype === arch.id;
            const Icon = arch.icon;
            return (
              <button
                key={arch.id}
                type="button"
                onClick={() => updateActiveSlide({ archetype: arch.id })}
                className="studio-focus flex items-center gap-2 rounded-lg px-2 py-2 text-left transition hover:opacity-90"
                style={{
                  backgroundColor: active
                    ? 'var(--accent-primary)'
                    : 'var(--surface-canvas)',
                  color: active ? 'var(--accent-foreground)' : 'var(--text-primary)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-semibold">{arch.label}</div>
                  <div
                    className="truncate text-[9px]"
                    style={{ opacity: active ? 0.85 : 0.65 }}
                  >
                    {arch.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Continuous Polish & Readability Toggles */}
      <div
        className="space-y-2 border-t pt-3 text-[11px]"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <span
          className="block text-[11px] font-semibold uppercase tracking-wide"
          style={{ color: 'var(--text-secondary)' }}
        >
          Swipe Polish &amp; Fit
        </span>

        <label className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>Progress Bar &amp; Counter (01/08)</span>
          <input
            id="polish-progress-bar"
            name="polish-progress-bar"
            type="checkbox"
            checked={deck.showProgressBar}
            onChange={(e) =>
              setDeck((d) => {
                d.showProgressBar = e.target.checked;
              })
            }
          />
        </label>

        <label className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>Right-Edge &ldquo;Swipe →&rdquo; Cue</span>
          <input
            id="polish-swipe-cue"
            name="polish-swipe-cue"
            type="checkbox"
            checked={deck.showSwipeCue}
            onChange={(e) =>
              setDeck((d) => {
                d.showSwipeCue = e.target.checked;
              })
            }
          />
        </label>

        <label className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>Auto-Fit Long Copy Typography</span>
          <input
            id="polish-auto-fit"
            name="polish-auto-fit"
            type="checkbox"
            checked={deck.autoFitText}
            onChange={(e) =>
              setDeck((d) => {
                d.autoFitText = e.target.checked;
              })
            }
          />
        </label>
      </div>
    </div>
  );
}
