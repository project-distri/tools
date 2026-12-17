/**
 * @module compositor/maskHomography
 *
 * Heckbert `square_to_quad` `3x3` projective homography solver, analytical adjugate inverse,
 * bilinear Newton solver fallback, and 3D tilt-to-quad projection. Allows privacy masks and
 * highlight overlays to stick accurately to zoomed and 3D-tilted screen footage without drift.
 */
import type { SegmentBounds } from "../physics/cameraMath";

/** Normalized 2D coordinate tuple `[x, y]` in `[0, 1]` stage or UV space. */
export type PointTuple = readonly [number, number];

/** Projected quad vertex list defining the footage card inside normalized `[0, 1]` stage space. */
export interface FootageQuad {
  /** Normalized `[TL, TR, BR, BL]` corners in stage `[0, 1]` coordinates. */
  corners: readonly [PointTuple, PointTuple, PointTuple, PointTuple];
  /** True when projective 3D tilt or asymmetric perspective distortion is active. */
  projective: boolean;
}

/** Builds an axis-aligned planar `FootageQuad` from `(x, y, width, height)` in stage space. */
export function rectQuad(x: number, y: number, width: number, height: number): FootageQuad {
  return {
    corners: [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ],
    projective: false,
  };
}

/**
 * Projects a card rectangle through optional zoom crop bounds and X/Y 3D orbit tilt angles
 * (degrees `[-25, 25]`) into normalized output-stage `[TL, TR, BR, BL]` coordinates.
 */
export function computeProjectedFootageQuad(options: {
  cardRect: { x: number; y: number; width: number; height: number };
  tiltXDeg: number;
  tiltYDeg: number;
  perspectiveDistance?: number;
}): FootageQuad {
  const { x, y, width, height } = options.cardRect;
  const rx = (options.tiltXDeg * Math.PI) / 180;
  const ry = (options.tiltYDeg * Math.PI) / 180;

  if (Math.abs(rx) < 1e-4 && Math.abs(ry) < 1e-4) {
    return rectQuad(x, y, width, height);
  }

  const cx = x + width * 0.5;
  const cy = y + height * 0.5;
  const hw = width * 0.5;
  const hh = height * 0.5;
  const dist = options.perspectiveDistance ?? 2.4;

  const cosY = Math.cos(ry);
  const sinY = Math.sin(ry);
  const cosX = Math.cos(rx);
  const sinX = Math.sin(rx);

  const projectLocal = (lx: number, ly: number): PointTuple => {
    // Yaw around vertical Y axis, then pitch around horizontal X axis
    const x1 = lx * cosY;
    const z1 = -lx * sinY;
    const y2 = ly * cosX - z1 * sinX;
    const z2 = ly * sinX + z1 * cosX;
    const w = Math.max(0.2, dist / (dist + z2));
    return [cx + x1 * w, cy + y2 * w];
  };

  return {
    corners: [
      projectLocal(-hw, -hh),
      projectLocal(hw, -hh),
      projectLocal(hw, hh),
      projectLocal(-hw, hh),
    ],
    projective: true,
  };
}

/** Maps a source-frame UV `(su, sv)` into card UV `(u, v)` through `ZoomTransformTimeline` bounds. */
export function sourceUvToCardUv(
  sourceU: number,
  sourceV: number,
  zoomBounds: SegmentBounds
): PointTuple {
  const w = Math.max(1e-6, zoomBounds.bottomRight.x - zoomBounds.topLeft.x);
  const h = Math.max(1e-6, zoomBounds.bottomRight.y - zoomBounds.topLeft.y);
  // SegmentBounds stores scaled card corners; at zoom=2 center=0.5, TL=-0.5 BR=1.5 => source (0.5,0.5) is card (0.5,0.5)
  const cardU = zoomBounds.topLeft.x + sourceU * w;
  const cardV = zoomBounds.topLeft.y + sourceV * h;
  return [cardU, cardV];
}

/**
 * Computes Paul Heckbert's closed-form `3x3` planar homography mapping the unit square
 * `(0,0)->(1,1)` onto an arbitrary convex quadrilateral `[TL, TR, BR, BL]`.
 */
export function homographyFromQuad(q: FootageQuad): readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
] {
  const [c0, c1, c2, c3] = q.corners;
  const p1 = [c1[0] - c0[0], c1[1] - c0[1]] as const;
  const p2 = [c2[0] - c0[0], c2[1] - c0[1]] as const;
  const p3 = [c3[0] - c0[0], c3[1] - c0[1]] as const;

  const d1 = [p1[0] - p2[0], p1[1] - p2[1]] as const;
  const d2 = [p3[0] - p2[0], p3[1] - p2[1]] as const;
  const d3 = [p2[0] - p1[0] - p3[0], p2[1] - p1[1] - p3[1]] as const;

  const den = d1[0] * d2[1] - d2[0] * d1[1];
  if (Math.abs(den) < 1e-12) {
    return [p1[0], p3[0], c0[0], p1[1], p3[1], c0[1], 0, 0, 1];
  }

  const g = (d3[0] * d2[1] - d2[0] * d3[1]) / den;
  const h = (d1[0] * d3[1] - d3[0] * d1[1]) / den;
  return [
    p1[0] * (1 + g) + c0[0] * g,
    p3[0] * (1 + h) + c0[0] * h,
    c0[0],
    p1[1] * (1 + g) + c0[1] * g,
    p3[1] * (1 + h) + c0[1] * h,
    c0[1],
    g,
    h,
    1,
  ];
}

function bilinearQuad(q: FootageQuad, u: number, v: number): PointTuple {
  const [tl, tr, br, bl] = q.corners;
  const topX = tl[0] + (tr[0] - tl[0]) * u;
  const topY = tl[1] + (tr[1] - tl[1]) * u;
  const botX = bl[0] + (br[0] - bl[0]) * u;
  const botY = bl[1] + (br[1] - bl[1]) * u;
  return [topX + (botX - topX) * v, topY + (botY - topY) * v];
}

/** Projects normalized card UV `(u, v)` into stage `(x, y)` using projective homography or bilinear warp. */
export function footagePoint(q: FootageQuad, u: number, v: number): PointTuple {
  if (!q.projective) return bilinearQuad(q, u, v);
  const m = homographyFromQuad(q);
  const w = m[6] * u + m[7] * v + m[8];
  if (Math.abs(w) < 1e-12) return [0.5, 0.5];
  return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w];
}

/** Inverse-maps stage `(x, y)` back into footage UV `(u, v)` via adjugate matrix or Newton iteration. */
export function footageAt(q: FootageQuad, x: number, y: number): PointTuple {
  if (q.projective) {
    const [a, b, c, d, e, f, g, h, i] = homographyFromQuad(q);
    const u = (e * i - f * h) * x + (c * h - b * i) * y + (b * f - c * e);
    const v = (f * g - d * i) * x + (a * i - c * g) * y + (c * d - a * f);
    const w = (d * h - e * g) * x + (b * g - a * h) * y + (a * e - b * d);
    if (Math.abs(w) < 1e-12) return [0.5, 0.5];
    return [u / w, v / w];
  }

  const [tl, tr, br, bl] = q.corners;
  let u = 0.5;
  let v = 0.5;
  for (let step = 0; step < 16; step++) {
    const [px, py] = bilinearQuad(q, u, v);
    const dxu = (tr[0] - tl[0]) * (1 - v) + (br[0] - bl[0]) * v;
    const dyu = (tr[1] - tl[1]) * (1 - v) + (br[1] - bl[1]) * v;
    const dxv = (bl[0] - tl[0]) * (1 - u) + (br[0] - tr[0]) * u;
    const dyv = (bl[1] - tl[1]) * (1 - u) + (br[1] - tr[1]) * u;
    const det = dxu * dyv - dxv * dyu;
    if (Math.abs(det) < 1e-12) break;
    const ex = px - x;
    const ey = py - y;
    u -= (ex * dyv - ey * dxv) / det;
    v -= (ey * dxu - ex * dyu) / det;
  }
  return [u, v];
}

/**
 * Converts `ZoomTransformTimeline` `SegmentBounds` into normalized `[u0, v0, u1, v1]` crop bounds
 * inside the source video (`0..1` when unzoomed).
 */
export function zoomCropFromBounds(zoomBounds: SegmentBounds): {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
} {
  const spanX = Math.max(1e-4, zoomBounds.bottomRight.x - zoomBounds.topLeft.x);
  const spanY = Math.max(1e-4, zoomBounds.bottomRight.y - zoomBounds.topLeft.y);
  return {
    u0: -zoomBounds.topLeft.x / spanX,
    v0: -zoomBounds.topLeft.y / spanY,
    u1: (1 - zoomBounds.topLeft.x) / spanX,
    v1: (1 - zoomBounds.topLeft.y) / spanY,
  };
}

/**
 * Unprojects a normalized `[0..1]` stage coordinate into normalized `[0..1]` source video UV,
 * inverting outer padding/aspect framing, 3D projective tilt (`cardQuad`), and active zoom crop.
 */
export function stagePointToSourceUv(
  stageX: number,
  stageY: number,
  cardQuad: FootageQuad,
  zoomBounds: SegmentBounds
): PointTuple {
  const [cuRaw, cvRaw] = footageAt(cardQuad, stageX, stageY);
  const cu = Math.max(0, Math.min(1, cuRaw));
  const cv = Math.max(0, Math.min(1, cvRaw));
  const { u0, v0, u1, v1 } = zoomCropFromBounds(zoomBounds);
  const su = Math.max(0, Math.min(1, u0 + cu * (u1 - u0)));
  const sv = Math.max(0, Math.min(1, v0 + cv * (v1 - v0)));
  return [su, sv];
}

/**
 * Projects a normalized `[0..1]` source video UV into `[0..1]` stage coordinates through active
 * zoom crop and 3D `cardQuad` homography.
 */
export function sourceUvToStagePoint(
  sourceU: number,
  sourceV: number,
  cardQuad: FootageQuad,
  zoomBounds: SegmentBounds
): PointTuple {
  const { u0, v0, u1, v1 } = zoomCropFromBounds(zoomBounds);
  const cu = (sourceU - u0) / Math.max(1e-4, u1 - u0);
  const cv = (sourceV - v0) / Math.max(1e-4, v1 - v0);
  return footagePoint(cardQuad, cu, cv);
}
