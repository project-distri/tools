/**
 * Immutable scene update helpers with structural sharing.
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { Annotation, Scene, StylePatch } from "./types";

type Plain = Record<string, unknown>;

const isPlain = (v: unknown): v is Plain =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Deep-merge `patch` into `base`. Union objects carrying `kind` replace cleanly
 * when `kind` switches so stale properties never linger across variant changes.
 */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlain(base) || !isPlain(patch)) return (patch === undefined ? base : patch) as T;
  if ("kind" in patch && "kind" in base && patch.kind !== base.kind) return patch as T;
  const out: Plain = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = isPlain(v) && isPlain(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out as T;
}

function dropCleared<T extends object>(obj: T, keys: readonly string[]): T {
  if (!keys.some((k) => (obj as Record<string, unknown>)[k] === null)) return obj;
  const out = { ...obj } as Record<string, unknown>;
  for (const k of keys) if (out[k] === null) delete out[k];
  return out as T;
}

/** Apply a StylePatch onto a scene without disturbing content, canvas size, or annotations. */
export function applyStylePatch(scene: Scene, patch: StylePatch, presetId?: string): Scene {
  const merged = deepMerge(scene, patch as unknown as Partial<Scene>);
  const next: Scene = {
    ...merged,
    background: dropCleared(merged.background, ["texture", "vignette", "overlay"]),
    card: dropCleared(merged.card, ["stack", "reflection"]),
  };
  return presetId ? { ...next, meta: { ...next.meta, stylePresetId: presetId } } : next;
}

/** Extract the style portion of a scene for saving custom presets or copying looks. */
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

export function getIn(root: unknown, path: readonly (string | number)[]): unknown {
  let cur: unknown = root;
  for (const k of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return cur;
}

export function addAnnotation(scene: Scene, annotation: Annotation): Scene {
  return { ...scene, annotations: [...scene.annotations, annotation] };
}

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

export function removeAnnotation(scene: Scene, id: string): Scene {
  return {
    ...scene,
    annotations: scene.annotations.filter((item) => item.id !== id),
  };
}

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
