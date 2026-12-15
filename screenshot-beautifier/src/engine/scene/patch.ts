/**
 * @fileoverview Immutable Scene Graph Update, Preset Patching, and Asset Query Helpers.
 *
 * Architectural position:
 *   Used by React editor state/undo history, preset application (`applyStylePatch` / `extractStylePatch`),
 *   inspector property mutations (`setIn` / `getIn`), annotation editing, and asset lifecycle tracking
 *   (`sceneAssetIds`).
 *
 * Invariants:
 * - Every mutation returns a new object along the modified path while preserving untouched sibling references
 *   (structural sharing) so selector memoization and undo snapshots remain cheap.
 * - Discriminated unions carrying a `kind` field replace wholesale when `kind` changes during {@link deepMerge},
 *   preventing stale properties from a previous variant from leaking into the next variant.
 * - Nullable optional sub-specs (`texture`, `vignette`, `overlay`, `stack`, `reflection`) cleared via `null`
 *   are pruned cleanly by `dropCleared` after merging a {@link StylePatch}.
 *
 * Primary exports:
 * - {@link deepMerge}, {@link applyStylePatch}, {@link extractStylePatch}
 * - {@link setIn}, {@link getIn}, {@link addAnnotation}, {@link updateAnnotation}, {@link removeAnnotation}
 * - {@link sceneAssetIds}
 */
import type { Annotation, Scene, StylePatch } from "./types";

type Plain = Record<string, unknown>;

const isPlain = (v: unknown): v is Plain =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Recursively merge plain-object `patch` fields into `base` without mutating inputs.
 * Discriminated union objects carrying `kind` replace cleanly when `kind` switches so stale
 * properties never linger across variant changes.
 *
 * @param base Baseline value or plain record.
 * @param patch Partial patch payload (`undefined` keys are skipped).
 * @returns Merged immutable result.
 */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlain(base) || !isPlain(patch)) return (patch === undefined ? base : patch) as T;
  // Switching a discriminated union (`BackgroundFill`, `CanvasSize`, `SceneContent`) must replace the entire node.
  if ("kind" in patch && "kind" in base && patch.kind !== base.kind) return patch as T;
  const out: Plain = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = isPlain(v) && isPlain(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out as T;
}

// StylePatch uses explicit `null` to clear optional specs; strip those keys so omitted/absent stays consistent.
function dropCleared<T extends object>(obj: T, keys: readonly string[]): T {
  if (!keys.some((k) => (obj as Record<string, unknown>)[k] === null)) return obj;
  const out = { ...obj } as Record<string, unknown>;
  for (const k of keys) if (out[k] === null) delete out[k];
  return out as T;
}

/**
 * Apply a {@link StylePatch} onto `scene` without disturbing user content, canvas dimensions, or annotations.
 *
 * @param scene Target scene to style.
 * @param patch Style patch specifying canvas presentation, background, and card overrides.
 * @param presetId Optional style preset ID stamped onto `meta.stylePresetId`.
 * @returns Updated immutable {@link Scene}.
 */
export function applyStylePatch(scene: Scene, patch: StylePatch, presetId?: string): Scene {
  const merged = deepMerge(scene, patch as unknown as Partial<Scene>);
  const next: Scene = {
    ...merged,
    background: dropCleared(merged.background, ["texture", "vignette", "overlay"]),
    card: dropCleared(merged.card, ["stack", "reflection"]),
  };
  return presetId ? { ...next, meta: { ...next.meta, stylePresetId: presetId } } : next;
}

/**
 * Extract the portable visual styling subset of a {@link Scene} into a standalone {@link StylePatch}.
 * Useful for saving custom user presets or copying looks between screenshots in Batch mode.
 *
 * @param scene Source scene from which styling properties are copied.
 * @returns Deep-cloned {@link StylePatch} excluding user content, dimensions, and annotations.
 */
export function extractStylePatch(scene: Scene): StylePatch {
  const { card, background, canvas } = JSON.parse(JSON.stringify(scene)) as Scene;
  return {
    canvas: {
      padding: canvas.padding,
      anchor: canvas.anchor ?? "center",
      bleed: canvas.bleed ?? 0,
      fit: canvas.fit ?? "auto",
      borderRadius: canvas.borderRadius ?? 0,
    },
    background: {
      ...background,
      texture: background.texture ?? null,
      vignette: background.vignette ?? null,
      overlay: background.overlay ?? null,
    },
    card: {
      frame: { ...card.frame },
      radius: card.radius,
      smoothing: card.smoothing,
      border: card.border,
      inset: card.inset,
      shadow: card.shadow,
      tilt: card.tilt,
      transform: card.transform,
      filters: card.filters,
      stack: card.stack ?? null,
      reflection: card.reflection ?? null,
    },
  };
}

/**
 * Immutably write `value` at a nested key/index `path`, preserving structural sharing when unchanged.
 *
 * @param root Root object or array.
 * @param path Sequence of property keys or numeric array indices.
 * @param value Replacement leaf value.
 * @returns Updated root reference, or original `root` if the target leaf is strictly equal (`===`).
 */
export function setIn<T>(root: T, path: readonly (string | number)[], value: unknown): T {
  if (path.length === 0) return value as T;
  const [head, ...rest] = path;
  if (Array.isArray(root)) {
    const copy = root.slice();
    copy[head as number] = setIn(copy[head as number], rest, value);
    return copy as T;
  }
  const obj = (isPlain(root) ? root : {}) as Plain;
  const current = obj[head as string];
  const nextChild = setIn(current, rest, value);
  if (nextChild === current) return root;
  return { ...obj, [head as string]: nextChild } as T;
}

/**
 * Safely read a nested property along `path`, returning `undefined` if any intermediate segment is missing.
 *
 * @param root Root object or array to traverse.
 * @param path Sequence of property keys or numeric indices.
 * @returns Value at `path` or `undefined`.
 */
export function getIn(root: unknown, path: readonly (string | number)[]): unknown {
  let cur: unknown = root;
  for (const k of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return cur;
}

/**
 * Append a new {@link Annotation} to `scene.annotations`.
 *
 * @param scene Target scene.
 * @param annotation Annotation to append.
 * @returns Updated scene with the appended annotation.
 */
export function addAnnotation(scene: Scene, annotation: Annotation): Scene {
  return { ...scene, annotations: [...scene.annotations, annotation] };
}

/**
 * Immutably patch an existing annotation matching `id`.
 *
 * @param scene Target scene.
 * @param id Identifier of the annotation to update.
 * @param patch Partial fields merged onto the matched annotation.
 * @returns Updated scene.
 */
export function updateAnnotation(
  scene: Scene,
  id: string,
  patch: Partial<Annotation>,
): Scene {
  return {
    ...scene,
    annotations: scene.annotations.map((item) =>
      item.id === id ? ({ ...item, ...patch } as Annotation) : item,
    ),
  };
}

/**
 * Immutably delete an annotation matching `id` from `scene.annotations`.
 *
 * @param scene Target scene.
 * @param id Identifier of the annotation to remove.
 * @returns Updated scene without the removed annotation.
 */
export function removeAnnotation(scene: Scene, id: string): Scene {
  return {
    ...scene,
    annotations: scene.annotations.filter((item) => item.id !== id),
  };
}

/**
 * Collect unique external/builtin asset IDs referenced by content, post avatars, group slots, and backdrop images.
 *
 * @param scene Scene graph to inspect.
 * @param options Controls whether `"builtin:*"` asset IDs are retained (defaults to `true`).
 * @returns Deduplicated array of referenced asset IDs.
 */
export function sceneAssetIds(
  scene: Scene,
  options: { includeBuiltin?: boolean } = {},
): string[] {
  const includeBuiltin = options.includeBuiltin !== false;
  const ids = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (!id) return;
    if (!includeBuiltin && id.startsWith("builtin:")) return;
    ids.add(id);
  };
  if (scene.content.kind === "image") add(scene.content.assetId);
  if (scene.content.kind === "post") add(scene.content.avatarAssetId);
  for (const sl of scene.slots ?? []) add(sl.assetId);
  if (scene.background.fill.kind === "image") add(scene.background.fill.assetId);
  return [...ids];
}
