/**
 * @module CaptureWorkspacePreview
 *
 * Pre-flight and active capture stage featuring the 16:9 monitor bezel with live webcam
 * preview/corner bubble, dynamic RMS microphone meter, interactive Teleprompter overlay,
 * device/SSD destination controls, Document PiP HUD trigger, Still Screenshot modal
 * (PNG + Clipboard + Screenshot Beautifier handoff), Instant Composite ready banner, and the
 * permanent bottom-right `<DistriDashBridge />` spotlight card.
 */
import { useEffect, useRef } from "react";
import {
  Camera,
  CameraOff,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Mic,
  MicOff,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { formatStopwatch } from "../capture/documentPip";
import { supportsSaveFilePicker } from "../capture/chunkSink";
import type { useRecorderController } from "../capture/useRecorderController";
import type { PwaInstallState } from "../pwa/usePwaInstall";
import {
  useShellStore,
  type CaptureSourceTarget,
  type CaptureTopology,
} from "../state/useShellStore";
import { DistriDashBridge } from "./DistriDashBridge";
import { TeleprompterOverlay } from "./TeleprompterOverlay";

export type RecorderControllerHandle = ReturnType<typeof useRecorderController>;

interface Props {
  pwa: PwaInstallState;
  recorder: RecorderControllerHandle;
}

const TARGETS: readonly {
  id: CaptureSourceTarget;
  label: string;
  short: string;
  desc: string;
  icon: typeof Monitor;
}[] = [
  {
    id: "screen",
    label: "Entire Laptop Screen",
    short: "Full Screen",
    desc: "Captures your entire desktop, VS Code, browser & apps.",
    icon: Monitor,
  },
  {
    id: "window",
    label: "Application Window",
    short: "App Window",
    desc: "Records a single application window cleanly.",
    icon: Square,
  },
  {
    id: "tab",
    label: "Chrome / Browser Tab",
    short: "Browser Tab",
    desc: "Captures one browser tab with native tab audio.",
    icon: Layers,
  },
  {
    id: "still",
    label: "Still Screenshot Grab",
    short: "Screenshot",
    desc: "Grabs a full-res frame for PNG or Screenshot Beautifier.",
    icon: ImageIcon,
  },
];

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function CaptureWorkspacePreview({ pwa, recorder }: Props) {
  const topology = useShellStore((s) => s.captureTopology);
  const setTopology = useShellStore((s) => s.setCaptureTopology);
  const sourceTarget = useShellStore((s) => s.captureSourceTarget);
  const setSourceTarget = useShellStore((s) => s.setCaptureSourceTarget);
  const micEnabled = useShellStore((s) => s.micEnabled);
  const toggleMic = useShellStore((s) => s.toggleMic);
  const systemAudioEnabled = useShellStore((s) => s.systemAudioEnabled);
  const toggleSystemAudio = useShellStore((s) => s.toggleSystemAudio);
  const cameraEnabled = useShellStore((s) => s.cameraEnabled);
  const toggleCamera = useShellStore((s) => s.toggleCamera);
  const cameraShape = useShellStore((s) => s.cameraShape);
  const setCameraShape = useShellStore((s) => s.setCameraShape);
  const countdownDelay = useShellStore((s) => s.countdownDelay);
  const cycleCountdownDelay = useShellStore((s) => s.cycleCountdownDelay);
  const teleprompterOpen = useShellStore((s) => s.teleprompterOpen);
  const toggleTeleprompter = useShellStore((s) => s.toggleTeleprompter);
  const setWorkspaceTab = useShellStore((s) => s.setWorkspaceTab);
  const setPwaModalOpen = useShellStore((s) => s.setPwaModalOpen);

  const camVideoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = camVideoRef.current;
    if (!el) return;
    el.srcObject = recorder.previewCameraStream;
    if (recorder.previewCameraStream) {
      void el.play().catch(() => undefined);
    }
  }, [recorder.previewCameraStream]);

  const activeTarget = TARGETS.find((t) => t.id === sourceTarget) ?? TARGETS[0]!;
  const ActiveIcon = activeTarget.icon;
  const isLive = recorder.phase === "recording" || recorder.phase === "paused";
  const isBusy =
    recorder.phase === "acquiring" ||
    recorder.phase === "countdown" ||
    recorder.phase === "finalizing";

  const vuThresholds = [0.08, 0.2, 0.34, 0.5, 0.68, 0.85];

  return (
    <div className="rs-stage-dots flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-5 sm:px-7">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between gap-5">
        {/* Instant Mode Ready Banner */}
        {recorder.instantClip && (
          <div className="rs-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border-emerald-500/30 px-4 py-3">
            <div className="flex items-center gap-2.5 text-xs">
              <Sparkles size={16} className="text-emerald-400" />
              <div>
                <span className="font-semibold">Instant Composite Ready</span>
                <span className="ml-2 opacity-75">
                  {formatStopwatch(recorder.instantClip.durationMs)} •{" "}
                  {formatBytesCompact(recorder.instantClip.sizeBytes)} • Saved in Local Projects
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={recorder.downloadInstantClip}
                className="rs-btn-primary h-8 gap-1.5 px-3 text-xs"
              >
                <Download size={13} />
                <span>Download Video</span>
              </button>
              <button
                type="button"
                onClick={recorder.editInstantClipInStudio}
                className="rs-btn-ghost h-8 px-3 text-xs"
              >
                Polish in Studio
              </button>
              <button
                type="button"
                onClick={recorder.dismissInstantClip}
                aria-label="Dismiss instant banner"
                className="rs-icon-btn h-7 w-7"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Still Screenshot Grab Modal Card */}
        {recorder.capturedStill && (
          <div className="rs-surface flex flex-wrap items-center justify-between gap-4 rounded-2xl border-indigo-400/35 px-4 py-3">
            <div className="flex items-center gap-3">
              <img
                src={recorder.capturedStill.previewUrl}
                alt="Captured still screenshot"
                className="h-14 w-24 rounded-lg border border-white/15 object-cover"
              />
              <div className="text-xs">
                <div className="font-semibold">
                  Still Screenshot Grabbed ({recorder.capturedStill.width}×
                  {recorder.capturedStill.height})
                </div>
                <div className="mt-0.5 opacity-75">
                  {recorder.capturedStill.clipboardCopied
                    ? "Copied to clipboard — paste with Ctrl+V into Screenshot Beautifier or download PNG."
                    : "Ready to download crisp full-resolution PNG."}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={recorder.downloadCapturedStill}
                className="rs-btn-primary h-8 gap-1.5 px-3 text-xs"
              >
                <Download size={13} />
                <span>Download PNG</span>
              </button>
              <button
                type="button"
                onClick={() => void recorder.sendStillToBeautifier()}
                className="rs-btn-ghost h-8 gap-1.5 px-3 text-xs"
              >
                <span>Open Screenshot Beautifier</span>
                <ExternalLink size={12} />
              </button>
              <button
                type="button"
                onClick={recorder.dismissCapturedStill}
                aria-label="Dismiss screenshot preview"
                className="rs-icon-btn h-7 w-7"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Split Stage: Bezel Preview (left) + Structured Row Settings Panel (right) */}
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
          {/* Left Column: Bezel Preview + Quick Capsule Dock + Primary Record CTA */}
          <div className="flex flex-col items-center gap-4">
            <div className="rs-rec-frame">
              {/* Top-left frosted target / live status badge */}
              <div className="rs-rec-pill absolute top-4 left-4 z-10">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    recorder.phase === "recording" ? "animate-pulse" : ""
                  }`}
                  style={{
                    background:
                      recorder.phase === "paused"
                        ? "#f59e0b"
                        : "var(--rs-danger)",
                  }}
                  aria-hidden="true"
                />
                {isLive ? (
                  <span className="font-semibold tabular-nums">
                    {recorder.phase === "paused" ? "PAUSED" : "REC"}{" "}
                    {formatStopwatch(recorder.elapsedMs)}
                    {recorder.recordedBytes > 0
                      ? ` • ${formatBytesCompact(recorder.recordedBytes)}`
                      : ""}
                  </span>
                ) : (
                  <span>{activeTarget.label}</span>
                )}
              </div>

              {/* Top-right capture mode indicator */}
              <div className="rs-rec-pill absolute top-4 right-4 z-10 text-[11px] text-white/80">
                <span>{topology === "studio" ? "Studio Multi-Track" : "Instant Composite"}</span>
              </div>

              {/* Interactive Teleprompter Overlay */}
              <TeleprompterOverlay
                open={teleprompterOpen}
                onClose={toggleTeleprompter}
                autoScrollActive={recorder.phase === "recording"}
              />

              {/* Center Stage Status */}
              <div className="flex max-w-sm flex-col items-center px-6 text-center text-white/90">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/15 bg-white/10">
                  <ActiveIcon size={22} className="text-indigo-300" />
                </div>
                <div className="mt-3 text-sm font-semibold">
                  {recorder.phase === "recording"
                    ? "Recording in Progress"
                    : recorder.phase === "paused"
                      ? "Recording Paused"
                      : recorder.phase === "acquiring"
                        ? "Choose Window or Screen in Picker..."
                        : recorder.phase === "finalizing"
                          ? "Flushing OPFS / Disk Project..."
                          : activeTarget.label}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-white/65">
                  {isLive
                    ? "Switch to any app or window — your chunks stream safely to local disk with automatic Bluetooth audio isolation."
                    : topology === "studio"
                      ? `${activeTarget.desc} Zooms, rounded corners, AI cutout & captions edit cleanly afterward in Studio.`
                      : `${activeTarget.desc} Composites live on OffscreenCanvas so you can download immediately on stop.`}
                </p>
              </div>

              {/* Bottom-left frosted Live RMS Mic VU Meter pill */}
              {micEnabled && (
                <div className="rs-rec-pill absolute bottom-4 left-4 z-10">
                  <Mic size={13} className="text-emerald-400" />
                  <div className="flex items-end gap-0.5" aria-hidden="true">
                    {vuThresholds.map((threshold, i) => {
                      const active = recorder.micLevel >= threshold;
                      return (
                        <span
                          key={i}
                          className="w-1 rounded-full transition-all duration-75"
                          style={{
                            height: `${6 + i * 2}px`,
                            background: active ? "#34d399" : "rgba(52, 211, 153, 0.28)",
                          }}
                        />
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-white/75">
                    {recorder.micLevel > 0.08 ? "Receiving Audio" : "Mic Ready"}
                  </span>
                </div>
              )}

              {/* Live Webcam Corner Bubble (renders live <video> when stream is active) */}
              {cameraEnabled && (
                <div
                  className="absolute right-4 bottom-4 flex h-20 w-20 flex-col items-center justify-center overflow-hidden border-2 border-white/85 bg-zinc-900/90 text-[10px] font-semibold text-white shadow-2xl"
                  style={{
                    borderRadius:
                      cameraShape === "circle"
                        ? "9999px"
                        : cameraShape === "squircle"
                          ? "22px"
                          : "10px",
                  }}
                >
                  {recorder.previewCameraStream ? (
                    <video
                      ref={camVideoRef}
                      muted
                      playsInline
                      className="h-full w-full -scale-x-100 object-cover"
                    />
                  ) : (
                    <>
                      <Camera size={16} className="text-indigo-300" />
                      <span className="mt-0.5 capitalize">{cameraShape}</span>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Capsule Quick-Dock + Primary Record / Active Controls */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <div className="rs-launch-bar" role="group" aria-label="Quick capture controls">
                <button
                  type="button"
                  onClick={toggleMic}
                  className="rs-icon-btn"
                  aria-pressed={micEnabled}
                  title={micEnabled ? "Microphone On" : "Microphone Off"}
                >
                  {micEnabled ? <Mic size={16} /> : <MicOff size={16} />}
                </button>
                <button
                  type="button"
                  onClick={toggleSystemAudio}
                  disabled={isLive}
                  className="rs-icon-btn disabled:opacity-45"
                  aria-pressed={systemAudioEnabled}
                  title={
                    systemAudioEnabled
                      ? "System Audio On (Bluetooth sinkId:none safe)"
                      : "System Audio Off"
                  }
                >
                  {systemAudioEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
                <button
                  type="button"
                  onClick={toggleCamera}
                  disabled={isLive}
                  className="rs-icon-btn disabled:opacity-45"
                  aria-pressed={cameraEnabled}
                  title={cameraEnabled ? "Webcam On" : "Webcam Off"}
                >
                  {cameraEnabled ? <Camera size={16} /> : <CameraOff size={16} />}
                </button>
                <span className="rs-launch-divider" aria-hidden="true" />
                <button
                  type="button"
                  onClick={cycleCountdownDelay}
                  disabled={isLive}
                  className="rs-btn-ghost h-7.5 gap-1 px-2 text-xs tabular-nums disabled:opacity-45"
                  title="Pre-roll countdown delay"
                >
                  <Clock size={13} />
                  <span>{countdownDelay}s</span>
                </button>
                <button
                  type="button"
                  onClick={toggleTeleprompter}
                  className="rs-icon-btn"
                  aria-pressed={teleprompterOpen}
                  title="Toggle Teleprompter"
                >
                  <FileText size={15} />
                </button>
              </div>

              {isLive ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={recorder.togglePause}
                    className="rs-btn-ghost h-11 gap-1.5 rounded-full px-4 text-xs font-semibold"
                  >
                    {recorder.phase === "paused" ? <Play size={14} /> : <Pause size={14} />}
                    <span>{recorder.phase === "paused" ? "Resume" : "Pause"}</span>
                  </button>
                  {recorder.supportsPip && (
                    <button
                      type="button"
                      onClick={() => void recorder.launchFloatingPip()}
                      className="rs-btn-ghost h-11 gap-1.5 rounded-full px-3.5 text-xs"
                      title="Open Always-on-Top Floating HUD"
                    >
                      <PictureInPicture2 size={14} />
                      <span>Floating HUD</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={recorder.stopRecording}
                    className="rs-big-rec-btn"
                  >
                    <Square size={12} className="fill-white" />
                    <span>Stop &amp; Save</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  className="rs-big-rec-btn disabled:opacity-60"
                  onClick={() => void recorder.startCapture()}
                >
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-white" aria-hidden="true" />
                  <span>
                    {recorder.phase === "acquiring"
                      ? "Selecting Source..."
                      : recorder.phase === "countdown"
                        ? "Starting..."
                        : recorder.phase === "finalizing"
                          ? "Saving Project..."
                          : sourceTarget === "still"
                            ? "Grab Still Screenshot"
                            : "Start Recording"}
                  </span>
                </button>
              )}
            </div>

            <p className="text-center text-xs" style={{ color: "var(--rs-ink-3)" }}>
              All recording &amp; editing stays 100% on your machine • Add spring zooms non-destructively in{" "}
              <button
                type="button"
                onClick={() => setWorkspaceTab("studio")}
                className="font-medium underline"
                style={{ color: "var(--rs-accent-text)" }}
              >
                Studio Editor
              </button>
            </p>
          </div>

          {/* Right Column: Structured Row Settings + Bottom-Right DistriDash Card */}
          <div className="flex flex-col gap-4">
            <div className="rs-panel rs-squircle overflow-hidden rounded-2xl">
              {/* Target Row */}
              <div className="rs-rec-row">
                <div className="flex items-center gap-2 text-xs font-medium" style={{ color: "var(--rs-ink-2)" }}>
                  <Monitor size={15} />
                  <span>Source</span>
                </div>
                <div className="flex gap-1">
                  {TARGETS.map((src) => {
                    const Icon = src.icon;
                    const active = src.id === sourceTarget;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        disabled={isLive || isBusy}
                        onClick={() => setSourceTarget(src.id)}
                        title={src.label}
                        className="rounded-lg p-1.5 transition disabled:opacity-45"
                        style={{
                          background: active ? "var(--rs-accent-soft)" : "var(--rs-surface)",
                          color: active ? "var(--rs-accent-text)" : "var(--rs-ink-3)",
                          border: `1px solid ${active ? "var(--rs-accent-border)" : "var(--rs-border)"}`,
                        }}
                      >
                        <Icon size={14} />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mode Row (Studio vs Instant) */}
              <div className="rs-rec-row">
                <div className="flex items-center gap-2 text-xs font-medium" style={{ color: "var(--rs-ink-2)" }}>
                  <Layers size={15} />
                  <span>Pipeline</span>
                </div>
                <div className="rs-well flex rounded-lg p-0.5">
                  {(
                    [
                      { id: "studio", label: "Studio" },
                      { id: "instant", label: "Instant" },
                    ] as { id: CaptureTopology; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={isLive || isBusy}
                      onClick={() => setTopology(m.id)}
                      className="rounded-md px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-45"
                      style={{
                        background: topology === m.id ? "var(--rs-surface)" : "transparent",
                        color: topology === m.id ? "var(--rs-ink)" : "var(--rs-ink-3)",
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* System Audio Row */}
              <div className="rs-rec-row">
                <div className="flex items-center gap-2 text-xs font-medium" style={{ color: "var(--rs-ink-2)" }}>
                  {systemAudioEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                  <span>System audio</span>
                </div>
                <button
                  type="button"
                  disabled={isLive}
                  className="rs-rec-toggle disabled:opacity-45"
                  aria-pressed={systemAudioEnabled}
                  onClick={toggleSystemAudio}
                >
                  {systemAudioEnabled ? "On" : "Off"}
                </button>
              </div>

              {/* Microphone Row + Device Dropdown */}
              <div className="rs-rec-row">
                <div className="flex items-center gap-2 text-xs font-medium" style={{ color: "var(--rs-ink-2)" }}>
                  {micEnabled ? <Mic size={15} /> : <MicOff size={15} />}
                  <span>Microphone</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {micEnabled && recorder.microphones.length > 0 && (
                    <select
                      aria-label="Select microphone device"
                      value={recorder.selectedMicId}
                      onChange={(e) => recorder.setSelectedMicId(e.target.value)}
                      disabled={isLive}
                      className="max-w-[130px] truncate rounded-md border border-white/10 bg-transparent px-1.5 py-1 text-[11px]"
                      style={{ color: "var(--rs-ink-2)" }}
                    >
                      <option value="">Default Mic</option>
                      {recorder.microphones.map((m) => (
                        <option key={m.deviceId} value={m.deviceId}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    className="rs-rec-toggle"
                    aria-pressed={micEnabled}
                    onClick={toggleMic}
                  >
                    {micEnabled ? "On" : "Off"}
                  </button>
                </div>
              </div>

              {/* Webcam Row + Device & Shape Controls */}
              <div className="rs-rec-row">
                <div className="flex items-center gap-2 text-xs font-medium" style={{ color: "var(--rs-ink-2)" }}>
                  {cameraEnabled ? <Camera size={15} /> : <CameraOff size={15} />}
                  <span>Camera</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {cameraEnabled && recorder.cameras.length > 0 && (
                    <select
                      aria-label="Select camera device"
                      value={recorder.selectedCameraId}
                      onChange={(e) => recorder.setSelectedCameraId(e.target.value)}
                      disabled={isLive}
                      className="max-w-[100px] truncate rounded-md border border-white/10 bg-transparent px-1.5 py-1 text-[11px]"
                      style={{ color: "var(--rs-ink-2)" }}
                    >
                      <option value="">Default</option>
                      {recorder.cameras.map((c) => (
                        <option key={c.deviceId} value={c.deviceId}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {cameraEnabled && (
                    <button
                      type="button"
                      className="rs-rec-toggle capitalize"
                      onClick={() =>
                        setCameraShape(
                          cameraShape === "circle"
                            ? "squircle"
                            : cameraShape === "squircle"
                              ? "rect"
                              : "circle"
                        )
                      }
                    >
                      {cameraShape}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isLive}
                    className="rs-rec-toggle disabled:opacity-45"
                    aria-pressed={cameraEnabled}
                    onClick={toggleCamera}
                  >
                    {cameraEnabled ? "On" : "Off"}
                  </button>
                </div>
              </div>

              {/* Optional Direct SSD Save Row (Chromium showSaveFilePicker) */}
              {supportsSaveFilePicker() && (
                <div className="rs-rec-row">
                  <div className="flex items-center gap-2 text-xs font-medium" style={{ color: "var(--rs-ink-2)" }}>
                    <HardDrive size={15} />
                    <span>Direct SSD file</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {recorder.directSaveName ? (
                      <>
                        <span className="max-w-[120px] truncate text-[11px] font-medium text-emerald-400">
                          {recorder.directSaveName}
                        </span>
                        <button
                          type="button"
                          disabled={isLive}
                          onClick={recorder.clearDirectSaveFile}
                          className="rs-rec-toggle disabled:opacity-45"
                        >
                          Clear
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isLive}
                        onClick={() => void recorder.chooseDirectSaveFile()}
                        className="rs-rec-toggle disabled:opacity-45"
                      >
                        Choose Folder
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* PiP / Engine Info Footer Row */}
              <div className="rs-rec-row">
                <div className="flex items-center gap-2 text-xs font-medium" style={{ color: "var(--rs-ink-2)" }}>
                  <PictureInPicture2 size={15} />
                  <span>Runtime</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPwaModalOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold"
                  style={{ color: "var(--rs-accent-text)" }}
                >
                  <span>{pwa.isStandalone ? "PWA Desktop App" : "Browser Tab (PWA Info)"}</span>
                  <ChevronRight size={13} />
                </button>
              </div>
            </div>

            {/* Permanent Bottom-Right DistriDash Banner */}
            <DistriDashBridge variant="banner" />
          </div>
        </div>
      </div>
    </div>
  );
}
