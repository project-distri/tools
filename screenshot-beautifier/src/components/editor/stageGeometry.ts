/**
 * Screen <-> Scene Anchor Geometry & Magnetic Snap Alignment Math
 * Adapted from ShotCandy `geometry.ts` (MIT License) + magnetic snap alignment guides
 * for crisp positioning across tilted 3D screenshots and full canvases.
 */
import { type SceneLayout, contentToCanvas, canvasToContent } from "../../engine/layout/layout";
import type { Point } from "../../engine/math/geometry";
import { fontStack } from "../../engine/render/fonts";
import type {
  Annotation,
  AnnotationAnchor,
  ArrowAnnotation,
  LoupeAnnotation,
  StepAnnotation,
  TextAnnotation,
} from "../../engine/scene/types";

export interface Geo {
  layout: SceneLayout;
  zoom: number;
}

export interface SnapGuide {
  anchor: AnnotationAnchor;
  axis: "x" | "y";
  pos: number; // Normalized 0..1 inside anchor space
}

export function anchorSize(g: Geo, anchor: AnnotationAnchor): { w: number; h: number } {
  if (anchor === "content") {
    return { w: g.layout.card.content.width, h: g.layout.card.content.height };
  }
  return { w: g.layout.canvas.width, h: g.layout.canvas.height };
}

export function anchorUnit(g: Geo, anchor: AnnotationAnchor): number {
  return anchor === "content" ? 1 : g.layout.k;
}

export function toScreen(g: Geo, anchor: AnnotationAnchor, u: number, v: number): Point {
  if (anchor === "content") {
    const p = contentToCanvas(g.layout, u, v);
    return { x: p.x * g.zoom, y: p.y * g.zoom };
  }
  return { x: u * g.layout.canvas.width * g.zoom, y: v * g.layout.canvas.height * g.zoom };
}

export function fromScreen(g: Geo, anchor: AnnotationAnchor, x: number, y: number): Point | null {
  if (anchor === "content") return canvasToContent(g.layout, x / g.zoom, y / g.zoom);
  return { x: x / g.zoom / g.layout.canvas.width, y: y / g.zoom / g.layout.canvas.height };
}

let measureCtx: CanvasRenderingContext2D | null = null;
function ctx(): CanvasRenderingContext2D | null {
  if (!measureCtx && typeof document !== "undefined") {
    measureCtx = document.createElement("canvas").getContext("2d");
  }
  return measureCtx;
}

export function textBox(
  g: Geo,
  a: TextAnnotation,
): { left: number; top: number; width: number; height: number; size: number; lines: string[] } {
  const unit = anchorUnit(g, a.anchor);
  const size = a.size * unit;
  const c = ctx();
  const lines = (a.text || " ").split("\n");
  let maxW = size * 0.6 * Math.max(...lines.map((l) => l.length), 1);
  if (c) {
    c.font = `${a.weight} 100px ${fontStack(a.font)}`;
    maxW = Math.max(...lines.map((l) => c.measureText(l || " ").width), 60) * (size / 100);
  }
  const lh = size * 1.22;
  const totalH = lh * lines.length;
  const S = anchorSize(g, a.anchor);
  const px = a.x * S.w;
  const py = a.y * S.h;
  const padX = a.background ? size * 0.48 : size * 0.14;
  const padY = a.background ? size * 0.28 : size * 0.08;
  const left = a.align === "left" ? px : a.align === "right" ? px - maxW : px - maxW / 2;
  return {
    left: left - padX,
    top: py - totalH / 2 - padY,
    width: maxW + padX * 2,
    height: totalH + padY * 2,
    size,
    lines,
  };
}

export function stepBox(
  g: Geo,
  a: StepAnnotation,
): { left: number; top: number; width: number; height: number } {
  const S = anchorSize(g, a.anchor);
  const d = Math.max(12, a.size * anchorUnit(g, a.anchor));
  return { left: a.x * S.w - d / 2, top: a.y * S.h - d / 2, width: d, height: d };
}

export function loupeBox(
  g: Geo,
  a: LoupeAnnotation,
): { left: number; top: number; width: number; height: number } {
  const S = anchorSize(g, a.anchor);
  const r = Math.max(16, a.radius * S.w);
  return { left: a.x * S.w - r, top: a.y * S.h - r, width: r * 2, height: r * 2 };
}

export function quad(
  g: Geo,
  anchor: AnnotationAnchor,
  r: { left: number; top: number; width: number; height: number },
): [Point, Point, Point, Point] {
  const S = anchorSize(g, anchor);
  const pts: [number, number][] = [
    [r.left, r.top],
    [r.left + r.width, r.top],
    [r.left + r.width, r.top + r.height],
    [r.left, r.top + r.height],
  ];
  return pts.map(([x, y]) => toScreen(g, anchor, x / S.w, y / S.h)) as [Point, Point, Point, Point];
}

export function arrowPoints(g: Geo, a: ArrowAnnotation) {
  const S = anchorSize(g, a.anchor);
  const p1 = { x: a.x1 * S.w, y: a.y1 * S.h };
  const p2 = { x: a.x2 * S.w, y: a.y2 * S.h };
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const bend = a.curve * len * 0.5;
  const ctrl = { x: (p1.x + p2.x) / 2 + nx * bend, y: (p1.y + p2.y) / 2 + ny * bend };
  const mid = {
    x: 0.25 * p1.x + 0.5 * ctrl.x + 0.25 * p2.x,
    y: 0.25 * p1.y + 0.5 * ctrl.y + 0.25 * p2.y,
  };
  return { p1, p2, ctrl, mid, len, nx, ny, S };
}

export function curveFromMid(p1: Point, p2: Point, mid: Point): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const ctrl = { x: 2 * mid.x - 0.5 * (p1.x + p2.x), y: 2 * mid.y - 0.5 * (p1.y + p2.y) };
  const off = (ctrl.x - (p1.x + p2.x) / 2) * nx + (ctrl.y - (p1.y + p2.y) / 2) * ny;
  return Math.max(-1, Math.min(1, off / (len * 0.5)));
}

/** Normalized center of an annotation for snap alignment against canvas halves & sibling items. */
export function annotationCenterUV(a: Annotation): Point {
  if (a.kind === "arrow") return { x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 };
  if (a.kind === "rect" || a.kind === "redact") return { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  return { x: a.x, y: a.y };
}

/**
 * Compute magnetic snap offset against anchor center (0.5), rule-of-thirds (0.333, 0.667),
 * and sibling annotations sharing the same anchor space.
 */
export function computeSnap(
  movingId: string,
  anchor: AnnotationAnchor,
  rawCenter: Point,
  annotations: readonly Annotation[],
  threshold = 0.015,
): { dx: number; dy: number; guides: SnapGuide[] } {
  const targetsX = [0.5, 1 / 3, 2 / 3];
  const targetsY = [0.5, 1 / 3, 2 / 3];
  for (const other of annotations) {
    if (other.id === movingId || other.anchor !== anchor) continue;
    const c = annotationCenterUV(other);
    targetsX.push(c.x);
    targetsY.push(c.y);
  }

  let bestDx = 0;
  let bestDistX = threshold;
  let snapPosX: number | null = null;
  for (const tx of targetsX) {
    const d = Math.abs(rawCenter.x - tx);
    if (d < bestDistX) {
      bestDistX = d;
      bestDx = tx - rawCenter.x;
      snapPosX = tx;
    }
  }

  let bestDy = 0;
  let bestDistY = threshold;
  let snapPosY: number | null = null;
  for (const ty of targetsY) {
    const d = Math.abs(rawCenter.y - ty);
    if (d < bestDistY) {
      bestDistY = d;
      bestDy = ty - rawCenter.y;
      snapPosY = ty;
    }
  }

  const guides: SnapGuide[] = [];
  if (snapPosX !== null) guides.push({ anchor, axis: "x", pos: snapPosX });
  if (snapPosY !== null) guides.push({ anchor, axis: "y", pos: snapPosY });
  return { dx: bestDx, dy: bestDy, guides };
}
