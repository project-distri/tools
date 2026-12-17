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

/** Fixed `8 ms` (`125 Hz`) LUT sampling interval balancing spring accuracy and memory footprint. */
export const ZOOM_LUT_STEP_MS = 8.0; // 125 Hz quantized precompute step
/** Default outer band ratio (`25%`) snapped flush to `0` or `1` during auto-follow framing. */
export const DEFAULT_EDGE_SNAP_RATIO = 0.25;
/** Zoom threshold (`<= 1.0005x`) under which center position snaps silently toward upcoming targets. */
export const CENTER_PREAIM_MAX_AMOUNT = 1.0005;
/** Max horizontal span of a single stationary {@link ClickCluster} as a fraction of the zoomed viewport. */
export const CLUSTER_WIDTH_RATIO = 0.52;
/** Max vertical span of a single stationary {@link ClickCluster} as a fraction of the zoomed viewport. */
export const CLUSTER_HEIGHT_RATIO = 0.55;
/** Synthetic dwell weight (`ms`) appended to the final sample of a cluster so terminal rests dominate. */
export const LAST_SAMPLE_WEIGHT_MS = 100.0;

/**
 * Axis-aligned card display bounds produced by zoom magnification (`(0,0)-(1,1)` at `1.0x`).
 * Coordinates outside `[0, 1]` represent virtual canvas expansion around the zoomed viewport.
 */
export interface SegmentBounds {
  topLeft: { x: number; y: number };
  bottomRight: { x: number; y: number };
}

/** Evaluates camera zoom state sampled at an arbitrary timeline timestamp. */
export interface InterpolatedZoom {
  /** Normalized `[0..1]` active zoom spring response (used e.g. for webcam auto-shrink). */
  t: number;
  /** Scalar zoom magnification (`>= 1`). */
  amount: number;
  /** Normalized `[0..1]` zoom focus anchor point. */
  center: { x: number; y: number };
  /** Projected card bounds guaranteed to enclose `[0, 1]` with no exposed void. */
  bounds: SegmentBounds;
  /** Instantaneous magnification rate scaled per 60 Hz frame for directional zoom blur shaders. */
  zoomVelocity: number;
  /** Instantaneous focus pan delta per 60 Hz frame in normalized coordinates for pan blur shaders. */
  panVector: { x: number; y: number };
}

/** Built-in quadrant/center focus presets for one-click manual zoom regions. */
export type QuickZoomPresetPosition =
  | "top-left"
  | "top-right"
  | "center"
  | "bottom-left"
  | "bottom-right";

/** Maps a {@link QuickZoomPresetPosition} to inset `(0.2 / 0.8)` normalized focus coordinates. */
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

/** Clamps `v` into `[0, 1]`, returning `fallback` when `v` is `NaN` or non-finite. */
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
  // +0.0001 epsilon prevents strict `1 - edgeSnapRatio` boundary float inaccuracy from falling shy of 1.
  const hi = 1 - edgeSnapRatio + 0.0001;
  if (hi <= lo) return 0.5;
  return Math.max(0, Math.min(1, (safe - lo) / (hi - lo)));
}

/** Applies {@link snapToEdges} independently on X and Y to compute a clamped auto-follow center. */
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
 * Because travel space is proportional (`diff = center * (amount - 1)`), `topLeft = -diff <= 0` and
 * `bottomRight = amount - diff = 1 + (1 - center) * (amount - 1) >= 1` is guaranteed whenever
 * `amount >= 1` and `center` lies in `[0, 1]`.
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
  // Cap safeZoneRatio strictly below 0.5 so safeLeft <= safeRight and the inner dead-zone never inverts.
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

  // Clamp focus inside [halfSpan, 1 - halfSpan] so the zoomed camera rectangle never crosses [0, 1].
  return {
    cx: Math.max(halfSpan, Math.min(1 - halfSpan, clampUnit(nextCx))),
    cy: Math.max(halfSpan, Math.min(1 - halfSpan, clampUnit(nextCy))),
  };
}

/** Time-weighted bounding cluster of cursor activity inside a single auto-follow zoom region. */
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

  // Prepend the last known sample prior to segmentStartMs if the first in-range event happens
  // later, preserving initial dwell position when the cursor starts stationary inside the window.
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

  // Credit the closing sample with LAST_SAMPLE_WEIGHT_MS so a sudden stop at a target weighs more
  // than brief transit points preceding it.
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
 * Stepping fixed `8 ms` analytic spring transitions upfront ensures sequential playback, random
 * timeline scrubbing, and offline export evaluate identical camera trajectories.
 */
export class ZoomTransformTimeline {
  private readonly stepMs: number;
  private readonly samples: LutSample[] = [];

  /**
   * Builds the `125 Hz` quantized camera spring LUT over all valid zoom segments.
   *
   * @param options.zoomRegions - Timeline zoom segments (manual or auto-follow).
   * @param options.cursorSamples - Raw cursor samples used to build auto-follow focus clusters.
   * @param options.totalDurationMs - Timeline length (`600 ms` extra tail is simulated so closing
   *   zoom-out springs finish cleanly).
   * @param options.spring - Spring preset configuration (defaults to `CAMERA_SPRING_PRESETS.smooth`).
   * @param options.stepMs - LUT step size in ms (clamped `>= 2 ms`, defaults to `8 ms`).
   * @param options.edgeSnapRatio - Edge-snapping margin passed to {@link calculateFollowCenter}.
   */
  constructor(options: {
    zoomRegions: readonly ZoomRegion[];
    cursorSamples?: readonly CursorSample[];
    totalDurationMs: number;
    spring?: SpringConfig;
    stepMs?: number;
    edgeSnapRatio?: number;
  }) {
    const rawStep = options.stepMs ?? ZOOM_LUT_STEP_MS;
    this.stepMs = Math.max(2, Number.isFinite(rawStep) ? rawStep : ZOOM_LUT_STEP_MS);
    const springConfig = options.spring ?? CAMERA_SPRING_PRESETS.smooth;
    const rawEdgeSnap = options.edgeSnapRatio ?? DEFAULT_EDGE_SNAP_RATIO;
    const edgeSnapRatio = Number.isFinite(rawEdgeSnap) ? rawEdgeSnap : DEFAULT_EDGE_SNAP_RATIO;

    const sortedZooms = options.zoomRegions
      .filter((z) => Number.isFinite(z.startMs) && Number.isFinite(z.endMs) && z.endMs > z.startMs)
      .slice()
      .sort((a, b) => a.startMs - b.startMs);

    const clustersById = new Map<string, ClickCluster[]>();
    const cursorSamples = options.cursorSamples ?? [];
    for (const seg of sortedZooms) {
      if (seg.mode === "auto") {
        const safeDepth = Number.isFinite(seg.depth) ? Math.max(1, seg.depth) : 1.8;
        clustersById.set(seg.id, buildTimeWeightedClusters(cursorSamples, seg.startMs, seg.endMs, safeDepth));
      }
    }

    const rawTotal = Number.isFinite(options.totalDurationMs) ? Math.max(0, options.totalDurationMs) : 0;
    const totalMs = Math.min(
      6 * 3600_000, // Hard 6-hour safety bound against Infinity/absurd LUT allocation OOM
      Math.max(
        rawTotal,
        sortedZooms.reduce((m, z) => Math.max(m, z.endMs), 0)
      )
    );
    // Simulate 600 ms past totalMs so any closing zoom-out spring settles back to 1.0x cleanly.
    const totalSteps = Math.max(2, Math.ceil((totalMs + 600) / this.stepMs) + 1);

    // Dual independent closed-form oscillators:
    // - centerSim tracks normalized (cx, cy) focus
    // - auxSim.x tracks magnification amount (>= 1), auxSim.y tracks [0..1] zoom activity
    const centerSim = new SpringMassDamperSimulation(springConfig);
    const auxSim = new SpringMassDamperSimulation(springConfig);
    centerSim.setPosition({ x: 0.5, y: 0.5 });
    centerSim.setTargetPosition({ x: 0.5, y: 0.5 });
    auxSim.setPosition({ x: 1, y: 0 });
    auxSim.setTargetPosition({ x: 1, y: 0 });

    // Retain the most recent active center so post-zoom unwind eases straight back to 1.0x without
    // drifting sideways toward (0.5, 0.5).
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
        const safeDepth = Number.isFinite(activeSeg.depth) ? activeSeg.depth : 1;
        return {
          active: true,
          amount: Math.max(1, safeDepth),
          center: {
            x: Number.isFinite(focus.x) ? clampUnit(focus.x) : 0.5,
            y: Number.isFinite(focus.y) ? clampUnit(focus.y) : 0.5,
          },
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

      // While unzoomed (amount <= 1.0005), teleport centerSim directly to the pre-aim target so
      // zooming in launches straight onto the destination rather than curving laterally mid-zoom.
      if (auxSim.position.x <= CENTER_PREAIM_MAX_AMOUNT) {
        centerSim.setPosition(targets.center);
        centerSim.setVelocity({ x: 0, y: 0 });
      }

      centerSim.run(this.stepMs);
      auxSim.run(this.stepMs);

      // Guard against slight underdamped overshoot dipping below 1.0x magnification.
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

  /** Total number of precomputed `8 ms` (`125 Hz`) LUT samples. */
  get sampleCount(): number {
    return this.samples.length;
  }

  /**
   * Linearly interpolates between neighboring `8 ms` LUT entries for `timelineMs` and derives
   * void-free {@link SegmentBounds}. Identical across live scrub, 30/60 fps playback, and export.
   */
  sample(timelineMs: number): InterpolatedZoom {
    const last = this.samples.length - 1;
    if (last < 0) {
      return {
        t: 0,
        amount: 1,
        center: { x: 0.5, y: 0.5 },
        bounds: segmentBoundsFromAmountCenter(1, { x: 0.5, y: 0.5 }),
        zoomVelocity: 0,
        panVector: { x: 0, y: 0 },
      };
    }

    const safeTimeMs = Number.isFinite(timelineMs) ? Math.max(0, timelineMs) : 0;
    const pos = safeTimeMs / this.stepMs;
    const idx = Math.min(last, Math.floor(pos));
    const next = Math.min(last, idx + 1);
    const frac = Math.max(0, Math.min(1, pos - idx));

    const a = this.samples[idx]!;
    const b = this.samples[next]!;

    const amount = a.amount + (b.amount - a.amount) * frac;
    const cx = a.centerX + (b.centerX - a.centerX) * frac;
    const cy = a.centerY + (b.centerY - a.centerY) * frac;
    const activity = a.activity + (b.activity - a.activity) * frac;

    // Express rate-of-change per nominal 16.67 ms 60 Hz frame so motion-blur intensity is step-invariant.
    const perFrameScale = 16.6667 / this.stepMs;
    const rawZoomVel = ((b.amount - a.amount) / Math.max(1, amount)) * perFrameScale;
    const panX = (b.centerX - a.centerX) * perFrameScale;
    const panY = (b.centerY - a.centerY) * perFrameScale;

    return {
      t: clampUnit(activity, 0),
      amount,
      center: { x: cx, y: cy },
      bounds: segmentBoundsFromAmountCenter(amount, { x: cx, y: cy }),
      zoomVelocity: Math.abs(rawZoomVel) > 0.0005 ? rawZoomVel : 0,
      panVector: {
        x: Math.abs(panX) > 0.0005 ? panX : 0,
        y: Math.abs(panY) > 0.0005 ? panY : 0,
      },
    };
  }
}
