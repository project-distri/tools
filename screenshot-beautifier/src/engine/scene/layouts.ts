/**
 * Multi-Screen Group Layout Registry
 * Ported cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { LayoutId, LayoutParamKey, LayoutSpec, Scene, SceneContent, ScreenSlot } from "./types";

export interface LayoutParam {
  key: LayoutParamKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  default: number;
}

export interface LayoutDef {
  id: LayoutId;
  label: string;
  min: number;
  max: number;
  defaultCount: number;
  hint: string;
  params: readonly LayoutParam[];
}

export const LAYOUTS: readonly LayoutDef[] = [
  {
    id: "single",
    label: "Single",
    min: 1,
    max: 1,
    defaultCount: 1,
    hint: "Single screen focus",
    params: [],
  },
  {
    id: "side-by-side",
    label: "Side by Side",
    min: 2,
    max: 3,
    defaultCount: 2,
    hint: "Even spacing",
    params: [
      { key: "spacing", label: "Spacing", min: 0, max: 20, step: 0.5, unit: "%", default: 5 },
      { key: "tilt", label: "Angle", min: 0, max: 14, step: 1, unit: "°", default: 0 },
    ],
  },
  {
    id: "overlap",
    label: "Overlap",
    min: 2,
    max: 2,
    defaultCount: 2,
    hint: "Two layered windows",
    params: [
      { key: "overlap", label: "Overlap", min: 5, max: 40, step: 1, unit: "%", default: 20 },
      { key: "angle", label: "Angle", min: 0, max: 16, step: 1, unit: "°", default: 6 },
      { key: "size", label: "Back Scale", min: 65, max: 100, step: 1, unit: "%", default: 92 },
    ],
  },
  {
    id: "hero",
    label: "Hero + 2",
    min: 3,
    max: 3,
    defaultCount: 3,
    hint: "Center lead + two flanked",
    params: [
      { key: "spacing", label: "Spread", min: 45, max: 95, step: 1, unit: "%", default: 68 },
      { key: "size", label: "Side Scale", min: 55, max: 90, step: 1, unit: "%", default: 76 },
      { key: "angle", label: "Angle", min: 0, max: 18, step: 1, unit: "°", default: 8 },
    ],
  },
  {
    id: "cascade",
    label: "Cascade",
    min: 3,
    max: 5,
    defaultCount: 3,
    hint: "Diagonal stepped deck",
    params: [
      { key: "step", label: "Offset", min: 6, max: 26, step: 1, unit: "%", default: 14 },
      { key: "angle", label: "Angle", min: -12, max: 12, step: 1, unit: "°", default: -4 },
    ],
  },
  {
    id: "fan",
    label: "Fan",
    min: 3,
    max: 5,
    defaultCount: 3,
    hint: "Spread like playing cards",
    params: [
      { key: "spread", label: "Spread", min: 6, max: 35, step: 1, unit: "%", default: 16 },
      { key: "angle", label: "Fan Angle", min: 4, max: 20, step: 1, unit: "°", default: 12 },
    ],
  },
  {
    id: "grid",
    label: "Grid",
    min: 4,
    max: 6,
    defaultCount: 4,
    hint: "Clean 2D showcase grid",
    params: [{ key: "gap", label: "Gap", min: 2, max: 16, step: 0.5, unit: "%", default: 6 }],
  },
];

export function layoutDef(id: LayoutId): LayoutDef {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0]!;
}

export function activeLayout(scene: Scene): LayoutDef | null {
  const id = scene.layout?.id;
  if (!id || id === "single") return null;
  const def = layoutDef(id);
  return def.id === "single" ? null : def;
}

export function resolveParams(
  def: LayoutDef,
  spec: LayoutSpec | undefined,
): Record<LayoutParamKey, number> {
  const out = {} as Record<LayoutParamKey, number>;
  for (const p of def.params) {
    out[p.key] = spec?.params?.[p.key] ?? p.default;
  }
  return out;
}

export function screenSlotAt(scene: Scene, index: number): ScreenSlot {
  if (index === 0) {
    if (scene.content.kind === "image") {
      const slot: ScreenSlot = { assetId: scene.content.assetId };
      if (scene.content.crop !== undefined) slot.crop = scene.content.crop;
      if (scene.content.tall !== undefined) slot.tall = scene.content.tall;
      if (scene.content.fade !== undefined) slot.fade = scene.content.fade;
      if (scene.content.sampling !== undefined) slot.sampling = scene.content.sampling;
      return slot;
    }
    return { assetId: null };
  }
  return scene.slots?.[index - 1] ?? { assetId: null };
}

export function slotToContent(scene: Scene, index: number): SceneContent {
  if (index === 0) return scene.content;
  const slot = screenSlotAt(scene, index);
  const content: SceneContent = {
    kind: "image",
    assetId: slot.assetId,
  };
  if (slot.crop !== undefined) content.crop = slot.crop;
  if (slot.tall !== undefined) content.tall = slot.tall;
  if (slot.fade !== undefined) content.fade = slot.fade;
  if (slot.sampling !== undefined) content.sampling = slot.sampling;
  return content;
}
