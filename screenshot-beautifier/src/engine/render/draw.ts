/**
 * @fileoverview Canvas 2D Vector Drawing Primitives
 *
 * Bridges DistriDash Screenshot Beautifier's pure platform-independent `Path`
 * and squircle geometry model (`src/engine/math/path.ts`) to any `Ctx2D`
 * (`CanvasRenderingContext2D` or `OffscreenCanvasRenderingContext2D`).
 *
 * Primary exports:
 * - {@link Shape}: Rounded/squircle box descriptor (`rect`, `radii`, `smoothing`).
 * - {@link withState}: Exception-safe `ctx.save()` / `ctx.restore()` wrapper.
 * - {@link shapePath}, {@link beginPath}, {@link fillPath}, {@link strokePath}, {@link clipPath}
 * - {@link fillRoundedRect}, {@link innerStroke}, {@link fillCircle}, {@link vGradient}
 */
import { toCss } from "../math/color";
import type { Radii, Rect } from "../math/geometry";
import { type Path, roundedRectPath, tracePath } from "../math/path";
import type { Ctx2D } from "./env";

/**
 * Rounded rectangle / continuous squircle geometry descriptor.
 */
export interface Shape {
  /** Axis-aligned bounding box in current transform coordinates. */
  rect: Rect;
  /** Corner radii `[topLeft, topRight, bottomRight, bottomLeft]`. */
  radii: Radii;
  /** Corner smoothing factor (`0` = circular arcs, `0.6` = iOS/Figma continuous squircle). */
  smoothing: number;
}

/**
 * Executes `fn` inside a `ctx.save()` / `ctx.restore()` guard so transforms, clip regions,
 * composite modes, and styles are guaranteed to unwind even if `fn` throws.
 *
 * @param ctx - Target 2D rendering context.
 * @param fn - Callback to execute under the pushed state frame.
 * @returns Return value of `fn`.
 */
export function withState<T>(ctx: Ctx2D, fn: () => T): T {
  ctx.save();
  try {
    return fn();
  } finally {
    ctx.restore();
  }
}

/**
 * Converts a {@link Shape} into a vector {@link Path} using `roundedRectPath`.
 *
 * @param shape - Shape geometry descriptor.
 * @returns Vector path commands ready for `tracePath` or projective transformation.
 */
export function shapePath(shape: Shape): Path {
  return roundedRectPath(shape.rect, shape.radii, shape.smoothing);
}

/**
 * Clears the current Canvas path and traces all commands of `path` onto `ctx`.
 *
 * @param ctx - Target 2D rendering context.
 * @param path - Sequence of `M`/`L`/`C`/`A`/`Z` path commands.
 */
export function beginPath(ctx: Ctx2D, path: Path): void {
  ctx.beginPath();
  tracePath(ctx, path);
}

/**
 * Traces and fills `path` using a CSS color string, gradient, or pattern.
 *
 * @param ctx - Target 2D rendering context.
 * @param path - Vector path to fill.
 * @param style - Color string (normalized via `toCss`), `CanvasGradient`, or `CanvasPattern`.
 * @param rule - Canvas winding rule (`"nonzero"` default or `"evenodd"` for compound holes).
 */
export function fillPath(
  ctx: Ctx2D,
  path: Path,
  style: string | CanvasGradient | CanvasPattern,
  rule: CanvasFillRule = "nonzero",
): void {
  beginPath(ctx, path);
  ctx.fillStyle = typeof style === "string" ? toCss(style) : style;
  ctx.fill(rule);
}

/**
 * Traces and strokes `path` with the specified color and line width.
 *
 * @param ctx - Target 2D rendering context.
 * @param path - Vector path to stroke.
 * @param color - Stroke color string normalized via `toCss`.
 * @param width - Stroke width in current transform units.
 */
export function strokePath(ctx: Ctx2D, path: Path, color: string, width: number): void {
  beginPath(ctx, path);
  ctx.strokeStyle = toCss(color);
  ctx.lineWidth = width;
  ctx.stroke();
}

/**
 * Replaces the active clipping region with the intersection of the current clip and `path`.
 * Caller is responsible for wrapping in {@link withState} or `ctx.save()`/`ctx.restore()`.
 *
 * @param ctx - Target 2D rendering context.
 * @param path - Vector clipping boundary.
 */
export function clipPath(ctx: Ctx2D, path: Path): void {
  beginPath(ctx, path);
  ctx.clip();
}

/**
 * Convenience helper filling a rounded rectangle or squircle in one call.
 *
 * @param ctx - Target 2D rendering context.
 * @param r - Bounding rectangle.
 * @param radii - Uniform corner radius or 4-tuple `[tl, tr, br, bl]`.
 * @param style - Fill color string or `CanvasGradient`.
 * @param smoothing - Corner smoothing in `[0, 1]` (defaults to `0`).
 */
export function fillRoundedRect(
  ctx: Ctx2D,
  r: Rect,
  radii: Radii | number,
  style: string | CanvasGradient,
  smoothing = 0,
): void {
  fillPath(ctx, roundedRectPath(r, radii, smoothing), style);
}

/**
 * Renders an inset (inside-only) stroke around `path` by clipping to `path` and stroking
 * at `2 * width` so the outer half of the stroke is clipped away.
 *
 * @param ctx - Target 2D rendering context.
 * @param path - Closed boundary path.
 * @param color - Stroke color string.
 * @param width - Visible inward stroke thickness in current transform units.
 */
export function innerStroke(ctx: Ctx2D, path: Path, color: string, width: number): void {
  withState(ctx, () => {
    clipPath(ctx, path);
    // Stroke at 2x width under clip so only the inward half (`width`) survives.
    strokePath(ctx, path, color, width * 2);
  });
}

/**
 * Draws and fills a solid circle centered at `(cx, cy)` with radius `r`.
 *
 * @param ctx - Target 2D rendering context.
 * @param cx - Center X coordinate.
 * @param cy - Center Y coordinate.
 * @param r - Circle radius.
 * @param color - Fill color string normalized via `toCss`.
 */
export function fillCircle(ctx: Ctx2D, cx: number, cy: number, r: number, color: string): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = toCss(color);
  ctx.fill();
}

/**
 * Constructs a vertical two-stop linear gradient from `(0, y0)` to `(0, y1)`.
 *
 * @param ctx - Target 2D rendering context.
 * @param y0 - Start Y coordinate (offset `0`).
 * @param y1 - End Y coordinate (offset `1`).
 * @param c0 - Start color string.
 * @param c1 - End color string.
 * @returns Configured `CanvasGradient`.
 */
export function vGradient(
  ctx: Ctx2D,
  y0: number,
  y1: number,
  c0: string,
  c1: string,
): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, toCss(c0));
  g.addColorStop(1, toCss(c1));
  return g;
}
