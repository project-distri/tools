/**
 * @module ProjectsWorkspacePreview
 *
 * Local OPFS & IndexedDB project library with search, drag-and-drop MP4/WebM/MOV OPFS ingest
 * (32 MiB chunk streaming), orphaned recording crash recovery honoring the 180 s live window,
 * project creation/deletion cleanup, storage quota inspector, and DistriDash attribution card.
 */
import {
  AlertTriangle,
  Film,
  FolderPlus,
  HardDrive,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatBytes } from "../pwa/pwaUtils";
import type { PwaInstallState } from "../pwa/usePwaInstall";
import { createEmptyProject } from "../schema/project";
import { useShellStore } from "../state/useShellStore";
import {
  deleteSavedProjectAndCleanup,
  importExternalVideoFileToOpfsAsset,
  listSavedProjectSummaries,
  loadSavedProject,
  promoteSpoolToProject,
  saveProjectToStorage,
  scanOrphanedCrashSpools,
  type ProjectSummary,
} from "../storage/projectPersistence";
import { deleteRecoveredRecordingSpool, type RecoveredRecordingSpool } from "../storage/recordingSpool";
import { useProjectStore } from "../store/useProjectStore";
import { DistriDashBridge } from "./DistriDashBridge";
import { InspectorCard } from "./ui/StudioControls";

interface Props {
  pwa: PwaInstallState;
}

/** Local OPFS project library, crash recovery spool promoter, and quota dashboard. */
export function ProjectsWorkspacePreview({ pwa }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeProjectId = useProjectStore((s) => s.project.id);
  const loadProject = useProjectStore((s) => s.loadProject);
  const newEmptyProject = useProjectStore((s) => s.newEmptyProject);
  const setWorkspaceTab = useShellStore((s) => s.setWorkspaceTab);
  const pushToast = useShellStore((s) => s.pushToast);

  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [orphans, setOrphans] = useState<RecoveredRecordingSpool[]>([]);
  const [importingPct, setImportingPct] = useState<number | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const refreshLibrary = useCallback(async () => {
    const [list, orphanList] = await Promise.all([
      listSavedProjectSummaries().catch(() => []),
      scanOrphanedCrashSpools(),
    ]);
    setProjects(list);
    setOrphans(orphanList);
  }, []);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.title.toLowerCase().includes(q));
  }, [projects, query]);

  const handlePersist = async () => {
    const granted = await pwa.enablePersistence();
    pushToast(
      granted
        ? "SSD storage persistence granted!"
        : "Browser kept storage best-effort; installing PWA usually enables persistent quota.",
      granted ? "success" : "warning"
    );
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportingPct(0);
    try {
      const { asset, durationMs } = await importExternalVideoFileToOpfsAsset(
        file,
        (copied, total) => {
          setImportingPct(total > 0 ? Math.round((copied / total) * 100) : 100);
        }
      );
      const fresh = createEmptyProject(file.name.replace(/\.[^.]+$/, "") || "Imported Video");
      fresh.assets.push(asset);
      fresh.timeline.clipRegions.push({
        id: `clip_${Date.now()}`,
        assetId: asset.id,
        startMs: 0,
        endMs: Math.max(500, durationMs),
        sourceStartMs: 0,
        sourceEndMs: Math.max(500, durationMs),
        sourceMinMs: 0,
        sourceMaxMs: Math.max(500, durationMs),
        speed: 1,
        muted: false,
        gain: 1,
        showSourceAudio: true,
      });
      await saveProjectToStorage(fresh);
      loadProject(fresh, { markSaved: true });
      await Promise.all([refreshLibrary(), pwa.refreshStats()]);
      pushToast(`Imported "${file.name}" into local OPFS project.`, "success");
      setWorkspaceTab("studio");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to import file.", "warning");
    } finally {
      setImportingPct(null);
    }
  };

  const handleCreateBlank = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const fresh = newEmptyProject("New Demo Project");
      await saveProjectToStorage(fresh);
      await refreshLibrary();
      setWorkspaceTab("studio");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to create blank project.", "warning");
    } finally {
      setBusyAction(false);
    }
  };

  const handleOpenProject = async (id: string) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const loaded = await loadSavedProject(id);
      if (!loaded) {
        pushToast("Could not load project from IndexedDB.", "warning");
        return;
      }
      loadProject(loaded, { markSaved: true });
      setWorkspaceTab("studio");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not open project.", "warning");
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const deletingActive = useProjectStore.getState().project.id === id;
      if (deletingActive) {
        // Detach active store synchronously so previews release deleted OPFS handles and autosave won't resurrect.
        newEmptyProject("Product Launch Demo");
      }
      await deleteSavedProjectAndCleanup(id);
      const [remaining, orphanList] = await Promise.all([
        listSavedProjectSummaries().catch(() => []),
        scanOrphanedCrashSpools(),
      ]);
      if (deletingActive && remaining.length > 0) {
        const nextProj = await loadSavedProject(remaining[0]!.id).catch(() => null);
        if (nextProj) {
          loadProject(nextProj, { markSaved: true });
        }
      }
      setProjects(remaining);
      setOrphans(orphanList);
      await pwa.refreshStats();
      pushToast("Deleted local project and freed media chunks.", "info");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to delete project.", "warning");
    } finally {
      setBusyAction(false);
    }
  };

  const handleRecoverSpool = async (spool: RecoveredRecordingSpool) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const promoted = await promoteSpoolToProject(spool);
      loadProject(promoted, { markSaved: true });
      await refreshLibrary();
      pushToast("Recovered recording into a new Studio project!", "success");
      setWorkspaceTab("studio");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to recover recording spool.", "warning");
    } finally {
      setBusyAction(false);
    }
  };

  const handleDiscardSpool = async (sessionId: string) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await deleteRecoveredRecordingSpool(sessionId);
      await Promise.all([refreshLibrary(), pwa.refreshStats()]);
      pushToast("Discarded orphaned recording spool.", "info");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to discard spool.", "warning");
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="rs-stage-dots flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-5 sm:px-7">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/*"
        className="hidden"
        onChange={(e) => {
          void handleImportFile(e.target.files?.[0]);
          e.currentTarget.value = "";
        }}
      />

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between gap-5">
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
          {/* Left: Local OPFS Projects & Crash Recovery */}
          <div className="rs-panel rs-squircle flex flex-col gap-4 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-base font-semibold">Local Media &amp; OPFS Projects</h1>
                <p className="text-xs" style={{ color: "var(--rs-ink-2)" }}>
                  Recordings stream in 32 MiB OPFS windows + IndexedDB heartbeats—zero uploads,
                  instant reload recovery.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className="rs-btn-ghost" disabled={busyAction} onClick={handleCreateBlank}>
                  <FolderPlus size={13} />
                  <span>New Project</span>
                </button>
                <button
                  type="button"
                  className="rs-btn-ghost"
                  onClick={() => {
                    void refreshLibrary();
                    void pwa.refreshStats();
                  }}
                >
                  <RefreshCw size={13} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {/* Orphaned Crash Recovery Spools Banner */}
            {orphans.length > 0 && (
              <div
                className="rounded-xl p-3.5"
                style={{
                  background: "var(--rs-warn-soft)",
                  border: "1px solid var(--rs-warn)",
                }}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <AlertTriangle size={14} style={{ color: "var(--rs-warn)" }} />
                  <span>Recovered Interrupted Recordings ({orphans.length})</span>
                </div>
                <div className="mt-2 space-y-2">
                  {orphans.map((sp) => (
                    <div
                      key={sp.sessionId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
                      style={{ background: "var(--rs-surface)" }}
                    >
                      <div>
                        <div className="font-medium">
                          Unsaved Take ({new Date(sp.updatedAt).toLocaleString()})
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--rs-ink-3)" }}>
                          {sp.chunkCount} chunks • {formatBytes(sp.totalBytes || sp.blob.size)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="rs-btn-primary py-1 text-[11px]"
                          onClick={() => void handleRecoverSpool(sp)}
                        >
                          Recover
                        </button>
                        <button
                          type="button"
                          className="rs-btn-ghost py-1 text-[11px]"
                          onClick={() => void handleDiscardSpool(sp.sessionId)}
                        >
                          Discard
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Search Row */}
            <div className="rs-well flex items-center gap-2 rounded-xl px-3 py-2">
              <Search size={15} style={{ color: "var(--rs-ink-3)" }} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search local recordings & imported videos..."
                aria-label="Search local projects"
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: "var(--rs-ink)" }}
              />
            </div>

            {/* Saved Projects List */}
            {filteredProjects.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {filteredProjects.map((proj) => {
                  const isCurrent = proj.id === activeProjectId;
                  return (
                    <div
                      key={proj.id}
                      className="rs-tray flex flex-col justify-between gap-2.5 p-3.5 transition"
                      style={{
                        borderColor: isCurrent ? "var(--rs-accent)" : undefined,
                      }}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold tracking-tight">
                            {proj.title}
                          </span>
                          {isCurrent && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                              style={{
                                background: "var(--rs-accent-soft)",
                                color: "var(--rs-accent-text)",
                              }}
                            >
                              Active
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px]" style={{ color: "var(--rs-ink-3)" }}>
                          {proj.clipCount} clips • {formatBytes(proj.totalSizeBytes)} • Updated{" "}
                          {new Date(proj.updatedAt).toLocaleDateString()}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleOpenProject(proj.id)}
                          className={
                            isCurrent
                              ? "rs-btn-primary py-1.5 text-[11px]"
                              : "rs-btn-ghost py-1.5 text-[11px]"
                          }
                        >
                          {isCurrent ? "Continue Editing" : "Open in Studio"}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleDeleteProject(proj.id)}
                          className="rs-icon-btn h-7 w-7"
                          title="Delete project & reclaim OPFS storage"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* OPFS Chunked Drag & Drop Import Box */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                void handleImportFile(e.dataTransfer.files?.[0]);
              }}
              className="rs-well flex flex-col items-center justify-center gap-2.5 rounded-2xl border-dashed p-7 text-center transition"
              style={{
                borderColor: dragActive ? "var(--rs-accent)" : "var(--rs-border-strong)",
                background: dragActive ? "var(--rs-accent-soft)" : undefined,
                color: "var(--rs-ink-2)",
              }}
            >
              <div
                className="flex h-11 w-11 items-center justify-center rounded-xl shadow-sm"
                style={{
                  background: "var(--rs-accent-soft)",
                  color: "var(--rs-accent-text)",
                }}
              >
                <Plus size={18} />
              </div>
              <div className="text-xs font-semibold">
                {importingPct !== null
                  ? `Streaming to local OPFS... ${importingPct}%`
                  : "Drop or Choose MP4 / WebM / MOV to Edit in Studio"}
              </div>
              <div className="text-[11px]" style={{ color: "var(--rs-ink-3)" }}>
                Large multi-GB files stream via 32 MiB OPFS windows without exhausting tab memory
              </div>
            </button>
          </div>

          {/* Right Column: Live Quota Inspector + Permanent Bottom-Right DistriDash Banner */}
          <div className="flex flex-col gap-4">
            <InspectorCard
              title="Local Workspace Storage"
              icon={<Film size={13} style={{ color: "var(--rs-accent)" }} />}
            >
              <div className="rs-well rounded-xl p-3">
                <div
                  className="flex items-center gap-2 text-xs font-medium"
                  style={{ color: "var(--rs-ink-2)" }}
                >
                  <HardDrive size={14} />
                  <span>Origin Disk Quota</span>
                </div>
                <div className="mt-1 text-base font-bold tabular-nums">
                  {pwa.storage.supported ? formatBytes(pwa.storage.quotaBytes) : "Unavailable"}
                </div>
                <div className="text-[11px] tabular-nums" style={{ color: "var(--rs-ink-3)" }}>
                  Used: {formatBytes(pwa.storage.usageBytes)}
                </div>
              </div>

              <div className="rs-well rounded-xl p-3">
                <div className="flex items-center justify-between">
                  <div
                    className="flex items-center gap-2 text-xs font-medium"
                    style={{ color: "var(--rs-ink-2)" }}
                  >
                    <ShieldCheck size={14} />
                    <span>Eviction Protection</span>
                  </div>
                  <span
                    className="text-xs font-semibold"
                    style={{
                      color: pwa.storage.persisted ? "var(--rs-success)" : "var(--rs-ink)",
                    }}
                  >
                    {pwa.storage.persisted ? "Persistent" : "Best-Effort"}
                  </span>
                </div>
                {!pwa.storage.persisted && (
                  <button
                    type="button"
                    onClick={handlePersist}
                    className="rs-btn-ghost mt-2 py-1 text-[11px]"
                    style={{ color: "var(--rs-accent-text)" }}
                  >
                    Enable SSD Persistence →
                  </button>
                )}
              </div>

              <div className="rs-well rounded-xl p-3">
                <div
                  className="flex items-center justify-between text-xs font-medium"
                  style={{ color: "var(--rs-ink-2)" }}
                >
                  <span>Offline AI &amp; WASM Cache</span>
                  {pwa.cacheStats && pwa.cacheStats.modelEntries > 0 && (
                    <button
                      type="button"
                      className="rs-icon-btn h-6 w-6"
                      onClick={async () => {
                        const cleared = await pwa.clearModelCache().catch(() => false);
                        pushToast(
                          cleared
                            ? "Cleared cached offline AI & WASM models."
                            : "Offline AI model cache is already empty.",
                          cleared ? "info" : "warning"
                        );
                      }}
                      title="Clear cached AI weights"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <div className="mt-1 text-xs" style={{ color: "var(--rs-ink-3)" }}>
                  {pwa.cacheStats
                    ? `${pwa.cacheStats.shellEntries} shell • ${pwa.cacheStats.modelEntries} AI (${formatBytes(pwa.cacheStats.modelBytes)})`
                    : "Active in production / installed PWA"}
                </div>
              </div>
            </InspectorCard>

            <DistriDashBridge variant="banner" />
          </div>
        </div>
      </div>
    </div>
  );
}
