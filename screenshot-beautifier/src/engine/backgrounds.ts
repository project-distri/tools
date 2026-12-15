/**
 * @module engine/backgrounds
 *
 * Canvas 2D master backdrop renderer and tileable anti-banding film grain generator.
 *
 * Role in app pipeline:
 * - Step 1 of `renderScene` (`engine/renderer2d.ts`): clears the target canvas and paints
 *   transparent, solid, pattern, linear gradient, radial gradient, multi-blob mesh gradient,
 *   built-in procedural wallpaper, or blurred user wallpaper backgrounds.
 * - Appends optional edge-darkening radial vignette and a cached 256x256 overlay grain pass
 *   to eliminate 8-bit gradient color banding.
 *
 * Inputs / Outputs:
 * - Accepts `CanvasRenderingContext2D`, logical `width` / `height`, `BackgroundConfig`,
 *   optional `customWallpaperSource`, and `forceTransparent` flag.
 * - Mutates `ctx` in place; caches a single `256x256` noise `<canvas>` tile in memory.
 *
 * Critical Invariants & Gotchas:
 * - `drawBackdrop` always executes `ctx.clearRect(0, 0, width, height)` first so stale
 *   pixels from previous frames never leak under transparent exports or motion frames.
 * - `ctx.filter` blur for wallpapers is isolated inside `ctx.save()` / `ctx.restore()`
 *   so blur never bleeds into subsequent vignette, grain, or mockup frame passes.
 * - Linear gradient angles follow CSS convention (`0deg` = upward) and are rotated by
 *   `-90deg` to align with standard Canvas 2D polar coordinates (`0rad` = rightward).
 */
import type { BackdropTextureId, BackgroundConfig, VfxOverlayId } from '../types/studio';
import { hexToRgb, relativeLuminance } from './analysis';

/** Module-level singleton noise tile reused across frames to avoid regenerating 65k pixels. */
let cachedNoiseTile: HTMLCanvasElement | null = null;

/** Cached procedural surface texture tiles keyed by `${kind}:${size}` to avoid per-frame synthesis. */
const cachedTextureTiles = new Map<string, HTMLCanvasElement>();

/** Fast deterministic Mulberry32 PRNG matching ShotCandy texture & dither seeding. */
function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth tileable periodic value noise `[0..1]` averaged across octave frequencies. */
function createValueNoise(size: number, period: number, rng: () => number): Float32Array {
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();
  const out = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * period;
    const y0 = Math.floor(gy) % period;
    const y1 = (y0 + 1) % period;
    const fy = smooth(gy - Math.floor(gy));
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * period;
      const x0 = Math.floor(gx) % period;
      const x1 = (x0 + 1) % period;
      const fx = smooth(gx - Math.floor(gx));
      const a = grid[y0 * period + x0]! * (1 - fx) + grid[y0 * period + x1]! * fx;
      const b = grid[y1 * period + x0]! * (1 - fx) + grid[y1 * period + x1]! * fx;
      out[y * size + x] = a * (1 - fy) + b * fy;
    }
  }
  return out;
}

/** Lazy 64x64 triangular dithering kernel (`-1, 0, +1` LSB per texel) to break gradient banding. */
let ditherKernel: Int8Array | null = null;
function getDitherKernel(): Int8Array {
  if (ditherKernel) return ditherKernel;
  const rng = mulberry32(0x1337beef);
  const k = new Int8Array(64 * 64);
  for (let i = 0; i < k.length; i++) {
    // Triangular distribution in [-1, 1] by averaging two uniforms
    const v = rng() + rng() - 1;
    k[i] = v < -0.35 ? -1 : v > 0.35 ? 1 : 0;
  }
  ditherKernel = k;
  return k;
}

/**
 * Applies ShotCandy's triangular LSB dither in-place across an RGBA pixel buffer
 * so deep obsidian and smooth pastel gradients export free of 8-bit contour steps.
 */
export function ditherImageData(data: Uint8ClampedArray, width: number, height: number): void {
  const kernel = getDitherKernel();
  for (let y = 0; y < height; y++) {
    const rowK = (y & 63) << 6;
    const rowPx = y * width;
    for (let x = 0; x < width; x++) {
      const o = (rowPx + x) << 2;
      if ((data[o + 3] ?? 0) === 0) continue;
      const d = kernel[rowK + (x & 63)]!;
      if (d === 0) continue;
      data[o] = Math.max(0, Math.min(255, (data[o] ?? 0) + d));
      data[o + 1] = Math.max(0, Math.min(255, (data[o + 1] ?? 0) + d));
      data[o + 2] = Math.max(0, Math.min(255, (data[o + 2] ?? 0) + d));
    }
  }
}

/**
 * Synthesizes ShotCandy's seamless procedural surface tile (`paper`, `canvas`, or `halftone`)
 * encoding light and dark luminance deviations into transparent black/white pixels so a single
 * tile adapts harmoniously across bright paper cards and midnight gradients.
 */
export function getCachedTextureTile(
  kind: Exclude<BackdropTextureId, 'none'>,
  size = 256
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${kind}:${size}`;
  const hit = cachedTextureTiles.get(key);
  if (hit) return hit;

  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) return null;

  const rng = mulberry32(kind === 'paper' ? 11 : kind === 'canvas' ? 29 : 47);
  const v = new Float32Array(size * size);

  if (kind === 'paper') {
    const fine = createValueNoise(size, 24, rng);
    const med = createValueNoise(size, 6, rng);
    for (let i = 0; i < v.length; i++) {
      v[i] = ((fine[i]! - 0.5) * 14 + (med[i]! - 0.5) * 9 + (rng() - 0.5) * 6);
    }
    // Delicate cotton paper fibres wrapping seamlessly around tile boundaries
    for (let f = 0; f < 42; f++) {
      const x0 = rng() * size;
      const y0 = rng() * size;
      const ang = rng() * Math.PI * 2;
      const len = 8 + rng() * 14;
      const amp = (rng() > 0.5 ? 1 : -1) * 7;
      for (let s = 0; s <= len; s += 1) {
        const xi = Math.floor(x0 + Math.cos(ang) * s + size) % size;
        const yi = Math.floor(y0 + Math.sin(ang) * s + size) % size;
        const fade = Math.sin((s / len) * Math.PI);
        const idx = yi * size + xi;
        v[idx] = (v[idx] ?? 0) + amp * fade * 0.5;
      }
    }
  } else if (kind === 'canvas') {
    const period = 4;
    const n = createValueNoise(size, 8, rng);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const wx = Math.cos((2 * Math.PI * x) / period);
        const wy = Math.cos((2 * Math.PI * y) / period);
        const i = y * size + x;
        v[i] = (wx > 0 === wy > 0 ? 1 : -1) * Math.abs(wx * wy) * 9 + (n[i]! - 0.5) * 6 + (rng() - 0.5) * 4;
      }
    }
  } else {
    // 45-degree rotated halftone screen with smooth organic radius drift
    const cell = 14;
    const n = createValueNoise(size, 4, rng);
    const c = Math.SQRT1_2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x * c + y * c) / cell;
        const w = (-x * c + y * c) / cell;
        const dist = Math.hypot(u - Math.round(u), w - Math.round(w));
        const i = y * size + x;
        const r = 0.28 + n[i]! * 0.12;
        v[i] = dist < r ? -14 : dist < r + 0.08 ? -14 * (1 - (dist - r) / 0.08) : 0;
      }
    }
  }

  const img = ctx.createImageData(size, size);
  const out = img.data;
  for (let i = 0; i < v.length; i++) {
    const d = v[i]!;
    const o = i << 2;
    const lum = d < 0 ? 0 : 255;
    out[o] = lum;
    out[o + 1] = lum;
    out[o + 2] = lum;
    out[o + 3] = Math.min(255, Math.abs(d) * (d < 0 ? 1.7 : 1.9));
  }
  ctx.putImageData(img, 0, 0);
  cachedTextureTiles.set(key, tile);
  return tile;
}

/**
 * Generates a tileable 256x256 OffscreenCanvas monochrome grain tile centered around 128 (Section 5.3).
 * Uses a deterministic 32-bit linear congruential generator (Numerical Recipes constants)
 * mapping grayscale intensity into `[56, 199]` so `'overlay'` compositing smoothly dithers
 * smooth gradient bands without shifting overall exposure.
 */
export function getCached256NoiseTile(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (cachedNoiseTile) return cachedNoiseTile;

  const size = 256;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const d = img.data;
  let seed = 0x5a7b9c11;
  for (let i = 0; i < d.length; i += 4) {
    // 32-bit LCG step (`>>> 0` preserves unsigned 32-bit integer arithmetic in JS)
    seed = (seed * 1664525 + 1013904223) >>> 0;
    // Upper byte mapped to [56, 199] centered around 127.5 neutral overlay midpoint
    const centered = 56 + ((seed >>> 24) % 144);
    d[i] = centered;
    d[i + 1] = centered;
    d[i + 2] = centered;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  cachedNoiseTile = tile;
  return cachedNoiseTile;
}

/** Formats CSS `#RRGGBB` hex + alpha into a Canvas 2D `rgba(...)` color string. */
function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Procedurally paints one of the 4 built-in studio wallpapers (`wall-monterey`,
 * `wall-studio-silk`, `wall-neon-horizon`, or default `wall-sequoia`) using
 * layered linear + radial gradients so presets work at arbitrary DPI with zero network fetch.
 */
function drawBuiltinWallpaper(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  wallpaperId: string
) {
  if (wallpaperId === 'wall-monterey') {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#082F49');
    g.addColorStop(0.5, '#1E1B4B');
    g.addColorStop(1, '#312E81');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const wave = ctx.createRadialGradient(w * 0.72, h * 0.25, 0, w * 0.72, h * 0.25, w * 0.75);
    wave.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
    wave.addColorStop(0.6, 'rgba(99, 102, 241, 0.25)');
    wave.addColorStop(1, 'transparent');
    ctx.fillStyle = wave;
    ctx.fillRect(0, 0, w, h);
  } else if (wallpaperId === 'wall-studio-silk') {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#F8FAFC');
    g.addColorStop(1, '#CBD5E1');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const r = ctx.createRadialGradient(w * 0.3, h * 0.22, 0, w * 0.3, h * 0.22, w * 0.7);
    r.addColorStop(0, 'rgba(224, 231, 255, 0.9)');
    r.addColorStop(1, 'transparent');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, w, h);
  } else if (wallpaperId === 'wall-neon-horizon') {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#09090B');
    g.addColorStop(1, '#3B0764');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const r = ctx.createRadialGradient(w * 0.5, h * 0.85, 0, w * 0.5, h * 0.85, w * 0.7);
    r.addColorStop(0, 'rgba(236, 72, 153, 0.65)');
    r.addColorStop(1, 'transparent');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, w, h);
  } else {
    // Sonoma Twilight default
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#1E1B4B');
    g.addColorStop(0.55, '#6D28D9');
    g.addColorStop(1, '#831843');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const sun = ctx.createRadialGradient(w * 0.25, h * 0.22, 0, w * 0.25, h * 0.22, w * 0.65);
    sun.addColorStop(0, 'rgba(251, 146, 60, 0.75)');
    sun.addColorStop(1, 'transparent');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
  }
}

/**
 * Renders the full canvas backdrop (pattern, gradient, mesh, or wallpaper) plus
 * optional vignette and anti-banding film grain. Exits immediately after `clearRect`
 * when `forceTransparent` is set or `config.mode === 'transparent'`.
 */
export function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: BackgroundConfig,
  customWallpaperSource?: CanvasImageSource | null,
  forceTransparent = false
): void {
  ctx.clearRect(0, 0, width, height);
  if (forceTransparent || config.mode === 'transparent') {
    return;
  }

  if (config.mode === 'solid' || config.mode === 'pattern') {
    ctx.fillStyle = config.solidColor;
    ctx.fillRect(0, 0, width, height);

    if (config.mode === 'pattern' && config.patternType !== 'none') {
      ctx.save();
      ctx.strokeStyle = rgba(config.patternColor || '#FFFFFF', config.patternOpacity);
      ctx.fillStyle = rgba(config.patternColor || '#FFFFFF', config.patternOpacity);
      const step = 28;
      if (config.patternType === 'dots') {
        for (let y = step / 2; y < height; y += step) {
          for (let x = step / 2; x < width; x += step) {
            ctx.beginPath();
            ctx.arc(x, y, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (config.patternType === 'grid') {
        ctx.lineWidth = 1;
        // Offset coordinates by +0.5 so 1px grid lines sit squarely on pixel centers without blurring
        for (let x = 0; x <= width; x += step) {
          ctx.beginPath();
          ctx.moveTo(x + 0.5, 0);
          ctx.lineTo(x + 0.5, height);
          ctx.stroke();
        }
        for (let y = 0; y <= height; y += step) {
          ctx.beginPath();
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(width, y + 0.5);
          ctx.stroke();
        }
      } else {
        // Diagonal 45-degree stripes starting at x = -height so top-left corner is fully covered
        ctx.lineWidth = 1.5;
        for (let i = -height; i < width + height; i += 22) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + height, height);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  } else if (config.mode === 'linear') {
    // Convert CSS gradient angle (0deg = up) to standard Canvas angle (0rad = right)
    const rad = ((config.linearAngle - 90) * Math.PI) / 180;
    const cx = width / 2;
    const cy = height / 2;
    // Use half-diagonal radius so start/end stops span beyond all four canvas corners at any angle
    const half = Math.hypot(width, height) / 2;
    const grad = ctx.createLinearGradient(
      cx - Math.cos(rad) * half,
      cy - Math.sin(rad) * half,
      cx + Math.cos(rad) * half,
      cy + Math.sin(rad) * half
    );
    config.linearStops.forEach((s) => grad.addColorStop(s.offset, s.color));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (config.mode === 'radial') {
    const c1 = config.linearStops[0]?.color ?? config.meshBaseColor;
    const c2 = config.linearStops[1]?.color ?? config.solidColor;
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.4,
      0,
      width * 0.5,
      height * 0.5,
      Math.hypot(width, height) * 0.58
    );
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (config.mode === 'conic') {
    const cx = width * (config.conicCenterX ?? 0.5);
    const cy = height * (config.conicCenterY ?? 0.5);
    const startRad = (((config.conicAngle ?? 0) - 90) * Math.PI) / 180;
    const stops =
      config.conicStops && config.conicStops.length >= 2
        ? config.conicStops
        : config.linearStops.length >= 2
          ? config.linearStops
          : [
              { color: config.solidColor || '#FF6B9D', offset: 0 },
              { color: config.meshBaseColor || '#312E81', offset: 1 },
            ];
    if (typeof ctx.createConicGradient === 'function') {
      const conic = ctx.createConicGradient(startRad, cx, cy);
      stops.forEach((s) => conic.addColorStop(Math.max(0, Math.min(1, s.offset)), s.color));
      ctx.fillStyle = conic;
    } else {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      stops.forEach((s) => grad.addColorStop(Math.max(0, Math.min(1, s.offset)), s.color));
      ctx.fillStyle = grad;
    }
    ctx.fillRect(0, 0, width, height);
  } else if (config.mode === 'wallpaper') {
    ctx.save();
    if (config.imageBlur > 0) {
      ctx.filter = `blur(${config.imageBlur}px)`;
    }
    if (customWallpaperSource) {
      const iw = (customWallpaperSource as HTMLImageElement).naturalWidth || (customWallpaperSource as HTMLCanvasElement).width || width;
      const ih = (customWallpaperSource as HTMLImageElement).naturalHeight || (customWallpaperSource as HTMLCanvasElement).height || height;
      // Aspect-fill ('cover') scale ensuring no edge letterboxing when canvas aspect differs
      const cover = Math.max(width / Math.max(1, iw), height / Math.max(1, ih));
      const dw = iw * cover;
      const dh = ih * cover;
      ctx.drawImage(customWallpaperSource, (width - dw) / 2, (height - dh) / 2, dw, dh);
    } else {
      drawBuiltinWallpaper(ctx, width, height, config.wallpaperId);
    }
    ctx.restore();
  } else {
    // Mesh Gradient (solid base + 4..6 radial color stops)
    ctx.fillStyle = config.meshBaseColor;
    ctx.fillRect(0, 0, width, height);
    const diag = Math.hypot(width, height);
    for (const pt of config.meshPoints.slice(0, 6)) {
      const px = pt.x * width;
      const py = pt.y * height;
      const pr = Math.max(90, pt.radius * diag * 0.65);
      const grad = ctx.createRadialGradient(px, py, 0, px, py, pr);
      grad.addColorStop(0, rgba(pt.color, 0.85));
      grad.addColorStop(0.55, rgba(pt.color, 0.36));
      grad.addColorStop(1, rgba(pt.color, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
  }

  // Procedural ShotCandy paper / linen canvas / halftone micro-texture layer
  const texKind = config.texture ?? 'none';
  const texOpacity = Math.max(0, Math.min(1, config.textureOpacity ?? 0.35));
  if (texKind !== 'none' && texOpacity > 0.01) {
    const texTile = getCachedTextureTile(texKind, 256);
    if (texTile) {
      const pattern = ctx.createPattern(texTile, 'repeat');
      if (pattern) {
        ctx.save();
        ctx.globalAlpha = texOpacity;
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }
  }

  // Optional radial subject spotlight (soft-light wash illuminating center stage)
  const spot = Math.max(0, Math.min(1, config.spotlightIntensity ?? 0));
  if (spot > 0.01) {
    ctx.save();
    const sr = Math.max(width, height) * 0.62;
    const sg = ctx.createRadialGradient(width * 0.5, height * 0.45, 0, width * 0.5, height * 0.45, sr);
    const a = spot * 0.55;
    sg.addColorStop(0, `rgba(255, 255, 255, ${a})`);
    sg.addColorStop(0.45, `rgba(255, 255, 255, ${a * 0.42})`);
    sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Optional Vignette
  if (config.vignetteOpacity > 0) {
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.35,
      width / 2,
      height / 2,
      Math.hypot(width, height) * 0.56
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${Math.min(0.6, config.vignetteOpacity)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // Atmospheric stage VFX pass (adapts smoothly to light vs dark canvas base luminance)
  if (config.vfxOverlay && config.vfxOverlay !== 'none') {
    const baseHex =
      config.mode === 'linear'
        ? config.linearStops[0]?.color ?? config.meshBaseColor
        : config.mode === 'conic'
          ? config.conicStops?.[0]?.color ?? config.meshBaseColor
          : config.mode === 'solid' || config.mode === 'pattern'
            ? config.solidColor
            : config.meshBaseColor;
    const baseRgb = hexToRgb(baseHex);
    const isLight = relativeLuminance(baseRgb.r, baseRgb.g, baseRgb.b) > 0.44;
    drawVfxOverlay(ctx, width, height, config.vfxOverlay, config.vfxIntensity ?? 0.65, isLight);
  }

  // ShotCandy triangular LSB dither in raw device pixels (ignores ctx.scale CTM safely)
  const devW = ctx.canvas?.width || width;
  const devH = ctx.canvas?.height || height;
  if (
    config.dither &&
    (config.mode === 'linear' || config.mode === 'radial' || config.mode === 'conic' || config.mode === 'mesh') &&
    typeof ctx.getImageData === 'function' &&
    devW > 0 &&
    devH > 0 &&
    devW * devH <= 3_000_000
  ) {
    try {
      const imgData = ctx.getImageData(0, 0, devW, devH);
      ditherImageData(imgData.data, devW, devH);
      ctx.putImageData(imgData, 0, 0);
    } catch {
      // Ignore tainted canvas contexts when an external origin bitmap was used
    }
  }

  // Anti-banding tileable 256x256 film grain (Section 5.3)
  const grain = Math.max(0, Math.min(0.4, config.grainOpacity));
  if (grain > 0) {
    const noiseTile = getCached256NoiseTile();
    if (noiseTile) {
      const pattern = ctx.createPattern(noiseTile, 'repeat');
      if (pattern) {
        ctx.save();
        ctx.globalCompositeOperation = 'overlay';
        ctx.globalAlpha = grain;
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }
  }
}

/**
 * Renders procedural lighting or studio floor overlays onto the backdrop pass:
 * - `'light-leak'`: warm diagonal optical bokeh streak & prism glow (`screen`)
 * - `'spotlight-beam'`: volumetric top-left overhead cone illuminating center stage
 * - `'floor-grid'`: foreshortened perspective studio horizon wireframe floor
 * - `'halftone'`: rhythmic graphic dot grid along outer canvas margins
 */
export function drawVfxOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlay: VfxOverlayId,
  intensity = 0.65,
  isLightBase = false
): void {
  if (overlay === 'none' || intensity <= 0.01) return;
  const k = Math.max(0.05, Math.min(1, intensity));

  ctx.save();
  if (overlay === 'light-leak') {
    ctx.globalCompositeOperation = isLightBase ? 'multiply' : 'screen';
    const leakA = ctx.createRadialGradient(width * 0.12, height * 0.14, 0, width * 0.12, height * 0.14, width * 0.68);
    leakA.addColorStop(0, isLightBase ? `rgba(253, 186, 116, ${0.22 * k})` : `rgba(251, 146, 60, ${0.42 * k})`);
    leakA.addColorStop(0.45, isLightBase ? `rgba(244, 114, 182, ${0.1 * k})` : `rgba(236, 72, 153, ${0.2 * k})`);
    leakA.addColorStop(1, isLightBase ? 'rgba(255, 255, 255, 0)' : 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = leakA;
    ctx.fillRect(0, 0, width, height);

    const leakB = ctx.createRadialGradient(width * 0.88, height * 0.82, 0, width * 0.88, height * 0.82, width * 0.56);
    leakB.addColorStop(0, isLightBase ? `rgba(125, 211, 252, ${0.22 * k})` : `rgba(56, 189, 248, ${0.32 * k})`);
    leakB.addColorStop(1, isLightBase ? 'rgba(255, 255, 255, 0)' : 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = leakB;
    ctx.fillRect(0, 0, width, height);
  } else if (overlay === 'spotlight-beam') {
    ctx.globalCompositeOperation = isLightBase ? 'soft-light' : 'screen';
    const cone = ctx.createLinearGradient(width * 0.25, 0, width * 0.68, height);
    cone.addColorStop(0, isLightBase ? `rgba(255, 255, 255, ${0.65 * k})` : `rgba(255, 255, 255, ${0.28 * k})`);
    cone.addColorStop(0.55, `rgba(186, 230, 253, ${0.14 * k})`);
    cone.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.beginPath();
    ctx.moveTo(width * 0.16, 0);
    ctx.lineTo(width * 0.44, 0);
    ctx.lineTo(width * 0.92, height);
    ctx.lineTo(width * 0.08, height);
    ctx.closePath();
    ctx.fillStyle = cone;
    ctx.fill();
  } else if (overlay === 'floor-grid') {
    const horizonY = height * 0.58;
    const vanishX = width * 0.5;
    ctx.beginPath();
    ctx.rect(0, horizonY, width, height - horizonY);
    ctx.clip();

    ctx.strokeStyle = isLightBase ? `rgba(15, 23, 42, ${0.14 * k})` : `rgba(255, 255, 255, ${0.2 * k})`;
    ctx.lineWidth = 1;
    // Perspective radiating depth spokes from vanishing point
    for (let i = -8; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(vanishX + i * (width * 0.05), horizonY);
      ctx.lineTo(vanishX + i * (width * 0.22), height);
      ctx.stroke();
    }
    // Accelerating horizontal floor rungs toward viewer
    for (let row = 1; row <= 8; row++) {
      const t = (row / 8) ** 1.75;
      const y = horizonY + t * (height - horizonY);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else if (overlay === 'halftone') {
    const pitch = Math.max(18, Math.round(Math.min(width, height) * 0.024));
    ctx.fillStyle = isLightBase ? `rgba(15, 23, 42, ${0.14 * k})` : `rgba(255, 255, 255, ${0.2 * k})`;
    for (let y = pitch / 2; y < height; y += pitch) {
      for (let x = pitch / 2; x < width; x += pitch) {
        const dx = (x - width / 2) / (width * 0.5);
        const dy = (y - height / 2) / (height * 0.5);
        const edgeWeight = Math.max(0, Math.hypot(dx, dy) - 0.35);
        if (edgeWeight > 0.05) {
          const r = Math.min(pitch * 0.26, edgeWeight * pitch * 0.24);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
}
