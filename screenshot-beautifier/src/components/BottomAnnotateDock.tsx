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
import {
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
 * Floating dock toolbar rendering interactive annotation tool buttons and a logo uploader trigger.
 */
export function BottomAnnotateDock({
  activeTool,
  onSelectTool,
  onAddLogoClick,
}: BottomAnnotateDockProps) {
  // Ordered tool registry paired with single-letter hotkeys handled in `App.tsx`'s global keydown listener.
  const buttons: Array<{
    id: AnnotationToolId;
    label: string;
    keycap: string;
    Icon: typeof MousePointer;
  }> = [
    { id: 'select', label: 'Select', keycap: 'V', Icon: MousePointer },
    { id: 'arrow', label: 'Arrow', keycap: 'A', Icon: MoveUpRight },
    { id: 'highlighter', label: 'Marker', keycap: 'M', Icon: Highlighter },
    { id: 'pen', label: 'Draw', keycap: 'D', Icon: Pencil },
    { id: 'callout', label: 'Bubble', keycap: 'B', Icon: MessageSquare },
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
      {/* Stateful annotation drawing & selection mode buttons */}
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

      {/* Hairline separator dividing stateful pointer tools from one-shot image insertion */}
      <div className="mx-0.5 h-4 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

      {/* One-shot trigger that adds an `image` annotation layer rather than arming a drag tool */}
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
