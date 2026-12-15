/**
 * Built-In Keyframe Motion Presets & Backdrop Drift Transforms
 *
 * Role in DistriDash Screenshot Beautifier:
 * Registers the deterministic scene-pose {@link MotionPreset} library powering Motion mode
 * and video overlays (`reveal`, `slide-in`, `focus`, `scroll`, `sweep`, `float`, `drift`,
 * `draw`, `flip`, and `still`).
 *
 * Architectural pipeline position:
 * Self-registers presets into an in-memory registry queried by `engine/animation/timeline.ts`
 * (`evaluateScene`, `motionReference`, `createAnimation`) and Motion inspector UI controls.
 *
 * Coordinate systems & invariants:
 * - Presets are pure `Scene -> Scene` state functions (never direct Canvas commands), so
 *   stage preview, `pinCanvas`, and offline export share identical layout and 3D tilt geometry.
 * - Periodic presets (`sweep`, `float`, `drift`, `still`) return to their exact initial
 *   transform at `phase = 0` and `phase = 1` for seamless looping GIFs/videos.
 * - `focus` transforms normalized `(focusX, focusY)` through `contentToCanvas` and adjusts
 *   normalized `card.transform.offsetX/Y` so the focal point zooms smoothly toward canvas center.
 * - `scroll` crops tall screenshots in `prepare()` to `viewportAspect(scene)` and pans
 *   `crop.y` vertically, retaining only canvas-anchored annotations that do not travel with the scroll.
 *
 * Primary exports:
 * {@link registerMotionPreset}, {@link getMotionPreset}, {@link listMotionPresets},
 * {@link driftFill}, {@link scrollViewport}.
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

/**
 * Register or replace a {@link MotionPreset} in the global preset registry by `preset.id`.
 *
 * @param preset Complete motion preset definition.
 */
export function registerMotionPreset(preset: MotionPreset): void {
  REGISTRY.set(preset.id, preset);
}

/**
 * Retrieve a registered {@link MotionPreset} by ID.
 *
 * @param id Preset identifier (e.g. `"reveal"`, `"focus"`, `"sweep"`).
 * @returns Registered preset or `undefined` if not found.
 */
export function getMotionPreset(id: string): MotionPreset | undefined {
  return REGISTRY.get(id);
}

/**
 * List all currently registered {@link MotionPreset} definitions in insertion order.
 *
 * @returns Array of registered motion presets.
 */
export function listMotionPresets(): MotionPreset[] {
  return [...REGISTRY.values()];
}

function withCard(scene: Scene, patch: (c: Scene["card"]) => Partial<Scene["card"]>): Scene {
  return { ...scene, card: { ...scene.card, ...patch(scene.card) } };
}

/**
 * Perturb a {@link BackgroundFill} smoothly as a periodic function of `phase in [0, 1)`.
 * Resolves `"auto"` fills against `ctx.palette` before animating angles, centers, or mesh points.
 *
 * @param fill Source scene background fill.
 * @param phase Normalized cyclic phase in `[0, 1)`.
 * @param amount Motion amplitude multiplier (`>= 0`).
 * @param ctx Motion context supplying extracted image palette when `fill.kind === "auto"`.
 * @returns Animated {@link BackgroundFill} (or `fill` unchanged for solid/image/none fills).
 */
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
          // Spread orbital phases by golden angle (~2.4 rad) and alternate direction per control point.
          const phi = i * 2.39996;
          const dir = i % 2 ? 1 : -1;
          const r = 0.085 * amount;
          const a = TAU * phase * dir + phi;
          return {
            ...p,
            // Subtract `(cos(phi), sin(phi))` so displacement equals zero cleanly at `phase = 0`.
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

/**
 * Compute the normalized vertical viewport height fraction (`0..1`) visible at once
 * during a `"scroll"` preset, derived from the active frame aspect ratio and screenshot size.
 *
 * @param scene Scene whose image dimensions and device frame determine scroll window aspect.
 * @param ctx Motion context supplying the `AssetResolver`.
 * @returns Fraction in `(0, 1]`; values near `1` indicate the screenshot is not taller than the viewport.
 */
export function scrollViewport(scene: Scene, ctx: MotionContext): number {
  const size = contentSize(scene, ctx);
  if (!size || scene.content.kind !== "image") return 1;
  const crop = scene.content.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const w = size.width * crop.width;
  const h = size.height * crop.height;
  return Math.min(1, (w * viewportAspect(scene)) / Math.max(1, h));
}

// 1. Hero Landing: rises gently from tilted depth to a flat hero framing.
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

// 2. Slide In 3D: enters horizontally with Y-axis perspective yaw before settling straight.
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

// 3. Focus Zoom: scales around focal point `fp` while gliding `fp` toward canvas center.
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
    // Solve new card center `nc` so scaling by `z` around `C` places `fp` exactly at `target`.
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

// 4. Tall Scroll: crops tall screenshots to a viewport slice and scrubs `crop.y` top-to-bottom.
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
      // Drop content-pinned annotations when sliding crop window so callouts don't float out of alignment.
      annotations: scene.annotations.filter((a) => a.anchor === "canvas"),
    };
  },
  apply(scene, f, _ctx, original) {
    const c = scene.content;
    const oc = original.content;
    // Fallback to gentle pan-and-zoom when content is already compact or non-image (code/post).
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

// 5. 3D Orbit: continuous periodic yaw/pitch sweep returning smoothly to origin at cycle end.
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

// 6. 3D Float: gentle vertical levitation, subtle roll harmonic, shadow breathing, and backdrop drift.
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

// 7. Backdrop Drift: leaves card geometry frozen while animating gradient backdrop smoothly.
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

// 8. Draw On: card remains still while `evaluateScene` staggers `reveal` across annotations.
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

// 9. Flip & Settle: dramatic Y-axis flip with bounce overshoot at settlement.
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

// 10. Static Card: keeps card motionless while trimmed screen-recording frames play underneath.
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
