/**
 * Art-Directed One-Click Style Presets (Preset Gallery & Left-Rail Strip)
 *
 * Role in DistriDash Screenshot Beautifier:
 * Defines curated one-click {@link StylePreset} definitions organized into visual
 * {@link STYLE_FAMILIES} (`auto`, `fruity`, `pastel`, `paper`, `minimal`, `deep`,
 * `wallpaper`, `device`). Every preset builds on {@link STYLE_BASE} via `deepMerge`.
 *
 * Architectural pipeline position:
 * Consumed by `CandyJarModal.tsx` (full preset gallery), `LeftRail.tsx` (quick style
 * strip), `store.ts` (initial/shuffle styles), and `shuffleScene()` (`palette/beautify.ts`).
 *
 * Invariants:
 * - {@link StylePatch} objects intentionally touch only styling fields (`canvas.padding`,
 *   `canvas.anchor`, `canvas.bleed`, `background`, `card`) and never mutate user
 *   `content`, `canvas.size` output dimensions, or `annotations`.
 * - Merging every preset against {@link STYLE_BASE} guarantees that switching from a
 *   tilted, grainy, or stacked preset cleanly resets unspecified styling attributes.
 *
 * Primary exports:
 * {@link StyleFamily}, {@link StylePreset}, {@link STYLE_FAMILIES}, {@link STYLE_BASE},
 * {@link DEFAULT_STYLE_ID}, {@link STYLE_PRESETS}, {@link getStylePreset}.
 */
import { deepMerge } from "../scene/patch";
import type { StylePatch } from "../scene/types";
import { getBackgroundPreset } from "./backgrounds";

/** Filter category tab metadata for grouping {@link STYLE_PRESETS}. */
export interface StyleFamily {
  /** Family key matched against {@link StylePreset.family}. */
  id: string;
  /** Human-readable tab label. */
  label: string;
}

/** Complete art-directed one-click style preset definition. */
export interface StylePreset {
  /** Unique preset identifier persisted into `scene.meta.stylePresetId`. */
  id: string;
  /** Display name shown on gallery cards and shuffle toast summaries. */
  name: string;
  /** Family key matching one entry of {@link STYLE_FAMILIES}. */
  family: string;
  /** Concise editorial summary shown in preset details. */
  description: string;
  /** Optional aspect suitability hint used by `shuffleScene()` to match shot orientation. */
  suits?: "any" | "landscape" | "portrait" | "tablet";
  /** Full style patch pre-merged with {@link STYLE_BASE} so prior tilt/grain/borders reset cleanly. */
  patch: StylePatch;
}

/** Ordered category tabs displayed in the preset gallery modal. */
export const STYLE_FAMILIES: readonly StyleFamily[] = [
  { id: "auto", label: "From Your Shot" },
  { id: "fruity", label: "Fruity" },
  { id: "pastel", label: "Pastel" },
  { id: "paper", label: "Paper & Print" },
  { id: "minimal", label: "Minimal" },
  { id: "deep", label: "Deep & Magic" },
  { id: "wallpaper", label: "Wallpapers" },
  { id: "device", label: "Frames & 3D" },
];

/**
 * Clean baseline {@link StylePatch} merged beneath every preset so switching styles
 * resets transient effects (grain, vignette, texture, pattern, border, inset, 3D tilt,
 * ghost stack, floor reflection) without touching `content`, `canvas.size`, or `annotations`.
 */
export const STYLE_BASE: StylePatch = {
  canvas: { padding: 88, anchor: "center", bleed: 0 },
  background: {
    grain: { amount: 0, size: 1, seed: 7 },
    texture: null,
    vignette: null,
    pattern: { kind: "none", spacing: 32, opacity: 0.16, color: "#000000" },
    overlay: null,
  },
  card: {
    frame: { id: "none", theme: "auto", monoLights: false, lights: "color" },
    radius: 16,
    smoothing: 0.6,
    border: { width: 0, color: "#ffffff66" },
    inset: { width: 0, color: "auto" },
    shadow: { preset: "soft", strength: 1, color: "#000000" },
    tilt: { rotateX: 0, rotateY: 0, rotateZ: 0, perspective: 3 },
    transform: { scale: 1, offsetX: 0, offsetY: 0 },
    stack: null,
    reflection: null,
  },
};

// Resolve a background preset ID eagerly at module load so missing IDs fail fast in tests.
const bgFill = (id: string) => {
  const p = getBackgroundPreset(id);
  if (!p) throw new Error(`Missing style background preset: ${id}`);
  return p.fill;
};

/** Merge a sparse preset patch onto {@link STYLE_BASE} to guarantee full reset semantics. */
function defStyle(
  raw: Omit<StylePreset, "patch"> & { patch: StylePatch },
): StylePreset {
  return {
    ...raw,
    patch: deepMerge(STYLE_BASE, raw.patch),
  };
}

/** Identifier of the default signature style preset (`"sherbet"`). */
export const DEFAULT_STYLE_ID = "sherbet";

/** Complete catalog of curated one-click style presets across all {@link STYLE_FAMILIES}. */
export const STYLE_PRESETS: readonly StylePreset[] = [
  // From Your Shot (OKLCH adaptive)
  defStyle({
    id: "from-your-shot",
    name: "Matched Mesh",
    family: "auto",
    description: "An OKLab radial mesh synthesized from your screenshot's brand colors.",
    suits: "any",
    patch: {
      canvas: { padding: 92 },
      background: { fill: { kind: "auto", style: "mesh", variant: 0 } },
      card: {
        radius: 16,
        shadow: { preset: "float", strength: 1, color: "#2A1408" },
      },
    },
  }),
  defStyle({
    id: "your-shot-soft",
    name: "Soft Mat",
    family: "auto",
    description: "Gentle tint derived from your capture paired with a matched inset mat.",
    suits: "any",
    patch: {
      canvas: { padding: 84 },
      background: { fill: { kind: "auto", style: "soft", variant: 1 } },
      card: {
        frame: { id: "macos", theme: "auto" },
        radius: 14,
        shadow: { preset: "soft", strength: 1, color: "#000000" },
      },
    },
  }),
  defStyle({
    id: "your-shot-linear",
    name: "Harmonic Sweep",
    family: "auto",
    description: "Smooth diagonal linear gradient tuned to contrast cleanly against your edge.",
    suits: "any",
    patch: {
      canvas: { padding: 92 },
      background: { fill: { kind: "auto", style: "linear", variant: 0 } },
      card: {
        radius: 18,
        border: { width: 4, color: "#ffffff44" },
        shadow: { preset: "dramatic", strength: 1, color: "#000000" },
      },
    },
  }),

  // Fruity
  defStyle({
    id: "sherbet",
    name: "Sherbet Window",
    family: "fruity",
    description: "Signature warm citrus mesh backdrop with crisp macOS window chrome.",
    suits: "any",
    patch: {
      canvas: { padding: 96 },
      background: { fill: bgFill("sc-sherbet-mesh") },
      card: {
        frame: { id: "macos", theme: "auto" },
        radius: 14,
        border: { width: 0, color: "#ffffff55" },
        shadow: { preset: "float", strength: 1, color: "#2A1408" },
      },
    },
  }),
  defStyle({
    id: "flamingo-pop",
    name: "Flamingo Pop",
    family: "fruity",
    description: "Coral-rose studio gradient with glass bezel ring.",
    suits: "any",
    patch: {
      canvas: { padding: 92 },
      background: { fill: bgFill("store_berry") },
      card: {
        frame: { id: "browser", theme: "auto" },
        radius: 16,
        border: { width: 6, color: "#ffffff55" },
        shadow: { preset: "dramatic", strength: 1, color: "#200810" },
      },
    },
  }),
  defStyle({
    id: "mint-soda",
    name: "Mint Soda",
    family: "fruity",
    description: "Refreshing seafoam and azure radial mesh with tilted elevation.",
    suits: "any",
    patch: {
      canvas: { padding: 100 },
      background: { fill: bgFill("sc-mint-soda-mesh") },
      card: {
        frame: { id: "macos", theme: "light" },
        radius: 16,
        shadow: { preset: "float", strength: 1, color: "#0b241d" },
        tilt: { rotateX: 6, rotateY: -12, rotateZ: 0, perspective: 2.8 },
      },
    },
  }),

  // Pastel
  defStyle({
    id: "peach-cream",
    name: "Peach Cream",
    family: "pastel",
    description: "Soft pastel mesh with subtle frosted border.",
    suits: "any",
    patch: {
      canvas: { padding: 88 },
      background: { fill: bgFill("mesh_peach") },
      card: {
        radius: 18,
        border: { width: 5, color: "#ffffff77" },
        shadow: { preset: "soft", strength: 0.9, color: "#000000" },
      },
    },
  }),
  defStyle({
    id: "blue-mist",
    name: "Sky Mist",
    family: "pastel",
    description: "Airy cool blue gradient with browser address pill.",
    suits: "any",
    patch: {
      canvas: { padding: 92 },
      background: { fill: bgFill("store_ocean") },
      card: {
        frame: { id: "browser", theme: "light", browserVariant: "safari" },
        radius: 14,
        shadow: { preset: "float", strength: 0.95, color: "#0e1d36" },
      },
    },
  }),
  defStyle({
    id: "lavender-air",
    name: "Lavender Air",
    family: "pastel",
    description: "Delicate lilac mesh paired with monochrome window lights.",
    suits: "any",
    patch: {
      canvas: { padding: 96 },
      background: { fill: bgFill("mesh_lavender") },
      card: {
        frame: { id: "macos", theme: "light", lights: "mono", monoLights: true },
        radius: 16,
        shadow: { preset: "lifted", strength: 1, color: "#1d1433" },
      },
    },
  }),

  // Paper & Print
  defStyle({
    id: "warm-paper",
    name: "Warm Newsprint",
    family: "paper",
    description: "Editorial stone paper texture with fine grain and hairline card.",
    suits: "any",
    patch: {
      canvas: { padding: 100 },
      background: {
        fill: { kind: "solid", color: "#F6EFE4" },
        grain: { amount: 0.2, size: 1, seed: 12 },
        texture: { kind: "paper", strength: 0.45, seed: 7 },
      },
      card: {
        radius: 12,
        border: { width: 2, color: "#1a141118" },
        shadow: { preset: "paper", strength: 1, color: "#1a1411" },
      },
    },
  }),
  defStyle({
    id: "draft-grid",
    name: "Blueprint Grid",
    family: "paper",
    description: "Figma selection frame over subtle architectural blueprint grid.",
    suits: "any",
    patch: {
      canvas: { padding: 96 },
      background: {
        fill: { kind: "solid", color: "#EFF4FA" },
        pattern: { kind: "grid", spacing: 36, opacity: 0.22, color: "#2D6CDF" },
      },
      card: {
        frame: { id: "canvas", theme: "light", title: "Frame 1", sizeTag: true },
        radius: 8,
        shadow: { preset: "hug", strength: 0.85, color: "#000000" },
      },
    },
  }),

  // Minimal
  defStyle({
    id: "clean-studio",
    name: "Clean Studio",
    family: "minimal",
    description: "Crisp white mat inset frame for clean documentation drops.",
    suits: "any",
    patch: {
      canvas: { padding: 76 },
      background: { fill: { kind: "solid", color: "#EFECE6" } },
      card: {
        radius: 14,
        inset: { width: 16, color: "#FFFFFF" },
        shadow: { preset: "soft", strength: 0.9, color: "#000000" },
      },
    },
  }),
  defStyle({
    id: "stacked-deck",
    name: "Ghost Deck",
    family: "minimal",
    description: "Layered depth stack suggesting a multi-screen walkthrough.",
    suits: "landscape",
    patch: {
      canvas: { padding: 96 },
      background: { fill: bgFill("soft_cream") },
      card: {
        radius: 16,
        shadow: { preset: "float", strength: 1, color: "#2b1d12" },
        stack: { count: 2, x: 14, y: 12, rotate: 3, shrink: 0.04, color: "#ffffff" },
      },
    },
  }),

  // Deep & Magic
  defStyle({
    id: "velvet-espresso",
    name: "Velvet Espresso",
    family: "deep",
    description: "Signature espresso dark mesh with glowing specular border.",
    suits: "any",
    patch: {
      canvas: { padding: 96 },
      background: {
        fill: bgFill("sc-velvet-espresso-mesh"),
        vignette: { strength: 0.35, color: "#000000" },
      },
      card: {
        frame: { id: "macos", theme: "dark" },
        radius: 16,
        border: { width: 2, color: "#ffffff24" },
        shadow: { preset: "glow", strength: 1, color: "#000000" },
      },
    },
  }),
  defStyle({
    id: "magic-prism",
    name: "Prism Noir",
    family: "deep",
    description: "High-contrast dark magic studio gradient with floor mirror reflection.",
    suits: "any",
    patch: {
      canvas: { padding: 96 },
      background: { fill: bgFill("magic_cyan_diagonal") },
      card: {
        radius: 16,
        border: { width: 3, color: "#ffffff2e" },
        shadow: { preset: "deep", strength: 1.05, color: "#000000" },
        reflection: { opacity: 0.35, height: 0.42, gap: 6 },
      },
    },
  }),
  defStyle({
    id: "obsidian-glow",
    name: "Obsidian Glow",
    family: "deep",
    description: "Deep charcoal void with luminous rim and SaaS hero 3D tilt.",
    suits: "any",
    patch: {
      canvas: { padding: 108 },
      background: { fill: { kind: "solid", color: "#121215" } },
      card: {
        frame: { id: "browser", theme: "dark" },
        radius: 14,
        border: { width: 2, color: "#ffffff22" },
        shadow: { preset: "glow", strength: 1.15, color: "#6e56cf" },
        tilt: { rotateX: 8, rotateY: -14, rotateZ: 1, perspective: 2.5 },
      },
    },
  }),

  // Wallpapers
  defStyle({
    id: "wall-satin",
    name: "Strawberry Satin",
    family: "wallpaper",
    description: "Studio velvet silk backdrop paired with soft floating chrome.",
    suits: "any",
    patch: {
      canvas: { padding: 96 },
      background: { fill: bgFill("builtin:strawberry-satin") },
      card: {
        frame: { id: "macos", theme: "dark" },
        radius: 16,
        shadow: { preset: "deep", strength: 1, color: "#000000" },
      },
    },
  }),
  defStyle({
    id: "wall-cosmos",
    name: "Mesh Astra",
    family: "wallpaper",
    description: "High-res WebP studio mesh wallpaper with hero showcase tilt.",
    suits: "any",
    patch: {
      canvas: { padding: 104 },
      background: { fill: bgFill("meshimg:Astra") },
      card: {
        radius: 18,
        border: { width: 4, color: "#ffffff33" },
        shadow: { preset: "dramatic", strength: 1, color: "#000000" },
        tilt: { rotateX: 9, rotateY: 14, rotateZ: -2, perspective: 2.5 },
      },
    },
  }),

  // Frames & 3D
  defStyle({
    id: "iphone-pro-stage",
    name: "iPhone 17 Pro",
    family: "device",
    description: "Photorealistic Titanium iPhone 17 Pro mockup on dark studio halo.",
    suits: "portrait",
    patch: {
      canvas: { padding: 84 },
      background: { fill: bgFill("magic_mint_nebula") },
      card: {
        frame: { id: "hw:iphone-17-pro-front", theme: "dark", screenFit: "cover" },
        shadow: { preset: "deep", strength: 1, color: "#000000" },
      },
    },
  }),
  defStyle({
    id: "macbook-desk",
    name: "MacBook Studio",
    family: "device",
    description: "Vector dark laptop frame over warm studio mesh with floor reflection.",
    suits: "landscape",
    patch: {
      canvas: { padding: 92 },
      background: { fill: bgFill("mesh_sunset") },
      card: {
        frame: { id: "laptop", theme: "dark" },
        shadow: { preset: "float", strength: 1, color: "#000000" },
        reflection: { opacity: 0.25, height: 0.35, gap: 4 },
      },
    },
  }),
  defStyle({
    id: "peek-bottom",
    name: "Corner Peek",
    family: "device",
    description: "Angled browser anchored cleanly into the bottom-right corner bleed.",
    suits: "landscape",
    patch: {
      canvas: { padding: 80, anchor: "bottom-right", bleed: 0.24 },
      background: { fill: bgFill("sc-sherbet-mesh") },
      card: {
        frame: { id: "browser", theme: "auto" },
        radius: 16,
        shadow: { preset: "dramatic", strength: 1, color: "#2b1008" },
      },
    },
  }),
];

/**
 * Look up a curated style preset by ID.
 *
 * @param id Style preset identifier (e.g., `"sherbet"`, `"velvet-espresso"`).
 * @returns Matching {@link StylePreset}, or `undefined` when unknown.
 */
export function getStylePreset(id: string): StylePreset | undefined {
  return STYLE_PRESETS.find((s) => s.id === id);
}
