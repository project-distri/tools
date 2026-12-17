/**
 * @module components/Header
 *
 * Top 60px studio navigation bar bridging project persistence/history (`useProjectStore`),
 * global shell routing and modal triggers (`useShellStore`), embed-mode chrome hiding, and
 * zero-lock desktop PWA installation (`PwaInstallState`).
 *
 * Exports: `Header`.
 */
import { memo, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  FolderKanban,
  Moon,
  Redo2,
  Sun,
  Undo2,
  Video,
} from "lucide-react";
import { isEmbedMode } from "../lib/embed";
import type { PwaInstallState } from "../pwa/usePwaInstall";
import { useShellStore, type WorkspaceTab } from "../state/useShellStore";
import { useProjectStore } from "../store/useProjectStore";

/** Top-level workspace tabs rendered inside the centered mode switcher strip. */
const TABS: readonly { id: WorkspaceTab; label: string; icon: typeof Video }[] = [
  { id: "record", label: "Record", icon: Video },
  { id: "studio", label: "Studio Editor", icon: Film },
  { id: "projects", label: "Local Projects", icon: FolderKanban },
];

/** Props for {@link Header}. */
interface HeaderProps {
  /** Live PWA installability, standalone status, and prompt trigger from `usePwaInstall`. */
  pwa: PwaInstallState;
}

/**
 * Top studio application header with DistriDash branding (`<- Tools` + `by DistriDash`),
 * inline editable project name bound to `useProjectStore`, live saved indicator dot, animated
 * mode switcher, working 3,000-entry undo/redo controls, optional zero-gate PWA Desktop App
 * installer, theme switcher, and export trigger.
 *
 * Connections:
 * - Undo/Redo (`canUndo`, `canRedo`, `undo`, `redo`) bind directly to `useProjectStore` and
 *   render only while `workspaceTab === "studio"`.
 * - Modal triggers connect to `useShellStore`: `setPwaModalOpen(true)` opens `PwaInfoModal`
 *   (used directly when standalone, or as fallback when native `pwa.promptInstall()` is
 *   unavailable/dismissed) and `setExportModalOpen(true)` opens `ExportModal` in Studio mode.
 *
 * Wrapped in `React.memo` so 60fps playhead ticks inside sibling workspaces don't re-render
 * the header bar unless subscribed store slices or `pwa` change.
 */
export const Header = memo(function Header({ pwa }: HeaderProps) {
  const embed = isEmbedMode();
  const projectTitle = useProjectStore((s) => s.project.title);
  const renameProject = useProjectStore((s) => s.renameProject);
  const dirty = useProjectStore((s) => s.dirty);
  const canUndo = useProjectStore((s) => s.canUndo);
  const canRedo = useProjectStore((s) => s.canRedo);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);

  const workspaceTab = useShellStore((s) => s.workspaceTab);
  const setWorkspaceTab = useShellStore((s) => s.setWorkspaceTab);
  const theme = useShellStore((s) => s.theme);
  const setTheme = useShellStore((s) => s.setTheme);
  const setPwaModalOpen = useShellStore((s) => s.setPwaModalOpen);
  const setExportModalOpen = useShellStore((s) => s.setExportModalOpen);
  const pushToast = useShellStore((s) => s.pushToast);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(projectTitle);

  const tabStripRef = useRef<HTMLDivElement>(null);
  const lastTabRef = useRef<WorkspaceTab>(workspaceTab);
  const [pill, setPill] = useState<{ left: number; width: number; anim: boolean }>({
    left: 3,
    width: 0,
    anim: false,
  });

  // Measure active tab geometry before paint and suppress CSS transitions on mount/resize
  // (when responsive `md:inline` labels toggle) so only real tab switches animate.
  useLayoutEffect(() => {
    const root = tabStripRef.current;
    if (!root) return;
    const tabChanged = lastTabRef.current !== workspaceTab;
    lastTabRef.current = workspaceTab;
    const measure = (animate: boolean) => {
      const activeBtn = root.querySelector<HTMLButtonElement>('button[aria-selected="true"]');
      if (activeBtn) {
        setPill({
          left: activeBtn.offsetLeft,
          width: activeBtn.offsetWidth,
          anim: animate,
        });
      }
    };
    measure(tabChanged);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => measure(false)) : null;
    ro?.observe(root);
    return () => ro?.disconnect();
  }, [workspaceTab]);

  // Prefer native browser install prompt when eligible; otherwise fall back to PwaInfoModal instructions.
  const handleInstallClick = async () => {
    if (pwa.canPromptInstall) {
      const outcome = await pwa.promptInstall();
      if (outcome === "accepted") {
        pushToast("Installed! Open Screen Studio anytime from your Desktop or Dock.", "success");
        return;
      }
    }
    setPwaModalOpen(true);
  };

  const commitTitle = () => {
    setEditingTitle(false);
    renameProject(titleDraft);
  };

  return (
    <header className="rs-header-bar">
      {/* Left: Tools Return + Screen Studio Brand + by DistriDash + Editable Project Title */}
      <div className="flex min-w-0 items-center gap-2">
        {!embed && (
          <a
            href="/tools"
            data-embed-hide
            className="rs-btn-ghost hidden sm:inline-flex"
            title="Back to DistriDash Tools"
          >
            <ArrowLeft size={14} />
            <span className="hidden lg:inline">Tools</span>
          </a>
        )}

        <div className="flex shrink-0 items-center gap-2.5">
          <div className="rs-brand-mark rs-squircle" aria-hidden="true">
            <svg viewBox="0 0 32 32" className="h-4.5 w-4.5">
              <rect
                x="4.5"
                y="6.5"
                width="23"
                height="19"
                rx="4.5"
                fill="rgba(255,255,255,0.16)"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <circle cx="11.5" cy="16" r="3.4" fill="#ef4444" stroke="#ffffff" strokeWidth="1.3" />
              <path d="M18.5 12.2L24 16L18.5 19.8Z" fill="#ffffff" />
            </svg>
          </div>
          <span className="text-[15px] font-extrabold tracking-tight">Screen Studio</span>
          <a
            href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screen_recorder_studio"
            target="_blank"
            rel="noopener noreferrer"
            data-embed-hide
            className="hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition hover:opacity-85"
            style={{
              background: "var(--rs-well)",
              border: "1px solid var(--rs-border)",
              color: "var(--rs-ink-2)",
            }}
          >
            <span>by DistriDash</span>
            <ExternalLink size={10} />
          </a>
        </div>

        <span className="hidden h-4 w-px xl:block" style={{ background: "var(--rs-border-strong)" }} />

        <div className="hidden min-w-0 items-center gap-1.5 xl:flex">
          {editingTitle ? (
            <input
              type="text"
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitTitle();
                if (e.key === "Escape") {
                  setTitleDraft(projectTitle);
                  setEditingTitle(false);
                }
              }}
              aria-label="Project title"
              className="w-40 rounded-md px-2 py-0.5 text-xs font-medium outline-none"
              style={{
                background: "var(--rs-surface-2)",
                border: "1px solid var(--rs-accent)",
                color: "var(--rs-ink)",
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                // Re-sync draft on click in case project switched or title changed via undo/redo.
                setTitleDraft(projectTitle);
                setEditingTitle(true);
              }}
              title="Click to rename local project"
              className="max-w-[165px] truncate rounded-md px-2 py-1 text-xs font-medium transition hover:opacity-85"
              style={{ color: "var(--rs-ink-2)" }}
            >
              {projectTitle}
            </button>
          )}
          <span
            className="inline-block h-1.5 w-1.5 rounded-full"
            style={{ background: dirty ? "var(--rs-warn)" : "var(--rs-success)" }}
            title={dirty ? "Saving locally to IndexedDB..." : "Saved locally in IndexedDB"}
          />
        </div>
      </div>

      {/* Center: Mode Switcher (Record / Studio Editor / Local Projects) */}
      <div
        ref={tabStripRef}
        className="rs-tab-strip"
        role="tablist"
        aria-label="Workspace mode"
      >
        {pill.width > 0 && (
          <span
            className={`rs-tab-pill${pill.anim ? "" : " no-anim"}`}
            aria-hidden="true"
            style={{ width: pill.width, transform: `translateX(${pill.left}px)` }}
          />
        )}
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = workspaceTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className="rs-tab-btn"
              onClick={() => setWorkspaceTab(tab.id)}
            >
              <Icon size={14} />
              <span className="hidden md:inline">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Right: Undo/Redo + Optional Free PWA Install + Theme + Export CTA */}
      <div className="flex items-center gap-1.5">
        {workspaceTab === "studio" && (
          <div className="hidden items-center gap-0.5 lg:flex">
            <button
              type="button"
              className="rs-icon-btn disabled:opacity-35"
              disabled={!canUndo}
              title="Undo (Ctrl/Cmd+Z)"
              aria-label="Undo"
              onClick={() => undo()}
            >
              <Undo2 size={15} />
            </button>
            <button
              type="button"
              className="rs-icon-btn disabled:opacity-35"
              disabled={!canRedo}
              title="Redo (Ctrl/Cmd+Shift+Z)"
              aria-label="Redo"
              onClick={() => redo()}
            >
              <Redo2 size={15} />
            </button>
            <span className="mx-1 h-4 w-px" style={{ background: "var(--rs-border)" }} />
          </div>
        )}

        {pwa.isStandalone ? (
          <button
            type="button"
            className="rs-btn-ghost"
            onClick={() => setPwaModalOpen(true)}
            title="Running as installed PWA Desktop App — click for offline cache & SSD quota info"
          >
            <CheckCircle2 size={14} style={{ color: "var(--rs-success)" }} />
            <span className="hidden lg:inline">Desktop App Active</span>
          </button>
        ) : (
          <button
            type="button"
            className={pwa.canPromptInstall ? "rs-btn-primary" : "rs-btn-ghost"}
            disabled={pwa.installing}
            onClick={handleInstallClick}
            title="Install free offline Desktop App (PWA) — zero locks, works identically in browser"
          >
            <Download size={14} />
            <span className="hidden sm:inline">
              {pwa.canPromptInstall ? "Install Free App" : "Desktop App (PWA)"}
            </span>
          </button>
        )}

        <button
          type="button"
          className="rs-btn-ghost h-8 w-8 p-0"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
        >
          {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
        </button>

        {workspaceTab === "studio" && (
          <button
            type="button"
            className="rs-btn-primary inline-flex px-2.5 sm:px-3"
            onClick={() => setExportModalOpen(true)}
            title="Export MP4, WebM, GIF, or Raw Stems ZIP"
          >
            <Download size={14} />
            <span className="hidden sm:inline">Export</span>
          </button>
        )}
      </div>
    </header>
  );
});
