/**
 * @module components/ShortcutsModal
 *
 * Clean keyboard shortcuts cheat-sheet modal triggered from the Studio HUD or `?` hotkey.
 */
import { Keyboard, X } from "lucide-react";

const SHORTCUT_GROUPS: readonly {
  title: string;
  items: readonly { keys: string; label: string }[];
}[] = [
  {
    title: "Playback & Navigation",
    items: [
      { keys: "Space / K", label: "Play or pause preview" },
      { keys: "J / L", label: "Rewind / skip forward 2s" },
      { keys: "← / →", label: "Step playhead ±0.2s (Shift: ±1s)" },
      { keys: "Ctrl + Scroll", label: "Zoom timeline around cursor" },
      { keys: "Shift + Scroll", label: "Pan zoomed timeline horizontally" },
    ],
  },
  {
    title: "Timeline & Stage",
    items: [
      { keys: "Z", label: "Insert Zoom segment at playhead" },
      { keys: "1 – 4", label: "Quick zoom depths (1.5x to 3.2x)" },
      { keys: "S", label: "Split Screen clip at playhead" },
      { keys: "Del / ⌫", label: "Delete selected Zoom, Mask, or Clip" },
      { keys: "Esc", label: "Cancel stage drawing or clear selection" },
    ],
  },
  {
    title: "Workspace & History",
    items: [
      { keys: "Ctrl/Cmd + Z", label: "Undo last edit" },
      { keys: "Ctrl/Cmd + Shift + Z", label: "Redo edit" },
      { keys: "N", label: "Toggle Timestamped Notes drawer" },
      { keys: "Double-click slider", label: "Reset slider to studio default" },
      { keys: "?", label: "Open or close this shortcuts card" },
    ],
  },
];

/** Modal cheat-sheet displaying keyboard shortcuts for Studio playback, razor splits, and zooms. */
export function ShortcutsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="rs-surface max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5 space-y-4"
        style={{ boxShadow: "var(--rs-shadow-float)" }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard size={16} style={{ color: "var(--rs-accent-text)" }} />
            <h2 className="text-sm font-bold tracking-tight">Studio Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts modal"
            className="rs-icon-btn"
          >
            <X size={15} />
          </button>
        </div>

        <div className="space-y-3">
          {SHORTCUT_GROUPS.map((group) => (
            <div
              key={group.title}
              className="rounded-xl p-3 space-y-1.5"
              style={{ background: "var(--rs-well)" }}
            >
              <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: "var(--rs-ink-3)" }}>
                {group.title}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-3 text-[11.5px]"
                  >
                    <span style={{ color: "var(--rs-ink-2)" }}>{item.label}</span>
                    <kbd
                      className="rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold"
                      style={{
                        background: "var(--rs-surface)",
                        borderColor: "var(--rs-border)",
                        color: "var(--rs-ink)",
                      }}
                    >
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
