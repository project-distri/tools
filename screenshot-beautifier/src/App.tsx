/**
 * Root Application Shell for DistriDash Screenshot Beautifier
 *
 * Architectural Role:
 * Coordinates the top-level desktop/mobile workspace shell (`Header`, `LeftRail`, `StageShell`),
 * modal surfaces (`CandyJarModal`, `CommandPaletteModal`), responsive mobile control sheet (`<768px`),
 * non-blocking toast stack, and global browser event listeners.
 *
 * Global Event Wiring:
 * - Theme synchronization: Applies `data-theme` on mount and subscribes to parent iframe messages
 *   when running in embedded mode (`isEmbedMode()`).
 * - Draft hydration: Restores the last persisted `Scene` and `StudioMode` from IndexedDB on startup.
 * - Clipboard & keyboard shortcuts: Image paste (`Cmd/Ctrl+V`), Undo/Redo (`Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`),
 *   Command Palette (`Cmd/Ctrl+K`), Gallery (`G`), Shuffle (`S`), Shortcuts (`?`), active tool switching
 *   (`V/T/A/H/R/N/Z`), `Escape`, and annotation deletion (`Delete`/`Backspace`).
 * - Drag-and-drop ingestion: Reference-counted `dragDepth` tracks nested element enter/leave events
 *   to keep the drop overlay flicker-free across child DOM nodes.
 *
 * Primary Exports:
 * - `App` (named and default export)
 */
import { useEffect } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { CandyJarModal } from "./components/editor/CandyJarModal";
import { CommandPaletteModal } from "./components/editor/CommandPalette";
import { Header } from "./components/editor/Header";
import { LeftRail, LeftRailContent } from "./components/editor/LeftRail";
import { StageShell } from "./components/editor/StageShell";
import { isEmbedMode, subscribeToParentTheme } from "./lib/embed";
import { applyDocumentTheme, useStudioStore } from "./state/store";

/**
 * Top-level React shell component for DistriDash Screenshot Beautifier.
 * Mounts global keyboard, clipboard, drag-and-drop, and theme listeners alongside the editor grid.
 */
export function App() {
  const theme = useStudioStore((s) => s.theme);
  const setTheme = useStudioStore((s) => s.setTheme);
  const importFiles = useStudioStore((s) => s.importFiles);
  const setDragActive = useStudioStore((s) => s.setDragActive);
  const mobileSheetOpen = useStudioStore((s) => s.mobileSheetOpen);
  const setMobileSheetOpen = useStudioStore((s) => s.setMobileSheetOpen);
  const toasts = useStudioStore((s) => s.toasts);
  const hydrateDraft = useStudioStore((s) => s.hydrateDraft);
  const setGalleryOpen = useStudioStore((s) => s.setGalleryOpen);
  const shuffleComposition = useStudioStore((s) => s.shuffleComposition);

  // Sync theme attribute on mount and subscribe when hosted inside iframe embed
  useEffect(() => {
    applyDocumentTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (isEmbedMode()) {
      return subscribeToParentTheme((parentTheme) => setTheme(parentTheme));
    }
    return undefined;
  }, [setTheme]);

  // Restore last local draft from IndexedDB cleanly on startup
  useEffect(() => {
    void hydrateDraft();
  }, [hydrateDraft]);

  // Global clipboard paste (Ctrl/Cmd+V) + Undo/Redo shortcuts
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Do not hijack clipboard pastes while editing form fields or inline text annotations.
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      const items = Array.from(e.clipboardData?.items ?? []);
      const files = items
        .map((it) => it.getAsFile())
        .filter((f): f is File => f !== null && f.type.startsWith("image/"));
      if (files.length > 0) {
        e.preventDefault();
        void importFiles(files, "pasted-screenshot.png");
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();
      const st = useStudioStore.getState();

      if (!mod) {
        if (e.key === "?" && !st.editingTextId) {
          e.preventDefault();
          st.setShortcutsOpen(!st.shortcutsOpen);
          return;
        }
        if (lower === "g") {
          e.preventDefault();
          setGalleryOpen(!st.galleryOpen);
          return;
        }
        if (lower === "s" && !st.galleryOpen) {
          e.preventDefault();
          shuffleComposition();
          return;
        }
        if (lower === "escape") {
          if (st.editingTextId) st.setEditingTextId(null);
          else if (st.activeTool !== "select") st.setActiveTool("select");
          else if (st.selection) st.setSelection(null);
          return;
        }
        if ((e.key === "Delete" || e.key === "Backspace") && st.selection && !st.editingTextId) {
          e.preventDefault();
          st.deleteAnnotation(st.selection);
          return;
        }
        if (!st.galleryOpen && !st.editingTextId) {
          const toolKeys: Record<string, "select" | "text" | "arrow" | "rect" | "redact" | "step" | "loupe"> = {
            v: "select",
            t: "text",
            a: "arrow",
            h: "rect",
            r: "redact",
            n: "step",
            z: "loupe",
          };
          const mapped = toolKeys[lower];
          if (mapped) {
            e.preventDefault();
            st.setActiveTool(mapped);
            return;
          }
        }
        return;
      }
      if (lower === "k") {
        e.preventDefault();
        st.setCommandOpen(!st.commandOpen);
        return;
      }
      if (lower === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          useStudioStore.temporal.getState().redo();
        } else {
          useStudioStore.temporal.getState().undo();
        }
      }
    };

    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [importFiles, setGalleryOpen, shuffleComposition]);

  // Global drag-and-drop file ingestion (`dragDepth` prevents child-boundary flicker)
  useEffect(() => {
    let dragDepth = 0;

    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      dragDepth++;
      setDragActive(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
    };

    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setDragActive(false);
    };

    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepth = 0;
      setDragActive(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) {
        void importFiles(files);
      }
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [importFiles, setDragActive]);

  return (
    <div className="studio-app">
      <Header />
      <LeftRail />
      <StageShell />
      <CandyJarModal />

      {/* Mobile Drawer Toggle (<768px) */}
      <button
        type="button"
        onClick={() => setMobileSheetOpen(true)}
        className="md:hidden fixed left-4 bottom-4 z-30 btn btn-primary shadow-lg"
        aria-label="Open Studio Controls"
      >
        <SlidersHorizontal size={15} />
        <span>Controls</span>
      </button>

      {mobileSheetOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col justify-end"
          style={{ background: "var(--sc-scrim)" }}
          onClick={() => setMobileSheetOpen(false)}
        >
          <div
            className="w-full max-h-[80vh] rounded-t-3xl flex flex-col overflow-hidden"
            style={{ background: "var(--sc-paper)", boxShadow: "var(--sc-shadow-modal)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between px-4 py-3 border-b"
              style={{ borderColor: "var(--sc-line)" }}
            >
              <span className="font-bold text-sm">Studio Controls</span>
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close controls"
              >
                <X size={16} />
              </button>
            </div>
            <LeftRailContent />
          </div>
        </div>
      )}

      <CommandPaletteModal />

      {/* Non-blocking Toasts */}
      {toasts.length > 0 && (
        <div className="sc-toast" role="status" aria-live="polite">
          <span>{toasts[toasts.length - 1]!.message}</span>
        </div>
      )}
    </div>
  );
}
export default App;
