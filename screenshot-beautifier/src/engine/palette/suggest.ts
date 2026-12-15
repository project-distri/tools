/**
 * Palette-Derived OKLCH Background Suggestions
 *
 * Role in DistriDash Screenshot Beautifier:
 * Synthesizes balanced, studio-grade {@link BackgroundFill} presets directly from a
 * screenshot's extracted {@link EnginePalette} across five styles (`mesh`, `linear`,
 * `radial`, `solid`, `soft`). Lightness and chroma stay tightly bounded in perceptual
 * OKLCH space so the backdrop elevates rather than overpowers the screenshot.
 *
 * Architectural pipeline position:
 * Consumed by `resolveAutoFill()` whenever a scene uses `{ kind: "auto", ... }`, by
 * `generateBeautifyLooks()` (`palette/beautify.ts`) for the `"curated"` matched-mesh
 * look, and by `toGradientEdit()` (`presets/gradient.ts`).
 *
 * Invariants:
 * - Always produces 6 harmonic hue-pair variants per style (`suggestBackgrounds`).
 * - Variant index `4` in `linear`, `mesh`, and `solid` intentionally supplies a dark
 *   moody option so light-mode screenshots also receive dark backdrop pairings.
 * - Falls back cleanly to {@link NEUTRAL_PALETTE} when no screenshot is loaded yet.
 *
 * Primary exports:
 * {@link suggestBackgrounds}, {@link suggestMixed}, {@link resolveAutoFill},
 * {@link NEUTRAL_PALETTE}.
 */
import type { EnginePalette } from "../assets/types";
import { type OKLCH, colorToOklch, oklchToHex } from "../math/color";
import type { AutoBackgroundStyle, BackgroundFill } from "../scene/types";

// Curated warm-to-cool OKLCH hue cycle used when a screenshot has no chromatic swatches.
const FALLBACK_HUES = [35, 355, 300, 250, 170, 75] as const;

interface HueSet {
  h0: number;
  h1: number;
}

const wrap = (h: number) => ((h % 360) + 360) % 360;

function lchOfSwatch(hex: string, pre?: OKLCH): OKLCH {
  return pre ?? colorToOklch(hex);
}

/**
 * Derive 6 harmonious `[h0, h1]` OKLCH hue pairs from `p`'s primary vibrant hue and
 * secondary distinct chromatic swatch (separated by `> 30°` on the hue circle).
 */
function hueSets(p: EnginePalette): HueSet[] {
  if (p.achromatic) {
    return FALLBACK_HUES.map((h0, i) => ({
      h0,
      h1: FALLBACK_HUES[(i + 1) % FALLBACK_HUES.length]!,
    }));
  }
  const h0 = colorToOklch(p.vibrant).h;
  const other = p.swatches.find((s) => {
    const lch = lchOfSwatch(s.hex, (s as { lch?: OKLCH }).lch);
    // Shortest circular angular distance > 30 degrees ensures secondary accent contrast.
    return lch.C >= 0.045 && Math.abs(((lch.h - h0 + 540) % 360) - 180) > 30;
  });
  const h1 = other ? colorToOklch(other.hex).h : wrap(h0 + 40);
  return [
    { h0, h1: wrap(h0 + 38) }, // Analogous warm-forward pair
    { h0, h1 }, // Exact primary + secondary screenshot swatches
    { h0: wrap(h0 - 28), h1: wrap(h0 + 28) }, // Split analogous bracket
    { h0, h1: wrap(h0 + 180) }, // Direct complement
    { h0: wrap(h0 + 120), h1: wrap(h0 + 200) }, // Triadic dark-mode pair
    { h0: wrap(h0 - 60), h1: h0 }, // Cool-leading lead-in
  ];
}

const c = (L: number, C: number, h: number) => oklchToHex({ L, C, h: wrap(h) });

function linear(set: HueSet, i: number): BackgroundFill {
  const dark = i === 4;
  return {
    kind: "linear",
    angle: [135, 160, 120, 145, 135, 200][i % 6]!,
    stops: dark
      ? [
          { offset: 0, color: c(0.32, 0.08, set.h0) },
          { offset: 1, color: c(0.18, 0.06, set.h1) },
        ]
      : [
          { offset: 0, color: c(0.86, 0.1, set.h0) },
          { offset: 1, color: c(0.7, 0.15, set.h1) },
        ],
  };
}

function radial(set: HueSet, i: number): BackgroundFill {
  return {
    kind: "radial",
    cx: 0.5,
    cy: i % 2 ? 0.2 : 0.35,
    radius: 1.1,
    stops: [
      { offset: 0, color: c(0.93, 0.06, set.h0) },
      { offset: 0.55, color: c(0.78, 0.12, set.h0) },
      { offset: 1, color: c(0.66, 0.13, set.h1) },
    ],
  };
}

function mesh(set: HueSet, i: number): BackgroundFill {
  const { h0, h1 } = set;
  // Interpolate the shorter circular arc between `h0` and `h1` for a cohesive base tint.
  const mid = wrap(h0 + (((h1 - h0 + 540) % 360) - 180) / 2);
  const dark = i === 4;
  const Lb = dark ? 0.22 : 0.9;
  const Lp = dark ? 0.42 : 0.78;
  return {
    kind: "mesh",
    base: c(Lb, 0.04, mid),
    points: [
      { x: 0.08, y: 0.1, color: c(Lp + 0.04, 0.13, h0), radius: 0.55 },
      { x: 0.92, y: 0.18, color: c(Lp, 0.15, h1), radius: 0.5 },
      { x: 0.78, y: 0.95, color: c(Lp - 0.04, 0.14, wrap(h0 + 20)), radius: 0.55 },
      { x: 0.12, y: 0.88, color: c(Lp + 0.06, 0.1, mid), radius: 0.5 },
      { x: 0.5, y: 0.5, color: c(Lb + (dark ? 0.08 : 0.04), 0.05, mid), radius: 0.35 },
    ],
  };
}

function solid(set: HueSet, i: number): BackgroundFill {
  const L = [0.86, 0.78, 0.93, 0.68, 0.24, 0.9][i % 6]!;
  return { kind: "solid", color: c(L, L < 0.3 ? 0.04 : 0.09, set.h0) };
}

function soft(set: HueSet, i: number): BackgroundFill {
  return {
    kind: "linear",
    angle: 180,
    stops: [
      { offset: 0, color: c(0.97, 0.025, set.h0) },
      { offset: 1, color: c(0.91, 0.045, i % 2 ? set.h1 : set.h0) },
    ],
  };
}

const BUILDERS: Record<AutoBackgroundStyle, (set: HueSet, i: number) => BackgroundFill> = {
  mesh,
  linear,
  radial,
  solid,
  soft,
};

/**
 * Generate 6 palette-derived {@link BackgroundFill} variants for a given auto-background style.
 *
 * @param palette Extracted screenshot palette.
 * @param style Target synthesis mode (`"mesh"`, `"linear"`, `"radial"`, `"solid"`, or `"soft"`).
 * @returns Array of 6 bounded OKLCH background fills.
 */
export function suggestBackgrounds(
  palette: EnginePalette,
  style: AutoBackgroundStyle,
): BackgroundFill[] {
  return hueSets(palette).map((set, i) => BUILDERS[style](set, i));
}

/**
 * Curated 6-card mixed showcase blending mesh, linear, soft mat, radial halo,
 * complementary mesh, and dark-accent gradient derived from `palette`.
 *
 * @param palette Extracted screenshot palette.
 * @returns Labeled background fill suggestions for quick picker strips and smart shuffle.
 */
export function suggestMixed(palette: EnginePalette): { label: string; fill: BackgroundFill }[] {
  const sets = hueSets(palette);
  return [
    { label: "Matched Mesh", fill: mesh(sets[0]!, 0) },
    { label: "Harmonic Linear", fill: linear(sets[0]!, 0) },
    { label: "Soft Mat", fill: soft(sets[1]!, 1) },
    { label: "Studio Halo", fill: radial(sets[2]!, 2) },
    { label: "Split Neon Mesh", fill: mesh(sets[3]!, 3) },
    { label: "Midnight Accent", fill: linear(sets[4]!, 4) },
  ];
}

/**
 * Resolve a declarative `{ kind: "auto", style, variant }` fill into a concrete renderable
 * {@link BackgroundFill} using `palette` (falling back to {@link NEUTRAL_PALETTE}).
 *
 * @param fill Scene auto-background fill descriptor.
 * @param palette Extracted screenshot palette, or `null`/`undefined` when no screenshot is active.
 * @returns Concrete `mesh`, `linear`, `radial`, or `solid` {@link BackgroundFill}.
 */
export function resolveAutoFill(
  fill: Extract<BackgroundFill, { kind: "auto" }>,
  palette: EnginePalette | null | undefined,
): BackgroundFill {
  const p = palette ?? NEUTRAL_PALETTE;
  const list = suggestBackgrounds(p, fill.style);
  return list[(fill.variant ?? 0) % list.length]!;
}

/** Warm neutral fallback palette used when no screenshot asset is loaded or analyzed yet. */
export const NEUTRAL_PALETTE: EnginePalette = {
  swatches: [{ hex: "#ffffff", weight: 1 }],
  dominant: "#ffffff",
  vibrant: "#ffb38a",
  muted: "#e6ddd1",
  dark: "#2f2520",
  light: "#ffffff",
  edge: "#ffffff",
  achromatic: true,
};
