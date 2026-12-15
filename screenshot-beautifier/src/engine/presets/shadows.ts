/**
 * Multi-Layer Realistic Shadow Presets
 * Ported from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { ShadowLayer, ShadowPresetId, ShadowSpec } from "../scene/types";

export interface ShadowPreset {
  id: ShadowPresetId;
  label: string;
  description: string;
  layers: ShadowLayer[];
}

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

export function getShadowPreset(id: string): ShadowPreset | undefined {
  return byId.get(id as ShadowPresetId);
}

export function resolveShadowLayers(spec: ShadowSpec): ShadowLayer[] {
  const layers =
    spec.preset === "custom" ? (spec.layers ?? []) : (byId.get(spec.preset)?.layers ?? []);
  if (spec.strength <= 0) return [];
  return layers
    .map((l) => ({ ...l, opacity: Math.min(1, l.opacity * spec.strength) }))
    .filter((l) => l.opacity > 0.001);
}
