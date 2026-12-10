import { Plus, Trash2 } from 'lucide-react';
import type { MultiLayoutId } from '../types/studio';
import { useStudioStore } from '../state/store';

interface MultiScreenControlsProps {
  onAddScreenshotClick: () => void;
}

const MULTI_TEMPLATES: Array<{ id: MultiLayoutId; label: string }> = [
  { id: 'side-by-side', label: 'Side-by-Side' },
  { id: 'before-after', label: 'Before / After' },
  { id: 'fan', label: 'Angled Fan' },
  { id: 'bento', label: 'Bento Grid' },
  { id: 'desktop-mobile', label: 'Desktop + Mobile' },
  { id: 'panorama', label: 'Store Panorama' },
];

export function MultiScreenControls({ onAddScreenshotClick }: MultiScreenControlsProps) {
  const multiLayout = useStudioStore((s) => s.multiLayout);
  const subjects = useStudioStore((s) => s.subjects);
  const activeSubjectId = useStudioStore((s) => s.ui.activeSubjectId);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const setUi = useStudioStore((s) => s.setUi);

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-hairline)',
      }}
    >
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
                onClick={() =>
                  updateDoc((d) => {
                    d.subjects = d.subjects.filter((s) => s.id !== sub.id);
                    if (activeSubjectId === sub.id && d.subjects[0]) {
                      setUi({ activeSubjectId: d.subjects[0].id });
                    }
                  })
                }
                aria-label="Remove slot"
                style={{ color: 'var(--status-danger)' }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}

        {subjects.length < 6 && (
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
            <span>Add Screen ({subjects.length}/6)</span>
          </button>
        )}
      </div>
    </div>
  );
}
