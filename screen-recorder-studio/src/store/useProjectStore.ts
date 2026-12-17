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
  type AudioRegion,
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
  rippleCaptionCues,
  rippleRegionAnchors,
  rippleRegions,
  setClipSpeedAndPack,
  spansOverlap,
  splitClipAtTime,
  trimClipEdgeAndPack,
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

/** Currently selected region IDs across every timeline track. */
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

  /** Attach an audio asset + its timeline region (and optional aligned captions) atomically. */
  addAudioAssetAndRegion: (
    asset: StudioMediaAsset,
    region: AudioRegion,
    extraCues?: StudioProject["timeline"]["captionCues"]
  ) => void;

  /** Append recorded or companion extension pointer telemetry sorted chronologically. */
  appendCursorSamples: (samples: CursorSample[]) => void;

  /** Removes all recorded or manual cursor telemetry samples from the active project. */
  clearCursorSamples: () => void;
  /** Removes a specific cursor click sequence matching `timestampMs` cleanly. */
  deleteCursorClickNear: (timestampMs: number, windowMs?: number) => void;

  /** Commit an arbitrary timeline mutation atomically to the 3,000-entry undo stack. */
  commitTimelineEdit: (
    updater: (draft: EditorHistorySnapshot) => void,
    options?: { coalesce?: boolean; ignoreSelectionOnly?: boolean }
  ) => void;

  splitClipAt: (timeMs: number) => boolean;
  trimClipEdge: (
    clipId: string,
    side: "left" | "right",
    nextSourceMs: number,
    options?: { coalesce?: boolean }
  ) => void;
  deleteClipAndRipple: (clipId: string) => boolean;
  setClipSpeed: (clipId: string, speed: number) => boolean;
  updateClipRegion: (
    id: string,
    patch: Partial<Pick<ClipRegion, "muted" | "gain" | "showSourceAudio">>,
    options?: { coalesce?: boolean }
  ) => void;

  addZoomRegion: (region?: Partial<ZoomRegion>) => ZoomRegion;
  updateZoomRegion: (
    id: string,
    patch: Partial<ZoomRegion>,
    options?: { coalesce?: boolean }
  ) => void;
  deleteZoomRegion: (id: string) => void;

  addMaskRegion: (region?: Partial<MaskRegion>) => MaskRegion;
  updateMaskRegion: (
    id: string,
    patch: Partial<MaskRegion>,
    options?: { coalesce?: boolean }
  ) => void;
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
    assets: project.assets,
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
      assets: snapshot.assets ?? prevProject.assets,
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

    const nextAssets = [...s.project.assets, asset];
    const nextCursor = options?.cursorSamples
      ? [...s.project.cursorSamples, ...options.cursorSamples]
          .filter((c) => Number.isFinite(c.tMs) && Number.isFinite(c.x) && Number.isFinite(c.y))
          .sort((a, b) => a.tMs - b.tMs)
      : s.project.cursorSamples;

    set((curr) => {
      if (!appendClip) {
        if (curr.history.current) {
          curr.history.current = { ...curr.history.current, assets: nextAssets };
        }
        curr.history.past = curr.history.past.map((snap) =>
          snap.assets ? { ...snap, assets: [...snap.assets, asset] } : snap
        );
      }
      return {
        project: {
          ...curr.project,
          assets: nextAssets,
          cursorSamples: nextCursor,
          updatedAt: Date.now(),
        },
        dirty: true,
      };
    });

    if (!appendClip) return null;

    const nextClip: ClipRegion = {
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
    get().commitTimelineEdit((draft) => {
      draft.clipRegions = closeClipGaps([...draft.clipRegions, { ...nextClip }]);
      draft.selectedClipId = nextClip.id;
      draft.selectedZoomId = null;
      draft.selectedMaskId = null;
      draft.selectedAudioId = null;
      draft.selectedCaptionId = null;
    });

    return { ...nextClip };
  },

  addAudioAssetAndRegion: (asset, region, extraCues) => {
    get().commitTimelineEdit((draft) => {
      draft.assets = [...(draft.assets ?? []), globalThis.structuredClone(asset)];
      draft.audioRegions.push(globalThis.structuredClone(region));
      if (extraCues && extraCues.length > 0) {
        draft.captionCues = [
          ...draft.captionCues,
          ...globalThis.structuredClone(extraCues),
        ].sort((a, b) => a.startMs - b.startMs);
      }
      draft.selectedAudioId = region.id;
      draft.selectedClipId = null;
      draft.selectedZoomId = null;
      draft.selectedMaskId = null;
      draft.selectedCaptionId = null;
    });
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

  clearCursorSamples: () => {
    set((curr) => ({
      project: {
        ...curr.project,
        cursorSamples: [],
        updatedAt: Date.now(),
      },
      dirty: true,
    }));
  },

  deleteCursorClickNear: (timestampMs, windowMs = 150) => {
    set((curr) => ({
      project: {
        ...curr.project,
        cursorSamples: curr.project.cursorSamples.filter(
          (s) => Math.abs(s.tMs - timestampMs) > windowMs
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

  trimClipEdge: (clipId, side, nextSourceMs, options) => {
    const state = get();
    const before = state.project.timeline.clipRegions;
    if (!before.some((c) => c.id === clipId)) return;
    const nextClips = trimClipEdgeAndPack(before, clipId, side, nextSourceMs);
    const nextZooms = rippleRegions(state.project.timeline.zoomRegions, before, nextClips);
    const nextMasks = rippleRegions(state.project.timeline.maskRegions, before, nextClips);
    const nextAudio = rippleRegionAnchors(state.project.timeline.audioRegions, before, nextClips);
    const nextCaptions = rippleCaptionCues(state.project.timeline.captionCues, before, nextClips);

    const snapshot: EditorHistorySnapshot = {
      ...snapshotFromProject(state.project, {
        selectedClipId: state.selectedClipId,
        selectedZoomId:
          state.selectedZoomId && nextZooms.some((z) => z.id === state.selectedZoomId)
            ? state.selectedZoomId
            : null,
        selectedMaskId:
          state.selectedMaskId && nextMasks.some((m) => m.id === state.selectedMaskId)
            ? state.selectedMaskId
            : null,
        selectedAudioId: state.selectedAudioId,
        selectedCaptionId:
          state.selectedCaptionId && nextCaptions.some((c) => c.id === state.selectedCaptionId)
            ? state.selectedCaptionId
            : null,
      }),
      clipRegions: nextClips,
      zoomRegions: nextZooms,
      maskRegions: nextMasks,
      audioRegions: nextAudio,
      captionCues: nextCaptions,
    };
    const recordResult = recordEditorHistorySnapshot(state.history, snapshot, {
      coalesce: options?.coalesce,
    });
    const applied = applySnapshotToState(state.project, snapshot);
    set({
      project: applied.project,
      ...applied.selection,
      dirty: recordResult === "recorded" || options?.coalesce ? true : state.dirty,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      historyCount: state.history.past.length,
    });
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
      draft.captionCues = rippleCaptionCues(draft.captionCues, before, after);
      if (draft.selectedClipId === clipId) {
        draft.selectedClipId = after[0]?.id ?? null;
      }
      if (draft.selectedZoomId && !draft.zoomRegions.some((z) => z.id === draft.selectedZoomId)) {
        draft.selectedZoomId = null;
      }
      if (draft.selectedMaskId && !draft.maskRegions.some((m) => m.id === draft.selectedMaskId)) {
        draft.selectedMaskId = null;
      }
      if (draft.selectedAudioId && !draft.audioRegions.some((a) => a.id === draft.selectedAudioId)) {
        draft.selectedAudioId = null;
      }
      if (draft.selectedCaptionId && !draft.captionCues.some((c) => c.id === draft.selectedCaptionId)) {
        draft.selectedCaptionId = null;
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
      draft.captionCues = rippleCaptionCues(draft.captionCues, before, after);
      if (draft.selectedZoomId && !draft.zoomRegions.some((z) => z.id === draft.selectedZoomId)) {
        draft.selectedZoomId = null;
      }
      if (draft.selectedMaskId && !draft.maskRegions.some((m) => m.id === draft.selectedMaskId)) {
        draft.selectedMaskId = null;
      }
      if (draft.selectedAudioId && !draft.audioRegions.some((a) => a.id === draft.selectedAudioId)) {
        draft.selectedAudioId = null;
      }
      if (draft.selectedCaptionId && !draft.captionCues.some((c) => c.id === draft.selectedCaptionId)) {
        draft.selectedCaptionId = null;
      }
      changed = true;
    });
    return changed;
  },

  addZoomRegion: (region) => {
    const clips = get().project.timeline.clipRegions;
    const maxMs = Math.max(2000, computeTimelineTotalMs(clips, 18_000));
    const desiredStart = Math.max(0, Math.min(maxMs - 250, Math.round(region?.startMs ?? 1500)));
    const desiredDur = Math.max(250, Math.round((region?.endMs ?? desiredStart + 2200) - desiredStart));

    let chosenItem: ZoomRegion | null = null;
    get().commitTimelineEdit((draft) => {
      const existing = [...draft.zoomRegions].sort((a, b) => a.startMs - b.startMs);
      // Compute all free non-overlapping gaps >= 250ms across [0, maxMs].
      const freeGaps: Array<{ start: number; end: number }> = [];
      let cursor = 0;
      for (const z of existing) {
        if (z.startMs - cursor >= 250) {
          freeGaps.push({ start: cursor, end: z.startMs });
        }
        cursor = Math.max(cursor, z.endMs);
      }
      if (maxMs - cursor >= 250) {
        freeGaps.push({ start: cursor, end: maxMs });
      }

      if (freeGaps.length === 0) {
        const blocker =
          existing.find((z) => desiredStart >= z.startMs && desiredStart < z.endMs) ?? existing[0];
        if (blocker) {
          draft.selectedZoomId = blocker.id;
          draft.selectedMaskId = null;
          draft.selectedClipId = null;
          draft.selectedAudioId = null;
          draft.selectedCaptionId = null;
          chosenItem = { ...blocker, focus: { ...blocker.focus } };
        }
        return;
      }

      const candEnd = Math.min(maxMs, desiredStart + desiredDur);
      const exactOverlap = existing.some((z) => spansOverlap(z, { startMs: desiredStart, endMs: candEnd }));
      let startMs = desiredStart;
      let endMs = candEnd;
      if (exactOverlap) {
        // Pick free gap containing desiredStart (tail truncated to gap end) or closest >= 250ms gap.
        let bestGap = freeGaps.find((g) => desiredStart >= g.start && g.end - desiredStart >= 250);
        if (!bestGap) {
          bestGap = freeGaps.reduce((best, cur) => {
            const curDist =
              desiredStart < cur.start
                ? cur.start - desiredStart
                : desiredStart > cur.end
                  ? desiredStart - cur.end
                  : 0;
            const bestDist =
              desiredStart < best.start
                ? best.start - desiredStart
                : desiredStart > best.end
                  ? desiredStart - best.end
                  : 0;
            return curDist < bestDist ? cur : best;
          });
        }
        startMs = Math.max(bestGap.start, Math.min(desiredStart, bestGap.end - 250));
        endMs = Math.min(bestGap.end, startMs + desiredDur);
      }

      const item: ZoomRegion = {
        id: region?.id ?? createProjectId("zoom"),
        startMs: Math.round(startMs),
        endMs: Math.round(endMs),
        depth: region?.depth ?? 1.8,
        focus: region?.focus ? { ...region.focus } : { cx: 0.5, cy: 0.5 },
        mode: region?.mode ?? "manual",
        focusSpace: region?.focusSpace ?? "source",
      };
      draft.zoomRegions = [...draft.zoomRegions, item].sort((a, b) => a.startMs - b.startMs);
      draft.selectedZoomId = item.id;
      draft.selectedMaskId = null;
      draft.selectedClipId = null;
      draft.selectedAudioId = null;
      draft.selectedCaptionId = null;
      chosenItem = { ...item, focus: { ...item.focus } };
    });

    return (
      chosenItem ?? {
        id: region?.id ?? createProjectId("zoom"),
        startMs: desiredStart,
        endMs: Math.min(maxMs, desiredStart + desiredDur),
        depth: region?.depth ?? 1.8,
        focus: region?.focus ? { ...region.focus } : { cx: 0.5, cy: 0.5 },
        mode: region?.mode ?? "manual",
        focusSpace: region?.focusSpace ?? "source",
      }
    );
  },

  updateZoomRegion: (id, patch, options) => {
    const state = get();
    const existing = state.project.timeline.zoomRegions.find((z) => z.id === id);
    if (!existing) return;
    const rawStart = patch.startMs ?? existing.startMs;
    const rawEnd = patch.endMs ?? existing.endMs;
    const others = state.project.timeline.zoomRegions
      .filter((z) => z.id !== id)
      .map((z) => ({ start: z.startMs, end: z.endMs }));
    // Clamp requested span against neighbours first so minimum duration never pierces into adjacent zooms.
    const clamped = clampSpanAgainstNeighbours(
      { start: Math.min(rawStart, rawEnd), end: Math.max(rawStart, rawEnd) },
      others,
      { start: existing.startMs, end: existing.endMs }
    );
    const minGap = 150;
    let finalStart = Math.round(clamped.start);
    let finalEnd = Math.round(clamped.end);
    if (finalEnd - finalStart < minGap) {
      const rightWall = others
        .filter((o) => o.start >= existing.endMs)
        .reduce((m, o) => Math.min(m, o.start), Infinity);
      const leftWall = others
        .filter((o) => o.end <= existing.startMs)
        .reduce((m, o) => Math.max(m, o.end), 0);
      if (finalStart + minGap <= rightWall) {
        finalEnd = finalStart + minGap;
      } else if (finalEnd - minGap >= leftWall) {
        finalStart = finalEnd - minGap;
      } else {
        finalStart = existing.startMs;
        finalEnd = existing.endMs;
      }
      const rechecked = clampSpanAgainstNeighbours(
        { start: finalStart, end: finalEnd },
        others,
        { start: existing.startMs, end: existing.endMs }
      );
      finalStart = Math.round(rechecked.start);
      finalEnd = Math.round(rechecked.end);
    }
    const nextZooms = state.project.timeline.zoomRegions.map((z) =>
      z.id === id
        ? {
            ...z,
            ...patch,
            focus: patch.focus ? { ...patch.focus } : { ...z.focus },
            startMs: finalStart,
            endMs: finalEnd,
          }
        : z
    );
    const snapshot: EditorHistorySnapshot = {
      ...snapshotFromProject(state.project, {
        selectedClipId: state.selectedClipId,
        selectedZoomId: state.selectedZoomId,
        selectedMaskId: state.selectedMaskId,
        selectedAudioId: state.selectedAudioId,
        selectedCaptionId: state.selectedCaptionId,
      }),
      zoomRegions: nextZooms,
    };
    const recordResult = recordEditorHistorySnapshot(state.history, snapshot, {
      coalesce: options?.coalesce,
    });
    const applied = applySnapshotToState(state.project, snapshot);
    set({
      project: applied.project,
      ...applied.selection,
      dirty: recordResult === "recorded" || options?.coalesce ? true : state.dirty,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      historyCount: state.history.past.length,
    });
  },

  updateClipRegion: (id, patch, options) => {
    const state = get();
    if (!state.project.timeline.clipRegions.some((c) => c.id === id)) return;
    const nextClips = state.project.timeline.clipRegions.map((c) =>
      c.id === id ? { ...c, ...patch } : c
    );
    const snapshot: EditorHistorySnapshot = {
      ...snapshotFromProject(state.project, {
        selectedClipId: state.selectedClipId,
        selectedZoomId: state.selectedZoomId,
        selectedMaskId: state.selectedMaskId,
        selectedAudioId: state.selectedAudioId,
        selectedCaptionId: state.selectedCaptionId,
      }),
      clipRegions: nextClips,
    };
    const recordResult = recordEditorHistorySnapshot(state.history, snapshot, {
      coalesce: options?.coalesce,
    });
    const applied = applySnapshotToState(state.project, snapshot);
    set({
      project: applied.project,
      ...applied.selection,
      dirty: recordResult === "recorded" || options?.coalesce ? true : state.dirty,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      historyCount: state.history.past.length,
    });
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
      shape: region?.shape ?? "rect",
      intensity: region?.intensity ?? 0.75,
      color: region?.color ?? "#09090b",
      quad: region?.quad
        ? (region.quad.map((pt) => ({ x: pt.x, y: pt.y })) as MaskRegion["quad"])
        : [
            { x: 0.35, y: 0.35 },
            { x: 0.65, y: 0.35 },
            { x: 0.65, y: 0.65 },
            { x: 0.35, y: 0.65 },
          ],
    };

    get().commitTimelineEdit((draft) => {
      draft.maskRegions = [...draft.maskRegions, globalThis.structuredClone(item)].sort(
        (a, b) => a.startMs - b.startMs
      );
      draft.selectedMaskId = item.id;
      draft.selectedZoomId = null;
      draft.selectedClipId = null;
      draft.selectedAudioId = null;
      draft.selectedCaptionId = null;
    });
    return {
      ...item,
      quad: item.quad.map((pt) => ({ x: pt.x, y: pt.y })) as MaskRegion["quad"],
    };
  },

  updateMaskRegion: (id, patch, options) => {
    const state = get();
    if (!state.project.timeline.maskRegions.some((m) => m.id === id)) return;
    const nextMasks = state.project.timeline.maskRegions.map((m) =>
      m.id === id
        ? {
            ...m,
            ...patch,
            quad: patch.quad
              ? ([...patch.quad] as MaskRegion["quad"])
              : m.quad,
          }
        : m
    );
    const snapshot: EditorHistorySnapshot = {
      ...snapshotFromProject(state.project, {
        selectedClipId: state.selectedClipId,
        selectedZoomId: state.selectedZoomId,
        selectedMaskId: state.selectedMaskId,
        selectedAudioId: state.selectedAudioId,
        selectedCaptionId: state.selectedCaptionId,
      }),
      maskRegions: nextMasks,
    };
    const recordResult = recordEditorHistorySnapshot(state.history, snapshot, {
      coalesce: options?.coalesce,
    });
    const applied = applySnapshotToState(state.project, snapshot);
    set({
      project: applied.project,
      ...applied.selection,
      dirty: recordResult === "recorded" || options?.coalesce ? true : state.dirty,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      historyCount: state.history.past.length,
    });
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
    get().patchAppearance({ aspectRatio });
  },

  patchAppearance: (patch, options) => {
    // Fast O(1) path preserving unchanged timeline collections by reference so 60fps UI/joystick
    // drags avoid deep-cloning clips, zooms, masks, audio, and captions on every animation frame.
    const state = get();
    const prevApp = state.project.timeline.appearance;
    const nextAppearance: CanvasAppearance = {
      ...prevApp,
      ...patch,
      tilt3dDeg: patch.tilt3dDeg ? { ...patch.tilt3dDeg } : prevApp.tilt3dDeg,
    };
    const snapshot: EditorHistorySnapshot = {
      ...snapshotFromProject(state.project, {
        selectedClipId: state.selectedClipId,
        selectedZoomId: state.selectedZoomId,
        selectedMaskId: state.selectedMaskId,
        selectedAudioId: state.selectedAudioId,
        selectedCaptionId: state.selectedCaptionId,
      }),
      appearance: nextAppearance,
    };
    const recordResult = recordEditorHistorySnapshot(state.history, snapshot, {
      coalesce: options?.coalesce,
    });
    const applied = applySnapshotToState(state.project, snapshot);
    set({
      project: applied.project,
      ...applied.selection,
      dirty: recordResult === "recorded" || options?.coalesce ? true : state.dirty,
      canUndo: state.history.past.length > 0,
      canRedo: state.history.future.length > 0,
      historyCount: state.history.past.length,
    });
  },

  selectRegion: (selection) => {
    const state = get();
    const snapshot = snapshotFromProject(state.project, {
      selectedClipId: "selectedClipId" in selection ? (selection.selectedClipId ?? null) : state.selectedClipId,
      selectedZoomId: "selectedZoomId" in selection ? (selection.selectedZoomId ?? null) : state.selectedZoomId,
      selectedMaskId: "selectedMaskId" in selection ? (selection.selectedMaskId ?? null) : state.selectedMaskId,
      selectedAudioId: "selectedAudioId" in selection ? (selection.selectedAudioId ?? null) : state.selectedAudioId,
      selectedCaptionId: "selectedCaptionId" in selection ? (selection.selectedCaptionId ?? null) : state.selectedCaptionId,
    });
    recordEditorHistorySnapshot(state.history, snapshot, { ignoreSelectionOnly: true });
    set({
      selectedClipId: snapshot.selectedClipId,
      selectedZoomId: snapshot.selectedZoomId,
      selectedMaskId: snapshot.selectedMaskId,
      selectedAudioId: snapshot.selectedAudioId,
      selectedCaptionId: snapshot.selectedCaptionId,
    });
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
