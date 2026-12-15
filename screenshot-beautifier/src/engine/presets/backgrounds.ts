/**
 * Unified Background Presets Catalog
 *
 * Role in DistriDash Screenshot Beautifier:
 * Aggregates all curated backdrop presets across five categories (`gradient`, `mesh`,
 * `magic`, `wallpaper`, `solid`) into a single lookup catalog and resolves built-in
 * `builtin:` / `meshimg:` wallpaper asset IDs to relative static WebP paths.
 *
 * Architectural pipeline position:
 * Consumed by `src/engine/presets/styles.ts` (for one-click style presets),
 * `src/state/store.ts` (for smart shuffle and asset preloading), and the left-rail
 * Background inspector (`LeftRail.tsx`).
 *
 * Data flow & invariants:
 * - {@link ALL_BACKGROUNDS} combines CSS gradient/mesh/glow strings from `meshGradients.ts`,
 *   perceptual OKLab mesh fills, bundled WebP wallpapers under `./backgrounds/*.webp`
 *   and `./mesh/*.webp`, and curated studio solids / transparency.
 * - Asset slugs inside `STUDIO_WALLPAPER_IDS` and `STUDIO_MESH_IMAGES` correspond 1:1
 *   to static WebP files on disk and must remain aligned with `public/`.
 *
 * Primary exports:
 * {@link BackgroundCategory}, {@link BackgroundPreset}, {@link WALLPAPER_ITEMS},
 * {@link ALL_BACKGROUNDS}, {@link getBackgroundPreset}, {@link resolveBuiltinBackgroundUrl}.
 */
import type { BackgroundFill } from "../scene/types";
import { gradientColors, magicGradients, meshGradients } from "./meshGradients";

/** Filter tab categories displayed in the Background preset browser. */
export type BackgroundCategory = "gradient" | "mesh" | "magic" | "wallpaper" | "solid";

/**
 * Single backdrop preset entry combining an engine {@link BackgroundFill} payload
 * with a lightweight CSS string for fast inspector thumbnail swatches.
 */
export interface BackgroundPreset {
  /** Unique preset identifier (also used as the asset key for built-in wallpapers). */
  id: string;
  /** Human-readable display label shown in preset tooltips and shuffle summaries. */
  label: string;
  /** Category bucket used to filter presets in the Background inspector tab. */
  category: BackgroundCategory;
  /** Canonical scene fill descriptor rendered by `drawBackground()`. */
  fill: BackgroundFill;
  /** Lightweight CSS background value used directly on UI swatch buttons. */
  previewCss: string;
}

/** Convert snake_case or kebab-case preset keys into Title Case display labels. */
function titleFromKey(k: string): string {
  return k
    .replace(/^(store|mesh|magic)_/, "")
    .split(/[_-]+/)
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

/** Perceptual OKLab multi-point radial mesh presets rendered directly on Canvas 2D. */
const OKLAB_MESH_PRESETS: BackgroundPreset[] = [
  {
    id: "sc-sherbet-mesh",
    label: "Sherbet Silk",
    category: "mesh",
    fill: {
      kind: "mesh",
      base: "#ffe6dc",
      points: [
        { x: 0.12, y: 0.15, color: "#ff8fab", radius: 0.55 },
        { x: 0.88, y: 0.22, color: "#ffb38a", radius: 0.52 },
        { x: 0.72, y: 0.88, color: "#ff4f7b", radius: 0.6 },
        { x: 0.2, y: 0.85, color: "#ffd84d", radius: 0.45 },
      ],
    },
    previewCss: "radial-gradient(at 15% 20%, #ff8fab, transparent 55%), radial-gradient(at 85% 25%, #ffb38a, transparent 55%), radial-gradient(at 70% 85%, #ff4f7b, #ffe6dc)",
  },
  {
    id: "sc-mint-soda-mesh",
    label: "Mint Soda",
    category: "mesh",
    fill: {
      kind: "mesh",
      base: "#e6f9f2",
      points: [
        { x: 0.15, y: 0.15, color: "#5fd4a8", radius: 0.55 },
        { x: 0.86, y: 0.2, color: "#4f8bff", radius: 0.5 },
        { x: 0.65, y: 0.88, color: "#a6ebcf", radius: 0.58 },
        { x: 0.15, y: 0.82, color: "#8b6cff", radius: 0.45 },
      ],
    },
    previewCss: "radial-gradient(at 15% 15%, #5fd4a8, transparent 55%), radial-gradient(at 85% 20%, #4f8bff, transparent 55%), #e6f9f2",
  },
  {
    id: "sc-velvet-espresso-mesh",
    label: "Velvet Espresso",
    category: "mesh",
    fill: {
      kind: "mesh",
      base: "#1a1411",
      points: [
        { x: 0.15, y: 0.2, color: "#5b3fd6", radius: 0.52 },
        { x: 0.85, y: 0.22, color: "#d42a5f", radius: 0.48 },
        { x: 0.7, y: 0.88, color: "#ff9a3c", radius: 0.46 },
        { x: 0.2, y: 0.8, color: "#2f2520", radius: 0.5 },
      ],
    },
    previewCss: "radial-gradient(at 15% 20%, #5b3fd6, transparent 55%), radial-gradient(at 85% 22%, #d42a5f, #1a1411)",
  },
];

const GRADIENT_ITEMS: BackgroundPreset[] = Object.entries(gradientColors).map(([key, value]) => ({
  id: key,
  label: titleFromKey(key),
  category: "gradient",
  fill: { kind: "css", value, label: titleFromKey(key) },
  previewCss: value,
}));

const CSS_MESH_ITEMS: BackgroundPreset[] = Object.entries(meshGradients).map(([key, value]) => ({
  id: key,
  label: titleFromKey(key),
  category: "mesh",
  fill: { kind: "css", value, label: titleFromKey(key) },
  previewCss: value,
}));

const MAGIC_ITEMS: BackgroundPreset[] = Object.entries(magicGradients).map(([key, value]) => ({
  id: key,
  label: titleFromKey(key),
  category: "magic",
  fill: { kind: "css", value, label: titleFromKey(key) },
  previewCss: value,
}));

/** Bundled HD photographic/abstract wallpaper slugs matching `./backgrounds/<name>.webp`. */
const STUDIO_WALLPAPER_IDS = [
  "strawberry-satin",
  "peach-dunes",
  "mint-ripple",
  "lilac-clouds",
  "grape-aurora",
  "midnight-bloom",
  "paper-waves",
  "candy-chrome",
  "tangerine-grain",
  "fern-mist",
  "gummy-blobs",
  "ember-night",
] as const;

/** Bundled high-resolution mesh wallpaper slugs matching `./mesh/<name>.webp`. */
const STUDIO_MESH_IMAGES = [
  "Astra",
  "Bliss",
  "Burst",
  "Dusk",
  "Flash",
  "Ghost",
  "Helix",
  "Horizon",
  "Peak",
  "mesh1",
  "mesh2",
  "mesh3",
  "mesh4",
] as const;

/**
 * Combined catalog of built-in photographic and mesh WebP wallpaper presets.
 * `builtin:` items use lightweight thumbnails under `./backgrounds/thumbs/` in the UI
 * while resolving full-resolution assets for canvas rendering and export.
 */
export const WALLPAPER_ITEMS: BackgroundPreset[] = [
  ...STUDIO_WALLPAPER_IDS.map((name) => ({
    id: `builtin:${name}`,
    label: titleFromKey(name),
    category: "wallpaper" as const,
    fill: { kind: "image" as const, assetId: `builtin:${name}`, fit: "cover" as const, opacity: 1 },
    previewCss: `url(./backgrounds/thumbs/${name}.webp) center/cover no-repeat`,
  })),
  ...STUDIO_MESH_IMAGES.map((name) => ({
    id: `meshimg:${name}`,
    label: titleFromKey(name),
    category: "wallpaper" as const,
    fill: { kind: "image" as const, assetId: `meshimg:${name}`, fit: "cover" as const, opacity: 1 },
    previewCss: `url(./mesh/${name}.webp) center/cover no-repeat`,
  })),
];

const SOLID_ITEMS: BackgroundPreset[] = [
  { id: "solid-paper", label: "Warm Paper", category: "solid", fill: { kind: "solid", color: "#fbf5ec" }, previewCss: "#fbf5ec" },
  { id: "solid-white", label: "Pure White", category: "solid", fill: { kind: "solid", color: "#ffffff" }, previewCss: "#ffffff" },
  { id: "solid-fog", label: "Cloud Fog", category: "solid", fill: { kind: "solid", color: "#f2f2f4" }, previewCss: "#f2f2f4" },
  { id: "solid-espresso", label: "Deep Espresso", category: "solid", fill: { kind: "solid", color: "#1a1411" }, previewCss: "#1a1411" },
  { id: "solid-ink", label: "Obsidian", category: "solid", fill: { kind: "solid", color: "#0c0d10" }, previewCss: "#0c0d10" },
  { id: "solid-blush", label: "Blush", category: "solid", fill: { kind: "solid", color: "#ffe3ea" }, previewCss: "#ffe3ea" },
  { id: "solid-mint", label: "Mint", category: "solid", fill: { kind: "solid", color: "#ddf6ea" }, previewCss: "#ddf6ea" },
  { id: "solid-butter", label: "Butter", category: "solid", fill: { kind: "solid", color: "#fff1b8" }, previewCss: "#fff1b8" },
  { id: "solid-sky", label: "Sky", category: "solid", fill: { kind: "solid", color: "#dce9ff" }, previewCss: "#dce9ff" },
  { id: "solid-lavender", label: "Grape Mist", category: "solid", fill: { kind: "solid", color: "#eae3ff" }, previewCss: "#eae3ff" },
  { id: "solid-transparent", label: "Transparent", category: "solid", fill: { kind: "none" }, previewCss: "repeating-conic-gradient(#d4cfc7 0% 25%, #fffcf7 0% 50%) 50% / 12px 12px" },
];

/** Complete ordered list of every built-in background preset across all categories. */
export const ALL_BACKGROUNDS: readonly BackgroundPreset[] = [
  ...GRADIENT_ITEMS,
  ...OKLAB_MESH_PRESETS,
  ...CSS_MESH_ITEMS,
  ...MAGIC_ITEMS,
  ...WALLPAPER_ITEMS,
  ...SOLID_ITEMS,
];

const byBgId = new Map<string, BackgroundPreset>(ALL_BACKGROUNDS.map((b) => [b.id, b]));

/**
 * Look up a built-in background preset by its unique ID.
 *
 * @param id Preset identifier (e.g., `"sc-sherbet-mesh"`, `"builtin:strawberry-satin"`).
 * @returns Matching {@link BackgroundPreset}, or `undefined` if not found.
 */
export function getBackgroundPreset(id: string): BackgroundPreset | undefined {
  return byBgId.get(id);
}

/**
 * Resolve a built-in wallpaper `assetId` (`builtin:<slug>` or `meshimg:<slug>`) to its
 * relative static WebP asset URL for loading into the asset store or worker cache.
 *
 * @param assetId Asset identifier stored on an image {@link BackgroundFill}.
 * @returns Relative `.webp` URL if `assetId` is a built-in wallpaper, otherwise `null`.
 */
export function resolveBuiltinBackgroundUrl(assetId: string): string | null {
  if (assetId.startsWith("builtin:")) {
    return `./backgrounds/${assetId.slice("builtin:".length)}.webp`;
  }
  if (assetId.startsWith("meshimg:")) {
    return `./mesh/${assetId.slice("meshimg:".length)}.webp`;
  }
  return null;
}
