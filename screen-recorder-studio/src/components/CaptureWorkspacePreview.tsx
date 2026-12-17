/**
 * @module CaptureWorkspacePreview
 *
 * Pre-flight and active capture stage featuring the 16:9 monitor bezel with live webcam
 * preview/corner bubble, 1-click capture recipes, dynamic RMS microphone meter, interactive
 * Teleprompter overlay, hardware device selectors, Document PiP HUD trigger, Still Screenshot
 * modal, Instant Composite ready banner, and the permanent `<DistriDashBridge />` spotlight.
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
  RotateCcw,
  Sparkles,
  Square,
  Video,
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
import { InspectorCard, SegmentedPill, TactileSwitch } from "./ui/StudioControls";

/** Return handle shape returned by `useRecorderController()`. */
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
    short: "Display",
    desc: "Captures your desktop, editor, browser & apps at up to 60 fps.",
    icon: Monitor,
  },
  {
    id: "window",
    label: "Application Window",
    short: "Window",
    desc: "Records a single application window cleanly with crisp borders.",
    icon: Square,
  },
  {
    id: "tab",
    label: "Browser Tab",
    short: "Tab",
    desc: "Captures one browser tab with clean native system tab audio.",
    icon: Layers,
  },
  {
    id: "still",
    label: "Still Screenshot Grab",
    short: "Snapshot",
    desc: "Grabs a crisp full-res PNG to download or style in Beautifier.",
    icon: ImageIcon,
  },
];

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Record workspace component hosting live capture stage, mic VU meter, camera preview, and hardware controls. */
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
  const isLocked = isLive || isBusy;

  const vuThresholds = [0.08, 0.2, 0.34, 0.5, 0.68, 0.85];

  return (
    <div className="rs-stage-dots flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-5 sm:px-7">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-5">
        {/* Instant Mode Ready Banner */}
        {recorder.instantClip && (
          <div className="rs-tray flex flex-wrap items-center justify-between gap-3 border border-emerald-500/35 px-4 py-3">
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
          <div className="rs-tray flex flex-wrap items-center justify-between gap-4 border border-indigo-400/35 px-4 py-3">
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

        {/* Split Stage: Cinematic Monitor Stage (left) + Structured Hardware Controls (right) */}
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_348px]">
          <div className="flex flex-col items-center gap-4">
            <div className="rs-rec-frame">
              {/* Top-left live recording / source badge */}
              <div className="rs-rec-pill absolute top-4 left-4 z-10">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    recorder.phase === "recording" ? "animate-pulse" : ""
                  }`}
                  style={{
                    background:
                      recorder.phase === "paused"
                        ? "#f59e0b"
                        : isLive
                          ? "#ef4444"
                          : "#10b981",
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

              {/* Top-right capture pipeline pill */}
              <div className="rs-rec-pill absolute top-4 right-4 z-10 text-[11px] text-white/85">
                <Sparkles size={11} className="text-indigo-300" />
                <span>{topology === "studio" ? "Studio Multi-Track • 60 FPS" : "Instant Composite"}</span>
              </div>

              {/* Interactive Teleprompter Overlay */}
              <TeleprompterOverlay
                open={teleprompterOpen}
                onClose={toggleTeleprompter}
                autoScrollActive={recorder.phase === "recording"}
              />

              {/* Center Stage Hero & 1-Click Scenario Chips */}
              <div className="flex max-w-md flex-col items-center px-6 text-center text-white/95">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-white/10 shadow-lg">
                  <ActiveIcon size={24} className="text-indigo-300" />
                </div>
                <div className="mt-3.5 text-base font-bold tracking-tight">
                  {recorder.phase === "recording"
                    ? "Capturing Studio Tracks Locally"
                    : recorder.phase === "paused"
                      ? "Capture Paused"
                      : recorder.phase === "acquiring"
                        ? "Select Window, Tab, or Screen..."
                        : recorder.phase === "finalizing"
                          ? "Flushing OPFS Tracks to Studio..."
                          : activeTarget.label}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-white/65">
                  {isLive
                    ? "Work naturally in any window — video encodes smoothly in real time with automatic Bluetooth audio isolation."
                    : activeTarget.desc}
                </p>

                {!isLive && !isBusy && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                    {TARGETS.map((preset) => {
                      const PIcon = preset.icon;
                      const on = preset.id === sourceTarget;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setSourceTarget(preset.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition"
                          style={{
                            background: on ? "rgba(99, 102, 241, 0.28)" : "rgba(255,255,255,0.06)",
                            borderColor: on ? "rgba(129, 140, 248, 0.6)" : "rgba(255,255,255,0.12)",
                            color: on ? "#ffffff" : "rgba(255,255,255,0.75)",
                          }}
                        >
                          <PIcon size={11.5} />
                          <span>{preset.short}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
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
                            background: active ? "#34d399" : "rgba(52, 211, 153, 0.26)",
                          }}
                        />
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-white/80">
                    {recorder.micLevel > 0.08 ? "Voice Active" : "Mic Ready"}
                  </span>
                </div>
              )}

              {/* Interactive Live Webcam Corner Bubble */}
              {cameraEnabled && (
                <button
                  type="button"
                  onClick={() =>
                    setCameraShape(
                      cameraShape === "circle"
                        ? "squircle"
                        : cameraShape === "squircle"
                          ? "rect"
                          : "circle"
                    )
                  }
                  title="Click to cycle webcam frame shape (Circle / Squircle / Rounded)"
                  className="group absolute right-4 bottom-4 flex h-24 w-24 flex-col items-center justify-center overflow-hidden border-2 border-white/85 bg-zinc-900/90 text-[10px] font-semibold text-white shadow-2xl transition-transform hover:scale-105"
                  style={{
                    borderRadius:
                      cameraShape === "circle"
                        ? "9999px"
                        : cameraShape === "squircle"
                          ? "24px"
                          : "12px",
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
                      <Camera size={17} className="text-indigo-300" />
                      <span className="mt-1 capitalize">{cameraShape}</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Capsule Quick-Dock + Primary Halo Record CTA */}
            <div className="flex flex-wrap items-center justify-center gap-3.5 pt-0.5">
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
                  disabled={isLocked}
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
                  disabled={isLocked}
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
                  disabled={isLocked}
                  className="rs-btn-ghost h-7.5 gap-1 px-2.5 text-xs tabular-nums disabled:opacity-45"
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
                  <button
                    type="button"
                    onClick={() => void recorder.discardRecording()}
                    title="Discard current recording without saving"
                    className="rs-btn-ghost h-11 gap-1.5 rounded-full px-3.5 text-xs hover:text-rose-400"
                  >
                    <RotateCcw size={13.5} />
                    <span>Discard</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  className="rs-big-rec-btn disabled:opacity-60"
                  onClick={() => void recorder.startCapture()}
                >
                  <Video size={16} />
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
              Zero cloud uploads • Import existing videos or polish takes non-destructively in{" "}
              <button
                type="button"
                onClick={() => setWorkspaceTab("studio")}
                className="font-semibold underline underline-offset-2"
                style={{ color: "var(--rs-accent-text)" }}
              >
                Studio Editor
              </button>
            </p>
          </div>

          {/* Right Column: Layered Tactile Trays + DistriDash Spotlight */}
          <div className="flex flex-col gap-3">
            <InspectorCard title="Recording Pipeline">
              <SegmentedPill<CaptureTopology>
                ariaLabel="Recording pipeline mode"
                value={topology}
                onChange={(m) => {
                  if (!isLive && !isBusy) setTopology(m);
                }}
                options={[
                  { id: "studio", label: "Studio Multi-Track" },
                  { id: "instant", label: "Instant Export" },
                ]}
              />
              <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-3)" }}>
                {topology === "studio"
                  ? "Captures separate full-FPS screen & webcam tracks so you can add spring zooms, AI cutout & blur afterward."
                  : "Composites bezels and webcam live on GPU/worker canvas for instant one-click download on stop."}
              </p>
              <div
                className="rounded-lg px-2 py-1.5 text-[10.5px] leading-snug"
                style={{ background: "var(--rs-well)", color: "var(--rs-ink-3)" }}
              >
                OS pointer is recorded in video · Place click waypoints or sync the{" "}
                <strong>Companion Extension</strong> later for cursor-following Auto-Zoom.
              </div>
            </InspectorCard>

            <InspectorCard title="Scene Layout">
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  {
                    id: "screen-only",
                    label: "Screen Only",
                    active: sourceTarget !== "still" && !cameraEnabled,
                    onClick: () => {
                      if (isLocked) return;
                      if (sourceTarget === "still") setSourceTarget("screen");
                      if (cameraEnabled) toggleCamera();
                    },
                  },
                  {
                    id: "screen-cam",
                    label: "Screen + Cam",
                    active: sourceTarget !== "still" && cameraEnabled,
                    onClick: () => {
                      if (isLocked) return;
                      if (sourceTarget === "still") setSourceTarget("screen");
                      if (!cameraEnabled) toggleCamera();
                    },
                  },
                  {
                    id: "still-snap",
                    label: "Snapshot",
                    active: sourceTarget === "still",
                    onClick: () => {
                      if (!isLocked) setSourceTarget("still");
                    },
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isLocked}
                    onClick={opt.onClick}
                    className="rounded-xl py-1.5 px-1 text-[10.5px] font-semibold transition disabled:opacity-45"
                    style={{
                      background: opt.active ? "var(--rs-grad-candy)" : "var(--rs-well)",
                      color: opt.active ? "#ffffff" : "var(--rs-ink-2)",
                      boxShadow: opt.active ? "var(--rs-shadow-candy)" : "var(--rs-shadow-well)",
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </InspectorCard>

            <InspectorCard title="Inputs & Hardware">
              <div className="space-y-2.5">
                <TactileSwitch
                  label="System & Tab Audio"
                  subtitle="Bluetooth sinkId:none safe"
                  checked={systemAudioEnabled}
                  disabled={isLocked}
                  onChange={() => {
                    if (!isLocked) toggleSystemAudio();
                  }}
                />
                <TactileSwitch
                  label="Microphone"
                  checked={micEnabled}
                  onChange={toggleMic}
                />
                {micEnabled && recorder.micError && (
                  <p className="rounded-lg bg-rose-500/12 px-2 py-1 text-[10.5px] text-rose-300">
                    {recorder.micError}
                  </p>
                )}
                {micEnabled && recorder.microphones.length > 0 && (
                  <select
                    aria-label="Select microphone device"
                    value={recorder.selectedMicId}
                    onChange={(e) => recorder.setSelectedMicId(e.target.value)}
                    disabled={isLocked}
                    className="rs-select w-full truncate"
                  >
                    <option value="">System Default Microphone</option>
                    {recorder.microphones.map((m) => (
                      <option key={m.deviceId} value={m.deviceId}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                )}
                <TactileSwitch
                  label="Webcam Bubble"
                  checked={cameraEnabled}
                  disabled={isLocked}
                  onChange={() => {
                    if (!isLocked) toggleCamera();
                  }}
                />
                {cameraEnabled && recorder.cameraError && (
                  <p className="rounded-lg bg-rose-500/12 px-2 py-1 text-[10.5px] text-rose-300">
                    {recorder.cameraError}
                  </p>
                )}
                {cameraEnabled && (
                  <div className="space-y-2 pt-0.5">
                    {recorder.cameras.length > 0 && (
                      <select
                        aria-label="Select camera device"
                        value={recorder.selectedCameraId}
                        onChange={(e) => recorder.setSelectedCameraId(e.target.value)}
                        disabled={isLocked}
                        className="rs-select w-full truncate"
                      >
                        <option value="">Default Camera</option>
                        {recorder.cameras.map((c) => (
                          <option key={c.deviceId} value={c.deviceId}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <SegmentedPill<"circle" | "squircle" | "rect">
                      ariaLabel="Camera bubble shape"
                      value={cameraShape}
                      onChange={setCameraShape}
                      options={[
                        { id: "circle", label: "Circle" },
                        { id: "squircle", label: "Squircle" },
                        { id: "rect", label: "Rounded" },
                      ]}
                    />
                  </div>
                )}
              </div>
            </InspectorCard>

            <InspectorCard
              title="Storage & Desktop App"
              action={
                <button
                  type="button"
                  onClick={() => setPwaModalOpen(true)}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold"
                  style={{ color: "var(--rs-accent-text)" }}
                >
                  <span>{pwa.isStandalone ? "PWA Active" : "PWA Info"}</span>
                  <ChevronRight size={12} />
                </button>
              }
            >
              {supportsSaveFilePicker() ? (
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: "var(--rs-ink-2)" }}>
                    <HardDrive size={13} />
                    <span>Direct SSD Stream</span>
                  </span>
                  {recorder.directSaveName ? (
                    <div className="flex items-center gap-1.5">
                      <span className="max-w-[105px] truncate font-medium text-emerald-400">
                        {recorder.directSaveName}
                      </span>
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={recorder.clearDirectSaveFile}
                        className="rs-rec-toggle h-6.5 px-2 text-[10.5px]"
                      >
                        Clear
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => void recorder.chooseDirectSaveFile()}
                      className="rs-btn-ghost h-7 px-2.5 text-[11px]"
                    >
                      Pick Folder
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-[11px]" style={{ color: "var(--rs-ink-3)" }}>
                  Streaming crash-safely via OPFS &amp; IndexedDB local spool.
                </div>
              )}
            </InspectorCard>

            <DistriDashBridge variant="banner" />
          </div>
        </div>
      </div>
    </div>
  );
}
