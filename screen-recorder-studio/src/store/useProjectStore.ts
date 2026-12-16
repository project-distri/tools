/**
 * @module store/useProjectStore
 *
 * Authoritative Zustand project store wrapping `StudioProject`, `EditorHistoryStack`
 * (`3,000`-entry interned undo/redo), selection tracking, and non-destructive timeline mutations
 * (split clip, ripple delete, clip speed, zoom regions, privacy masks, notes, appearance).
 */
import { create } from "zustand";
import {
  createEmptyProject,
  createProjectId,
  parseAndNormalizeProject,
  type AspectRatio,
  type CanvasAppearance,
  type ClipRegion,
  type CursorSample,
  type MaskRegion,
  type StudioMediaAsset,
  type StudioNote,
  type StudioProject,
  type ZoomRegion,
} from "../schema/project";
import {
  clampSpanAgainstNeighbours,
  closeClipGaps,
  rippleRegionAnchors,
  rippleRegions,
  setClipSpeedAndPack,
  splitClipAtTime,
} from "../schema/spanMath";
import {
  createEditorHistoryStack,
  recordEditorHistorySnapshot,
  redoEditorHistoryStack,
  resetEditorHistoryStack,
  undoEditorHistoryStack,
  type EditorHistorySnapshot,
  type EditorHistoryStack,
} from "./history";

export interface TimelineSelection {
  selectedClipId: string | null;
  selectedZoomId: string | null;
  selectedMaskId: string | null;
  selectedAudioId: string | null;
  selectedCaptionId: string | null;
}

interface ProjectStoreState extends TimelineSelection {
  project: StudioProject;
  dirty: boolean;
  lastSavedAt: number | null;
  history: EditorHistoryStack;
  canUndo: boolean;
  canRedo: boolean;
  historyCount: number;

  loadProject: (rawOrProject: unknown, opts?: { markSaved?: boolean }) => StudioProject;
  newEmptyProject: (title?: string) => StudioProject;
  renameProject: (title: string) => void;
  markSaved: (savedAt?: number) => void;

  /** Attach an imported or recorded media asset (and append its default full-length ClipRegion). */
  addMediaAsset: (
    asset: StudioMediaAsset,
    options?: { appendClip?: boolean; cursorSamples?: CursorSample[] }
  ) => ClipRegion | null;

  /** Append recorded or companion extension pointer telemetry sorted chronologically. */
  appendCursorSamples: (samples: CursorSample[]) => void;

  /** Commit an arbitrary timeline mutation atomically to the 3,000-entry undo stack. */
  commitTimelineEdit: (
    updater: (draft: EditorHistorySnapshot) => void,
    options?: { coalesce?: boolean; ignoreSelectionOnly?: boolean }
  ) => void;

  splitClipAt: (timeMs: number) => boolean;
  deleteClipAndRipple: (clipId: string) => boolean;
  setClipSpeed: (clipId: string, speed: number) => boolean;

  addZoomRegion: (region?: Partial<ZoomRegion>) => ZoomRegion;
  updateZoomRegion: (
    id: string,
    patch: Partial<ZoomRegion>,
    options?: { coalesce?: boolean }
  ) => void;
  deleteZoomRegion: (id: string) => void;

  addMaskRegion: (region?: Partial<MaskRegion>) => MaskRegion;
  deleteMaskRegion: (id: string) => void;

  addOrUpdateNote: (timestampMs: number, markdown: string, noteId?: string) => StudioNote;
  deleteNote: (noteId: string) => void;

  setAspectRatio: (ratio: AspectRatio) => void;
  patchAppearance: (patch: Partial<CanvasAppearance>, options?: { coalesce?: boolean }) => void;

  selectRegion: (selection: Partial<TimelineSelection>) => void;
  undo: () => boolean;
  redo: () => boolean;
}

function snapshotFromProject(
  project: StudioProject,
  selection: TimelineSelection
): EditorHistorySnapshot {
  return {
    clipRegions: project.timeline.clipRegions,
    zoomRegions: project.timeline.zoomRegions,
    maskRegions: project.timeline.maskRegions,
    audioRegions: project.timeline.audioRegions,
    captionCues: project.timeline.captionCues,
    notes: project.timeline.notes,
    appearance: project.timeline.appearance,
    selectedClipId: selection.selectedClipId,
    selectedZoomId: selection.selectedZoomId,
    selectedMaskId: selection.selectedMaskId,
    selectedAudioId: selection.selectedAudioId,
    selectedCaptionId: selection.selectedCaptionId,
  };
}

function emptySelection(): TimelineSelection {
  return {
    selectedClipId: null,
    selectedZoomId: null,
    selectedMaskId: null,
    selectedAudioId: null,
    selectedCaptionId: null,
  };
}

function applySnapshotToState(
  prevProject: StudioProject,
  snapshot: EditorHistorySnapshot
): { project: StudioProject; selection: TimelineSelection } {
  return {
    project: {
      ...prevProject,
      updatedAt: Date.now(),
      timeline: {
        clipRegions: snapshot.clipRegions,
        zoomRegions: snapshot.zoomRegions,
        maskRegions: snapshot.maskRegions,
        audioRegions: snapshot.audioRegions,
        captionCues: snapshot.captionCues,
        notes: snapshot.notes,
        appearance: snapshot.appearance,
      },
    },
    selection: {
      selectedClipId: snapshot.selectedClipId,
      selectedZoomId: snapshot.selectedZoomId,
      selectedMaskId: snapshot.selectedMaskId,
      selectedAudioId: snapshot.selectedAudioId,
      selectedCaptionId: snapshot.selectedCaptionId,
    },
  };
}

function computeTimelineTotalMs(clips: ClipRegion[], fallbackMs = 18_000): number {
  if (clips.length === 0) return fallbackMs;
  return clips.reduce((max, c) => Math.max(max, c.endMs), 0);
}

const initialProject = createEmptyProject("Product Launch Demo");
const initialHistory = createEditorHistoryStack();
recordEditorHistorySnapshot(
  initialHistory,
  snapshotFromProject(initialProject, emptySelection())
);

export const useProjectStore = create<ProjectStoreState>((set, get) => ({
  project: initialProject,
  dirty: false,
  lastSavedAt: initialProject.updatedAt,
  history: initialHistory,
  canUndo: false,
  canRedo: false,
  historyCount: 0,
  ...emptySelection(),

  loadProject: (rawOrProject, opts) => {
    const parsed = parseAndNormalizeProject(rawOrProject);
    const sel = emptySelection();
    const stack = createEditorHistoryStack();
    recordEditorHistorySnapshot(stack, snapshotFromProject(parsed, sel));
    set({
      project: parsed,
      dirty: !(opts?.markSaved ?? true),
      lastSavedAt: opts?.markSaved === false ? null : parsed.updatedAt,
      history: stack,
      canUndo: false,
      canRedo: false,
      historyCount: 0,
      ...sel,
    });
    return parsed;
  },

  newEmptyProject: (title = "Untitled Demo Recording") => {
    const fresh = createEmptyProject(title);
    const sel = emptySelection();
    const stack = get().history;
    resetEditorHistoryStack(stack);
    recordEditorHistorySnapshot(stack, snapshotFromProject(fresh, sel));
    set({
      project: fresh,
      dirty: false,
      lastSavedAt: fresh.updatedAt,
      canUndo: false,
      canRedo: false,
      historyCount: 0,
      ...sel,
    });
    return fresh;
  },

  renameProject: (title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    set((s) => ({
      project: { ...s.project, title: trimmed, updatedAt: Date.now() },
      dirty: true,
    }));
  },

  markSaved: (savedAt = Date.now()) => {
    set({ dirty: false, lastSavedAt: savedAt });
  },

  addMediaAsset: (asset, options) => {
    const appendClip =
      options?.appendClip ?? (asset.kind === "screen" || asset.kind === "mixed");
    const s = get();
    const existingEnd = computeTimelineTotalMs(s.project.timeline.clipRegions, 0);
    const durationMs = Math.max(250, asset.durationMs || 18_000);
    let createdClip: ClipRegion | null = null;

    const nextAssets = [...s.project.assets, asset];
    const nextCursor = options?.cursorSamples
      ? [...s.project.cursorSamples, ...options.cursorSamples]
      : s.project.cursorSamples;

    set((curr) => ({
      project: {
        ...curr.project,
        assets: nextAssets,
        cursorSamples: nextCursor,
        updatedAt: Date.now(),
      },
      dirty: true,
    }));

    if (appendClip) {
      get().commitTimelineEdit((draft) => {
        createdClip = {
          id: createProjectId("clip"),
          assetId: asset.id,
          startMs: existingEnd,
          endMs: existingEnd + durationMs,
          sourceStartMs: 0,
          sourceEndMs: durationMs,
          sourceMinMs: 0,
          sourceMaxMs: durationMs,
          speed: 1,
          muted: false,
          gain: 1,
          showSourceAudio: true,
        };
        draft.clipRegions = closeClipGaps([...draft.clipRegions, createdClip]);
        draft.selectedClipId = createdClip.id;
      });
    }

    return createdClip;
  },

  appendCursorSamples: (samples) => {
    if (samples.length === 0) return;
    set((curr) => ({
      project: {
        ...curr.project,
        cursorSamples: [...curr.project.cursorSamples, ...samples].sort(
          (a, b) => a.tMs - b.tMs
        ),
        updatedAt: Date.now(),
      },
      dirty: true,
    }));
  },

  commitTimelineEdit: (updater, options) => {
    const state = get();
    const baseSnapshot = globalThis.structuredClone(
      snapshotFromProject(state.project, {
        selectedClipId: state.selectedClipId,
        selectedZoomId: state.selectedZoomId,
        selectedMaskId: state.selectedMaskId,
        selectedAudioId: state.selectedAudioId,
        selectedCaptionId: state.selectedCaptionId,
      })
    );

    updater(baseSnapshot);

    const recordResult = recordEditorHistorySnapshot(state.history, baseSnapshot, {
      coalesce: options?.coalesce,
      ignoreSelectionOnly: options?.ignoreSelectionOnly,
    });

    const applied = applySnapshotToState(state.project, baseSnapshot);
    set({
      project: applied.project,
      ...applied.selection,
      dirty: recordResult === "recorded" || options?.coalesce ? true : state.dirty,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      historyCount: state.history.past.length,
    });
  },

  splitClipAt: (timeMs) => {
    let split = false;
    get().commitTimelineEdit((draft) => {
      const beforeCount = draft.clipRegions.length;
      const nextClips = splitClipAtTime(draft.clipRegions, timeMs, () => createProjectId("clip"));
      if (nextClips.length > beforeCount) {
        draft.clipRegions = nextClips;
        split = true;
      }
    });
    return split;
  },

  deleteClipAndRipple: (clipId) => {
    let removed = false;
    get().commitTimelineEdit((draft) => {
      if (draft.clipRegions.length <= 1) return;
      const before = draft.clipRegions;
      const filtered = before.filter((c) => c.id !== clipId);
      if (filtered.length === before.length) return;
      const after = closeClipGaps(filtered);
      draft.clipRegions = after;
      draft.zoomRegions = rippleRegions(draft.zoomRegions, before, after);
      draft.maskRegions = rippleRegions(draft.maskRegions, before, after);
      draft.audioRegions = rippleRegionAnchors(draft.audioRegions, before, after);
      draft.captionCues = rippleRegions(draft.captionCues, before, after);
      if (draft.selectedClipId === clipId) {
        draft.selectedClipId = after[0]?.id ?? null;
      }
      removed = true;
    });
    return removed;
  },

  setClipSpeed: (clipId, speed) => {
    let changed = false;
    get().commitTimelineEdit((draft) => {
      const before = draft.clipRegions;
      const after = setClipSpeedAndPack(before, clipId, speed);
      const targetBefore = before.find((c) => c.id === clipId);
      const targetAfter = after.find((c) => c.id === clipId);
      if (!targetBefore || !targetAfter || targetBefore.speed === targetAfter.speed) return;
      draft.clipRegions = after;
      draft.zoomRegions = rippleRegions(draft.zoomRegions, before, after);
      draft.maskRegions = rippleRegions(draft.maskRegions, before, after);
      draft.audioRegions = rippleRegionAnchors(draft.audioRegions, before, after);
      draft.captionCues = rippleRegions(draft.captionCues, before, after);
      changed = true;
    });
    return changed;
  },

  addZoomRegion: (region) => {
    const clips = get().project.timeline.clipRegions;
    const maxMs = Math.max(2000, computeTimelineTotalMs(clips, 18_000));
    const startMs = Math.max(0, Math.min(maxMs - 500, region?.startMs ?? 1500));
    const endMs = Math.max(startMs + 400, Math.min(maxMs, region?.endMs ?? startMs + 2200));

    const item: ZoomRegion = {
      id: region?.id ?? createProjectId("zoom"),
      startMs,
      endMs,
      depth: region?.depth ?? 1.8,
      focus: region?.focus ?? { cx: 0.5, cy: 0.5 },
      mode: region?.mode ?? "manual",
      focusSpace: region?.focusSpace ?? "source",
    };

    get().commitTimelineEdit((draft) => {
      const others = draft.zoomRegions.map((z) => ({ start: z.startMs, end: z.endMs }));
      const clamped = clampSpanAgainstNeighbours(
        { start: item.startMs, end: item.endMs },
        others,
        { start: item.startMs, end: item.startMs }
      );
      if (clamped.end - clamped.start >= 250) {
        item.startMs = Math.round(clamped.start);
        item.endMs = Math.round(clamped.end);
      }
      draft.zoomRegions = [...draft.zoomRegions, item].sort((a, b) => a.startMs - b.startMs);
      draft.selectedZoomId = item.id;
      draft.selectedMaskId = null;
    });
    return item;
  },

  updateZoomRegion: (id, patch, options) => {
    get().commitTimelineEdit(
      (draft) => {
        const existing = draft.zoomRegions.find((z) => z.id === id);
        if (!existing) return;
        const nextStart = patch.startMs ?? existing.startMs;
        const nextEnd = patch.endMs ?? existing.endMs;
        const others = draft.zoomRegions
          .filter((z) => z.id !== id)
          .map((z) => ({ start: z.startMs, end: z.endMs }));
        const clamped = clampSpanAgainstNeighbours(
          { start: nextStart, end: Math.max(nextStart + 150, nextEnd) },
          others,
          { start: existing.startMs, end: existing.endMs }
        );
        draft.zoomRegions = draft.zoomRegions.map((z) =>
          z.id === id
            ? {
                ...z,
                ...patch,
                startMs: Math.round(clamped.start),
                endMs: Math.round(Math.max(clamped.start + 150, clamped.end)),
              }
            : z
        );
      },
      { coalesce: options?.coalesce }
    );
  },

  deleteZoomRegion: (id) => {
    get().commitTimelineEdit((draft) => {
      draft.zoomRegions = draft.zoomRegions.filter((z) => z.id !== id);
      if (draft.selectedZoomId === id) draft.selectedZoomId = null;
    });
  },

  addMaskRegion: (region) => {
    const clips = get().project.timeline.clipRegions;
    const maxMs = Math.max(2000, computeTimelineTotalMs(clips, 18_000));
    const startMs = Math.max(0, Math.min(maxMs - 400, region?.startMs ?? 2000));
    const endMs = Math.max(startMs + 400, Math.min(maxMs, region?.endMs ?? startMs + 2500));

    const item: MaskRegion = {
      id: region?.id ?? createProjectId("mask"),
      startMs,
      endMs,
      mode: region?.mode ?? "blur",
      intensity: region?.intensity ?? 0.75,
      color: region?.color ?? "#09090b",
      quad: region?.quad ?? [
        { x: 0.35, y: 0.35 },
        { x: 0.65, y: 0.35 },
        { x: 0.65, y: 0.65 },
        { x: 0.35, y: 0.65 },
      ],
    };

    get().commitTimelineEdit((draft) => {
      draft.maskRegions = [...draft.maskRegions, item].sort((a, b) => a.startMs - b.startMs);
      draft.selectedMaskId = item.id;
      draft.selectedZoomId = null;
    });
    return item;
  },

  deleteMaskRegion: (id) => {
    get().commitTimelineEdit((draft) => {
      draft.maskRegions = draft.maskRegions.filter((m) => m.id !== id);
      if (draft.selectedMaskId === id) draft.selectedMaskId = null;
    });
  },

  addOrUpdateNote: (timestampMs, markdown, noteId) => {
    const id = noteId ?? createProjectId("note");
    const entry: StudioNote = {
      id,
      timestampMs: Math.max(0, Math.round(timestampMs)),
      markdown,
      updatedAt: Date.now(),
    };
    get().commitTimelineEdit((draft) => {
      const idx = draft.notes.findIndex((n) => n.id === id);
      if (idx >= 0) {
        draft.notes = draft.notes.map((n) => (n.id === id ? entry : n));
      } else {
        draft.notes = [...draft.notes, entry].sort((a, b) => a.timestampMs - b.timestampMs);
      }
    });
    return entry;
  },

  deleteNote: (noteId) => {
    get().commitTimelineEdit((draft) => {
      draft.notes = draft.notes.filter((n) => n.id !== noteId);
    });
  },

  setAspectRatio: (aspectRatio) => {
    get().commitTimelineEdit((draft) => {
      draft.appearance = { ...draft.appearance, aspectRatio };
    });
  },

  patchAppearance: (patch, options) => {
    get().commitTimelineEdit(
      (draft) => {
        draft.appearance = { ...draft.appearance, ...patch };
      },
      { coalesce: options?.coalesce }
    );
  },

  selectRegion: (selection) => {
    get().commitTimelineEdit(
      (draft) => {
        if ("selectedClipId" in selection) draft.selectedClipId = selection.selectedClipId ?? null;
        if ("selectedZoomId" in selection) draft.selectedZoomId = selection.selectedZoomId ?? null;
        if ("selectedMaskId" in selection) draft.selectedMaskId = selection.selectedMaskId ?? null;
        if ("selectedAudioId" in selection) draft.selectedAudioId = selection.selectedAudioId ?? null;
        if ("selectedCaptionId" in selection)
          draft.selectedCaptionId = selection.selectedCaptionId ?? null;
      },
      { ignoreSelectionOnly: true }
    );
  },

  undo: () => {
    const state = get();
    const fallback = snapshotFromProject(state.project, {
      selectedClipId: state.selectedClipId,
      selectedZoomId: state.selectedZoomId,
      selectedMaskId: state.selectedMaskId,
      selectedAudioId: state.selectedAudioId,
      selectedCaptionId: state.selectedCaptionId,
    });
    const prev = undoEditorHistoryStack(state.history, fallback);
    if (!prev) return false;
    const applied = applySnapshotToState(state.project, prev);
    set({
      project: applied.project,
      ...applied.selection,
      dirty: true,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      historyCount: state.history.past.length,
    });
    return true;
  },

  redo: () => {
    const state = get();
    const fallback = snapshotFromProject(state.project, {
      selectedClipId: state.selectedClipId,
      selectedZoomId: state.selectedZoomId,
      selectedMaskId: state.selectedMaskId,
      selectedAudioId: state.selectedAudioId,
      selectedCaptionId: state.selectedCaptionId,
    });
    const next = redoEditorHistoryStack(state.history, fallback);
    if (!next) return false;
    const applied = applySnapshotToState(state.project, next);
    set({
      project: applied.project,
      ...applied.selection,
      dirty: true,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      historyCount: state.history.past.length,
    });
    return true;
  },
}));
