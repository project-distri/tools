/**
 * @fileoverview Supersampled Content Renderer, Filter Pipeline & Privacy Redaction
 *
 * Manages extensible card-interior content rendering (`ContentRenderer` registry
 * used by `"image"`, `"code"`, and `"post"` content types) and high-quality image
 * rasterization for DistriDash Screenshot Beautifier (`card.ts`).
 *
 * Key Capabilities & Invariants:
 * 1. **2x Progressive Step-Down Downscaling (`stepDown`)**: When downscaling an uncropped
 *    screenshot by more than 2x, halves dimensions iteratively in powers of 2 before the
 *    final `drawImage`, preventing high-frequency UI text moiré and jagged pixel skipping.
 * 2. **8-Filter Composition (`buildFilterString`)**: Maps `ImageFilters` (`brightness`,
 *    `contrast`, `saturate`, `hueRotate`, `grayscale`, `sepia`, `invert`) to Canvas 2D
 *    `ctx.filter` and applies `gaussianBlurRGBA` when `blur > 0.2`.
 * 3. **Irreversible Privacy Redaction (`applyRedactionToContext`)**: Permanently bakes
 *    `solid`, `box`, `mosaic`, `blur` (two-pass Gaussian), and `frosted` masks directly
 *    into an isolated offscreen pixel buffer (`<= 4096px`) *before* card clipping or 3D
 *    perspective warping—ensuring sensitive text cannot survive export or inspection.
 *
 * Primary exports:
 * - {@link stepDown}, {@link applyRedactionToContext}, {@link drawImageContent}
 * - {@link ContentDrawContext}, {@link ContentRenderer}, {@link registerContentRenderer}, {@link getContentRenderer}
 */
import { DARK_TOP_THRESHOLD, topBandLightness } from "../analysis/tone";
import { type AssetResolver, pickImage } from "../assets/types";
import { effectiveCrop } from "../layout/layout";
import type { Point, Radii, Rect, Size } from "../math/geometry";
import { gaussianBlurRGBA, pixelateRGBA } from "../math/blur";
import { parseColor, toCss } from "../math/color";
import { stableStringify } from "../math/random";
import type { ImageContent, ImageFilters, RedactAnnotation, Scene, SceneContent } from "../scene/types";
import { type Ctx2D, type ImageLike, type RenderEnvironment, get2d } from "./env";
import type { RenderCache } from "./cache";

/**
 * Progressively downsamples `img` (`sw x sh`) in 2x halving passes until the current
 * width is within `2x` of target width `tw`, preserving crisp UI typography and lines.
 *
 * @param env - Platform canvas factory.
 * @param img - Source drawable image/canvas.
 * @param sw - Source width in pixels.
 * @param sh - Source height in pixels.
 * @param tw - Target destination width in physical pixels.
 * @returns Intermediate downscaled canvas (or original `img` if no halving pass ran) and its dimensions.
 */
export function stepDown(
  env: RenderEnvironment,
  img: ImageLike,
  sw: number,
  sh: number,
  tw: number,
): { image: ImageLike; width: number; height: number } {
  let cur: ImageLike = img;
  let w = sw;
  let h = sh;
  // Stop once another 2x halve would shrink below `tw` (with tiny epsilon to avoid float edge passes).
  while (w / 2 >= tw * 1.0001 && w > 2) {
    const nw = Math.max(1, Math.round(w / 2));
    const nh = Math.max(1, Math.round(h / 2));
    const c = env.createCanvas(nw, nh);
    const g = get2d(c);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(cur, 0, 0, w, h, 0, 0, nw, nh);
    cur = c;
    w = nw;
    h = nh;
  }
  return { image: cur, width: w, height: h };
}

/** Builds a CSS filter string for `ctx.filter` omitting identity (no-op) filter values. */
function buildFilterString(f: ImageFilters): string {
  const parts: string[] = [];
  if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`);
  if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`);
  if (f.saturate !== 100) parts.push(`saturate(${f.saturate}%)`);
  if (f.hueRotate !== 0) parts.push(`hue-rotate(${f.hueRotate}deg)`);
  if (f.grayscale > 0) parts.push(`grayscale(${f.grayscale}%)`);
  if (f.sepia > 0) parts.push(`sepia(${f.sepia}%)`);
  if (f.invert > 0) parts.push(`invert(${f.invert}%)`);
  return parts.join(" ");
}

/** Converts normalized `[0, 1]` redaction bounds into clamped integer pixel bounds `[x0, x1) x [y0, y1)`. */
function redactionBounds(r: RedactAnnotation, W: number, H: number) {
  const x0 = Math.max(0, Math.floor(Math.min(r.x, r.x + r.w) * W));
  const y0 = Math.max(0, Math.floor(Math.min(r.y, r.y + r.h) * H));
  const x1 = Math.min(W, Math.ceil(Math.max(r.x, r.x + r.w) * W));
  const y1 = Math.min(H, Math.ceil(Math.max(r.y, r.y + r.h) * H));
  return x1 - x0 < 1 || y1 - y0 < 1 ? null : { x0, y0, x1, y1 };
}

/** Returns `true` when pixel center `(px + 0.5, py + 0.5)` falls inside the redaction shape mask. */
function insideShapeMask(
  shape: RedactAnnotation["shape"],
  px: number,
  py: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
): boolean {
  if (shape !== "ellipse") return true;
  const rx = Math.max(0.5, w / 2);
  const ry = Math.max(0.5, h / 2);
  const dx = (px + 0.5 - (x0 + rx)) / rx;
  const dy = (py + 0.5 - (y0 + ry)) / ry;
  return dx * dx + dy * dy <= 1;
}

/**
 * Irreversibly applies any of the 5 privacy redaction modes (`solid`, `box`, `mosaic`,
 * `blur`, `frosted`) onto raster pixels of `g` (`W x H`) BEFORE card clipping or 3D tilt,
 * guaranteeing no underlying sensitive pixels survive export.
 *
 * @param g - 2D context of the isolated content pixel buffer (`W x H`).
 * @param r - Redaction annotation normalized over `[0, 1] x [0, 1]`.
 * @param W - Buffer width in pixels.
 * @param H - Buffer height in pixels.
 * @param unitPx - Conversion factor from card-normalized strength units to pixels.
 * @param fallbackSolidFill - Solid fill color used when `r.mode === "solid"` and `r.color === "auto"`.
 */
export function applyRedactionToContext(
  g: Ctx2D,
  r: RedactAnnotation,
  W: number,
  H: number,
  unitPx: number,
  fallbackSolidFill = "#1c1c1e",
): void {
  const b = redactionBounds(r, W, H);
  if (!b) return;
  const { x0, y0, x1, y1 } = b;
  const bw = x1 - x0;
  const bh = y1 - y0;

  if (r.mode === "solid") {
    const fill = r.color && r.color !== "auto" ? toCss({ ...parseColor(r.color), a: 1 }) : fallbackSolidFill;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = fill;
    if (r.shape === "ellipse") {
      g.beginPath();
      g.ellipse(x0 + bw / 2, y0 + bh / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillRect(x0, y0, bw, bh);
    }
    g.restore();
    return;
  }

  const orig = g.getImageData(x0, y0, bw, bh);

  if (r.mode === "box") {
    // Average block fill (irreversible uniform opaque luminance color sampled from box interior)
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let count = 0;
    const d = orig.data;
    for (let i = 0; i < d.length; i += 4) {
      if ((d[i + 3] ?? 0) < 32) continue;
      sr += d[i] ?? 0;
      sg += d[i + 1] ?? 0;
      sb += d[i + 2] ?? 0;
      count++;
    }
    const mr = count > 0 ? Math.round(sr / count) : 28;
    const mg = count > 0 ? Math.round(sg / count) : 28;
    const mb = count > 0 ? Math.round(sb / count) : 32;
    const out = g.getImageData(x0, y0, bw, bh);
    for (let py = 0; py < bh; py++) {
      for (let px = 0; px < bw; px++) {
        if (!insideShapeMask(r.shape, px, py, 0, 0, bw, bh)) continue;
        const idx = (py * bw + px) * 4;
        out.data[idx] = mr;
        out.data[idx + 1] = mg;
        out.data[idx + 2] = mb;
        out.data[idx + 3] = 255;
      }
    }
    g.putImageData(out, x0, y0);
    return;
  }

  const strengthPx = Math.max(2, r.strength * Math.max(0.5, unitPx));

  if (r.mode === "mosaic") {
    const work = g.getImageData(x0, y0, bw, bh);
    pixelateRGBA(work.data, bw, bh, strengthPx);
    if (r.shape === "ellipse") {
      // Restore original pixels outside the ellipse bounding mask.
      for (let py = 0; py < bh; py++) {
        for (let px = 0; px < bw; px++) {
          if (!insideShapeMask("ellipse", px, py, 0, 0, bw, bh)) {
            const idx = (py * bw + px) * 4;
            work.data[idx] = orig.data[idx] ?? 0;
            work.data[idx + 1] = orig.data[idx + 1] ?? 0;
            work.data[idx + 2] = orig.data[idx + 2] ?? 0;
            work.data[idx + 3] = orig.data[idx + 3] ?? 255;
          }
        }
      }
    }
    g.putImageData(work, x0, y0);
    return;
  }

  // `blur` or `frosted`: sample margin around region so edges do not bleed clamp artifacts
  const pad = Math.ceil(Math.min(48, strengthPx * 2.5));
  const sx0 = Math.max(0, x0 - pad);
  const sy0 = Math.max(0, y0 - pad);
  const sx1 = Math.min(W, x1 + pad);
  const sy1 = Math.min(H, y1 + pad);
  const sw = sx1 - sx0;
  const sh = sy1 - sy0;
  const work = g.getImageData(sx0, sy0, sw, sh);
  gaussianBlurRGBA(work.data, sw, sh, strengthPx);
  // Second pass guarantees dense small UI text cannot be recovered by deconvolution
  gaussianBlurRGBA(work.data, sw, sh, Math.max(1.5, strengthPx * 0.65));

  const out = g.getImageData(x0, y0, bw, bh);
  const ox = x0 - sx0;
  const oy = y0 - sy0;
  const isFrosted = r.mode === "frosted";
  for (let py = 0; py < bh; py++) {
    for (let px = 0; px < bw; px++) {
      if (!insideShapeMask(r.shape, px, py, 0, 0, bw, bh)) continue;
      const si = ((py + oy) * sw + (px + ox)) * 4;
      const di = (py * bw + px) * 4;
      if (isFrosted) {
        // Blend blurred pixels 58% / white 42% for frosted glass privacy veil.
        out.data[di] = Math.round((work.data[si] ?? 0) * 0.58 + 255 * 0.42);
        out.data[di + 1] = Math.round((work.data[si + 1] ?? 0) * 0.58 + 255 * 0.42);
        out.data[di + 2] = Math.round((work.data[si + 2] ?? 0) * 0.58 + 255 * 0.42);
        out.data[di + 3] = work.data[si + 3] ?? 255;
      } else {
        out.data[di] = work.data[si] ?? 0;
        out.data[di + 1] = work.data[si + 1] ?? 0;
        out.data[di + 2] = work.data[si + 2] ?? 0;
        out.data[di + 3] = work.data[si + 3] ?? 255;
      }
    }
  }
  g.putImageData(out, x0, y0);
}

/**
 * Draws the scene's image content into `rect` (in card-local units), applying cropping,
 * `stretch | cover | contain` aspect fitting, Canvas 2D color filters, optional cached
 * Gaussian blur / privacy redactions, crisp nearest-neighbor pixel art upscaling, or
 * 2x progressive step-down downscaling.
 *
 * @param ctx - Destination 2D context in card-local coordinate space.
 * @param scene - Scene specification holding content asset, filters, and redactions.
 * @param rect - Target content placement rectangle in card-local units.
 * @param pixelRatio - Physical pixels per card-local unit (`>= 1` for HiDPI / 4K exports).
 * @param deps - Render environment, cache, and asset resolver.
 * @param fit - Aspect fit policy (`"stretch"` default, or `"cover"` / `"contain"` inside hardware mockups).
 */
export function drawImageContent(
  ctx: ReturnType<typeof get2d>,
  scene: Scene,
  rect: Rect,
  pixelRatio: number,
  deps: { env: RenderEnvironment; cache: RenderCache; assets: AssetResolver },
  fit: "stretch" | "cover" | "contain" = "stretch",
  interactive = false,
): void {
  if (scene.content.kind !== "image" || !scene.content.assetId) {
    // Clean placeholder slate when rendering without an active screenshot
    ctx.fillStyle = "#f1ebe2";
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    return;
  }

  const src = deps.assets.get(scene.content.assetId);
  if (!src) return;

  const targetPxW = Math.max(1, Math.round(rect.width * pixelRatio));
  const img = pickImage(src, targetPxW);
  if (!img) return;

  const { crop } = effectiveCrop(scene.content, src, scene.card.frame.id);
  const sx = crop.x * img.width;
  const sy = crop.y * img.height;
  const sw = Math.max(1, crop.width * img.width);
  const sh = Math.max(1, crop.height * img.height);

  // Resolve target draw box inside `rect` when `fit` is "cover" or "contain"
  let drawRect = rect;
  if (fit !== "stretch") {
    const srcAspect = sw / Math.max(1e-6, sh);
    const dstAspect = rect.width / Math.max(1e-6, rect.height);
    const matchCover = fit === "cover" ? srcAspect > dstAspect : srcAspect < dstAspect;
    const dw = matchCover ? rect.height * srcAspect : rect.width;
    const dh = matchCover ? rect.height : rect.width / srcAspect;
    drawRect = {
      x: rect.x + (rect.width - dw) / 2,
      y: rect.y + (rect.height - dh) / 2,
      width: dw,
      height: dh,
    };
  }

  const redactions = scene.annotations.filter(
    (a): a is RedactAnnotation => a.kind === "redact" && a.anchor === "content",
  );
  const filterStr = buildFilterString(scene.card.filters);
  const hasBlur = scene.card.filters.blur > 0.2;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = interactive ? "medium" : "high";

  if (hasBlur || redactions.length > 0) {
    // Offscreen processed buffer (`<= 4096px`, capped to `720px` during interactive blur drags)
    // caches expensive blur/redaction pixel passes across frames.
    const maxDim = interactive && hasBlur ? 720 : 4096;
    const bw = Math.max(1, Math.min(maxDim, Math.round(drawRect.width * pixelRatio)));
    const bh = Math.max(1, Math.round(bw * (drawRect.height / Math.max(1e-6, drawRect.width))));
    const redKey = stableStringify({
      id: src.id,
      bw,
      bh,
      crop,
      f: scene.card.filters,
      r: redactions,
    });
    const processed = deps.cache.get(`contentProc:${redKey}`, () => {
      const buf = deps.env.createCanvas(bw, bh);
      const bg = get2d(buf, { willReadFrequently: true });
      bg.imageSmoothingEnabled = true;
      bg.imageSmoothingQuality = "high";
      if (filterStr && "filter" in bg) bg.filter = filterStr;
      bg.drawImage(img.image, sx, sy, sw, sh, 0, 0, bw, bh);
      if ("filter" in bg) bg.filter = "none";

      if (hasBlur) {
        const imgData = bg.getImageData(0, 0, bw, bh);
        gaussianBlurRGBA(imgData.data, bw, bh, scene.card.filters.blur);
        bg.putImageData(imgData, 0, 0);
      }

      if (redactions.length > 0) {
        const L = topBandLightness(deps.env, deps.cache, src, crop);
        const fallbackSolid = L !== null && L < DARK_TOP_THRESHOLD ? "#f2f2f7" : "#1c1c1e";
        const uPx = bw / Math.max(1, rect.width);
        for (const r of redactions) {
          applyRedactionToContext(bg, r, bw, bh, uPx, fallbackSolid);
        }
      }
      return { value: buf, bytes: bw * bh * 4 };
    });

    ctx.drawImage(processed, drawRect.x, drawRect.y, drawRect.width, drawRect.height);
    ctx.restore();
    return;
  }

  if (filterStr && "filter" in ctx) {
    ctx.filter = filterStr;
  }

  const drawPxW = Math.max(1, Math.round(drawRect.width * pixelRatio));
  // Disable smoothing only when upscaling pixel-art mode screenshots beyond 1.1x native resolution.
  const pixelArt =
    scene.content.kind === "image" && scene.content.sampling === "pixel" && drawPxW >= sw * 1.1;
  if (pixelArt) {
    ctx.imageSmoothingEnabled = false;
  }

  if (!interactive && !pixelArt && crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1 && sw > drawPxW * 2) {
    const stepped = stepDown(deps.env, img.image, img.width, img.height, drawPxW);
    ctx.drawImage(
      stepped.image,
      0,
      0,
      stepped.width,
      stepped.height,
      drawRect.x,
      drawRect.y,
      drawRect.width,
      drawRect.height,
    );
  } else {
    ctx.drawImage(img.image, sx, sy, sw, sh, drawRect.x, drawRect.y, drawRect.width, drawRect.height);
  }

  ctx.restore();
}

/**
 * Context bundle passed to registered {@link ContentRenderer} implementations (`"image"`, `"code"`, `"post"`).
 */
export interface ContentDrawContext {
  /** Active resolved scene. */
  scene: Scene;
  /** Target rectangle in card-local coordinates. */
  rect: Rect;
  /** Card-units-per-content-pixel ratio (`card.content.width / contentPixels.width`). */
  scale: number;
  /** Physical pixels per card unit. */
  pixelRatio: number;
  /** Platform canvas/ImageData environment. */
  env: RenderEnvironment;
  /** Shared byte-budgeted LRU render cache. */
  cache: RenderCache;
  /** Synchronous asset resolver. */
  assets: AssetResolver;
  /** Optional aspect fitting mode inside hardware mockup screens. */
  fit?: "stretch" | "cover" | "contain";
  /** Optional interactive draft hint for skipping expensive intermediate downscaling passes. */
  interactive?: boolean;
}

/**
 * Pluggable renderer contract for a specific `SceneContent["kind"]` discriminant.
 */
export interface ContentRenderer<T extends SceneContent = SceneContent> {
  /** Returns the natural logical pixel size for layout computation prior to scaling. */
  naturalSize(content: T, assets: AssetResolver, frameId?: string): Size;
  /** Draws `content` into `dc.rect` inside the active card pass. */
  draw(ctx: Ctx2D, content: T, dc: ContentDrawContext): void;
}

const REGISTRY = new Map<SceneContent["kind"], ContentRenderer<never>>();

/**
 * Registers a {@link ContentRenderer} for `kind` (`"image"`, `"code"`, or `"post"`).
 *
 * @param kind - `SceneContent["kind"]` discriminant.
 * @param renderer - Renderer implementation providing `naturalSize` and `draw`.
 */
export function registerContentRenderer<T extends SceneContent>(
  kind: T["kind"],
  renderer: ContentRenderer<T>,
): void {
  REGISTRY.set(kind, renderer as ContentRenderer<never>);
}

/**
 * Looks up the registered {@link ContentRenderer} for `kind`, if imported and registered.
 *
 * @param kind - `SceneContent["kind"]` discriminant.
 * @returns Registered renderer or `undefined`.
 */
export function getContentRenderer(kind: SceneContent["kind"]): ContentRenderer | undefined {
  return REGISTRY.get(kind) as ContentRenderer | undefined;
}

registerContentRenderer<ImageContent>("image", {
  naturalSize(c, assets, frameId = "none") {
    const src = c.assetId ? assets.get(c.assetId) : undefined;
    const base = src
      ? { width: src.width, height: src.height }
      : { width: c.widthHint ?? 1600, height: c.heightHint ?? 1000 };
    const { crop } = effectiveCrop(c, src ?? null, frameId);
    if (crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1) return base;
    return {
      width: Math.max(1, base.width * crop.width),
      height: Math.max(1, base.height * crop.height),
    };
  },
  draw(ctx, _c, dc) {
    drawImageContent(
      ctx,
      dc.scene,
      dc.rect,
      dc.pixelRatio,
      { env: dc.env, cache: dc.cache, assets: dc.assets },
      dc.fit ?? "stretch",
      Boolean(dc.interactive),
    );
  },
});

export type { Point, Radii };
