/**
 * Optical Shadow & Sunlight Overlays Catalog
 *
 * Role in DistriDash Screenshot Beautifier:
 * Defines the 19 photorealistic optical shadow and natural-light gobo WebP overlays
 * (`./overlay-shadow/<id>.webp`) and resolves `overlay:<id>` asset identifiers for
 * synchronous Canvas 2D compositing on Stage and high-DPI exports.
 *
 * Architectural pipeline position:
 * Referenced by `sceneAssetIds()` (`assets/types.ts` & `scene/patch.ts`) for preload
 * discovery, `ensureOverlayAsset()` (`state/assets.ts`) for decoding, and
 * `drawBackground()` (`render/background.ts`) for rotated/flipped overlay blending.
 *
 * Primary exports:
 * {@link OverlayShadowPreset}, {@link OVERLAY_ASSET_PREFIX},
 * {@link OVERLAY_SHADOW_PRESETS}, {@link resolveOverlayAssetUrl}, {@link getOverlayPreset}.
 */

/**
 * Metadata and static asset routing descriptor for a bundled shadow overlay texture.
 */
export interface OverlayShadowPreset {
  /** Three-digit overlay slug matching `./overlay-shadow/<id>.webp` (e.g., `"023"`). */
  id: string;
  /** Descriptive human-readable name shown in the Enhance / Background overlay picker. */
  label: string;
  /** Relative static WebP path served from `public/overlay-shadow/`. */
  src: string;
  /** Content-addressed asset key (`overlay:<id>`) stored in `AssetResolver`. */
  assetId: string;
}

/** Prefix used to namespace optical shadow overlay asset keys inside `AssetResolver`. */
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

/** Ordered catalog of all 19 bundled photorealistic optical shadow WebP presets. */
export const OVERLAY_SHADOW_PRESETS: readonly OverlayShadowPreset[] = RAW_OVERLAYS.map((o) => ({
  id: o.id,
  label: o.label,
  src: `./overlay-shadow/${o.id}.webp`,
  assetId: `${OVERLAY_ASSET_PREFIX}${o.id}`,
}));

const byOverlayId = new Map<string, OverlayShadowPreset>(
  OVERLAY_SHADOW_PRESETS.map((o) => [o.id, o]),
);

/**
 * Resolve an `overlay:<id>` asset identifier to its static `.webp` URL.
 *
 * @param assetId Asset identifier produced by `sceneAssetIds()`.
 * @returns Relative `.webp` URL if `assetId` matches a known overlay preset, otherwise `null`.
 */
export function resolveOverlayAssetUrl(assetId: string): string | null {
  if (!assetId.startsWith(OVERLAY_ASSET_PREFIX)) return null;
  const id = assetId.slice(OVERLAY_ASSET_PREFIX.length);
  return byOverlayId.get(id)?.src ?? null;
}

/**
 * Look up an optical shadow preset descriptor by its bare ID (`"023"`, `"001"`, etc.).
 *
 * @param id Bare overlay ID from `scene.background.overlay.id`.
 * @returns Matching {@link OverlayShadowPreset}, or `undefined` when unknown.
 */
export function getOverlayPreset(id: string): OverlayShadowPreset | undefined {
  return byOverlayId.get(id);
}
