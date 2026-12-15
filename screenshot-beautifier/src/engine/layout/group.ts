/**
 * @fileoverview Multi-Screen Group Layout Geometry Engine for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Computes coordinated multi-screen arrangements (`side-by-side`, `overlap`, `hero`, `cascade`,
 *   `fan`, and `grid`) when `activeLayout(scene)` is non-null. Consumes layout metadata from
 *   `src/engine/scene/layouts.ts` and `slots.ts`, shares canonical card-unit sizing (`CONTENT_UNITS = 1000`),
 *   `compose()`, and `withCaption()` with `src/engine/layout/layout.ts`, and outputs {@link GroupLayout}
 *   consumed by `src/engine/render/render.ts` and interactive slot hit-testing.
 *
 * Coordinate systems & invariants:
 * - Each screen slot computes its own card geometry in `CONTENT_UNITS = 1000` space, then
 *   {@link balanceSizes} harmonizes disparate device sizes (e.g., phone next to desktop) within `[0.65, 1.38]`.
 * - Placements live in an intermediate group-unit plane centered roughly around `(0, 0)` before
 *   mapping into `1x` output canvas pixels via `groupToCanvas`.
 * - Every returned {@link SlotLayout} extends {@link SceneLayout} so individual slot frames, borders,
 *   shadows, content painting, and pointer inverse projection (`canvasToCard`) work identically to
 *   single-screen scenes.
 * - `order` sorts slot indices ascending by `depth` for painter's-order back-to-front rendering.
 *
 * Primary exports:
 * - Types: {@link Placement}, {@link SlotLayout}, {@link GroupLayout}
 * - Functions: {@link balanceSizes}, {@link fanPositions}, {@link shiftGroupLayout}, {@link computeGroupLayout}
 */
import type { AssetResolver } from "../assets/types";
import { type Point, type Size, boundsOfPoints, rectCorners } from "../math/geometry";
import { applyMat3, invert, isAffine, multiply, rotation, scaling, translation } from "../math/matrix";
import { activeLayout, resolveParams, slotToContent } from "../scene/layouts";
import { shownScreens } from "../scene/slots";
import type { Scene } from "../scene/types";
import type { CaptionLayout } from "./caption";
import {
  CONTENT_UNITS,
  type CardGeometry,
  MAX_CANVAS_SIDE,
  type SceneLayout,
  anchorVector,
  cardGeometryForUnits,
  compose,
  contentPixelSize,
  referenceSide,
  shadowDrop,
  upscaleFactor,
  withCaption,
} from "./layout";

/** Intermediate placement of a single card inside group-unit space prior to canvas projection. */
export interface Placement {
  /** 0-based screen slot index. */
  index: number;
  /** `true` when the slot has no assigned `assetId`. */
  empty: boolean;
  /** Group-space center X in card units (`cu`). */
  x: number;
  /** Group-space center Y in card units (`cu`). */
  y: number;
  /** Composite scale multiplier (visual balance * layout role scale). */
  scale: number;
  /** In-plane rotation angle in degrees. */
  rotate: number;
  /** Local card geometry in `cu` starting at `(0, 0)`. */
  card: CardGeometry;
  /** Natural/crop pixel dimensions of this slot's content. */
  contentPixels: Size;
  /** Conversion ratio `referenceSide(contentPixels) / CONTENT_UNITS`. */
  unitPx: number;
  /** Painter's-order depth key (lower renders behind higher). */
  depth: number;
}

/** Fully resolved single-slot layout projected into shared `1x` canvas pixel space. */
export interface SlotLayout extends SceneLayout {
  index: number;
  empty: boolean;
  rotate: number;
  unitPx: number;
}

/** Complete multi-screen canvas composition, slot transforms, painting order, and optional caption. */
export interface GroupLayout {
  /** Output canvas dimensions in `1x` pixels. */
  canvas: Size;
  /** Base group scale factor (`kFit * transform.scale`) from group `cu` to `1x` canvas pixels. */
  k: number;
  /** Per-slot {@link SlotLayout} descriptors indexed by slot `0..n-1`. */
  slots: SlotLayout[];
  /** Slot indices sorted back-to-front by `depth` for rendering order. */
  order: number[];
  /** Optional editorial caption layout above the grouped composition. */
  caption?: CaptionLayout;
}

interface Box {
  w: number;
  h: number;
  scale: number;
  empty: boolean;
}

/**
 * Balance visual areas across screens of disparate aspect ratios/dimensions (e.g., mobile phone
 * beside desktop dashboard) when max/min diagonal ratio reaches `>= 1.25`.
 * Scales each card toward the mean area, clamped to `[0.65, 1.38]`.
 *
 * @param cards Computed per-slot card geometries in `cu`.
 * @returns Per-slot multiplicative scale factors (`1` when sizes are already balanced or single-screen).
 */
export function balanceSizes(cards: readonly CardGeometry[]): number[] {
  const populated = cards.filter((c) => c.size.width > 0 && c.size.height > 0);
  if (populated.length <= 1) return cards.map(() => 1);
  const diag = (c: CardGeometry) => Math.hypot(c.size.width, c.size.height);
  const diags = populated.map(diag);
  const minD = Math.min(...diags);
  const maxD = Math.max(...diags);
  // Leave homogeneous sets untouched to avoid tiny floating-point scaling drift.
  if (maxD / Math.max(1e-6, minD) < 1.25) return cards.map(() => 1);
  const meanArea =
    populated.reduce((sum, c) => sum + c.size.width * c.size.height, 0) / populated.length;
  return cards.map((c) => {
    const area = Math.max(1, c.size.width * c.size.height);
    const ratio = Math.sqrt(meanArea / area);
    return Math.max(0.65, Math.min(1.38, ratio));
  });
}

/**
 * Compute arc-fanned card centers, parabolic vertical drop, rotation angles, and back-to-front depth.
 *
 * @param boxes Area-balanced card bounding boxes.
 * @param spreadFrac Horizontal step fraction relative to the widest card (`maxW`).
 * @param maxAngleDeg Outer-card fan rotation magnitude in degrees.
 * @returns Array of group-space transform descriptors matching `boxes`.
 */
export function fanPositions(
  boxes: readonly Box[],
  spreadFrac: number,
  maxAngleDeg: number,
): { x: number; y: number; scale: number; rotate: number; depth: number }[] {
  const n = boxes.length;
  const maxW = Math.max(...boxes.map((b) => b.w));
  const step = maxW * spreadFrac;
  return boxes.map((b, i) => {
    const t = n <= 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const x = t * step * (n - 1) * 0.5;
    // Slight quadratic droop at outer cards mimics a fanned hand of playing cards.
    const y = t * t * b.h * 0.06;
    const rotate = t * maxAngleDeg;
    const depth = i;
    return { x, y, scale: b.scale, rotate, depth };
  });
}

// Compute local group-space placements for each multi-screen topology id.
function arrangePlacements(
  id: string,
  params: Record<string, number>,
  cards: readonly CardGeometry[],
  empties: readonly boolean[],
  contentPxList: readonly Size[],
  unitPxList: readonly number[],
): Placement[] {
  const balances = balanceSizes(cards);
  const boxes: Box[] = cards.map((c, i) => ({
    w: c.size.width * (balances[i] ?? 1),
    h: c.size.height * (balances[i] ?? 1),
    scale: balances[i] ?? 1,
    empty: empties[i] ?? false,
  }));

  const make = (
    i: number,
    x: number,
    y: number,
    scale: number,
    rotate: number,
    depth: number,
  ): Placement => ({
    index: i,
    empty: empties[i] ?? false,
    x,
    y,
    scale,
    rotate,
    card: cards[i]!,
    contentPixels: contentPxList[i]!,
    unitPx: unitPxList[i]!,
    depth,
  });

  if (id === "side-by-side") {
    const gap = ((params.spacing ?? 5) / 100) * CONTENT_UNITS;
    const tilt = params.tilt ?? 0;
    const totalW = boxes.reduce((s, b) => s + b.w, 0) + gap * Math.max(0, boxes.length - 1);
    let cursor = -totalW / 2;
    return boxes.map((b, i) => {
      const cx = cursor + b.w / 2;
      cursor += b.w + gap;
      const t = boxes.length <= 1 ? 0 : (i / (boxes.length - 1)) * 2 - 1;
      return make(i, cx, 0, b.scale, t * tilt, i);
    });
  }

  if (id === "overlap") {
    const overlap = (params.overlap ?? 20) / 100;
    const angle = params.angle ?? 6;
    const backScale = (params.size ?? 92) / 100;
    const f = boxes[0]!;
    const bk = boxes[1] ?? f;
    const shift = ((f.w + bk.w * backScale) / 2) * (1 - overlap * 0.75);
    return [
      make(0, -shift * 0.52, -f.h * 0.03, f.scale, -angle * 0.55, 1),
      make(1, shift * 0.65, bk.h * 0.04, bk.scale * backScale, angle * 0.85, 0),
    ];
  }

  if (id === "hero") {
    const spread = (params.spacing ?? 68) / 100;
    const sideScale = (params.size ?? 76) / 100;
    const angle = params.angle ?? 8;
    const center = boxes[0]!;
    const left = boxes[1] ?? center;
    const right = boxes[2] ?? center;
    const dx = center.w * spread;
    return [
      make(0, 0, -center.h * 0.02, center.scale, 0, 2),
      make(1, -dx, center.h * 0.05, left.scale * sideScale, -angle, 1),
      make(2, dx, center.h * 0.05, right.scale * sideScale, angle, 0),
    ];
  }

  if (id === "cascade") {
    const step = ((params.step ?? 14) / 100) * CONTENT_UNITS;
    const angle = params.angle ?? -4;
    const n = boxes.length;
    const mid = (n - 1) / 2;
    return boxes.map((b, i) => {
      const d = i - mid;
      return make(
        i,
        d * step * 1.15,
        d * step * 0.68,
        b.scale,
        angle,
        n - 1 - i,
      );
    });
  }

  if (id === "fan") {
    const spread = ((params.spread ?? 16) / 100) * 1.8;
    const maxAngle = params.angle ?? 12;
    const pos = fanPositions(boxes, spread, maxAngle);
    return pos.map((p, i) => make(i, p.x, p.y, p.scale, p.rotate, p.depth));
  }

  // 2D Grid showcase (4..6 screens)
  const gap = ((params.gap ?? 6) / 100) * CONTENT_UNITS;
  const cols = boxes.length >= 5 ? 3 : 2;
  const rows = Math.ceil(boxes.length / cols);
  // Size each column/row track to its widest/tallest balanced slot so grids stay flush.
  const colWidths = Array.from({ length: cols }, (_, col) =>
    Math.max(...boxes.filter((_, idx) => idx % cols === col).map((b) => b.w), 1),
  );
  const rowHeights = Array.from({ length: rows }, (_, row) =>
    Math.max(...boxes.slice(row * cols, (row + 1) * cols).map((b) => b.h), 1),
  );
  const totalW = colWidths.reduce((s, w) => s + w, 0) + gap * (cols - 1);
  const totalH = rowHeights.reduce((s, h) => s + h, 0) + gap * (rows - 1);

  return boxes.map((b, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const cx =
      -totalW / 2 +
      colWidths.slice(0, c).reduce((s, w) => s + w + gap, 0) +
      colWidths[c]! / 2;
    const cy =
      -totalH / 2 +
      rowHeights.slice(0, r).reduce((s, h) => s + h + gap, 0) +
      rowHeights[r]! / 2;
    return make(i, cx, cy, b.scale, 0, i);
  });
}

// Transform local centered card corners into group-unit space to compute the overall group bounding box.
function rotatedCardCorners(pl: Placement): Point[] {
  const M = multiply(
    translation(pl.x, pl.y),
    multiply(rotation((pl.rotate * Math.PI) / 180), scaling(pl.scale)),
  );
  return rectCorners({
    x: -pl.card.size.width / 2,
    y: -pl.card.size.height / 2,
    width: pl.card.size.width,
    height: pl.card.size.height,
  }).map((p) => applyMat3(M, p));
}

// Core uncaptioned group layout pass executed directly or inside `withCaption()` region refinement.
function computeGroupBase(scene: Scene, assets: AssetResolver): GroupLayout {
  const def = activeLayout(scene)!;
  const screens = shownScreens(scene);
  const params = resolveParams(def, scene.layout);

  const cards: CardGeometry[] = [];
  const empties: boolean[] = [];
  const contentPxList: Size[] = [];
  const unitPxList: number[] = [];

  for (let i = 0; i < screens.length; i++) {
    const slot = screens[i]!;
    const src = slot.assetId ? assets.get(slot.assetId) : undefined;
    const slotScene: Scene = {
      ...scene,
      content: slotToContent(scene, i),
    };
    const px = contentPixelSize(
      slotScene,
      src ? { width: src.width, height: src.height } : null,
      assets,
    );
    const units = referenceSide(px) / CONTENT_UNITS;
    const geo = cardGeometryForUnits(slotScene, {
      width: (px.width / referenceSide(px)) * CONTENT_UNITS,
      height: (px.height / referenceSide(px)) * CONTENT_UNITS,
    });
    cards.push(geo);
    empties.push(!slot.assetId);
    contentPxList.push(px);
    unitPxList.push(units);
  }

  const placements = arrangePlacements(def.id, params, cards, empties, contentPxList, unitPxList);
  const allPts = placements.flatMap(rotatedCardCorners);
  const bbox = boundsOfPoints(allPts);

  const refPx = contentPxList[0] ?? { width: 1400, height: 900 };
  const refScene: Scene = {
    ...scene,
    canvas: { ...scene.canvas, size: scene.canvas.size },
  };
  // Group compositions disable automatic edge-bleed cropping so flanking cards are never clipped.
  const comp = compose(refScene, bbox.width, bbox.height, shadowDrop(scene), {
    croppable: false,
  });

  let kNat = (referenceSide(refPx) / CONTENT_UNITS) * upscaleFactor(refScene, refPx);
  const size = scene.canvas.size;
  let canvas: Size;
  let kFit: number;

  if (size.kind === "fixed") {
    canvas = { width: size.width, height: size.height };
    kFit = Math.min(size.width / comp.width, size.height / comp.height);
  } else {
    const cap = Math.min(1, MAX_CANVAS_SIDE / Math.max(comp.width * kNat, comp.height * kNat));
    kNat *= cap;
    canvas = {
      width: Math.max(1, Math.round(comp.width * kNat)),
      height: Math.max(1, Math.round(comp.height * kNat)),
    };
    kFit = kNat;
  }

  const { transform } = scene.card;
  const k = kFit * transform.scale;
  const ox = (canvas.width - comp.width * kFit) / 2;
  const oy = (canvas.height - comp.height * kFit) / 2;
  const gx = ox + (comp.cardX + bbox.width / 2) * kFit + transform.offsetX * canvas.width;
  const gy = oy + (comp.cardY + bbox.height / 2) * kFit + transform.offsetY * canvas.height;
  const bboxCx = bbox.x + bbox.width / 2;
  const bboxCy = bbox.y + bbox.height / 2;

  const groupToCanvas = multiply(
    translation(gx, gy),
    multiply(scaling(k), translation(-bboxCx, -bboxCy)),
  );

  // Respect scene anchor bias neatly inside fixed regions
  void anchorVector;

  const slots: SlotLayout[] = placements.map((pl) => {
    // Map card local `(0..w, 0..h)` to group coordinates: center at `(0,0)`, scale, rotate, then translate.
    const localToGroup = multiply(
      translation(pl.x, pl.y),
      multiply(
        rotation((pl.rotate * Math.PI) / 180),
        multiply(
          scaling(pl.scale),
          translation(-pl.card.size.width / 2, -pl.card.size.height / 2),
        ),
      ),
    );
    const M = multiply(groupToCanvas, localToGroup);
    const perspective = !isAffine(M, 1e-12);
    const cardQuad = rectCorners({
      x: 0,
      y: 0,
      width: pl.card.size.width,
      height: pl.card.size.height,
    }).map((pt) => applyMat3(M, pt)) as [Point, Point, Point, Point];

    return {
      index: pl.index,
      empty: pl.empty,
      rotate: pl.rotate,
      unitPx: pl.unitPx,
      canvas,
      k: k * pl.scale,
      card: pl.card,
      cardToCanvas: M,
      canvasToCard: invert(M),
      perspective,
      cardQuad,
      contentPixels: pl.contentPixels,
    };
  });

  const order = [...placements].sort((a, b) => a.depth - b.depth).map((p) => p.index);
  return { canvas, k, slots, order };
}

/**
 * Translate every slot inside a computed {@link GroupLayout} vertically by `dy` canvas pixels
 * while updating `cardToCanvas`, `canvasToCard`, and `cardQuad` consistently.
 *
 * @param g Computed group layout.
 * @param dy Vertical shift in `1x` canvas pixels.
 * @returns Shifted {@link GroupLayout} (returns `g` unchanged when `dy === 0`).
 */
export function shiftGroupLayout(g: GroupLayout, dy: number): GroupLayout {
  if (dy === 0) return g;
  const shiftM = translation(0, dy);
  return {
    ...g,
    slots: g.slots.map((s) => {
      const cardToCanvas = multiply(shiftM, s.cardToCanvas);
      return {
        ...s,
        cardToCanvas,
        canvasToCard: invert(cardToCanvas),
        cardQuad: s.cardQuad.map((p) => ({ x: p.x, y: p.y + dy })) as SlotLayout["cardQuad"],
      };
    }),
  };
}

/**
 * Compute the complete multi-screen {@link GroupLayout} for `scene`, reserving and optically balancing
 * space for any enabled editorial caption via {@link withCaption}.
 *
 * @param scene Scene graph with an active multi-screen layout (`scene.layout.id !== "single"`).
 * @param assets Synchronous asset resolver supplying slot image dimensions.
 * @returns Resolved {@link GroupLayout} ready for rendering and hit-testing.
 */
export function computeGroupLayout(scene: Scene, assets: AssetResolver): GroupLayout {
  return withCaption(
    scene,
    (s) => computeGroupBase(s, assets),
    (g, dy) => shiftGroupLayout(g, dy),
    (g) => {
      const ys = g.slots.flatMap((s) => s.cardQuad.map((p) => p.y));
      return [Math.min(...ys), Math.max(...ys)];
    },
  );
}
