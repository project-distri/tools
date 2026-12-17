/**
 * @module store/history
 *
 * 3,000-entry structural-sharing Undo/Redo engine adapted directly from `editorHistory.ts`.
 * Unchanged region objects/arrays are interned across snapshots so 3,000 history states
 * remain memory-light, while modified elements are deeply isolated from live mutations.
 * Also supports selection-only suppression and continuous drag coalescing.
 */
import type {
  AudioRegion,
  CanvasAppearance,
  CaptionCue,
  ClipRegion,
  MaskRegion,
  StudioMediaAsset,
  StudioNote,
  ZoomRegion,
} from "../schema/project";

export const MAX_EDITOR_HISTORY_ENTRIES = 3000;

/** Single undoable/redoable state entry capturing editable project collections, selection, and optional assets. */
export interface EditorHistorySnapshot {
  assets?: StudioMediaAsset[];
  clipRegions: ClipRegion[];
  zoomRegions: ZoomRegion[];
  maskRegions: MaskRegion[];
  audioRegions: AudioRegion[];
  captionCues: CaptionCue[];
  notes: StudioNote[];
  appearance: CanvasAppearance;
  selectedClipId: string | null;
  selectedZoomId: string | null;
  selectedMaskId: string | null;
  selectedAudioId: string | null;
  selectedCaptionId: string | null;
}

/** Mutable undo/redo history stacks with drag-coalescing tracking. */
export interface EditorHistoryStack {
  past: EditorHistorySnapshot[];
  current: EditorHistorySnapshot | null;
  future: EditorHistorySnapshot[];
  /** True between the first `coalesce: true` frame of a continuous drag and its release/end. */
  isCoalescing: boolean;
}

/** Outcome returned by `recordEditorHistorySnapshot`. */
export type EditorHistoryRecordResult = "initialized" | "applied" | "recorded" | "unchanged";

/** Creates an empty undo/redo stack ready for initial baseline capture. */
export function createEditorHistoryStack(): EditorHistoryStack {
  return {
    past: [],
    current: null,
    future: [],
    isCoalescing: false,
  };
}

/** Clears past/current/future history stacks when loading or creating a fresh project. */
export function resetEditorHistoryStack(stack: EditorHistoryStack): void {
  stack.past = [];
  stack.current = null;
  stack.future = [];
  stack.isCoalescing = false;
}

/** Returns an isolated deep clone of an `EditorHistorySnapshot`. */
export function cloneEditorHistorySnapshot(
  snapshot: EditorHistorySnapshot
): EditorHistorySnapshot {
  return globalThis.structuredClone(snapshot);
}

function isComparableObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Structural deep equality helper used for snapshot deduplication and interning. */
export function areDeepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((value, index) => areDeepEqual(value, right[index]));
  }

  if (!isComparableObject(left) || !isComparableObject(right)) {
    return false;
  }

  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;

  return leftKeys.every((key) => key in right && areDeepEqual(left[key], right[key]));
}

/** Compares two history snapshots field-for-field to skip no-op commits. */
export function areEditorHistorySnapshotsEqual(
  left: EditorHistorySnapshot,
  right: EditorHistorySnapshot
): boolean {
  return areDeepEqual(left, right);
}

function captureHistoryCollection<T extends { id: string }>(items: T[], previous: T[]): T[] {
  if (areDeepEqual(items, previous)) return previous;
  const previousById = new Map(previous.map((item) => [item.id, item]));
  return items.map((item) => {
    const previousItem = previousById.get(item.id);
    if (!previousItem) return globalThis.structuredClone(item);
    if (areDeepEqual(item, previousItem)) return previousItem;
    const captured = { ...item };
    for (const key of Object.keys(item) as (keyof T)[]) {
      captured[key] = areDeepEqual(item[key], previousItem[key])
        ? previousItem[key]
        : globalThis.structuredClone(item[key]);
    }
    return captured;
  });
}

function captureHistorySnapshot(
  snapshot: EditorHistorySnapshot,
  previous: EditorHistorySnapshot
): EditorHistorySnapshot {
  return {
    ...snapshot,
    ...(snapshot.assets !== undefined
      ? {
          assets: previous.assets
            ? captureHistoryCollection(snapshot.assets, previous.assets)
            : globalThis.structuredClone(snapshot.assets),
        }
      : {}),
    clipRegions: captureHistoryCollection(snapshot.clipRegions, previous.clipRegions),
    zoomRegions: captureHistoryCollection(snapshot.zoomRegions, previous.zoomRegions),
    maskRegions: captureHistoryCollection(snapshot.maskRegions, previous.maskRegions),
    audioRegions: captureHistoryCollection(snapshot.audioRegions, previous.audioRegions),
    captionCues: captureHistoryCollection(snapshot.captionCues, previous.captionCues),
    notes: captureHistoryCollection(snapshot.notes, previous.notes),
    appearance: areDeepEqual(snapshot.appearance, previous.appearance)
      ? previous.appearance
      : globalThis.structuredClone(snapshot.appearance),
  };
}

/** Pushes or coalesces a snapshot onto the history stack while pruning entries above `maxEntries`. */
export function recordEditorHistorySnapshot(
  stack: EditorHistoryStack,
  snapshot: EditorHistorySnapshot,
  options: {
    applyingHistory?: boolean;
    maxEntries?: number;
    ignoreSelectionOnly?: boolean;
    coalesce?: boolean;
  } = {}
): EditorHistoryRecordResult {
  if (!stack.current) {
    stack.current = cloneEditorHistorySnapshot(snapshot);
    stack.isCoalescing = false;
    return "initialized";
  }

  const capturedSnapshot = captureHistorySnapshot(snapshot, stack.current);
  if (options.applyingHistory) {
    stack.current = capturedSnapshot;
    stack.isCoalescing = false;
    return "applied";
  }

  if (areEditorHistorySnapshotsEqual(stack.current, capturedSnapshot)) {
    if (!options.coalesce) stack.isCoalescing = false;
    return "unchanged";
  }

  if (
    options.ignoreSelectionOnly &&
    areEditorHistorySnapshotsEqual(stack.current, {
      ...capturedSnapshot,
      selectedClipId: stack.current.selectedClipId,
      selectedZoomId: stack.current.selectedZoomId,
      selectedMaskId: stack.current.selectedMaskId,
      selectedAudioId: stack.current.selectedAudioId,
      selectedCaptionId: stack.current.selectedCaptionId,
    })
  ) {
    stack.current = capturedSnapshot;
    if (!options.coalesce) stack.isCoalescing = false;
    return "unchanged";
  }

  if (options.coalesce) {
    // Push the pre-gesture baseline once on the first drag frame so Undo reverts the entire drag.
    if (!stack.isCoalescing) {
      stack.past.push(stack.current);
      stack.isCoalescing = true;
    }
  } else if (stack.isCoalescing) {
    stack.isCoalescing = false;
  } else {
    stack.past.push(stack.current);
  }
  const maxEntries = options.maxEntries ?? MAX_EDITOR_HISTORY_ENTRIES;
  if (stack.past.length > maxEntries) {
    stack.past.shift();
  }

  stack.current = capturedSnapshot;
  stack.future = [];
  return "recorded";
}

/** Pops the latest past snapshot, pushes current to `future`, and returns an isolated restore copy. */
export function undoEditorHistoryStack(
  stack: EditorHistoryStack,
  fallbackCurrent: EditorHistorySnapshot
): EditorHistorySnapshot | null {
  stack.isCoalescing = false;
  if (stack.past.length === 0) return null;

  const current = stack.current ?? cloneEditorHistorySnapshot(fallbackCurrent);
  const previous = stack.past.pop();
  if (!previous) return null;

  stack.future.push(current);
  stack.current = previous;
  return cloneEditorHistorySnapshot(previous);
}

/** Pops the next snapshot from `future`, pushes current to `past`, and returns an isolated restore copy. */
export function redoEditorHistoryStack(
  stack: EditorHistoryStack,
  fallbackCurrent: EditorHistorySnapshot
): EditorHistorySnapshot | null {
  stack.isCoalescing = false;
  if (stack.future.length === 0) return null;

  const current = stack.current ?? cloneEditorHistorySnapshot(fallbackCurrent);
  const next = stack.future.pop();
  if (!next) return null;

  stack.past.push(current);
  stack.current = next;
  return cloneEditorHistorySnapshot(next);
}
