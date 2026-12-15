/**
 * Immutable Scene Helpers for Multi-Screen Group Compositions
 * Ported cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import { activeLayout, layoutDef, screenSlotAt } from "./layouts";
import type { ImageContent, LayoutId, LayoutParamKey, Scene, ScreenSlot } from "./types";

function clampCount(defId: LayoutId, count: number): number {
  const def = layoutDef(defId);
  return Math.max(def.min, Math.min(def.max, Math.round(count)));
}

function asImageContent(scene: Scene): ImageContent {
  if (scene.content.kind === "image") return scene.content;
  return { kind: "image", assetId: null };
}

export function screenCount(scene: Scene): number {
  const def = activeLayout(scene);
  if (!def) return 1;
  return clampCount(def.id, scene.layout?.count ?? def.defaultCount);
}

export function shownScreens(scene: Scene): ScreenSlot[] {
  const n = screenCount(scene);
  return Array.from({ length: n }, (_, i) => screenSlotAt(scene, i));
}

export function emptySlots(scene: Scene): number[] {
  const out: number[] = [];
  const screens = shownScreens(scene);
  for (let i = 0; i < screens.length; i++) {
    if (!screens[i]!.assetId) out.push(i);
  }
  return out;
}

export function setLayout(scene: Scene, id: LayoutId): Scene {
  if (id === "single") {
    const next = { ...scene };
    delete next.layout;
    return next;
  }
  const def = layoutDef(id);
  const existing = scene.layout;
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

export function swapSlots(scene: Scene, a: number, b: number): Scene {
  if (a === b) return scene;
  const slotA = screenSlotAt(scene, a);
  const slotB = screenSlotAt(scene, b);
  let next = updateSlot(scene, a, () => slotB);
  next = updateSlot(next, b, () => slotA);
  return next;
}

export function clearSlot(scene: Scene, index: number): Scene {
  return updateSlot(scene, index, () => ({ assetId: null }));
}
