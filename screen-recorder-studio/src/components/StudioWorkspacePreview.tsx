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
  Volume2,
  Wand2,
  ZoomIn,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { auditionInputSoundPack, type InputSoundPackId } from "../audio/inputSounds";
import { generateAutoZoomRegions } from "../physics/autoZoom";
import {
  presetTargetCenter,
  ZoomTransformTimeline,
  type QuickZoomPresetPosition,
} from "../physics/cameraMath";
import { CursorTimeline } from "../physics/cursorPipeline";
import { analyzeMediaBlobHovers } from "../physics/hoverAnalysis";
import {
  CAMERA_SPRING_PRESETS,
  type CameraSpringPresetId,
} from "../physics/springMassDamper";
import { useShellStore, type EditorInspectorSection } from "../state/useShellStore";
import {
  importExternalVideoFileToOpfsAsset,
  resolveProjectMediaBlob,
  saveProjectToStorage,
} from "../storage/projectPersistence";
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
  const selectRegion = useProjectStore((s) => s.selectRegion);
  const setProjectAspectRatio = useProjectStore((s) => s.setAspectRatio);
  const addMediaAsset = useProjectStore((s) => s.addMediaAsset);
  const addZoomRegion = useProjectStore((s) => s.addZoomRegion);
  const updateZoomRegion = useProjectStore((s) => s.updateZoomRegion);
  const deleteZoomRegion = useProjectStore((s) => s.deleteZoomRegion);
  const addMaskRegion = useProjectStore((s) => s.addMaskRegion);
  const splitClipAt = useProjectStore((s) => s.splitClipAt);
  const commitTimelineEdit = useProjectStore((s) => s.commitTimelineEdit);
  const patchAppearance = useProjectStore((s) => s.patchAppearance);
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
  const [playheadMs, setPlayheadMs] = useState(0);
  const [springPreset, setSpringPreset] = useState<CameraSpringPresetId>("smooth");
  const [soundPack, setSoundPack] = useState<InputSoundPackId>("mechanical");
  const [hoverProgress, setHoverProgress] = useState<number | null>(null);

  const aspectRatio = project.timeline.appearance.aspectRatio;
  const clips = project.timeline.clipRegions;
  const zooms = project.timeline.zoomRegions;
  const masks = project.timeline.maskRegions;
  const totalDurationMs =
    clips.length > 0 ? clips.reduce((max, c) => Math.max(max, c.endMs), 0) : 18_000;

  useEffect(() => {
    setPlayheadMs((prev) => Math.min(prev, totalDurationMs));
  }, [totalDurationMs]);

  useEffect(() => {
    if (!demoPlaying) return undefined;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(80, Math.max(4, now - last));
      last = now;
      setPlayheadMs((prev) => {
        const next = prev + dt;
        return next >= totalDurationMs ? 0 : next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [demoPlaying, totalDurationMs]);

  const zoomTimeline = useMemo(() => {
    const spring =
      springPreset === "instant"
        ? { tension: 2800, mass: 0.4, friction: 95 }
        : CAMERA_SPRING_PRESETS[springPreset];
    return new ZoomTransformTimeline({
      zoomRegions: zooms,
      cursorSamples: project.cursorSamples,
      totalDurationMs,
      spring,
    });
  }, [zooms, project.cursorSamples, totalDurationMs, springPreset]);

  const cursorTimeline = useMemo(
    () =>
      new CursorTimeline(project.cursorSamples, totalDurationMs, {
        mode: project.timeline.appearance.cursorMode,
        cursorScale: project.timeline.appearance.cursorScale,
      }),
    [
      project.cursorSamples,
      totalDurationMs,
      project.timeline.appearance.cursorMode,
      project.timeline.appearance.cursorScale,
    ]
  );

  const sampledZoom = zoomTimeline.sample(playheadMs);
  const sampledCursor = cursorTimeline.sample(playheadMs);
  const selectedZoom = zooms.find((z) => z.id === selectedZoomId) ?? null;

  const zoomCurvePath = useMemo(() => {
    const pts: string[] = [];
    const samples = 48;
    const maxDepth = Math.max(2.2, ...zooms.map((z) => z.depth));
    for (let i = 0; i <= samples; i++) {
      const x = (i / samples) * 200;
      const t = (i / samples) * totalDurationMs;
      const amt = zoomTimeline.sample(t).amount;
      const norm = (amt - 1) / Math.max(0.2, maxDepth - 1);
      const y = 36 - Math.max(0, Math.min(1, norm)) * 30;
      pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  }, [zoomTimeline, totalDurationMs, zooms]);

  const handleRunAutoZoom = async () => {
    let hoverHits: number[] = [];
    const primaryAsset = project.assets.find((a) => a.kind === "screen" || a.kind === "mixed");
    if (primaryAsset) {
      try {
        setHoverProgress(0.05);
        const blob = await resolveProjectMediaBlob(primaryAsset);
        if (blob) {
          hoverHits = await analyzeMediaBlobHovers(blob, project.cursorSamples, (f) =>
            setHoverProgress(f)
          );
        }
      } catch {
        hoverHits = [];
      } finally {
        setHoverProgress(null);
      }
    }

    const generated = generateAutoZoomRegions({
      cursorSamples: project.cursorSamples,
      hoverTimestampsMs: hoverHits,
      totalDurationMs,
      existingZooms: zooms,
    });

    if (generated.length === 0) {
      pushToast(
        "No dense click or UI hover clusters detected — try placing a manual Quick-Zoom above!",
        "info"
      );
      return;
    }

    commitTimelineEdit((draft) => {
      draft.zoomRegions = [...draft.zoomRegions, ...generated].sort(
        (a, b) => a.startMs - b.startMs
      );
      draft.selectedZoomId = generated[0]!.id;
    });
    pushToast(
      `Generated ${generated.length} spring auto-zoom segment${generated.length > 1 ? "s" : ""} (Ctrl/Cmd+Z to undo).`,
      "success"
    );
  };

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
                <div className="rs-well rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Editing-Time Spring Zooms</span>
                    <button
                      type="button"
                      className="rs-btn-ghost py-1 text-[11px]"
                      onClick={() =>
                        addZoomRegion({
                          startMs: Math.max(0, Math.min(totalDurationMs - 1000, Math.round(playheadMs))),
                          endMs: Math.min(totalDurationMs, Math.round(playheadMs) + 2200),
                          depth: 1.8,
                        })
                      }
                    >
                      + At Playhead
                    </button>
                  </div>

                  {/* Quick-Zoom Target Presets */}
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium" style={{ color: "var(--rs-ink-3)" }}>
                      Quick Focus Target (or click stage)
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {(
                        [
                          { id: "top-left", label: "TL" },
                          { id: "top-right", label: "TR" },
                          { id: "center", label: "CTR" },
                          { id: "bottom-left", label: "BL" },
                          { id: "bottom-right", label: "BR" },
                        ] as { id: QuickZoomPresetPosition; label: string }[]
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            const focus = presetTargetCenter(p.id);
                            if (selectedZoom) {
                              updateZoomRegion(selectedZoom.id, { focus });
                            } else {
                              addZoomRegion({
                                startMs: Math.max(0, Math.min(totalDurationMs - 1000, Math.round(playheadMs))),
                                endMs: Math.min(totalDurationMs, Math.round(playheadMs) + 2200),
                                depth: 2.0,
                                focus,
                              });
                            }
                          }}
                          className="rounded-md py-1 text-[10.5px] font-semibold transition"
                          style={{
                            background: "var(--rs-surface)",
                            border: "1px solid var(--rs-border)",
                          }}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Spring Damping Presets + Curve Preview */}
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[10.5px]">
                      <span style={{ color: "var(--rs-ink-3)" }}>Closed-Form Spring LUT (125 Hz)</span>
                      <span className="tabular-nums font-semibold" style={{ color: "var(--rs-accent-text)" }}>
                        {sampledZoom.amount.toFixed(2)}x
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {(["mellow", "smooth", "balanced", "snappy", "instant"] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setSpringPreset(p)}
                          className="rounded-md py-1 text-[10px] font-medium capitalize"
                          style={{
                            background: springPreset === p ? "var(--rs-accent)" : "var(--rs-surface)",
                            color: springPreset === p ? "#fff" : "var(--rs-ink-2)",
                            border: "1px solid var(--rs-border)",
                          }}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                    <svg
                      viewBox="0 0 200 40"
                      className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-black/25"
                      aria-label="Spring zoom envelope curve"
                    >
                      <path
                        d={zoomCurvePath}
                        fill="none"
                        stroke="#818cf8"
                        strokeWidth="2"
                      />
                      <line
                        x1={(playheadMs / Math.max(1, totalDurationMs)) * 200}
                        y1={0}
                        x2={(playheadMs / Math.max(1, totalDurationMs)) * 200}
                        y2={40}
                        stroke="#34d399"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </div>

                  {/* Auto-Zoom from Clicks & Hover Worker */}
                  <button
                    type="button"
                    disabled={hoverProgress !== null}
                    onClick={() => void handleRunAutoZoom()}
                    className="rs-btn-ghost w-full justify-center py-1.5 text-[11px]"
                  >
                    <Wand2 size={12.5} />
                    <span>
                      {hoverProgress !== null
                        ? `Analyzing UI Hovers (${Math.round(hoverProgress * 100)}%)...`
                        : "Auto-Zoom (Clicks & Hover Bursts)"}
                    </span>
                  </button>

                  {selectedZoom && (
                    <div className="space-y-1.5 rounded-lg border border-indigo-500/25 bg-black/20 p-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold">Selected Zoom Depth</span>
                        <span className="tabular-nums">{selectedZoom.depth.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min={1.2}
                        max={4.0}
                        step={0.1}
                        value={selectedZoom.depth}
                        onChange={(e) =>
                          updateZoomRegion(
                            selectedZoom.id,
                            { depth: Number(e.target.value) },
                            { coalesce: true }
                          )
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  )}

                  {zooms.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {zooms.map((z) => (
                        <div
                          key={z.id}
                          onClick={() => selectRegion({ selectedZoomId: z.id })}
                          className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px]"
                          style={{
                            background: "var(--rs-surface)",
                            border: `1px solid ${
                              selectedZoomId === z.id ? "var(--rs-accent)" : "var(--rs-border)"
                            }`,
                          }}
                        >
                          <span>
                            {z.depth.toFixed(1)}x ({z.mode}) • {formatMmSs(z.startMs)}–{formatMmSs(z.endMs)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteZoomRegion(z.id);
                            }}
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
              <div className="space-y-2.5">
                <div className="rs-well rounded-xl p-3 space-y-2.5">
                  <div className="font-semibold">Cursor Choreography &amp; Springs</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(["on-pointer", "trailing", "hidden"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => patchAppearance({ cursorMode: m })}
                        className="rounded-lg py-1.5 text-[11px] font-medium capitalize"
                        style={{
                          background:
                            project.timeline.appearance.cursorMode === m
                              ? "var(--rs-accent)"
                              : "var(--rs-surface)",
                          color:
                            project.timeline.appearance.cursorMode === m
                              ? "#fff"
                              : "var(--rs-ink-2)",
                          border: "1px solid var(--rs-border)",
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span>Cursor Scale</span>
                      <span className="tabular-nums">
                        {project.timeline.appearance.cursorScale.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.0}
                      step={0.05}
                      value={project.timeline.appearance.cursorScale}
                      onChange={(e) =>
                        patchAppearance(
                          { cursorScale: Number(e.target.value) },
                          { coalesce: true }
                        )
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                </div>

                <div className="rs-well rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Input Foley Sound Pack</span>
                    <button
                      type="button"
                      onClick={() => auditionInputSoundPack(soundPack)}
                      className="rs-btn-ghost py-1 text-[10.5px]"
                    >
                      <Volume2 size={12} />
                      <span>Audition</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["mechanical", "laptop", "soft-pop", "mouse-click"] as const).map((pack) => (
                      <button
                        key={pack}
                        type="button"
                        onClick={() => setSoundPack(pack)}
                        className="rounded-lg py-1.5 text-[11px] font-medium capitalize"
                        style={{
                          background: soundPack === pack ? "var(--rs-accent-soft)" : "var(--rs-surface)",
                          color: soundPack === pack ? "var(--rs-accent-text)" : "var(--rs-ink-2)",
                          border: `1px solid ${
                            soundPack === pack ? "var(--rs-accent-border)" : "var(--rs-border)"
                          }`,
                        }}
                      >
                        {pack}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10.5px]" style={{ color: "var(--rs-ink-3)" }}>
                    Deterministic ±1.5% pitch jitter, cursor-X panning &amp; -1 dBFS tanh soft limiter.
                  </p>
                </div>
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
              onClick={(e) => {
                if (!selectedZoom) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const cx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const cy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                updateZoomRegion(selectedZoom.id, { focus: { cx, cy } });
              }}
              className="relative flex cursor-crosshair items-center justify-center overflow-hidden rounded-2xl p-6 shadow-2xl transition-all"
              style={{
                width: `min(100cqw, calc(100cqh * ${ratioNumber}))`,
                height: `min(100cqh, calc(100cqw / ${ratioNumber}))`,
                aspectRatio: ratioNumber,
                background: project.timeline.appearance.backgroundValue,
                boxShadow: "0 24px 60px -16px rgba(0, 0, 0, 0.55)",
              }}
            >
              <div
                className="relative flex h-full w-full items-center justify-center rounded-xl border border-white/20 bg-zinc-950/65 p-5 text-center text-white backdrop-blur-md transition-transform duration-75"
                style={{
                  transformOrigin: `${sampledZoom.center.x * 100}% ${sampledZoom.center.y * 100}%`,
                  transform: `scale(${sampledZoom.amount.toFixed(4)})`,
                }}
              >
                <div className="flex max-w-md flex-col items-center">
                  <Sparkles size={20} className="text-indigo-300" />
                  <div className="mt-2 text-sm font-semibold">
                    {clips.length > 0
                      ? `${clips.length} Clip${clips.length > 1 ? "s" : ""} Loaded (${formatMmSs(totalDurationMs)})`
                      : `Studio Preview (${aspectRatio})`}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-white/75">
                    Zoom {sampledZoom.amount.toFixed(2)}x @ ({sampledZoom.center.x.toFixed(2)},{" "}
                    {sampledZoom.center.y.toFixed(2)}) • {zooms.length} zoom(s), {masks.length} mask(s).
                    Full WebGPU WGSL + PixiJS v8 compositor attaches in Step 5.
                  </p>
                </div>

                {sampledCursor && (
                  <div
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-lg ring-2 ring-indigo-500"
                    style={{
                      left: `${sampledCursor.x * 100}%`,
                      top: `${sampledCursor.y * 100}%`,
                      width: `${Math.round(14 * sampledCursor.scale)}px`,
                      height: `${Math.round(14 * sampledCursor.scale)}px`,
                      opacity: sampledCursor.opacity,
                    }}
                  />
                )}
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
                title="Auto-Suggest Zooms"
                onClick={() => {
                  setInspectorSection("zoom");
                  void handleRunAutoZoom();
                }}
              >
                <Wand2 size={15} />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium tabular-nums" style={{ color: "var(--rs-ink-2)" }}>
                {formatMmSs(playheadMs)}
              </span>
              <button
                type="button"
                className="rs-icon-btn"
                title="Skip Back 2s"
                onClick={() => setPlayheadMs((p) => Math.max(0, p - 2000))}
              >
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
              <button
                type="button"
                className="rs-icon-btn"
                title="Skip Forward 2s"
                onClick={() => setPlayheadMs((p) => Math.min(totalDurationMs, p + 2000))}
              >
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

        <div
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            setPlayheadMs(Math.round(frac * totalDurationMs));
          }}
          className="rs-panel rs-squircle relative flex h-full cursor-pointer flex-col justify-between overflow-hidden rounded-2xl px-4 py-2.5"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 z-10 flex flex-col items-center"
            style={{ left: `${(playheadMs / Math.max(1, totalDurationMs)) * 100}%` }}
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
                    onClick={(e) => {
                      e.stopPropagation();
                      selectRegion({ selectedZoomId: z.id });
                      setInspectorSection("zoom");
                      setPlayheadMs(Math.round((z.startMs + z.endMs) * 0.5));
                    }}
                    className="rs-candy-pill absolute cursor-pointer"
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
