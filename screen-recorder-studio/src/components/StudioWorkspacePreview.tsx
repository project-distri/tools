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
  Captions,
  EyeOff,
  FileText,
  FolderOpen,
  Frame,
  HelpCircle,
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
  Wand2,
  X,
  ZoomIn,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { playInputSoundTrigger } from "../audio/inputSounds";
import { useAudioPreviewSync } from "../audio/useAudioPreviewSync";
import { subscribeCompanionTelemetry } from "../capture/extensionBridge";
import type { WebcamEffectStatus } from "../camera-ai/webcamEffectProcessor";
import type { CompositorBackendKind } from "../compositor/types";
import { useEditorShortcuts } from "../hooks/useEditorShortcuts";
import { generateAutoZoomRegions } from "../physics/autoZoom";
import { ZoomTransformTimeline } from "../physics/cameraMath";
import { CursorTimeline } from "../physics/cursorPipeline";
import { analyzeMediaBlobHoversWithTargets } from "../physics/hoverAnalysis";
import { resolveCameraSpringConfig } from "../physics/springMassDamper";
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
import { CursorInspector } from "./inspector/CursorInspector";
import {
  AudioSelectionInspector,
  ClipSelectionInspector,
  MaskSelectionInspector,
} from "./inspector/SelectionInspectors";
import { ZoomInspector } from "./inspector/ZoomInspector";
import { NotesDrawer } from "./NotesDrawer";
import { ShortcutsModal } from "./ShortcutsModal";
import { StageCompositorView } from "./StageCompositorView";
import { nextClipSpeed, TimelinePanel } from "./timeline/TimelinePanel";

/** Top-level left-rail inspector tabs (7 contextual workspaces including dedicated Captions tab). */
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
  { id: "audio", label: "Audio", icon: AudioLines },
  { id: "captions", label: "Captions", icon: Captions },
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
  const selectedAudioId = useProjectStore((s) => s.selectedAudioId);
  const selectedCaptionId = useProjectStore((s) => s.selectedCaptionId);
  const selectRegion = useProjectStore((s) => s.selectRegion);
  const setProjectAspectRatio = useProjectStore((s) => s.setAspectRatio);
  const addMediaAsset = useProjectStore((s) => s.addMediaAsset);
  const addAudioAssetAndRegion = useProjectStore((s) => s.addAudioAssetAndRegion);
  const addZoomRegion = useProjectStore((s) => s.addZoomRegion);
  const updateZoomRegion = useProjectStore((s) => s.updateZoomRegion);
  const deleteZoomRegion = useProjectStore((s) => s.deleteZoomRegion);
  const addMaskRegion = useProjectStore((s) => s.addMaskRegion);
  const updateMaskRegion = useProjectStore((s) => s.updateMaskRegion);
  const deleteMaskRegion = useProjectStore((s) => s.deleteMaskRegion);
  const splitClipAt = useProjectStore((s) => s.splitClipAt);
  const trimClipEdge = useProjectStore((s) => s.trimClipEdge);
  const updateClipRegion = useProjectStore((s) => s.updateClipRegion);
  const deleteClipAndRipple = useProjectStore((s) => s.deleteClipAndRipple);
  const setClipSpeed = useProjectStore((s) => s.setClipSpeed);
  const addOrUpdateNote = useProjectStore((s) => s.addOrUpdateNote);
  const deleteNote = useProjectStore((s) => s.deleteNote);
  const commitTimelineEdit = useProjectStore((s) => s.commitTimelineEdit);
  const appendCursorSamples = useProjectStore((s) => s.appendCursorSamples);
  const clearCursorSamples = useProjectStore((s) => s.clearCursorSamples);
  const deleteCursorClickNear = useProjectStore((s) => s.deleteCursorClickNear);
  const patchAppearance = useProjectStore((s) => s.patchAppearance);
  const markSaved = useProjectStore((s) => s.markSaved);

  const inspectorSection = useShellStore((s) => s.inspectorSection);
  const setInspectorSection = useShellStore((s) => s.setInspectorSection);
  const setWorkspaceTab = useShellStore((s) => s.setWorkspaceTab);
  const timelineExpanded = useShellStore((s) => s.timelineExpanded);
  const toggleTimelineExpanded = useShellStore((s) => s.toggleTimelineExpanded);
  const timelineZoomLevel = useShellStore((s) => s.timelineZoomLevel);
  const setTimelineZoomLevel = useShellStore((s) => s.setTimelineZoomLevel);
  const pwaModalOpen = useShellStore((s) => s.pwaModalOpen);
  const setPwaModalOpen = useShellStore((s) => s.setPwaModalOpen);
  const exportOpen = useShellStore((s) => s.exportModalOpen);
  const setExportOpen = useShellStore((s) => s.setExportModalOpen);
  const pushToast = useShellStore((s) => s.pushToast);

  const [demoPlaying, setDemoPlaying] = useState(false);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [notesOpen, setNotesOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [cursorPlacementActive, setCursorPlacementActive] = useState(false);
  const [drawMaskMode, setDrawMaskMode] = useState<"blur" | "pixelate" | "solid" | "highlight" | null>(
    null
  );
  const [cropEditingActive, setCropEditingActive] = useState(false);
  const [masterVolume, setMasterVolume] = useState(1);
  const [audioMuted, setAudioMuted] = useState(false);
  const [byokOpen, setByokOpen] = useState(false);
  const [hoverProgress, setHoverProgress] = useState<number | null>(null);
  const hoverAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => hoverAbortRef.current?.abort(), []);
  const [backendKind, setBackendKind] = useState<CompositorBackendKind>("webgl2");
  const [webcamEffectStatus, setWebcamEffectStatus] = useState<WebcamEffectStatus>({
    modelCachedOffline: false,
    cachedBytes: 0,
    active: false,
  });

  const springPreset = project.timeline.appearance.zoomSpringPreset;
  const cursorSoundPack = project.timeline.appearance.cursorSoundPack;
  const prevPlayheadRef = useRef(0);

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
    // Delete overlay/audio/caption regions before underlying clips so Del never ripples a whole clip unexpectedly.
    if (selectedZoomId) {
      deleteZoomRegion(selectedZoomId);
      return;
    }
    if (selectedMaskId) {
      deleteMaskRegion(selectedMaskId);
      return;
    }
    if (selectedAudioId) {
      commitTimelineEdit((draft) => {
        draft.audioRegions = draft.audioRegions.filter((r) => r.id !== selectedAudioId);
        draft.selectedAudioId = null;
      });
      return;
    }
    if (selectedCaptionId) {
      commitTimelineEdit((draft) => {
        draft.captionCues = draft.captionCues.filter((c) => c.id !== selectedCaptionId);
        draft.selectedCaptionId = null;
      });
      return;
    }
    if (selectedClipId && deleteClipAndRipple(selectedClipId)) {
      pushToast("Removed clip & rippled downstream zooms/masks.", "success");
      return;
    }
    pushToast("Select a clip, zoom, mask, audio, or caption pill first to delete.", "info");
  }, [
    selectedZoomId,
    selectedMaskId,
    selectedAudioId,
    selectedCaptionId,
    selectedClipId,
    deleteZoomRegion,
    deleteMaskRegion,
    commitTimelineEdit,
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
    enabled: !exportOpen && !byokOpen && !shortcutsOpen && !pwaModalOpen,
    onTogglePlay: () => setDemoPlaying((p) => !p),
    onSplitAtPlayhead: handleSplitAtPlayhead,
    onAddZoomAtPlayhead: () => {
      const startMs = Math.max(0, Math.min(totalDurationMs - 1000, Math.round(playheadMs)));
      const created = addZoomRegion({
        startMs,
        endMs: Math.min(totalDurationMs, startMs + 2200),
        depth: 1.8,
      });
      setInspectorSection("zoom");
      setPlayheadMs(
        Math.round((created.startMs + Math.min(created.endMs, created.startMs + 450)) * 0.5)
      );
    },
    onRippleDeleteSelected: handleRippleDeleteSelected,
    onQuickZoomDepth: handleQuickZoomDepth,
    onToggleNotes: () => setNotesOpen((o) => !o),
    onToggleShortcutsHelp: () => setShortcutsOpen((o) => !o),
    onEscape: () => {
      setCursorPlacementActive(false);
      setDrawMaskMode(null);
      setCropEditingActive(false);
      if (shortcutsOpen) setShortcutsOpen(false);
      else selectRegion({});
    },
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

  // Trigger synthesized click Foley grains in real time whenever playback crosses a down click.
  useEffect(() => {
    const prevMs = prevPlayheadRef.current;
    prevPlayheadRef.current = playheadMs;
    if (!demoPlaying || audioMuted || cursorSoundPack === "off") return;
    if (playheadMs <= prevMs || playheadMs - prevMs > 180) return;

    let clickIdx = 1;
    for (const s of project.cursorSamples) {
      if (s.type !== "down") continue;
      if (s.tMs > prevMs && s.tMs <= playheadMs) {
        const pan = Math.max(-0.75, Math.min(0.75, (s.x - 0.5) * 1.4));
        const seed = Math.imul(clickIdx, 2654435761) ^ Math.round(s.tMs);
        playInputSoundTrigger(cursorSoundPack, 0.72 * masterVolume, pan, seed);
      }
      clickIdx += 1;
    }
  }, [playheadMs, demoPlaying, audioMuted, cursorSoundPack, masterVolume, project.cursorSamples]);

  // Auto-disarm stage overlays when switching away from their respective inspector tabs.
  useEffect(() => {
    if (inspectorSection !== "cursor" && cursorPlacementActive) {
      setCursorPlacementActive(false);
    }
    if (inspectorSection !== "masks" && drawMaskMode !== null) {
      setDrawMaskMode(null);
    }
    if (inspectorSection !== "scene" && cropEditingActive) {
      setCropEditingActive(false);
    }
  }, [inspectorSection, cursorPlacementActive, drawMaskMode, cropEditingActive]);

  // Precompute spring physics & cursor smoothing timelines only when keyframes/samples/presets change.
  const zoomTimeline = useMemo(() => {
    const spring = resolveCameraSpringConfig(springPreset);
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
  const selectedZoomInRange = Boolean(
    selectedZoom && playheadMs >= selectedZoom.startMs && playheadMs <= selectedZoom.endMs
  );
  const selectedClip = clips.find((c) => c.id === selectedClipId) ?? null;
  const selectedMask = masks.find((m) => m.id === selectedMaskId) ?? null;
  const selectedAudio =
    project.timeline.audioRegions.find((a) => a.id === selectedAudioId) ?? null;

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
    if (hoverProgress !== null) {
      hoverAbortRef.current?.abort();
      hoverAbortRef.current = null;
      setHoverProgress(null);
      pushToast("Cancelled UI hover analysis.", "info");
      return;
    }

    const expectedProjectId = project.id;
    const abortController = new AbortController();
    hoverAbortRef.current = abortController;
    let hoverHits: number[] = [];
    let hoverPoints: Array<{ timeMs: number; cx: number; cy: number; source: "hover" }> = [];
    const primaryAsset = project.assets.find((a) => a.kind === "screen" || a.kind === "mixed");
    if (primaryAsset) {
      try {
        setHoverProgress(0.02);
        const blob = await resolveProjectMediaBlob(primaryAsset);
        if (blob && !abortController.signal.aborted && useProjectStore.getState().project.id === expectedProjectId) {
          const durationHintMs = Math.max(primaryAsset.durationMs || 0, totalDurationMs);
          const res = await analyzeMediaBlobHoversWithTargets(
            blob,
            project.cursorSamples,
            (f) => setHoverProgress(Math.max(0.02, f)),
            abortController.signal,
            durationHintMs
          );
          hoverHits = res.timestampsMs;
          hoverPoints = res.hoverPoints;
        }
      } catch {
        // Ignore frame-analysis failures so click-cluster auto-zoom still succeeds cleanly.
        hoverHits = [];
        hoverPoints = [];
      } finally {
        if (hoverAbortRef.current === abortController) {
          hoverAbortRef.current = null;
          setHoverProgress(null);
        }
      }
    }

    if (
      abortController.signal.aborted ||
      useProjectStore.getState().project.id !== expectedProjectId
    ) {
      return;
    }

    const generated = generateAutoZoomRegions({
      cursorSamples: project.cursorSamples,
      hoverTimestampsMs: hoverHits,
      hoverPoints,
      totalDurationMs,
      existingZooms: zooms,
    });

    if (generated.length === 0) {
      pushToast(
        "No distinct UI hover or click clusters detected — click '+ At Playhead' or click directly on the stage to zoom.",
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
    const first = generated[0]!;
    setPlayheadMs(Math.round((first.startMs + Math.min(first.endMs, first.startMs + 450)) * 0.5));
    pushToast(
      `Generated ${generated.length} spring auto-zoom segment${generated.length > 1 ? "s" : ""} (Ctrl/Cmd+Z to undo).`,
      "success"
    );
  };

  const screenAsset =
    project.assets.find((a) => a.kind === "screen" || a.kind === "mixed") ?? null;
  const webcamAsset =
    [...project.assets].reverse().find((a) => a.kind === "webcam") ?? null;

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
    const expectedProjectId = project.id;
    try {
      const { asset } = await importExternalVideoFileToOpfsAsset(file);
      if (useProjectStore.getState().project.id !== expectedProjectId) return;
      addMediaAsset(asset, { appendClip: true });
      const activeSnapshot = useProjectStore.getState().project;
      const saved = await saveProjectToStorage(activeSnapshot);
      if (useProjectStore.getState().project === activeSnapshot) {
        markSaved(saved.updatedAt);
      }
      pushToast(`Imported "${file.name}" via OPFS chunk stream.`, "success");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to import video file.",
        "warning"
      );
    }
  };

  const handleImportWebcamFile = async (file: File) => {
    const expectedProjectId = project.id;
    try {
      const { asset } = await importExternalVideoFileToOpfsAsset(file);
      if (useProjectStore.getState().project.id !== expectedProjectId) return;
      addMediaAsset({ ...asset, kind: "webcam" }, { appendClip: false });
      const activeSnapshot = useProjectStore.getState().project;
      const saved = await saveProjectToStorage(activeSnapshot);
      if (useProjectStore.getState().project === activeSnapshot) {
        markSaved(saved.updatedAt);
      }
      pushToast(`Attached facecam clip "${file.name}".`, "success");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to import facecam video.",
        "warning"
      );
    }
  };

  const renderInspectorTabs = () => (
    <nav className="rs-rail-nav" role="tablist" aria-label="Studio inspector tabs">
      {RAIL_SECTIONS.map((item) => {
        const Icon = item.icon;
        const on = inspectorSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={on}
            className={on ? "on" : undefined}
            onClick={() => setInspectorSection(item.id)}
          >
            <Icon size={12} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  const renderInspectorBody = () => (
    <>
      {selectedClip && (
        <ClipSelectionInspector
          clip={selectedClip}
          canDelete={clips.length > 1}
          onUpdateClip={(patch, opts) => updateClipRegion(selectedClip.id, patch, opts)}
          onSetSpeed={(speed) => setClipSpeed(selectedClip.id, speed)}
          onSplitAtPlayhead={handleSplitAtPlayhead}
          onDeleteClip={() => {
            if (deleteClipAndRipple(selectedClip.id)) {
              pushToast("Removed clip & rippled downstream segments.", "success");
            }
          }}
          onJumpToMs={(ms) => setPlayheadMs(ms)}
          onClose={() => selectRegion({})}
        />
      )}

      {selectedAudio && (
        <AudioSelectionInspector
          audioRegion={selectedAudio}
          onUpdateAudio={(patch, opts) =>
            commitTimelineEdit(
              (draft) => {
                const target = draft.audioRegions.find((r) => r.id === selectedAudio.id);
                if (target) Object.assign(target, patch);
              },
              opts
            )
          }
          onDeleteAudio={() =>
            commitTimelineEdit((draft) => {
              draft.audioRegions = draft.audioRegions.filter((r) => r.id !== selectedAudio.id);
              draft.selectedAudioId = null;
            })
          }
          onJumpToMs={(ms) => setPlayheadMs(ms)}
          onClose={() => selectRegion({})}
        />
      )}

      {inspectorSection === "scene" && (
        <SceneCanvasInspector
          appearance={project.timeline.appearance}
          backendKind={backendKind}
          cropEditingActive={cropEditingActive}
          onToggleCropEditing={() => setCropEditingActive((c) => !c)}
          onSetAspectRatio={setProjectAspectRatio}
          onPatchAppearance={patchAppearance}
        />
      )}

      {inspectorSection === "zoom" && (
        <ZoomInspector
          zooms={zooms}
          selectedZoom={selectedZoom}
          playheadMs={playheadMs}
          totalDurationMs={totalDurationMs}
          sampledZoomAmount={sampledZoom.amount}
          springPreset={springPreset}
          zoomCurvePath={zoomCurvePath}
          hoverProgress={hoverProgress}
          cursorSampleCount={project.cursorSamples.length}
          onAddZoom={() => {
            const created = addZoomRegion({
              startMs: Math.max(0, Math.min(totalDurationMs - 1000, Math.round(playheadMs))),
              endMs: Math.min(totalDurationMs, Math.round(playheadMs) + 2200),
              depth: 1.8,
            });
            if (playheadMs < created.startMs || playheadMs > created.endMs) {
              setPlayheadMs(
                Math.round((created.startMs + Math.min(created.endMs, created.startMs + 450)) * 0.5)
              );
            }
          }}
          onSelectZoom={(id) => selectRegion(id ? { selectedZoomId: id } : {})}
          onUpdateZoom={(id, patch, opts) => updateZoomRegion(id, patch, opts)}
          onDeleteZoom={deleteZoomRegion}
          onJumpToMs={(ms) => setPlayheadMs(ms)}
          onChangeSpringPreset={(zoomSpringPreset) => patchAppearance({ zoomSpringPreset })}
          onRunAutoZoom={() => void handleRunAutoZoom()}
        />
      )}

      {inspectorSection === "cursor" && (
        <CursorInspector
          appearance={project.timeline.appearance}
          cursorSamples={project.cursorSamples}
          playheadMs={playheadMs}
          cursorPlacementActive={cursorPlacementActive}
          onToggleCursorPlacement={() => setCursorPlacementActive((a) => !a)}
          onClearCursorSamples={clearCursorSamples}
          onDeleteClickNear={(tMs) => deleteCursorClickNear(tMs)}
          onJumpToMs={(ms) => setPlayheadMs(ms)}
          onPatchAppearance={patchAppearance}
        />
      )}

      {inspectorSection === "webcam" && (
        <CameraEffectsControls
          appearance={project.timeline.appearance}
          effectStatus={webcamEffectStatus}
          hasWebcam={Boolean(webcamAsset)}
          onUploadWebcam={(file) => void handleImportWebcamFile(file)}
          onRequestRecord={() => setWorkspaceTab("record")}
          onPatchAppearance={patchAppearance}
        />
      )}

      {inspectorSection === "masks" && (
        <div className="space-y-2.5">
          {selectedMask && (
            <MaskSelectionInspector
              mask={selectedMask}
              onUpdateMask={(patch, opts) => updateMaskRegion(selectedMask.id, patch, opts)}
              onDeleteMask={() => deleteMaskRegion(selectedMask.id)}
              onJumpToMs={(ms) => setPlayheadMs(ms)}
              onClose={() => selectRegion({})}
            />
          )}
          <MasksInspectorPanel
            masks={masks}
            selectedMaskId={selectedMaskId}
            playheadMs={playheadMs}
            totalDurationMs={totalDurationMs}
            drawMaskMode={drawMaskMode}
            onToggleDrawMaskMode={(mode) => setDrawMaskMode(mode)}
            onAddMask={(mode) => {
              if (drawMaskMode) {
                setDrawMaskMode(mode);
                return;
              }
              const created = addMaskRegion({
                mode,
                startMs: Math.max(0, Math.round(playheadMs)),
                endMs: Math.min(totalDurationMs, Math.round(playheadMs) + 3000),
              });
              if (playheadMs < created.startMs || playheadMs > created.endMs) {
                setPlayheadMs(created.startMs + 50);
              }
            }}
            onSelectMask={(id) => {
              selectRegion({ selectedMaskId: id });
              const found = masks.find((m) => m.id === id);
              if (found && (playheadMs < found.startMs || playheadMs > found.endMs)) {
                setPlayheadMs(found.startMs + 50);
              }
            }}
            onDeleteMask={deleteMaskRegion}
          />
        </div>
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
            addAudioAssetAndRegion(asset, region, extraCues);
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
    </>
  );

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
        <div className="rs-left-rail-tabs">{renderInspectorTabs()}</div>

        <div className="rs-left-rail-scroll text-xs">{renderInspectorBody()}</div>

        <div className="rs-left-rail-footer">
          <DistriDashBridge variant="rail" />
        </div>
      </aside>

      {/* Mobile / Narrow Viewport Inspector Drawer */}
      {mobileInspectorOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileInspectorOpen(false)}
          />
          <aside
            className="rs-left-rail relative z-10 flex h-full max-w-[90vw]"
            aria-label="Mobile Studio Controls"
          >
            <div className="rs-left-rail-tabs flex items-center justify-between gap-2 pb-1">
              <div className="min-w-0 flex-1">{renderInspectorTabs()}</div>
              <button
                type="button"
                onClick={() => setMobileInspectorOpen(false)}
                aria-label="Close inspector drawer"
                className="rs-icon-btn shrink-0"
              >
                <X size={14} />
              </button>
            </div>
            <div className="rs-left-rail-scroll text-xs">{renderInspectorBody()}</div>
            <div className="rs-left-rail-footer">
              <DistriDashBridge variant="rail" />
            </div>
          </aside>
        </div>
      )}

      {/* Right Workbench: Dotted Stage + Floating Dock + Docked NLE Timeline */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="rs-studio-stage mx-3 mt-2.5 flex min-h-0 flex-1 flex-col">
          {/* Subtle Floating HUD Overlay Pills (Aspect + Focus Hint + Utility Chips) */}
          <div className="pointer-events-none relative z-10 flex items-center justify-between gap-2 px-3.5 pt-3">
            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMobileInspectorOpen(true)}
                className="rs-chip md:hidden"
                aria-label="Open Studio Controls"
              >
                <SlidersHorizontal size={12.5} style={{ color: "var(--rs-accent-text)" }} />
                <span>Controls</span>
              </button>
              <span
                className="rs-chip cursor-default tabular-nums"
                title={`Active compositor backend: ${backendKind.toUpperCase()}`}
              >
                {aspectRatio}
              </span>
              {cropEditingActive ? (
                <span
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
                >
                  Drag edges or corners to crop frame
                </span>
              ) : drawMaskMode ? (
                <span
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
                >
                  Drag on video to draw {drawMaskMode} box
                </span>
              ) : cursorPlacementActive ? (
                <span
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
                >
                  Click video at {formatMmSs(playheadMs)} to drop cursor &amp; ripple
                </span>
              ) : selectedZoom && selectedZoomInRange ? (
                <span
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
                >
                  Drag zoom box · {selectedZoom.depth.toFixed(1)}x ({Math.round(selectedZoom.focus.cx * 100)}%, {Math.round(selectedZoom.focus.cy * 100)}%)
                </span>
              ) : (
                selectedZoom && (
                  <button
                    type="button"
                    onClick={() =>
                      setPlayheadMs(
                        Math.round(
                          (selectedZoom.startMs + Math.min(selectedZoom.endMs, selectedZoom.startMs + 450)) *
                            0.5
                        )
                      )
                    }
                    className="rounded-full px-2.5 py-1 text-[11px] font-semibold hover:underline"
                    style={{ background: "var(--rs-well)", color: "var(--rs-ink-2)" }}
                  >
                    Zoom outside playhead ({formatMmSs(selectedZoom.startMs)}) · Click to seek
                  </button>
                )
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
                onClick={() => setShortcutsOpen(true)}
                className="rs-chip"
                title="Keyboard Shortcuts (?)"
                aria-label="Keyboard Shortcuts"
              >
                <HelpCircle size={12.5} />
                <span className="hidden sm:inline">Shortcuts</span>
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
            selectedZoomActive={selectedZoomInRange}
            selectedZoomDepth={selectedZoom?.depth}
            selectedZoomFocus={selectedZoom?.focus ?? null}
            cursorPlacementActive={cursorPlacementActive}
            drawMaskMode={drawMaskMode}
            cropEditingActive={cropEditingActive}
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
            onDrawMaskQuad={(mode, quad) => {
              addMaskRegion({
                mode,
                startMs: Math.max(0, Math.round(playheadMs)),
                endMs: Math.min(totalDurationMs, Math.round(playheadMs) + 3000),
                quad: [quad[0], quad[1], quad[2], quad[3]],
              });
              setDrawMaskMode(null);
            }}
            onStageClickFocus={(cx, cy, coalesce) => {
              if (selectedZoom && selectedZoomInRange) {
                updateZoomRegion(selectedZoom.id, { focus: { cx, cy } }, { coalesce });
              }
            }}
            onPlaceVirtualClick={(cx, cy) => {
              const t = Math.round(playheadMs);
              appendCursorSamples([
                { tMs: Math.max(0, t - 120), x: cx, y: cy, type: "move", shape: "pointer" },
                { tMs: t, x: cx, y: cy, type: "down", button: "left", shape: "pointer" },
                { tMs: t + 110, x: cx, y: cy, type: "up", button: "left", shape: "pointer" },
              ]);
              if (project.timeline.appearance.cursorMode === "hidden") {
                patchAppearance({ cursorMode: "on-pointer" });
              }
              if (cursorSoundPack !== "off") {
                playInputSoundTrigger(cursorSoundPack, 0.72 * masterVolume, (cx - 0.5) * 1.4, t);
              }
              setCursorPlacementActive(false);
              pushToast(`Added cursor click waypoint at ${formatMmSs(t)}.`, "success");
            }}
            onWebcamDrag={(posX, posY, coalesce) =>
              patchAppearance({ webcamPosX: posX, webcamPosY: posY }, { coalesce })
            }
            onChangeCrop={(cropRect, coalesce) =>
              patchAppearance({ cropRect }, { coalesce })
            }
            onCloseCropEditor={() => setCropEditingActive(false)}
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
                data-tip="Import Clip"
                aria-label="Import Clip"
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus size={14} />
              </button>
              <button
                type="button"
                className="rs-icon-btn"
                data-tip="Add Zoom Segment (Z)"
                aria-label="Add Zoom Segment (Z)"
                onClick={() => {
                  const created = addZoomRegion({
                    startMs: Math.max(0, Math.min(totalDurationMs - 1000, Math.round(playheadMs))),
                    endMs: Math.min(totalDurationMs, Math.round(playheadMs) + 2200),
                  });
                  setInspectorSection("zoom");
                  if (playheadMs < created.startMs || playheadMs > created.endMs) {
                    setPlayheadMs(Math.round((created.startMs + Math.min(created.endMs, created.startMs + 450)) * 0.5));
                  }
                }}
              >
                <ZoomIn size={14} />
              </button>
              <button
                type="button"
                className="rs-icon-btn"
                data-tip="Split Clip at Playhead (S)"
                aria-label="Split Clip at Playhead (S)"
                onClick={handleSplitAtPlayhead}
              >
                <Scissors size={14} />
              </button>
              <button
                type="button"
                className="rs-icon-btn"
                data-tip="Auto-Zoom Clicks & Hovers"
                aria-label="Auto-Zoom Clicks and Hovers"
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
                data-tip="Rewind 2s (J)"
                aria-label="Rewind 2s (J)"
                onClick={() => setPlayheadMs((p) => Math.max(0, p - 2000))}
              >
                <SkipBack size={13} />
              </button>
              <button
                type="button"
                onClick={() => setDemoPlaying((p) => !p)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-white transition-transform hover:scale-105 active:scale-95"
                style={{ background: "var(--rs-grad-candy)", boxShadow: "var(--rs-shadow-candy)" }}
                data-tip={demoPlaying ? "Pause (Space / K)" : "Play (Space / K)"}
                aria-label={demoPlaying ? "Pause Preview" : "Play Preview"}
              >
                {demoPlaying ? <Pause size={13} /> : <Play size={13} />}
              </button>
              <button
                type="button"
                className="rs-icon-btn"
                data-tip="Forward 2s (L)"
                aria-label="Forward 2s (L)"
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
                data-tip="Timestamped Notes (N)"
                aria-label="Timestamped Notes (N)"
                aria-pressed={notesOpen}
                onClick={() => setNotesOpen((o) => !o)}
              >
                <FileText size={14} />
              </button>
              <button
                type="button"
                className="rs-icon-btn hover:text-rose-400"
                data-tip="Delete Selected (Del)"
                aria-label="Delete Selected (Del)"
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
          notes={project.timeline.notes}
          assets={project.assets}
          selectedClipId={selectedClipId}
          selectedZoomId={selectedZoomId}
          selectedMaskId={selectedMaskId}
          selectedAudioId={selectedAudioId}
          selectedCaptionId={selectedCaptionId}
          notesCount={project.timeline.notes.length}
          notesOpen={notesOpen}
          onToggleNotes={() => setNotesOpen((o) => !o)}
          onClearSelection={() => selectRegion({})}
          onSelectClip={(id) => selectRegion({ selectedClipId: id })}
          onSelectZoom={(id) => {
            selectRegion({ selectedZoomId: id });
            setInspectorSection("zoom");
            const found = zooms.find((z) => z.id === id);
            if (found && (playheadMs < found.startMs || playheadMs > found.endMs)) {
              setPlayheadMs(Math.round((found.startMs + Math.min(found.endMs, found.startMs + 450)) * 0.5));
            }
          }}
          onSelectMask={(id) => {
            selectRegion({ selectedMaskId: id });
            setInspectorSection("masks");
            const found = masks.find((m) => m.id === id);
            if (found && (playheadMs < found.startMs || playheadMs > found.endMs)) {
              setPlayheadMs(found.startMs + 50);
            }
          }}
          onSelectAudio={(id) => {
            selectRegion({ selectedAudioId: id });
            setInspectorSection("audio");
            const found = project.timeline.audioRegions.find((a) => a.id === id);
            if (found && (playheadMs < found.startMs || playheadMs > found.endMs)) {
              setPlayheadMs(found.startMs);
            }
          }}
          onSelectCaption={(id) => {
            selectRegion({ selectedCaptionId: id });
            setInspectorSection("captions");
            const found = project.timeline.captionCues.find((c) => c.id === id);
            if (found && (playheadMs < found.startMs || playheadMs > found.endMs)) {
              setPlayheadMs(found.startMs + 20);
            }
          }}
          onSelectNote={(note) => {
            setPlayheadMs(note.timestampMs);
            setNotesOpen(true);
          }}
          onQuickAddZoomAtMs={(startMs) => {
            const safeStart = Math.max(0, Math.min(totalDurationMs - 600, startMs));
            const created = addZoomRegion({
              startMs: safeStart,
              endMs: Math.min(totalDurationMs, safeStart + 2200),
              depth: 1.8,
            });
            setInspectorSection("zoom");
            setPlayheadMs(Math.round((created.startMs + Math.min(created.endMs, created.startMs + 450)) * 0.5));
          }}
          onQuickAddMaskAtMs={(startMs) => {
            const safeStart = Math.max(0, Math.min(totalDurationMs - 600, startMs));
            const created = addMaskRegion({
              mode: "blur",
              startMs: safeStart,
              endMs: Math.min(totalDurationMs, safeStart + 3000),
            });
            setInspectorSection("masks");
            setPlayheadMs(created.startMs + 50);
          }}
          onTrimClipEdge={(clipId, side, nextSourceMs, coalesce) =>
            trimClipEdge(clipId, side, nextSourceMs, { coalesce })
          }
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
          onUpdateAudioSpan={(id, startMs, endMs, coalesce, edge) =>
            commitTimelineEdit(
              (draft) => {
                const a = draft.audioRegions.find((item) => item.id === id);
                if (!a) return;
                if (edge === "left") {
                  const maxLeftShift = a.sourceStartMs ?? 0;
                  const delta = Math.max(-maxLeftShift, startMs - a.startMs);
                  a.sourceStartMs = Math.max(0, (a.sourceStartMs ?? 0) + delta);
                  a.startMs = Math.max(0, a.startMs + delta);
                  a.endMs = Math.max(a.startMs + 200, endMs);
                } else {
                  a.startMs = startMs;
                  a.endMs = endMs;
                }
              },
              { coalesce }
            )
          }
          onUpdateCaptionSpan={(id, startMs, endMs, coalesce) =>
            commitTimelineEdit(
              (draft) => {
                const c = draft.captionCues.find((item) => item.id === id);
                if (c) {
                  const prevStart = c.startMs;
                  const prevSpan = Math.max(1, c.endMs - c.startMs);
                  const nextSpan = Math.max(1, endMs - startMs);
                  const scale = nextSpan / prevSpan;
                  c.words = c.words.map((w) => ({
                    ...w,
                    startMs: Math.round(startMs + (w.startMs - prevStart) * scale),
                    endMs: Math.round(
                      Math.max(
                        startMs + (w.startMs - prevStart) * scale + 1,
                        startMs + (w.endMs - prevStart) * scale
                      )
                    ),
                  }));
                  c.startMs = startMs;
                  c.endMs = endMs;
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

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
