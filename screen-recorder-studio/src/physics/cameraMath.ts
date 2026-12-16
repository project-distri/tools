/**
 * @module physics/cameraMath
 *
 * Deterministic zoom camera math & fixed-step (`8 ms` / `125 Hz`) quantized LUT transform
 * timeline. Guarantees:
 * - Viewport bounds never expose out-of-bounds canvas void (`topLeft <= 0`, `bottomRight >= 1`).
 * - Edge snapping (`edgeSnapRatio = 0.25`) pins corners & menus cleanly inside `[0, 1]`.
 * - Pre-aim (`amount <= 1.0005`) pre-aligns the center channel before zoom-in launches.
 * - Time-weighted `ClickCluster` (`0.52 x 0.55`) & safe-zone `cursorFollowSafeZoneFocus` track
 *   active work without dizzying micro-pans.
 * - Identical LUT sampling at 30 fps, 60 fps, arbitrary seeks, and final offline export.
 */
import type { CursorSample, ZoomRegion } from "../schema/project";
import {
  CAMERA_SPRING_PRESETS,
  SpringMassDamperSimulation,
  type SpringConfig,
} from "./springMassDamper";

export const ZOOM_LUT_STEP_MS = 8.0; // 125 Hz quantized precompute step
export const DEFAULT_EDGE_SNAP_RATIO = 0.25;
export const CENTER_PREAIM_MAX_AMOUNT = 1.0005;
export const CLUSTER_WIDTH_RATIO = 0.52;
export const CLUSTER_HEIGHT_RATIO = 0.55;
export const LAST_SAMPLE_WEIGHT_MS = 100.0;

export interface SegmentBounds {
  topLeft: { x: number; y: number };
  bottomRight: { x: number; y: number };
}

export interface InterpolatedZoom {
  /** Normalized `[0..1]` active zoom spring response (used e.g. for webcam auto-shrink). */
  t: number;
  amount: number;
  center: { x: number; y: number };
  bounds: SegmentBounds;
}

export type QuickZoomPresetPosition =
  | "top-left"
  | "top-right"
  | "center"
  | "bottom-left"
  | "bottom-right";

export function presetTargetCenter(preset: QuickZoomPresetPosition): { cx: number; cy: number } {
  switch (preset) {
    case "top-left":
      return { cx: 0.2, cy: 0.2 };
    case "top-right":
      return { cx: 0.8, cy: 0.2 };
    case "bottom-left":
      return { cx: 0.2, cy: 0.8 };
    case "bottom-right":
      return { cx: 0.8, cy: 0.8 };
    case "center":
    default:
      return { cx: 0.5, cy: 0.5 };
  }
}

export function clampUnit(v: number, fallback = 0.5): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1, v));
}

/**
 * Remaps a scalar in `[0, 1]` so positions inside the outer `edgeSnapRatio` band pin directly to
 * `0` or `1`, preventing partial edge cutoffs when zooming near corners/menus.
 */
export function snapToEdges(scalar: number, edgeSnapRatio = DEFAULT_EDGE_SNAP_RATIO): number {
  const safe = clampUnit(scalar);
  if (edgeSnapRatio <= 0) return safe;
  const lo = edgeSnapRatio;
  const hi = 1 - edgeSnapRatio + 0.0001;
  if (hi <= lo) return 0.5;
  return Math.max(0, Math.min(1, (safe - lo) / (hi - lo)));
}

export function calculateFollowCenter(
  focusX: number,
  focusY: number,
  edgeSnapRatio = DEFAULT_EDGE_SNAP_RATIO
): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(1, snapToEdges(focusX, edgeSnapRatio))),
    y: Math.max(0, Math.min(1, snapToEdges(focusY, edgeSnapRatio))),
  };
}

/**
 * Builds zoom display bounds expressed in card coordinates. `(0,0)-(1,1)` is identity (`amount=1`).
 * Because travel space is proportional (`center * amount - center`), `topLeft <= 0` and
 * `bottomRight >= 1` is mathematically guaranteed across all valid inputs (`amount >= 1`).
 */
export function segmentBoundsFromAmountCenter(
  amount: number,
  center: { x: number; y: number }
): SegmentBounds {
  const safeAmount = Number.isFinite(amount) ? Math.max(1, amount) : 1;
  const cx = clampUnit(center.x);
  const cy = clampUnit(center.y);
  const diffX = cx * safeAmount - cx;
  const diffY = cy * safeAmount - cy;

  return {
    topLeft: { x: -diffX, y: -diffY },
    bottomRight: { x: safeAmount - diffX, y: safeAmount - diffY },
  };
}

/**
 * Dead-zone safe camera follower: keeps current zoomed camera center stationary until the cursor
 * leaves an inner `(1 - 2 * safeZoneRatio)` safe rectangle of the zoomed viewport, then pans
 * only far enough to re-center on the cursor.
 */
export function stepCursorFollowSafeZoneFocus(
  currentFocus: { cx: number; cy: number },
  cursorFocus: { cx: number; cy: number },
  zoomAmount: number,
  safeZoneRatio = DEFAULT_EDGE_SNAP_RATIO
): { cx: number; cy: number } {
  const scale = Math.max(1, zoomAmount);
  const halfSpan = 1 / (2 * scale);
  const visibleSpan = halfSpan * 2;
  const ratio = Number.isFinite(safeZoneRatio) ? Math.max(0, Math.min(0.49, safeZoneRatio)) : 0.25;
  const inset = visibleSpan * ratio;

  const safeLeft = currentFocus.cx - halfSpan + inset;
  const safeRight = currentFocus.cx + halfSpan - inset;
  const safeTop = currentFocus.cy - halfSpan + inset;
  const safeBottom = currentFocus.cy + halfSpan - inset;

  const nextCx =
    cursorFocus.cx < safeLeft || cursorFocus.cx > safeRight ? cursorFocus.cx : currentFocus.cx;
  const nextCy =
    cursorFocus.cy < safeTop || cursorFocus.cy > safeBottom ? cursorFocus.cy : currentFocus.cy;

  return {
    cx: Math.max(halfSpan, Math.min(1 - halfSpan, clampUnit(nextCx))),
    cy: Math.max(halfSpan, Math.min(1 - halfSpan, clampUnit(nextCy))),
  };
}

interface ClickCluster {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  startTimeMs: number;
  lastTimeMs: number;
  lastX: number;
  lastY: number;
  weightMs: number;
  weightedX: number;
  weightedY: number;
  centerX: number;
  centerY: number;
}

/**
 * Groups cursor movements inside a zoom segment into stationary time-weighted focus clusters
 * bounded by `0.52 x 0.55` of the zoomed viewport (`CLUSTER_WIDTH_RATIO x CLUSTER_HEIGHT_RATIO`).
 */
export function buildTimeWeightedClusters(
  cursorSamples: readonly CursorSample[],
  segmentStartMs: number,
  segmentEndMs: number,
  zoomAmount: number
): ClickCluster[] {
  const safeAmount = Math.max(1, zoomAmount);
  const maxW = CLUSTER_WIDTH_RATIO / safeAmount;
  const maxH = CLUSTER_HEIGHT_RATIO / safeAmount;

  const valid = cursorSamples
    .filter((s) => Number.isFinite(s.tMs) && Number.isFinite(s.x) && Number.isFinite(s.y))
    .slice()
    .sort((a, b) => a.tMs - b.tMs);

  if (valid.length === 0) return [];

  const inRange = valid.filter((s) => s.tMs >= segmentStartMs && s.tMs <= segmentEndMs);
  let previous: CursorSample | undefined;
  for (let i = valid.length - 1; i >= 0; i--) {
    if (valid[i]!.tMs <= segmentStartMs) {
      previous = valid[i];
      break;
    }
  }

  if (inRange.length === 0) {
    const fallback = previous ?? valid.find((s) => s.tMs >= segmentStartMs);
    if (!fallback) return [];
    const fx = clampUnit(fallback.x);
    const fy = clampUnit(fallback.y);
    return [
      {
        minX: fx,
        maxX: fx,
        minY: fy,
        maxY: fy,
        startTimeMs: fallback.tMs,
        lastTimeMs: fallback.tMs,
        lastX: fx,
        lastY: fy,
        weightMs: LAST_SAMPLE_WEIGHT_MS,
        weightedX: fx * LAST_SAMPLE_WEIGHT_MS,
        weightedY: fy * LAST_SAMPLE_WEIGHT_MS,
        centerX: fx,
        centerY: fy,
      },
    ];
  }

  const stream: CursorSample[] =
    previous && inRange[0]!.tMs > segmentStartMs ? [previous, ...inRange] : inRange;

  const clusters: ClickCluster[] = [];
  const createCluster = (x: number, y: number, timeMs: number): ClickCluster => ({
    minX: x,
    maxX: x,
    minY: y,
    maxY: y,
    startTimeMs: timeMs,
    lastTimeMs: timeMs,
    lastX: x,
    lastY: y,
    weightMs: 0,
    weightedX: 0,
    weightedY: 0,
    centerX: x,
    centerY: y,
  });

  const finalizeCluster = (c: ClickCluster, endMs: number) => {
    const dt = Math.max(0, endMs - c.lastTimeMs);
    c.weightMs += dt;
    c.weightedX += c.lastX * dt;
    c.weightedY += c.lastY * dt;
    if (c.weightMs > 0) {
      c.centerX = c.weightedX / c.weightMs;
      c.centerY = c.weightedY / c.weightMs;
    } else {
      c.centerX = 0.5 * (c.minX + c.maxX);
      c.centerY = 0.5 * (c.minY + c.maxY);
    }
  };

  const first = stream[0]!;
  let current = createCluster(
    clampUnit(first.x),
    clampUnit(first.y),
    Math.max(first.tMs, segmentStartMs - 1)
  );

  for (let i = 1; i < stream.length; i++) {
    const s = stream[i]!;
    const x = clampUnit(s.x);
    const y = clampUnit(s.y);
    const nextMinX = Math.min(current.minX, x);
    const nextMaxX = Math.max(current.maxX, x);
    const nextMinY = Math.min(current.minY, y);
    const nextMaxY = Math.max(current.maxY, y);

    if (nextMaxX - nextMinX <= maxW && nextMaxY - nextMinY <= maxH) {
      const dt = Math.max(0, s.tMs - current.lastTimeMs);
      current.weightMs += dt;
      current.weightedX += current.lastX * dt;
      current.weightedY += current.lastY * dt;
      current.minX = nextMinX;
      current.maxX = nextMaxX;
      current.minY = nextMinY;
      current.maxY = nextMaxY;
      current.lastTimeMs = s.tMs;
      current.lastX = x;
      current.lastY = y;
    } else {
      finalizeCluster(current, s.tMs);
      clusters.push(current);
      current = createCluster(x, y, s.tMs);
    }
  }

  finalizeCluster(current, current.lastTimeMs + LAST_SAMPLE_WEIGHT_MS);
  clusters.push(current);
  return clusters;
}

interface LutSample {
  amount: number;
  centerX: number;
  centerY: number;
  activity: number;
}

/**
 * Precomputed `8 ms` (`125 Hz`) analytic spring lookup table over `ZoomRegion[]`.
 * Sequential playback, random timeline seeks, and export read identical interpolated bounds.
 */
export class ZoomTransformTimeline {
  private readonly stepMs: number;
  private readonly samples: LutSample[] = [];

  constructor(options: {
    zoomRegions: readonly ZoomRegion[];
    cursorSamples?: readonly CursorSample[];
    totalDurationMs: number;
    spring?: SpringConfig;
    stepMs?: number;
    edgeSnapRatio?: number;
  }) {
    this.stepMs = Math.max(2, options.stepMs ?? ZOOM_LUT_STEP_MS);
    const springConfig = options.spring ?? CAMERA_SPRING_PRESETS.smooth;
    const edgeSnapRatio = options.edgeSnapRatio ?? DEFAULT_EDGE_SNAP_RATIO;

    const sortedZooms = options.zoomRegions
      .filter((z) => Number.isFinite(z.startMs) && Number.isFinite(z.endMs) && z.endMs > z.startMs)
      .slice()
      .sort((a, b) => a.startMs - b.startMs);

    const clustersById = new Map<string, ClickCluster[]>();
    const cursorSamples = options.cursorSamples ?? [];
    for (const seg of sortedZooms) {
      if (seg.mode === "auto") {
        clustersById.set(seg.id, buildTimeWeightedClusters(cursorSamples, seg.startMs, seg.endMs, seg.depth));
      }
    }

    const totalMs = Math.max(
      options.totalDurationMs,
      sortedZooms.reduce((m, z) => Math.max(m, z.endMs), 0)
    );
    const totalSteps = Math.max(2, Math.ceil((totalMs + 600) / this.stepMs) + 1);

    const centerSim = new SpringMassDamperSimulation(springConfig);
    const auxSim = new SpringMassDamperSimulation(springConfig);
    centerSim.setPosition({ x: 0.5, y: 0.5 });
    centerSim.setTargetPosition({ x: 0.5, y: 0.5 });
    auxSim.setPosition({ x: 1, y: 0 });
    auxSim.setTargetPosition({ x: 1, y: 0 });

    let heldCenter = { x: 0.5, y: 0.5 };

    const findActiveOrPreAimTarget = (
      tMs: number
    ): { active: boolean; amount: number; center: { x: number; y: number } } => {
      let activeSeg: ZoomRegion | undefined;
      for (const z of sortedZooms) {
        if (tMs >= z.startMs && tMs < z.endMs) {
          activeSeg = z;
        }
      }

      if (activeSeg) {
        let focus = { x: activeSeg.focus.cx, y: activeSeg.focus.cy };
        if (activeSeg.mode === "auto") {
          const clusters = clustersById.get(activeSeg.id) ?? [];
          let match = clusters[0];
          for (let i = clusters.length - 1; i >= 0; i--) {
            if (clusters[i]!.startTimeMs <= tMs) {
              match = clusters[i];
              break;
            }
          }
          if (match) {
            focus = calculateFollowCenter(match.centerX, match.centerY, edgeSnapRatio);
          }
        }
        return {
          active: true,
          amount: Math.max(1, activeSeg.depth),
          center: { x: clampUnit(focus.x), y: clampUnit(focus.y) },
        };
      }

      // Upcoming segment pre-aim target so zoom-in opens straight toward its destination
      const upcoming = sortedZooms.find((z) => z.startMs > tMs);
      if (upcoming) {
        let upFocus = { x: upcoming.focus.cx, y: upcoming.focus.cy };
        if (upcoming.mode === "auto") {
          const firstCluster = clustersById.get(upcoming.id)?.[0];
          if (firstCluster) {
            upFocus = calculateFollowCenter(firstCluster.centerX, firstCluster.centerY, edgeSnapRatio);
          }
        }
        return {
          active: false,
          amount: 1,
          center: { x: clampUnit(upFocus.x), y: clampUnit(upFocus.y) },
        };
      }

      return { active: false, amount: 1, center: heldCenter };
    };

    for (let i = 0; i < totalSteps; i++) {
      const tMs = i * this.stepMs;
      const targets = findActiveOrPreAimTarget(tMs);
      if (targets.active) {
        heldCenter = targets.center;
      }

      centerSim.setTargetPosition(targets.center);
      auxSim.setTargetPosition({ x: targets.amount, y: targets.active ? 1 : 0 });

      if (auxSim.position.x <= CENTER_PREAIM_MAX_AMOUNT) {
        centerSim.setPosition(targets.center);
        centerSim.setVelocity({ x: 0, y: 0 });
      }

      centerSim.run(this.stepMs);
      auxSim.run(this.stepMs);

      if (auxSim.position.x < 1) {
        auxSim.position.x = 1;
        auxSim.velocity.x = 0;
      }

      this.samples.push({
        amount: Math.max(1, auxSim.position.x),
        centerX: clampUnit(centerSim.position.x),
        centerY: clampUnit(centerSim.position.y),
        activity: clampUnit(auxSim.position.y, 0),
      });
    }
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  sample(timelineMs: number): InterpolatedZoom {
    const last = this.samples.length - 1;
    if (last < 0) {
      return {
        t: 0,
        amount: 1,
        center: { x: 0.5, y: 0.5 },
        bounds: segmentBoundsFromAmountCenter(1, { x: 0.5, y: 0.5 }),
      };
    }

    const pos = Math.max(0, timelineMs) / this.stepMs;
    const idx = Math.min(last, Math.floor(pos));
    const next = Math.min(last, idx + 1);
    const frac = Math.max(0, Math.min(1, pos - idx));

    const a = this.samples[idx]!;
    const b = this.samples[next]!;

    const amount = a.amount + (b.amount - a.amount) * frac;
    const cx = a.centerX + (b.centerX - a.centerX) * frac;
    const cy = a.centerY + (b.centerY - a.centerY) * frac;
    const activity = a.activity + (b.activity - a.activity) * frac;

    return {
      t: clampUnit(activity, 0),
      amount,
      center: { x: cx, y: cy },
      bounds: segmentBoundsFromAmountCenter(amount, { x: cx, y: cy }),
    };
  }
}
