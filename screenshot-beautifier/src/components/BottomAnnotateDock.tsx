/**
 * @module BottomAnnotateDock
 * Floating bottom-center annotation tool palette displayed over `StageCanvas`.
 *
 * Role in app pipeline:
 * - Lets users switch `ui.activeTool` (Select, Arrow, Spotlight, Redact, Text, Loupe,
 *   Rect, Ellipse, Step Badge) or insert a custom brand logo (`type: 'image'`) layer.
 * - Mounted by `StageCanvas` only in `'screenshot'` and `'code'` modes when crop mode
 *   (`ui.isCropping`) is inactive, keeping the viewport unobstructed during crop gestures.
 *
 * Inputs / Outputs:
 * - Inputs: `activeTool` (`AnnotationToolId`), `onSelectTool`, `onAddLogoClick`.
 * - Outputs: Mutates `ui.activeTool` via `onSelectTool` or opens the hidden logo `<input type="file">`.
 *
 * Critical Invariants & Gotchas:
 * - Keycaps shown here (`V`, `A`, `H`, `P`, `T`, `Z`, `R`, `O`, `N`) must stay synchronized
 *   with `TOOL_HOTKEYS` in `App.tsx` and the reference list in `ShortcutsModal.tsx`.
 * - Text labels are hidden below `2xl` (`hidden 2xl:inline`) so the dock fits inside narrow
 *   embed iframes without wrapping onto three lines; `title` and `aria-pressed` preserve accessibility.
 */
import { useEffect, useRef, useState } from 'react';
import {
  ChevronUp,
  Circle,
  EyeOff,
  Hash,
  Highlighter,
  ImagePlus,
  MessageSquare,
  MousePointer,
  MoveUpRight,
  Pencil,
  Search,
  Square,
  SunMedium,
  Type,
} from 'lucide-react';
import type { AnnotationToolId } from '../types/studio';

/** Props for {@link BottomAnnotateDock}. */
interface BottomAnnotateDockProps {
  /** Currently armed stage pointer tool (synced with `doc.ui.activeTool`). */
  activeTool: AnnotationToolId;
  /** Callback invoked when the user selects one of the vector/pixel annotation tools. */
  onSelectTool: (tool: AnnotationToolId) => void;
  /** Opens the hidden image file picker in `App.tsx` to insert a floating logo/watermark layer. */
  onAddLogoClick: () => void;
}

/**
 * Compact floating dock toolbar grouping core pointer tools upfront and housing
 * secondary drawing/shape primitives cleanly inside a single expandable popover.
 */
export function BottomAnnotateDock({
  activeTool,
  onSelectTool,
  onAddLogoClick,
}: BottomAnnotateDockProps) {
  const [extrasOpen, setExtrasOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!extrasOpen) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setExtrasOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [extrasOpen]);

  const primaryButtons: Array<{
    id: AnnotationToolId;
    label: string;
    keycap: string;
    Icon: typeof MousePointer;
  }> = [
    { id: 'select', label: 'Select', keycap: 'V', Icon: MousePointer },
    { id: 'arrow', label: 'Arrow', keycap: 'A', Icon: MoveUpRight },
    { id: 'highlighter', label: 'Marker', keycap: 'M', Icon: Highlighter },
    { id: 'callout', label: 'Bubble', keycap: 'B', Icon: MessageSquare },
    { id: 'text', label: 'Text', keycap: 'T', Icon: Type },
    { id: 'spotlight', label: 'Spotlight', keycap: 'H', Icon: SunMedium },
    { id: 'redact', label: 'Redact', keycap: 'P', Icon: EyeOff },
    { id: 'loupe', label: 'Loupe', keycap: 'Z', Icon: Search },
  ];

  const extraButtons: Array<{
    id: AnnotationToolId;
    label: string;
    keycap: string;
    Icon: typeof MousePointer;
  }> = [
    { id: 'pen', label: 'Draw', keycap: 'D', Icon: Pencil },
    { id: 'rect', label: 'Rect', keycap: 'R', Icon: Square },
    { id: 'ellipse', label: 'Circle', keycap: 'O', Icon: Circle },
    { id: 'step-badge', label: 'Step', keycap: 'N', Icon: Hash },
  ];

  const extraActive = extraButtons.some((b) => b.id === activeTool);

  return (
    <div
      ref={rootRef}
      className="relative inline-flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-full px-1.5 py-1 shadow-xl"
      style={{
        backgroundColor: 'var(--surface-popover)',
        border: '1px solid var(--border-strong)',
      }}
      role="toolbar"
      aria-label="Annotation tools dock"
    >
      {primaryButtons.map(({ id, label, keycap, Icon }) => {
        const active = activeTool === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => {
              onSelectTool(id);
              setExtrasOpen(false);
            }}
            aria-pressed={active}
            title={`${label} (${keycap})`}
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-medium transition"
            style={{
              backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
              color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
            }}
          >
            <Icon className="h-3.5 w-3.5" />
            <span className="hidden xl:inline text-[11px]">{label}</span>
          </button>
        );
      })}

      <div className="mx-0.5 h-4 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

      <button
        type="button"
        onClick={() => setExtrasOpen((o) => !o)}
        aria-expanded={extrasOpen}
        title="Shapes, Freehand Pen & Logo"
        className="studio-focus inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition"
        style={{
          backgroundColor: extraActive || extrasOpen ? 'var(--surface-raised)' : 'transparent',
          color: extraActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
        }}
      >
        <Square className="h-3 w-3" />
        <span>More</span>
        <ChevronUp className={`h-3 w-3 transition-transform ${extrasOpen ? 'rotate-180' : ''}`} />
      </button>

      {extrasOpen && (
        <div
          className="absolute right-0 bottom-full mb-2 flex items-center gap-1 rounded-xl p-1.5 shadow-2xl"
          style={{
            backgroundColor: 'var(--surface-popover)',
            border: '1px solid var(--border-strong)',
          }}
        >
          {extraButtons.map(({ id, label, keycap, Icon }) => {
            const active = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSelectTool(id);
                  setExtrasOpen(false);
                }}
                aria-pressed={active}
                title={`${label} (${keycap})`}
                className="studio-focus inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium"
                style={{
                  backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
                  color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
          <div className="mx-0.5 h-4 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />
          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onAddLogoClick();
            }}
            title="Insert Custom Brand Logo / Watermark"
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:opacity-90"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>Logo</span>
          </button>
        </div>
      )}
    </div>
  );
}
