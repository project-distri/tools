/**
 * Interactive Multi-Stop Gradient & Radial Mesh Editing Model
 *
 * Role in DistriDash Screenshot Beautifier:
 * Provides a bidirectional editing view ({@link GradientEdit}) over engine
 * {@link BackgroundFill} values so users can interactively switch between linear,
 * radial, conic, and OKLab mesh modes, insert/remove/recolor 2–4 gradient stops,
 * randomize mesh control points, and shift backdrop hue in perceptual OKLCH space.
 *
 * Architectural pipeline position:
 * Drives the custom gradient builder UI inside the left-rail Background panel
 * (`LeftRail.tsx`) and converts edits back into canonical `scene.background.fill`
 * descriptors for `drawBackground()` (`render/background.ts`).
 *
 * Invariants:
 * - Stop offsets are always clamped to `[0, 1]` and sorted ascending.
 * - Stop counts are clamped to `[MIN_STOPS (2), MAX_STOPS (4)]`.
 * - Conic gradients automatically append a closing wrap-around stop at offset `1`
 *   matching stop `0` when converting from {@link GradientEdit}, and unwrap it cleanly
 *   on {@link toGradientEdit}.
 *
 * Primary exports:
 * {@link GradientType}, {@link GradientEdit}, {@link GRADIENT_TYPES},
 * {@link GRADIENT_ANGLES}, {@link MIN_STOPS}, {@link MAX_STOPS}, {@link colorAt},
 * {@link normalizeStops}, {@link toGradientEdit}, {@link fromGradientEdit},
 * {@link shuffleMesh}, {@link hueShiftFill}, {@link paletteStopSuggestions}.
 */
import type { EnginePalette } from "../assets/types";
import { colorToOklch, mixColors, normalizeColor, oklchToHex } from "../math/color";
import { mulberry32 } from "../math/random";
import { resolveAutoFill } from "../palette/suggest";
import type { BackgroundFill, GradientStop, MeshPoint } from "../scene/types";

/** Gradient rendering modes exposed in the custom backdrop editor. */
export type GradientType = "linear" | "radial" | "conic" | "mesh";

/** Normalized editor representation of a linear, radial, conic, or mesh fill. */
export interface GradientEdit {
  /** Active gradient family. */
  type: GradientType;
  /** Direction angle in degrees `[0, 360)` (used by `linear` and `conic` fills). */
  angle: number;
  /** Ordered color stops (`MIN_STOPS` to `MAX_STOPS`) with normalized `[0, 1]` offsets. */
  stops: GradientStop[];
}

/** Ordered UI selector options for {@link GradientType}. */
export const GRADIENT_TYPES: readonly { id: GradientType; label: string }[] = [
  { id: "linear", label: "Linear" },
  { id: "radial", label: "Radial" },
  { id: "conic", label: "Conic" },
  { id: "mesh", label: "Mesh" },
];

/** Quick-pick 45-degree compass snap angles for gradient direction controls. */
export const GRADIENT_ANGLES: readonly number[] = [0, 45, 90, 135, 180, 225, 270, 315];

/** Minimum number of gradient stops enforced by {@link normalizeStops}. */
export const MIN_STOPS = 2;

/** Maximum number of gradient stops enforced by {@link normalizeStops}. */
export const MAX_STOPS = 4;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Generate `n` evenly spaced stop offsets across `[0, 1]`. */
function spread(n: number): number[] {
  return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : i / (n - 1)));
}

/**
 * Sample the perceptually mixed color along `stops` at normalized position `t` in `[0, 1]`.
 *
 * @param stops Gradient color stops (may be unsorted).
 * @param t Normalized position along the gradient ramp `[0, 1]`.
 * @returns Interpolated CSS color string, or `"#ffffff"` when `stops` is empty.
 */
export function colorAt(stops: readonly GradientStop[], t: number): string {
  const s = [...stops].sort((a, b) => a.offset - b.offset);
  if (s.length === 0) return "#ffffff";
  if (t <= s[0]!.offset) return s[0]!.color;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1]!;
    const b = s[i]!;
    if (t <= b.offset) {
      const u = b.offset > a.offset ? (t - a.offset) / (b.offset - a.offset) : 0;
      return mixColors(a.color, b.color, u);
    }
  }
  return s[s.length - 1]!.color;
}

/**
 * Sanitize, sort, and bound a list of gradient stops to `[MIN_STOPS, MAX_STOPS]`.
 * Invalid CSS color inputs fall back safely to `"#ffffff"`.
 *
 * @param stops Raw gradient stops from user edits or scene serialization.
 * @returns Validated, sorted array of 2–4 {@link GradientStop} entries.
 */
export function normalizeStops(stops: readonly GradientStop[]): GradientStop[] {
  let s = stops
    .map((x) => {
      try {
        return { offset: clamp01(x.offset), color: normalizeColor(x.color) };
      } catch {
        return { offset: clamp01(x.offset), color: "#ffffff" };
      }
    })
    .sort((a, b) => a.offset - b.offset);
  if (s.length === 0) s = [{ offset: 0, color: "#ffffff" }];
  if (s.length === 1) s = [s[0]!, { offset: 1, color: s[0]!.color }];
  if (s.length > MAX_STOPS) {
    // Preserve first and last endpoint stops while truncating excess interior stops.
    s = [s[0]!, ...s.slice(1, -1).slice(0, MAX_STOPS - 2), s[s.length - 1]!];
  }
  return s;
}

/** Default corner-anchored `[x, y, radius]` layout slots when building a mesh from stops. */
const MESH_LAYOUT: readonly [number, number, number][] = [
  [0.08, 0.1, 0.62],
  [0.92, 0.9, 0.62],
  [0.92, 0.12, 0.55],
  [0.1, 0.92, 0.55],
];

/**
 * Convert any engine {@link BackgroundFill} into an editable {@link GradientEdit} model.
 * Auto fills are first resolved against `palette`; solids synthesize a subtle 18% shade ramp;
 * image/css/none fills seed a warm default gradient so the editor always opens populated.
 *
 * @param fill Current scene background fill.
 * @param palette Optional extracted screenshot palette used to resolve `"auto"` fills.
 * @returns Editable {@link GradientEdit} descriptor.
 */
export function toGradientEdit(
  fill: BackgroundFill,
  palette: EnginePalette | null = null,
): GradientEdit {
  const f = fill.kind === "auto" ? resolveAutoFill(fill, palette) : fill;
  switch (f.kind) {
    case "linear":
      return { type: "linear", angle: f.angle, stops: normalizeStops(f.stops) };
    case "radial":
      return { type: "radial", angle: 135, stops: normalizeStops(f.stops) };
    case "conic": {
      let stops = f.stops;
      const last = stops[stops.length - 1];
      // Strip the redundant seam-closing wrap stop at offset 1 and rescale remaining offsets back to [0, 1].
      if (
        stops.length > 2 &&
        last &&
        last.offset >= 0.9999 &&
        stops[0] &&
        last.color.toLowerCase() === stops[0].color.toLowerCase()
      ) {
        const rest = stops.slice(0, -1);
        const k = (rest.length - 1) / rest.length;
        stops = rest.map((s) => ({ ...s, offset: Math.min(1, s.offset / Math.max(0.01, k)) }));
      }
      return { type: "conic", angle: f.angle, stops: normalizeStops(stops) };
    }
    case "mesh": {
      const colors = [f.base, ...f.points.map((p) => p.color)].slice(0, MAX_STOPS);
      const offsets = spread(colors.length);
      return {
        type: "mesh",
        angle: 135,
        stops: normalizeStops(colors.map((c, i) => ({ offset: offsets[i]!, color: c }))),
      };
    }
    case "solid":
      return {
        type: "linear",
        angle: 135,
        stops: [
          { offset: 0, color: normalizeColor(f.color) },
          { offset: 1, color: mixColors(f.color, "#000000", 0.18) },
        ],
      };
    default:
      return {
        type: "linear",
        angle: 135,
        stops: [
          { offset: 0, color: "#ffb38a" },
          { offset: 1, color: "#ff6f91" },
        ],
      };
  }
}

/**
 * Serialize a {@link GradientEdit} back into a canonical {@link BackgroundFill}.
 *
 * @param edit Edited gradient type, angle, and stops.
 * @returns Canonical scene {@link BackgroundFill}.
 */
export function fromGradientEdit(edit: GradientEdit): BackgroundFill {
  const stops = normalizeStops(edit.stops);
  const angle = ((edit.angle % 360) + 360) % 360;
  switch (edit.type) {
    case "linear":
      return { kind: "linear", angle, stops };
    case "radial":
      return { kind: "radial", cx: 0.5, cy: 0.4, radius: 1.05, stops };
    case "conic": {
      // Compress stops into [0, (n-1)/n] and duplicate stop 0 at offset 1 so the conic wheel loops smoothly.
      const n = stops.length;
      const k = (n - 1) / n;
      const wheel = [
        ...stops.map((s) => ({ ...s, offset: Math.round(s.offset * k * 10000) / 10000 })),
        { offset: 1, color: stops[0]!.color },
      ];
      return { kind: "conic", cx: 0.5, cy: 0.5, angle, stops: wheel };
    }
    case "mesh": {
      const [base, ...rest] = stops.map((s) => s.color);
      const points: MeshPoint[] = rest.map((color, i) => {
        const [x, y, radius] = MESH_LAYOUT[i % MESH_LAYOUT.length]!;
        return { x, y, color, radius };
      });
      if (points.length === 0) points.push({ x: 0.5, y: 0.5, color: base!, radius: 0.6 });
      return { kind: "mesh", base: base!, points };
    }
  }
}

/**
 * Deterministically re-scatter every radial control point `(x, y, radius)` of a mesh fill
 * using a seeded PRNG while preserving all point colors and the base color.
 *
 * @param fill Existing OKLab mesh fill.
 * @param seed Integer seed controlling point coordinates (`x, y in [0.05, 0.95]`, `radius in [0.45, 0.75]`).
 * @returns New mesh fill with shuffled control point positions.
 */
export function shuffleMesh(
  fill: Extract<BackgroundFill, { kind: "mesh" }>,
  seed: number,
): Extract<BackgroundFill, { kind: "mesh" }> {
  const rng = mulberry32(seed >>> 0 || 1);
  return {
    ...fill,
    points: fill.points.map((p) => ({
      ...p,
      x: Math.round((0.05 + rng() * 0.9) * 1000) / 1000,
      y: Math.round((0.05 + rng() * 0.9) * 1000) / 1000,
      radius: Math.round((0.45 + rng() * 0.3) * 1000) / 1000,
    })),
  };
}

/**
 * Rotate all color stops or mesh points of a fill around the perceptual OKLCH hue wheel
 * while preserving lightness and chroma (gamut-clamped via `oklchToHex`).
 *
 * @param fill Source {@link BackgroundFill}.
 * @param degrees Signed hue rotation in degrees.
 * @returns Hue-shifted fill (or `fill` unchanged for non-parametric fills such as `"image"` or `"css"`).
 */
export function hueShiftFill(fill: BackgroundFill, degrees: number): BackgroundFill {
  const shift = (hex: string) => {
    try {
      const c = colorToOklch(hex);
      return oklchToHex({ ...c, h: (((c.h + degrees) % 360) + 360) % 360 });
    } catch {
      return hex;
    }
  };
  switch (fill.kind) {
    case "solid":
      return { ...fill, color: shift(fill.color) };
    case "linear":
    case "radial":
    case "conic":
      return { ...fill, stops: fill.stops.map((s) => ({ ...s, color: shift(s.color) })) };
    case "mesh":
      return {
        ...fill,
        base: shift(fill.base),
        points: fill.points.map((p) => ({ ...p, color: shift(p.color) })),
      };
    default:
      return fill;
  }
}

/**
 * Collect up to 8 deduplicated, normalized hex color suggestions from an extracted
 * screenshot palette (`vibrant`, `light`, `dominant`, `muted`, `dark`, and top swatches)
 * for quick stop-picking inside the gradient editor.
 *
 * @param palette Extracted screenshot palette or `null`.
 * @returns Deduplicated array of normalized CSS hex colors (max length 8).
 */
export function paletteStopSuggestions(palette: EnginePalette | null): string[] {
  if (!palette) return [];
  const list = [
    palette.vibrant,
    palette.light,
    palette.dominant,
    palette.muted,
    palette.dark,
    ...palette.swatches.map((s) => s.hex),
  ];
  return [...new Set(list.filter(Boolean).map((c) => normalizeColor(c)))].slice(0, 8);
}
