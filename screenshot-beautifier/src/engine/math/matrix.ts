/**
 * @fileoverview 3x3 Projective Homography and 3D Card-Tilt Projection Math for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Powers card-to-canvas transforms in `src/engine/layout/layout.ts` and `group.ts`,
 *   inverse pointer hit-testing (`canvasToContent`), vector silhouette warping (`projectPath`),
 *   projected drop shadows (`src/engine/render/shadow.ts`), and inverse-homography texture sampling
 *   (`src/engine/render/perspective.ts`).
 *
 * Coordinate convention & invariants:
 * - {@link Mat3} stores a 3x3 homogeneous matrix in row-major order `[m0, m1, m2, m3, m4, m5, m6, m7, m8]`.
 * - Column vectors `(x, y, 1)^T` transform as `p' = M * p`; composition `multiply(A, B)` applies `B` first, then `A`.
 * - 3D tilt applies Euler angles in intrinsic `Z -> X -> Y` order around the card center before pinhole
 *   perspective division at focal distance `d`.
 * - Depth division clamps `d - z >= 0.05 * d` so extreme pitch/yaw never crosses the camera plane.
 *
 * Primary exports:
 * - {@link Mat3}, {@link IDENTITY}, {@link multiply}, {@link translation}, {@link scaling}, {@link rotation}
 * - {@link applyMat3}, {@link invert}, {@link isAffine}, {@link squareToQuad}, {@link rectToQuad}
 * - {@link isFlatTilt}, {@link projectTiltPoint}, {@link tiltHomography}, {@link perspectiveMagnification}
 */
import type { Tilt3D } from "../scene/types";
import { type Point, type Rect, boundsOfPoints, degToRad, rectCorners } from "./geometry";

/** Row-major 3x3 homogeneous transformation matrix tuple `[m0..m8]`. */
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** 3x3 identity matrix leaving points unchanged. */
export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/**
 * Multiply two row-major 3x3 matrices (`m * n`), applying `n` followed by `m`.
 *
 * @param m Outer (left) matrix.
 * @param n Inner (right) matrix.
 * @returns Product matrix `m * n`.
 */
export function multiply(m: Mat3, n: Mat3): Mat3 {
  return [
    m[0] * n[0] + m[1] * n[3] + m[2] * n[6],
    m[0] * n[1] + m[1] * n[4] + m[2] * n[7],
    m[0] * n[2] + m[1] * n[5] + m[2] * n[8],
    m[3] * n[0] + m[4] * n[3] + m[5] * n[6],
    m[3] * n[1] + m[4] * n[4] + m[5] * n[7],
    m[3] * n[2] + m[4] * n[5] + m[5] * n[8],
    m[6] * n[0] + m[7] * n[3] + m[8] * n[6],
    m[6] * n[1] + m[7] * n[4] + m[8] * n[7],
    m[6] * n[2] + m[7] * n[5] + m[8] * n[8],
  ];
}

/**
 * Construct a 2D translation matrix `T(tx, ty)`.
 *
 * @param tx Horizontal offset.
 * @param ty Vertical offset.
 * @returns Homogeneous translation matrix.
 */
export function translation(tx: number, ty: number): Mat3 {
  return [1, 0, tx, 0, 1, ty, 0, 0, 1];
}

/**
 * Construct a 2D scaling matrix `S(sx, sy)`.
 *
 * @param sx Horizontal scale factor.
 * @param sy Vertical scale factor (defaults to `sx` for uniform scale).
 * @returns Homogeneous scale matrix.
 */
export function scaling(sx: number, sy = sx): Mat3 {
  return [sx, 0, 0, 0, sy, 0, 0, 0, 1];
}

/**
 * Construct a 2D counter-clockwise rotation matrix `R(rad)` around the origin.
 *
 * @param rad Angle in radians.
 * @returns Homogeneous rotation matrix.
 */
export function rotation(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

/**
 * Transform a 2D point by homogeneous matrix `m` and perform perspective divide by `w`.
 *
 * @param m Projective or affine 3x3 matrix.
 * @param p Input 2D point.
 * @returns Projected 2D point.
 */
export function applyMat3(m: Mat3, p: Point): Point {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return {
    x: (m[0] * p.x + m[1] * p.y + m[2]) / w,
    y: (m[3] * p.x + m[4] * p.y + m[5]) / w,
  };
}

/**
 * Compute the exact inverse of a 3x3 matrix via cofactor expansion.
 *
 * @param m Matrix to invert.
 * @returns Inverse matrix, or `null` when singular (`|det| < 1e-12`).
 */
export function invert(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  return [
    A * inv,
    -(b * i - c * h) * inv,
    (b * f - c * e) * inv,
    B * inv,
    (a * i - c * g) * inv,
    -(a * f - c * d) * inv,
    C * inv,
    -(a * h - b * g) * inv,
    (a * e - b * d) * inv,
  ];
}

/**
 * Test whether matrix `m` has negligible projective bottom row (`m[6] == 0, m[7] == 0, m[8] == 1`).
 * Used to dispatch fast native Canvas 2D `setTransform` instead of software perspective warping.
 *
 * @param m Matrix to test.
 * @param eps Tolerance threshold (defaults to `1e-9`).
 * @returns `true` if `m` behaves as a pure 2D affine transform.
 */
export function isAffine(m: Mat3, eps = 1e-9): boolean {
  return Math.abs(m[6]) < eps && Math.abs(m[7]) < eps && Math.abs(m[8] - 1) < eps;
}

/**
 * Solve the unique planar homography mapping the unit square `(0,0), (1,0), (1,1), (0,1)`
 * onto an arbitrary convex destination quad `(p0, p1, p2, p3)`.
 *
 * @param p0 Mapped `(0, 0)` (top-left).
 * @param p1 Mapped `(1, 0)` (top-right).
 * @param p2 Mapped `(1, 1)` (bottom-right).
 * @param p3 Mapped `(0, 1)` (bottom-left).
 * @returns Projective {@link Mat3} mapping unit square coordinates to the target quad.
 */
export function squareToQuad(p0: Point, p1: Point, p2: Point, p3: Point): Mat3 {
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  // Diagonal mismatch vector: vanishes identically when p0..p3 form an affine parallelogram.
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  if (Math.abs(sx) < 1e-12 && Math.abs(sy) < 1e-12) {
    return [p1.x - p0.x, p3.x - p0.x, p0.x, p1.y - p0.y, p3.y - p0.y, p0.y, 0, 0, 1];
  }
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return [
    p1.x - p0.x + g * p1.x,
    p3.x - p0.x + h * p3.x,
    p0.x,
    p1.y - p0.y + g * p1.y,
    p3.y - p0.y + h * p3.y,
    p0.y,
    g,
    h,
    1,
  ];
}

/**
 * Compute the homography mapping axis-aligned rectangle `src` onto destination quad corners `dst`.
 *
 * @param src Source axis-aligned rectangle.
 * @param dst Destination quad corners `[topLeft, topRight, bottomRight, bottomLeft]`.
 * @returns Composite {@link Mat3} normalizing `src` to unit square and applying `squareToQuad`.
 */
export function rectToQuad(src: Rect, dst: readonly [Point, Point, Point, Point]): Mat3 {
  const sq = squareToQuad(dst[0], dst[1], dst[2], dst[3]);
  const norm: Mat3 = [
    1 / src.width,
    0,
    -src.x / src.width,
    0,
    1 / src.height,
    -src.y / src.height,
    0,
    0,
    1,
  ];
  return multiply(sq, norm);
}

/**
 * Determine whether 3D tilt introduces zero perspective foreshortening (`rotateX == 0 && rotateY == 0`).
 *
 * @param t Card 3D tilt configuration.
 * @returns `true` if the card undergoes at most an in-plane 2D `rotateZ`.
 */
export function isFlatTilt(t: Tilt3D): boolean {
  return Math.abs(t.rotateX) < 1e-6 && Math.abs(t.rotateY) < 1e-6;
}

/**
 * Project a centered card-plane point `(p.x, p.y, 0)` through `Z -> X -> Y` Euler rotations
 * and pinhole perspective at camera distance `d`.
 *
 * @param p Point relative to card center `(0, 0)`.
 * @param t 3D tilt angles in degrees.
 * @param d Camera focal distance in card units.
 * @returns Perspective-projected 2D point around card center.
 */
export function projectTiltPoint(p: Point, t: Tilt3D, d: number): Point {
  const rz = degToRad(t.rotateZ);
  const rx = degToRad(t.rotateX);
  const ry = degToRad(t.rotateY);
  // 1. In-plane roll around Z
  let x = p.x * Math.cos(rz) - p.y * Math.sin(rz);
  let y = p.x * Math.sin(rz) + p.y * Math.cos(rz);
  let z = 0;

  // 2. Pitch around horizontal X
  const y1 = y * Math.cos(rx) - z * Math.sin(rx);
  const z1 = y * Math.sin(rx) + z * Math.cos(rx);
  y = y1;
  z = z1;

  // 3. Yaw around vertical Y
  const x2 = x * Math.cos(ry) + z * Math.sin(ry);
  const z2 = -x * Math.sin(ry) + z * Math.cos(ry);
  x = x2;
  z = z2;

  // Guard denominator against crossing camera plane z >= d.
  const f = d / Math.max(0.05 * d, d - z);
  return { x: x * f, y: y * f };
}

/**
 * Compute the 3x3 planar homography mapping card local coordinates `[0..width] × [0..height]`
 * to their 3D-tilted perspective projection centered around `(0, 0)`.
 *
 * @param width Card width in `cu`.
 * @param height Card height in `cu`.
 * @param t 3D tilt specification.
 * @returns Projective {@link Mat3} homography.
 */
export function tiltHomography(width: number, height: number, t: Tilt3D): Mat3 {
  const d = Math.max(0.5, t.perspective) * Math.max(width, height);
  const hw = width / 2;
  const hh = height / 2;
  const q = [
    projectTiltPoint({ x: -hw, y: -hh }, t, d),
    projectTiltPoint({ x: hw, y: -hh }, t, d),
    projectTiltPoint({ x: hw, y: hh }, t, d),
    projectTiltPoint({ x: -hw, y: hh }, t, d),
  ] as const;
  return rectToQuad({ x: 0, y: 0, width, height }, q);
}

/**
 * Compute supersampling magnification factor (`1..4`) for rendering a card before inverse-homography
 * warping, preventing blurriness on edges pitched toward the camera.
 *
 * @param D Combined projective transform from card space to output canvas pixels.
 * @param width Card width in `cu`.
 * @param height Card height in `cu`.
 * @returns Clamped supersampling factor in `[1..4]`.
 */
export function perspectiveMagnification(D: Mat3, width: number, height: number): number {
  const corners = rectCorners({ x: 0, y: 0, width, height });
  const projected = corners.map((p) => applyMat3(D, p));
  const b = boundsOfPoints(projected);
  const sx = b.width / Math.max(1e-6, width);
  const sy = b.height / Math.max(1e-6, height);
  // Multiply by 1.15 to cover local foreshortening stretch along the near edge beyond mean bounding scale.
  return Math.max(1, Math.min(4, Math.max(sx, sy) * 1.15));
}
