/**
 * @module App
 *
 * Root Screen Recorder Studio application shell coordinating:
 * - Document theme persistence (`distri-studio-theme`) and `?embed=1` iframe theme sync.
 * - Initial active project restoration and orphaned crash-recovery spool detection.
 * - Debounced IndexedDB auto-save (`600 ms` trailing debounce when `dirty` is true).
 * - Global Undo/Redo hotkeys (`Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`, `Ctrl+Y`).
 * - Top-level routing across `Record`, `Studio Editor`, and `Local Projects`, plus
 *   floating Document Picture-in-Picture HUD portals, in-app active recording bar,
 *   pre-roll countdown overlay, PWA installer modal, and transient toast notifications.
 */
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Pause, Play, Square, X } from "lucide-react";
import { CaptureWorkspacePreview } from "./components/CaptureWorkspacePreview";
import { CountdownOverlay } from "./components/CountdownOverlay";
import { Header } from "./components/Header";
import { ProjectsWorkspacePreview } from "./components/ProjectsWorkspacePreview";
import { PwaInfoModal } from "./components/PwaInfoModal";
import { StudioWorkspacePreview } from "./components/StudioWorkspacePreview";
import { formatStopwatch, PipHudOverlayView } from "./capture/documentPip";
import { useRecorderController } from "./capture/useRecorderController";
import { isEmbedMode, subscribeToParentTheme } from "./lib/embed";
import { usePwaInstall } from "./pwa/usePwaInstall";
import { applyDocumentTheme, useShellStore } from "./state/useShellStore";
import {
  countOrphanedCrashSpools,
  getActiveProjectIdCookie,
  loadSavedProject,
  saveProjectToStorage,
} from "./storage/projectPersistence";
import { useProjectStore } from "./store/useProjectStore";

/** Root React component orchestrating workspace views, capture lifecycle, and persistence. */
export function App() {
  const theme = useShellStore((s) => s.theme);
  const setTheme = useShellStore((s) => s.setTheme);
  const workspaceTab = useShellStore((s) => s.workspaceTab);
  const setWorkspaceTab = useShellStore((s) => s.setWorkspaceTab);
  const topology = useShellStore((s) => s.captureTopology);
  const micEnabled = useShellStore((s) => s.micEnabled);
  const cameraEnabled = useShellStore((s) => s.cameraEnabled);
  const cameraShape = useShellStore((s) => s.cameraShape);
  const countdownDelay = useShellStore((s) => s.countdownDelay);
  const pushToast = useShellStore((s) => s.pushToast);
  const toasts = useShellStore((s) => s.toasts);
  const dismissToast = useShellStore((s) => s.dismissToast);
  const pwa = usePwaInstall();
  const recorder = useRecorderController();

  const project = useProjectStore((s) => s.project);
  const dirty = useProjectStore((s) => s.dirty);
  const markSaved = useProjectStore((s) => s.markSaved);
  const loadProject = useProjectStore((s) => s.loadProject);

  useEffect(() => {
    applyDocumentTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!isEmbedMode()) return undefined;
    return subscribeToParentTheme((parentTheme) => setTheme(parentTheme));
  }, [setTheme]);

  // Restore last active local project & scan for crash recovery spools on mount
  useEffect(() => {
    let cancelled = false;
    const bootProjectId = useProjectStore.getState().project.id;
    void (async () => {
      const activeId = getActiveProjectIdCookie();
      if (activeId) {
        const saved = await loadSavedProject(activeId).catch(() => null);
        const latest = useProjectStore.getState();
        if (!cancelled && saved && !latest.dirty && latest.project.id === bootProjectId) {
          loadProject(saved, { markSaved: true });
        }
      }
      if (cancelled) return;
      const orphanCount = await countOrphanedCrashSpools();
      if (!cancelled && orphanCount > 0) {
        pushToast(
          `Found ${orphanCount} unsaved local recording spool${orphanCount > 1 ? "s" : ""} in Local Projects.`,
          "warning"
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadProject, pushToast]);

  // Auto-persist active StudioProject to IndexedDB cleanly on edits
  useEffect(() => {
    if (!dirty) return undefined;
    const targetSnapshot = project;
    const timer = window.setTimeout(() => {
      void saveProjectToStorage(targetSnapshot)
        .then((saved) => {
          // Only mark saved if no newer project mutation or switch happened while awaiting IDB.
          if (useProjectStore.getState().project === targetSnapshot) {
            markSaved(saved.updatedAt);
          }
        })
        .catch((err) => {
          const msg =
            err instanceof DOMException && err.name === "QuotaExceededError"
              ? "Auto-save failed: browser storage quota exceeded."
              : "Auto-save failed — export or free local project storage.";
          pushToast(msg, "warning");
        });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [project, dirty, markSaved, pushToast]);

  // Warn before closing tab with unsaved edits pending debounce flush
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Global Undo / Redo shortcuts (`Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`, `Ctrl+Y`)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      if (useShellStore.getState().workspaceTab !== "studio") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          Boolean(target.closest("input, textarea, select, [contenteditable='true']")))
      ) {
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && e.shiftKey) {
        e.preventDefault();
        useProjectStore.getState().redo();
      } else if (key === "z") {
        e.preventDefault();
        useProjectStore.getState().undo();
      } else if (key === "y" && !e.shiftKey) {
        e.preventDefault();
        useProjectStore.getState().redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setWorkspaceTab]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Header pwa={pwa} />

      {workspaceTab === "record" && <CaptureWorkspacePreview pwa={pwa} recorder={recorder} />}
      {workspaceTab === "studio" && <StudioWorkspacePreview />}
      {workspaceTab === "projects" && <ProjectsWorkspacePreview pwa={pwa} />}

      <PwaInfoModal pwa={pwa} />

      <CountdownOverlay
        delaySeconds={countdownDelay}
        visible={recorder.phase === "countdown"}
        onCancel={recorder.cancelCountdown}
      />

      {/* Document Picture-in-Picture Floating HUD Portal */}
      {recorder.pipWindow &&
        !recorder.pipWindow.closed &&
        createPortal(
          <PipHudOverlayView
            elapsedMs={recorder.elapsedMs}
            paused={recorder.phase === "paused"}
            micEnabled={micEnabled}
            cameraEnabled={cameraEnabled}
            cameraShape={cameraShape}
            topologyLabel={topology === "studio" ? "Studio" : "Instant"}
            onTogglePause={recorder.togglePause}
            onStop={recorder.stopRecording}
            onToggleMic={recorder.toggleMic}
            onCycleCameraShape={recorder.cycleCameraShape}
          />,
          recorder.pipWindow.document.body
        )}

      {/* In-App Floating Active Recording Bar when user navigates across tabs */}
      {(recorder.phase === "recording" || recorder.phase === "paused") &&
        workspaceTab !== "record" && (
          <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-white/15 bg-zinc-950/92 px-3.5 py-2 text-xs text-white shadow-2xl backdrop-blur-md">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                background: recorder.phase === "paused" ? "#f59e0b" : "#ef4444",
              }}
            />
            <span className="font-semibold tabular-nums">
              {formatStopwatch(recorder.elapsedMs)}
            </span>
            <button
              type="button"
              onClick={recorder.togglePause}
              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 hover:bg-white/20"
            >
              {recorder.phase === "paused" ? <Play size={12} /> : <Pause size={12} />}
              <span>{recorder.phase === "paused" ? "Resume" : "Pause"}</span>
            </button>
            <button
              type="button"
              onClick={recorder.stopRecording}
              className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 font-semibold hover:bg-red-500"
            >
              <Square size={11} />
              <span>Stop &amp; Save</span>
            </button>
          </div>
        )}

      {/* Non-blocking Toast Stack */}
      {toasts.length > 0 && (
        <div
          className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="rs-surface pointer-events-auto flex items-start justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs shadow-lg"
            >
              <span className="leading-snug">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="shrink-0 opacity-70 hover:opacity-100"
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
