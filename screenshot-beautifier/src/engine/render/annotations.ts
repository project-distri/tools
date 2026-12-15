/**
 * Canvas 2D Annotation Renderer
 * Draws Text Callouts, Curved/Straight Arrows, Highlight & Spotlight Rects,
 * Numbered Step Badges, and Magnifying Zoom Loupes deterministically.
 * (Privacy Redactions are baked directly onto source content pixels in content.ts.)
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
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

export interface AnnotationBox {
  rect: Rect;
  /** Current units per card unit. */
  unit: number;
  clip?: { rect: Rect; radii: readonly [number, number, number, number]; smoothing: number };
  /** High-resolution source raster metadata used by magnifying Zoom Loupes. */
  loupeSource?: {
    src: AssetSource;
    crop: CropRect;
    pixelRatio: number;
  };
}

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

function px(box: AnnotationBox, u: number, v: number) {
  return { x: box.rect.x + u * box.rect.width, y: box.rect.y + v * box.rect.height };
}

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

export function arrowGeometry(a: ArrowAnnotation, box: AnnotationBox) {
  const p1 = px(box, a.x1, a.y1);
  const p2 = px(box, a.x2, a.y2);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const bend = a.curve * len * 0.5;
  const ctrl = { x: (p1.x + p2.x) / 2 + nx * bend, y: (p1.y + p2.y) / 2 + ny * bend };
  const tx = p2.x - ctrl.x;
  const ty = p2.y - ctrl.y;
  const tl = Math.hypot(tx, ty) || 1;
  const width = a.width * box.unit;
  const headLen = Math.min(len * 0.6, width * 4.2);
  const headHalf = headLen * 0.62;
  return { p1, p2, ctrl, dir: { x: tx / tl, y: ty / tl }, width, headLen, headHalf, len };
}

function drawArrow(ctx: Ctx2D, a: ArrowAnnotation, box: AnnotationBox): void {
  const g = arrowGeometry(a, box);
  if (g.len < 1e-6) return;
  const { p1, p2, ctrl, dir, width, headLen, headHalf } = g;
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
    ctx.fillText(String(a.number), p.x, p.y + d * 0.03);
  });
}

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
      const img = pickImage(lsrc.src, Math.ceil(r * 2 * a.zoom * lsrc.pixelRatio));
      if (img) {
        const { crop } = lsrc;
        const fullW = img.width * crop.width;
        const fullH = img.height * crop.height;
        const viewW = ((2 * r) / Math.max(1, box.rect.width)) * fullW / Math.max(1, a.zoom);
        const viewH = ((2 * r) / Math.max(1, box.rect.height)) * fullH / Math.max(1, a.zoom);
        const cx = (crop.x + a.x * crop.width) * img.width;
        const cy = (crop.y + a.y * crop.height) * img.height;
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
