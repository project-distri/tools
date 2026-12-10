import {
  Circle,
  EyeOff,
  Hash,
  ImagePlus,
  MousePointer,
  MoveUpRight,
  Search,
  Square,
  SunMedium,
  Type,
} from 'lucide-react';
import type { AnnotationToolId } from '../types/studio';

interface BottomAnnotateDockProps {
  activeTool: AnnotationToolId;
  onSelectTool: (tool: AnnotationToolId) => void;
  onAddLogoClick: () => void;
}

export function BottomAnnotateDock({
  activeTool,
  onSelectTool,
  onAddLogoClick,
}: BottomAnnotateDockProps) {
  const buttons: Array<{
    id: AnnotationToolId;
    label: string;
    keycap: string;
    Icon: typeof MousePointer;
  }> = [
    { id: 'select', label: 'Select', keycap: 'V', Icon: MousePointer },
    { id: 'arrow', label: 'Arrow', keycap: 'A', Icon: MoveUpRight },
    { id: 'spotlight', label: 'Spotlight', keycap: 'H', Icon: SunMedium },
    { id: 'redact', label: 'Redact', keycap: 'P', Icon: EyeOff },
    { id: 'text', label: 'Text', keycap: 'T', Icon: Type },
    { id: 'loupe', label: 'Loupe', keycap: 'Z', Icon: Search },
    { id: 'rect', label: 'Rect', keycap: 'R', Icon: Square },
    { id: 'ellipse', label: 'Circle', keycap: 'O', Icon: Circle },
    { id: 'step-badge', label: 'Step', keycap: 'N', Icon: Hash },
  ];

  return (
    <div
      className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl p-1 shadow-xl"
      style={{
        backgroundColor: 'var(--surface-popover)',
        border: '1px solid var(--border-strong)',
      }}
      role="toolbar"
      aria-label="Annotation tools dock"
    >
      {buttons.map(({ id, label, keycap, Icon }) => {
        const active = activeTool === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectTool(id)}
            aria-pressed={active}
            title={`${label} (${keycap})`}
            className="studio-focus inline-flex min-h-[32px] min-w-[32px] items-center gap-1 rounded-lg px-2 text-xs font-medium transition lg:min-h-[28px]"
            style={{
              backgroundColor: active ? 'var(--surface-raised)' : 'transparent',
              border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <Icon
              className="h-3.5 w-3.5"
              style={{ color: active ? 'var(--accent-primary)' : 'currentColor' }}
            />
            <span className="hidden 2xl:inline">{label}</span>
            <kbd
              className="font-mono hidden rounded px-1 text-[10px] sm:inline"
              style={{
                backgroundColor: 'var(--surface-panel)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              {keycap}
            </kbd>
          </button>
        );
      })}

      <div className="mx-0.5 h-4 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

      <button
        type="button"
        onClick={onAddLogoClick}
        title="Insert Custom Brand Logo / Watermark"
        className="studio-focus inline-flex min-h-[32px] min-w-[32px] items-center gap-1 rounded-lg px-2 text-xs font-medium transition hover:opacity-90 lg:min-h-[28px]"
        style={{ color: 'var(--text-secondary)' }}
      >
        <ImagePlus className="h-3.5 w-3.5" />
        <span className="hidden 2xl:inline">Logo</span>
      </button>
    </div>
  );
}
