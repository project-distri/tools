/**
 * Built-In Keyframe Motion Presets
 * Synthesizes ShotCandy's pure scene-pose motion presets (MIT License, Copyright 2026 Bilal Tahir)
 * with Screenshot-Studio's Hero Landing / Rise & Settle presets cleanly over the deterministic renderer.
 */
import { contentToCanvas } from "../layout/layout";
import { resolveAutoFill } from "../palette/suggest";
import { layoutAny } from "../render/render";
import { setIn } from "../scene/patch";
import type { BackgroundFill, Scene } from "../scene/types";
import { lerp } from "./easing";
import type { MotionContext, MotionPreset } from "./types";
import { STILL_MOTION_ID } from "../video/clip";

const TAU = Math.PI * 2;
const REGISTRY = new Map<string, MotionPreset>();

export function registerMotionPreset(preset: MotionPreset): void {
  REGISTRY.set(preset.id, preset);
}

export function getMotionPreset(id: string): MotionPreset | undefined {
  return REGISTRY.get(id);
}

export function listMotionPresets(): MotionPreset[] {
  return [...REGISTRY.values()];
}

function withCard(scene: Scene, patch: (c: Scene["card"]) => Partial<Scene["card"]>): Scene {
  return { ...scene, card: { ...scene.card, ...patch(scene.card) } };
}

export function driftFill(
  fill: BackgroundFill,
  phase: number,
  amount: number,
  ctx: MotionContext,
): BackgroundFill {
  const s = Math.sin(TAU * phase);
  const c = Math.cos(TAU * phase);
  switch (fill.kind) {
    case "auto":
      return driftFill(resolveAutoFill(fill, ctx.palette ?? null), phase, amount, ctx);
    case "linear":
      return { ...fill, angle: fill.angle + 38 * amount * s };
    case "radial":
      return {
        ...fill,
        cx: fill.cx + 0.14 * amount * s,
        cy: fill.cy + 0.1 * amount * (1 - c),
      };
    case "conic":
      return { ...fill, angle: fill.angle + 360 * phase * Math.sign(amount || 1) };
    case "mesh":
      return {
        ...fill,
        points: fill.points.map((p, i) => {
          const phi = i * 2.39996;
          const dir = i % 2 ? 1 : -1;
          const r = 0.085 * amount;
          const a = TAU * phase * dir + phi;
          return {
            ...p,
            x: p.x + r * (Math.cos(a) - Math.cos(phi)),
            y: p.y + r * (Math.sin(a) - Math.sin(phi)),
          };
        }),
      };
    default:
      return fill;
  }
}

function drift(scene: Scene, phase: number, amount: number, ctx: MotionContext): Scene {
  const fill = driftFill(scene.background.fill, phase, amount, ctx);
  return fill === scene.background.fill ? scene : setIn(scene, ["background", "fill"], fill);
}

function contentSize(scene: Scene, ctx: MotionContext): { width: number; height: number } | null {
  const c = scene.content;
  if (c.kind === "image" && c.assetId) {
    const a = ctx.assets.get(c.assetId);
    return a ? { width: a.width, height: a.height } : null;
  }
  return layoutAny(scene, ctx.assets).contentPixels;
}

function viewportAspect(scene: Scene): number {
  switch (scene.card.frame.id) {
    case "phone":
    case "hw:iphone-17-pro-front":
    case "hw:iphone-15-perspective":
      return 19.5 / 9;
    case "tablet":
      return 4 / 3;
    default:
      return 10 / 16;
  }
}

export function scrollViewport(scene: Scene, ctx: MotionContext): number {
  const size = contentSize(scene, ctx);
  if (!size || scene.content.kind !== "image") return 1;
  const crop = scene.content.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const w = size.width * crop.width;
  const h = size.height * crop.height;
  return Math.min(1, (w * viewportAspect(scene)) / Math.max(1, h));
}

registerMotionPreset({
  id: "reveal",
  label: "Hero Landing",
  description: "Card rises toward camera and settles flat.",
  periodic: false,
  annotationWindow: [0.55, 1],
  drawsAnnotations: true,
  defaults: { duration: 3.5, easing: "snappy", loop: "once" },
  apply(scene, f) {
    const k = f.intensity;
    const u = f.u;
    return withCard(scene, (c) => ({
      transform: {
        ...c.transform,
        scale: c.transform.scale * lerp(1 - 0.26 * k, 1, u),
        offsetY: c.transform.offsetY + lerp(0.08 * k, 0, u),
      },
      tilt: { ...c.tilt, rotateX: c.tilt.rotateX + lerp(24 * k, 0, u) },
      shadow: { ...c.shadow, strength: c.shadow.strength * lerp(0.35, 1, Math.min(1, u)) },
    }));
  },
});

registerMotionPreset({
  id: "slide-in",
  label: "Slide In 3D",
  description: "Glides cleanly in from the side with angled perspective.",
  periodic: false,
  annotationWindow: [0.55, 1],
  drawsAnnotations: true,
  defaults: { duration: 3, easing: "snappy", loop: "once" },
  apply(scene, f) {
    const k = f.intensity;
    return withCard(scene, (c) => ({
      transform: {
        ...c.transform,
        scale: c.transform.scale * lerp(0.88, 1, Math.min(1, f.u)),
        offsetX: c.transform.offsetX + lerp(-0.18 * k, 0, f.u),
      },
      tilt: {
        ...c.tilt,
        rotateY: c.tilt.rotateY + lerp(-22 * k, 0, f.u),
      },
      shadow: { ...c.shadow, strength: c.shadow.strength * lerp(0.4, 1, Math.min(1, f.u)) },
    }));
  },
});

registerMotionPreset({
  id: "focus",
  label: "Focus Zoom",
  description: "Zooms smoothly into a detail, then pulls back.",
  periodic: false,
  onceWindow: [0.14, 0.64],
  annotationWindow: [0.6, 1],
  drawsAnnotations: false,
  defaults: { duration: 4, easing: "smooth", loop: "boomerang" },
  apply(scene, f, ctx) {
    const Z = 1 + 0.85 * f.intensity;
    const z = lerp(1, Z, f.u);
    const layout = layoutAny(scene, ctx.assets);
    const W = layout.canvas.width;
    const H = layout.canvas.height;
    const fp = contentToCanvas(layout, f.spec.focusX, f.spec.focusY);
    const t = scene.card.transform;
    const C = { x: W / 2 + t.offsetX * W, y: H / 2 + t.offsetY * H };
    const target = { x: lerp(fp.x, W / 2, f.u), y: lerp(fp.y, H / 2, f.u) };
    const nc = { x: target.x - z * (fp.x - C.x), y: target.y - z * (fp.y - C.y) };
    return withCard(scene, (c) => ({
      transform: {
        scale: c.transform.scale * z,
        offsetX: (nc.x - W / 2) / Math.max(1, W),
        offsetY: (nc.y - H / 2) / Math.max(1, H),
      },
    }));
  },
});

registerMotionPreset({
  id: "scroll",
  label: "Tall Scroll",
  description: "Pans vertically down tall pages like a browser scroll.",
  periodic: false,
  onceWindow: [0.12, 0.84],
  annotationWindow: [0.7, 1],
  drawsAnnotations: false,
  defaults: { duration: 6, easing: "smooth", loop: "boomerang" },
  prepare(scene, ctx) {
    const v = scrollViewport(scene, ctx);
    if (v >= 0.98 || scene.content.kind !== "image") return scene;
    const crop = scene.content.crop ?? { x: 0, y: 0, width: 1, height: 1 };
    return {
      ...scene,
      content: { ...scene.content, crop: { ...crop, height: crop.height * v } },
      annotations: scene.annotations.filter((a) => a.anchor === "canvas"),
    };
  },
  apply(scene, f, _ctx, original) {
    const c = scene.content;
    const oc = original.content;
    if (c.kind !== "image" || oc.kind !== "image" || !c.crop || c.crop === oc.crop) {
      const k = f.intensity;
      return withCard(scene, (card) => ({
        transform: {
          scale: card.transform.scale * lerp(1, 1 + 0.14 * k, f.u),
          offsetX: card.transform.offsetX + lerp(0.02 * k, -0.02 * k, f.u),
          offsetY: card.transform.offsetY + lerp(0.015 * k, -0.01 * k, f.u),
        },
      }));
    }
    const full = oc.crop ?? { x: 0, y: 0, width: 1, height: 1 };
    const travel = Math.max(0, full.height - c.crop.height);
    const y = full.y + travel * Math.min(1, Math.max(0, f.u));
    return { ...scene, content: { ...c, crop: { ...c.crop, y } } };
  },
});

registerMotionPreset({
  id: "sweep",
  label: "3D Orbit",
  description: "Swings smoothly in 3D perspective and loops seamlessly.",
  periodic: true,
  annotationWindow: [0.06, 0.5],
  drawsAnnotations: false,
  defaults: { duration: 5, easing: "gentle", loop: "once" },
  apply(scene, f) {
    const k = f.intensity;
    const s = Math.sin(TAU * f.phase);
    const c = Math.cos(TAU * f.phase);
    return withCard(scene, (card) => ({
      tilt: {
        ...card.tilt,
        rotateY: card.tilt.rotateY + 20 * k * s,
        rotateX: card.tilt.rotateX + 9 * k * ((1 - c) / 2),
      },
    }));
  },
});

registerMotionPreset({
  id: "float",
  label: "3D Float",
  description: "Levitates gently while ambient shadows and gradients drift.",
  periodic: true,
  annotationWindow: [0.06, 0.5],
  drawsAnnotations: false,
  defaults: { duration: 4, easing: "gentle", loop: "once" },
  apply(scene, f, ctx) {
    const k = f.intensity;
    const s = Math.sin(TAU * f.phase);
    const moved = withCard(scene, (card) => ({
      transform: { ...card.transform, offsetY: card.transform.offsetY - 0.022 * k * s },
      tilt: { ...card.tilt, rotateZ: card.tilt.rotateZ + 0.9 * k * Math.sin(2 * TAU * f.phase) },
      shadow: { ...card.shadow, strength: card.shadow.strength * (1 - 0.22 * k * s) },
    }));
    return drift(moved, f.phase, 0.45 * k, ctx);
  },
});

registerMotionPreset({
  id: "drift",
  label: "Backdrop Drift",
  description: "Subtly animates gradient colors while card stays steady.",
  periodic: true,
  annotationWindow: [0.06, 0.5],
  drawsAnnotations: false,
  defaults: { duration: 6, easing: "gentle", loop: "once" },
  apply: (scene, f, ctx) => drift(scene, f.phase, f.intensity, ctx),
});

registerMotionPreset({
  id: "draw",
  label: "Draw On",
  description: "Staggered progressive reveal of arrows, highlights & text.",
  periodic: false,
  onceWindow: [0.04, 0.78],
  annotationWindow: [0, 1],
  drawsAnnotations: true,
  defaults: { duration: 3, easing: "linear", loop: "once" },
  apply: (scene) => scene,
});

registerMotionPreset({
  id: "flip",
  label: "Flip & Settle",
  description: "Turns in cleanly with subtle spring bounce.",
  periodic: false,
  annotationWindow: [0.6, 1],
  drawsAnnotations: true,
  defaults: { duration: 3, easing: "bounce", loop: "once" },
  apply(scene, f) {
    const k = f.intensity;
    return withCard(scene, (c) => ({
      transform: { ...c.transform, scale: c.transform.scale * lerp(0.86, 1, Math.min(1, f.u)) },
      tilt: {
        ...c.tilt,
        rotateY: c.tilt.rotateY + lerp(-56 * Math.min(1.2, k), 0, f.u),
        rotateX: c.tilt.rotateX + lerp(8 * k, 0, f.u),
      },
      shadow: { ...c.shadow, strength: c.shadow.strength * lerp(0.2, 1, Math.min(1, f.u)) },
    }));
  },
});

registerMotionPreset({
  id: STILL_MOTION_ID,
  label: "Static Card",
  description: "Card holds steady while the trimmed screen recording plays.",
  periodic: true,
  annotationWindow: [0, 0.0001],
  drawsAnnotations: false,
  defaults: { duration: 3.5, easing: "smooth", loop: "once" },
  apply: (scene) => scene,
});
