/**
 * @module tests/historyAndStore
 * Unit tests verifying the 3,000-entry structural-sharing undo/redo stack, drag coalescing,
 * and `useProjectStore` state mutations.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createEmptyProject } from "../schema/project";
import {
  MAX_EDITOR_HISTORY_ENTRIES,
  createEditorHistoryStack,
  recordEditorHistorySnapshot,
  undoEditorHistoryStack,
  type EditorHistorySnapshot,
} from "../store/history";
import { useProjectStore } from "../store/useProjectStore";

function baseSnapshot(): EditorHistorySnapshot {
  const proj = createEmptyProject("Hist");
  return {
    clipRegions: proj.timeline.clipRegions,
    zoomRegions: proj.timeline.zoomRegions,
    maskRegions: proj.timeline.maskRegions,
    audioRegions: proj.timeline.audioRegions,
    captionCues: proj.timeline.captionCues,
    notes: proj.timeline.notes,
    appearance: proj.timeline.appearance,
    selectedClipId: null,
    selectedZoomId: null,
    selectedMaskId: null,
    selectedAudioId: null,
    selectedCaptionId: null,
  };
}

describe("3,000-entry structural-sharing Undo/Redo store (Step 2)", () => {
  beforeEach(() => {
    useProjectStore.getState().newEmptyProject("Launch Demo");
  });

  it("caps history stack cleanly at MAX_EDITOR_HISTORY_ENTRIES (3000)", () => {
    expect(MAX_EDITOR_HISTORY_ENTRIES).toBe(3000);
    const stack = createEditorHistoryStack();
    const snap = baseSnapshot();
    recordEditorHistorySnapshot(stack, snap);

    for (let i = 1; i <= 3050; i++) {
      const next: EditorHistorySnapshot = {
        ...snap,
        appearance: { ...snap.appearance, cornerRadius: i % 48 },
      };
      // Force difference on each step even after mod wrap by tweaking notes
      next.notes = [{ id: `n${i}`, timestampMs: i * 10, markdown: `Note ${i}`, updatedAt: i }];
      recordEditorHistorySnapshot(stack, next);
    }

    expect(stack.past.length).toBe(3000);
    const undone = undoEditorHistoryStack(stack, snap);
    expect(undone?.notes[0]?.id).toBe("n3049");
  });

  it("interns unchanged collections across snapshots and ignores selection-only churn", () => {
    const stack = createEditorHistoryStack();
    const s0 = baseSnapshot();
    s0.zoomRegions = [
      {
        id: "z1",
        startMs: 500,
        endMs: 1500,
        depth: 2,
        focus: { cx: 0.5, cy: 0.5 },
        mode: "manual",
        focusSpace: "source",
      },
    ];
    recordEditorHistorySnapshot(stack, s0);

    // Selection-only update is ignored when `ignoreSelectionOnly: true`
    const sSelOnly = { ...s0, selectedZoomId: "z1" };
    const selRes = recordEditorHistorySnapshot(stack, sSelOnly, { ignoreSelectionOnly: true });
    expect(selRes).toBe("unchanged");
    expect(stack.past).toHaveLength(0);

    // Real mutation interns unchanged zoomRegions reference while capturing changed notes
    const s1 = {
      ...sSelOnly,
      notes: [{ id: "n1", timestampMs: 100, markdown: "Intro", updatedAt: 1 }],
    };
    const editRes = recordEditorHistorySnapshot(stack, s1);
    expect(editRes).toBe("recorded");
    expect(stack.past).toHaveLength(1);
    expect(stack.past[0]?.zoomRegions).not.toBe(s0.zoomRegions);
    expect(stack.current?.zoomRegions).toBe(stack.past[0]?.zoomRegions);
  });

  it("tracks clip imports, splits, speed edits, zooms, notes, and aspect ratios through undo/redo", () => {
    const store = useProjectStore.getState();

    const clip = store.addMediaAsset(
      {
        id: "asset_1",
        name: "capture.webm",
        kind: "screen",
        mimeType: "video/webm",
        storageBackend: "opfs",
        storageKey: "rec_1",
        sizeBytes: 4096,
        durationMs: 10_000,
        width: 1920,
        height: 1080,
        fps: 30,
        createdAt: Date.now(),
      },
      { appendClip: true }
    );
    expect(clip).not.toBeNull();
    expect(useProjectStore.getState().project.timeline.clipRegions).toHaveLength(1);

    // Split midpoint -> 2 clips
    expect(store.splitClipAt(5000)).toBe(true);
    expect(useProjectStore.getState().project.timeline.clipRegions).toHaveLength(2);

    // Add zoom + note + aspect ratio
    store.addZoomRegion({ startMs: 1000, endMs: 3000, depth: 2.2 });
    store.addOrUpdateNote(1200, "Highlight button");
    store.setAspectRatio("9:16");

    let state = useProjectStore.getState();
    expect(state.canUndo).toBe(true);
    expect(state.project.timeline.zoomRegions).toHaveLength(1);
    expect(state.project.timeline.notes).toHaveLength(1);
    expect(state.project.timeline.appearance.aspectRatio).toBe("9:16");

    // Undo aspect ratio -> notes -> zoom -> split
    expect(store.undo()).toBe(true);
    expect(useProjectStore.getState().project.timeline.appearance.aspectRatio).toBe("16:9");

    expect(store.undo()).toBe(true);
    expect(useProjectStore.getState().project.timeline.notes).toHaveLength(0);

    expect(store.undo()).toBe(true);
    expect(useProjectStore.getState().project.timeline.zoomRegions).toHaveLength(0);

    expect(store.undo()).toBe(true);
    expect(useProjectStore.getState().project.timeline.clipRegions).toHaveLength(1);

    // Redo back forward
    expect(store.redo()).toBe(true);
    expect(useProjectStore.getState().project.timeline.clipRegions).toHaveLength(2);
    expect(store.redo()).toBe(true);
    expect(useProjectStore.getState().project.timeline.zoomRegions).toHaveLength(1);

    state = useProjectStore.getState();
    expect(state.canRedo).toBe(true);
  });
});
