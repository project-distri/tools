/**
 * Deterministic Motion Timeline Evaluator
 * Ported directly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Evaluates a `Scene` at exact timestamp `t` so previews and exports render bit-identical frames.
 */
import { layoutAny } from "../render/render";
import { setIn } from "../scene/patch";
import type { Annotation, AnimationSpec, Scene } from "../scene/types";
import { getEasing, window01 } from "./easing";
import { getMotionPreset } from "./presets";
import type { MotionContext, MotionFrame, MotionPreset } from "./types";
import { isVideoScene, motionTimeInClip } from "../video/clip";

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

export function frameCount(duration: number, fps: number): number {
  return Math.max(2, Math.round(duration * fps));
}

export function frameTime(n: number, fps: number): number {
  return n / fps;
}

export function gifDelays(frames: number, fps: number): number[] {
  const out: number[] = [];
  for (let n = 0; n < frames; n++) {
    out.push(Math.round(((n + 1) * 100) / fps) - Math.round((n * 100) / fps));
  }
  return out;
}

export function motionFrame(spec: AnimationSpec, preset: MotionPreset, t: number): MotionFrame {
  const D = Math.max(0.2, spec.duration);
  const tt = ((t % D) + D) % D;
  const phase = tt / D;
  let raw: number;
  if (preset.periodic) {
    raw = phase;
  } else if (spec.loop === "boomerang") {
    raw = phase < 0.4 ? phase / 0.4 : phase < 0.6 ? 1 : 1 - (phase - 0.6) / 0.4;
  } else {
    const [a, b] = preset.onceWindow ?? [0, 0.72];
    raw = window01(phase, a, b);
  }
  const u = preset.periodic ? phase : getEasing(spec.easing)(raw);
  return { t: tt, phase, raw, u, intensity: spec.intensity, spec };
}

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

export function motionReference(scene: Scene, ctx: MotionContext): Scene {
  const spec = scene.animation;
  const preset = spec ? getMotionPreset(spec.preset) : undefined;
  if (!spec || !preset?.prepare) return scene;
  return preset.prepare(scene, ctx);
}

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

export function evaluateFrame(scene: Scene, n: number, ctx: MotionContext): Scene {
  const fps = scene.animation?.fps ?? 30;
  return evaluateScene(scene, frameTime(n, fps), ctx);
}
