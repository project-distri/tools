/**
 * Sparse Batch Style Overrides & Group Inheritance
 * Ported cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Tracks minimal differences between `batch.shared` and each item's effective scene so shared
 * background/frame edits propagate to all non-overridden screenshots cleanly.
 */
import type { Scene } from "../scene/types";

export const ITEM_KEYS = ["content", "annotations", "caption", "layout", "slots"] as const;
const SKIP_TOP = new Set<string>(["version", ...ITEM_KEYS]);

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

export type StyleOverrides = Record<string, unknown>;

export type OverrideGroup = "background" | "layout" | "frame" | "size" | "motion";
export const OVERRIDE_GROUPS: readonly OverrideGroup[] = [
  "background",
  "layout",
  "frame",
  "size",
  "motion",
];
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

export function dropOverrideGroups(
  overrides: StyleOverrides | undefined,
  groups: readonly OverrideGroup[],
): StyleOverrides | undefined {
  if (!overrides) return undefined;
  const dropSet = new Set(groups);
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
