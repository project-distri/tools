/**
 * @module engine/backgrounds
 *
 * Procedural Canvas 2D backdrop fills, subtle texture overlays, and rounded-rectangle
 * path geometry helpers.
 *
 * Role in app pipeline:
 * - Called by `engine/slideRenderer.ts` (`drawSlideBackground`) at the start of every
 *   slide render to paint the base solid/gradient fill and selected `BackgroundTexture`,
 *   and (`drawRoundedRect`) throughout card, badge, pill, button, and QR rendering.
 *
 * Inputs / Outputs:
 * - Mutates the passed `CanvasRenderingContext2D` within logical `[0, width] × [0, height]`
 *   pixel bounds; returns `void`.
 *
 * Critical invariants & gotchas:
 * - `paper-grain` generates and caches a single `128×128` offscreen noise tile
 *   (`noiseTileCanvas`) using a deterministic 32-bit LCG PRNG so PDF/ZIP batch exports
 *   neither flicker between frames nor re-allocate `ImageData` per slide.
 * - `drawRoundedRect` creates and closes a Canvas path (`beginPath` ... `closePath`)
 *   without stroking or filling—callers must invoke `fill()`, `stroke()`, or `clip()`.
 * - Corner radius `r` is clamped to `Math.min(r, w / 2, h / 2)` so degenerate boxes
 *   never produce inverted quadratic curves; `rad === 0` emits a crisp `ctx.rect`.
 */

import { parseHexRgb } from './contrast';
import type { BackgroundTexture } from '../types/carousel';

/** Cached 128×128 monochrome grain canvas reused across all `paper-grain` renders. */
let noiseTileCanvas: HTMLCanvasElement | null = null;

/**
 * Builds (once) and returns a repeatable `128×128` subtle noise `CanvasPattern`
 * for the `'paper-grain'` texture, or `null` outside browser DOM environments.
 */
function getGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  if (!noiseTileCanvas) {
    noiseTileCanvas = document.createElement('canvas');
    noiseTileCanvas.width = 128;
    noiseTileCanvas.height = 128;
    const nCtx = noiseTileCanvas.getContext('2d');
    if (nCtx) {
      const img = nCtx.createImageData(128, 128);
      // Deterministic Numerical Recipes 32-bit LCG so grain texture is identical across preview & export
      let seed = 0x51a7beef;
      for (let i = 0; i < img.data.length; i += 4) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const v = (seed >>> 24) & 255;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        // Low 14/255 (~5.5%) alpha blends softly over both light paper and dark surfaces
        img.data[i + 3] = 14;
      }
      nCtx.putImageData(img, 0, 0);
    }
  }
  return ctx.createPattern(noiseTileCanvas, 'repeat');
}

/**
 * Paints the slide canvas base fill (solid or diagonal linear gradient when `backgroundEnd`
 * differs from `backgroundColor`) followed by the configured `BackgroundTexture` layer.
 */
export function drawSlideBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: {
    backgroundColor: string;
    backgroundEnd?: string;
    accentColor: string;
    surfaceColor: string;
    texture: BackgroundTexture;
    textColor: string;
  }
): void {
  const { backgroundColor, backgroundEnd, accentColor, texture, textColor } = options;

  // Base backdrop: diagonal top-left -> bottom-center-right linear gradient or flat fill
  if (backgroundEnd && backgroundEnd !== backgroundColor) {
    const grad = ctx.createLinearGradient(0, 0, width * 0.45, height);
    grad.addColorStop(0, backgroundColor);
    grad.addColorStop(1, backgroundEnd);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = backgroundColor;
  }
  ctx.fillRect(0, 0, width, height);

  // Parse hex tokens into RGB for low-opacity overlay strokes/fills (with safe fallbacks)
  const accentRgb = parseHexRgb(accentColor) ?? { r: 79, g: 70, b: 229 };
  const textRgb = parseHexRgb(textColor) ?? { r: 15, g: 23, b: 42 };

  if (texture === 'radial-glow') {
    // Upper-right ambient accent spotlight fading cleanly to transparent
    const gradTop = ctx.createRadialGradient(
      width * 0.85,
      height * 0.14,
      0,
      width * 0.85,
      height * 0.14,
      width * 0.68
    );
    gradTop.addColorStop(0, `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.14)`);
    gradTop.addColorStop(1, `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0)`);
    ctx.fillStyle = gradTop;
    ctx.fillRect(0, 0, width, height);
  } else if (texture === 'dots') {
    // Uniform 36px dot matrix centered inside each cell at 7.5% text-ink opacity
    ctx.fillStyle = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.075)`;
    const step = 36;
    for (let y = step / 2; y < height; y += step) {
      for (let x = step / 2; x < width; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (texture === 'grid-lines') {
    // Architectural 64px hairline grid batched into a single stroke path
    ctx.strokeStyle = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.05)`;
    ctx.lineWidth = 1;
    const step = 64;
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (texture === 'corner-accent') {
    // Two concentric accent rings anchored off the top-right corner
    ctx.strokeStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.14)`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(width * 0.96, height * 0.08, width * 0.34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(width * 0.96, height * 0.08, width * 0.48, 0, Math.PI * 2);
    ctx.stroke();
  } else if (texture === 'paper-grain') {
    // Repeats cached 128x128 PRNG grain tile across the full canvas
    const pattern = getGrainPattern(ctx);
    if (pattern) {
      ctx.save();
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

/**
 * Defines a rounded-rectangle subpath at `(x, y, w, h)` with radius clamped to `[0, min(w/2, h/2)]`.
 * Leaves filling/stroking/clipping to the caller.
 */
export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  // Fast square rectangle when radius is zero (e.g., `swiss-bold` template)
  if (rad === 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}
