/**
 * @fileoverview Deterministic Canvas 2D Vector Annotation Renderer
 *
 * Renders non-destructive vector callouts over either card content (`card.ts` step 6,
 * anchored to `card.content` with `unit = 1` in card-local units) or the full backdrop
 * (`render.ts` `drawForegroundAccents`, anchored to `[0, 0, W, H]` with `unit = layout.k * scale`):
 * - `text`: Multi-line typography with optional rounded pill backdrop and soft drop shadow.
 * - `arrow`: Quadratic Bezier curves with `triangle`, `open`, `dot`, or `none` endpoints.
 * - `rect`: `outline`, `fill`, `highlight` (translucent fill + crisp border), and `spotlight`
 *   (`evenodd` dimming cutout clipped to the card boundary when present).
 * - `step`: Numbered circular callout badges with white halo border and drop shadow.
 * - `loupe`: High-resolution circular magnifying glass sampling directly from `loupeSource`
 *   with inner glare gradient and dual rim strokes.
 *
 * Note: `"redact"` annotations are destructively baked into source pixels prior to clipping
 * and 3D tilt inside `src/engine/render/content.ts`, so `drawAnnotation` intentionally skips them.
 *
 * Primary exports:
 * - {@link AnnotationBox}, {@link drawAnnotation}, {@link arrowGeometry}.
 */
import { type AssetSource, pickImage } from "../assets/types";
import { parseColor, toCss } from "../math/color";
import type { Rect } from "../math/geometry";
import { roundedRectPath, tracePath } from "../math/path";
import type {
  Annotation,
  ArrowAnnotation,
  CropRect,
  LoupeAnnotation,
  RectAnnotation,
  StepAnnotation,
  TextAnnotation,
} from "../scene/types";
import { beginPath, clipPath, fillRoundedRect, withState } from "./draw";
import type { Ctx2D } from "./env";
import { fontStack } from "./fonts";

/**
 * Coordinate space and optional high-DPI image source supplied to {@link drawAnnotation}.
 *
 * Normalized annotation coordinates `(x, y)` in `[0, 1]` map onto `box.rect`, while
 * annotation stroke widths, font sizes, and radii scale by `box.unit`.
 */
export interface AnnotationBox {
  /** Target rectangle onto which normalized `[0, 1]` annotation coordinates project. */
  rect: Rect;
  /** Scale factor converting card units into current `ctx` units (`1` inside card space, `layout.k * scale` in canvas space). */
  unit: number;
  /** Optional rounded clip boundary applied by `"spotlight"` rects so the dim scrim stays inside the card corners. */
  clip?: { rect: Rect; radii: readonly [number, number, number, number]; smoothing: number };
  /** High-resolution source raster metadata used by magnifying Zoom Loupes (`kind === "loupe"`). */
  loupeSource?: {
    src: AssetSource;
    crop: CropRect;
    pixelRatio: number;
  };
}

/**
 * Draws a single vector annotation into `box`, respecting progressive motion draw-on
 * opacity (`a.reveal` in `[0, 1]`) and safely leaving `"redact"` annotations as no-ops.
 *
 * @param ctx - Destination Canvas 2D context positioned in the matching `box` space.
 * @param a - Annotation specification (`text | arrow | rect | step | loupe | redact`).
 * @param box - Target coordinate box, unit scale, optional clip, and optional loupe raster source.
 */
export function drawAnnotation(ctx: Ctx2D, a: Annotation, box: AnnotationBox): void {
  const reveal = a.reveal ?? 1;
  if (reveal <= 0.001) return;
  const run = () => {
    switch (a.kind) {
      case "text":
        drawText(ctx, a, box);
        return;
      case "arrow":
        drawArrow(ctx, a, box);
        return;
      case "rect":
        drawRect(ctx, a, box);
        return;
      case "step":
        drawStep(ctx, a, box);
        return;
      case "loupe":
        drawLoupe(ctx, a, box);
        return;
      case "redact":
        return;
    }
  };
  if (reveal < 0.999) {
    withState(ctx, () => {
      ctx.globalAlpha *= Math.max(0, Math.min(1, reveal));
      run();
    });
  } else {
    run();
  }
}

/** Converts normalized `(u, v)` coordinates in `[0, 1]` to `box.rect` coordinates. */
function px(box: AnnotationBox, u: number, v: number) {
  return { x: box.rect.x + u * box.rect.width, y: box.rect.y + v * box.rect.height };
}

/** Renders multi-line text callout with optional elevated squircle pill background. */
function drawText(ctx: Ctx2D, a: TextAnnotation, box: AnnotationBox): void {
  if (!a.text) return;
  const size = a.size * box.unit;
  const p = px(box, a.x, a.y);
  withState(ctx, () => {
    ctx.font = `${a.weight} ${size}px ${fontStack(a.font)}`;
    ctx.textBaseline = "middle";
    const lines = a.text.split("\n");
    const lh = size * 1.22;
    const widths = lines.map((l) => ctx.measureText(l).width);
    const maxW = Math.max(...widths, size * 0.6);
    const totalH = lh * lines.length;
    const top = p.y - totalH / 2;

    if (a.background) {
      const padX = size * 0.48;
      const padY = size * 0.28;
      const left = a.align === "left" ? p.x : a.align === "right" ? p.x - maxW : p.x - maxW / 2;
      const rectH = totalH + padY * 2;
      const r = { x: left - padX, y: top - padY, width: maxW + padX * 2, height: rectH };
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.16)";
      ctx.shadowBlur = size * 0.32;
      ctx.shadowOffsetY = size * 0.12;
      fillRoundedRect(ctx, r, Math.min(rectH / 2, size * 0.55), a.background, 0.6);
      ctx.restore();
    }

    ctx.fillStyle = toCss(a.color);
    ctx.textAlign = a.align;
    lines.forEach((line, i) => ctx.fillText(line, p.x, top + lh * (i + 0.5)));
  });
}

/**
 * Computes resolved quadratic Bezier endpoints, normal-offset control point, tangent
 * direction at the arrowhead tip, stroke width, and arrowhead dimensions in `box` units.
 *
 * Shared by both the Canvas renderer (`drawArrow`) and interactive stage hit-testing/handles.
 *
 * @param a - Arrow annotation descriptor.
 * @param box - Coordinate mapping box.
 * @returns Resolved endpoints `p1`, `p2`, control point `ctrl`, unit tip tangent `dir`, and arrowhead sizing.
 */
export function arrowGeometry(a: ArrowAnnotation, box: AnnotationBox) {
  const p1 = px(box, a.x1, a.y1);
  const p2 = px(box, a.x2, a.y2);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  // Perpendicular unit normal rotates (dx, dy) by +90deg for signed `curve` bending.
  const nx = -dy / len;
  const ny = dx / len;
  const bend = a.curve * len * 0.5;
  const ctrl = { x: (p1.x + p2.x) / 2 + nx * bend, y: (p1.y + p2.y) / 2 + ny * bend };
  // Tangent at Bezier t = 1 points strictly along (p2 - ctrl).
  const tx = p2.x - ctrl.x;
  const ty = p2.y - ctrl.y;
  const tl = Math.hypot(tx, ty) || 1;
  const width = a.width * box.unit;
  const headLen = Math.min(len * 0.6, width * 4.2);
  const headHalf = headLen * 0.62;
  return { p1, p2, ctrl, dir: { x: tx / tl, y: ty / tl }, width, headLen, headHalf, len };
}

/** Draws a curved or straight arrow shaft with `triangle`, `open`, `dot`, or `none` tip. */
function drawArrow(ctx: Ctx2D, a: ArrowAnnotation, box: AnnotationBox): void {
  const g = arrowGeometry(a, box);
  if (g.len < 1e-6) return;
  const { p1, p2, ctrl, dir, width, headLen, headHalf } = g;
  // Pull back shaft end inside solid triangles so round lineCap does not blunt the tip.
  const inset = a.head === "triangle" ? headLen * 0.78 : 0;
  const end = { x: p2.x - dir.x * inset, y: p2.y - dir.y * inset };

  withState(ctx, () => {
    ctx.strokeStyle = toCss(a.color);
    ctx.fillStyle = toCss(a.color);
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.quadraticCurveTo(ctrl.x, ctrl.y, end.x, end.y);
    ctx.stroke();

    if (a.head === "none") return;
    if (a.head === "dot") {
      ctx.beginPath();
      ctx.arc(p2.x, p2.y, width * 1.1, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const base = { x: p2.x - dir.x * headLen, y: p2.y - dir.y * headLen };
    const left = { x: base.x - dir.y * headHalf, y: base.y + dir.x * headHalf };
    const right = { x: base.x + dir.y * headHalf, y: base.y - dir.x * headHalf };
    if (a.head === "triangle") {
      ctx.beginPath();
      ctx.moveTo(p2.x, p2.y);
      ctx.lineTo(left.x, left.y);
      ctx.lineTo(right.x, right.y);
      ctx.closePath();
      ctx.lineWidth = width * 0.5;
      ctx.stroke();
      ctx.fill();
    } else if (a.head === "open") {
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(right.x, right.y);
      ctx.stroke();
    }
  });
}

/** Draws `outline`, `fill`, `highlight`, or `spotlight` rectangle annotations. */
function drawRect(ctx: Ctx2D, a: RectAnnotation, box: AnnotationBox): void {
  const p = px(box, Math.min(a.x, a.x + a.w), Math.min(a.y, a.y + a.h));
  const r: Rect = {
    x: p.x,
    y: p.y,
    width: Math.abs(a.w) * box.rect.width,
    height: Math.abs(a.h) * box.rect.height,
  };
  if (r.width <= 0 || r.height <= 0) return;
  const radius = Math.min(a.radius * box.unit, r.width / 2, r.height / 2);
  const path = roundedRectPath(r, radius, 0.6);

  withState(ctx, () => {
    if (a.style === "spotlight") {
      if (box.clip) {
        clipPath(ctx, roundedRectPath(box.clip.rect, box.clip.radii, box.clip.smoothing));
      }
      const c = parseColor(a.color);
      ctx.beginPath();
      const outer = box.clip?.rect ?? box.rect;
      // Over-expand outer rect by 1px and punch `path` using evenodd fill to dim everything outside `r`.
      ctx.rect(outer.x - 1, outer.y - 1, outer.width + 2, outer.height + 2);
      tracePath(ctx, path);
      const alpha = c.a < 1 ? c.a : 0.52;
      ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
      ctx.fill("evenodd");
      return;
    }
    if (a.style === "highlight") {
      const c = parseColor(a.color);
      beginPath(ctx, path);
      ctx.fillStyle = toCss(c, c.a < 1 ? 1 : 0.24);
      ctx.fill();
      ctx.strokeStyle = toCss(c, 0.9);
      ctx.lineWidth = Math.max(1, a.width * box.unit * 0.65);
      ctx.stroke();
      return;
    }
    if (a.style === "fill") {
      const c = parseColor(a.color);
      beginPath(ctx, path);
      ctx.fillStyle = toCss(c, c.a < 1 ? 1 : 0.32);
      ctx.fill();
      return;
    }
    beginPath(ctx, path);
    ctx.strokeStyle = toCss(a.color);
    ctx.lineWidth = a.width * box.unit;
    ctx.lineJoin = "round";
    ctx.stroke();
  });
}

/** Draws a numbered circular callout badge with soft shadow and crisp white rim. */
function drawStep(ctx: Ctx2D, a: StepAnnotation, box: AnnotationBox): void {
  const p = px(box, a.x, a.y);
  const d = Math.max(12, a.size * box.unit);
  const r = d / 2;
  withState(ctx, () => {
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.24)";
    ctx.shadowBlur = r * 0.55;
    ctx.shadowOffsetY = r * 0.22;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = toCss(a.color);
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.5, d * 0.08);
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();

    ctx.font = `800 ${d * 0.54}px ${fontStack("display")}`;
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Tiny +0.03d baseline nudge centers digits optically inside the badge.
    ctx.fillText(String(a.number), p.x, p.y + d * 0.03);
  });
}

/**
 * Draws a circular magnifying Zoom Loupe centered at `(a.x, a.y)` using `box.loupeSource`
 * so zoomed pixels are sampled at full native image resolution rather than upscaling the card canvas.
 */
function drawLoupe(ctx: Ctx2D, a: LoupeAnnotation, box: AnnotationBox): void {
  const p = px(box, a.x, a.y);
  const r = Math.max(16, a.radius * box.rect.width);
  withState(ctx, () => {
    // Drop shadow behind magnifying glass lens
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.32)";
    ctx.shadowBlur = r * 0.36;
    ctx.shadowOffsetY = r * 0.16;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.restore();

    // Circular magnifier clip
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.clip();

    const lsrc = box.loupeSource;
    if (lsrc) {
      // Pick an image mip level matching zoomed physical pixel demand inside the lens.
      const img = pickImage(lsrc.src, Math.ceil(r * 2 * a.zoom * lsrc.pixelRatio));
      if (img) {
        const { crop } = lsrc;
        const fullW = img.width * crop.width;
        const fullH = img.height * crop.height;
        const viewW = ((2 * r) / Math.max(1, box.rect.width)) * fullW / Math.max(1, a.zoom);
        const viewH = ((2 * r) / Math.max(1, box.rect.height)) * fullH / Math.max(1, a.zoom);
        const cx = (crop.x + a.x * crop.width) * img.width;
        const cy = (crop.y + a.y * crop.height) * img.height;
        // Clamp source window to image edges so edge loupes never sample transparent out-of-bounds areas.
        const sx = Math.max(0, Math.min(img.width - viewW, cx - viewW / 2));
        const sy = Math.max(0, Math.min(img.height - viewH, cy - viewH / 2));
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img.image, sx, sy, viewW, viewH, p.x - r, p.y - r, r * 2, r * 2);
      }
    }

    // Subtle lens inner glare arc
    const glare = ctx.createLinearGradient(p.x - r, p.y - r, p.x + r, p.y + r);
    glare.addColorStop(0, "rgba(255,255,255,0.22)");
    glare.addColorStop(0.45, "rgba(255,255,255,0.0)");
    glare.addColorStop(1, "rgba(0,0,0,0.08)");
    ctx.fillStyle = glare;
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    ctx.restore();

    // Rim stroke
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.strokeStyle = toCss(a.borderColor || "#ffffff");
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(p.x, p.y, r + Math.max(1, r * 0.04), 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(0,0,0,0.18)";
    ctx.stroke();
  });
}
