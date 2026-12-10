import { parseHexRgb } from './contrast';
import type { BackgroundTexture } from '../types/carousel';

let noiseTileCanvas: HTMLCanvasElement | null = null;

function getGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  if (!noiseTileCanvas) {
    noiseTileCanvas = document.createElement('canvas');
    noiseTileCanvas.width = 128;
    noiseTileCanvas.height = 128;
    const nCtx = noiseTileCanvas.getContext('2d');
    if (nCtx) {
      const img = nCtx.createImageData(128, 128);
      // Deterministic PRNG so exports stay repeatable across slides and runs
      let seed = 0x51a7beef;
      for (let i = 0; i < img.data.length; i += 4) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const v = (seed >>> 24) & 255;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 16;
      }
      nCtx.putImageData(img, 0, 0);
    }
  }
  return ctx.createPattern(noiseTileCanvas, 'repeat');
}

export function drawSlideBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: {
    backgroundColor: string;
    accentColor: string;
    surfaceColor: string;
    texture: BackgroundTexture;
    textColor: string;
  }
): void {
  const { backgroundColor, accentColor, texture, textColor } = options;
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, width, height);

  const accentRgb = parseHexRgb(accentColor) ?? { r: 99, g: 102, b: 241 };
  const textRgb = parseHexRgb(textColor) ?? { r: 255, g: 255, b: 255 };

  if (texture === 'radial-glow') {
    const gradTop = ctx.createRadialGradient(
      width * 0.86,
      height * 0.14,
      0,
      width * 0.86,
      height * 0.14,
      width * 0.72
    );
    gradTop.addColorStop(0, `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.18)`);
    gradTop.addColorStop(1, `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0)`);
    ctx.fillStyle = gradTop;
    ctx.fillRect(0, 0, width, height);

    const gradBottom = ctx.createRadialGradient(
      width * 0.12,
      height * 0.88,
      0,
      width * 0.12,
      height * 0.88,
      width * 0.6
    );
    gradBottom.addColorStop(0, `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.10)`);
    gradBottom.addColorStop(1, `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0)`);
    ctx.fillStyle = gradBottom;
    ctx.fillRect(0, 0, width, height);
  } else if (texture === 'dots') {
    ctx.fillStyle = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.085)`;
    const step = 36;
    for (let y = step / 2; y < height; y += step) {
      for (let x = step / 2; x < width; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (texture === 'grid-lines') {
    ctx.strokeStyle = `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.055)`;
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
    ctx.strokeStyle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.14)`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(width * 0.96, height * 0.08, width * 0.34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(width * 0.96, height * 0.08, width * 0.48, 0, Math.PI * 2);
    ctx.stroke();
  } else if (texture === 'paper-grain') {
    const pattern = getGrainPattern(ctx);
    if (pattern) {
      ctx.save();
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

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
