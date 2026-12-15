/**
 * @fileoverview 2D Geometry Primitives and Box-Fitting Utilities for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Pure coordinate-space-agnostic geometric helpers shared across vector/hardware frames
 *   (`src/engine/frames/*`), card & group layout (`src/engine/layout/*`), projective matrices
 *   (`src/engine/math/matrix.ts`), and Canvas 2D compositing (`src/engine/render/*`).
 *
 * Invariants:
 * - All operations are pure and return new value objects without mutating inputs.
 * - {@link Rect} uses top-left origin `(x, y)` with non-negative `width` and `height`.
 * - {@link Radii} always stores corners clockwise starting at top-left: `[tl, tr, br, bl]`.
 *
 * Primary exports:
 * - Types: {@link Point}, {@link Size}, {@link Rect}, {@link Radii}
 * - Scalars & rects: {@link degToRad}, {@link clamp}, {@link uniformRadii}, {@link insetRect},
 *   {@link expandRadii}, {@link translateRect}, {@link unionRect}, {@link boundsOfPoints}, {@link rectCorners}
 * - Fitting: {@link containSize}, {@link coverSize}, {@link coverRect}, {@link containRect}
 */

/** 2D Cartesian coordinate pair. */
export interface Point {
  x: number;
  y: number;
}

/** 2D dimensions. */
export interface Size {
  width: number;
  height: number;
}

/** Axis-aligned 2D rectangle defined by top-left `(x, y)` and `(width, height)`. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Per-corner radii clockwise from top-left: `[tl, tr, br, bl]`. */
export type Radii = readonly [number, number, number, number];

/**
 * Convert degrees to radians.
 *
 * @param deg Angle in degrees.
 * @returns Angle in radians.
 */
export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Clamp `n` into the inclusive interval `[min, max]`.
 *
 * @param n Value to clamp.
 * @param min Lower bound.
 * @param max Upper bound.
 * @returns Clamped scalar.
 */
export function clamp(n: number, min: number, max: number): number {
  return n < min ? min : n > max ? max : n;
}

/**
 * Expand a single scalar corner radius into a uniform `[r, r, r, r]` tuple.
 *
 * @param r Radius for all four corners.
 * @returns Uniform {@link Radii} tuple.
 */
export function uniformRadii(r: number): Radii {
  return [r, r, r, r];
}

/**
 * Shrink (positive `d`) or expand (negative `d`) a {@link Rect} uniformly on all four edges.
 *
 * @param r Source rectangle.
 * @param d Inset amount applied to each edge.
 * @returns Adjusted {@link Rect}.
 */
export function insetRect(r: Rect, d: number): Rect {
  return { x: r.x + d, y: r.y + d, width: r.width - 2 * d, height: r.height - 2 * d };
}

/**
 * Offset non-zero corner radii by `d` (clamped at `0`), leaving sharp (`0`) corners square.
 * Used when expanding card borders outward around silhouettes that may have selective sharp corners.
 *
 * @param radii Source per-corner radii.
 * @param d Radial delta (`> 0` grows outward, `< 0` shrinks inward).
 * @returns Adjusted {@link Radii} tuple.
 */
export function expandRadii(radii: Radii, d: number): Radii {
  return radii.map((r) => (r > 0 ? Math.max(0, r + d) : 0)) as unknown as Radii;
}

/**
 * Translate a {@link Rect} by `(dx, dy)`.
 *
 * @param r Source rectangle.
 * @param dx Horizontal offset.
 * @param dy Vertical offset.
 * @returns Translated {@link Rect}.
 */
export function translateRect(r: Rect, dx: number, dy: number): Rect {
  return { ...r, x: r.x + dx, y: r.y + dy };
}

/**
 * Compute the tight axis-aligned bounding rectangle enclosing both `a` and `b`.
 *
 * @param a First rectangle.
 * @param b Second rectangle.
 * @returns Union {@link Rect}.
 */
export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const r = Math.max(a.x + a.width, b.x + b.width);
  const bt = Math.max(a.y + a.height, b.y + b.height);
  return { x, y, width: r - x, height: bt - y };
}

/**
 * Compute the tight axis-aligned bounding rectangle enclosing `points`.
 * Returns a zero-area rect at `(0, 0)` when `points` is empty.
 *
 * @param points List of 2D points.
 * @returns Axis-aligned bounding {@link Rect}.
 */
export function boundsOfPoints(points: readonly Point[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Extract the four corners of `r` in clockwise order: `[topLeft, topRight, bottomRight, bottomLeft]`.
 *
 * @param r Source rectangle.
 * @returns Four corner points ordered clockwise from top-left.
 */
export function rectCorners(r: Rect): [Point, Point, Point, Point] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ];
}

/**
 * Uniformly scale `inner` to fit completely inside `outer` (CSS `object-fit: contain`).
 *
 * @param inner Source dimensions.
 * @param outer Container dimensions.
 * @returns Aspect-preserved scaled {@link Size}.
 */
export function containSize(inner: Size, outer: Size): Size {
  const s = Math.min(outer.width / inner.width, outer.height / inner.height);
  return { width: inner.width * s, height: inner.height * s };
}

/**
 * Uniformly scale `inner` to cover all of `outer` (CSS `object-fit: cover`).
 *
 * @param inner Source dimensions.
 * @param outer Container dimensions.
 * @returns Aspect-preserved scaled {@link Size}.
 */
export function coverSize(inner: Size, outer: Size): Size {
  const s = Math.max(outer.width / inner.width, outer.height / inner.height);
  return { width: inner.width * s, height: inner.height * s };
}

/**
 * Place `inner` scaled to cover `outer`, aligned according to normalized `focus` (`0.5, 0.5` = centered).
 *
 * @param inner Source dimensions.
 * @param outer Target viewport rectangle.
 * @param focus Normalized alignment point in `[0..1]` along the overflowing axis.
 * @returns Positioned {@link Rect} covering `outer`.
 */
export function coverRect(inner: Size, outer: Rect, focus: Point = { x: 0.5, y: 0.5 }): Rect {
  const s = coverSize(inner, outer);
  return {
    x: outer.x + (outer.width - s.width) * focus.x,
    y: outer.y + (outer.height - s.height) * focus.y,
    width: s.width,
    height: s.height,
  };
}

/**
 * Place `inner` scaled to fit inside `outer`, aligned according to normalized `focus` (`0.5, 0.5` = centered).
 *
 * @param inner Source dimensions.
 * @param outer Target viewport rectangle.
 * @param focus Normalized alignment point in `[0..1]` inside slack space.
 * @returns Positioned {@link Rect} contained within `outer`.
 */
export function containRect(inner: Size, outer: Rect, focus: Point = { x: 0.5, y: 0.5 }): Rect {
  const s = containSize(inner, outer);
  return {
    x: outer.x + (outer.width - s.width) * focus.x,
    y: outer.y + (outer.height - s.height) * focus.y,
    width: s.width,
    height: s.height,
  };
}
