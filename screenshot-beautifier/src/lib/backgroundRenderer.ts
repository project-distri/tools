import type { BackgroundMode, StylePreset } from '../types/studio';
import { hexToRgb } from './colorAnalysis';

let cachedNoiseCanvas: HTMLCanvasElement | null = null;

export function getCachedNoiseTile(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  if (cachedNoiseCanvas) {
    return cachedNoiseCanvas;
  }

  const size = 128;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) {
    return null;
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  let seed = 0x1a2b3c4d;

  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = ((seed >>> 24) & 0xff) < 128 ? 22 : 235;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  cachedNoiseCanvas = tile;
  return cachedNoiseCanvas;
}

function colorWithAlpha(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function drawBackgroundLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: BackgroundMode,
  preset: StylePreset,
  noisePercent: number
): void {
  ctx.clearRect(0, 0, width, height);
  if (mode === 'transparent') {
    return;
  }

  if (mode === 'solid') {
    ctx.fillStyle = preset.linearStops[0];
    ctx.fillRect(0, 0, width, height);
  } else if (mode === 'gradient') {
    const rad = ((preset.angleDeg - 90) * Math.PI) / 180;
    const cx = width / 2;
    const cy = height / 2;
    const halfLen = Math.hypot(width, height) / 2;
    const dx = Math.cos(rad) * halfLen;
    const dy = Math.sin(rad) * halfLen;
    const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    grad.addColorStop(0, preset.linearStops[0]);
    grad.addColorStop(1, preset.linearStops[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.fillStyle = preset.baseColor;
    ctx.fillRect(0, 0, width, height);

    const diag = Math.hypot(width, height);
    for (const blob of preset.meshBlobs) {
      const bx = blob.x * width;
      const by = blob.y * height;
      const br = Math.max(80, blob.radius * diag * 0.65);
      const grad = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      const alpha = blob.alpha ?? 0.78;
      grad.addColorStop(0, colorWithAlpha(blob.color, alpha));
      grad.addColorStop(0.55, colorWithAlpha(blob.color, alpha * 0.42));
      grad.addColorStop(1, colorWithAlpha(blob.color, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
  }

  const clampedNoise = Math.max(0, Math.min(20, noisePercent));
  if (clampedNoise > 0) {
    const noiseTile = getCachedNoiseTile();
    if (noiseTile) {
      const pattern = ctx.createPattern(noiseTile, 'repeat');
      if (pattern) {
        ctx.save();
        ctx.globalCompositeOperation = 'overlay';
        ctx.globalAlpha = clampedNoise / 100;
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }
  }
}
