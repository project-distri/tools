/**
 * @module MultiScreenControls
 * Multi-subject arrangement bar shown below `TopActionBar` when `doc.mode === 'multi'`.
 *
 * Role in app pipeline:
 * - Lets users choose between 6 multi-screen composition templates (`doc.multiLayout`)
 *   and manage up to 6 `MockupSubject` slots (`doc.subjects`).
 * - Selecting a slot chip updates `ui.activeSubjectId`, which binds `RightInspector`
 *   (frame style, tilt, padding, bevels) to that specific device/window slot while the
 *   stage renders all slots together.
 *
 * Critical Invariants & Gotchas:
 * - Hard-capped at 6 subjects (`subjects.length < 6`) and minimum 1 subject (`subjects.length > 1`
 *   before showing delete/rotate actions) so `renderer2d` multi-layout grids never receive an
 *   empty subject list or overflow layout slots.
 * - Deleting the currently selected slot immediately reassigns `ui.activeSubjectId` to the
 *   first remaining slot so `RightInspector` never points to a deleted subject ID.
 */
import { ArrowLeftRight, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { MultiLayoutId } from '../types/studio';
import { createDefaultSubject, useStudioStore } from '../state/store';

/** Props for {@link MultiScreenControls}. */
interface MultiScreenControlsProps {
  /** Opens `App.tsx`'s hidden image `<input type="file">`, appending into `doc.subjects` when `< 6`. */
  onAddScreenshotClick: () => void;
}

/** Supported multi-screen composition presets rendered by `renderer2d` in `'multi'` mode. */
const MULTI_TEMPLATES: Array<{ id: MultiLayoutId; label: string }> = [
  { id: 'side-by-side', label: 'Side-by-Side' },
  { id: 'before-after', label: 'Before / After' },
  { id: 'fan', label: 'Angled Fan' },
  { id: 'bento', label: 'Bento Grid' },
  { id: 'desktop-mobile', label: 'Desktop + Mobile' },
  { id: 'panorama', label: 'Store Panorama' },
];

/**
 * Multi-screen layout selector and subject slot manager bar.
 */
export function MultiScreenControls({ onAddScreenshotClick }: MultiScreenControlsProps) {
  const multiLayout = useStudioStore((s) => s.multiLayout);
  const subjects = useStudioStore((s) => s.subjects);
  const activeSubjectId = useStudioStore((s) => s.ui.activeSubjectId);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const setUi = useStudioStore((s) => s.setUi);

  /**
   * Appends a built-in desktop or mobile sample subject (alternating by odd/even slot count)
   * up to the 6-slot limit, and focuses it in `RightInspector`.
   */
  const addCompanionSample = () => {
    const newId = `subject-companion-${Date.now().toString(36)}`;
    // Alternate mobile/desktop sample assets so Desktop + Mobile and Bento grids look balanced immediately.
    const useMobile = subjects.length % 2 === 1;
    const sub = createDefaultSubject({
      id: newId,
      assetId: useMobile ? 'sample-mobile' : 'sample-dashboard',
      name: useMobile ? 'Mobile Pulse' : `Screen #${subjects.length + 1}`,
      naturalWidth: useMobile ? 780 : 1600,
      naturalHeight: useMobile ? 1520 : 1000,
      declaredPpi: 144,
      frameStyle: useMobile ? 'device-iphone-17-pro' : 'macos-dark',
    });
    updateDoc((d) => {
      if (d.subjects.length < 6) {
        d.subjects.push(sub);
      }
    });
    setUi({ activeSubjectId: newId });
  };

  /**
   * Cyclically shifts the first subject slot to the end of `doc.subjects` to swap stage order.
   */
  const swapOrder = () => {
    if (subjects.length < 2) return;
    updateDoc((d) => {
      const first = d.subjects.shift();
      if (first) d.subjects.push(first);
    });
  };

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Left: Multi-screen arrangement template pills */}
      <div className="flex flex-wrap items-center gap-1">
        {MULTI_TEMPLATES.map((tpl) => {
          const active = multiLayout === tpl.id;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() =>
                updateDoc((d) => {
                  d.multiLayout = tpl.id;
                })
              }
              className="studio-focus h-7 rounded-md px-2 text-[11px] font-medium"
              style={{
                backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
                color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
              }}
            >
              {tpl.label}
            </button>
          );
        })}
      </div>

      {/* Right: Subject slot selector chips, rotation, and sample/upload add buttons */}
      <div className="flex flex-wrap items-center gap-1.5">
        {subjects.map((sub, idx) => (
          <div
            key={sub.id}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px]"
            style={{
              backgroundColor:
                activeSubjectId === sub.id ? 'var(--surface-raised)' : 'var(--surface-canvas)',
              border: `1px solid ${activeSubjectId === sub.id ? 'var(--accent-primary)' : 'var(--border-hairline)'}`,
              color: 'var(--text-primary)',
            }}
          >
            <button type="button" onClick={() => setUi({ activeSubjectId: sub.id })}>
              #{idx + 1} {sub.name.slice(0, 14)}
            </button>
            {subjects.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const remaining = subjects.filter((s) => s.id !== sub.id);
                  updateDoc((d) => {
                    d.subjects = d.subjects.filter((s) => s.id !== sub.id);
                  });
                  // Re-target active selection if the user deleted the currently inspected slot.
                  if (activeSubjectId === sub.id && remaining[0]) {
                    setUi({ activeSubjectId: remaining[0].id });
                  }
                }}
                aria-label="Remove slot"
                style={{ color: 'var(--status-danger)' }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}

        {subjects.length > 1 && (
          <button
            type="button"
            onClick={swapOrder}
            title="Rotate screen positions"
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ArrowLeftRight className="h-3 w-3" />
            <span>Rotate</span>
          </button>
        )}

        {subjects.length < 6 && (
          <>
            <button
              type="button"
              onClick={addCompanionSample}
              className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Sparkles className="h-3 w-3" style={{ color: 'var(--accent-primary)' }} />
              <span>+ Sample</span>
            </button>
            <button
              type="button"
              onClick={onAddScreenshotClick}
              className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-strong)',
                color: 'var(--accent-primary)',
              }}
            >
              <Plus className="h-3 w-3" />
              <span>Upload ({subjects.length}/6)</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
