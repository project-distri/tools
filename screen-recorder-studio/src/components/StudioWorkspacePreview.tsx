/**
 * @module StudioWorkspacePreview
 *
 * Non-linear video studio workspace wired directly to Step 2's 3,000-entry Undo/Redo store
 * (`useProjectStore`), external MP4/WebM OPFS file import, aspect framing, zoom/mask pills,
 * and permanent DistriDash attribution footer.
 *
 * Architecture:
 * - Left Control Rail: swaps inspector panels (`Scene`, `Zoom`, `Cursor`, `Camera`, `Masks`,
 *   `Audio & CC`) driven by `useShellStore.inspectorSection`.
 * - Center Stage: `<StageCompositorView />` fed by memoized `sampledZoom` / `sampledCursor`
 *   snapshots plus a floating transport/action dock.
 * - Bottom Dock: multi-track `<TimelinePanel />` for clip trims/splits/speeds, zoom spans,
 *   mask spans, audio waveforms, and caption tracks.
 * - Auxiliary Drawers & Modals: `NotesDrawer`, `ExportModal`, and `ByokCopilotModal`.
 *
 * Exports: `StudioWorkspacePreview`.
 */
import {
  AudioLines,
  Bot,
  Camera,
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
import {
  InspectorCard,
  SegmentedPill,
  TactileSlider,
} from "./ui/StudioControls";

/** Left-rail inspector tab definitions (the `"audio"` tab houses both Audio and Captions sub-views). */
const RAIL_SECTIONS: readonly {
  id: EditorInspectorSection;
  label: string;
  icon: typeof Frame;
}[] = [
  { id: "scene", label: "Scene", icon: Frame },
  { id: "zoom", label: "Zoom", icon: ZoomIn },
  { id: "cursor", label: "Cursor", icon: MousePointerClick },
  { id: "webcam", label: "Camera", icon: Camera },
  { id: "masks", label: "Masks", icon: EyeOff },
  { id: "audio", label: "Audio & CC", icon: AudioLines },
];

/**
 * Primary non-linear studio editing workspace orchestrating playback transport, 125 Hz spring
 * camera physics, cursor choreography, audio preview sync, companion-extension telemetry
 * ingestion, OPFS video import, and timeline/canvas undoable mutations.
 */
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
  const setWorkspaceTab = useShellStore((s) => s.setWorkspaceTab);
  const timelineExpanded = useShellStore((s) => s.timelineExpanded);
  const toggleTimelineExpanded = useShellStore((s) => s.toggleTimelineExpanded);
  const timelineZoomLevel = useShellStore((s) => s.timelineZoomLevel);
  const setTimelineZoomLevel = useShellStore((s) => s.setTimelineZoomLevel);
  const setPwaModalOpen = useShellStore((s) => s.setPwaModalOpen);
  const exportOpen = useShellStore((s) => s.exportModalOpen);
  const setExportOpen = useShellStore((s) => s.setExportModalOpen);
  const pushToast = useShellStore((s) => s.pushToast);

  const [demoPlaying, setDemoPlaying] = useState(false);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [notesOpen, setNotesOpen] = useState(false);
  const [springPreset, setSpringPreset] = useState<CameraSpringPresetId>("smooth");
  const [soundPack, setSoundPack] = useState<InputSoundPackId>("mechanical");
  const [masterVolume, setMasterVolume] = useState(1);
  const [audioMuted, setAudioMuted] = useState(false);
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
  // Default to an 18s sandbox canvas when no clip exists so stage presets/zoom previews still scrub cleanly.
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
      // Pass a getter so imported companion DOM masks read up-to-date timeline duration even after clips load.
      () => totalDurationMs
    );
  }, [appendCursorSamples, commitTimelineEdit, pushToast, totalDurationMs]);

  const handleSplitAtPlayhead = useCallback(() => {
    // Fall back to midpoint if playhead sits within 50ms of either edge to avoid degenerate zero-width clips.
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
    // Delete overlay regions (zoom/mask) before underlying clips so Del never ripples a whole clip unexpectedly.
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
      // Clamp dt to [4, 80] ms so background tab switches or GC pauses don't skip large segments.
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

  // Precompute spring physics & cursor smoothing timelines only when keyframes/samples/presets change.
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

  // Memoize sampled frame snapshots so unrelated UI state (modals, drawers, hover progress, sound pack)
  // preserves object identity and avoids triggering redundant paused GPU passes in StageCompositorView.
  const sampledZoom = useMemo(() => zoomTimeline.sample(playheadMs), [zoomTimeline, playheadMs]);
  const sampledCursor = useMemo(
    () => cursorTimeline.sample(playheadMs),
    [cursorTimeline, playheadMs]
  );
  const selectedZoom = zooms.find((z) => z.id === selectedZoomId) ?? null;

  // Sample 49 points into a normalized 200x40 SVG path to visualize spring ease/overshoot across the timeline.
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
        // Ignore frame-analysis failures so click-cluster auto-zoom still succeeds cleanly.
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

    // Batch all suggested zoom pills in a single commit so Ctrl/Cmd+Z reverts the entire pass.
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
    <div
      className="flex min-h-0 flex-1 overflow-hidden"
      style={{ background: "var(--rs-paper)" }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/*"
        className="hidden"
        onChange={(e) => {
          void handleImportFile(e.target.files?.[0]);
          // Reset value so picking the same local file again still triggers onChange.
          e.currentTarget.value = "";
        }}
      />

      {/* Flush Left Control Rail matching Screenshot Beautifier */}
      <aside className="rs-left-rail hidden md:flex" aria-label="Studio Controls">
        <div className="rs-left-rail-tabs">
          <nav className="rs-rail-nav" role="tablist" aria-label="Studio inspector tabs">
            {RAIL_SECTIONS.map((item) => {
              const Icon = item.icon;
              const on =
                item.id === "audio"
                  ? inspectorSection === "audio" || inspectorSection === "captions"
                  : inspectorSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={on ? "on" : undefined}
                  onClick={() => setInspectorSection(item.id)}
                >
                  <Icon size={12.5} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="rs-left-rail-scroll text-xs">
            {inspectorSection === "scene" && (
              <SceneCanvasInspector
                appearance={project.timeline.appearance}
                backendKind={backendKind}
                onSetAspectRatio={setProjectAspectRatio}
                onPatchAppearance={patchAppearance}
              />
            )}

            {inspectorSection === "zoom" && (
              <div className="space-y-2.5">
                <InspectorCard
                  title="Spring Zooms"
                  action={
                    <button
                      type="button"
                      className="rs-btn-ghost py-1 text-[10.5px]"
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
                  }
                >
                  <div>
                    <div className="mb-1.5 text-[10.5px] font-semibold" style={{ color: "var(--rs-ink-3)" }}>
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
                          className="rs-btn-ghost justify-center py-1 text-[10.5px] font-bold"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                      <span style={{ color: "var(--rs-ink-3)" }}>Spring Feel (125 Hz)</span>
                      <span className="tabular-nums font-bold" style={{ color: "var(--rs-accent-text)" }}>
                        {sampledZoom.amount.toFixed(2)}x
                      </span>
                    </div>
                    <SegmentedPill<CameraSpringPresetId>
                      ariaLabel="Spring preset"
                      value={springPreset}
                      onChange={setSpringPreset}
                      options={[
                        { id: "mellow", label: "Soft" },
                        { id: "smooth", label: "Smooth" },
                        { id: "balanced", label: "Crisp" },
                        { id: "snappy", label: "Snap" },
                        { id: "instant", label: "Cut" },
                      ]}
                    />
                    <svg
                      viewBox="0 0 200 40"
                      className="rs-well mt-2 h-10 w-full rounded-xl p-0.5"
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

                  <button
                    type="button"
                    disabled={hoverProgress !== null}
                    onClick={() => void handleRunAutoZoom()}
                    className="rs-btn-primary w-full justify-center py-1.5 text-[11px]"
                  >
                    <Wand2 size={12.5} />
                    <span>
                      {hoverProgress !== null
                        ? `Analyzing UI Hovers (${Math.round(hoverProgress * 100)}%)...`
                        : "Auto-Zoom (Clicks & Hover Bursts)"}
                    </span>
                  </button>

                  {selectedZoom && (
                    <TactileSlider
                      label="Zoom Depth"
                      min={1.2}
                      max={4.0}
                      step={0.1}
                      value={selectedZoom.depth}
                      formatValue={(v) => `${v.toFixed(1)}x`}
                      onChange={(val, dragging) =>
                        updateZoomRegion(selectedZoom.id, { depth: val }, { coalesce: dragging })
                      }
                    />
                  )}

                  {zooms.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {zooms.map((z) => (
                        <div
                          key={z.id}
                          onClick={() => selectRegion({ selectedZoomId: z.id })}
                          className="flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] transition"
                          style={{
                            background: selectedZoomId === z.id ? "var(--rs-accent-soft)" : "var(--rs-well)",
                            boxShadow:
                              selectedZoomId === z.id
                                ? "inset 0 0 0 1px var(--rs-accent-border)"
                                : "var(--rs-shadow-well)",
                          }}
                        >
                          <span className="font-medium">
                            {z.depth.toFixed(1)}x ({z.mode}) • {formatMmSs(z.startMs)}–{formatMmSs(z.endMs)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteZoomRegion(z.id);
                            }}
                            title="Delete zoom"
                            className="opacity-70 hover:text-rose-400 hover:opacity-100"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </InspectorCard>
              </div>
            )}

            {inspectorSection === "cursor" && (
              <div className="space-y-2.5">
                <InspectorCard title="Cursor Choreography">
                  <SegmentedPill<"on-pointer" | "trailing" | "hidden">
                    ariaLabel="Cursor display mode"
                    value={project.timeline.appearance.cursorMode}
                    onChange={(cursorMode) => patchAppearance({ cursorMode })}
                    options={[
                      { id: "on-pointer", label: "Pointer" },
                      { id: "trailing", label: "Trailing" },
                      { id: "hidden", label: "Hidden" },
                    ]}
                  />
                  <TactileSlider
                    label="Cursor Size"
                    min={0.6}
                    max={2.0}
                    step={0.05}
                    value={project.timeline.appearance.cursorScale}
                    formatValue={(v) => `${v.toFixed(2)}x`}
                    onChange={(val, dragging) =>
                      patchAppearance({ cursorScale: val }, { coalesce: dragging })
                    }
                  />
                </InspectorCard>

                <InspectorCard
                  title="Input Foley Sound Pack"
                  action={
                    <button
                      type="button"
                      onClick={() => auditionInputSoundPack(soundPack)}
                      className="rs-btn-ghost py-1 text-[10.5px]"
                    >
                      <Volume2 size={12} />
                      <span>Audition</span>
                    </button>
                  }
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["mechanical", "laptop", "soft-pop", "mouse-click"] as const).map((pack) => (
                      <button
                        key={pack}
                        type="button"
                        onClick={() => setSoundPack(pack)}
                        className="rounded-xl py-1.5 text-[11px] font-semibold capitalize transition"
                        style={{
                          background: soundPack === pack ? "var(--rs-grad-candy)" : "var(--rs-well)",
                          color: soundPack === pack ? "#ffffff" : "var(--rs-ink-2)",
                          boxShadow:
                            soundPack === pack ? "var(--rs-shadow-candy)" : "var(--rs-shadow-well)",
                        }}
                      >
                        {pack}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10.5px]" style={{ color: "var(--rs-ink-3)" }}>
                    Deterministic ±1.5% pitch jitter, cursor-X panning &amp; -1 dBFS tanh soft limiter.
                  </p>
                </InspectorCard>
              </div>
            )}

            {inspectorSection === "webcam" && (
              <CameraEffectsControls
                appearance={project.timeline.appearance}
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

            {/* Both "audio" and "captions" sub-modes live inside the Audio & CC rail tab. */}
            {(inspectorSection === "captions" || inspectorSection === "audio") && (
              <AudioAndCaptionsPanel
                mode={inspectorSection}
                onChangeMode={setInspectorSection}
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

        </div>

        <div className="rs-left-rail-footer">
          <DistriDashBridge variant="rail" />
        </div>
      </aside>

      {/* Right Workbench: Dotted Stage + Floating Dock + Docked NLE Timeline */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="rs-studio-stage mx-3 mt-2.5 flex min-h-0 flex-1 flex-col">
          {/* Subtle Floating HUD Overlay Pills (Aspect + Focus Hint + Utility Chips) */}
          <div className="pointer-events-none relative z-10 flex items-center justify-between gap-2 px-3.5 pt-3">
            <div className="pointer-events-auto flex items-center gap-1.5">
              <span
                className="rs-chip cursor-default tabular-nums"
                title={`Active compositor backend: ${backendKind.toUpperCase()}`}
              >
                {aspectRatio}
              </span>
              {selectedZoom && (
                <span
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
                >
                  Click stage to set zoom focus
                </span>
              )}
            </div>

            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setByokOpen(true)}
                className="rs-chip"
              >
                <Bot size={12.5} style={{ color: "var(--rs-accent-text)" }} />
                <span className="hidden sm:inline">AI Copilot</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="rs-chip"
              >
                <FolderOpen size={12.5} />
                <span>Import Video</span>
              </button>
              <button
                type="button"
                onClick={() => setPwaModalOpen(true)}
                className="rs-chip"
                title="PWA & Engine Capabilities"
                aria-label="PWA & Engine Capabilities"
              >
                <Settings size={12.5} />
              </button>
            </div>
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
            onRequestRecord={() => setWorkspaceTab("record")}
            onRequestImport={() => fileInputRef.current?.click()}
            onDropVideoFile={(file) => void handleImportFile(file)}
            onBackendReady={setBackendKind}
            onWebcamEffectStatusChange={setWebcamEffectStatus}
          />

          {/* Floating Stage Action & Transport Dock */}
          <div className="relative z-10 flex shrink-0 items-center justify-center px-3 pb-3 pt-1">
            <div className="rs-stage-dock">
              <button
                type="button"
                className="rs-icon-btn"
                title="Import Clip"
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus size={14} />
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
                <ZoomIn size={14} />
              </button>
              <button
                type="button"
                className="rs-icon-btn"
                title="Split Clip at Playhead (S)"
                onClick={handleSplitAtPlayhead}
              >
                <Scissors size={14} />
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
                <Wand2 size={14} />
              </button>

              <span className="rs-launch-divider" aria-hidden="true" />

              <span
                className="px-1 text-[11px] font-semibold tabular-nums"
                style={{ color: "var(--rs-ink-2)" }}
              >
                {formatMmSs(playheadMs)}
              </span>
              <button
                type="button"
                className="rs-icon-btn"
                title="Skip Back 2s"
                onClick={() => setPlayheadMs((p) => Math.max(0, p - 2000))}
              >
                <SkipBack size={13} />
              </button>
              <button
                type="button"
                onClick={() => setDemoPlaying((p) => !p)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-white transition-transform hover:scale-105 active:scale-95"
                style={{ background: "var(--rs-grad-candy)", boxShadow: "var(--rs-shadow-candy)" }}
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
                <SkipForward size={13} />
              </button>
              <span
                className="px-1 text-[11px] font-medium tabular-nums"
                style={{ color: "var(--rs-ink-3)" }}
              >
                {formatMmSs(totalDurationMs)}
              </span>

              <span className="rs-launch-divider" aria-hidden="true" />

              <button
                type="button"
                className="rs-icon-btn"
                title="Timestamped Notes (N)"
                aria-pressed={notesOpen}
                onClick={() => setNotesOpen((o) => !o)}
              >
                <FileText size={14} />
              </button>
              <button
                type="button"
                className="rs-icon-btn hover:text-rose-400"
                title="Delete selected item (Del)"
                onClick={handleRippleDeleteSelected}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Multi-Track NLE Timeline + Audio Waveforms */}
        <TimelinePanel
          totalDurationMs={totalDurationMs}
          playheadMs={playheadMs}
          onSeekPlayhead={setPlayheadMs}
          timelineExpanded={timelineExpanded}
          onToggleExpanded={toggleTimelineExpanded}
          timelineZoomLevel={timelineZoomLevel}
          onChangeTimelineZoom={setTimelineZoomLevel}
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
