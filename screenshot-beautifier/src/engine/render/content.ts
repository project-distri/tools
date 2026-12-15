/**
 * Supersampled Content Renderer w/ Filter Composition
 * Uses ShotCandy's 2x progressive step-down downscaling (MIT) and applies
 * Screenshot-Studio's 8 image filters identically on Stage and Export (Apache 2.0).
 */
import { type AssetResolver, pickImage } from "../assets/types";
import { effectiveCrop } from "../layout/layout";
import type { Rect } from "../math/geometry";
import { gaussianBlurRGBA } from "../math/blur";
import type { ImageFilters, Scene } from "../scene/types";
import { type ImageLike, type RenderEnvironment, get2d } from "./env";
import type { RenderCache } from "./cache";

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

export function drawImageContent(
  ctx: ReturnType<typeof get2d>,
  scene: Scene,
  rect: Rect,
  pixelRatio: number,
  deps: { env: RenderEnvironment; cache: RenderCache; assets: AssetResolver },
  fit: "stretch" | "cover" | "contain" = "stretch",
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

  const filterStr = buildFilterString(scene.card.filters);
  const hasBlur = scene.card.filters.blur > 0.2;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (hasBlur) {
    const bw = Math.max(1, Math.min(2048, Math.max(1, Math.round(drawRect.width * pixelRatio))));
    const bh = Math.max(1, Math.round(bw * (drawRect.height / Math.max(1e-6, drawRect.width))));
    const buf = deps.env.createCanvas(bw, bh);
    const bg = get2d(buf, { willReadFrequently: true });
    if (filterStr) bg.filter = filterStr;
    bg.drawImage(img.image, sx, sy, sw, sh, 0, 0, bw, bh);
    bg.filter = "none";
    const imgData = bg.getImageData(0, 0, bw, bh);
    gaussianBlurRGBA(imgData.data, bw, bh, scene.card.filters.blur);
    bg.putImageData(imgData, 0, 0);
    ctx.drawImage(buf, drawRect.x, drawRect.y, drawRect.width, drawRect.height);
    ctx.restore();
    return;
  }

  if (filterStr && "filter" in ctx) {
    ctx.filter = filterStr;
  }

  const drawPxW = Math.max(1, Math.round(drawRect.width * pixelRatio));
  if (crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1 && sw > drawPxW * 2) {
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
