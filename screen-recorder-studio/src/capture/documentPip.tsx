/**
 * @module capture/documentPip
 *
 * Always-on-top Document Picture-in-Picture HUD helper, stylesheet cloner, and floating
 * control strip React view. Renders cleanly inside `pipWindow.document.body` on Chromium so
 * Pause, Stop, Mic mute, and Camera shape controls stay reachable while demoing other apps.
 */
import type { CompositorCameraShape } from "./instantCompositor";

/** DOM interface subset for `window.documentPictureInPicture`. */
export interface DocumentPictureInPictureApi {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
  readonly window?: Window | null;
}

/** Returns true when Chromium's Document Picture-in-Picture API is available. */
export function supportsDocumentPip(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi };
  return typeof w.documentPictureInPicture?.requestWindow === "function";
}

/**
 * Copies loaded stylesheets and `data-theme` attribute from the main studio document into a
 * Document Picture-in-Picture window so CSS variables and utility rules render identically.
 */
export function cloneStylesIntoPipWindow(pipWindow: Window, sourceDocument: Document = document): void {
  const theme = sourceDocument.documentElement.getAttribute("data-theme") || "dark";
  pipWindow.document.documentElement.setAttribute("data-theme", theme);
  pipWindow.document.body.style.margin = "0";
  pipWindow.document.body.style.background = "var(--rs-bg, #09090b)";
  pipWindow.document.body.style.color = "var(--rs-ink, #f4f4f5)";
  pipWindow.document.body.style.overflow = "hidden";

  const cssBlocks: string[] = [];
  for (const sheet of Array.from(sourceDocument.styleSheets)) {
    try {
      const rules = [...sheet.cssRules].map((rule) => rule.cssText).join("\n");
      if (rules) cssBlocks.push(rules);
    } catch {
      if (sheet.href) {
        const link = pipWindow.document.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        pipWindow.document.head.appendChild(link);
      }
    }
  }

  if (cssBlocks.length > 0) {
    const style = pipWindow.document.createElement("style");
    style.textContent = cssBlocks.join("\n");
    pipWindow.document.head.appendChild(style);
  }
}

/** Opens a Document PiP floating window, clones theme/styles, and notifies `onClose` on pagehide. */
export async function openDocumentPipWindow(options?: {
  width?: number;
  height?: number;
  title?: string;
  onClose?: () => void;
}): Promise<Window | null> {
  if (!supportsDocumentPip()) return null;
  const w = window as unknown as { documentPictureInPicture: DocumentPictureInPictureApi };
  const pipWindow = await w.documentPictureInPicture.requestWindow({
    width: options?.width ?? 336,
    height: options?.height ?? 144,
  });
  pipWindow.document.title = options?.title ?? "DistriDash Recorder HUD";
  cloneStylesIntoPipWindow(pipWindow, document);
  pipWindow.addEventListener("pagehide", () => {
    options?.onClose?.();
  });
  return pipWindow;
}

/** Props controlling the always-on-top Picture-in-Picture HUD strip. */
export interface PipHudProps {
  elapsedMs: number;
  paused: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  cameraShape: CompositorCameraShape;
  topologyLabel: string;
  onTogglePause: () => void;
  onStop: () => void;
  onToggleMic: () => void;
  onCycleCameraShape: () => void;
}

/** Formats recording elapsed milliseconds into `MM:SS` or `H:MM:SS` HUD strings. */
export function formatStopwatch(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Compact inline React view rendered directly inside the floating Document PiP portal window. */
export function PipHudOverlayView({
  elapsedMs,
  paused,
  micEnabled,
  cameraEnabled,
  cameraShape,
  topologyLabel,
  onTogglePause,
  onStop,
  onToggleMic,
  onCycleCameraShape,
}: PipHudProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        height: "100vh",
        boxSizing: "border-box",
        padding: "12px 14px",
        fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
        background: "var(--rs-surface, #141418)",
        color: "var(--rs-ink, #f4f4f5)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "9999px",
              background: paused ? "#f59e0b" : "#ef4444",
              boxShadow: paused ? "none" : "0 0 8px #ef4444",
            }}
          />
          <span style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
            {formatStopwatch(elapsedMs)}
          </span>
        </div>
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            padding: "2px 8px",
            borderRadius: 9999,
            background: "rgba(99, 102, 241, 0.16)",
            color: "#a5b4fc",
          }}
        >
          {paused ? "Paused" : topologyLabel}
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={onStop}
          style={{
            flex: 1,
            minWidth: 108,
            height: 36,
            borderRadius: 10,
            border: 0,
            background: "#ef4444",
            color: "#fff",
            fontSize: 12.5,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Stop &amp; Edit
        </button>
        <button
          type="button"
          onClick={onTogglePause}
          style={{
            height: 36,
            padding: "0 12px",
            borderRadius: 10,
            border: "1px solid rgba(255,255,255,0.14)",
            background: "rgba(255,255,255,0.08)",
            color: "inherit",
            fontSize: 12,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          {paused ? "Resume" : "Pause"}
        </button>
        <button
          type="button"
          onClick={onToggleMic}
          style={{
            height: 36,
            padding: "0 10px",
            borderRadius: 10,
            border: "1px solid rgba(255,255,255,0.14)",
            background: micEnabled ? "rgba(16,185,129,0.18)" : "rgba(255,255,255,0.06)",
            color: "inherit",
            fontSize: 11.5,
            cursor: "pointer",
          }}
        >
          {micEnabled ? "Mic On" : "Mic Muted"}
        </button>
        {cameraEnabled && (
          <button
            type="button"
            onClick={onCycleCameraShape}
            style={{
              height: 36,
              padding: "0 10px",
              borderRadius: 10,
              border: "1px solid rgba(255,255,255,0.14)",
              background: "rgba(255,255,255,0.08)",
              color: "inherit",
              fontSize: 11.5,
              textTransform: "capitalize",
              cursor: "pointer",
            }}
          >
            {cameraShape}
          </button>
        )}
      </div>
    </div>
  );
}
