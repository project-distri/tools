/**
 * Optical Shadow & Sunlight Overlays Catalog
 * 19 photorealistic shadow WebPs ported from Screenshot Studio (`public/overlay-shadow/*.webp`,
 * Apache 2.0 License), composited smoothly onto Stage and high-DPI exports via Canvas 2D.
 */

export interface OverlayShadowPreset {
  id: string;
  label: string;
  src: string;
  assetId: string;
}

export const OVERLAY_ASSET_PREFIX = "overlay:";

const RAW_OVERLAYS: readonly { id: string; label: string }[] = [
  { id: "023", label: "Warm Canopy" },
  { id: "001", label: "Window Slats" },
  { id: "002", label: "Soft Foliage" },
  { id: "007", label: "Palm Frond" },
  { id: "017", label: "Diagonal Blinds" },
  { id: "019", label: "Corner Leaf" },
  { id: "031", label: "Sunbeam Louver" },
  { id: "037", label: "Monstera Shade" },
  { id: "041", label: "Studio Dapple" },
  { id: "050", label: "Long Blind" },
  { id: "053", label: "Branch Cast" },
  { id: "057", label: "Olive Leaf" },
  { id: "063", label: "Window Frame" },
  { id: "064", label: "Morning Sheer" },
  { id: "082", label: "Minimal Slash" },
  { id: "083", label: "Garden Light" },
  { id: "088", label: "Tropical Shade" },
  { id: "097", label: "Soft Grid" },
  { id: "099", label: "Dusk Shadow" },
];

export const OVERLAY_SHADOW_PRESETS: readonly OverlayShadowPreset[] = RAW_OVERLAYS.map((o) => ({
  id: o.id,
  label: o.label,
  src: `./overlay-shadow/${o.id}.webp`,
  assetId: `${OVERLAY_ASSET_PREFIX}${o.id}`,
}));

const byOverlayId = new Map<string, OverlayShadowPreset>(
  OVERLAY_SHADOW_PRESETS.map((o) => [o.id, o]),
);

export function resolveOverlayAssetUrl(assetId: string): string | null {
  if (!assetId.startsWith(OVERLAY_ASSET_PREFIX)) return null;
  const id = assetId.slice(OVERLAY_ASSET_PREFIX.length);
  return byOverlayId.get(id)?.src ?? null;
}

export function getOverlayPreset(id: string): OverlayShadowPreset | undefined {
  return byOverlayId.get(id);
}
