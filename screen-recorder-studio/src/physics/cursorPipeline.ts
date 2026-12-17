/**
 * @module physics/cursorPipeline
 *
 * Deterministic cursor motion smoothing, sub-pixel decimation (`1/1920` UV), icon shape
 * debouncing (`150 ms`), click lookahead stiffening (`500 ms` / `175 ms`), velocity sway rotation,
 * press/hold compression, click ripple timers (`450 ms`), idle opacity fade, and camera-zoom
 * size compensation. Produces a cached `60 Hz` LUT ({@link CursorTimeline}) so random timeline
 * seeks and final exports evaluate identical cursor trajectories.
 */
import type { CursorSample } from "../schema/project";
import { SpringMassDamperSimulation, type SpringConfig } from "./springMassDamper";

/** Minimum Euclidean UV displacement (`1 px` on `1920 px` width) kept during move decimation. */
export const CURSOR_DECIMATE_MIN_DIST_UV = 1 / 1920;
/** Minimum dwell time (`ms`) required before passive cursor shape changes commit. */
export const CURSOR_ICON_DEBOUNCE_MS = 150;
/** Fixed `60 Hz` (`16.67 ms`) precomputation timestep for {@link CursorTimeline}. */
export const CURSOR_STEP_MS = 1000 / 60;
/** Lookahead horizon (`ms`) within which upcoming clicks attract the target prematurely. */
export const CLICK_LOOKAHEAD_TARGET_MS = 500;
/** Tighter pre-click window (`ms`) that swaps in {@link CURSOR_CLICK_SNAPPY_SPRING}. */
export const CLICK_SPRING_WINDOW_MS = 175;
/** Maximum cursor lean angle (`10°`) at full reference speed and `swayIntensity = 1`. */
export const CURSOR_SWAY_MAX_ROTATION = Math.PI / 18;
/** Cursor speed (`px/s`) mapping to saturated velocity sway (`1.0`). */
export const CURSOR_SWAY_SPEED_REFERENCE = 1400;
/** Vertical movement contribution weight toward cursor rotational tilt bias. */
export const CURSOR_SWAY_VERTICAL_WEIGHT = 0.65;
/** Linear fade-out duration (`ms`) once `idleHideAfterMs` inactivity threshold expires. */
export const CURSOR_IDLE_FADE_DURATION_MS = 350;

/** Default critically-damped-feeling cursor smoothing spring (`tension=340, friction=35`). */
export const CURSOR_DEFAULT_SPRING: SpringConfig = {
  tension: 340,
  mass: 1.0,
  friction: 35,
};

/** Stiffer spring engaged inside {@link CLICK_SPRING_WINDOW_MS} to snap cleanly onto click points. */
export const CURSOR_CLICK_SNAPPY_SPRING: SpringConfig = {
  tension: 530,
  mass: 1.0,
  friction: 40,
};

/** Cursor sample annotated with its hover-debounced {@link CursorSample.shape}. */
export interface DebouncedCursorSample extends CursorSample {
  debouncedShape: CursorSample["shape"];
}

/** Precomputed pose & interaction state of the cursor at a `60 Hz` frame timestamp. */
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
  /** Milliseconds elapsed since the latest `down` click (or `null` after `450 ms`). */
  rippleAgeMs: number | null;
}

/** Tunable parameters controlling cursor smoothing feel, sway, click bounce, and zoom coupling. */
export interface CursorPipelineConfig {
  /** `"on-pointer"` adds `c/k` phase lead; `"trailing"` preserves soft lag; `"hidden"` disables output. */
  mode: "on-pointer" | "trailing" | "hidden";
  cursorScale: number;
  swayIntensity: number;
  pressBounceScale: number;
  pressBounceDurationMs: number;
  idleHideAfterMs: number | null;
  referenceWidthPx: number;
  referenceHeightPx: number;
  /** `0` keeps cursor fixed in screen pixels under zoom; `1` scales 1:1 with zoomed footage. */
  zoomSizeFollow: number;
}

/** Baseline cursor pipeline defaults tuned for 1080p desktop screen demos. */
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
  const sorted = samples
    .filter((s) => Number.isFinite(s.tMs) && Number.isFinite(s.x) && Number.isFinite(s.y))
    .slice()
    .sort((a, b) => a.tMs - b.tMs);
  if (sorted.length <= 2) return sorted;

  const out: CursorSample[] = [];
  let lastKept: CursorSample | null = null;
  const minIntervalMs = CURSOR_STEP_MS * 0.5;

  for (const sample of sorted) {
    if (!lastKept) {
      out.push(sample);
      lastKept = sample;
      continue;
    }

    // Always keep clicks, scrolls, and shape changes; only prune dense intermediate moves
    // spaced under half a 60 Hz frame (~8.3 ms) or < 1/1920 UV distance.
    const isDiscrete = sample.type !== "move" || sample.shape !== lastKept.shape;
    const dist = Math.hypot(sample.x - lastKept.x, sample.y - lastKept.y);
    const dt = sample.tMs - lastKept.tMs;
    if (isDiscrete || (dist >= CURSOR_DECIMATE_MIN_DIST_UV && dt >= minIntervalMs)) {
      out.push(sample);
      lastKept = sample;
    }
  }

  // Always retain the terminal sample so resting cursor position is never truncated.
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
      // Commit click-associated shape transitions immediately without hover hysteresis.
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

/**
 * Computes rotational cursor lean proportional to velocity and `swayIntensity` (`<= pi/18` max base).
 * Clamps `dtMs` to `[4, 64] ms` so bursts or sparse gaps cannot cause NaN/infinite velocity spikes.
 */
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

/**
 * Counteracts camera magnification on overlaid cursor icons (`0` = fixed screen pixel size via
 * `1 / cameraScale`, `1` = zoom 1:1 with screen).
 */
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
  // Split bounce duration into press-in compression and release rebound (minimum 40 ms each).
  const halfDur = Math.max(40, bounceDurationMs * 0.5);

  let compression = 0;
  if (pressed) {
    compression = Math.min(1, downAge / halfDur);
  } else if (latestUpAfterDown) {
    const upAge = Math.max(0, timeMs - latestUpAfterDown.tMs);
    compression = Math.max(0, 1 - upAge / halfDur);
  }

  const scaleFactor = 1 - (1 - bounceScale) * compression;
  // Keep rippleAgeMs active for the 450 ms click ring animation window in overlayRenderer.
  const rippleAgeMs = downAge <= 450 ? downAge : null;

  return { scaleFactor, pressed, rippleAgeMs };
}

/** Binary-searches sorted debounced samples to interpolate cursor position and velocity `(vx, vy)`. */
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
  const rawDt = b.tMs - a.tMs;
  const u = rawDt > 1e-4 ? Math.max(0, Math.min(1, (timeMs - a.tMs) / rawDt)) : 0;
  // Clamp velocity denominator >= 4 ms and zero velocities for < 1 ms duplicate timestamps
  // so rapid/duplicate events never spike `10^8+` into spring velocity feedforward.
  const velDtSec = Math.max(0.004, rawDt / 1000);
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    vx: rawDt >= 1 ? (b.x - a.x) / velDtSec : 0,
    vy: rawDt >= 1 ? (b.y - a.y) / velDtSec : 0,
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
    // Analytical steady-state lag of a damped spring tracking constant velocity is friction/tension
    // (c / k). Sampling tMs + lagMs in "on-pointer" mode cancels phase lag without killing smoothing.
    const lagMs =
      this.config.mode === "on-pointer"
        ? (CURSOR_DEFAULT_SPRING.friction / CURSOR_DEFAULT_SPRING.tension) * 1000
        : 0;

    const sim = new SpringMassDamperSimulation(CURSOR_DEFAULT_SPRING);
    sim.setPosition({ x: debounced[0]!.x, y: debounced[0]!.y });
    sim.setTargetPosition({ x: debounced[0]!.x, y: debounced[0]!.y });

    const safeDur = Number.isFinite(totalDurationMs) ? Math.max(0, totalDurationMs) : 0;
    const endMs = Math.min(6 * 3600_000, Math.max(safeDur, debounced[debounced.length - 1]!.tMs));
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

      // Use static-target spring integration during upcomingClick so the cursor locks cleanly
      // onto click coordinates without velocity-feedforward overshoot.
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

  /**
   * Samples cursor pose at `timeMs` by linearly interpolating continuous kinematic channels
   * (`x, y, vx, vy, rotationRad, scale, opacity`) while preserving discrete interaction state
   * (`pressed, shape, rippleAgeMs`) from the lower frame. Returns `null` if hidden or empty.
   */
  sample(timeMs: number): SmoothedCursorFrame | null {
    if (this.frames.length === 0 || this.config.mode === "hidden") return null;
    const safeTimeMs = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0;
    const last = this.frames.length - 1;
    const pos = safeTimeMs / this.stepMs;
    const idx = Math.min(last, Math.floor(pos));
    const next = Math.min(last, idx + 1);
    const frac = Math.max(0, Math.min(1, pos - idx));

    const a = this.frames[idx]!;
    const b = this.frames[next]!;
    return {
      tMs: safeTimeMs,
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
