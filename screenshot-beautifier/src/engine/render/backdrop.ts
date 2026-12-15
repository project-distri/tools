/**
 * Backdrop Surface Polish:
 * 1. 64x64 Ordered Triangular LSB Dither (ShotCandy MIT) eliminating 8-bit gradient banding.
 * 2. Paper / Canvas / Halftone Procedural Textures (ShotCandy MIT).
 * 3. Radial Spotlight / Vignette (ShotCandy MIT).
 * 4. Procedural Canvas Pattern Overlays: Grid / Dots / Lines (Screenshot-Studio Apache-2.0).
 */
import { mulberry32 } from "../math/random";
import { toCss } from "../math/color";
import type { BackgroundPatternSpec, TextureSpec, VignetteSpec } from "../scene/types";
import type { RenderCache } from "./cache";
import { type Ctx2D, type RenderEnvironment, get2d, makeImageData } from "./env";

// Precomputed 64x64 triangular PDF dither table in [-0.5, 0.5] * 1.5 LSB
const DITHER_SIZE = 64;
const DITHER_TABLE = /* @__PURE__ */ (() => {
  const rng = mulberry32(0x4f1bbcdc);
  const t = new Float32Array(DITHER_SIZE * DITHER_SIZE);
  for (let i = 0; i < t.length; i++) {
    t[i] = (rng() + rng() - 1) * 0.75;
  }
  return t;
})();

/** Apply subtle +/-0.75 LSB triangular dither to eliminate 8-bit gradient banding. */
export function ditherRegion(ctx: Ctx2D, w: number, h: number): void {
  if (w <= 0 || h <= 0) return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const rowOffset = (y & (DITHER_SIZE - 1)) * DITHER_SIZE;
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const noise = DITHER_TABLE[rowOffset + (x & (DITHER_SIZE - 1))]!;
      d[idx] = d[idx]! + noise;
      d[idx + 1] = d[idx + 1]! + noise;
      d[idx + 2] = d[idx + 2]! + noise;
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function drawTexture(
  ctx: Ctx2D,
  spec: TextureSpec,
  w: number,
  h: number,
  deps: { env: RenderEnvironment; cache: RenderCache; scale: number },
): void {
  if (spec.strength <= 0.001) return;
  const tile = spec.kind === "halftone" ? Math.max(12, Math.round(14 * deps.scale)) : 128;
  const seed = spec.seed ?? 1337;
  const key = `tex:${spec.kind}:${seed}:${spec.strength.toFixed(3)}:${tile}`;
  const tileCanvas = deps.cache.get(key, () => {
    const c = deps.env.createCanvas(tile, tile);
    const g = get2d(c);
    if (spec.kind === "halftone") {
      g.fillStyle = "rgba(0,0,0,0)";
      g.clearRect(0, 0, tile, tile);
      const r = tile * 0.22;
      g.fillStyle = `rgba(255,255,255,${Math.min(0.45, spec.strength * 0.4)})`;
      for (const [cx, cy] of [
        [tile * 0.25, tile * 0.25],
        [tile * 0.75, tile * 0.75],
      ] as const) {
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = `rgba(0,0,0,${Math.min(0.35, spec.strength * 0.35)})`;
      for (const [cx, cy] of [
        [tile * 0.75, tile * 0.25],
        [tile * 0.25, tile * 0.75],
      ] as const) {
        g.beginPath();
        g.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      const data = new Uint8ClampedArray(tile * tile * 4);
      const rng = mulberry32(seed);
      const amp = Math.min(1, spec.strength) * (spec.kind === "paper" ? 36 : 48);
      for (let y = 0; y < tile; y++) {
        for (let x = 0; x < tile; x++) {
          let v = 128 + (rng() - 0.5) * amp;
          if (spec.kind === "canvas") {
            const weave = (x % 4 < 2 ? 1 : -1) * (y % 4 < 2 ? 1 : -1) * amp * 0.35;
            v += weave;
          }
          const idx = (y * tile + x) * 4;
          data[idx] = data[idx + 1] = data[idx + 2] = Math.max(0, Math.min(255, v));
          data[idx + 3] = 255;
        }
      }
      g.putImageData(makeImageData(deps.env, data, tile, tile), 0, 0);
    }
    return { value: c, bytes: tile * tile * 4 };
  });

  const pat = ctx.createPattern(tileCanvas, "repeat");
  if (!pat) return;
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = spec.kind === "halftone" ? Math.min(1, spec.strength) : Math.min(0.85, spec.strength);
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

export function drawPattern(
  ctx: Ctx2D,
  pattern: BackgroundPatternSpec,
  w: number,
  h: number,
  scale: number,
): void {
  if (pattern.kind === "none" || pattern.opacity <= 0.001) return;
  const step = Math.max(8, pattern.spacing * scale);
  ctx.save();
  ctx.globalAlpha = Math.min(1, pattern.opacity);
  ctx.strokeStyle = toCss(pattern.color);
  ctx.fillStyle = toCss(pattern.color);
  ctx.lineWidth = Math.max(1, scale);

  if (pattern.kind === "grid") {
    ctx.beginPath();
    for (let x = step / 2; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = step / 2; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  } else if (pattern.kind === "lines") {
    ctx.beginPath();
    for (let d = -h; d < w + h; d += step) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d - h, h);
    }
    ctx.stroke();
  } else if (pattern.kind === "dots") {
    const r = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    for (let y = step / 2; y < h; y += step) {
      for (let x = step / 2; x < w; x += step) {
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }
  ctx.restore();
}

export function drawVignette(
  ctx: Ctx2D,
  spec: VignetteSpec,
  w: number,
  h: number,
  focus: { x: number; y: number },
): void {
  if (spec.strength <= 0.001 && (!spec.spotlight || spec.spotlight <= 0.001)) return;
  const rOuter = Math.hypot(w, h) * 0.65;
  if (spec.strength > 0.001) {
    const g = ctx.createRadialGradient(focus.x, focus.y, rOuter * 0.25, focus.x, focus.y, rOuter);
    g.addColorStop(0, toCss(spec.color, 0));
    g.addColorStop(1, toCss(spec.color, Math.min(0.85, spec.strength)));
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  if (spec.spotlight && spec.spotlight > 0.001) {
    const g = ctx.createRadialGradient(focus.x, focus.y, 0, focus.x, focus.y, rOuter * 0.72);
    g.addColorStop(0, `rgba(255,255,255,${Math.min(0.35, spec.spotlight * 0.35)})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
