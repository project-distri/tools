/**
 * @module hooks/useEditorShortcuts
 *
 * Keyboard NLE command bindings for Studio mode (`Space` play/pause, `S` razor split at playhead,
 * `Delete`/`Backspace` ripple-delete selected region, `1–4` quick manual zoom punch presets,
 * `N` toggle Timestamped Notes drawer, `ArrowLeft`/`ArrowRight` playhead nudging). Safely ignores
 * typing inside input/textarea/contentEditable fields.
 */
import { useEffect } from "react";

const QUICK_ZOOM_DEPTHS: Record<string, number> = {
  "1": 1.5,
  "2": 2.0,
  "3": 2.5,
  "4": 3.2,
};

export function useEditorShortcuts(options: {
  enabled: boolean;
  onTogglePlay: () => void;
  onSplitAtPlayhead: () => void;
  onRippleDeleteSelected: () => void;
  onQuickZoomDepth: (depth: number) => void;
  onToggleNotes: () => void;
  onNudgePlayhead: (deltaMs: number) => void;
}) {
  useEffect(() => {
    if (!options.enabled) return undefined;

    const onKeyDown = (e: KeyboardEvent) => {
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

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        options.onTogglePlay();
        return;
      }
      if (key === "s") {
        e.preventDefault();
        options.onSplitAtPlayhead();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        options.onRippleDeleteSelected();
        return;
      }
      if (key in QUICK_ZOOM_DEPTHS) {
        e.preventDefault();
        options.onQuickZoomDepth(QUICK_ZOOM_DEPTHS[key]!);
        return;
      }
      if (key === "n") {
        e.preventDefault();
        options.onToggleNotes();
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
    options.onRippleDeleteSelected,
    options.onQuickZoomDepth,
    options.onToggleNotes,
    options.onNudgePlayhead,
  ]);
}
