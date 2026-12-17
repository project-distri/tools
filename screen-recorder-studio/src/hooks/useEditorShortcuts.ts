/**
 * @module hooks/useEditorShortcuts
 *
 * Keyboard NLE command bindings for Studio mode:
 * - `Space` / `K`: play/pause preview
 * - `J` / `L`: rewind / forward 2 seconds
 * - `ArrowLeft` / `ArrowRight`: fine frame nudge (hold `Shift` for ±1s)
 * - `S`: razor split clip at playhead
 * - `Z`: insert zoom segment at playhead
 * - `1–4`: quick manual zoom depth punches
 * - `Delete` / `Backspace`: ripple-delete selected item
 * - `N`: toggle Timestamped Notes drawer
 * - `Escape`: cancel stage drawing/placement or clear selection
 * - `?`: toggle Keyboard Shortcuts cheat sheet
 */
import { useEffect } from "react";

const QUICK_ZOOM_DEPTHS: Record<string, number> = {
  "1": 1.5,
  "2": 2.0,
  "3": 2.5,
  "4": 3.2,
};

/** Registers global NLE keyboard shortcuts for playback, clip razor/zoom edits, and panels. */
export function useEditorShortcuts(options: {
  enabled: boolean;
  onTogglePlay: () => void;
  onSplitAtPlayhead: () => void;
  onAddZoomAtPlayhead?: () => void;
  onRippleDeleteSelected: () => void;
  onQuickZoomDepth: (depth: number) => void;
  onToggleNotes: () => void;
  onToggleShortcutsHelp?: () => void;
  onEscape?: () => void;
  onNudgePlayhead: (deltaMs: number) => void;
}) {
  useEffect(() => {
    if (!options.enabled) return undefined;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const role = target?.getAttribute?.("role")?.toLowerCase() ?? "";
      if (
        role === "slider" ||
        role === "spinbutton" ||
        role === "switch" ||
        role === "textbox" ||
        role === "combobox"
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (
        (e.code === "Space" || e.key === " " || e.key === "Enter") &&
        target &&
        Boolean(target.closest?.("button, a[href], summary, [role='button'], [role='menuitem'], [role='tab']"))
      ) {
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === "Space" || e.key === " " || key === "k") {
        if (e.repeat) return;
        e.preventDefault();
        options.onTogglePlay();
        return;
      }
      if (key === "j") {
        e.preventDefault();
        options.onNudgePlayhead(-2000);
        return;
      }
      if (key === "l") {
        e.preventDefault();
        options.onNudgePlayhead(2000);
        return;
      }
      if (key === "s") {
        if (e.repeat) return;
        e.preventDefault();
        options.onSplitAtPlayhead();
        return;
      }
      if (key === "z" && options.onAddZoomAtPlayhead) {
        if (e.repeat) return;
        e.preventDefault();
        options.onAddZoomAtPlayhead();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (e.repeat) return;
        e.preventDefault();
        options.onRippleDeleteSelected();
        return;
      }
      if (key in QUICK_ZOOM_DEPTHS) {
        if (e.repeat) return;
        e.preventDefault();
        options.onQuickZoomDepth(QUICK_ZOOM_DEPTHS[key]!);
        return;
      }
      if (key === "n") {
        if (e.repeat) return;
        e.preventDefault();
        options.onToggleNotes();
        return;
      }
      if (e.key === "?" && options.onToggleShortcutsHelp) {
        if (e.repeat) return;
        e.preventDefault();
        options.onToggleShortcutsHelp();
        return;
      }
      if (e.key === "Escape" && options.onEscape) {
        if (e.repeat) return;
        options.onEscape();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        options.onNudgePlayhead(e.shiftKey ? -1000 : -200);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        options.onNudgePlayhead(e.shiftKey ? 1000 : 200);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    options.enabled,
    options.onTogglePlay,
    options.onSplitAtPlayhead,
    options.onAddZoomAtPlayhead,
    options.onRippleDeleteSelected,
    options.onQuickZoomDepth,
    options.onToggleNotes,
    options.onToggleShortcutsHelp,
    options.onEscape,
    options.onNudgePlayhead,
  ]);
}
