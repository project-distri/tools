/**
 * @fileoverview Deterministic Scene Renderer & Multi-Screen Group Compositor
 *
 * Top-level entry point of the DistriDash Screenshot Beautifier Canvas 2D rendering
 * pipeline, shared bit-identically across the interactive Stage canvas, the
 * `OffscreenCanvas` thumbnail worker, static PNG/JPEG/WebP exports, and WebCodecs
 * MP4/WebM/GIF motion frame exports.
 *
 * Rendering Pipeline & Coordinate Systems:
 * 1. **Layout & Palette (`layoutScene`, `layoutAny`, `extractScenePalette`)**:
 *    Computes pure scene geometry (`SceneLayout` or `GroupLayout`), mapping card-local
 *    units (`[0, card.size]`) to logical canvas pixels via `cardToCanvas` (`Mat3`) and
 *    scaling to physical output pixels via `D = diag(scale, scale, 1) * cardToCanvas`.
 * 2. **Frame Setup (`beginFrame`)**: Resets transform to identity device pixels, clears
 *    the canvas, paints optional opaque `matte`, and clips outer `canvas.borderRadius`.
 * 3. **Backdrop (`drawBackground`)**: Renders auto/solid/gradient/OKLab-mesh/CSS/image
 *    fills with 64x64 LSB dither, geometric pattern, film grain, texture, and focus vignette.
 * 4. **Caption (`drawCaption`)**: Renders headline/subhead in tone-adaptive ink contrast.
 * 5. **Card Pass (`drawCardPass` / `renderGroup`)**: Back-to-front per-slot rendering:
 *    - Optional floor reflection (`drawReflection`) using a Y-mirrored `Mat3` + gradient mask.
 *    - Optional 1–3 stacked ghost cards behind the active card.
 *    - Soft multi-layer shadows: vector silhouette shadows (`drawShadows`) for vector cards,
 *      or alpha-contour shadows (`drawAlphaShadows`) for photorealistic hardware PNG mockups.
 *    - Either direct affine card draw (`drawCard`) or supersampled inverse-homography 3D
 *      warp (`drawTiltedCard` -> `warpPerspective`) when `layout.perspective` is active.
 * 6. **Foreground Accents (`drawForegroundAccents`)**: Canvas-anchored vector annotations,
 *    optical shadow/light overlays, and corner watermark text.
 * 7. **Cache Maintenance**: Calls `cache.trim()` at frame end so intra-frame surfaces stay alive.
 *
 * Primary exports:
 * - {@link RenderOptions}, {@link RenderResult}, {@link SlotRect}
 * - {@link layoutScene}, {@link layoutAny}, {@link renderScene}, {@link renderToCanvas}
 * - {@link slotRects}, {@link slotAt}, {@link hitCardBounds}
 */
import { themeForLightness, topBandLightness } from "../analysis/tone";
import { type AssetResolver, type EnginePalette, pickImage } from "../assets/types";
import "../code/render";
import "../post/render";
import { drawCaption, fillTone } from "../layout/caption";
import {
  type GroupLayout,
  type SlotLayout,
  computeGroupLayout,
} from "../layout/group";
import { type SceneLayout, type Shape, computeLayout, effectiveCrop, outputSize } from "../layout/layout";
import { type Point, type Rect, boundsOfPoints, coverRect, degToRad, expandRadii, rectCorners } from "../math/geometry";
import { activeLayout, slotToContent } from "../scene/layouts";
import { OVERLAY_ASSET_PREFIX } from "../presets/overlays";
import { extractPalette } from "../palette/extract";
import { drawAnnotation } from "./annotations";
import {
  type Mat3,
  applyMat3,
  isAffine,
  multiply,
  perspectiveMagnification,
  rotation,
  scaling,
  translation,
} from "../math/matrix";
import { type Path, projectPath, roundedRectPath, tracePath } from "../math/path";
import { mixColors, toCss } from "../math/color";
import { stableStringify } from "../math/random";
import { resolveShadowLayers } from "../presets/shadows";
import type { Scene } from "../scene/types";
import { drawBackground } from "./background";
import { RenderCache } from "./cache";
import { drawCard } from "./card";
import { shapePath } from "./draw";
import { type CanvasLike, type Ctx2D, type RenderEnvironment, defaultEnvironment, get2d } from "./env";
import {
  type WarpPyramid,
  buildWarpPyramid,
  warpPyramidBytes,
  warpPerspective,
  warpPerspectiveFromPyramid,
} from "./perspective";
import { affinePath, drawAlphaShadows, drawShadows } from "./shadow";

/**
 * Configuration options passed to {@link renderScene} and {@link renderToCanvas}.
 */
export interface RenderOptions {
  /** Output raster scale relative to logical layout pixels (e.g. `1` stage, `0.25` thumbs, `2..4` HiDPI export). */
  scale?: number;
  /** Custom Canvas/ImageData factory environment (defaults to {@link defaultEnvironment}). */
  env?: RenderEnvironment;
  /** Shared byte-budgeted LRU cache instance (defaults to module-level singleton cache). */
  cache?: RenderCache;
  /** Optional opaque background matte painted before transparent/alpha layers (e.g. `"#ffffff"` for JPEG). */
  matte?: string | null;
  /** Policy for empty slots in multi-screen group layouts (`"skip"` omits them; `"placeholder"` draws dashed drop targets). */
  emptySlots?: "skip" | "placeholder";
  /** Hint that the user is actively dragging a 3D tilt/transform slider; enables cached fast-bilinear draft rendering. */
  interactive?: boolean;
}

/**
 * Output metrics returned after rendering a scene frame.
 */
export interface RenderResult {
  /** Resolved primary card layout used for the render (slot `0` when rendering a multi-screen group). */
  layout: SceneLayout;
  /** Final physical raster width in pixels (`round(canvas.width * scale)`). */
  width: number;
  /** Final physical raster height in pixels (`round(canvas.height * scale)`). */
  height: number;
}

/**
 * Hit-testing and overlay geometry for one card slot in logical canvas coordinates.
 */
export interface SlotRect {
  /** Zero-based slot index (`0` = primary content, `1..n-1` = secondary `scene.slots`). */
  index: number;
  /** Whether the slot currently lacks an image asset. */
  empty: boolean;
  /** Projected 4-corner card quad in logical canvas coordinates. */
  quad: [Point, Point, Point, Point];
  /** Axis-aligned bounding box enclosing `quad`. */
  bounds: Rect;
  /** Projected 4-corner interior content quad in logical canvas coordinates. */
  contentQuad: [Point, Point, Point, Point];
  /** Back-to-front paint order rank (`group.order.indexOf(index)`), used to pick the topmost overlapping slot. */
  depth: number;
}

let sharedCache: RenderCache | null = null;
function defaultCache(): RenderCache {
  sharedCache ??= new RenderCache();
  return sharedCache;
}

/**
 * Computes the single-card {@link SceneLayout} for `scene` using the primary image's
 * natural dimensions when present.
 *
 * @param scene - Scene specification to measure.
 * @param assets - Synchronous asset resolver.
 * @returns Pure `SceneLayout` describing canvas dimensions, `cardToCanvas` homography, and card metrics.
 */
export function layoutScene(scene: Scene, assets: AssetResolver): SceneLayout {
  const natural =
    scene.content.kind === "image" && scene.content.assetId
      ? assets.get(scene.content.assetId) ?? null
      : null;
  return computeLayout(
    scene,
    natural ? { width: natural.width, height: natural.height } : null,
    assets,
  );
}

/**
 * Returns the primary card {@link SceneLayout} for any scene—either the first slot of
 * an active multi-screen group layout or the single-screen `layoutScene`.
 *
 * @param scene - Scene specification.
 * @param assets - Synchronous asset resolver.
 * @returns Primary `SceneLayout`.
 */
export function layoutAny(scene: Scene, assets: AssetResolver): SceneLayout {
  const group = activeLayout(scene) ? computeGroupLayout(scene, assets) : null;
  if (group && group.slots[0]) return group.slots[0];
  return layoutScene(scene, assets);
}

/** Returns the card outer silhouette shapes (border outline when border > 0, otherwise card outline). */
function silhouetteShapes(layout: SceneLayout): Shape[] {
  return layout.card.borderOutline ?? layout.card.outline;
}

/** Expands a squircle/rounded shape outward uniformly by `d` card units (used for shadow `spread`). */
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
 * Resets `ctx` to identity device-pixel coordinates, clears `[0, W) x [0, H)`,
 * and paints an optional solid `matte` under `ctx.save()`.
 */
function beginFrame(ctx: Ctx2D, W: number, H: number, matte: string | null | undefined): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, W, H);
  if (matte) {
    ctx.fillStyle = toCss(matte);
    ctx.fillRect(0, 0, W, H);
  }
}

/**
 * Creates a path transformer applying `M` cleanly via fast 2D affine mapping when `isAffine(M)`
 * holds, or subdividing curves (`16` steps) under projective homography `projectPath` otherwise.
 */
const through =
  (M: Mat3) =>
  (p: Path): Path =>
    isAffine(M, 1e-12)
      ? affinePath(p, { a: M[0], b: M[3], c: M[1], d: M[4], e: M[2], f: M[5] })
      : projectPath(p, M, 16);

/**
 * Renders an axis-aligned supersampled card into a tight offscreen buffer (`flat`) with
 * a `2px` anti-aliasing margin, returning the inverse pixel-to-card-unit matrix `srcToCard`.
 */
function flatCard(
  scene: Scene,
  layout: SceneLayout,
  s: number,
  deps: { env: RenderEnvironment; cache: RenderCache; assets: AssetResolver },
) {
  const { card } = layout;
  // 2px margin prevents rounded corners or frame hairlines from touching offscreen edges.
  const margin = 2;
  const sw = Math.ceil(card.size.width * s + 2 * margin);
  const sh = Math.ceil(card.size.height * s + 2 * margin);
  const flat = deps.env.createCanvas(sw, sh);
  const g = get2d(flat, { willReadFrequently: true });
  g.setTransform(s, 0, 0, s, margin, margin);
  drawCard(g, scene, layout, { ...deps, pixelRatio: s });
  const srcToCard: Mat3 = [1 / s, 0, -margin / s, 0, 1 / s, -margin / s, 0, 0, 1];
  return { flat, g, sw, sh, srcToCard, margin };
}

/**
 * Resolves `card.frame.theme === "auto"` to `"light"` or `"dark"` by analyzing the top
 * band luminance of the active image crop (defaults to `"light"` for non-image scenes).
 */
function resolveAutoFrameTheme(
  scene: Scene,
  assets: AssetResolver,
  env: RenderEnvironment,
  cache: RenderCache,
): Scene {
  if (scene.card.frame.theme !== "auto") return scene;
  const c = scene.content;
  const src = c.kind === "image" && c.assetId ? assets.get(c.assetId) : undefined;
  if (!src || c.kind !== "image") {
    return { ...scene, card: { ...scene.card, frame: { ...scene.card.frame, theme: "light" } } };
  }
  const { crop } = effectiveCrop(c, src, scene.card.frame.id);
  const lightness = topBandLightness(env, cache, src, crop);
  const resolved = themeForLightness(lightness);
  return { ...scene, card: { ...scene.card, frame: { ...scene.card.frame, theme: resolved } } };
}

/** Deterministic cache key for flat supersampled card rasters / premultiplied mip pyramids. */
function buildFlatCardCacheKey(
  scene: Scene,
  layout: SceneLayout,
  s: number,
  assets: AssetResolver,
): string {
  const c = scene.content;
  const contentPart =
    c.kind === "image"
      ? {
          kind: "image",
          asset: c.assetId ? assets.get(c.assetId)?.id ?? c.assetId : null,
          crop: c.crop,
          tall: c.tall,
          cap: c.cap,
          fade: c.fade,
          sampling: c.sampling,
        }
      : c.kind === "code"
        ? {
            kind: "code",
            code: c.code,
            language: c.language,
            theme: c.theme,
            title: c.title,
            lineNumbers: c.lineNumbers,
            fontSize: c.fontSize,
            highlight: c.highlight,
            chrome: c.chrome,
            tokenKey: c.tokens?.key,
          }
        : c;

  const hw = layout.card.hardware;
  const hwReady = hw
    ? [
        assets.get(hw.spec.bodyAssetId)?.images.length ?? 0,
        assets.get(hw.spec.maskAssetId)?.images.length ?? 0,
      ]
    : null;

  return `flatpyr:${stableStringify({
    s,
    size: layout.card.size,
    contentPixels: layout.contentPixels,
    contentPart,
    frame: scene.card.frame,
    hwReady,
    radius: scene.card.radius,
    border: scene.card.border,
    inset: scene.card.inset,
    filters: scene.card.filters,
    anns: scene.annotations.filter((a) => a.anchor === "content" || a.kind === "redact"),
  })}`;
}

/**
 * Renders (or retrieves from `deps.cache`) a supersampled flat card + premultiplied mip pyramid,
 * then warps it through inverse-homography perspective mapping into `[0, W) x [0, H)`.
 *
 * Caching the flat card & pyramid eliminates redundant card redraws and `premultiply` allocations
 * while dragging 3D tilt controls or playing 3D motion animations.
 */
function drawTiltedCard(
  scene: Scene,
  layout: SceneLayout,
  D: Mat3,
  W: number,
  H: number,
  deps: { env: RenderEnvironment; cache: RenderCache; assets: AssetResolver },
  interactive = false,
): { warped: { canvas: CanvasLike; x: number; y: number } | null } {
  const { card } = layout;
  const rawS = perspectiveMagnification(D, card.size.width, card.size.height);
  // Quantize scale during interactive drag so mip pyramids hit cache across continuous tilt changes.
  const sMax = interactive
    ? Math.max(0.5, Math.min(1.25, Math.round(rawS * 4) / 4))
    : Math.round(rawS * 20) / 20;
  const margin = 2;
  const sw = Math.ceil(card.size.width * sMax + 2 * margin);
  const sh = Math.ceil(card.size.height * sMax + 2 * margin);

  const key = buildFlatCardCacheKey(scene, layout, sMax, deps.assets);
  const pyramid = deps.cache.get<WarpPyramid>(key, () => {
    const flat = deps.env.createCanvas(sw, sh);
    const g = get2d(flat, { willReadFrequently: true });
    g.setTransform(sMax, 0, 0, sMax, margin, margin);
    drawCard(g, scene, layout, { ...deps, pixelRatio: sMax });
    const built = buildWarpPyramid(flat, sw, sh);
    return { value: built, bytes: warpPyramidBytes(built) };
  });

  const srcToCard: Mat3 = [1 / sMax, 0, -margin / sMax, 0, 1 / sMax, -margin / sMax, 0, 0, 1];
  const warped = warpPerspectiveFromPyramid(
    deps.env,
    pyramid,
    multiply(D, srcToCard),
    W,
    H,
    interactive,
  );
  return { warped };
}

/**
 * Renders the vertical floor reflection beneath the card: fades the bottom slice of a
 * `flatCard` raster with `destination-in` alpha gradient, mirrors Y across `y = height + gap/2`,
 * and projects through either affine transform or `warpPerspective`.
 */
function drawReflection(
  ctx: Ctx2D,
  scene: Scene,
  layout: SceneLayout,
  D: Mat3,
  W: number,
  H: number,
  spec: { opacity: number; height: number; gap: number },
  deps: { env: RenderEnvironment; cache: RenderCache; assets: AssetResolver },
  interactive = false,
): void {
  const { card } = layout;
  const rawS = Math.min(3, perspectiveMagnification(D, card.size.width, card.size.height));
  const s = interactive ? Math.min(1.25, rawS) : rawS;
  const { flat, g, sw, sh, srcToCard, margin } = flatCard(scene, layout, s, deps);
  const yBottom = margin + card.size.height * s;
  const yTop = yBottom - Math.max(0.05, Math.min(1, spec.height)) * card.size.height * s;
  const grad = g.createLinearGradient(0, yTop, 0, yBottom);
  grad.addColorStop(0, "rgba(0, 0, 0, 0)");
  grad.addColorStop(0.6, `rgba(0, 0, 0, ${spec.opacity * 0.35})`);
  grad.addColorStop(1, `rgba(0, 0, 0, ${spec.opacity})`);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "destination-in";
  g.fillStyle = grad;
  g.fillRect(0, 0, sw, sh);
  g.restore();

  // Reflect card across `y = card.size.height` and offset downward by `spec.gap`.
  const mirror: Mat3 = [1, 0, 0, 0, -1, 2 * card.size.height + spec.gap, 0, 0, 1];
  const M = multiply(D, multiply(mirror, srcToCard));
  if (isAffine(M, 1e-12)) {
    ctx.save();
    ctx.setTransform(M[0], M[3], M[1], M[4], M[2], M[5]);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(flat, 0, 0);
    ctx.restore();
  } else {
    const warped = warpPerspective(deps.env, flat, sw, sh, M, W, H, interactive);
    if (warped) ctx.drawImage(warped.canvas, warped.x, warped.y);
  }
}

/**
 * Executes the complete per-card render sequence (reflection -> stacked ghost plates ->
 * shadows -> card body) for either a standalone scene or one slot of a multi-screen group.
 */
function drawCardPass(
  ctx: Ctx2D,
  scene: Scene,
  layout: SceneLayout,
  scale: number,
  W: number,
  H: number,
  deps: { env: RenderEnvironment; cache: RenderCache; assets: AssetResolver },
  interactive = false,
): void {
  const unit = layout.k * scale;
  const D: Mat3 = multiply([scale, 0, 0, 0, scale, 0, 0, 0, 1], layout.cardToCanvas);
  const affine = !layout.perspective;
  const toDevice = through(D);

  const reflection = scene.card.reflection;
  if (reflection && reflection.opacity > 0) {
    drawReflection(ctx, scene, layout, D, W, H, reflection, deps, interactive);
  }

  const stack = scene.card.stack;
  if (stack && stack.count > 0) {
    const cw = layout.card.size.width;
    const chh = layout.card.size.height;
    const base = stack.color === "auto" ? "#ffffff" : stack.color;
    const ghostLayers = resolveShadowLayers(scene.card.shadow).map((l) => ({
      ...l,
      opacity: l.opacity * 0.7,
    }));
    // Paint ghost cards back-to-front (i = count..1) with cumulative offset, rotation, shrink, and darkening.
    for (let i = Math.min(3, Math.round(stack.count)); i >= 1; i--) {
      const sc = Math.max(0.5, 1 - stack.shrink * i);
      const G = multiply(
        translation(cw / 2 + stack.x * i, chh / 2 + stack.y * i),
        multiply(
          rotation((stack.rotate * i * Math.PI) / 180),
          multiply(scaling(sc), translation(-cw / 2, -chh / 2)),
        ),
      );
      const toGhost = through(multiply(D, G));
      if (ghostLayers.length) {
        drawShadows(ctx, {
          layers: ghostLayers,
          color: scene.card.shadow.color,
          unit,
          canvasWidth: W,
          canvasHeight: H,
          silhouette: (spread) =>
            silhouetteShapes(layout).flatMap((sh) => toGhost(shapePath(growShape(sh, spread)))),
        });
      }
      const ghost = silhouetteShapes(layout).flatMap((sh) => toGhost(shapePath(sh)));
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      tracePath(ctx, ghost);
      ctx.fillStyle = toCss(mixColors(base, "#000000", 0.04 * i));
      ctx.fill();
      ctx.strokeStyle = "rgba(0, 0, 0, 0.07)";
      ctx.lineWidth = Math.max(1, scale);
      ctx.stroke();
      ctx.restore();
    }
  }

  const layers = resolveShadowLayers(scene.card.shadow);
  const activeLayers = interactive ? layers.slice(0, 1) : layers;

  // Photo hardware mockups have irregular PNG alpha contours (corners, islands, bands, laptop bases),
  // so cast soft shadows directly from the rendered alpha mask instead of a rectangular box path.
  if (layout.card.hardware) {
    const pxRatio = Math.max(0.5, Math.min(3, Math.hypot(D[0], D[3])));
    // Fast path for unrotated axis-aligned hardware cards: avoid perspective warp overhead.
    if (affine && Math.abs(D[1]) < 1e-6 && Math.abs(D[3]) < 1e-6) {
      const { flat, sw, sh, margin } = flatCard(scene, layout, pxRatio, deps);
      const drawX = D[2] - margin;
      const drawY = D[5] - margin;
      if (activeLayers.length) {
        drawAlphaShadows(ctx, {
          env: deps.env,
          source: flat,
          drawX,
          drawY,
          drawW: sw,
          drawH: sh,
          layers: activeLayers,
          color: scene.card.shadow.color,
          unit,
          canvasWidth: W,
          canvasHeight: H,
        });
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(flat, drawX, drawY);
      ctx.restore();
      return;
    }

    const { warped } = drawTiltedCard(scene, layout, D, W, H, deps, interactive);
    if (warped) {
      if (activeLayers.length) {
        drawAlphaShadows(ctx, {
          env: deps.env,
          source: warped.canvas,
          drawX: warped.x,
          drawY: warped.y,
          drawW: warped.canvas.width,
          drawH: warped.canvas.height,
          layers: activeLayers,
          color: scene.card.shadow.color,
          unit,
          canvasWidth: W,
          canvasHeight: H,
        });
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(warped.canvas, warped.x, warped.y);
      ctx.restore();
    }
    return;
  }

  if (activeLayers.length) {
    drawShadows(ctx, {
      layers: activeLayers,
      color: scene.card.shadow.color,
      unit,
      canvasWidth: W,
      canvasHeight: H,
      silhouette: (spread) =>
        silhouetteShapes(layout).flatMap((s) => toDevice(shapePath(growShape(s, spread)))),
    });
  }

  if (affine) {
    ctx.save();
    ctx.setTransform(D[0], D[3], D[1], D[4], D[2], D[5]);
    drawCard(ctx, scene, layout, {
      ...deps,
      pixelRatio: Math.sqrt(Math.abs(D[0] * D[4] - D[1] * D[3])),
      interactive,
    });
    ctx.restore();
  } else {
    const { warped } = drawTiltedCard(scene, layout, D, W, H, deps, interactive);
    if (warped) ctx.drawImage(warped.canvas, warped.x, warped.y);
  }
}

/**
 * Returns the primary asset's pre-extracted palette or extracts and caches a palette from
 * a `<= 128px` thumbnail of the primary screenshot for `"auto"` backdrop & tone adaptation.
 */
function extractScenePalette(
  scene: Scene,
  assets: AssetResolver,
  env: RenderEnvironment,
  cache: RenderCache,
): EnginePalette | null {
  const c = scene.content;
  const contentSrc = c.kind === "image" && c.assetId ? assets.get(c.assetId) : undefined;
  let activePalette: EnginePalette | null = contentSrc?.palette ?? null;
  if (!activePalette && contentSrc && c.kind === "image") {
    const img = pickImage(contentSrc, 128);
    if (img) {
      activePalette = cache.get(`palette:${contentSrc.id}`, () => {
        const pw = Math.min(128, Math.max(1, img.width));
        const ph = Math.max(1, Math.round((pw * img.height) / Math.max(1, img.width)));
        const pc = env.createCanvas(pw, ph);
        const pg = get2d(pc, { willReadFrequently: true });
        pg.drawImage(img.image, 0, 0, pw, ph);
        const data = pg.getImageData(0, 0, pw, ph).data;
        const pal = extractPalette({ data, width: pw, height: ph });
        return { value: pal, bytes: 1024 };
      });
    }
  }
  return activePalette;
}

/**
 * Paints canvas-anchored foreground layers after all cards: canvas-anchored vector
 * annotations, optical light/shadow overlay textures, and optional corner watermark text.
 */
function drawForegroundAccents(
  ctx: Ctx2D,
  scene: Scene,
  _scale: number,
  unit: number,
  W: number,
  H: number,
  assets: AssetResolver,
): void {
  const canvasAnns = scene.annotations.filter((a) => a.anchor === "canvas" && a.kind !== "redact");
  if (canvasAnns.length > 0) {
    const box = { rect: { x: 0, y: 0, width: W, height: H }, unit };
    for (const ann of canvasAnns) {
      drawAnnotation(ctx, ann, box);
    }
  }

  const overlay = scene.background.overlay;
  if (overlay && overlay.opacity > 0) {
    const overlaySrc = assets.get(`${OVERLAY_ASSET_PREFIX}${overlay.id}`);
    const overlayImg = overlaySrc ? pickImage(overlaySrc, Math.max(W, H)) : undefined;
    if (overlayImg && overlaySrc) {
      const dest = coverRect(overlaySrc, { x: 0, y: 0, width: W, height: H });
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, overlay.opacity));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.translate(W / 2, H / 2);
      if (overlay.rotation) ctx.rotate(degToRad(overlay.rotation));
      ctx.scale(overlay.flipX ? -1 : 1, overlay.flipY ? -1 : 1);
      ctx.drawImage(
        overlayImg.image,
        dest.x - W / 2,
        dest.y - H / 2,
        dest.width,
        dest.height,
      );
      ctx.restore();
    }
  }

  const wm = scene.canvas.watermark;
  if (wm?.enabled && wm.text.trim()) {
    ctx.save();
    const pad = Math.max(12, Math.round(W * 0.02));
    const fs = Math.max(11, Math.round(Math.min(W, H) * 0.016));
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.globalAlpha = wm.opacity;
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 4;
    ctx.textAlign = wm.position.includes("left") ? "left" : "right";
    ctx.textBaseline = wm.position.includes("top") ? "top" : "bottom";
    const x = wm.position.includes("left") ? pad : W - pad;
    const y = wm.position.includes("top") ? pad : H - pad;
    ctx.fillText(wm.text, x, y);
    ctx.restore();
  }
}

/**
 * Draws a dashed rounded drop-zone placeholder with a centered `+` icon for empty slots
 * in multi-screen group layouts when `options.emptySlots === "placeholder"`.
 */
function drawEmptySlot(
  ctx: Ctx2D,
  slot: SlotLayout,
  D: Mat3,
  scale: number,
  darkBackdrop: boolean,
): void {
  const { card } = slot;
  const affine = !slot.perspective;
  const toDevice = through(D);
  const outline = card.outline.flatMap((sh) => toDevice(shapePath(sh)));
  const ink = darkBackdrop ? "255, 255, 255" : "24, 24, 27";

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  tracePath(ctx, outline);
  ctx.fillStyle = `rgba(${ink}, ${darkBackdrop ? 0.08 : 0.05})`;
  ctx.fill();
  const dash = Math.max(6, Math.round(12 * slot.k * scale));
  ctx.setLineDash([dash, Math.round(dash * 0.7)]);
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.strokeStyle = `rgba(${ink}, ${darkBackdrop ? 0.35 : 0.24})`;
  ctx.stroke();

  if (affine || true) {
    const mid = applyMat3(D, { x: card.size.width / 2, y: card.size.height / 2 });
    const arm = Math.max(12, Math.min(28, Math.min(card.size.width, card.size.height) * slot.k * scale * 0.07));
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(mid.x - arm, mid.y);
    ctx.lineTo(mid.x + arm, mid.y);
    ctx.moveTo(mid.x, mid.y - arm);
    ctx.lineTo(mid.x, mid.y + arm);
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(2, arm * 0.16);
    ctx.strokeStyle = `rgba(${ink}, ${darkBackdrop ? 0.65 : 0.42})`;
    ctx.stroke();
  }
  ctx.restore();
}

/** Multi-screen group render path sorting slots by `group.order` (back-to-front). */
function renderGroup(
  ctx: Ctx2D,
  sceneInput: Scene,
  assets: AssetResolver,
  options: RenderOptions,
): RenderResult {
  const interactive = Boolean(options.interactive);
  const scale = options.scale ?? 1;
  const env = options.env ?? defaultEnvironment();
  const cache = options.cache ?? defaultCache();
  const group: GroupLayout = computeGroupLayout(sceneInput, assets);
  const W = Math.max(1, Math.round(group.canvas.width * scale));
  const H = Math.max(1, Math.round(group.canvas.height * scale));
  const unit = group.k * scale;
  const deps = { env, cache, assets };

  beginFrame(ctx, W, H, options.matte);

  const outerRadius = (sceneInput.canvas.borderRadius ?? 0) * scale;
  if (outerRadius > 0) {
    ctx.beginPath();
    tracePath(ctx, roundedRectPath({ x: 0, y: 0, width: W, height: H }, outerRadius, 0.6));
    ctx.clip();
  }

  const primary = group.slots[0];
  const pts = primary ? primary.cardQuad : [{ x: W / 2 / scale, y: H / 2 / scale }];
  const focus: Point = {
    x: (pts.reduce((s, p) => s + p.x, 0) / pts.length) * scale,
    y: (pts.reduce((s, p) => s + p.y, 0) / pts.length) * scale,
  };
  const activePalette = extractScenePalette(sceneInput, assets, env, cache);

  drawBackground(
    ctx,
    sceneInput.background.fill,
    sceneInput.background.grain,
    W,
    H,
    { env, cache, assets, unit, scale, palette: activePalette, interactive },
    {
      blur: sceneInput.background.blur,
      texture: sceneInput.background.texture,
      vignette: sceneInput.background.vignette,
      pattern: sceneInput.background.pattern,
      focus,
      span: sceneInput.background.span,
    },
  );

  const tone = fillTone(sceneInput.background.fill, activePalette, assets);
  if (group.caption && sceneInput.caption) {
    drawCaption(ctx, sceneInput.caption, group.caption, scale, W / scale, tone);
  }

  for (const idx of group.order) {
    const slot = group.slots.find((s) => s.index === idx);
    if (!slot) continue;
    const slotRaw: Scene = {
      ...sceneInput,
      content: slotToContent(sceneInput, idx),
    };
    const slotResolved = resolveAutoFrameTheme(slotRaw, assets, env, cache);
    if (slot.empty) {
      if (options.emptySlots === "placeholder") {
        const D: Mat3 = multiply([scale, 0, 0, 0, scale, 0, 0, 0, 1], slot.cardToCanvas);
        drawEmptySlot(ctx, slot, D, scale, tone === "dark");
      }
      continue;
    }
    drawCardPass(ctx, slotResolved, slot, scale, W, H, deps, interactive);
  }

  drawForegroundAccents(ctx, sceneInput, scale, unit, W, H, assets);

  ctx.restore();
  // Trim cache only after all slots and foreground passes finish so intra-frame surfaces stay resident.
  cache.trim();
  return {
    layout: group.slots[0] ?? layoutScene(sceneInput, assets),
    width: W,
    height: H,
  };
}

/**
 * Deterministically renders `sceneInput` (single-screen or multi-screen group) into `ctx`
 * at physical resolution `round(canvas * scale)`.
 *
 * Restores `ctx` state back to its pre-call stack depth and calls `cache.trim()` before returning.
 *
 * @param ctx - Destination Canvas 2D context (`HTMLCanvasElement` or `OffscreenCanvas`).
 * @param sceneInput - Complete scene state to render.
 * @param assets - Synchronous asset resolver containing loaded images/video frames/hardware assets.
 * @param options - Optional scale, render environment, cache, matte fill, and empty-slot behavior.
 * @returns Rendered layout and exact physical canvas dimensions `{ layout, width, height }`.
 */
export function renderScene(
  ctx: Ctx2D,
  sceneInput: Scene,
  assets: AssetResolver,
  options: RenderOptions = {},
): RenderResult {
  if (activeLayout(sceneInput)) {
    return renderGroup(ctx, sceneInput, assets, options);
  }
  const interactive = Boolean(options.interactive);
  const scale = options.scale ?? 1;
  const env = options.env ?? defaultEnvironment();
  const cache = options.cache ?? defaultCache();
  const scene = resolveAutoFrameTheme(sceneInput, assets, env, cache);
  const layout = layoutScene(scene, assets);
  const { width: W, height: H } = outputSize(layout, scale);
  const unit = layout.k * scale;
  const deps = { env, cache, assets };

  beginFrame(ctx, W, H, options.matte);

  const outerRadius = (scene.canvas.borderRadius ?? 0) * scale;
  if (outerRadius > 0) {
    ctx.beginPath();
    tracePath(ctx, roundedRectPath({ x: 0, y: 0, width: W, height: H }, outerRadius, 0.6));
    ctx.clip();
  }

  const quad = layout.cardQuad;
  const focus: Point = {
    x: ((quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4) * scale,
    y: ((quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4) * scale,
  };
  const activePalette = extractScenePalette(scene, assets, env, cache);

  drawBackground(
    ctx,
    scene.background.fill,
    scene.background.grain,
    W,
    H,
    { env, cache, assets, unit, scale, palette: activePalette, interactive },
    {
      blur: scene.background.blur,
      texture: scene.background.texture,
      vignette: scene.background.vignette,
      pattern: scene.background.pattern,
      focus,
      span: scene.background.span,
    },
  );

  if (layout.caption && scene.caption) {
    const tone = fillTone(scene.background.fill, activePalette, assets);
    drawCaption(ctx, scene.caption, layout.caption, scale, W / scale, tone);
  }

  drawCardPass(ctx, scene, layout, scale, W, H, deps, interactive);
  drawForegroundAccents(ctx, scene, scale, unit, W, H, assets);

  ctx.restore();
  cache.trim();
  return { layout, width: W, height: H };
}

/**
 * Allocates a fresh offscreen or DOM canvas matching `outputSize(layout, scale)` and
 * executes {@link renderScene} into it. Convenience entry point for thumbnail workers and exports.
 *
 * @param scene - Complete scene specification.
 * @param assets - Synchronous asset resolver.
 * @param options - Optional scale, environment, cache, matte, and empty-slot options.
 * @returns Render result augmented with the allocated `canvas` surface.
 */
export function renderToCanvas(
  scene: Scene,
  assets: AssetResolver,
  options: RenderOptions = {},
): RenderResult & { canvas: CanvasLike } {
  const env = options.env ?? defaultEnvironment();
  const layout = layoutAny(scene, assets);
  const size = outputSize(layout, options.scale ?? 1);
  const canvas = env.createCanvas(size.width, size.height);
  const ctx = get2d(canvas);
  const result = renderScene(ctx, scene, assets, { ...options, env });
  return { ...result, canvas };
}

/** Point-in-convex-quad hit test checking consistent edge cross-product winding sign. */
function insideQuad(q: readonly Point[], x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % q.length]!;
    const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (Math.abs(cross) < 1e-9) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/**
 * Returns projected quads, axis-aligned bounding boxes, and z-order depths for every
 * slot in `scene` in logical canvas coordinates (used for stage selection and drop overlays).
 *
 * @param scene - Scene specification.
 * @param assets - Synchronous asset resolver.
 * @returns Array of {@link SlotRect} descriptors ordered by slot index `0..n-1`.
 */
export function slotRects(scene: Scene, assets: AssetResolver): SlotRect[] {
  const group = activeLayout(scene) ? computeGroupLayout(scene, assets) : null;
  const list: { index: number; empty: boolean; layout: SceneLayout }[] = group
    ? group.slots.map((s) => ({ index: s.index, empty: s.empty, layout: s }))
    : [
        {
          index: 0,
          empty: scene.content.kind === "image" && !scene.content.assetId,
          layout: layoutScene(scene, assets),
        },
      ];
  return list.map(({ index, empty, layout }) => {
    const c = layout.card.content;
    return {
      index,
      empty,
      quad: layout.cardQuad,
      bounds: boundsOfPoints(layout.cardQuad),
      contentQuad: rectCorners(c).map((p) =>
        applyMat3(layout.cardToCanvas, p),
      ) as SlotRect["quad"],
      depth: group ? group.order.indexOf(index) : 0,
    };
  });
}

/**
 * Hit-tests logical canvas coordinates `(x, y)` against all slot quads and returns the
 * slot index of the topmost matching card (highest `depth`), or `null` if no slot contains `(x, y)`.
 *
 * @param scene - Scene specification.
 * @param assets - Synchronous asset resolver.
 * @param x - Logical canvas X coordinate.
 * @param y - Logical canvas Y coordinate.
 * @returns Matching slot index (`0..n-1`), or `null` on background miss.
 */
export function slotAt(scene: Scene, assets: AssetResolver, x: number, y: number): number | null {
  const hits = slotRects(scene, assets).filter((r) => insideQuad(r.quad, x, y));
  if (!hits.length) return null;
  // When cards overlap (e.g. "overlap" / "fan" / "cascade" layouts), pick the frontmost slot.
  return hits.reduce((a, b) => (b.depth > a.depth ? b : a)).index;
}

/**
 * Computes the logical canvas bounds `{ width, height }` for a resolved `SceneLayout`.
 *
 * @param layout - Computed scene layout.
 * @returns Canvas `{ width, height }` in logical pixels.
 */
export function hitCardBounds(layout: SceneLayout): { width: number; height: number } {
  const b = boundsOfPoints(
    rectCorners({ x: 0, y: 0, width: layout.canvas.width, height: layout.canvas.height }).map((p) =>
      applyMat3([1, 0, 0, 0, 1, 0, 0, 0, 1], p),
    ),
  );
  return { width: b.width, height: b.height };
}
