/**
 * @module StudioWorkspacePreview
 *
 * Non-linear video studio workspace wired directly to Step 2's 3,000-entry Undo/Redo store
 * (`useProjectStore`), external MP4/WebM OPFS file import, aspect framing, zoom/mask pills,
 * and permanent DistriDash attribution footer.
 */
import {
  AudioLines,
  Camera,
  Captions,
  ChevronDown,
  ChevronUp,
  Download,
  EyeOff,
  FolderOpen,
  Frame,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  Scissors,
  Settings,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
  ZoomIn,
} from "lucide-react";
import { useRef, useState } from "react";
import { useShellStore, type EditorInspectorSection } from "../state/useShellStore";
import { importExternalVideoFileToOpfsAsset, saveProjectToStorage } from "../storage/projectPersistence";
import { useProjectStore } from "../store/useProjectStore";
import { DistriDashBridge } from "./DistriDashBridge";

const RAIL_SECTIONS: readonly {
  id: EditorInspectorSection;
  label: string;
  icon: typeof Frame;
}[] = [
  { id: "scene", label: "Scene", icon: Frame },
  { id: "zoom", label: "Zoom", icon: ZoomIn },
  { id: "cursor", label: "Cursor", icon: MousePointerClick },
  { id: "webcam", label: "Webcam", icon: Camera },
  { id: "masks", label: "Masks", icon: EyeOff },
  { id: "captions", label: "Captions", icon: Captions },
  { id: "audio", label: "Audio", icon: AudioLines },
];

export function StudioWorkspacePreview() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const project = useProjectStore((s) => s.project);
  const selectedZoomId = useProjectStore((s) => s.selectedZoomId);
  const selectedMaskId = useProjectStore((s) => s.selectedMaskId);
  const setProjectAspectRatio = useProjectStore((s) => s.setAspectRatio);
  const addMediaAsset = useProjectStore((s) => s.addMediaAsset);
  const addZoomRegion = useProjectStore((s) => s.addZoomRegion);
  const deleteZoomRegion = useProjectStore((s) => s.deleteZoomRegion);
  const addMaskRegion = useProjectStore((s) => s.addMaskRegion);
  const splitClipAt = useProjectStore((s) => s.splitClipAt);
  const markSaved = useProjectStore((s) => s.markSaved);

  const inspectorSection = useShellStore((s) => s.inspectorSection);
  const setInspectorSection = useShellStore((s) => s.setInspectorSection);
  const advancedSections = useShellStore((s) => s.advancedSections);
  const toggleAdvancedSection = useShellStore((s) => s.toggleAdvancedSection);
  const timelineExpanded = useShellStore((s) => s.timelineExpanded);
  const toggleTimelineExpanded = useShellStore((s) => s.toggleTimelineExpanded);
  const timelineZoomLevel = useShellStore((s) => s.timelineZoomLevel);
  const setTimelineZoomLevel = useShellStore((s) => s.setTimelineZoomLevel);
  const setPwaModalOpen = useShellStore((s) => s.setPwaModalOpen);
  const pushToast = useShellStore((s) => s.pushToast);

  const [demoPlaying, setDemoPlaying] = useState(false);

  const aspectRatio = project.timeline.appearance.aspectRatio;
  const clips = project.timeline.clipRegions;
  const zooms = project.timeline.zoomRegions;
  const masks = project.timeline.maskRegions;
  const totalDurationMs =
    clips.length > 0 ? clips.reduce((max, c) => Math.max(max, c.endMs), 0) : 18_000;

  const advanced = Boolean(advancedSections[inspectorSection]);
  const activeMeta = RAIL_SECTIONS.find((s) => s.id === inspectorSection) ?? RAIL_SECTIONS[0]!;
  const ratioNumber =
    aspectRatio === "16:9"
      ? 16 / 9
      : aspectRatio === "9:16"
        ? 9 / 16
        : aspectRatio === "1:1"
          ? 1
          : aspectRatio === "21:9"
            ? 21 / 9
            : 4 / 5;

  const formatMmSs = (ms: number) => {
    const secs = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { asset } = await importExternalVideoFileToOpfsAsset(file);
      addMediaAsset(asset, { appendClip: true });
      const saved = await saveProjectToStorage(useProjectStore.getState().project);
      markSaved(saved.updatedAt);
      pushToast(`Imported "${file.name}" via OPFS chunk stream.`, "success");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to import video file.",
        "warning"
      );
    }
  };

  return (
    <div className="rs-stage-radial flex min-h-0 flex-1 flex-col overflow-hidden">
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

      <div className="flex min-h-0 flex-1 gap-2.5 px-2.5 pt-3 sm:px-4">
        {/* Left Vertical Tool Rail */}
        <nav aria-label="Editor tools" className="rs-facet-rail self-start">
          {RAIL_SECTIONS.map((item) => {
            const Icon = item.icon;
            const on = inspectorSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={on}
                onClick={() => setInspectorSection(item.id)}
                title={item.label}
                aria-label={item.label}
              >
                <Icon size={17} />
              </button>
            );
          })}
          <span className="my-1 h-px w-6" style={{ background: "var(--rs-border)" }} />
          <button
            type="button"
            title="Presets (Step 5)"
            aria-label="Presets"
            onClick={() => pushToast("Style Presets unlock alongside Step 5 compositor.", "info")}
          >
            <SlidersHorizontal size={16} />
          </button>
          <button
            type="button"
            title="PWA & Engine Capabilities"
            aria-label="PWA & Engine Capabilities"
            onClick={() => setPwaModalOpen(true)}
          >
            <Settings size={16} />
          </button>
        </nav>

        {/* Docked Rounded Inspector Card + Permanent DistriDash Rail Card */}
        <aside className="rs-panel rs-squircle hidden w-[296px] shrink-0 flex-col overflow-hidden rounded-2xl md:flex xl:w-[316px]">
          <header
            className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b px-4 py-2.5"
            style={{ borderColor: "var(--rs-border-soft)" }}
          >
            <h2 className="text-[13px] font-semibold">{activeMeta.label}</h2>
            <button
              type="button"
              role="switch"
              aria-checked={advanced}
              onClick={() => toggleAdvancedSection(inspectorSection)}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition"
              style={{
                background: advanced ? "var(--rs-accent-soft)" : "var(--rs-surface)",
                color: advanced ? "var(--rs-accent-text)" : "var(--rs-ink-3)",
                border: `1px solid ${advanced ? "var(--rs-accent-border)" : "var(--rs-border)"}`,
              }}
            >
              <span>Advanced</span>
              <span
                className="inline-block h-1.5 w-1.5 rounded-full"
                style={{ background: advanced ? "var(--rs-accent)" : "var(--rs-ink-3)" }}
              />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
            {inspectorSection === "scene" && (
              <>
                <div className="rs-well rounded-xl p-3">
                  <div className="font-semibold">Frame &amp; Aspect Ratio</div>
                  <div className="mt-2 grid grid-cols-4 gap-1.5">
                    {(["16:9", "9:16", "1:1", "4:5"] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setProjectAspectRatio(r)}
                        className="rounded-lg py-1.5 text-[11px] font-semibold transition"
                        style={{
                          background: aspectRatio === r ? "var(--rs-accent)" : "var(--rs-surface)",
                          color: aspectRatio === r ? "#ffffff" : "var(--rs-ink-2)",
                          border: "1px solid var(--rs-border)",
                        }}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rs-well rounded-xl p-3 space-y-1.5">
                  <div className="font-semibold">Stage &amp; Shader Pipeline</div>
                  <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
                    Step 5 mounts our WebGPU WGSL + PixiJS v8 compositor: squircle L⁴ corners,
                    curated mesh gradients, shrink-ring anti-shimmer, Lanczos-3 + RCAS Retina
                    sharpen, and 3D tilt.
                  </p>
                </div>
                {advanced && (
                  <div className="rs-well rounded-xl p-3 text-[11px]" style={{ color: "var(--rs-ink-2)" }}>
                    Advanced: Dual backend (WebGPU primary / PixiJS WebGL2 fallback) and custom
                    padding bounds wire cleanly in Step 5.
                  </div>
                )}
              </>
            )}

            {inspectorSection === "zoom" && (
              <div className="space-y-2.5">
                <div className="rs-well rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Editing-Time Spring Zooms</span>
                    <button
                      type="button"
                      className="rs-btn-ghost py-1 text-[11px]"
                      onClick={() =>
                        addZoomRegion({
                          startMs: Math.min(totalDurationMs - 1000, zooms.length * 2600 + 800),
                          endMs: Math.min(totalDurationMs, zooms.length * 2600 + 2800),
                          depth: 1.8,
                        })
                      }
                    >
                      + Add Zoom
                    </button>
                  </div>
                  <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
                    Backed live by our 3,000-entry Undo/Redo stack (`Ctrl/Cmd+Z`). Closed-form
                    spring LUT and canvas target-click attach in Step 4.
                  </p>
                  {zooms.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {zooms.map((z) => (
                        <div
                          key={z.id}
                          className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px]"
                          style={{
                            background: "var(--rs-surface)",
                            border: `1px solid ${
                              selectedZoomId === z.id ? "var(--rs-accent)" : "var(--rs-border)"
                            }`,
                          }}
                        >
                          <span>
                            {z.depth}x • {formatMmSs(z.startMs)}–{formatMmSs(z.endMs)}
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteZoomRegion(z.id)}
                            title="Delete zoom"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {inspectorSection === "cursor" && (
              <div className="rs-well rounded-xl p-3 space-y-1.5">
                <div className="font-semibold">Cursor Physics &amp; Key Sounds</div>
                <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
                  1024 px vector cursor upscaling, direct/trailing springs, velocity sway, click
                  ripples, and optional mechanical key/click audio (±1.5% pitch jitter) (Steps
                  4–5).
                </p>
              </div>
            )}

            {inspectorSection === "webcam" && (
              <div className="rs-well rounded-xl p-3 space-y-1.5">
                <div className="font-semibold">AI Cutout &amp; Guided Bokeh</div>
                <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
                  Opt-in in-browser Selfie Segmentation + color-guided WGSL hairline edge smoothing
                  with zero green screen required (Step 6).
                </p>
              </div>
            )}

            {inspectorSection === "masks" && (
              <div className="rs-well rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Privacy Masks</span>
                  <button
                    type="button"
                    className="rs-btn-ghost py-1 text-[11px]"
                    onClick={() => addMaskRegion({ mode: "blur" })}
                  >
                    + Add Mask
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
                  Pixelate, Blur, Solid, and Spotlight regions with 4-corner perspective handles
                  ({masks.length} configured).
                </p>
              </div>
            )}

            {inspectorSection === "captions" && (
              <div className="rs-well rounded-xl p-3 space-y-1.5">
                <div className="font-semibold">Moonshine / Whisper Auto-Captions</div>
                <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
                  Lazy-cached browser speech-to-text with word-level cut editing, SRT/VTT export,
                  and burned captions (Step 8).
                </p>
              </div>
            )}

            {inspectorSection === "audio" && (
              <div className="rs-well rounded-xl p-3 space-y-1.5">
                <div className="font-semibold">RNNoise, -16 LUFS &amp; Pocket TTS</div>
                <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
                  Pitch-preserving Chromium speed audio sync, RNNoise voice cleanup, music ducking,
                  and Kyutai Pocket TTS 100M CPU voiceover (Step 8).
                </p>
              </div>
            )}

            <button
              type="button"
              className="rs-btn-primary mt-1 w-full"
              onClick={() =>
                pushToast(
                  "Hardware WebCodecs MP4, WebM, WASM GIF, and Raw Stems ZIP unlock in Step 9.",
                  "info"
                )
              }
            >
              <Download size={14} />
              <span>Export MP4 / GIF (Step 9)</span>
            </button>
          </div>

          <DistriDashBridge variant="rail" />
        </aside>

        {/* Center Preview Viewport */}
        <div className="rs-panel rs-squircle flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl">
          <div
            className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-4 text-xs"
            style={{ borderColor: "var(--rs-border-soft)" }}
          >
            <div className="flex items-center gap-2">
              <span className="font-semibold">Stage Canvas</span>
              <span
                className="rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums"
                style={{
                  background: "var(--rs-surface)",
                  color: "var(--rs-ink-2)",
                  border: "1px solid var(--rs-border)",
                }}
              >
                {aspectRatio}
              </span>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rs-btn-ghost py-1 text-[11px]"
            >
              <FolderOpen size={12.5} />
              <span>Import Clip (OPFS)</span>
            </button>
          </div>

          <div
            className="relative flex min-h-0 flex-1 items-center justify-center p-4"
            style={{ containerType: "size" }}
          >
            <div
              className="relative flex items-center justify-center overflow-hidden rounded-2xl p-6 shadow-2xl transition-all"
              style={{
                width: `min(100cqw, calc(100cqh * ${ratioNumber}))`,
                height: `min(100cqh, calc(100cqw / ${ratioNumber}))`,
                aspectRatio: ratioNumber,
                background: project.timeline.appearance.backgroundValue,
                boxShadow: "0 24px 60px -16px rgba(0, 0, 0, 0.55)",
              }}
            >
              <div className="flex max-w-md flex-col items-center rounded-2xl border border-white/25 bg-black/50 p-5 text-center text-white backdrop-blur-md">
                <Sparkles size={20} className="text-indigo-300" />
                <div className="mt-2 text-sm font-semibold">
                  {clips.length > 0
                    ? `${clips.length} Clip${clips.length > 1 ? "s" : ""} Loaded (${formatMmSs(totalDurationMs)})`
                    : `Studio Preview (${aspectRatio})`}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-white/75">
                  {clips.length > 0
                    ? `${zooms.length} zoom segment(s), ${masks.length} mask(s). Interactive playback canvas attaches in Steps 4–5.`
                    : "Import an MP4/WebM clip into OPFS or record a screen take in Step 3."}
                </p>
              </div>
            </div>
          </div>

          {/* 3-Column Transport Bar */}
          <div
            className="grid min-h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t px-4"
            style={{ borderColor: "var(--rs-border-soft)" }}
          >
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                className="rs-btn-ghost h-7.5 px-2.5 text-xs"
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus size={13} />
                <span className="hidden sm:inline">Add Clip</span>
              </button>
              <button
                type="button"
                className="rs-icon-btn"
                title="Add Zoom Segment"
                onClick={() => {
                  addZoomRegion();
                  setInspectorSection("zoom");
                }}
              >
                <ZoomIn size={15} />
              </button>
              <button
                type="button"
                className="rs-icon-btn"
                title="Split Clip at Midpoint"
                onClick={() => {
                  const didSplit = splitClipAt(Math.round(totalDurationMs / 2));
                  pushToast(
                    didSplit
                      ? "Split clip into two contiguous segments (Ctrl/Cmd+Z to undo)."
                      : "Import or record a clip first to test razor split.",
                    didSplit ? "success" : "info"
                  );
                }}
              >
                <Scissors size={15} />
              </button>
              <button
                type="button"
                className="rs-icon-btn"
                title="Auto-Suggest Zooms (Step 4)"
                onClick={() => setInspectorSection("zoom")}
              >
                <Wand2 size={15} />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium tabular-nums" style={{ color: "var(--rs-ink-2)" }}>
                00:00
              </span>
              <button type="button" className="rs-icon-btn" title="Skip Back">
                <SkipBack size={13.5} />
              </button>
              <button
                type="button"
                onClick={() => setDemoPlaying((p) => !p)}
                className="flex h-8 w-8 items-center justify-center rounded-full shadow-sm transition"
                style={{ background: "var(--rs-ink)", color: "var(--rs-bg)" }}
                title={demoPlaying ? "Pause Preview" : "Play Preview"}
              >
                {demoPlaying ? <Pause size={13} /> : <Play size={13} />}
              </button>
              <button type="button" className="rs-icon-btn" title="Skip Forward">
                <SkipForward size={13.5} />
              </button>
              <span className="text-[11px] font-medium tabular-nums" style={{ color: "var(--rs-ink-3)" }}>
                {formatMmSs(totalDurationMs)}
              </span>
            </div>

            <div className="ml-auto flex items-center gap-2">
              <input
                type="range"
                min={10}
                max={100}
                value={timelineZoomLevel}
                onChange={(e) => setTimelineZoomLevel(Number(e.target.value))}
                aria-label="Timeline horizontal zoom"
                className="hidden w-20 accent-indigo-600 sm:block"
              />
              <button
                type="button"
                className="rs-icon-btn"
                title="Delete selected zoom"
                onClick={() => {
                  if (selectedZoomId) deleteZoomRegion(selectedZoomId);
                  else pushToast("Select a zoom pill to remove it.", "info");
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Expandable Candy Timeline */}
      <div
        className="relative shrink-0 px-2.5 pb-2.5 pt-2 transition-[height] duration-200 sm:px-4"
        style={{ height: timelineExpanded ? "38%" : "196px" }}
      >
        <button
          type="button"
          onClick={toggleTimelineExpanded}
          aria-expanded={timelineExpanded}
          title={timelineExpanded ? "Collapse Timeline" : "Expand Timeline"}
          className="rs-btn-ghost absolute top-0 left-1/2 z-20 h-5 w-10 -translate-x-1/2 rounded-md p-0"
        >
          {timelineExpanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        </button>

        <div className="rs-panel rs-squircle relative flex h-full flex-col justify-between overflow-hidden rounded-2xl px-4 py-2.5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 z-10 flex flex-col items-center"
            style={{ left: "26%" }}
          >
            <div className="rs-playhead-head" />
            <div className="rs-playhead-line flex-1" />
          </div>

          <div
            className="flex items-end justify-between border-b pb-1 text-[10.5px] font-medium tabular-nums"
            style={{ borderColor: "var(--rs-border-soft)", color: "var(--rs-ink-3)" }}
          >
            <span>00:00</span>
            <span>{formatMmSs(Math.round(totalDurationMs * 0.25))}</span>
            <span>{formatMmSs(Math.round(totalDurationMs * 0.5))}</span>
            <span>{formatMmSs(Math.round(totalDurationMs * 0.75))}</span>
            <span>{formatMmSs(totalDurationMs)}</span>
          </div>

          <div className="my-auto space-y-1.5">
            <div className="rs-tl-lane flex items-center px-1">
              {zooms.map((z) => {
                const leftPct = (z.startMs / Math.max(1, totalDurationMs)) * 100;
                const widthPct = Math.max(4, ((z.endMs - z.startMs) / Math.max(1, totalDurationMs)) * 100);
                return (
                  <div
                    key={z.id}
                    className="rs-candy-pill absolute"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      outline: selectedZoomId === z.id ? "2px solid var(--rs-ink)" : "none",
                      ["--_c" as string]: "var(--rs-zoom)",
                    }}
                  >
                    <ZoomIn size={11} />
                    <span>{z.depth}x</span>
                  </div>
                );
              })}
              {masks.map((m) => {
                const leftPct = (m.startMs / Math.max(1, totalDurationMs)) * 100;
                const widthPct = Math.max(4, ((m.endMs - m.startMs) / Math.max(1, totalDurationMs)) * 100);
                return (
                  <div
                    key={m.id}
                    className="rs-candy-pill absolute"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      outline: selectedMaskId === m.id ? "2px solid var(--rs-ink)" : "none",
                      ["--_c" as string]: "var(--rs-mask)",
                    }}
                  >
                    <EyeOff size={11} />
                    <span className="capitalize">{m.mode}</span>
                  </div>
                );
              })}
              {zooms.length === 0 && masks.length === 0 && (
                <span className="mx-auto text-[11px]" style={{ color: "var(--rs-ink-3)" }}>
                  Click + Zoom or + Mask in the toolbar/inspector (tracked with 3,000-step undo)
                </span>
              )}
            </div>

            <div className="flex gap-1.5">
              {clips.length > 0 ? (
                clips.map((c, idx) => (
                  <div
                    key={c.id}
                    className="rs-tl-clip flex items-center justify-between px-3"
                    style={{
                      width: `${Math.max(8, ((c.endMs - c.startMs) / Math.max(1, totalDurationMs)) * 100)}%`,
                    }}
                  >
                    <span className="truncate text-xs font-semibold">Clip {idx + 1}</span>
                    <span className="text-[11px] font-medium opacity-80 tabular-nums">
                      {formatMmSs(c.endMs - c.startMs)}
                    </span>
                  </div>
                ))
              ) : (
                <div className="rs-tl-clip flex w-full items-center justify-between px-3 opacity-70">
                  <span className="text-xs font-semibold">No clip imported yet (click + Add Clip)</span>
                  <span className="text-[11px] font-medium opacity-80 tabular-nums">00:18</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-[10.5px]" style={{ color: "var(--rs-ink-3)" }}>
            <span>Non-destructive timeline (full scrubbing &amp; waveform lanes in Step 7)</span>
            <a
              href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screen_recorder_studio"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium hover:underline"
              style={{ color: "var(--rs-accent-text)" }}
            >
              Built by DistriDash — Track Demo MRR Attribution →
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
