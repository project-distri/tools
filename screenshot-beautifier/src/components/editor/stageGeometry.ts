/**
 * @file Stage Anchor Geometry & Magnetic Snap Alignment Math (`stageGeometry.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Pure coordinate transformation and snap-guide engine bridging DOM/CSS screen pixels,
 *   logical `SceneLayout` canvas coordinates, and normalized `[0..1]` annotation anchor
 *   spaces (`"content"` and `"canvas"`).
 *
 * Architectural Pipeline Position:
 *   Consumed by `AnnotationLayer` (selection bounding quads, drag deltas, inline text
 *   editing positioning, arrow Bézier control handles, and magnetic alignment guide lines)
 *   and verified directly in `step5AnnotationsAndRedactions.test.ts`.
 *
 * Coordinate Systems & Invariants:
 *   - **Screen Space**: CSS pixels relative to the stage canvas container (`canvasUnits * zoom`).
 *   - **Content Space (`anchor === "content"`)**: Normalized `[0..1]` coordinates over the
 *     screenshot card content rectangle (`layout.card.content`), projected through the 3D
 *     tilt homography (`contentToCanvas` / `canvasToContent`) and scaled with unit `1`.
 *   - **Canvas Space (`anchor === "canvas"`)**: Normalized `[0..1]` coordinates over the full
 *     output canvas (`layout.canvas.width × layout.canvas.height`), scaled by `layout.k`.
 *   - Text measurement reuses a single lazily created offscreen 2D context (`measureCtx`)
 *     so hit-testing and handle quads stay synchronized with Canvas 2D rendering.
 *
 * Primary Exports:
 *   - `Geo`, `SnapGuide`
 *   - `anchorSize`, `anchorUnit`, `toScreen`, `fromScreen`
 *   - `textBox`, `stepBox`, `loupeBox`, `quad`, `arrowPoints`, `curveFromMid`
 *   - `annotationCenterUV`, `computeSnap`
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

/** Stage coordinate context combining computed `SceneLayout` geometry and viewport `zoom`. */
export interface Geo {
  /** Current solved scene geometry in logical canvas units. */
  layout: SceneLayout;
  /** Viewport zoom multiplier (`effectiveZoom`) mapping canvas units to CSS pixels. */
  zoom: number;
}

/** Active magnetic alignment guide snapped during an annotation drag operation. */
export interface SnapGuide {
  /** Coordinate space (`"content"` or `"canvas"`) in which the guide line lies. */
  anchor: AnnotationAnchor;
  /** Alignment axis (`"x"` for vertical guide line, `"y"` for horizontal guide line). */
  axis: "x" | "y";
  /** Normalized `[0..1]` position along `axis` inside `anchor` space. */
  pos: number;
}

/**
 * Returns the logical width and height (in canvas units) of the given annotation anchor space.
 *
 * @param g - Stage geometry context.
 * @param anchor - Target anchor space (`"content"` or `"canvas"`).
 * @returns `{ w, h }` dimensions in logical canvas units.
 */
export function anchorSize(g: Geo, anchor: AnnotationAnchor): { w: number; h: number } {
  if (anchor === "content") {
    return { w: g.layout.card.content.width, h: g.layout.card.content.height };
  }
  return { w: g.layout.canvas.width, h: g.layout.canvas.height };
}

/**
 * Returns the typography/badge size multiplier for `anchor` space (`1` for content, `layout.k` for canvas).
 */
export function anchorUnit(g: Geo, anchor: AnnotationAnchor): number {
  return anchor === "content" ? 1 : g.layout.k;
}

/**
 * Projects normalized `[0..1]` anchor coordinates `(u, v)` into stage CSS pixel coordinates.
 *
 * When `anchor === "content"`, applies the 3D perspective card homography (`contentToCanvas`)
 * before scaling by `g.zoom`.
 *
 * @param g - Stage geometry context.
 * @param anchor - Annotation anchor space.
 * @param u - Normalized horizontal coordinate `[0..1]`.
 * @param v - Normalized vertical coordinate `[0..1]`.
 * @returns Screen-space CSS pixel coordinates relative to the stage box top-left.
 */
export function toScreen(g: Geo, anchor: AnnotationAnchor, u: number, v: number): Point {
  if (anchor === "content") {
    const p = contentToCanvas(g.layout, u, v);
    return { x: p.x * g.zoom, y: p.y * g.zoom };
  }
  return { x: u * g.layout.canvas.width * g.zoom, y: v * g.layout.canvas.height * g.zoom };
}

/**
 * Unprojects stage CSS pixel coordinates `(x, y)` back into normalized `[0..1]` anchor space.
 *
 * @param g - Stage geometry context.
 * @param anchor - Annotation anchor space.
 * @param x - Horizontal CSS pixel offset from the stage box left edge.
 * @param y - Vertical CSS pixel offset from the stage box top edge.
 * @returns Normalized `(u, v)` coordinates, or `null` if the inverse homography is singular.
 */
export function fromScreen(g: Geo, anchor: AnnotationAnchor, x: number, y: number): Point | null {
  if (anchor === "content") return canvasToContent(g.layout, x / g.zoom, y / g.zoom);
  return { x: x / g.zoom / g.layout.canvas.width, y: y / g.zoom / g.layout.canvas.height };
}

/** Lazily instantiated 2D canvas context cached for text width measurement. */
let measureCtx: CanvasRenderingContext2D | null = null;
/** Returns the cached offscreen measurement context in browser environments (or `null` in SSR). */
function ctx(): CanvasRenderingContext2D | null {
  if (!measureCtx && typeof document !== "undefined") {
    measureCtx = document.createElement("canvas").getContext("2d");
  }
  return measureCtx;
}

/**
 * Computes the anchor-space bounding box and font metrics for a multi-line `TextAnnotation`.
 *
 * Measures at `100px` and scales by `size / 100` to avoid browser minimum-font-size clamping
 * or fractional kerning quantization issues.
 *
 * @param g - Stage geometry context.
 * @param a - Text annotation descriptor.
 * @returns Padded box geometry (`left`, `top`, `width`, `height`), resolved `size`, and split `lines`.
 */
export function textBox(
  g: Geo,
  a: TextAnnotation,
): { left: number; top: number; width: number; height: number; size: number; lines: string[] } {
  const unit = anchorUnit(g, a.anchor);
  const size = a.size * unit;
  const c = ctx();
  const lines = (a.text || " ").split("\n");
  // Fallback width heuristic for headless Node/test runs without a DOM 2D context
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

/**
 * Computes the anchor-space square bounding box for a numbered `StepAnnotation` badge.
 */
export function stepBox(
  g: Geo,
  a: StepAnnotation,
): { left: number; top: number; width: number; height: number } {
  const S = anchorSize(g, a.anchor);
  const d = Math.max(12, a.size * anchorUnit(g, a.anchor));
  return { left: a.x * S.w - d / 2, top: a.y * S.h - d / 2, width: d, height: d };
}

/**
 * Computes the anchor-space square bounding box enclosing a circular `LoupeAnnotation` lens.
 */
export function loupeBox(
  g: Geo,
  a: LoupeAnnotation,
): { left: number; top: number; width: number; height: number } {
  const S = anchorSize(g, a.anchor);
  const r = Math.max(16, a.radius * S.w);
  return { left: a.x * S.w - r, top: a.y * S.h - r, width: r * 2, height: r * 2 };
}

/**
 * Projects an anchor-space axis-aligned rectangle `[TL, TR, BR, BL]` into a 4-point
 * screen-space polygon quad (automatically warped under 3D tilt when `anchor === "content"`).
 */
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

/**
 * Computes anchor-space endpoints, quadratic Bézier control point, curve midpoint (`t = 0.5`),
 * chord length, and perpendicular unit normal for an `ArrowAnnotation`.
 */
export function arrowPoints(g: Geo, a: ArrowAnnotation) {
  const S = anchorSize(g, a.anchor);
  const p1 = { x: a.x1 * S.w, y: a.y1 * S.h };
  const p2 = { x: a.x2 * S.w, y: a.y2 * S.h };
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  // Control point sits along the perpendicular chord bisector scaled by `curve * len * 0.5`
  const bend = a.curve * len * 0.5;
  const ctrl = { x: (p1.x + p2.x) / 2 + nx * bend, y: (p1.y + p2.y) / 2 + ny * bend };
  // Exact quadratic Bézier value at t = 0.5: 0.25*p1 + 0.5*ctrl + 0.25*p2
  const mid = {
    x: 0.25 * p1.x + 0.5 * ctrl.x + 0.25 * p2.x,
    y: 0.25 * p1.y + 0.5 * ctrl.y + 0.25 * p2.y,
  };
  return { p1, p2, ctrl, mid, len, nx, ny, S };
}

/**
 * Inverts a dragged curve midpoint `mid` (`B(0.5)`) back into a clamped signed `curve ∈ [-1, 1]`
 * parameter relative to endpoints `p1` and `p2`.
 */
export function curveFromMid(p1: Point, p2: Point, mid: Point): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  // Recover quadratic Bézier control point from B(0.5) = 0.25*(p1 + p2) + 0.5*ctrl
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
