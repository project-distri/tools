/**
 * @module physics/cursorPipeline
 *
 * Deterministic cursor motion smoothing, decimation, icon debouncing (`150 ms`), sway rotation,
 * press/hold compression, click ripple triggers, idle opacity fade, and camera-zoom size
 * compensation. Produces a cached `60 Hz` LUT (`CursorTimeline`) so random seeks and exports read
 * identical cursor trajectories.
 */
import type { CursorSample } from "../schema/project";
import { SpringMassDamperSimulation, type SpringConfig } from "./springMassDamper";

export const CURSOR_DECIMATE_MIN_DIST_UV = 1 / 1920;
export const CURSOR_ICON_DEBOUNCE_MS = 150;
export const CURSOR_STEP_MS = 1000 / 60;
export const CLICK_LOOKAHEAD_TARGET_MS = 500;
export const CLICK_SPRING_WINDOW_MS = 175;
export const CURSOR_SWAY_MAX_ROTATION = Math.PI / 18;
export const CURSOR_SWAY_SPEED_REFERENCE = 1400;
export const CURSOR_SWAY_VERTICAL_WEIGHT = 0.65;
export const CURSOR_IDLE_FADE_DURATION_MS = 350;

export const CURSOR_DEFAULT_SPRING: SpringConfig = {
  tension: 340,
  mass: 1.0,
  friction: 35,
};

export const CURSOR_CLICK_SNAPPY_SPRING: SpringConfig = {
  tension: 530,
  mass: 1.0,
  friction: 40,
};

export interface DebouncedCursorSample extends CursorSample {
  debouncedShape: CursorSample["shape"];
}

export interface SmoothedCursorFrame {
  tMs: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotationRad: number;
  scale: number;
  opacity: number;
  pressed: boolean;
  shape: CursorSample["shape"];
  rippleAgeMs: number | null;
}

export interface CursorPipelineConfig {
  mode: "on-pointer" | "trailing" | "hidden";
  cursorScale: number;
  swayIntensity: number;
  pressBounceScale: number;
  pressBounceDurationMs: number;
  idleHideAfterMs: number | null;
  referenceWidthPx: number;
  referenceHeightPx: number;
  zoomSizeFollow: number;
}

export const DEFAULT_CURSOR_PIPELINE_CONFIG: CursorPipelineConfig = {
  mode: "on-pointer",
  cursorScale: 1,
  swayIntensity: 0.65,
  pressBounceScale: 0.78,
  pressBounceDurationMs: 180,
  idleHideAfterMs: 3500,
  referenceWidthPx: 1920,
  referenceHeightPx: 1080,
  zoomSizeFollow: 0.25,
};

/**
 * Drops redundant sub-pixel samples (`< 1/1920` UV displacement) while retaining all discrete
 * click (`down`/`up`), scroll, and shape-transition events.
 */
export function decimateCursorSamples(samples: readonly CursorSample[]): CursorSample[] {
  if (samples.length <= 2) return [...samples];
  const sorted = samples
    .filter((s) => Number.isFinite(s.tMs) && Number.isFinite(s.x) && Number.isFinite(s.y))
    .slice()
    .sort((a, b) => a.tMs - b.tMs);

  const out: CursorSample[] = [];
  let lastKept: CursorSample | null = null;
  const minIntervalMs = CURSOR_STEP_MS * 0.5;

  for (const sample of sorted) {
    if (!lastKept) {
      out.push(sample);
      lastKept = sample;
      continue;
    }

    const isDiscrete = sample.type !== "move" || sample.shape !== lastKept.shape;
    const dist = Math.hypot(sample.x - lastKept.x, sample.y - lastKept.y);
    const dt = sample.tMs - lastKept.tMs;
    if (isDiscrete || (dist >= CURSOR_DECIMATE_MIN_DIST_UV && dt >= minIntervalMs)) {
      out.push(sample);
      lastKept = sample;
    }
  }

  const finalSample = sorted[sorted.length - 1];
  if (finalSample && out[out.length - 1] !== finalSample) {
    out.push(finalSample);
  }
  return out;
}

/**
 * Suppresses rapid cursor icon flickering (e.g. fast text-beam <-> default glitches under
 * `150 ms`) so cursor rendering stays crisp without distracting icon pops.
 */
export function debounceCursorShapes(
  samples: readonly CursorSample[],
  debounceMs = CURSOR_ICON_DEBOUNCE_MS
): DebouncedCursorSample[] {
  if (samples.length === 0) return [];
  const out: DebouncedCursorSample[] = [];
  let stableShape: CursorSample["shape"] = samples[0]!.shape;
  let pendingShape: CursorSample["shape"] | null = null;
  let pendingSinceMs = 0;

  for (const sample of samples) {
    if (sample.shape === stableShape) {
      pendingShape = null;
    } else if (sample.type === "down" || sample.type === "up") {
      stableShape = sample.shape;
      pendingShape = null;
    } else if (pendingShape !== sample.shape) {
      pendingShape = sample.shape;
      pendingSinceMs = sample.tMs;
    } else if (sample.tMs - pendingSinceMs >= debounceMs) {
      stableShape = pendingShape;
      pendingShape = null;
    }

    out.push({
      ...sample,
      debouncedShape: stableShape,
    });
  }
  return out;
}

/** Computes rotational cursor lean proportional to velocity and `swayIntensity` (`<= pi/18` max base). */
export function computeCursorSwayRotation(
  dxPx: number,
  dyPx: number,
  dtMs: number,
  swayIntensity: number
): number {
  if (swayIntensity <= 0) return 0;
  const dist = Math.hypot(dxPx, dyPx);
  if (!Number.isFinite(dist) || dist < 0.01) return 0;

  const safeDtSec = Math.max(4, Math.min(64, dtMs)) / 1000;
  const speedPxPerSec = dist / safeDtSec;
  const speedFactor = Math.max(0, Math.min(1, speedPxPerSec / CURSOR_SWAY_SPEED_REFERENCE));
  if (speedFactor <= 0) return 0;

  const bias = Math.max(-1, Math.min(1, (dxPx + dyPx * CURSOR_SWAY_VERTICAL_WEIGHT) / dist));
  return bias * speedFactor * CURSOR_SWAY_MAX_ROTATION * swayIntensity;
}

/** Counteracts camera magnification on overlaid cursor icons (`0` = fixed screen size, `1` = zoom with screen). */
export function getCursorZoomCompensation(cameraScale: number, zoomSizeFollow = 0): number {
  if (!Number.isFinite(cameraScale) || cameraScale <= 0) return 1;
  const follow = Number.isFinite(zoomSizeFollow) ? Math.max(0, Math.min(1, zoomSizeFollow)) : 0;
  if (follow >= 1) return 1;
  return Math.max(0.01, cameraScale) ** (follow - 1);
}

/** Computes spring-like click press/hold scale compression & ripple timer. */
export function samplePressAndRippleState(
  clickEvents: readonly CursorSample[],
  timeMs: number,
  bounceScale = 0.78,
  bounceDurationMs = 180
): { scaleFactor: number; pressed: boolean; rippleAgeMs: number | null } {
  let latestDown: CursorSample | null = null;
  let latestUpAfterDown: CursorSample | null = null;

  for (const evt of clickEvents) {
    if (evt.tMs > timeMs) break;
    if (evt.type === "down") {
      latestDown = evt;
      latestUpAfterDown = null;
    } else if (evt.type === "up" && latestDown && evt.tMs >= latestDown.tMs) {
      latestUpAfterDown = evt;
    }
  }

  if (!latestDown) {
    return { scaleFactor: 1, pressed: false, rippleAgeMs: null };
  }

  const downAge = Math.max(0, timeMs - latestDown.tMs);
  const pressed = !latestUpAfterDown;
  const halfDur = Math.max(40, bounceDurationMs * 0.5);

  let compression = 0;
  if (pressed) {
    compression = Math.min(1, downAge / halfDur);
  } else if (latestUpAfterDown) {
    const upAge = Math.max(0, timeMs - latestUpAfterDown.tMs);
    compression = Math.max(0, 1 - upAge / halfDur);
  }

  const scaleFactor = 1 - (1 - bounceScale) * compression;
  const rippleAgeMs = downAge <= 450 ? downAge : null;

  return { scaleFactor, pressed, rippleAgeMs };
}

function interpolateRawPosition(
  samples: readonly DebouncedCursorSample[],
  timeMs: number
): { x: number; y: number; vx: number; vy: number; shape: CursorSample["shape"] } {
  if (samples.length === 0) {
    return { x: 0.5, y: 0.5, vx: 0, vy: 0, shape: "default" };
  }
  const first = samples[0]!;
  if (timeMs <= first.tMs) {
    return { x: first.x, y: first.y, vx: 0, vy: 0, shape: first.debouncedShape };
  }
  const last = samples[samples.length - 1]!;
  if (timeMs >= last.tMs) {
    return { x: last.x, y: last.y, vx: 0, vy: 0, shape: last.debouncedShape };
  }

  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >>> 1;
    if (samples[mid]!.tMs <= timeMs) lo = mid;
    else hi = mid;
  }

  const a = samples[lo]!;
  const b = samples[hi]!;
  const span = Math.max(1e-6, b.tMs - a.tMs);
  const u = Math.max(0, Math.min(1, (timeMs - a.tMs) / span));
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    vx: (b.x - a.x) / (span / 1000),
    vy: (b.y - a.y) / (span / 1000),
    shape: a.debouncedShape,
  };
}

/**
 * Deterministic `60 Hz` cached cursor choreography timeline combining spring smoothing, phase-lead
 * compensation (`OnPointer`), soft-lag (`Trailing`), velocity sway, press bounce, click ripple
 * age, and idle inactivity opacity fading.
 */
export class CursorTimeline {
  private readonly stepMs = CURSOR_STEP_MS;
  private readonly config: CursorPipelineConfig;
  private readonly frames: SmoothedCursorFrame[] = [];

  constructor(
    rawSamples: readonly CursorSample[],
    totalDurationMs: number,
    config: Partial<CursorPipelineConfig> = {}
  ) {
    this.config = { ...DEFAULT_CURSOR_PIPELINE_CONFIG, ...config };
    const decimated = decimateCursorSamples(rawSamples);
    const debounced = debounceCursorShapes(decimated);
    if (debounced.length === 0 || this.config.mode === "hidden") {
      return;
    }

    const clicks = debounced.filter((s) => s.type === "down" || s.type === "up");
    const presses = clicks.filter((s) => s.type === "down");
    const lagMs =
      this.config.mode === "on-pointer"
        ? (CURSOR_DEFAULT_SPRING.friction / CURSOR_DEFAULT_SPRING.tension) * 1000
        : 0;

    const sim = new SpringMassDamperSimulation(CURSOR_DEFAULT_SPRING);
    sim.setPosition({ x: debounced[0]!.x, y: debounced[0]!.y });
    sim.setTargetPosition({ x: debounced[0]!.x, y: debounced[0]!.y });

    const endMs = Math.max(totalDurationMs, debounced[debounced.length - 1]!.tMs);
    const steps = Math.max(2, Math.ceil(endMs / this.stepMs) + 1);

    let lastMovedAtMs = debounced[0]!.tMs;
    let prevX = debounced[0]!.x;
    let prevY = debounced[0]!.y;

    for (let i = 0; i < steps; i++) {
      const tMs = i * this.stepMs;

      // Check upcoming click within lookahead/spring window so pointer stiffens naturally onto click target
      const upcomingClick = presses.find(
        (c) => c.tMs >= tMs && c.tMs - tMs <= CLICK_LOOKAHEAD_TARGET_MS
      );
      const useSnappy = Boolean(
        upcomingClick && upcomingClick.tMs - tMs <= CLICK_SPRING_WINDOW_MS
      );
      sim.setConfig(useSnappy ? CURSOR_CLICK_SNAPPY_SPRING : CURSOR_DEFAULT_SPRING);

      const sampleTimeMs = upcomingClick ? upcomingClick.tMs : tMs + lagMs;
      const target = interpolateRawPosition(debounced, sampleTimeMs);
      sim.setTargetPosition({ x: target.x, y: target.y });

      const pos =
        i === 0
          ? sim.position
          : upcomingClick
            ? sim.run(this.stepMs)
            : sim.runTowardMovingTarget(this.stepMs, { x: target.vx, y: target.vy });

      const dx = pos.x - prevX;
      const dy = pos.y - prevY;
      prevX = pos.x;
      prevY = pos.y;

      if (Math.hypot(dx, dy) > CURSOR_DECIMATE_MIN_DIST_UV || upcomingClick) {
        lastMovedAtMs = tMs;
      }

      const dxPx = dx * this.config.referenceWidthPx;
      const dyPx = dy * this.config.referenceHeightPx;
      const rotationRad = computeCursorSwayRotation(
        dxPx,
        dyPx,
        this.stepMs,
        this.config.swayIntensity
      );

      const pressState = samplePressAndRippleState(
        clicks,
        tMs,
        this.config.pressBounceScale,
        this.config.pressBounceDurationMs
      );

      let opacity = 1;
      if (this.config.idleHideAfterMs !== null) {
        const idleMs = Math.max(0, tMs - lastMovedAtMs);
        if (idleMs > this.config.idleHideAfterMs) {
          opacity = Math.max(
            0,
            1 - (idleMs - this.config.idleHideAfterMs) / CURSOR_IDLE_FADE_DURATION_MS
          );
        }
      }

      this.frames.push({
        tMs,
        x: Math.max(0, Math.min(1, pos.x)),
        y: Math.max(0, Math.min(1, pos.y)),
        vx: sim.velocity.x,
        vy: sim.velocity.y,
        rotationRad,
        scale: this.config.cursorScale * pressState.scaleFactor,
        opacity,
        pressed: pressState.pressed,
        shape: interpolateRawPosition(debounced, tMs).shape,
        rippleAgeMs: pressState.rippleAgeMs,
      });
    }
  }

  sample(timeMs: number): SmoothedCursorFrame | null {
    if (this.frames.length === 0 || this.config.mode === "hidden") return null;
    const last = this.frames.length - 1;
    const pos = Math.max(0, timeMs) / this.stepMs;
    const idx = Math.min(last, Math.floor(pos));
    const next = Math.min(last, idx + 1);
    const frac = Math.max(0, Math.min(1, pos - idx));

    const a = this.frames[idx]!;
    const b = this.frames[next]!;
    return {
      tMs: timeMs,
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      vx: a.vx + (b.vx - a.vx) * frac,
      vy: a.vy + (b.vy - a.vy) * frac,
      rotationRad: a.rotationRad + (b.rotationRad - a.rotationRad) * frac,
      scale: a.scale + (b.scale - a.scale) * frac,
      opacity: a.opacity + (b.opacity - a.opacity) * frac,
      pressed: a.pressed,
      shape: a.shape,
      rippleAgeMs: a.rippleAgeMs,
    };
  }
}
