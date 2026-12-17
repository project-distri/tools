/**
 * @module components/ExportModal
 *
 * Full-featured zero-server Export Studio modal supporting:
 * - Format cards: MP4 (H.264 + iOS Level 4.2 patch), WebM (VP9 fallback), Animated GIF, Raw Stems ZIP
 * - Resolution (`720p`, `1080p`, `4K`), FPS (`15/24/30/60`), Bitrate Quality presets (`0.30..0.04 bpp`)
 * - Direct `showSaveFilePicker()` streaming toggle (`StreamTarget`) for multi-GB exports
 * - Retry-safe download retention (never drops completed `Blob` on save failure or cancel)
 * - Clean DistriDash Launch CTA during encoding & completion.
 */
import {
  CheckCircle2,
  Download,
  FileArchive,
  Film,
  HardDriveDownload,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  computeTargetVideoBitrate,
  estimateExportSizeBytes,
  resolveExportDimensions,
  type ExportEncodingMode,
  type ExportQualityPreset,
} from "../export/backpressure";
import type {
  ExportFormat,
  ExportMediaResult,
  ExportResolutionPreset,
} from "../export/exportWorker";
import type { StudioProject } from "../schema/project";
import { DistriDashBridge } from "./DistriDashBridge";

interface ExportModalProps {
  open: boolean;
  project: StudioProject;
  totalDurationMs: number;
  onClose: () => void;
  onNotify: (message: string, tone?: "info" | "success" | "warning") => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function triggerBlobDownload(blob: Blob, fileName: string): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch {
    return false;
  }
}

/** Modal dialog configuring and driving client-side MP4, WebM, GIF, or raw stems ZIP exports. */
export function ExportModal({
  open,
  project,
  totalDurationMs,
  onClose,
  onNotify,
}: ExportModalProps) {
  const [format, setFormat] = useState<ExportFormat>("mp4");
  const [resolution, setResolution] = useState<ExportResolutionPreset>("1080p");
  const [fps, setFps] = useState<number>(30);
  const [quality, setQuality] = useState<ExportQualityPreset>("social");
  const [encodingMode, setEncodingMode] = useState<ExportEncodingMode>("balanced");
  const [useStreamToDisk, setUseStreamToDisk] = useState(false);
  const [useNv12Pack, setUseNv12Pack] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [pendingResult, setPendingResult] = useState<ExportMediaResult | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const cancelledRef = useRef(false);

  // Clear stale completed artifacts & errors when closing, changing project, or changing format.
  useEffect(() => {
    setPendingResult(null);
    setSaveError(null);
    if (!open) {
      setProgress(0);
      setStatusMessage("");
    }
  }, [open, project.id, format]);

  // Dismiss via Escape key while dialog is open.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (exporting) cancelledRef.current = true;
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [exporting, onClose, open]);

  const supportsFilePicker =
    typeof window !== "undefined" &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === "function";

  const activeFps = format === "gif" ? Math.min(24, fps) : fps;
  const dims = useMemo(
    () => resolveExportDimensions(project.timeline.appearance.aspectRatio, resolution),
    [project.timeline.appearance.aspectRatio, resolution]
  );
  const targetBitrate = useMemo(
    () => computeTargetVideoBitrate(dims.width, dims.height, activeFps, quality),
    [dims.width, dims.height, activeFps, quality]
  );
  const estimatedBytes = useMemo(
    () =>
      estimateExportSizeBytes(
        dims.width,
        dims.height,
        activeFps,
        quality,
        totalDurationMs,
        format === "mp4" || format === "webm"
      ),
    [dims.width, dims.height, activeFps, quality, totalDurationMs, format]
  );

  if (!open) return null;

  const handleStartExport = async () => {
    cancelledRef.current = false;
    setPendingResult(null);
    setSaveError(null);
    setExporting(true);
    setProgress(0.02);
    setStatusMessage("Initializing encoder pipeline...");

    try {
      const { exportProjectMedia } = await import("../export/exportWorker");
      type ExportOpts = Parameters<typeof exportProjectMedia>[1];
      let saveFileHandle: ExportOpts["saveFileHandle"] | null = null;

      if (useStreamToDisk && supportsFilePicker && (format === "mp4" || format === "webm")) {
        const showSave = (
          window as unknown as {
            showSaveFilePicker: (opts: {
              suggestedName: string;
              types: Array<{ description: string; accept: Record<string, string[]> }>;
            }) => Promise<NonNullable<typeof saveFileHandle>>;
          }
        ).showSaveFilePicker;
        const ext = format === "mp4" ? ".mp4" : ".webm";
        saveFileHandle = await showSave({
          suggestedName: `distridash-demo${ext}`,
          types: [
            {
              description: `${format.toUpperCase()} Video`,
              accept: { [format === "mp4" ? "video/mp4" : "video/webm"]: [ext] },
            },
          ],
        });
      }

      const result = await exportProjectMedia(project, {
        format,
        resolution,
        fps: activeFps,
        quality,
        encodingMode,
        useNv12Pack,
        saveFileHandle,
        onProgress: (frac, msg) => {
          setProgress(frac);
          setStatusMessage(msg);
        },
        isCancelled: () => cancelledRef.current,
      });

      setPendingResult(result);
      if (result.blob && !result.streamedToDisk) {
        const ok = triggerBlobDownload(result.blob, result.fileName);
        if (!ok) {
          setSaveError("Browser blocked automatic download. Click Save Encoded File below to retry.");
        } else {
          onNotify(`Exported ${result.fileName} (${formatBytes(result.bytesWritten)})`, "success");
        }
      } else if (result.streamedToDisk) {
        onNotify(`Streamed ${result.fileName} straight to disk cleanly.`, "success");
      }
    } catch (err) {
      const isAbort =
        (err as { name?: string })?.name === "AbortError" ||
        (err instanceof Error && err.message === "Export cancelled");
      if (!cancelledRef.current && !isAbort) {
        const msg = err instanceof Error ? err.message : "Export failed";
        setSaveError(msg);
        onNotify(msg, "warning");
      } else {
        setStatusMessage("Export cancelled.");
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export Studio Video"
      onClick={() => {
        if (!exporting) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="rs-surface max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl p-5 space-y-4"
        style={{ boxShadow: "var(--rs-shadow-float)" }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Export Video &amp; Assets</h2>
            <p className="text-xs" style={{ color: "var(--rs-ink-3)" }}>
              100% private in-browser rendering • Zero watermarks • No file leaves your laptop
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (exporting) cancelledRef.current = true;
              onClose();
            }}
            className="rs-icon-btn"
            aria-label="Close export modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Summary Preview Card */}
        <div
          className="flex items-center justify-between gap-3 rounded-xl border p-2.5"
          style={{ background: "var(--rs-well)", borderColor: "var(--rs-border-soft)" }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/15"
              style={{
                background:
                  project.timeline.appearance.backgroundType === "transparent"
                    ? "repeating-conic-gradient(#1f2937 0% 25%, #111827 0% 50%) 50% / 10px 10px"
                    : project.timeline.appearance.backgroundType === "image"
                      ? `url(${project.timeline.appearance.backgroundValue}) center/cover`
                      : project.timeline.appearance.backgroundValue,
              }}
            >
              <div
                className="h-7 w-12 rounded-[4px] border border-white/25 bg-zinc-900/90 shadow-md"
                style={{
                  borderRadius: Math.min(8, Math.round(project.timeline.appearance.cornerRadius * 0.3)),
                }}
              />
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold" style={{ color: "var(--rs-ink)" }}>
                {project.title || "Untitled Demo"}
              </div>
              <div className="mt-0.5 text-[10.5px] tabular-nums" style={{ color: "var(--rs-ink-3)" }}>
                {dims.width} × {dims.height} ({project.timeline.appearance.aspectRatio}) ·{" "}
                {(totalDurationMs / 1000).toFixed(1)}s
              </div>
              <div className="mt-0.5 text-[10px]" style={{ color: "var(--rs-ink-3)" }}>
                {project.timeline.zoomRegions.length} zoom ·{" "}
                {project.timeline.maskRegions.length} mask ·{" "}
                {project.timeline.captionCues.length} caption cues
              </div>
            </div>
          </div>
          {format !== "stems" && (
            <span
              className="shrink-0 rounded-lg px-2 py-1 text-[10.5px] font-bold tabular-nums"
              style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
            >
              ~{formatBytes(estimatedBytes)}
            </span>
          )}
        </div>

        {/* Format Picker */}
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              ["mp4", "MP4", "H.264 + iOS Fix", Film],
              ["webm", "WebM", "VP9 + Opus", Film],
              ["gif", "GIF", "Palette 256", Sparkles],
              ["stems", "Stems ZIP", "Raw Tracks", FileArchive],
            ] as const
          ).map(([id, title, sub, Icon]) => {
            const active = format === id;
            return (
              <button
                key={id}
                type="button"
                disabled={exporting}
                onClick={() => setFormat(id)}
                className="flex flex-col items-start rounded-xl border p-2.5 text-left transition"
                style={{
                  background: active ? "var(--rs-accent-soft)" : "var(--rs-surface)",
                  borderColor: active ? "var(--rs-accent-border)" : "var(--rs-border)",
                  color: active ? "var(--rs-accent-text)" : "var(--rs-ink-2)",
                }}
              >
                <Icon size={15} className="mb-1" />
                <span className="text-xs font-semibold">{title}</span>
                <span className="text-[10px] opacity-80">{sub}</span>
              </button>
            );
          })}
        </div>

        {/* Video/GIF encoding options */}
        {format !== "stems" && (
          <div className="space-y-3 rounded-xl border p-3.5" style={{ borderColor: "var(--rs-border-soft)" }}>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <div className="mb-1 text-[11px] font-medium" style={{ color: "var(--rs-ink-3)" }}>
                  Resolution
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(["720p", "1080p", "4k"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={exporting}
                      onClick={() => setResolution(r)}
                      className="rounded-lg py-1 text-[11px] font-medium uppercase"
                      style={{
                        background: resolution === r ? "var(--rs-accent)" : "var(--rs-surface)",
                        color: resolution === r ? "#fff" : "var(--rs-ink-2)",
                        border: "1px solid var(--rs-border)",
                      }}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-medium" style={{ color: "var(--rs-ink-3)" }}>
                  Frame Rate
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(format === "gif" ? [12, 15, 24] : [24, 30, 60]).map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      disabled={exporting}
                      onClick={() => setFps(rate)}
                      className="rounded-lg py-1 text-[11px] font-medium tabular-nums"
                      style={{
                        background: activeFps === rate ? "var(--rs-accent)" : "var(--rs-surface)",
                        color: activeFps === rate ? "#fff" : "var(--rs-ink-2)",
                        border: "1px solid var(--rs-border)",
                      }}
                    >
                      {rate}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-medium" style={{ color: "var(--rs-ink-3)" }}>
                  Encoder Speed
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ["fast", "Fast"],
                      ["balanced", "Balanced"],
                      ["quality", "Quality"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      disabled={exporting}
                      onClick={() => setEncodingMode(id)}
                      className="rounded-lg px-1 py-1 text-[10px] font-medium"
                      style={{
                        background: encodingMode === id ? "var(--rs-accent)" : "var(--rs-surface)",
                        color: encodingMode === id ? "#fff" : "var(--rs-ink-2)",
                        border: "1px solid var(--rs-border)",
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {format !== "gif" && (
              <div>
                <div className="mb-1 flex justify-between text-[11px]" style={{ color: "var(--rs-ink-3)" }}>
                  <span>Quality Budget (Unified Bitrate)</span>
                  <span className="tabular-nums">
                    {(targetBitrate / 1_000_000).toFixed(1)} Mbps • Est. ~{formatBytes(estimatedBytes)}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      ["maximum", "Maximum", "0.30 bpp"],
                      ["social", "Social", "0.15 bpp"],
                      ["web", "Web", "0.08 bpp"],
                      ["potato", "Compact", "0.04 bpp"],
                    ] as const
                  ).map(([id, label, sub]) => (
                    <button
                      key={id}
                      type="button"
                      disabled={exporting}
                      onClick={() => setQuality(id)}
                      className="rounded-lg border px-2 py-1.5 text-left text-[10.5px]"
                      style={{
                        background: quality === id ? "var(--rs-accent-soft)" : "var(--rs-surface)",
                        borderColor: quality === id ? "var(--rs-accent-border)" : "var(--rs-border)",
                        color: quality === id ? "var(--rs-accent-text)" : "var(--rs-ink-2)",
                      }}
                    >
                      <div className="font-semibold">{label}</div>
                      <div className="text-[9.5px] opacity-80">{sub}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(format === "mp4" || format === "webm") && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px]">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={!supportsFilePicker || exporting}
                    checked={useStreamToDisk}
                    onChange={(e) => setUseStreamToDisk(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  <span>
                    Stream to disk (<code>showSaveFilePicker</code>){!supportsFilePicker ? " [Chrome/Edge]" : ""}
                  </span>
                </label>

                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={exporting}
                    checked={useNv12Pack}
                    onChange={(e) => setUseNv12Pack(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  <span>NV12 4:2:0 Pack</span>
                </label>
              </div>
            )}
          </div>
        )}

        {/* Active Progress or Result Card */}
        {(exporting || pendingResult || saveError) && (
          <div
            className="space-y-2 rounded-xl border p-3 text-xs"
            style={{ background: "var(--rs-surface)", borderColor: "var(--rs-border)" }}
          >
            <div className="flex items-center justify-between">
              <span className="font-medium">{statusMessage || "Processing..."}</span>
              <span className="tabular-nums">{Math.round(progress * 100)}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: "var(--rs-well)" }}>
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${Math.round(progress * 100)}%`,
                  background: "var(--rs-accent)",
                }}
              />
            </div>

            {pendingResult && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                <span className="flex items-center gap-1.5 text-emerald-400">
                  <CheckCircle2 size={14} />
                  <span>
                    {pendingResult.codecSummary} • {pendingResult.width}×{pendingResult.height} •{" "}
                    {formatBytes(pendingResult.bytesWritten)}
                    {pendingResult.outputLufs !== null && Number.isFinite(pendingResult.outputLufs)
                      ? ` • ${pendingResult.outputLufs.toFixed(1)} LUFS`
                      : ""}
                  </span>
                </span>
                {pendingResult.blob && (
                  <button
                    type="button"
                    onClick={() => triggerBlobDownload(pendingResult.blob!, pendingResult.fileName)}
                    className="rs-btn-ghost py-1 text-[11px]"
                  >
                    <HardDriveDownload size={12} />
                    <span>Save Encoded File Again</span>
                  </button>
                )}
              </div>
            )}

            {saveError && (
              <p className="text-[11px] text-amber-300">{saveError}</p>
            )}
          </div>
        )}

        {/* DistriDash Launch Bridge CTA shown during encoding & completion */}
        <DistriDashBridge variant="banner" />

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px]" style={{ color: "var(--rs-ink-3)" }}>
            Output: {dims.width}×{dims.height} ({project.timeline.appearance.aspectRatio})
          </span>
          <div className="flex items-center gap-2">
            {exporting ? (
              <button
                type="button"
                onClick={() => {
                  cancelledRef.current = true;
                }}
                className="rs-btn-ghost text-xs"
              >
                Cancel Export
              </button>
            ) : (
              <button type="button" onClick={onClose} className="rs-btn-ghost text-xs">
                Close
              </button>
            )}
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleStartExport()}
              className="rs-btn-primary text-xs"
            >
              <Download size={13.5} />
              <span>
                {exporting
                  ? "Exporting..."
                  : pendingResult
                    ? "Re-Export"
                    : `Export ${format.toUpperCase()}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
