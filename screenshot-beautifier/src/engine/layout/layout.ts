/**
 * @fileoverview Deterministic Card & Scene Layout Engine for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Pure geometry solver with zero Canvas or DOM dependencies—shared identically by the
 *   interactive Stage viewport, pointer hit-testing ({@link canvasToContent}), multi-screen
 *   group layout (`src/engine/layout/group.ts`), and static/video exporters (`src/engine/render/render.ts`).
 *
 * Coordinate systems & invariants:
 * - Card Units (`cu`): {@link referenceSide} maps `min(long, 1.8 * short)` of natural content pixels
 *   to {@link CONTENT_UNITS} (`1000`), ensuring borders, radii, frames, and shadows stay visually
 *   consistent across screenshots of varying resolutions and tall captures.
 * - Card Local Space: origin `(0, 0)` is always shifted to the top-left of the bounding silhouette
 *   (frame + border ring), so `card.size` covers all non-shadow card geometry.
 * - Output Canvas Space: `1x` pixel dimensions capped at {@link MAX_CANVAS_SIDE} (`16384px`).
 * - Axis-aligned 2D affine cards snap `card.content.x / y` onto integer canvas pixels so screenshots
 *   avoid subpixel interpolation blur during 1:1 renders.
 *
 * Primary exports:
 * - Constants: {@link CONTENT_UNITS}, {@link REFERENCE_ASPECT_CAP}, {@link MAX_CANVAS_SIDE}, {@link TALL_THRESHOLD}
 * - Types: {@link CardGeometry}, {@link SceneLayout}, {@link Composition}, {@link CaptionedLayout}
 * - Functions: {@link referenceSide}, {@link contentUnits}, {@link tallCap}, {@link effectiveCrop},
 *   {@link contentFade}, {@link computeCardGeometry}, {@link cardGeometryForUnits}, {@link contentPixelSize},
 *   {@link anchorVector}, {@link shadowDrop}, {@link upscaleFactor}, {@link compose}, {@link withCaption},
 *   {@link shiftSceneLayout}, {@link computeLayout}, {@link outputSize}, {@link contentToCanvas}, {@link canvasToContent}
 */
import { type HardwareCardMetrics, hardwareMetrics, resolveHardwareFrame } from "../frames/hardware";
import { resolveFrame } from "../frames/registry";
import type { FrameGeometry, Shape } from "../frames/types";
import {
  type Point,
  type Radii,
  type Rect,
  type Size,
  boundsOfPoints,
  expandRadii,
  rectCorners,
  unionRect,
} from "../math/geometry";
import {
  type Mat3,
  applyMat3,
  invert,
  isAffine,
  multiply,
  scaling,
  tiltHomography,
  translation,
} from "../math/matrix";
import { resolveShadowLayers } from "../presets/shadows";
import type { AssetResolver } from "../assets/types";
import { getContentRenderer } from "../render/content";
import type { CanvasAnchor, CropRect, ImageContent, Scene } from "../scene/types";
import { type CaptionLayout, captionActive, captionLayout } from "./caption";

/** Canonical card-unit normalization constant assigned to {@link referenceSide}. */
export const CONTENT_UNITS = 1000;
/** Maximum aspect multiplier (`1.8`) preventing ultra-tall captures from shrinking UI chrome/radii. */
export const REFERENCE_ASPECT_CAP = 1.8;
/** Hard safety ceiling on either dimension of auto-sized output canvases (`16384px`). */
export const MAX_CANVAS_SIDE = 16384;
/** Height-to-width ratio above which `"auto"` tall-screenshot capping engages (`3:1`). */
export const TALL_THRESHOLD = 3;

export type { FrameGeometry, Shape };

/** Resolved geometry of the framed card in normalized card units (`cu`), rooted at `(0, 0)`. */
export interface CardGeometry {
  /** Total bounding dimensions of the frame plus outer border ring in `cu`. */
  size: Size;
  /** Resolved inner matte padding (`0` for frames that disallow inset). */
  inset: number;
  /** Vector frame layout metadata and origin offset, or `null` when frameless/hardware. */
  frame: { id: string; origin: Point; geometry: FrameGeometry } | null;
  /** Photo hardware chassis metrics (`hw:*`), or `null` when using vector/no frame. */
  hardware: HardwareCardMetrics | null;
  /** Base silhouette shapes used for shadows and clipping. */
  outline: Shape[];
  /** Expanded outer border ring shapes when `card.border.width > 0`, otherwise `null`. */
  borderOutline: Shape[] | null;
  /** Screen/plate rectangle inside card local `cu`. */
  plate: Rect;
  plateRadii: Radii;
  smoothing: number;
  /** Inner content rectangle inside card local `cu` (origin for content-anchored annotations). */
  content: Rect;
  contentRadii: Radii;
}

/** Complete single-card scene layout mapping card units (`cu`) onto `1x` canvas pixels. */
export interface SceneLayout {
  /** Output canvas dimensions in `1x` pixels. */
  canvas: Size;
  /** Linear scale factor from card units (`cu`) to `1x` canvas pixels (including `transform.scale`). */
  k: number;
  /** Card silhouette, frame, plate, and content bounds in `cu`. */
  card: CardGeometry;
  /** 3x3 projective or affine transform mapping card local `cu` to `1x` canvas pixels. */
  cardToCanvas: Mat3;
  /** Exact inverse of `cardToCanvas` for pointer hit-testing, or `null` if singular. */
  canvasToCard: Mat3 | null;
  /** `true` when `cardToCanvas` carries non-affine 3D perspective terms. */
  perspective: boolean;
  /** Projected clockwise corners `[tl, tr, br, bl]` of `card.size` in `1x` canvas pixels. */
  cardQuad: [Point, Point, Point, Point];
  /** Natural/cropped pixel dimensions of the content slot. */
  contentPixels: Size;
  /** Editorial caption layout placed above the card when active. */
  caption?: CaptionLayout;
}

/**
 * Compute the reference pixel side mapped to {@link CONTENT_UNITS} (`1000`), clamping ultra-wide
 * or ultra-tall ratios to `REFERENCE_ASPECT_CAP * short` so frames and radii stay proportional.
 *
 * @param px Content pixel dimensions.
 * @returns Reference pixel length (`>= 1e-9`).
 */
export function referenceSide(px: Size): number {
  const long = Math.max(px.width, px.height, 1e-9);
  const short = Math.max(Math.min(px.width, px.height), 1e-9);
  return Math.min(long, REFERENCE_ASPECT_CAP * short);
}

/**
 * Convert content pixel dimensions into canonical card units (`cu`).
 *
 * @param px Content pixel dimensions.
 * @returns Content size in `cu`.
 */
export function contentUnits(px: Size): Size {
  const m = referenceSide(px);
  return {
    width: (px.width / m) * CONTENT_UNITS,
    height: (px.height / m) * CONTENT_UNITS,
  };
}

const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };

/**
 * Determine the maximum tall-screenshot height/width aspect ratio appropriate for `frameId` and width.
 *
 * @param frameId Active frame identifier (`"phone"`, `"tablet"`, `"laptop"`, `"hw:*"`, etc.).
 * @param widthPx Cropped source pixel width (mobile widths `<= 1290px` allow taller phone aspect `19.5/9`).
 * @returns Maximum aspect ratio `height / width` before top-capping applies.
 */
export function tallCap(frameId: string, widthPx: number): number {
  if (frameId === "phone" || frameId === "hw:iphone-17-pro-front" || frameId === "hw:iphone-15-perspective") {
    return 19.5 / 9;
  }
  if (frameId === "tablet") return 1.4;
  if (frameId === "laptop" || frameId.startsWith("hw:macbook-") || frameId === "hw:iphone-14-pro-landscape") {
    return 0.625;
  }
  return widthPx <= 1290 ? 19.5 / 9 : 0.75;
}

/**
 * Compute the effective normalized crop rectangle after applying tall-screenshot aspect capping
 * when `content.tall !== "full"` and either `tall === "top"` or aspect exceeds {@link TALL_THRESHOLD}.
 *
 * @param content Image content specification.
 * @param assetSize Natural pixel dimensions of the underlying asset, or `null` if unknown.
 * @param frameId Active frame ID used to pick the target aspect cap.
 * @returns Effective normalized {@link CropRect} and whether height was capped.
 */
export function effectiveCrop(
  content: ImageContent,
  assetSize: Size | null,
  frameId: string,
): { crop: CropRect; capped: boolean } {
  const base = content.crop ?? FULL_CROP;
  if (!assetSize || content.tall === "full") return { crop: base, capped: false };
  const w = assetSize.width * base.width;
  const h = assetSize.height * base.height;
  const aspect = h / Math.max(1e-9, w);
  const cap = tallCap(frameId, w);
  const limit = content.tall === "top" || aspect > TALL_THRESHOLD ? cap : Infinity;
  if (aspect <= limit + 1e-9) return { crop: base, capped: false };
  return { crop: { ...base, height: base.height * (limit / aspect) }, capped: true };
}

/**
 * Return the bottom edge fade fraction (`[0..0.5]`) applied when a tall capture was capped.
 *
 * @param content Image content specification.
 * @param capped Whether {@link effectiveCrop} truncated the vertical aspect ratio.
 * @returns Fade height fraction (`0` when not capped).
 */
export function contentFade(content: ImageContent, capped: boolean): number {
  if (!capped) return 0;
  return Math.min(0.5, Math.max(0, content.fade ?? 0.18));
}

function offsetShape(s: Shape, dx: number, dy: number): Shape {
  return { ...s, rect: { ...s.rect, x: s.rect.x + dx, y: s.rect.y + dy } };
}

function growShape(s: Shape, d: number): Shape {
  return {
    rect: {
      x: s.rect.x - d,
      y: s.rect.y - d,
      width: s.rect.width + 2 * d,
      height: s.rect.height + 2 * d,
    },
    radii: expandRadii(s.radii, d),
    smoothing: s.smoothing,
  };
}

/**
 * Compute {@link CardGeometry} from content pixel dimensions by converting to canonical `cu`.
 *
 * @param scene Scene configuration supplying frame, inset, border, and corner styling.
 * @param contentPx Cropped content dimensions in pixels.
 * @returns Card geometry rooted at `(0, 0)` in `cu`.
 */
export function computeCardGeometry(scene: Scene, contentPx: Size): CardGeometry {
  return cardGeometryForUnits(scene, contentUnits(contentPx));
}

/**
 * Build {@link CardGeometry} directly from content dimensions already expressed in card units (`cu`).
 * Resolves photo hardware mockups (`hw:*`), vector frames (`macos`, `browser`, `phone`, ...),
 * frameless cards, optional inset mattes, and outer border rings, normalizing origin to `(0, 0)`.
 *
 * @param scene Scene configuration.
 * @param c Content dimensions in card units (`cu`).
 * @returns Normalized {@link CardGeometry}.
 */
export function cardGeometryForUnits(scene: Scene, c: Size): CardGeometry {
  const { card } = scene;
  const hw = resolveHardwareFrame(card.frame.id);
  if (hw) {
    const hwm = hardwareMetrics(hw);
    const fullRect: Rect = { x: 0, y: 0, width: hwm.size.width, height: hwm.size.height };
    const zeroRadii: Radii = [0, 0, 0, 0];
    return {
      size: hwm.size,
      inset: 0,
      frame: null,
      hardware: hwm,
      outline: [{ rect: fullRect, radii: hwm.outlineRadii, smoothing: 0 }],
      borderOutline: null,
      plate: hwm.screen,
      plateRadii: zeroRadii,
      smoothing: 0,
      content: hwm.screen,
      contentRadii: zeroRadii,
    };
  }

  const resolved = resolveFrame(card.frame.id);
  // Device frames have no inset plate: the screen is the content.
  const inset = resolved && !resolved.kind.supportsInset ? 0 : card.inset.width;
  const plate: Size = { width: c.width + 2 * inset, height: c.height + 2 * inset };

  let outline: Shape[];
  let plateRect: Rect;
  let plateRadii: Radii;
  let smoothing = card.smoothing;
  let frameBounds: Rect;
  let frame: CardGeometry["frame"] = null;

  if (resolved) {
    const geo = resolved.kind.layout(resolved.spec, {
      plate,
      content: c,
      radius: card.radius,
      smoothing: card.smoothing,
      orientation: card.frame.orientation,
    });
    outline = geo.outline;
    plateRect = geo.screen;
    plateRadii = geo.screenRadii;
    smoothing = geo.screenSmoothing;
    frameBounds = { x: 0, y: 0, width: geo.size.width, height: geo.size.height };
    frame = { id: card.frame.id, origin: { x: 0, y: 0 }, geometry: geo };
  } else {
    const r = Math.max(0, Math.min(card.radius, plate.width / 2, plate.height / 2));
    plateRect = { x: 0, y: 0, width: plate.width, height: plate.height };
    plateRadii = [r, r, r, r];
    outline = [{ rect: plateRect, radii: plateRadii, smoothing }];
    frameBounds = plateRect;
  }

  const border = card.border.width;
  let borderOutline = border > 0 ? outline.map((s) => growShape(s, border)) : null;
  let bounds = frameBounds;
  if (borderOutline) for (const s of borderOutline) bounds = unionRect(bounds, s.rect);

  // Shift all geometry so the outer silhouette (frame + border) starts cleanly at `(0, 0)`.
  const dx = -bounds.x;
  const dy = -bounds.y;
  outline = outline.map((s) => offsetShape(s, dx, dy));
  borderOutline = borderOutline?.map((s) => offsetShape(s, dx, dy)) ?? null;
  plateRect = { ...plateRect, x: plateRect.x + dx, y: plateRect.y + dy };
  if (frame) frame = { ...frame, origin: { x: dx, y: dy } };

  const geoContent = frame?.geometry.content;
  const content: Rect = geoContent
    ? { ...geoContent, x: geoContent.x + dx, y: geoContent.y + dy }
    : {
        x: plateRect.x + inset,
        y: plateRect.y + inset,
        width: c.width,
        height: c.height,
      };
  const contentRadii =
    geoContent && frame?.geometry.contentRadii
      ? frame.geometry.contentRadii
      : (plateRadii.map((rad) => (rad > 0 ? Math.max(0, rad - inset) : 0)) as unknown as Radii);

  return {
    size: { width: bounds.width, height: bounds.height },
    inset,
    frame,
    hardware: null,
    outline,
    borderOutline,
    plate: plateRect,
    plateRadii,
    smoothing,
    content,
    contentRadii,
  };
}

const EMPTY_ASSETS: AssetResolver = { get: () => undefined };

/**
 * Determine the effective pixel size of `scene.content` after crop/tall-capping (or via custom
 * content renderer `naturalSize` for `code` and `post` scenes).
 *
 * @param scene Scene graph.
 * @param assetSize Natural image asset pixel size, or `null` when unavailable.
 * @param assets Optional asset resolver used by non-image renderers (e.g., post avatars).
 * @returns Effective content dimensions in pixels (`1600×1000` placeholder for empty image slots).
 */
export function contentPixelSize(scene: Scene, assetSize: Size | null, assets?: AssetResolver): Size {
  const content = scene.content;
  if (content.kind !== "image") {
    const renderer = getContentRenderer(content.kind);
    if (renderer) return renderer.naturalSize(content, assets ?? EMPTY_ASSETS, scene.card.frame.id);
    return assetSize ?? { width: 800, height: 500 };
  }
  const base = assetSize ?? { width: 1600, height: 1000 };
  const crop = effectiveCrop(content, assetSize, scene.card.frame.id).crop;
  if (crop === FULL_CROP) return base;
  return {
    width: Math.max(1, base.width * crop.width),
    height: Math.max(1, base.height * crop.height),
  };
}

const ANCHORS: Record<CanvasAnchor, [number, number]> = {
  center: [0, 0],
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  "top-left": [-1, -1],
  "top-right": [1, -1],
  "bottom-left": [-1, 1],
  "bottom-right": [1, 1],
};

/**
 * Map a named {@link CanvasAnchor} into normalized directional coordinates `[-1 | 0 | 1, -1 | 0 | 1]`.
 *
 * @param anchor Optional anchor name (defaults to `"center"`).
 * @returns `[ax, ay]` directional tuple.
 */
export function anchorVector(anchor: CanvasAnchor | undefined): [number, number] {
  return ANCHORS[anchor ?? "center"] ?? [0, 0];
}

/** Resolved canvas dimensions and card placement origin in unscaled composition units (`cu`). */
export interface Composition {
  width: number;
  height: number;
  cardX: number;
  cardY: number;
  bleedX: boolean;
  bleedY: boolean;
}

/**
 * Compute the maximum opacity-weighted vertical shadow drop across all layers of `scene.card.shadow`
 * in card units (`cu`), used to lift centered cards slightly for optical vertical balance.
 *
 * @param scene Scene graph.
 * @returns Maximum weighted downward shadow offset in `cu`.
 */
export function shadowDrop(scene: Scene): number {
  let drop = 0;
  for (const l of resolveShadowLayers(scene.card.shadow)) drop = Math.max(drop, l.y * l.opacity);
  return drop;
}

/**
 * Compute automatic integer crisp-upscale factor (`1..8`) for small screenshots (`< 1000px` long side)
 * on non-fixed canvases unless `canvas.upscale === "off"`.
 *
 * @param scene Scene graph.
 * @param contentPx Cropped content pixel dimensions.
 * @returns Integer magnification multiplier (`1..8`).
 */
export function upscaleFactor(scene: Scene, contentPx: Size): number {
  if (scene.canvas.upscale === "off" || scene.canvas.size.kind === "fixed") return 1;
  if (scene.content.kind !== "image") return 1;
  const long = Math.max(contentPx.width, contentPx.height);
  if (long >= 1000) return 1;
  return Math.min(8, Math.max(1, Math.ceil(1200 / Math.max(1, long))));
}

const AUTO_BAND = 0.22;
const AUTO_GROW_MAX = 1.5;

/**
 * Solve canvas aspect-fitting, edge-bleed anchoring, reflection floor allowance, and optical drop lift
 * around a card bounding box `(bw × bh)` in `cu`.
 *
 * @param scene Scene configuration (`canvas`, `card.reflection`, `content.kind`).
 * @param bw Projected card bounding width in `cu`.
 * @param bh Projected card bounding height in `cu`.
 * @param drop Weighted shadow drop from {@link shadowDrop} (defaults to `0`).
 * @param options Override flags (`croppable: false` prevents auto edge-bleed in multi-screen groups).
 * @returns Canvas composition metrics in `cu`.
 */
export function compose(
  scene: Scene,
  bw: number,
  bh: number,
  drop = 0,
  options: { croppable?: boolean } = {},
): Composition {
  const p = scene.canvas.padding;
  const [ax0, ay0] = ANCHORS[scene.canvas.anchor ?? "center"] ?? [0, 0];
  const bleed = Math.min(0.7, Math.max(0, scene.canvas.bleed ?? 0));
  let ax = ax0;
  let ay = ay0;
  let bleedX = ax !== 0 && bleed > 0;
  let bleedY = ay !== 0 && bleed > 0;
  const refl = scene.card.reflection;
  // Reserve floor space for mirror reflections unless the card bleeds off the top edge.
  const floor =
    refl && refl.opacity > 0 && !(bleedY && ay < 0)
      ? Math.max(0, Math.min(1, refl.height)) * bh * 0.62 + refl.gap
      : 0;
  const dW = bleedX ? bw * (1 - bleed) + p : bw + 2 * p;
  const dH = (bleedY ? bh * (1 - bleed) + p : bh + 2 * p) + floor;
  const size = scene.canvas.size;

  if (size.kind === "auto") {
    return {
      width: dW,
      height: dH,
      cardX: bleedX && ax > 0 ? dW - p - bw : p,
      cardY: bleedY && ay > 0 ? dH - p - bh - floor : p,
      bleedX,
      bleedY,
    };
  }

  const r = size.kind === "fixed" ? size.width / size.height : size.ratioW / size.ratioH;
  let W = Math.max(dW, dH * r);
  let Hc = W / r;
  const fit = scene.canvas.fit ?? "auto";
  const looseX = W - dW > Hc - dH;
  const band = looseX ? (W - dW) / W : (Hc - dH) / Hc;
  const tightBled = looseX ? bleedY : bleedX;

  // When aspect slack exceeds AUTO_BAND (22%) or `fit === "fill"`, tighten canvas bounds (grow card visually),
  // optionally engaging controlled edge bleed on croppable frameless screenshots.
  if (fit === "fill" || (fit === "auto" && band > AUTO_BAND)) {
    const Cl = looseX ? W : Hc;
    const Ct = looseX ? Hc : W;
    const bt = looseX ? bh : bw;
    const looseBled = looseX ? bleedX : bleedY;
    const cap = fit === "fill" ? Infinity : AUTO_GROW_MAX;
    const gLoose = Cl / (looseX ? dW : dH);
    const gTight = tightBled ? Ct / (0.5 * bt + p) : Ct / (bt + p);
    let g = Math.min(gLoose, gTight, cap);
    const bandAfter = (Cl / g - (looseX ? dW : dH)) / (Cl / g);
    const croppable =
      options.croppable ?? (scene.content.kind === "image" && (scene.card.frame.id === "none" || fit === "fill"));
    if (croppable && !tightBled && (fit === "fill" || bandAfter > 0.22 || looseBled)) {
      const minVisible = fit === "fill" ? 0.45 : 0.7;
      const gBleedMin = Ct / (0.9 * bt + p);
      const gVis = Ct / (minVisible * bt + p);
      const gb = Math.min(gLoose, gVis, cap);
      if (gb >= gBleedMin && gb > g) {
        g = gb;
        if (looseX) {
          bleedY = true;
          if (ay === 0) ay = -1;
        } else {
          bleedX = true;
          if (ax === 0) ax = -1;
        }
      }
    }
    if (g > 1.005) {
      W /= g;
      Hc /= g;
    }
  }

  const axis = (C: number, b: number, a: number, bled: boolean, lift: number) => {
    if (bled) {
      const t = bleed > 0 ? 1 - bleed : 0.9;
      return a > 0 ? Math.min(C - p - b, -b * (1 - t)) : Math.max(p, C - b * t);
    }
    const free = C - b - 2 * p;
    if (free <= 0) return (C - b) / 2;
    return p + (free * (a + 1)) / 2 - (a === 0 ? Math.min(free / 2, lift) : 0);
  };
  // Optical lift shifts centered cards slightly upward to counteract bottom shadow weight.
  const lift = 0.02 * Hc + 0.35 * drop;
  return {
    width: W,
    height: Hc,
    cardX: axis(W, bw, ax, bleedX, 0),
    cardY: axis(Hc, bh + floor, ay, bleedY, floor > 0 ? 0 : lift),
    bleedX,
    bleedY,
  };
}

/** Minimal layout shape accepted by {@link withCaption}. */
export interface CaptionedLayout {
  canvas: Size;
  caption?: CaptionLayout;
}

/**
 * Wrap any single-card or multi-screen base layout solver with optional editorial caption placement.
 * - For `"auto"` canvases, expands canvas height by `cap.height` and shifts the card downward.
 * - For `"aspect"` / `"fixed"` canvases, solves the inner layout inside the remaining height `H0 - top`,
 *   then optically centers the caption + card stack together when the card is centered and fits inside.
 *
 * @param scene Scene graph (potentially with `scene.caption`).
 * @param layoutOf Base layout solver evaluated on a caption-stripped scene.
 * @param shift Function translating computed layout geometry vertically by `dy` canvas pixels.
 * @param ySpan Accessor returning `[minY, maxY]` of the card quad(s) for optical recentering.
 * @returns Final layout with optional `caption` attached.
 */
export function withCaption<L extends CaptionedLayout>(
  scene: Scene,
  layoutOf: (s: Scene) => L,
  shift: (layout: L, dy: number) => L,
  ySpan: (layout: L) => [number, number],
): L {
  if (!captionActive(scene)) return layoutOf(scene);
  const { caption: spec, ...rest } = scene;
  const plain: Scene = rest;
  const first0 = layoutOf(plain);
  const W = first0.canvas.width;
  const H0 = first0.canvas.height;
  const cap = captionLayout(spec!, W, H0);
  const top = Math.round(cap.height);

  if (plain.canvas.size.kind === "auto") {
    return {
      ...shift(first0, top),
      canvas: { width: W, height: H0 + top },
      caption: cap,
    };
  }

  const regionH = Math.max(1, H0 - top);
  const region: Scene = {
    ...plain,
    canvas: { ...plain.canvas, size: { kind: "fixed", width: W, height: regionH } },
  };
  const inner = layoutOf(region);
  const [t0, b0] = ySpan(inner);
  const first = cap.blocks[0];
  const last = cap.blocks[cap.blocks.length - 1];
  const centred = (plain.canvas.anchor ?? "center") === "center";
  // When both caption and centered card fit comfortably, redistribute top/bottom whitespace evenly.
  if (centred && first && last && t0 >= 0 && b0 <= regionH) {
    const y0 = first.box.y;
    const tb = last.box.y + last.box.height;
    const mg = Math.min(W, H0) * 0.07;
    const e = (2 * top + t0 + b0 - tb - H0 + y0 - mg) / 2;
    const d = H0 - top - b0 + e - y0;
    if (d > 0 && top - e + b0 <= H0 && top - e + t0 >= tb + d) {
      const dd = Math.round(d);
      const moved: CaptionLayout = {
        ...cap,
        blocks: cap.blocks.map((bl) => ({
          ...bl,
          box: { ...bl.box, y: bl.box.y + dd },
          lines: bl.lines.map((ln) => ({ ...ln, y: ln.y + dd })),
        })),
      };
      return {
        ...shift(inner, top - Math.round(e)),
        canvas: { width: W, height: H0 },
        caption: moved,
      };
    }
  }
  return {
    ...shift(inner, top),
    canvas: { width: W, height: H0 },
    caption: cap,
  };
}

/**
 * Translate a computed {@link SceneLayout} vertically by `dy` (`1x` canvas pixels), updating
 * `cardToCanvas`, `canvasToCard`, and `cardQuad`.
 *
 * @param l Input scene layout.
 * @param dy Vertical shift in `1x` canvas pixels.
 * @returns Shifted {@link SceneLayout} (returns `l` unchanged when `dy === 0`).
 */
export function shiftSceneLayout(l: SceneLayout, dy: number): SceneLayout {
  if (dy === 0) return l;
  const cardToCanvas = multiply(translation(0, dy), l.cardToCanvas);
  return {
    ...l,
    cardToCanvas,
    canvasToCard: invert(cardToCanvas),
    cardQuad: l.cardQuad.map((p) => ({ x: p.x, y: p.y + dy })) as SceneLayout["cardQuad"],
  };
}

/**
 * Solve the complete single-screen {@link SceneLayout} for `scene` given natural `assetSize`.
 *
 * @param scene Scene graph.
 * @param assetSize Natural pixel dimensions of the image asset (or `null` for code/post/empty).
 * @param assets Optional asset resolver used by custom content renderers.
 * @returns Resolved {@link SceneLayout} ready for rendering and hit-testing.
 */
export function computeLayout(
  scene: Scene,
  assetSize: Size | null,
  assets?: AssetResolver,
): SceneLayout {
  return withCaption(
    scene,
    (s) => computeLayoutBase(s, assetSize, assets),
    (l, dy) => shiftSceneLayout(l, dy),
    (l) => {
      const ys = l.cardQuad.map((p) => p.y);
      return [Math.min(...ys), Math.max(...ys)];
    },
  );
}

// Solve uncaptioned single-card layout including 3D tilt homography, canvas sizing, and pixel-grid snapping.
function computeLayoutBase(scene: Scene, assetSize: Size | null, assets?: AssetResolver): SceneLayout {
  const contentPx = contentPixelSize(scene, assetSize, assets);
  const card = computeCardGeometry(scene, contentPx);
  const { tilt, transform } = scene.card;

  const H = tiltHomography(card.size.width, card.size.height, tilt);
  const projected = rectCorners({
    x: 0,
    y: 0,
    width: card.size.width,
    height: card.size.height,
  }).map((p) => applyMat3(H, p));
  const bbox = boundsOfPoints(projected);

  const comp = compose(scene, bbox.width, bbox.height, shadowDrop(scene));
  let kNat = (referenceSide(contentPx) / CONTENT_UNITS) * upscaleFactor(scene, contentPx);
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

  const k = kFit * transform.scale;
  const ox = (canvas.width - comp.width * kFit) / 2;
  const oy = (canvas.height - comp.height * kFit) / 2;
  const cx = ox + (comp.cardX + bbox.width / 2) * kFit + transform.offsetX * canvas.width;
  const cy = oy + (comp.cardY + bbox.height / 2) * kFit + transform.offsetY * canvas.height;
  const bboxCx = bbox.x + bbox.width / 2;
  const bboxCy = bbox.y + bbox.height / 2;

  let cardToCanvas = multiply(
    translation(cx, cy),
    multiply(scaling(k), multiply(translation(-bboxCx, -bboxCy), H)),
  );

  const perspective = !isAffine(cardToCanvas, 1e-12);
  if (!perspective && Math.abs(cardToCanvas[1]) < 1e-9 && Math.abs(cardToCanvas[3]) < 1e-9) {
    // Axis-aligned 2D card: snap `card.content` origin onto integer canvas pixels for razor-sharp UI edges.
    cardToCanvas = [
      cardToCanvas[0],
      0,
      Math.round(cardToCanvas[2] + card.content.x * cardToCanvas[0]) - card.content.x * cardToCanvas[0],
      0,
      cardToCanvas[4],
      Math.round(cardToCanvas[5] + card.content.y * cardToCanvas[4]) - card.content.y * cardToCanvas[4],
      0,
      0,
      1,
    ];
  } else if (!perspective) {
    // Pure in-plane rotation (`rotateZ` only): zero out tiny floating-point projective residuals.
    cardToCanvas = [
      cardToCanvas[0],
      cardToCanvas[1],
      cardToCanvas[2],
      cardToCanvas[3],
      cardToCanvas[4],
      cardToCanvas[5],
      0,
      0,
      1,
    ];
  }

  const quad = rectCorners({ x: 0, y: 0, width: card.size.width, height: card.size.height }).map(
    (p) => applyMat3(cardToCanvas, p),
  ) as [Point, Point, Point, Point];

  return {
    canvas,
    k,
    card,
    cardToCanvas,
    canvasToCard: invert(cardToCanvas),
    perspective,
    cardQuad: quad,
    contentPixels: contentPx,
  };
}

/**
 * Compute integer pixel dimensions of the final rendered surface at multiplier `scale`.
 *
 * @param layout Computed {@link SceneLayout}.
 * @param scale Output resolution multiplier (`1`, `2`, `3`, `4`, or DPR).
 * @returns Clamped integer output dimensions (`>= 1×1`).
 */
export function outputSize(layout: SceneLayout, scale: number): Size {
  return {
    width: Math.max(1, Math.round(layout.canvas.width * scale)),
    height: Math.max(1, Math.round(layout.canvas.height * scale)),
  };
}

/**
 * Map normalized `[0..1]` content coordinates `(u, v)` to `1x` canvas pixel coordinates
 * (accounting for frame insets and 3D perspective tilt).
 *
 * @param layout Computed {@link SceneLayout}.
 * @param u Normalized content X `[0..1]`.
 * @param v Normalized content Y `[0..1]`.
 * @returns Point in `1x` canvas pixels.
 */
export function contentToCanvas(layout: SceneLayout, u: number, v: number): Point {
  const c = layout.card.content;
  return applyMat3(layout.cardToCanvas, { x: c.x + u * c.width, y: c.y + v * c.height });
}

/**
 * Inverse-project a `1x` canvas coordinate `(x, y)` back into normalized `[0..1]` content space
 * for interactive annotation dragging and pointer hit-testing.
 *
 * @param layout Computed {@link SceneLayout}.
 * @param x Canvas X in `1x` pixels.
 * @param y Canvas Y in `1x` pixels.
 * @returns Normalized content point `(u, v)` (may fall outside `[0..1]` if outside the card), or `null` when singular.
 */
export function canvasToContent(layout: SceneLayout, x: number, y: number): Point | null {
  if (!layout.canvasToCard) return null;
  const p = applyMat3(layout.canvasToCard, { x, y });
  const c = layout.card.content;
  return { x: (p.x - c.x) / c.width, y: (p.y - c.y) / c.height };
}
