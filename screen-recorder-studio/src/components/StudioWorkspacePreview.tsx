/**
 * @module StudioWorkspacePreview
 *
 * Non-linear video studio workspace wired directly to Step 2's 3,000-entry Undo/Redo store
 * (`useProjectStore`), external MP4/WebM OPFS file import, aspect framing, zoom/mask pills,
 * and permanent DistriDash attribution footer.
 */
import {
  AudioLines,
  Bot,
  Camera,
  Captions,
  Download,
  EyeOff,
  FileText,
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
  Trash2,
  Volume2,
  Wand2,
  ZoomIn,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { auditionInputSoundPack, type InputSoundPackId } from "../audio/inputSounds";
import { useAudioPreviewSync } from "../audio/useAudioPreviewSync";
import { subscribeCompanionTelemetry } from "../capture/extensionBridge";
import type { WebcamEffectStatus } from "../camera-ai/webcamEffectProcessor";
import type { CompositorBackendKind } from "../compositor/types";
import { useEditorShortcuts } from "../hooks/useEditorShortcuts";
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
import { AudioAndCaptionsPanel } from "./AudioAndCaptionsPanel";
import { ByokCopilotModal } from "./ByokCopilotModal";
import { CameraEffectsControls } from "./CameraEffectsControls";
import { MasksInspectorPanel, SceneCanvasInspector } from "./CanvasInspector";
import { DistriDashBridge } from "./DistriDashBridge";
import { ExportModal } from "./ExportModal";
import { NotesDrawer } from "./NotesDrawer";
import { StageCompositorView } from "./StageCompositorView";
import { nextClipSpeed, TimelinePanel } from "./timeline/TimelinePanel";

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
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const selectedZoomId = useProjectStore((s) => s.selectedZoomId);
  const selectedMaskId = useProjectStore((s) => s.selectedMaskId);
  const selectRegion = useProjectStore((s) => s.selectRegion);
  const setProjectAspectRatio = useProjectStore((s) => s.setAspectRatio);
  const addMediaAsset = useProjectStore((s) => s.addMediaAsset);
  const addZoomRegion = useProjectStore((s) => s.addZoomRegion);
  const updateZoomRegion = useProjectStore((s) => s.updateZoomRegion);
  const deleteZoomRegion = useProjectStore((s) => s.deleteZoomRegion);
  const addMaskRegion = useProjectStore((s) => s.addMaskRegion);
  const deleteMaskRegion = useProjectStore((s) => s.deleteMaskRegion);
  const splitClipAt = useProjectStore((s) => s.splitClipAt);
  const deleteClipAndRipple = useProjectStore((s) => s.deleteClipAndRipple);
  const setClipSpeed = useProjectStore((s) => s.setClipSpeed);
  const addOrUpdateNote = useProjectStore((s) => s.addOrUpdateNote);
  const deleteNote = useProjectStore((s) => s.deleteNote);
  const commitTimelineEdit = useProjectStore((s) => s.commitTimelineEdit);
  const appendCursorSamples = useProjectStore((s) => s.appendCursorSamples);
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
  const [notesOpen, setNotesOpen] = useState(false);
  const [springPreset, setSpringPreset] = useState<CameraSpringPresetId>("smooth");
  const [soundPack, setSoundPack] = useState<InputSoundPackId>("mechanical");
  const [masterVolume, setMasterVolume] = useState(1);
  const [audioMuted, setAudioMuted] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [byokOpen, setByokOpen] = useState(false);
  const [hoverProgress, setHoverProgress] = useState<number | null>(null);
  const [backendKind, setBackendKind] = useState<CompositorBackendKind>("webgl2");
  const [webcamEffectStatus, setWebcamEffectStatus] = useState<WebcamEffectStatus>({
    modelCachedOffline: false,
    cachedBytes: 0,
    active: false,
  });

  const aspectRatio = project.timeline.appearance.aspectRatio;
  const clips = project.timeline.clipRegions;
  const zooms = project.timeline.zoomRegions;
  const masks = project.timeline.maskRegions;
  const totalDurationMs =
    clips.length > 0 ? clips.reduce((max, c) => Math.max(max, c.endMs), 0) : 18_000;

  useEffect(() => {
    return subscribeCompanionTelemetry(
      ({ cursorSamples, masks: extMasks }) => {
        if (cursorSamples.length > 0) {
          appendCursorSamples(cursorSamples);
        }
        if (extMasks.length > 0) {
          commitTimelineEdit((draft) => {
            draft.maskRegions = [...draft.maskRegions, ...extMasks];
          });
        }
        pushToast(
          `Imported ${cursorSamples.length} telemetry points & ${extMasks.length} DOM blur mask(s) from Companion Extension.`,
          "success"
        );
      },
      () => totalDurationMs
    );
  }, [appendCursorSamples, commitTimelineEdit, pushToast, totalDurationMs]);

  const handleSplitAtPlayhead = useCallback(() => {
    const splitPoint = playheadMs > 50 && playheadMs < totalDurationMs - 50
      ? Math.round(playheadMs)
      : Math.round(totalDurationMs / 2);
    const didSplit = splitClipAt(splitPoint);
    pushToast(
      didSplit
        ? `Split clip cleanly at ${Math.round(splitPoint / 100) / 10}s (Ctrl/Cmd+Z to undo).`
        : "Place playhead inside an active clip to split.",
      didSplit ? "success" : "info"
    );
  }, [playheadMs, totalDurationMs, splitClipAt, pushToast]);

  const handleRippleDeleteSelected = useCallback(() => {
    if (selectedZoomId) {
      deleteZoomRegion(selectedZoomId);
      return;
    }
    if (selectedMaskId) {
      deleteMaskRegion(selectedMaskId);
      return;
    }
    if (selectedClipId && deleteClipAndRipple(selectedClipId)) {
      pushToast("Removed clip & rippled downstream zooms/masks.", "success");
      return;
    }
    pushToast("Select a clip, zoom, or mask pill first to delete.", "info");
  }, [
    selectedZoomId,
    selectedMaskId,
    selectedClipId,
    deleteZoomRegion,
    deleteMaskRegion,
    deleteClipAndRipple,
    pushToast,
  ]);

  const handleQuickZoomDepth = useCallback(
    (depth: number) => {
      const startMs = Math.max(0, Math.min(totalDurationMs - 1000, Math.round(playheadMs)));
      const endMs = Math.min(totalDurationMs, startMs + 2200);
      addZoomRegion({ startMs, endMs, depth });
      setInspectorSection("zoom");
    },
    [playheadMs, totalDurationMs, addZoomRegion, setInspectorSection]
  );

  useEditorShortcuts({
    enabled: true,
    onTogglePlay: () => setDemoPlaying((p) => !p),
    onSplitAtPlayhead: handleSplitAtPlayhead,
    onRippleDeleteSelected: handleRippleDeleteSelected,
    onQuickZoomDepth: handleQuickZoomDepth,
    onToggleNotes: () => setNotesOpen((o) => !o),
    onNudgePlayhead: (delta) =>
      setPlayheadMs((p) => Math.max(0, Math.min(totalDurationMs, p + delta))),
  });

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
  const screenAsset =
    project.assets.find((a) => a.kind === "screen" || a.kind === "mixed") ?? null;
  const webcamAsset = project.assets.find((a) => a.kind === "webcam") ?? null;

  useAudioPreviewSync({
    project,
    playheadMs,
    playing: demoPlaying,
    masterVolume,
    muted: audioMuted,
    syncPrimaryClipAudio: true,
  });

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
              <SceneCanvasInspector
                appearance={project.timeline.appearance}
                advanced={advanced}
                backendKind={backendKind}
                onSetAspectRatio={setProjectAspectRatio}
                onPatchAppearance={patchAppearance}
              />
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
              <CameraEffectsControls
                appearance={project.timeline.appearance}
                advanced={advanced}
                effectStatus={webcamEffectStatus}
                onPatchAppearance={patchAppearance}
              />
            )}

            {inspectorSection === "masks" && (
              <MasksInspectorPanel
                masks={masks}
                selectedMaskId={selectedMaskId}
                playheadMs={playheadMs}
                totalDurationMs={totalDurationMs}
                onAddMask={(mode) =>
                  addMaskRegion({
                    mode,
                    startMs: Math.max(0, Math.round(playheadMs)),
                    endMs: Math.min(totalDurationMs, Math.round(playheadMs) + 3000),
                  })
                }
                onSelectMask={(id) => selectRegion({ selectedMaskId: id })}
                onDeleteMask={deleteMaskRegion}
              />
            )}

            {(inspectorSection === "captions" || inspectorSection === "audio") && (
              <AudioAndCaptionsPanel
                mode={inspectorSection}
                project={project}
                playheadMs={playheadMs}
                totalDurationMs={totalDurationMs}
                primaryAsset={screenAsset}
                masterVolume={masterVolume}
                muted={audioMuted}
                onChangeMasterVolume={(vol) => {
                  setMasterVolume(vol);
                  if (vol > 0 && audioMuted) setAudioMuted(false);
                }}
                onToggleMuted={() => setAudioMuted((m) => !m)}
                onSeekPlayhead={(ms) => setPlayheadMs(ms)}
                onPatchAppearance={(patch, coalesce) => patchAppearance(patch, { coalesce })}
                onAddAudioAssetAndRegion={(asset, region, extraCues) => {
                  commitTimelineEdit((draft) => {
                    draft.audioRegions.push(region);
                    if (extraCues && extraCues.length > 0) {
                      draft.captionCues = [...draft.captionCues, ...extraCues].sort(
                        (a, b) => a.startMs - b.startMs
                      );
                    }
                  });
                  addMediaAsset(asset, { appendClip: false });
                }}
                onUpdateAudioRegion={(id, patch, coalesce) =>
                  commitTimelineEdit(
                    (draft) => {
                      const target = draft.audioRegions.find((r) => r.id === id);
                      if (target) Object.assign(target, patch);
                    },
                    { coalesce }
                  )
                }
                onDeleteAudioRegion={(id) =>
                  commitTimelineEdit((draft) => {
                    draft.audioRegions = draft.audioRegions.filter((r) => r.id !== id);
                  })
                }
                onCommitTimelineEdit={commitTimelineEdit}
                onNotify={pushToast}
              />
            )}

            <button
              type="button"
              className="rs-btn-primary mt-1 w-full"
              onClick={() => setExportOpen(true)}
            >
              <Download size={14} />
              <span>Export MP4 / WebM / GIF</span>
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

          <StageCompositorView
            playheadMs={playheadMs}
            playing={demoPlaying}
            appearance={project.timeline.appearance}
            screenAsset={screenAsset}
            webcamAsset={webcamAsset}
            sampledZoom={sampledZoom}
            sampledCursor={sampledCursor}
            masks={masks}
            clips={clips}
            captionCues={project.timeline.captionCues}
            selectedMaskId={selectedMaskId}
            selectedZoomActive={Boolean(selectedZoom)}
            onSelectMask={(id) => {
              selectRegion({ selectedMaskId: id });
              setInspectorSection("masks");
            }}
            onUpdateMaskQuad={(id, quad, coalesce) =>
              commitTimelineEdit(
                (draft) => {
                  const target = draft.maskRegions.find((m) => m.id === id);
                  if (target) {
                    target.quad = [quad[0], quad[1], quad[2], quad[3]];
                  }
                },
                { coalesce }
              )
            }
            onStageClickFocus={(cx, cy) => {
              if (selectedZoom) {
                updateZoomRegion(selectedZoom.id, { focus: { cx, cy } });
              }
            }}
            onBackendReady={setBackendKind}
            onWebcamEffectStatusChange={setWebcamEffectStatus}
          />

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
                title="Split Clip at Playhead (S)"
                onClick={handleSplitAtPlayhead}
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
              <button
                type="button"
                className="rs-icon-btn"
                title="AI Timeline Copilot (Zero-Key or BYOK)"
                onClick={() => setByokOpen(true)}
              >
                <Bot size={15} />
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
              <button
                type="button"
                className="rs-icon-btn"
                title="Timestamped Notes (N)"
                aria-pressed={notesOpen}
                onClick={() => setNotesOpen((o) => !o)}
              >
                <FileText size={14} />
              </button>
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
                title="Delete selected item (Del)"
                onClick={handleRippleDeleteSelected}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Optional Right Notes Drawer */}
        <NotesDrawer
          open={notesOpen}
          notes={project.timeline.notes}
          playheadMs={playheadMs}
          onClose={() => setNotesOpen(false)}
          onJumpToTimestamp={(ms) => setPlayheadMs(ms)}
          onSaveNote={addOrUpdateNote}
          onDeleteNote={deleteNote}
          onNotify={(m) => pushToast(m, "success")}
        />
      </div>

      {/* Multi-Track NLE Timeline + Audio Waveforms */}
      <TimelinePanel
        totalDurationMs={totalDurationMs}
        playheadMs={playheadMs}
        onSeekPlayhead={setPlayheadMs}
        timelineExpanded={timelineExpanded}
        onToggleExpanded={toggleTimelineExpanded}
        timelineZoomLevel={timelineZoomLevel}
        clips={clips}
        zooms={zooms}
        masks={masks}
        audioRegions={project.timeline.audioRegions}
        captionCues={project.timeline.captionCues}
        assets={project.assets}
        selectedClipId={selectedClipId}
        selectedZoomId={selectedZoomId}
        selectedMaskId={selectedMaskId}
        notesCount={project.timeline.notes.length}
        notesOpen={notesOpen}
        onToggleNotes={() => setNotesOpen((o) => !o)}
        onSelectClip={(id) => selectRegion({ selectedClipId: id })}
        onSelectZoom={(id) => {
          selectRegion({ selectedZoomId: id });
          setInspectorSection("zoom");
        }}
        onSelectMask={(id) => {
          selectRegion({ selectedMaskId: id });
          setInspectorSection("masks");
        }}
        onUpdateZoomSpan={(id, startMs, endMs, coalesce) =>
          updateZoomRegion(id, { startMs, endMs }, { coalesce })
        }
        onUpdateMaskSpan={(id, startMs, endMs, coalesce) =>
          commitTimelineEdit(
            (draft) => {
              const m = draft.maskRegions.find((item) => item.id === id);
              if (m) {
                m.startMs = startMs;
                m.endMs = endMs;
              }
            },
            { coalesce }
          )
        }
        onCycleClipSpeed={(id) => {
          const clip = clips.find((c) => c.id === id);
          if (clip) setClipSpeed(id, nextClipSpeed(clip.speed));
        }}
      />

      <ExportModal
        open={exportOpen}
        project={project}
        totalDurationMs={totalDurationMs}
        onClose={() => setExportOpen(false)}
        onNotify={pushToast}
      />

      <ByokCopilotModal
        open={byokOpen}
        project={project}
        playheadMs={playheadMs}
        totalDurationMs={totalDurationMs}
        onClose={() => setByokOpen(false)}
        onCommitTimelineEdit={commitTimelineEdit}
        onNotify={pushToast}
      />
    </div>
  );
}
