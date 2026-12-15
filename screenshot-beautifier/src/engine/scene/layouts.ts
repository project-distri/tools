/**
 * @fileoverview Multi-Screen Group Layout Registry and Slot Adapters for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Defines the available single- and multi-screen layout topologies (`LAYOUTS`) along with
 *   parameter bounds/defaults consumed by {@link slots} (`src/engine/scene/slots.ts`),
 *   the multi-screen geometry engine ({@link computeGroupLayout} in `src/engine/layout/group.ts`),
 *   and inspector controls.
 *
 * Invariants:
 * - Slot index `0` always aliases `scene.content` (when `kind === "image"`), while indices `1..n-1`
 *   read from `scene.slots[index - 1]`, guaranteeing single-screen content stays in sync.
 * - Unknown layout IDs fall back deterministically to the `"single"` definition (`LAYOUTS[0]`).
 *
 * Primary exports:
 * - {@link LayoutParam}, {@link LayoutDef}, {@link LAYOUTS}
 * - {@link layoutDef}, {@link activeLayout}, {@link resolveParams}, {@link screenSlotAt}, {@link slotToContent}
 */
import type { LayoutId, LayoutParamKey, LayoutSpec, Scene, SceneContent, ScreenSlot } from "./types";

/** Metadata and slider bounds for a single tunable layout parameter. */
export interface LayoutParam {
  /** Parameter key stored in `LayoutSpec.params`. */
  key: LayoutParamKey;
  /** Human-readable control label. */
  label: string;
  min: number;
  max: number;
  step: number;
  /** Display unit suffix (`"%"`, `"°"`, etc.). */
  unit: string;
  /** Default value used when `LayoutSpec.params[key]` is omitted. */
  default: number;
}

/** Registry entry describing a multi-screen layout topology and its screen count constraints. */
export interface LayoutDef {
  id: LayoutId;
  label: string;
  /** Minimum supported screen count for this layout. */
  min: number;
  /** Maximum supported screen count for this layout. */
  max: number;
  /** Initial screen count applied when switching into this layout. */
  defaultCount: number;
  /** Short UI description of the composition arrangement. */
  hint: string;
  /** Tunable geometric parameters exposed in the layout inspector. */
  params: readonly LayoutParam[];
}

/** Canonical catalog of supported single- and multi-screen layouts. */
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

/**
 * Look up a {@link LayoutDef} by identifier, falling back to `"single"` if unrecognized.
 *
 * @param id Layout identifier to resolve.
 * @returns Matching {@link LayoutDef} entry.
 */
export function layoutDef(id: LayoutId): LayoutDef {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0]!;
}

/**
 * Return the active multi-screen {@link LayoutDef} for `scene`, or `null` in single-screen mode.
 *
 * @param scene Scene graph to inspect.
 * @returns Active multi-screen {@link LayoutDef}, or `null` when omitted or `"single"`.
 */
export function activeLayout(scene: Scene): LayoutDef | null {
  const id = scene.layout?.id;
  if (!id || id === "single") return null;
  const def = layoutDef(id);
  return def.id === "single" ? null : def;
}

/**
 * Materialize a complete parameter map for `def` by filling missing keys with parameter defaults.
 *
 * @param def Layout definition supplying parameter keys and defaults.
 * @param spec Optional scene layout specification containing sparse overrides.
 * @returns Fully populated map of parameter keys to numeric values.
 */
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

/**
 * Read screen slot metadata at 0-based `index` (`0` maps from `scene.content`; `1+` maps from `scene.slots`).
 *
 * @param scene Source scene graph.
 * @param index 0-based slot index.
 * @returns Normalized {@link ScreenSlot} descriptor (empty placeholder if missing).
 */
export function screenSlotAt(scene: Scene, index: number): ScreenSlot {
  if (index === 0) {
    if (scene.content.kind === "image") {
      // Mirror only defined image properties so optional fields do not appear as explicit `undefined`.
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

/**
 * Project a 0-based layout slot into a {@link SceneContent} payload for single-slot layout/render passes.
 *
 * @param scene Source scene graph.
 * @param index 0-based screen slot index.
 * @returns `scene.content` for slot `0`, or a synthesized `ImageContent` for slots `1..n-1`.
 */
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
