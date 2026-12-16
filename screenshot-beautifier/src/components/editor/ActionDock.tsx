/**
 * Floating Bottom Annotation & Redaction Tool Dock
 *
 * Architectural Role:
 * Compact glassmorphic floating toolbar centered along the bottom edge of the stage workbench
 * (`StageShell`). Switches the store's `activeTool` (`select`, `text`, `arrow`, `rect`,
 * `redact`, `step`, `loupe`) and exposes contextual Duplicate/Delete buttons whenever an
 * annotation is selected.
 *
 * Keyboard Alignment:
 * Each tool button displays its single-key shortcut (`V`, `T`, `A`, `H`, `R`, `N`, `Z`),
 * handled globally in `src/App.tsx`.
 *
 * Primary Exports:
 * - `ActionDock`
 */
import { Fragment, memo } from "react";
import {
  ArrowUpRight,
  CircleDot,
  CopyPlus,
  EyeOff,
  MousePointer2,
  SearchCheck,
  Square,
  Trash2,
  Type,
} from "lucide-react";
import type { ToolId } from "../../engine/scene/types";
import { useStudioStore } from "../../state/store";

/** Ordered annotation tools displayed in the floating bottom dock along with keyboard hints. */
const DOCK_TOOLS: readonly { id: ToolId; label: string; keyHint: string; icon: React.ReactNode }[] = [
  { id: "select", label: "Select", keyHint: "V", icon: <MousePointer2 size={15} /> },
  { id: "text", label: "Text", keyHint: "T", icon: <Type size={15} /> },
  { id: "arrow", label: "Arrow", keyHint: "A", icon: <ArrowUpRight size={15} /> },
  { id: "rect", label: "Highlight", keyHint: "H", icon: <Square size={15} /> },
  { id: "redact", label: "Redact", keyHint: "R", icon: <EyeOff size={15} /> },
  { id: "step", label: "Step", keyHint: "N", icon: <CircleDot size={15} /> },
  { id: "loupe", label: "Zoom", keyHint: "Z", icon: <SearchCheck size={15} /> },
];

/**
 * Floating bottom-center annotation tool dock rendered on the stage.
 * Renders a visual separator after the `Select` tool and contextual Duplicate/Delete
 * buttons when `selection` is non-null.
 */
export const ActionDock = memo(function ActionDock() {
  const activeTool = useStudioStore((s) => s.activeTool);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const selection = useStudioStore((s) => s.selection);
  const duplicateAnnotation = useStudioStore((s) => s.duplicateAnnotation);
  const deleteAnnotation = useStudioStore((s) => s.deleteAnnotation);

  return (
    <div
      className="sc-dock"
      role="toolbar"
      aria-label="Annotation and Privacy Redaction Tools"
      data-testid="action-dock"
    >
      {DOCK_TOOLS.map((t, i) => {
        const active = activeTool === t.id;
        return (
          <Fragment key={t.id}>
            {i === 1 && <span className="sc-dock-div" aria-hidden="true" />}
            <button
              type="button"
              onClick={() => setActiveTool(t.id)}
              aria-pressed={active}
              className={`sc-dock-btn${active ? " on" : ""}`}
              title={`${t.label} (${t.keyHint})`}
            >
              {t.icon}
              <span className="hidden lg:inline text-[11px] font-semibold">{t.label}</span>
              <span
                className="hidden sm:inline text-[9.5px] font-mono opacity-60 px-1 rounded"
                style={{ background: active ? "rgba(255,255,255,0.16)" : "var(--sc-well)" }}
              >
                {t.keyHint}
              </span>
            </button>
          </Fragment>
        );
      })}

      {selection && (
        <>
          <span className="sc-dock-div" aria-hidden="true" />
          <button
            type="button"
            onClick={() => duplicateAnnotation(selection)}
            className="sc-dock-btn"
            title="Duplicate selected annotation"
            aria-label="Duplicate selected annotation"
          >
            <CopyPlus size={14} />
          </button>
          <button
            type="button"
            onClick={() => deleteAnnotation(selection)}
            className="sc-dock-btn text-rose-500"
            title="Delete selected (Del)"
            aria-label="Delete selected annotation"
          >
            <Trash2 size={14} />
          </button>
        </>
      )}
    </div>
  );
});
