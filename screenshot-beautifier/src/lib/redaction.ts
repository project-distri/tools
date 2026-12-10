import type { CropRect, RedactAnnotation, RenderLayoutMetrics } from '../types/studio';
import { clampCropRect } from './geometry';

export function deterministicNoiseValue(x: number, y: number, seed = 1337): number {
  let n = (x * 374761393 + y * 668265263 + seed * 1274126177) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 0xffffffff;
}

export function applyIrreversibleRedactions(
  ctx: CanvasRenderingContext2D,
  sourceImage: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  crop: CropRect,
  layout: RenderLayoutMetrics,
  redactions: RedactAnnotation[]
): void {
  if (redactions.length === 0) {
    return;
  }

  const safeCrop = clampCropRect(crop);
  const srcCropX = safeCrop.x * sourceWidth;
  const srcCropY = safeCrop.y * sourceHeight;
  const srcCropW = safeCrop.width * sourceWidth;
  const srcCropH = safeCrop.height * sourceHeight;

  for (const box of redactions) {
    const rx = layout.imageX + box.x * layout.imageWidth;
    const ry = layout.imageY + box.y * layout.imageHeight;
    const rw = Math.max(8, box.width * layout.imageWidth);
    const rh = Math.max(8, box.height * layout.imageHeight);

    const drawX = Math.max(layout.imageX, rx);
    const drawY = Math.max(layout.imageY, ry);
    const drawRight = Math.min(layout.imageX + layout.imageWidth, rx + rw);
    const drawBottom = Math.min(layout.imageY + layout.imageHeight, ry + rh);
    const drawW = drawRight - drawX;
    const drawH = drawBottom - drawY;
    if (drawW <= 2 || drawH <= 2) continue;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect?.(drawX, drawY, drawW, drawH, 6);
    if (!ctx.roundRect) {
      ctx.rect(drawX, drawY, drawW, drawH);
    }
    ctx.clip();

    if (box.mode === 'solid') {
      ctx.fillStyle = box.color || '#18181B';
      ctx.fillRect(drawX, drawY, drawW, drawH);
      ctx.restore();
      continue;
    }

    // Irreversible Frosted mode: sample only EXTERIOR ring pixels around the box
    // and paint a synthetic interpolated gradient + deterministic grain tile.
    // Zero original pixels inside the box enter the patch or exported bitmap.
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 4;
    sampleCanvas.height = 4;
    const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

    let topColor = '#3F3F46';
    let bottomColor = '#27272A';

    if (sCtx) {
      const boxImgLeft = srcCropX + box.x * srcCropW;
      const boxImgTop = srcCropY + box.y * srcCropH;
      const boxImgW = box.width * srcCropW;
      const boxImgH = box.height * srcCropH;
      const band = Math.max(4, Math.round(Math.min(boxImgW, boxImgH) * 0.25));

      const topY = Math.max(0, boxImgTop - band);
      const bottomY = Math.min(sourceHeight - band, boxImgTop + boxImgH);

      sCtx.drawImage(
        sourceImage,
        Math.max(0, boxImgLeft),
        topY,
        Math.max(2, boxImgW),
        Math.max(2, band),
        0,
        0,
        2,
        2
      );
      const tData = sCtx.getImageData(0, 0, 1, 1).data;
      topColor = `rgb(${tData[0] ?? 60}, ${tData[1] ?? 60}, ${tData[2] ?? 66})`;

      sCtx.drawImage(
        sourceImage,
        Math.max(0, boxImgLeft),
        bottomY,
        Math.max(2, boxImgW),
        Math.max(2, band),
        2,
        2,
        2,
        2
      );
      const bData = sCtx.getImageData(2, 2, 1, 1).data;
      bottomColor = `rgb(${bData[0] ?? 42}, ${bData[1] ?? 42}, ${bData[2] ?? 48})`;
    }

    const patchGrad = ctx.createLinearGradient(drawX, drawY, drawX, drawY + drawH);
    patchGrad.addColorStop(0, topColor);
    patchGrad.addColorStop(0.5, topColor);
    patchGrad.addColorStop(1, bottomColor);
    ctx.fillStyle = patchGrad;
    ctx.fillRect(drawX, drawY, drawW, drawH);

    // Subtle frosted veil + silky fine grain with zero original interior pixel leakage
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(drawX, drawY, drawW, drawH);

    const cell = 3;
    const cols = Math.ceil(drawW / cell);
    const rows = Math.ceil(drawH / cell);
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const rnd = deterministicNoiseValue(cx, cy, box.id.length * 97 + 19);
        const shade = rnd > 0.5 ? 255 : 20;
        const alpha = 0.025 + rnd * 0.055;
        ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, ${alpha.toFixed(3)})`;
        ctx.fillRect(drawX + cx * cell, drawY + cy * cell, cell, cell);
      }
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(drawX + 0.5, drawY + 0.5, Math.max(0, drawW - 1), Math.max(0, drawH - 1));
    ctx.restore();
  }
}
