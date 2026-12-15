/**
 * @fileoverview Immutable Scene Helpers for Multi-Screen Group Compositions in DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Provides state transition operations over `scene.layout` and `scene.slots` backed by the
 *   layout registry in `src/engine/scene/layouts.ts`, consumed by multi-screen drop zones,
 *   slot tray controls, and {@link computeGroupLayout} in `src/engine/layout/group.ts`.
 *
 * Invariants:
 * - Slot `0` maps transparently to/from `scene.content` (forcing `kind: "image"` when switching
 *   into a multi-screen layout), while slots `1..n-1` are stored in `scene.slots[index - 1]`.
 * - Screen counts are always clamped to `[def.min, def.max]` for the active {@link LayoutDef}.
 * - Switching to `"single"` deletes `scene.layout` without deleting `scene.slots` so switching
 *   back to a multi-screen layout preserves previously assigned secondary screenshots.
 *
 * Primary exports:
 * - {@link screenCount}, {@link shownScreens}, {@link emptySlots}
 * - {@link setLayout}, {@link setScreenCount}, {@link setLayoutParam}
 * - {@link fillSlot}, {@link fillEmptySlots}, {@link swapSlots}, {@link clearSlot}
 */
import { activeLayout, layoutDef, screenSlotAt } from "./layouts";
import type { ImageContent, LayoutId, LayoutParamKey, Scene, ScreenSlot } from "./types";

// Clamp requested screen counts to the bounds permitted by the target layout definition.
function clampCount(defId: LayoutId, count: number): number {
  const def = layoutDef(defId);
  return Math.max(def.min, Math.min(def.max, Math.round(count)));
}

// Multi-screen group layouts operate exclusively on image slots; non-image content resets to an empty image slot.
function asImageContent(scene: Scene): ImageContent {
  if (scene.content.kind === "image") return scene.content;
  return { kind: "image", assetId: null };
}

/**
 * Return the active screen count for `scene` (`1` in single-screen mode, otherwise clamped `[min, max]`).
 *
 * @param scene Scene graph to query.
 * @returns Number of visible screens.
 */
export function screenCount(scene: Scene): number {
  const def = activeLayout(scene);
  if (!def) return 1;
  return clampCount(def.id, scene.layout?.count ?? def.defaultCount);
}

/**
 * Return the ordered array of visible {@link ScreenSlot} descriptors (`0..screenCount(scene) - 1`).
 *
 * @param scene Scene graph to query.
 * @returns Array of visible screen slot descriptors.
 */
export function shownScreens(scene: Scene): ScreenSlot[] {
  const n = screenCount(scene);
  return Array.from({ length: n }, (_, i) => screenSlotAt(scene, i));
}

/**
 * Find 0-based indices of visible slots that currently lack an `assetId`.
 *
 * @param scene Scene graph to inspect.
 * @returns Ordered list of empty slot indices.
 */
export function emptySlots(scene: Scene): number[] {
  const out: number[] = [];
  const screens = shownScreens(scene);
  for (let i = 0; i < screens.length; i++) {
    if (!screens[i]!.assetId) out.push(i);
  }
  return out;
}

/**
 * Switch `scene` to a new {@link LayoutId}, initializing clamped slot counts and layout parameters.
 *
 * @param scene Target scene.
 * @param id Destination layout identifier (`"single"` clears `scene.layout`).
 * @returns Updated immutable scene.
 */
export function setLayout(scene: Scene, id: LayoutId): Scene {
  if (id === "single") {
    const next = { ...scene };
    delete next.layout;
    return next;
  }
  const def = layoutDef(id);
  const existing = scene.layout;
  // Auto-expand count up to already-populated secondary slots so existing screenshots remain visible.
  const count = clampCount(
    id,
    existing && existing.id === id ? existing.count : Math.max(def.defaultCount, scene.slots ? Math.min(def.max, 1 + scene.slots.filter((s) => s.assetId).length) : def.defaultCount),
  );
  const params: Partial<Record<LayoutParamKey, number>> = {};
  for (const p of def.params) {
    params[p.key] = existing?.params?.[p.key] ?? p.default;
  }
  return {
    ...scene,
    content: asImageContent(scene),
    layout: { id, count, params },
  };
}

/**
 * Update the number of visible screens in the active multi-screen layout, clamped to `[min, max]`.
 *
 * @param scene Target scene (no-op if currently in `"single"` mode).
 * @param count Desired number of visible screens.
 * @returns Updated immutable scene.
 */
export function setScreenCount(scene: Scene, count: number): Scene {
  const def = activeLayout(scene);
  if (!def) return scene;
  const clamped = clampCount(def.id, count);
  return {
    ...scene,
    layout: {
      ...scene.layout!,
      id: def.id,
      count: clamped,
    },
  };
}

/**
 * Set a single numeric parameter on the active multi-screen layout.
 *
 * @param scene Target scene (no-op if currently in `"single"` mode).
 * @param key Layout parameter key (`"spacing"`, `"tilt"`, `"overlap"`, `"angle"`, `"size"`, `"step"`, `"spread"`, or `"gap"`).
 * @param value New numeric parameter value.
 * @returns Updated immutable scene.
 */
export function setLayoutParam(scene: Scene, key: LayoutParamKey, value: number): Scene {
  const def = activeLayout(scene);
  if (!def) return scene;
  return {
    ...scene,
    layout: {
      ...scene.layout!,
      id: def.id,
      params: {
        ...(scene.layout?.params ?? {}),
        [key]: value,
      },
    },
  };
}

// Route slot 0 updates into `scene.content` and slots 1+ into padded `scene.slots` entries.
function updateSlot(scene: Scene, index: number, updater: (prev: ScreenSlot) => ScreenSlot): Scene {
  if (index === 0) {
    const prev = screenSlotAt(scene, 0);
    const nextSlot = updater(prev);
    const nextImg: ImageContent = {
      kind: "image",
      assetId: nextSlot.assetId,
    };
    if (nextSlot.crop !== undefined) nextImg.crop = nextSlot.crop;
    if (nextSlot.tall !== undefined) nextImg.tall = nextSlot.tall;
    if (nextSlot.fade !== undefined) nextImg.fade = nextSlot.fade;
    if (nextSlot.sampling !== undefined) nextImg.sampling = nextSlot.sampling;
    return { ...scene, content: nextImg };
  }

  const prevSlots = [...(scene.slots ?? [])];
  while (prevSlots.length < index) prevSlots.push({ assetId: null });
  prevSlots[index - 1] = updater(prevSlots[index - 1]!);
  return { ...scene, slots: prevSlots };
}

/**
 * Assign an image `assetId` (and optional display `name`) into 0-based slot `index`, resetting crop/fade state.
 *
 * @param scene Target scene.
 * @param index 0-based screen slot index.
 * @param assetId Content-addressed image asset ID.
 * @param name Optional display label for the slot.
 * @returns Updated immutable scene.
 */
export function fillSlot(
  scene: Scene,
  index: number,
  assetId: string,
  name?: string,
): Scene {
  return updateSlot(scene, index, (prev) => {
    const next: ScreenSlot = { assetId };
    if (name) next.name = name;
    else if (prev.name) next.name = prev.name;
    return next;
  });
}

/**
 * Batch-populate visible empty slots (and grow active layout count up to `def.max` if extra items remain).
 *
 * @param scene Target scene.
 * @param entries Ordered imported image assets to assign into empty slots.
 * @returns Updated immutable scene with as many entries placed as layout capacity allows.
 */
export function fillEmptySlots(
  scene: Scene,
  entries: readonly { assetId: string; name?: string }[],
): Scene {
  let next = scene;
  let cursor = 0;

  // Fill visible empty slots first (slot 0, then 1..n-1)
  const blanks = emptySlots(next);
  for (const idx of blanks) {
    if (cursor >= entries.length) break;
    const item = entries[cursor++]!;
    next = fillSlot(next, idx, item.assetId, item.name);
  }

  // If user dropped more images into an active group, grow count up to max
  const def = activeLayout(next);
  if (def && cursor < entries.length) {
    while (cursor < entries.length && screenCount(next) < def.max) {
      const idx = screenCount(next);
      next = setScreenCount(next, idx + 1);
      const item = entries[cursor++]!;
      next = fillSlot(next, idx, item.assetId, item.name);
    }
  }
  return next;
}

/**
 * Swap the entire {@link ScreenSlot} payloads (asset, crop, tall, fade, sampling, name) at indices `a` and `b`.
 *
 * @param scene Target scene.
 * @param a First 0-based slot index.
 * @param b Second 0-based slot index.
 * @returns Updated immutable scene (unchanged if `a === b`).
 */
export function swapSlots(scene: Scene, a: number, b: number): Scene {
  if (a === b) return scene;
  const slotA = screenSlotAt(scene, a);
  const slotB = screenSlotAt(scene, b);
  let next = updateSlot(scene, a, () => slotB);
  next = updateSlot(next, b, () => slotA);
  return next;
}

/**
 * Clear slot `index` back to `{ assetId: null }`.
 *
 * @param scene Target scene.
 * @param index 0-based slot index to clear.
 * @returns Updated immutable scene.
 */
export function clearSlot(scene: Scene, index: number): Scene {
  return updateSlot(scene, index, () => ({ assetId: null }));
}
