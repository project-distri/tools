/**
 * @fileoverview Layered Canvas 2D Background Painter
 *
 * Paints the complete backdrop layer stack behind cards and captions in
 * DistriDash Screenshot Beautifier (`render.ts`):
 * 1. **Auto Palette Resolution**: Resolves `{ kind: "auto" }` fills against the extracted
 *    screenshot palette (`resolveAutoFill`).
 * 2. **Base Fill**: `solid`, `linear`, `radial`, `conic`, perceptual `mesh` (OKLab Gaussian RBF),
 *    multi-layer `css` gradient stacks (`drawCssGradientStack`), or `image` wallpapers
 *    with `cover`/`contain` framing and optional cached separable Gaussian blur.
 * 3. **Ordered Dither & Caching**: Banding-prone gradient/mesh fills (`<= 40 MP`) are rendered
 *    offscreen, dithered via `ditherRegion` to prevent 8-bit quantization banding, and cached.
 * 4. **Carousel Spanning (`extras.span`)**: Supports seamless multi-slide panorama wallpapers/meshes
 *    across `span.count` adjacent slides offset by `-span.index * W`.
 * 5. **Surface Finishing**: Geometric `pattern` -> seeded film `grain` (`overlay`) ->
 *    procedural `texture` -> focus-centered radial `vignette` & spotlight.
 *
 * Primary exports:
 * - {@link BackgroundDeps}, {@link BackdropExtras}, {@link linearGradientLine},
 *   {@link drawBackground}, {@link meshFieldSize}, {@link computeMeshField}, {@link grainTile}.
 */
import { type AssetResolver, type EnginePalette, pickImage } from "../assets/types";
import { gaussianBlurRGBA } from "../math/blur";
import { type OKLab, linearToSrgbByte, oklabToLinearRgb, parseColor, rgbToOklab, toCss } from "../math/color";
import { containRect, coverRect, degToRad } from "../math/geometry";
import { mulberry32, stableStringify } from "../math/random";
import { resolveAutoFill } from "../palette/suggest";
import type {
  BackgroundFill,
  BackgroundPatternSpec,
  GradientStop,
  GrainSpec,
  MeshPoint,
  TextureSpec,
  VignetteSpec,
} from "../scene/types";
import { ditherRegion, drawPattern, drawTexture, drawVignette } from "./backdrop";
import type { RenderCache } from "./cache";
import { drawCssGradientStack } from "./cssGradientCanvas";
import { type Ctx2D, type RenderEnvironment, get2d, makeImageData } from "./env";

/**
 * Runtime dependencies for {@link drawBackground}.
 */
export interface BackgroundDeps {
  /** Platform canvas/ImageData abstraction. */
  env: RenderEnvironment;
  /** Shared LRU render cache storing dithered fills, meshes, blurred wallpapers, and grain tiles. */
  cache: RenderCache;
  /** Synchronous asset resolver for wallpaper images (`fill.kind === "image"`). */
  assets: AssetResolver;
  /** Card-to-device unit conversion factor (`layout.k * scale`) used to scale blur sigma. */
  unit: number;
  /** Export/stage raster scale multiplier relative to logical layout pixels. */
  scale: number;
  /** Optional extracted content palette used to resolve `{ kind: "auto" }` fills. */
  palette?: EnginePalette | null;
  /** When true (active pointer drag), bypasses full-canvas CPU dithering so Auto canvas resize stays at 60fps. */
  interactive?: boolean;
}

/**
 * Optional backdrop overlays and multi-slide spanning parameters passed to {@link drawBackground}.
 */
export interface BackdropExtras {
  /** Wallpaper blur radius in card units (applied only to `"image"` fills). */
  blur?: number;
  /** Optional procedural paper/canvas/halftone surface texture overlay. */
  texture?: TextureSpec | null;
  /** Optional radial darkening vignette and `"screen"` spotlight. */
  vignette?: VignetteSpec | null;
  /** Optional geometric vector overlay (`"grid"`, `"dots"`, or `"lines"`). */
  pattern?: BackgroundPatternSpec;
  /** Focal center in physical pixels for vignette and spotlight alignment (defaults to canvas center). */
  focus?: { x: number; y: number };
  /** Multi-slide carousel panorama descriptor stretching the base fill across `count` contiguous slides. */
  span?: { index: number; count: number };
}

/** Populates clamped `[0, 1]` color stops on a `CanvasGradient`. */
function addStops(g: CanvasGradient, stops: GradientStop[]): CanvasGradient {
  for (const s of stops) {
    g.addColorStop(Math.min(1, Math.max(0, s.offset)), toCss(s.color));
  }
  return g;
}

/**
 * Computes CSS-angle linear gradient start and end coordinates spanning a `w x h` box
 * where `0deg` points upward (12 o'clock) and angles increase clockwise.
 *
 * @param angleDeg - Gradient angle in degrees.
 * @param w - Box width in pixels.
 * @param h - Box height in pixels.
 * @returns Line endpoints `{ x0, y0, x1, y1 }` centered on `(w/2, h/2)`.
 */
export function linearGradientLine(angleDeg: number, w: number, h: number) {
  const a = degToRad(angleDeg);
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  // Exact bounding projection length ensuring opposite corners hit offset 0 and 1.
  const len = Math.abs(w * dx) + Math.abs(h * dy);
  const cx = w / 2;
  const cy = h / 2;
  return {
    x0: cx - (dx * len) / 2,
    y0: cy - (dy * len) / 2,
    x1: cx + (dx * len) / 2,
    y1: cy + (dy * len) / 2,
  };
}

/** Returns `true` for smooth gradient/mesh fills that benefit from offscreen 64x64 LSB dithering & caching. */
function bands(fill: BackgroundFill): boolean {
  return (
    fill.kind === "linear" ||
    fill.kind === "radial" ||
    fill.kind === "conic" ||
    fill.kind === "mesh" ||
    fill.kind === "css"
  );
}

/**
 * Paints the complete layered background (fill, optional dither, pattern, film grain,
 * procedural texture, and vignette/spotlight) across `[0, w) x [0, h)` in physical pixels.
 *
 * @param ctx - Destination Canvas 2D context positioned at identity `(0, 0)`.
 * @param fill - Scene background fill spec (including `"auto"`).
 * @param grain - Seeded film grain configuration.
 * @param w - Canvas width in physical pixels.
 * @param h - Canvas height in physical pixels.
 * @param deps - Render environment, cache, assets, scale, and optional palette.
 * @param extras - Optional blur, texture, vignette, pattern, focus point, and multi-slide span.
 */
export function drawBackground(
  ctx: Ctx2D,
  fill: BackgroundFill,
  grain: GrainSpec,
  w: number,
  h: number,
  deps: BackgroundDeps,
  extras: BackdropExtras = {},
): void {
  const W = Math.round(w);
  const H = Math.round(h);
  const resolvedFill = fill.kind === "auto" ? resolveAutoFill(fill, deps.palette) : fill;
  if (resolvedFill.kind === "none" || W <= 0 || H <= 0) return;

  const span = extras.span && extras.span.count > 1 ? extras.span : null;
  const spanW = span ? W * span.count : W;
  const spanX = span ? -span.index * W : 0;

  // Cache and dither banding-prone fills up to 40 MP; during interactive drag paint directly without CPU dither readback.
  if (!deps.interactive && bands(resolvedFill) && spanW * H <= 40e6) {
    const key = `bgfill:${spanW}x${H}:${stableStringify(resolvedFill)}`;
    const cachedCanvas = deps.cache.get(key, () => {
      const c = deps.env.createCanvas(spanW, H);
      const g = get2d(c, { willReadFrequently: true });
      drawFill(g, resolvedFill, spanW, H, extras.blur ?? 0, deps);
      ditherRegion(g, spanW, H);
      return { value: c, bytes: spanW * H * 4 };
    });
    ctx.drawImage(cachedCanvas, spanX, 0);
  } else {
    ctx.save();
    if (spanX) ctx.translate(spanX, 0);
    drawFill(ctx, resolvedFill, spanW, H, extras.blur ?? 0, deps);
    ctx.restore();
  }

  if (extras.pattern && extras.pattern.kind !== "none") {
    drawPattern(ctx, extras.pattern, W, H, deps.scale);
  }
  if (grain.amount > 0) {
    drawGrain(ctx, grain, W, H, deps);
  }
  if (extras.texture && extras.texture.strength > 0) {
    drawTexture(ctx, extras.texture, W, H, deps);
  }
  if (extras.vignette) {
    drawVignette(ctx, extras.vignette, W, H, extras.focus ?? { x: W / 2, y: H / 2 });
  }
}

/** Dispatches base fill rendering for each `BackgroundFill` discriminant. */
function drawFill(
  ctx: Ctx2D,
  fill: BackgroundFill,
  w: number,
  h: number,
  bgBlur: number,
  deps: BackgroundDeps,
): void {
  switch (fill.kind) {
    case "none":
      return;
    case "solid":
      ctx.fillStyle = toCss(fill.color);
      ctx.fillRect(0, 0, w, h);
      return;
    case "linear": {
      const l = linearGradientLine(fill.angle, w, h);
      ctx.fillStyle = addStops(ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1), fill.stops);
      ctx.fillRect(0, 0, w, h);
      return;
    }
    case "radial": {
      const r = (fill.radius * Math.hypot(w, h)) / 2;
      ctx.fillStyle = addStops(
        ctx.createRadialGradient(fill.cx * w, fill.cy * h, 0, fill.cx * w, fill.cy * h, Math.max(1e-3, r)),
        fill.stops,
      );
      ctx.fillRect(0, 0, w, h);
      return;
    }
    case "conic": {
      // Shift by -90deg so 0deg aligns with 12 o'clock matching CSS conic-gradient convention.
      const g = ctx.createConicGradient(degToRad(fill.angle - 90), fill.cx * w, fill.cy * h);
      ctx.fillStyle = addStops(g, fill.stops);
      ctx.fillRect(0, 0, w, h);
      return;
    }
    case "mesh":
      drawMesh(ctx, fill.base, fill.points, w, h, deps);
      return;
    case "css":
      drawCssGradientStack(ctx, fill.value, w, h);
      return;
    case "image":
      drawImageFill(ctx, fill, w, h, bgBlur, deps);
      return;
    case "auto": {
      const resolved = resolveAutoFill(fill, deps.palette);
      if (resolved.kind !== "auto") {
        drawFill(ctx, resolved, w, h, bgBlur, deps);
      }
      return;
    }
  }
}

/**
 * Selects a coarse, 32-aligned offscreen raster grid (`64..640px` longest edge) for
 * evaluating perceptual OKLab radial-basis mesh gradients before smooth bilinear upscaling.
 *
 * @param w - Full backdrop width in pixels.
 * @param h - Full backdrop height in pixels.
 * @returns Mesh field dimensions `{ fw, fh }`, snapped to multiples of 32 (`>= 32`).
 */
export function meshFieldSize(w: number, h: number, interactive = false): { fw: number; fh: number } {
  const long = Math.max(w, h);
  const maxSide = interactive ? 160 : 640;
  const target = Math.min(maxSide, Math.max(64, Math.ceil(long / 3)));
  const s = target / Math.max(1, long);
  const snap = (v: number) => Math.max(32, Math.round((v * s) / 32) * 32);
  return { fw: snap(w), fh: snap(h) };
}

/**
 * Evaluates a smooth perceptual OKLab Gaussian radial-basis mesh field over a `fw x fh` grid.
 * Blending in linear OKLab space prevents muddy gray midtones between complementary hues,
 * and adding `[-0.5, +0.5]` seeded noise breaks quantization steps prior to upscaling.
 *
 * @param base - Background base hex/CSS color acting as global prior (`weight = 0.12`).
 * @param points - Normalized mesh control points (`x, y, color, radius`).
 * @param fw - Field width in pixels.
 * @param fh - Field height in pixels.
 * @param aspect - Aspect ratio `fw / fh` keeping radial kernels circular in visual space.
 * @returns Clamped RGBA byte buffer (`fw * fh * 4` bytes).
 */
export function computeMeshField(
  base: string,
  points: MeshPoint[],
  fw: number,
  fh: number,
  aspect: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(fw * fh * 4);
  const toLab = (hex: string): OKLab => {
    const c = parseColor(hex);
    return rgbToOklab(c.r, c.g, c.b);
  };
  const baseLab = toLab(base);
  const pts = points.map((p) => ({ ...p, lab: toLab(p.color) }));
  const diag = Math.hypot(aspect, 1);
  // Small constant prior ensures regions far from all control points fall back cleanly to `base`.
  const wb = 0.12;
  const rng = mulberry32(0x5eed);

  for (let y = 0; y < fh; y++) {
    const ny = (y + 0.5) / fh;
    for (let x = 0; x < fw; x++) {
      const nx = (x + 0.5) / fw;
      let L = baseLab.L * wb;
      let A = baseLab.a * wb;
      let B = baseLab.b * wb;
      let W = wb;
      for (const p of pts) {
        const dx = (nx - p.x) * aspect;
        const dy = ny - p.y;
        const sigma = p.radius * diag * 0.5;
        const wgt = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
        L += p.lab.L * wgt;
        A += p.lab.a * wgt;
        B += p.lab.b * wgt;
        W += wgt;
      }
      const [r, g, b] = oklabToLinearRgb({ L: L / W, a: A / W, b: B / W });
      const i = (y * fw + x) * 4;
      const d = rng() - 0.5;
      out[i] = linearToSrgbByte(r) + d;
      out[i + 1] = linearToSrgbByte(g) + d;
      out[i + 2] = linearToSrgbByte(b) + d;
      out[i + 3] = 255;
    }
  }
  return out;
}

/** Renders and caches an OKLab mesh canvas at `meshFieldSize(w, h)` and upscales smoothly to `w x h`. */
function drawMesh(
  ctx: Ctx2D,
  base: string,
  points: MeshPoint[],
  w: number,
  h: number,
  deps: BackgroundDeps,
): void {
  const { fw, fh } = meshFieldSize(w, h, Boolean(deps.interactive));
  const key = `mesh:${fw}x${fh}:${stableStringify({ base, points })}`;
  const field = deps.cache.get(key, () => {
    const canvas = deps.env.createCanvas(fw, fh);
    const c = get2d(canvas);
    const data = computeMeshField(base, points, fw, fh, fw / fh);
    c.putImageData(makeImageData(deps.env, data, fw, fh), 0, 0);
    return { value: canvas, bytes: fw * fh * 4 };
  });
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = deps.interactive ? "medium" : "high";
  ctx.drawImage(field, 0, 0, w, h);
  ctx.restore();
}

/**
 * Paints a wallpaper image asset with `cover` or `contain` sizing and optional cached
 * downsampled-and-padded Gaussian blur (`bgBlur > 0.5`).
 */
function drawImageFill(
  ctx: Ctx2D,
  fill: Extract<BackgroundFill, { kind: "image" }>,
  w: number,
  h: number,
  bgBlur: number,
  deps: BackgroundDeps,
): void {
  const src = deps.assets.get(fill.assetId);
  if (!src) {
    ctx.fillStyle = "#e6ddd1";
    ctx.fillRect(0, 0, w, h);
    return;
  }
  const dest =
    fill.fit === "contain"
      ? containRect(src, { x: 0, y: 0, width: w, height: h })
      : coverRect(src, { x: 0, y: 0, width: w, height: h }, { x: 0.5, y: 0.5 });

  const sigma = bgBlur * deps.unit;
  // Choose a coarser mip level when strongly blurred to save decode/blur CPU time.
  const img = pickImage(src, sigma > 1 ? dest.width / 4 : dest.width);
  if (!img) return;

  ctx.save();
  ctx.globalAlpha = fill.opacity ?? 1;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = deps.interactive ? "medium" : "high";

  if (sigma > 0.5) {
    const down = Math.max(deps.interactive ? 4 : 1, Math.min(8, sigma / 3));
    const bw = Math.max(1, Math.round(dest.width / down));
    const bh = Math.max(1, Math.round(dest.height / down));
    const pad = Math.ceil((sigma / down) * 3);
    const key = `bgblur:${src.id}:${img.width}:${bw}x${bh}:${pad}:${sigma.toFixed(3)}`;
    const blurred = deps.cache.get(key, () => {
      const c = deps.env.createCanvas(bw + 2 * pad, bh + 2 * pad);
      const g = get2d(c, { willReadFrequently: true });
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      // Paint expanded base then crisp inner frame so Gaussian blur margins never fade toward transparent black.
      g.drawImage(img.image, 0, 0, bw + 2 * pad, bh + 2 * pad);
      g.drawImage(img.image, pad, pad, bw, bh);
      const data = g.getImageData(0, 0, bw + 2 * pad, bh + 2 * pad);
      gaussianBlurRGBA(data.data, data.width, data.height, sigma / down);
      g.putImageData(data, 0, 0);
      return { value: c, bytes: (bw + 2 * pad) * (bh + 2 * pad) * 4 };
    });
    ctx.drawImage(blurred, pad, pad, bw, bh, dest.x, dest.y, dest.width, dest.height);
  } else {
    ctx.drawImage(img.image, dest.x, dest.y, dest.width, dest.height);
  }
  ctx.restore();
}

/**
 * Generates a tileable grayscale film-grain `Uint8ClampedArray` centered around `128`
 * (neutral for `"overlay"` compositing) using block cells of size `cell` pixels.
 *
 * @param seed - Deterministic Mulberry32 PRNG seed.
 * @param amount - Grain contrast in `[0, 1]`.
 * @param cell - Pixel size of each monochrome grain block.
 * @param tile - Tile edge length in pixels (should be an integer multiple of `cell`, defaults to `128`).
 * @returns Clamped RGBA tile buffer (`tile * tile * 4` bytes).
 */
export function grainTile(seed: number, amount: number, cell: number, tile = 128): Uint8ClampedArray {
  const rng = mulberry32(seed);
  const data = new Uint8ClampedArray(tile * tile * 4);
  const cells = Math.ceil(tile / cell);
  const values = new Float32Array(cells * cells);
  for (let i = 0; i < values.length; i++) values[i] = rng() - 0.5;
  const spread = 255 * Math.min(1, amount) * 0.5;
  for (let y = 0; y < tile; y++) {
    for (let x = 0; x < tile; x++) {
      const v = 128 + values[Math.floor(y / cell) * cells + Math.floor(x / cell)]! * 2 * spread;
      const i = (y * tile + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return data;
}

/** Composites the cached seeded film-grain tile across `w x h` in `"overlay"` mode. */
function drawGrain(ctx: Ctx2D, grain: GrainSpec, w: number, h: number, deps: BackgroundDeps): void {
  const cell = Math.max(1, Math.round(grain.size * deps.scale));
  // Snap tile side to a multiple of `cell` so grain cells repeat seamlessly across tile seams.
  const tile = Math.ceil(128 / cell) * cell;
  const key = `grain:${grain.seed}:${grain.amount}:${cell}:${tile}`;
  const canvas = deps.cache.get(key, () => {
    const c = deps.env.createCanvas(tile, tile);
    get2d(c).putImageData(
      makeImageData(deps.env, grainTile(grain.seed, grain.amount, cell, tile), tile, tile),
      0,
      0,
    );
    return { value: c, bytes: tile * tile * 4 };
  });
  const pattern = ctx.createPattern(canvas, "repeat");
  if (!pattern) return;
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
