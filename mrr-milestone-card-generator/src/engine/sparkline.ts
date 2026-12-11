/**
 * @module engine/sparkline
 * Dual-Mode Growth Curve Engine (Preset Trajectories + Real Founder Number Series -> Smooth Bezier Paths).
 *
 * Architectural Role:
 * - Converts either 1-click curve shapes (`steady-climb`, `hockey-stick`, `breakout-spike`, `v-recovery`)
 *   OR freeform numeric founder series (e.g., `"0, 120, 450, 1000"` or `"0; $420; $1.2k"`) into
 *   smooth cubic Bézier spline segments ready for pure Canvas 2D rendering.
 *
 * Critical Invariants & Gotchas:
 * - Spline overshoot clamping: Catmull-Rom tangents on sharp spikes (like `0, 0, 1000`) can overshoot
 *   above max Y or below min Y baseline. Every control point's `y` is explicitly clamped within
 *   `[bounds.y, bounds.y + bounds.h]` so curves never clip outside the Canvas chart region.
 * - Flat sequences (`100, 100, 100`) avoid zero-division (`range === 0`) and draw cleanly centered.
 */
import type { CurveMode, CurvePresetId } from '../types/card';

/** Preset normalized `0..1` curve series mimicking common indie SaaS growth trajectories. */
export const CURVE_PRESET_SERIES: Record<Exclude<CurvePresetId, 'none'>, number[]> = {
  'steady-climb': [8, 16, 25, 37, 48, 63, 79, 100],
  'hockey-stick': [5, 7, 10, 14, 22, 39, 68, 100],
  'breakout-spike': [12, 15, 14, 62, 58, 76, 88, 100],
  'v-recovery': [54, 34, 22, 28, 46, 67, 85, 100],
};

/**
 * Parses founder-entered numeric growth strings into an array of finite numbers.
 * Supports comma, semicolon, or newline delimiters, currency symbols (`$`, `€`, `£`),
 * and optional `k`/`m` magnitude suffixes (e.g., `"0, $240, 680, 1.2k"` -> `[0, 240, 680, 1200]`).
 * Falls back cleanly to whitespace splitting when no comma/semicolon/newline separators exist.
 */
export function parseSeriesInput(raw: string): number[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const hasExplicitDelim = /[,;\n]/.test(trimmed);
  const tokens = hasExplicitDelim
    ? trimmed.split(/[,;\n]+/)
    : trimmed.split(/\s+/);

  const parsed: number[] = [];
  for (const tok of tokens) {
    const clean = tok.trim().replace(/[$€£¥,\s]/g, '');
    if (!clean) continue;

    let mult = 1;
    let numStr = clean;
    if (/k$/i.test(clean)) {
      mult = 1000;
      numStr = clean.slice(0, -1);
    } else if (/m$/i.test(clean)) {
      mult = 1_000_000;
      numStr = clean.slice(0, -1);
    }

    const val = Number(numStr) * mult;
    if (Number.isFinite(val)) {
      parsed.push(val);
    }
    if (parsed.length >= 36) break;
  }

  return parsed;
}

/** Normalized `0..1` data point where `y = 0` is min value (bottom) and `y = 1` is peak value (top). */
export interface NormalizedPoint {
  x: number;
  y: number;
  rawValue: number;
}

/**
 * Resolves and normalizes active chart values from either preset curve shapes or custom input.
 * Returns at least 2 points when plottable, or `[]` when curve is hidden (`preset === 'none'`)
 * or custom series lacks 2 valid numbers.
 */
export function resolveCurvePoints(
  mode: CurveMode,
  preset: CurvePresetId,
  customInput: string
): NormalizedPoint[] {
  if (mode === 'preset' && preset === 'none') return [];

  const rawValues =
    mode === 'custom'
      ? parseSeriesInput(customInput)
      : CURVE_PRESET_SERIES[preset === 'none' ? 'steady-climb' : preset];

  if (rawValues.length < 2) return [];

  const minVal = Math.min(...rawValues);
  const maxVal = Math.max(...rawValues);
  const span = maxVal - minVal;

  return rawValues.map((val, idx) => ({
    x: idx / (rawValues.length - 1),
    // Flat series centers neatly slightly above midline (`0.55`) instead of collapsing or NaN-dividing.
    y: span <= 1e-6 ? 0.55 : (val - minVal) / span,
    rawValue: val,
  }));
}

/** Canvas 2D pixel coordinate + cubic Bézier handle pair ready for `ctx.bezierCurveTo()`. */
export interface BezierSegment {
  cp1x: number;
  cp1y: number;
  cp2x: number;
  cp2y: number;
  endX: number;
  endY: number;
}

export interface SparklineGeometry {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  pixelPoints: Array<{ x: number; y: number; rawValue: number }>;
  segments: BezierSegment[];
}

/**
 * Converts normalized `[0..1]` points into screen-space Catmull-Rom cubic Bézier segments
 * clamped vertically inside `[bounds.y, bounds.y + bounds.h]` to prevent spline overshoot artifacts.
 */
export function buildSmoothSparklineGeometry(
  points: NormalizedPoint[],
  bounds: { x: number; y: number; w: number; h: number }
): SparklineGeometry | null {
  if (points.length < 2) return null;

  const pixelPoints = points.map((pt) => ({
    x: bounds.x + pt.x * bounds.w,
    // Invert Y since Canvas Y grows downward: y=1 (peak) renders near top (`bounds.y`).
    y: bounds.y + (1 - pt.y) * bounds.h,
    rawValue: pt.rawValue,
  }));

  const minY = bounds.y;
  const maxY = bounds.y + bounds.h;
  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  // Smooth tension `0.18` strikes a clean balance between crisp corner tracking and buttery curves.
  const tension = 0.18;

  const segments: BezierSegment[] = [];
  for (let i = 0; i < pixelPoints.length - 1; i++) {
    const p0 = pixelPoints[Math.max(0, i - 1)]!;
    const p1 = pixelPoints[i]!;
    const p2 = pixelPoints[i + 1]!;
    const p3 = pixelPoints[Math.min(pixelPoints.length - 1, i + 2)]!;

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = clampY(p1.y + (p2.y - p0.y) * tension);
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = clampY(p2.y - (p3.y - p1.y) * tension);

    segments.push({
      cp1x,
      cp1y,
      cp2x,
      cp2y,
      endX: p2.x,
      endY: p2.y,
    });
  }

  return {
    startX: pixelPoints[0]!.x,
    startY: pixelPoints[0]!.y,
    endX: pixelPoints[pixelPoints.length - 1]!.x,
    endY: pixelPoints[pixelPoints.length - 1]!.y,
    pixelPoints,
    segments,
  };
}
