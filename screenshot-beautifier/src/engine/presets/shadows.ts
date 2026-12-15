/**
 * Multi-Layer Realistic Card Shadow Presets
 *
 * Role in DistriDash Screenshot Beautifier:
 * Defines 10 layered shadow recipes (`none`, `hug`, `soft`, `float`, `dramatic`,
 * `deep`, `paper`, `lifted`, `glow`, `ambient`) combining tight contact shadows with
 * broad ambient falloffs in card units (`cu`), and resolves effective layers scaled
 * by user `strength`.
 *
 * Architectural pipeline position:
 * Called by `shadowDrop()` in `src/engine/layout/layout.ts` (to pad auto-sized
 * canvases around shadow bleed) and by `drawShadows()` / `drawAlphaShadows()` in
 * `src/engine/render/shadow.ts` during Canvas 2D rendering.
 *
 * Primary exports:
 * {@link ShadowPreset}, {@link SHADOW_PRESETS}, {@link getShadowPreset},
 * {@link resolveShadowLayers}.
 */
import type { ShadowLayer, ShadowPresetId, ShadowSpec } from "../scene/types";

/**
 * Named multi-layer shadow preset combining offset, blur, spread, and per-layer opacity.
 */
export interface ShadowPreset {
  /** Preset identifier matching `scene.card.shadow.preset`. */
  id: ShadowPresetId;
  /** Short UI label displayed in the Design shadow picker. */
  label: string;
  /** Concise tooltip description of the lighting/elevation feel. */
  description: string;
  /** Ordered shadow passes (in `cu`) stacked beneath the card silhouette. */
  layers: ShadowLayer[];
}

/** Built-in catalog of 10 physically grounded multi-layer drop shadow presets. */
export const SHADOW_PRESETS: readonly ShadowPreset[] = [
  {
    id: "none",
    label: "None",
    description: "No drop shadow.",
    layers: [],
  },
  {
    id: "hug",
    label: "Hug",
    description: "Tight contact shadow plus a subtle hairline.",
    layers: [
      { x: 0, y: 0, blur: 0, spread: 1, opacity: 0.06 },
      { x: 0, y: 1, blur: 3, spread: 0, opacity: 0.14 },
      { x: 0, y: 4, blur: 10, spread: -2, opacity: 0.1 },
    ],
  },
  {
    id: "soft",
    label: "Soft",
    description: "Balanced gentle elevation.",
    layers: [
      { x: 0, y: 2, blur: 6, spread: 0, opacity: 0.08 },
      { x: 0, y: 12, blur: 32, spread: -4, opacity: 0.14 },
    ],
  },
  {
    id: "float",
    label: "Float",
    description: "Floating hero card above backdrop.",
    layers: [
      { x: 0, y: 2, blur: 4, spread: 0, opacity: 0.1 },
      { x: 0, y: 18, blur: 40, spread: -8, opacity: 0.2 },
      { x: 0, y: 48, blur: 80, spread: -24, opacity: 0.22 },
    ],
  },
  {
    id: "dramatic",
    label: "Dramatic",
    description: "Studio key-light depth.",
    layers: [
      { x: 0, y: 3, blur: 8, spread: 0, opacity: 0.15 },
      { x: 0, y: 20, blur: 50, spread: -8, opacity: 0.26 },
      { x: 0, y: 64, blur: 110, spread: -20, opacity: 0.32 },
    ],
  },
  {
    id: "deep",
    label: "Deep",
    description: "Heavy dark drop for moody compositions.",
    layers: [
      { x: 0, y: 4, blur: 8, spread: 0, opacity: 0.16 },
      { x: 0, y: 28, blur: 60, spread: -10, opacity: 0.32 },
      { x: 0, y: 80, blur: 120, spread: -30, opacity: 0.38 },
    ],
  },
  {
    id: "paper",
    label: "Paper",
    description: "Close, soft desk contact shadow.",
    layers: [
      { x: 0, y: 1, blur: 2, spread: 0, opacity: 0.1 },
      { x: 0, y: 6, blur: 14, spread: -1, opacity: 0.12 },
      { x: 0, y: 22, blur: 44, spread: -8, opacity: 0.12 },
    ],
  },
  {
    id: "lifted",
    label: "Lifted",
    description: "Long soft shadow tailored for 3D tilted cards.",
    layers: [
      { x: 0, y: 3, blur: 6, spread: 0, opacity: 0.14 },
      { x: 0, y: 24, blur: 50, spread: -8, opacity: 0.22 },
      { x: 0, y: 70, blur: 110, spread: -24, opacity: 0.3 },
    ],
  },
  {
    id: "glow",
    label: "Glow",
    description: "Luminous colored rim aura.",
    layers: [
      { x: 0, y: 0, blur: 40, spread: 0, opacity: 0.45 },
      { x: 0, y: 0, blur: 100, spread: 10, opacity: 0.3 },
    ],
  },
  {
    id: "ambient",
    label: "Ambient",
    description: "Wide, grounded surround on dark surfaces.",
    layers: [
      { x: 0, y: 6, blur: 18, spread: 0, opacity: 0.3 },
      { x: 0, y: 34, blur: 90, spread: -6, opacity: 0.45 },
    ],
  },
];

const byId = new Map(SHADOW_PRESETS.map((p) => [p.id, p]));

/**
 * Look up a shadow preset definition by ID.
 *
 * @param id Shadow preset identifier (e.g., `"float"`, `"dramatic"`).
 * @returns Matching {@link ShadowPreset}, or `undefined` for `"custom"` or unknown IDs.
 */
export function getShadowPreset(id: string): ShadowPreset | undefined {
  return byId.get(id as ShadowPresetId);
}

/**
 * Resolve the active {@link ShadowLayer} passes for a scene {@link ShadowSpec},
 * scaling each layer's opacity by `spec.strength` (clamped to `[0, 1]`) and pruning
 * near-invisible passes (`opacity <= 0.001`).
 *
 * @param spec Scene card shadow configuration (`preset`, `strength`, optional `layers`).
 * @returns Concrete non-zero shadow layers ready for Canvas 2D projection/blur.
 */
export function resolveShadowLayers(spec: ShadowSpec): ShadowLayer[] {
  const layers =
    spec.preset === "custom" ? (spec.layers ?? []) : (byId.get(spec.preset)?.layers ?? []);
  if (spec.strength <= 0) return [];
  return layers
    .map((l) => ({ ...l, opacity: Math.min(1, l.opacity * spec.strength) }))
    .filter((l) => l.opacity > 0.001);
}
