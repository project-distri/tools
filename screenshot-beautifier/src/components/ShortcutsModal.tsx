/**
 * @module ShortcutsModal
 * Modal reference sheet documenting Studio's global hotkeys and canvas pointer gestures.
 *
 * Role in app pipeline:
 * - Toggled via `?` keydown in `App.tsx` or the Help icon button in `TopActionBar`.
 * - Dismissed via backdrop click, the modal close button, or global `Escape` handling in `App.tsx`.
 *
 * Critical Invariants & Gotchas:
 * - `SHORTCUTS` is display-only metadata; actual listeners live in `App.tsx` (global paste/keys)
 *   and `AnnotationOverlay.tsx` (double-click crop / Enter text edit). Keep descriptions in sync
 *   with `TOOL_HOTKEYS` and `isEditableOrSelectionActive` behavior in `App.tsx`.
 */
import { X } from 'lucide-react';

/** Static list of keyboard shortcuts and pointer gestures shown in the reference dialog. */
const SHORTCUTS = [
  { keys: '⌘V / Ctrl+V', desc: 'Paste image (Screenshot mode) or source snippet (Code mode)' },
  { keys: '⌘C / Ctrl+C', desc: 'Copy PNG to clipboard (safe during text editing/selection)' },
  { keys: '⌘S / Ctrl+S', desc: 'Export active file format & scale' },
  { keys: '⌘K / Ctrl+K', desc: 'Open Quick Command Palette' },
  { keys: '⌘Z / ⌘⇧Z', desc: 'Undo / Redo (up to 100 atomic steps)' },
  { keys: 'V / A / H / P', desc: 'Tools: Select, Arrow, Spotlight, Irreversible Redact' },
  { keys: 'M / D / B', desc: 'Tools: Highlighter Marker (Shift = straight), Freehand Pen, Speech Bubble' },
  { keys: 'T / Z / R / O / N', desc: 'Tools: Text, Zoom Loupe, Rect, Ellipse, Step Badge' },
  { keys: 'G', desc: 'Open live Style Gallery (Candy Jar) rendered with your screenshot' },
  { keys: 'S', desc: 'Shuffle full curated style & backdrop look' },
  { keys: 'Arrow Keys', desc: 'Nudge selected layer 1px (Shift = 10px)' },
  { keys: 'Double-Click / Enter', desc: 'Edit text layer or enter non-destructive Crop mode' },
  { keys: 'Esc', desc: 'Deselect / exit crop / close active panel' },
];

/**
 * Accessible dialog listing all keyboard shortcuts and canvas gestures.
 *
 * @param props.open - Controls modal mount state (`doc.ui.shortcutsOpen`).
 * @param props.onClose - Callback invoked on backdrop click or Close button click.
 */
export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
    >
      {/* Stop propagation inside dialog card so clicks on rows/header do not bubble to backdrop `onClose`. */}
      <div
        className="w-full max-w-lg rounded-xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--surface-popover)',
          border: '1px solid var(--border-strong)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal header */}
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Keyboard Shortcuts</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Zero-latency launch workflow controls
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="studio-focus inline-flex h-7 w-7 items-center justify-center rounded-md"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable shortcut rows */}
        <div className="studio-scroll max-h-[65vh] space-y-1.5 overflow-y-auto pr-1">
          {SHORTCUTS.map((s) => (
            <div
              key={s.keys}
              className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>{s.desc}</span>
              <kbd
                className="font-mono shrink-0 rounded px-1.5 py-0.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--surface-panel)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
