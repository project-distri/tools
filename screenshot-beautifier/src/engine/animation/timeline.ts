/**
 * Deterministic Motion Timeline Evaluator
 *
 * Role in DistriDash Screenshot Beautifier:
 * Evaluates any {@link Scene} at exact continuous timestamp `t` (or discrete frame index `n`)
 * into a concrete posed {@link Scene}, stabilizing canvas dimensions and layout scale across
 * all frames so live stage previews and offline `GIF` / `MP4` / `WebM` exports match bit-for-bit.
 *
 * Architectural pipeline position:
 * Central motion evaluation core connecting `animation/presets.ts`, `animation/easing.ts`,
 * and `video/clip.ts` to `render/render.ts`, `animation/export.ts`, and `video/export.ts`.
 *
 * Data flow & invariants:
 * - {@link gifDelays} computes cumulative centisecond differences so integer GIF frame delays
 *   never accumulate drift away from `duration`.
 * - {@link motionFrame} wraps `t` cyclically modulo `max(0.2, spec.duration)`, maps `"boomerang"`
 *   over `[0..0.4 ramp up, 0.4..0.6 dwell, 0.6..1 ramp down]`, and passes `phase` directly
 *   without extra easing on `periodic` presets.
 * - {@link revealAnnotations} staggers `reveal in [0, 1]` across drawable annotations while
 *   skipping `kind === "redact"` so privacy redactions remain 100% opaque throughout every frame.
 * - `pinCanvas` freezes auto-sized canvas dimensions and normalizes the auto-fit scale `k`
 *   relative to the prepared reference scene so 3D rotation or zoom presets never wobble or
 *   resize the output frame.
 *
 * Primary exports:
 * {@link createAnimation}, {@link frameCount}, {@link frameTime}, {@link gifDelays},
 * {@link motionFrame}, {@link revealAnnotations}, {@link motionReference},
 * {@link evaluateScene}, {@link evaluateFrame}.
 */
import { layoutAny } from "../render/render";
import { setIn } from "../scene/patch";
import type { Annotation, AnimationSpec, Scene } from "../scene/types";
import { getEasing, window01 } from "./easing";
import { getMotionPreset } from "./presets";
import type { MotionContext, MotionFrame, MotionPreset } from "./types";
import { isVideoScene, motionTimeInClip } from "../video/clip";

/**
 * Construct a normalized {@link AnimationSpec} for `presetId`, inheriting optional fields
 * from `prev` and filling remaining defaults from the registered preset metadata.
 *
 * @param presetId Target preset identifier (e.g. `"reveal"`, `"sweep"`, `"still"`).
 * @param prev Optional partial animation parameters to preserve (such as FPS or focus coordinates).
 * @returns Complete {@link AnimationSpec}.
 */
export function createAnimation(presetId: string, prev?: Partial<AnimationSpec>): AnimationSpec {
  const p = getMotionPreset(presetId);
  return {
    preset: presetId,
    duration: prev?.duration ?? p?.defaults.duration ?? 3.5,
    fps: prev?.fps ?? 30,
    easing: prev?.easing ?? p?.defaults.easing ?? "smooth",
    loop: prev?.loop ?? p?.defaults.loop ?? "once",
    intensity: prev?.intensity ?? 1,
    annotations: prev?.annotations ?? p?.drawsAnnotations ?? true,
    focusX: prev?.focusX ?? 0.5,
    focusY: prev?.focusY ?? 0.5,
  };
}

/**
 * Compute total frame count for a duration and frame rate, clamped to at least 2 frames.
 *
 * @param duration Timeline duration in seconds.
 * @param fps Target frame rate in frames per second.
 * @returns Integer frame count (`>= 2`).
 */
export function frameCount(duration: number, fps: number): number {
  return Math.max(2, Math.round(duration * fps));
}

/**
 * Convert a zero-based discrete frame index `n` into its exact timeline timestamp in seconds.
 *
 * @param n Zero-based frame index.
 * @param fps Export/playback frame rate.
 * @returns Timestamp in seconds (`n / fps`).
 */
export function frameTime(n: number, fps: number): number {
  return n / fps;
}

/**
 * Compute per-frame integer GIF delays in centiseconds (`1/100s`) using cumulative rounding
 * so the sum of all frame delays equals the true duration without fractional drift.
 *
 * @param frames Total number of GIF frames.
 * @param fps Target frame rate.
 * @returns Array of integer centisecond delays aligned 1:1 with each frame.
 */
export function gifDelays(frames: number, fps: number): number[] {
  const out: number[] = [];
  for (let n = 0; n < frames; n++) {
    out.push(Math.round(((n + 1) * 100) / fps) - Math.round((n * 100) / fps));
  }
  return out;
}

/**
 * Sample normalized phase, raw ramp progress, and eased progress `u` for `preset` at time `t`.
 *
 * @param spec Scene animation configuration.
 * @param preset Resolved {@link MotionPreset} behavior.
 * @param t Elapsed timeline time in seconds.
 * @returns Evaluated {@link MotionFrame} passed into `preset.apply()`.
 */
export function motionFrame(spec: AnimationSpec, preset: MotionPreset, t: number): MotionFrame {
  const D = Math.max(0.2, spec.duration);
  // Positive modulo ensures negative scrubbing timestamps still wrap cleanly into `[0, D)`.
  const tt = ((t % D) + D) % D;
  const phase = tt / D;
  let raw: number;
  if (preset.periodic) {
    raw = phase;
  } else if (spec.loop === "boomerang") {
    // Ramp 0->1 over first 40%, hold at peak 40%->60%, and return 1->0 over final 40%.
    raw = phase < 0.4 ? phase / 0.4 : phase < 0.6 ? 1 : 1 - (phase - 0.6) / 0.4;
  } else {
    const [a, b] = preset.onceWindow ?? [0, 0.72];
    raw = window01(phase, a, b);
  }
  const u = preset.periodic ? phase : getEasing(spec.easing)(raw);
  return { t: tt, phase, raw, u, intensity: spec.intensity, spec };
}

/**
 * Compute staggered progressive `reveal` fractions (`[0, 1]`) across non-redaction
 * annotations for normalized reveal progress `w`.
 * Privacy redactions (`kind === "redact"`) are intentionally excluded so redacted pixels
 * never appear uncovered at any point in a motion timeline.
 *
 * @param annotations Source annotation array on the scene.
 * @param w Normalized reveal window progress in `[0, 1]`.
 * @returns Updated annotation list with `reveal` set on partially revealed non-redact items.
 */
export function revealAnnotations(annotations: readonly Annotation[], w: number): Annotation[] {
  const drawable = annotations.filter((a) => a.kind !== "redact");
  const n = drawable.length;
  if (n === 0) return annotations.slice();
  const len = n === 1 ? 1 : Math.min(1, Math.max(0.34, 1.6 / n));
  let idx = 0;
  return annotations.map((a) => {
    if (a.kind === "redact") return a;
    const start = n === 1 ? 0 : (idx * (1 - len)) / (n - 1);
    idx++;
    const reveal = window01(w, start, start + len);
    return reveal >= 1 ? a : { ...a, reveal };
  });
}

// Freeze canvas pixel dimensions and compensate for auto-fit `k` shifts caused by animated 3D tilt/bounds.
function pinCanvas(reference: Scene, pose: Scene, ctx: MotionContext): Scene {
  const refLayout = layoutAny(reference, ctx.assets);
  let out = pose;
  if (reference.canvas.size.kind !== "fixed") {
    out = setIn(out, ["canvas", "size"], {
      kind: "fixed",
      width: refLayout.canvas.width,
      height: refLayout.canvas.height,
    });
  }
  const refFit = refLayout.k / Math.max(1e-6, reference.card.transform.scale);
  const probe = setIn(out, ["card", "transform", "scale"], 1);
  const fit = layoutAny(probe, ctx.assets).k;
  if (fit > 0 && Number.isFinite(refFit / fit)) {
    out = setIn(out, ["card", "transform", "scale"], out.card.transform.scale * (refFit / fit));
  }
  return out;
}

/**
 * Apply the active preset's optional `prepare()` hook (such as `"scroll"` viewport cropping)
 * to obtain the stable reference scene used for layout pinning and frame evaluation.
 *
 * @param scene Base scene configuration.
 * @param ctx Motion context supplying the `AssetResolver`.
 * @returns Prepared reference {@link Scene} (or `scene` unmodified when no `prepare` hook exists).
 */
export function motionReference(scene: Scene, ctx: MotionContext): Scene {
  const spec = scene.animation;
  const preset = spec ? getMotionPreset(spec.preset) : undefined;
  if (!spec || !preset?.prepare) return scene;
  return preset.prepare(scene, ctx);
}

/**
 * Evaluate a {@link Scene} at continuous timestamp `t` (in seconds), returning a posed,
 * canvas-pinned {@link Scene} ready for `renderScene()`.
 *
 * @param scene Base scene (including optional `animation` spec and optional video clip).
 * @param t Timeline timestamp in seconds.
 * @param ctx Motion evaluation context with `assets` and optional extracted `palette`.
 * @returns Deterministic posed {@link Scene} at time `t` (or `scene` unchanged if animation is inactive).
 */
export function evaluateScene(scene: Scene, t: number, ctx: MotionContext): Scene {
  const spec = scene.animation;
  const preset = spec ? getMotionPreset(spec.preset) : undefined;
  if (!spec || !preset) return scene;
  const reference = motionReference(scene, ctx);
  const tm = isVideoScene(scene) ? motionTimeInClip(spec, preset.periodic, t) : t;
  const frame = motionFrame(spec, preset, tm);
  let pose = preset.apply(reference, frame, ctx, scene);
  if (spec.annotations && pose.annotations.length) {
    const [a, b] = preset.annotationWindow;
    const w = window01(preset.periodic ? frame.phase : frame.raw, a, b);
    pose = { ...pose, annotations: revealAnnotations(pose.annotations, w) };
  }
  return pinCanvas(reference, pose, ctx);
}

/**
 * Evaluate a {@link Scene} at discrete zero-based frame index `n` using `scene.animation?.fps ?? 30`.
 *
 * @param scene Base scene configuration.
 * @param n Zero-based frame index.
 * @param ctx Motion evaluation context.
 * @returns Deterministic posed {@link Scene} for frame `n`.
 */
export function evaluateFrame(scene: Scene, n: number, ctx: MotionContext): Scene {
  const fps = scene.animation?.fps ?? 30;
  return evaluateScene(scene, frameTime(n, fps), ctx);
}
