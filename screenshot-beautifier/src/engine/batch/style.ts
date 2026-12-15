/**
 * Sparse Batch Style Overrides & Group Inheritance
 *
 * Role in DistriDash Screenshot Beautifier:
 * Computes minimal sparse diffs between `batch.shared` and per-item effective {@link Scene}
 * instances, reapplies those overrides cleanly during rendering/export, and classifies or
 * clears overrides by user-facing UI categories ({@link OverrideGroup}).
 *
 * Architectural pipeline position:
 * Pure structural diff/patch layer backing `engine/batch/batch.ts` and the Batch
 * inspector's per-item override badges and reset actions.
 *
 * Data flow & invariants:
 * - {@link ITEM_KEYS} (`content`, `annotations`, `caption`, `layout`, `slots`) and `meta`
 *   are strictly excluded from shared style inheritance.
 * - Discriminated unions (`"kind" in v`), arrays, primitives, and explicit {@link ATOMIC_PATHS}
 *   (e.g. `canvas.size`, `background.fill`, `animation`) are diffed and applied atomically
 *   rather than deep-merged key-by-key so incompatible variant fields never mix.
 * - JSON-safe `null` values inside {@link StyleOverrides} act as explicit deletion tombstones
 *   for optional properties that exist on `shared` but were cleared on an item.
 *
 * Primary exports:
 * {@link ITEM_KEYS}, {@link StyleOverrides}, {@link OverrideGroup}, {@link OVERRIDE_GROUPS},
 * {@link GROUP_LABELS}, {@link diffStyle}, {@link applyStyleOverrides},
 * {@link overrideGroups}, {@link dropOverrideGroups}.
 */
import type { Scene } from "../scene/types";

/** Top-level `Scene` keys owned strictly by each individual `BatchItem`, never inherited via `shared`. */
export const ITEM_KEYS = ["content", "annotations", "caption", "layout", "slots"] as const;
const SKIP_TOP = new Set<string>(["version", ...ITEM_KEYS]);

/**
 * Property paths whose values are replaced wholesale instead of being deep-diffed,
 * preventing partial merges across discriminated variants or optional effect structs.
 */
const ATOMIC_PATHS = new Set([
  "canvas.size",
  "background.fill",
  "background.span",
  "background.texture",
  "background.vignette",
  "background.overlay",
  "card.stack",
  "card.reflection",
  "animation",
]);

/** Sparse JSON-serializable patch tree representing per-item deviations from `batch.shared`. */
export type StyleOverrides = Record<string, unknown>;

/** Logical inspector categories used to summarize and selectively reset item overrides. */
export type OverrideGroup = "background" | "layout" | "frame" | "size" | "motion";

/** Canonical display order of {@link OverrideGroup} badges in the Batch inspector UI. */
export const OVERRIDE_GROUPS: readonly OverrideGroup[] = [
  "background",
  "layout",
  "frame",
  "size",
  "motion",
];

/** Human-readable UI labels keyed by {@link OverrideGroup}. */
export const GROUP_LABELS: Record<OverrideGroup, string> = {
  background: "Background",
  layout: "Layout",
  frame: "Frame",
  size: "Size",
  motion: "Motion",
};

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNone = (v: unknown): boolean => v === undefined || v === null;

// Discriminated unions (`"kind" in v`) and explicit atomic paths must swap atomically
// so variant-specific subfields (e.g. linear `angle` vs radial `cx`) never collide.
function isAtomic(path: readonly string[], v: unknown): boolean {
  return ATOMIC_PATHS.has(path.join(".")) || !isPlain(v) || "kind" in v;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (isNone(a) && isNone(b)) return true;
  if (typeof a !== "object" || typeof b !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function diffNode(path: string[], base: unknown, target: unknown): unknown {
  if (sameValue(base, target)) return undefined;
  // Encode removed optional properties as `null` tombstones so JSON serialization preserves them.
  if (isNone(target)) return null;
  if (isNone(base) || isAtomic(path, base) || isAtomic(path, target)) return target;
  const b = base as Plain;
  const t = target as Plain;
  const out: Plain = {};
  let any = false;
  for (const key of new Set([...Object.keys(b), ...Object.keys(t)])) {
    const child = diffNode([...path, key], b[key], t[key]);
    if (child !== undefined) {
      out[key] = child;
      any = true;
    }
  }
  return any ? out : undefined;
}

/**
 * Compute the minimal sparse {@link StyleOverrides} tree capturing style differences
 * between a batch's `shared` template and an item's `effective` scene.
 *
 * @param shared Canonical shared template scene from `batch.shared`.
 * @param effective Edited scene for a single item.
 * @returns Sparse override object (empty object `{}` when styles match identically).
 */
export function diffStyle(shared: Scene, effective: Scene): StyleOverrides {
  const out: StyleOverrides = {};
  for (const key of new Set([...Object.keys(shared), ...Object.keys(effective)])) {
    if (SKIP_TOP.has(key) || key === "meta") continue;
    const d = diffNode(
      [key],
      (shared as unknown as Plain)[key],
      (effective as unknown as Plain)[key],
    );
    if (d !== undefined) out[key] = d;
  }
  return out;
}

function applyNode(path: string[], base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  // A `null` patch acts as an explicit tombstone that unsets the inherited field.
  if (patch === null) return undefined;
  if (isAtomic(path, patch) || !isPlain(base) || !isPlain(patch)) return patch;
  const b = base as Plain;
  const out: Plain = { ...b };
  for (const [k, v] of Object.entries(patch)) {
    const applied = applyNode([...path, k], b[k], v);
    if (applied === undefined) delete out[k];
    else out[k] = applied;
  }
  return out;
}

/**
 * Overlay sparse {@link StyleOverrides} onto a `shared` base {@link Scene} without mutating
 * the input scene or permitting item-local fields ({@link ITEM_KEYS}) to be overwritten.
 *
 * @param shared Base shared scene from `batch.shared`.
 * @param overrides Sparse override tree from `BatchItem.overrides`.
 * @returns Merged {@link Scene} (or `shared` untouched when no overrides are present).
 */
export function applyStyleOverrides(shared: Scene, overrides: StyleOverrides | undefined): Scene {
  if (!overrides || Object.keys(overrides).length === 0) return shared;
  const out: Plain = { ...(shared as unknown as Plain) };
  for (const [key, val] of Object.entries(overrides)) {
    if (SKIP_TOP.has(key)) continue;
    const merged = applyNode([key], out[key], val);
    if (merged === undefined) delete out[key];
    else out[key] = merged;
  }
  return out as unknown as Scene;
}

/**
 * Inspect a sparse {@link StyleOverrides} object and return the ordered list of logical
 * {@link OverrideGroup} categories modified by it.
 *
 * @param overrides Sparse item overrides to classify.
 * @returns Active override groups ordered according to {@link OVERRIDE_GROUPS}.
 */
export function overrideGroups(overrides: StyleOverrides | undefined): OverrideGroup[] {
  if (!overrides) return [];
  const groups = new Set<OverrideGroup>();
  if (overrides.background) groups.add("background");
  if (overrides.animation !== undefined) groups.add("motion");
  const canvas = overrides.canvas as Plain | undefined;
  if (canvas) {
    if ("size" in canvas) groups.add("size");
    if (Object.keys(canvas).some((k) => k !== "size")) groups.add("layout");
  }
  const card = overrides.card as Plain | undefined;
  if (card) {
    if ("frame" in card || "radius" in card || "border" in card || "inset" in card || "shadow" in card) {
      groups.add("frame");
    }
    if ("tilt" in card || "transform" in card || "stack" in card || "reflection" in card || "filters" in card) {
      groups.add("layout");
    }
  }
  return OVERRIDE_GROUPS.filter((g) => groups.has(g));
}

/**
 * Strip one or more {@link OverrideGroup} categories from an item's {@link StyleOverrides}
 * and prune any resulting empty `canvas` or `card` containers.
 *
 * @param overrides Existing item overrides object.
 * @param groups Override groups to clear back to shared inheritance.
 * @returns Pruned overrides object, or `undefined` when no overridden keys remain.
 */
export function dropOverrideGroups(
  overrides: StyleOverrides | undefined,
  groups: readonly OverrideGroup[],
): StyleOverrides | undefined {
  if (!overrides) return undefined;
  const dropSet = new Set(groups);
  // Clone via JSON round-trip so nested deletions cannot mutate stored undo/state snapshots.
  const next: StyleOverrides = JSON.parse(JSON.stringify(overrides)) as StyleOverrides;
  if (dropSet.has("background")) delete next.background;
  if (dropSet.has("motion")) delete next.animation;
  if (dropSet.has("size") && isPlain(next.canvas)) {
    delete next.canvas.size;
    if (Object.keys(next.canvas).length === 0) delete next.canvas;
  }
  if (dropSet.has("layout")) {
    if (isPlain(next.canvas)) {
      const size = next.canvas.size;
      if (size !== undefined) next.canvas = { size };
      else delete next.canvas;
    }
    if (isPlain(next.card)) {
      delete next.card.tilt;
      delete next.card.transform;
      delete next.card.stack;
      delete next.card.reflection;
      delete next.card.filters;
      if (Object.keys(next.card).length === 0) delete next.card;
    }
  }
  if (dropSet.has("frame") && isPlain(next.card)) {
    delete next.card.frame;
    delete next.card.radius;
    delete next.card.border;
    delete next.card.inset;
    delete next.card.shadow;
    if (Object.keys(next.card).length === 0) delete next.card;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}
