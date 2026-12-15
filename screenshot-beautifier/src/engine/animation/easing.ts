/**
 * Deterministic Motion Easing & Window Curves
 *
 * Role in DistriDash Screenshot Beautifier:
 * Provides pure scalar interpolation, sub-interval windowing, an analytical/bisection
 * cubic-Bezier curve solver, and named easing curves mapped from {@link MotionEasing}.
 *
 * Architectural pipeline position:
 * Pure mathematical foundation imported by `engine/animation/timeline.ts` and
 * `engine/animation/presets.ts` for frame-exact motion evaluation across stage playback
 * and GIF/MP4/WebM exports.
 *
 * Data flow & invariants:
 * - Every {@link Ease} function clamps inputs to `[0, 1]` and satisfies `ease(0) === 0`
 *   and `ease(1) === 1`.
 * - {@link cubicBezier} solves `x(u) = t` via 8 Newton-Raphson iterations and falls back to
 *   24-step binary bisection whenever the derivative vanishes or Newton escapes `[0, 1]`,
 *   guaranteeing bounded latency and cross-browser determinism.
 *
 * Primary exports:
 * {@link Ease}, {@link lerp}, {@link window01}, {@link cubicBezier}, {@link linear},
 * {@link easeInOut}, {@link easeOut}, {@link easeIn}, {@link easePop}, {@link easeSine},
 * {@link easeBack}, {@link getEasing}.
 */
import type { MotionEasing } from "../scene/types";

/** Pure normalized timing function mapping progress `t in [0, 1]` to eased output. */
export type Ease = (t: number) => number;

const clamp01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t);

/**
 * Linearly interpolate between `a` and `b` by factor `t`.
 *
 * @param a Start value returned at `t = 0`.
 * @param b End value returned at `t = 1`.
 * @param t Interpolation factor (unclamped, allowing controlled overshoot when desired).
 * @returns Interpolated scalar `a + (b - a) * t`.
 */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Map a global progress value `t` onto the clamped `[0, 1]` ramp over sub-window `[start, end]`.
 *
 * @param t Normalized input progress.
 * @param start Window start threshold (`0` output below this point).
 * @param end Window end threshold (`1` output at or above this point).
 * @returns Clamped `[0, 1]` progress inside the active window (step function if `end <= start`).
 */
export function window01(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp01((t - start) / (end - start));
}

/**
 * Build a deterministic CSS-style cubic-Bezier easing curve with control points
 * `(0, 0)`, `(x1, y1)`, `(x2, y2)`, `(1, 1)`.
 *
 * @param x1 First control point X coordinate in `[0, 1]`.
 * @param y1 First control point Y coordinate (may exceed `[0, 1]` for spring overshoot).
 * @param x2 Second control point X coordinate in `[0, 1]`.
 * @param y2 Second control point Y coordinate.
 * @returns Pure {@link Ease} function solving `y(u)` for `x(u) = clamp01(t)`.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Ease {
  // Precompute Horner-form polynomial coefficients for B_x(u) and B_y(u).
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sy = (u: number) => ((ay * u + by) * u + cy) * u;
  const dx = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  return (t: number) => {
    const x = clamp01(t);
    if (x === 0 || x === 1) return x;
    let u = x;
    // Fast Newton-Raphson convergence for monotonic interior segments.
    for (let i = 0; i < 8; i++) {
      const err = sx(u) - x;
      const d = dx(u);
      if (Math.abs(d) < 1e-7) break;
      u -= err / d;
    }
    // Guaranteed-convergent bisection fallback if Newton overshoots or hits a flat slope.
    if (!(u >= 0 && u <= 1) || Math.abs(sx(u) - x) > 1e-7) {
      let lo = 0;
      let hi = 1;
      u = x;
      for (let i = 0; i < 24; i++) {
        if (sx(u) < x) lo = u;
        else hi = u;
        u = (lo + hi) / 2;
      }
    }
    return sy(u);
  };
}

/** Clamped identity linear ramp (`t -> clamp01(t)`). */
export const linear: Ease = (t) => clamp01(t);

/** Symmetric smooth acceleration/deceleration curve (`cubic-bezier(0.65, 0, 0.35, 1)`). */
export const easeInOut = cubicBezier(0.65, 0, 0.35, 1);

/** Snappy deceleration curve settling softly at the end (`cubic-bezier(0.22, 1, 0.36, 1)`). */
export const easeOut = cubicBezier(0.22, 1, 0.36, 1);

/** Accelerating ease-in curve (`cubic-bezier(0.55, 0, 1, 0.45)`). */
export const easeIn = cubicBezier(0.55, 0, 1, 0.45);

/** Overshooting pop curve (`cubic-bezier(0.34, 1.56, 0.64, 1)`). */
export const easePop = cubicBezier(0.34, 1.56, 0.64, 1);

/** Gentle half-cosine ease-in-out curve `(1 - cos(pi * t)) / 2`. */
export const easeSine: Ease = (t) => (1 - Math.cos(Math.PI * clamp01(t))) / 2;

/**
 * Analytic ease-out-back spring curve with subtle overshoot past `1.0` before settling.
 *
 * @param t Normalized input progress in `[0, 1]`.
 * @returns Eased value with overshoot near the end of the interval.
 */
export const easeBack: Ease = (t) => {
  const x = clamp01(t);
  const s = 1.70158;
  const u = x - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
};

const EASINGS: Record<MotionEasing, Ease> = {
  linear,
  smooth: easeInOut,
  snappy: easeOut,
  gentle: easeSine,
  bounce: easeBack,
};

/**
 * Look up the {@link Ease} implementation corresponding to a {@link MotionEasing} preset ID.
 *
 * @param id Named easing identifier from `AnimationSpec.easing`.
 * @returns Matching {@link Ease} function, falling back to {@link easeInOut} if unknown.
 */
export function getEasing(id: MotionEasing): Ease {
  return EASINGS[id] ?? easeInOut;
}
