/**
 * @module components/PwaInfoModal
 *
 * Modal displaying browser vs installed standalone PWA parity (zero feature locks), adaptive
 * install actions/instructions per browser engine, persistent storage quota management, offline
 * AI/WASM model cache clearing, and live WebGPU / WebCodecs / OPFS capability diagnostics.
 *
 * Exports: `PwaInfoModal`.
 */
import { useEffect } from "react";
import {
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { formatBytes } from "../pwa/pwaUtils";
import type { PwaInstallState } from "../pwa/usePwaInstall";
import { useShellStore } from "../state/useShellStore";

/** Props for {@link PwaInfoModal}. */
interface PwaInfoModalProps {
  /** Live PWA install prompt, storage persistence, model cache stats, and engine capability flags. */
  pwa: PwaInstallState;
}

/**
 * Dialog triggered by {@link Header} or the stage settings chip when `useShellStore.pwaModalOpen`
 * is `true`. Refreshes live storage/cache telemetry lazily upon opening and supports `Escape` or
 * backdrop click dismissal.
 */
export function PwaInfoModal({ pwa }: PwaInfoModalProps) {
  const open = useShellStore((s) => s.pwaModalOpen);
  const setOpen = useShellStore((s) => s.setPwaModalOpen);
  const pushToast = useShellStore((s) => s.pushToast);

  // Refresh storage/cache stats lazily on open and only bind global Escape listener while visible.
  useEffect(() => {
    if (!open) return;
    void pwa.refreshStats();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, pwa, setOpen]);

  if (!open) return null;

  const capList: { label: string; ok: boolean; detail: string }[] = [
    { label: "Screen Capture", ok: pwa.capabilities.displayMedia, detail: "getDisplayMedia" },
    { label: "Hardware Video", ok: pwa.capabilities.webCodecs, detail: "WebCodecs API" },
    { label: "WebGPU Shaders", ok: pwa.capabilities.webGpu, detail: "WGSL + WebGL2 fallback" },
    { label: "Disk Streaming", ok: pwa.capabilities.opfs, detail: "OPFS SyncAccessHandle" },
    { label: "Floating HUD", ok: pwa.capabilities.documentPip, detail: "Document PiP" },
    { label: "Direct Save Picker", ok: pwa.capabilities.fileSystemSavePicker, detail: "Multi-GB SSD write" },
  ];

  const handleEnablePersist = async () => {
    const ok = await pwa.enablePersistence();
    pushToast(
      ok
        ? "Persistent storage enabled — browser won't auto-evict saved recordings."
        : "Browser declined automatic persistence (installing PWA usually grants it).",
      ok ? "success" : "warning"
    );
  };

  const handleClearAiCache = async () => {
    const cleared = await pwa.clearModelCache();
    pushToast(
      cleared ? "Cleared cached offline AI/WASM model weights." : "No cached model weights found.",
      "info"
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={() => setOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-modal-title"
    >
      <div
        className="rs-surface max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl p-6 shadow-2xl"
        // Prevent clicks inside the dialog surface from bubbling to the backdrop close handler.
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium"
              style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
            >
              <Sparkles size={12} />
              <span>100% Free Forever — Zero Feature Locks</span>
            </div>
            <h2 id="pwa-modal-title" className="mt-2 text-lg font-semibold">
              {pwa.isStandalone
                ? "Running as Installed Desktop App (PWA)"
                : "Use in Browser or Install Free Desktop App (PWA)"}
            </h2>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
              Every recording, spring zoom, shader, caption, and export feature works{" "}
              <strong>unrestricted inside Chrome/Edge tabs</strong>. Installing the free PWA simply
              removes browser-tab limits for heavy sessions.
            </p>
          </div>
          <button
            type="button"
            className="rs-btn-ghost shrink-0"
            onClick={() => setOpen(false)}
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* 3 Real PWA Benefits */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <div className="rs-well rounded-xl p-3">
            <Zap size={16} style={{ color: "var(--rs-accent)" }} />
            <div className="mt-1.5 text-xs font-semibold">Zero Tab Throttling</div>
            <p className="mt-0.5 text-[11px]" style={{ color: "var(--rs-ink-2)" }}>
              Runs in its own standalone window while you demo other apps.
            </p>
          </div>
          <div className="rs-well rounded-xl p-3">
            <Cpu size={16} style={{ color: "var(--rs-success)" }} />
            <div className="mt-1.5 text-xs font-semibold">0 ms Offline + AI Cache</div>
            <p className="mt-0.5 text-[11px]" style={{ color: "var(--rs-ink-2)" }}>
              Caches shell &amp; lazy Whisper/Moonshine/Pocket TTS weights offline.
            </p>
          </div>
          <div className="rs-well rounded-xl p-3">
            <ShieldCheck size={16} style={{ color: "var(--rs-warn)" }} />
            <div className="mt-1.5 text-xs font-semibold">Safer Long Recordings</div>
            <p className="mt-0.5 text-[11px]" style={{ color: "var(--rs-ink-2)" }}>
              Protects OPFS SSD workspaces from automatic browser eviction.
            </p>
          </div>
        </div>

        {/* Manual / Direct Install Instructions (branches on native prompt vs engine-specific steps) */}
        {!pwa.isStandalone && (
          <div
            className="mt-4 rounded-xl p-3.5"
            style={{
              background: "var(--rs-accent-soft)",
              border: "1px solid var(--rs-border-strong)",
            }}
          >
            {pwa.canPromptInstall ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-semibold">Ready to install on this device</div>
                  <div style={{ color: "var(--rs-ink-2)" }}>
                    Adds Screen Studio to your Desktop, Start Menu, or Dock (~2 seconds).
                  </div>
                </div>
                <button
                  type="button"
                  className="rs-btn-primary"
                  onClick={() => void pwa.promptInstall()}
                >
                  <Download size={14} />
                  <span>Install Now</span>
                </button>
              </div>
            ) : (
              <div className="text-xs leading-relaxed">
                <div className="font-semibold">How to install manually:</div>
                {pwa.installHint === "safari-mac" && (
                  <p style={{ color: "var(--rs-ink-2)" }}>
                    In Safari menu bar, choose <strong>File → Add to Dock</strong>.
                  </p>
                )}
                {pwa.installHint === "safari-ios" && (
                  <p style={{ color: "var(--rs-ink-2)" }}>
                    Tap the <strong>Share</strong> icon, then choose <strong>Add to Home Screen</strong>.
                  </p>
                )}
                {(pwa.installHint === "chromium-manual" || pwa.installHint === "other") && (
                  <p style={{ color: "var(--rs-ink-2)" }}>
                    In Chrome/Edge/Brave, click the <strong>Install App</strong> icon in the right side
                    of the URL bar (or <strong>Menu ⋮ → Cast, save, and share → Install page as app</strong>).
                  </p>
                )}
                {pwa.installHint === "firefox" && (
                  <p style={{ color: "var(--rs-ink-2)" }}>
                    Firefox works directly in this tab for recording and WebM export. For standalone
                    PWA install + hardware MP4 WebCodecs speed, Chrome/Edge/Brave is recommended.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Storage Persistence & Offline AI Cache */}
        <div className="rs-well mt-4 rounded-xl p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <HardDrive size={15} style={{ color: "var(--rs-ink-2)" }} />
              <span>
                Local Storage:{" "}
                <strong>
                  {pwa.storage.persisted ? "Protected (Persistent)" : "Best-Effort"}
                </strong>
                {pwa.storage.quotaBytes > 0 && (
                  <span style={{ color: "var(--rs-ink-3)" }}>
                    {" "}
                    ({formatBytes(pwa.storage.usageBytes)} / {formatBytes(pwa.storage.quotaBytes)})
                  </span>
                )}
              </span>
            </div>
            {!pwa.storage.persisted && (
              <button type="button" className="rs-btn-ghost" onClick={handleEnablePersist}>
                Enable SSD Persistence
              </button>
            )}
          </div>

          {pwa.cacheStats && (
            <div
              className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs"
              style={{ borderColor: "var(--rs-border)" }}
            >
              <span style={{ color: "var(--rs-ink-2)" }}>
                Offline Shell: <strong>{pwa.cacheStats.shellEntries}</strong> assets • Cached AI/WASM:{" "}
                <strong>{pwa.cacheStats.modelEntries}</strong> files (
                {formatBytes(pwa.cacheStats.modelBytes)})
              </span>
              {pwa.cacheStats.modelEntries > 0 && (
                <button type="button" className="rs-btn-ghost" onClick={handleClearAiCache}>
                  <Trash2 size={12} />
                  <span>Clear AI Cache</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live Browser API Telemetry */}
        <div className="mt-4">
          <div className="mb-2 text-xs font-semibold" style={{ color: "var(--rs-ink-2)" }}>
            This Browser&apos;s Live Engine Capabilities
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {capList.map((item) => (
              <div key={item.label} className="rs-well flex items-center gap-2 rounded-lg p-2">
                {item.ok ? (
                  <CheckCircle2 size={14} style={{ color: "var(--rs-success)" }} />
                ) : (
                  <XCircle size={14} style={{ color: "var(--rs-ink-3)" }} />
                )}
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-[11.5px] font-medium">{item.label}</div>
                  <div className="truncate text-[10px]" style={{ color: "var(--rs-ink-3)" }}>
                    {item.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
