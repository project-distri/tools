/**
 * Gradient Editing Model for the Multi-Stop Custom Gradient & Mesh Builder
 * Ported cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { EnginePalette } from "../assets/types";
import { colorToOklch, mixColors, normalizeColor, oklchToHex } from "../math/color";
import { mulberry32 } from "../math/random";
import { resolveAutoFill } from "../palette/suggest";
import type { BackgroundFill, GradientStop, MeshPoint } from "../scene/types";

export type GradientType = "linear" | "radial" | "conic" | "mesh";

export interface GradientEdit {
  type: GradientType;
  angle: number;
  stops: GradientStop[];
}

export const GRADIENT_TYPES: readonly { id: GradientType; label: string }[] = [
  { id: "linear", label: "Linear" },
  { id: "radial", label: "Radial" },
  { id: "conic", label: "Conic" },
  { id: "mesh", label: "Mesh" },
];

export const GRADIENT_ANGLES: readonly number[] = [0, 45, 90, 135, 180, 225, 270, 315];
export const MIN_STOPS = 2;
export const MAX_STOPS = 4;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function spread(n: number): number[] {
  return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : i / (n - 1)));
}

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
    s = [s[0]!, ...s.slice(1, -1).slice(0, MAX_STOPS - 2), s[s.length - 1]!];
  }
  return s;
}

const MESH_LAYOUT: readonly [number, number, number][] = [
  [0.08, 0.1, 0.62],
  [0.92, 0.9, 0.62],
  [0.92, 0.12, 0.55],
  [0.1, 0.92, 0.55],
];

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

export function fromGradientEdit(edit: GradientEdit): BackgroundFill {
  const stops = normalizeStops(edit.stops);
  const angle = ((edit.angle % 360) + 360) % 360;
  switch (edit.type) {
    case "linear":
      return { kind: "linear", angle, stops };
    case "radial":
      return { kind: "radial", cx: 0.5, cy: 0.4, radius: 1.05, stops };
    case "conic": {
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
