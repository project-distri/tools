/**
 * @fileoverview Motion & Keyframe Animation Shared Contracts
 *
 * Defines the core interfaces connecting DistriDash Screenshot Beautifier's
 * deterministic motion timeline evaluator (`src/engine/animation/timeline.ts`),
 * built-in motion preset catalog (`src/engine/animation/presets.ts`), and the
 * GIF/MP4/WebM export pipeline (`src/engine/animation/export.ts`, `video.ts`).
 *
 * Architectural position:
 *   `AnimationSpec` (scene state) -> `MotionFrame` (time/easing evaluation)
 *   -> `MotionPreset.apply(...)` (pure `Scene` pose transform) -> `renderScene(...)`.
 *
 * Primary exports:
 * - {@link MotionContext}: External asset and palette dependencies passed during evaluation.
 * - {@link MotionFrame}: Normalized timing, phase, eased progress, and intensity sample at time `t`.
 * - {@link MotionPreset}: Declarative preset contract with optional scene preparation and per-frame pose transform.
 */
import type { AssetResolver, EnginePalette } from "../assets/types";
import type { AnimationSpec, MotionEasing, MotionLoop, Scene } from "../scene/types";

/**
 * Dependency bundle supplied to motion presets during scene preparation and per-frame evaluation.
 */
export interface MotionContext {
  /** Synchronous resolver providing natural dimensions and image bitmaps for scene assets. */
  assets: AssetResolver;
  /** Optional extracted color palette of the primary content asset for palette-aware motion effects. */
  palette?: EnginePalette | null;
}

/**
 * Deterministic temporal sample computed for a specific timestamp in a motion loop.
 *
 * Invariants:
 * - `t` is wrapped into `[0, max(0.2, spec.duration))`.
 * - `phase` increases linearly across `[0, 1)` over one full loop cycle.
 * - `raw` and `u` are bounded in `[0, 1]` and drive keyframe interpolation.
 */
export interface MotionFrame {
  /** Local loop timestamp in seconds, wrapped modulo the animation duration. */
  t: number;
  /** Linear normalized cycle position in `[0, 1)` (`t / duration`). */
  phase: number;
  /** Pre-easing progress in `[0, 1]`, shaped by `periodic`, `onceWindow`, or boomerang folding. */
  raw: number;
  /** Eased progress in `[0, 1]` after applying `spec.easing` (identical to `phase` when `periodic` is true). */
  u: number;
  /** User-configured motion amplitude multiplier from `AnimationSpec.intensity`. */
  intensity: number;
  /** Active animation specification copied from `scene.animation`. */
  spec: AnimationSpec;
}

/**
 * Declarative motion preset definition that transforms a base `Scene` into an animated pose at `frame`.
 *
 * Presets must remain pure: `apply` returns a new `Scene` snapshot without mutating `scene` or `original`.
 */
export interface MotionPreset {
  /** Stable machine identifier referenced by `AnimationSpec.preset`. */
  id: string;
  /** Human-readable preset title displayed in the Motion controls. */
  label: string;
  /** Concise summary of the motion choreography shown in preset tooltips/cards. */
  description: string;
  /** Whether the motion repeats seamlessly over `phase` (`true`) or plays as an entrance/boomerang (`false`). */
  periodic: boolean;
  /** Normalized `[start, end]` phase sub-window used when `loop === "once"` (defaults to `[0, 0.72]` in timeline). */
  onceWindow?: [number, number];
  /** Normalized `[start, end]` window over which drawable annotations progressively reveal (`revealAnnotations`). */
  annotationWindow: [number, number];
  /** Default toggle state indicating whether this preset enables progressive annotation draw-on. */
  drawsAnnotations: boolean;
  /** Preset-specific default duration (seconds), easing curve, and loop behavior. */
  defaults: { duration: number; easing: MotionEasing; loop: MotionLoop };
  /**
   * Optional pre-pass hook that computes a baseline reference scene (e.g., initial framing or padding)
   * before per-frame evaluation and canvas pinning run.
   *
   * @param scene - Source user scene prior to animation.
   * @param ctx - Motion context with asset resolver and optional palette.
   * @returns Prepared reference `Scene` used as input to `apply` and `pinCanvas`.
   */
  prepare?(scene: Scene, ctx: MotionContext): Scene;
  /**
   * Pure per-frame pose function producing the scene state for `frame`.
   *
   * @param scene - Reference scene returned by `prepare` (or the unedited scene if `prepare` is omitted).
   * @param frame - Temporal sample containing wrapped time, phase, eased progress `u`, and intensity.
   * @param ctx - Motion context with asset resolver and optional palette.
   * @param original - Unmodified user scene prior to `prepare`, available for baseline geometry lookups.
   * @returns Transformed `Scene` for the current frame.
   */
  apply(scene: Scene, frame: MotionFrame, ctx: MotionContext, original: Scene): Scene;
}
