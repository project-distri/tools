import { resolveCanvasPreset } from '../data/presets';
import type { CropRect, FrameVariant, RenderLayoutMetrics, StudioState } from '../types/studio';

export const TITLE_BAR_HEIGHT_BY_VARIANT: Record<FrameVariant, number> = {
  none: 0,
  glass: 0,
  macos: 40,
  browser: 40,
};

export function computeConcentricRadius(outerRadius: number, inset: number): number {
  if (outerRadius <= 0) {
    return 0;
  }
  const diff = outerRadius - inset;
  if (diff <= 0) {
    return 0;
  }
  return Math.max(2, Math.round(diff));
}

export function clampCropRect(crop: CropRect): CropRect {
  const minSpan = 0.08;
  const width = Math.max(minSpan, Math.min(1, crop.width));
  const height = Math.max(minSpan, Math.min(1, crop.height));
  const x = Math.max(0, Math.min(1 - width, crop.x));
  const y = Math.max(0, Math.min(1 - height, crop.y));
  return { x, y, width, height };
}

export function getCroppedDimensions(
  sourceWidth: number,
  sourceHeight: number,
  crop: CropRect
): { width: number; height: number } {
  const safeCrop = clampCropRect(crop);
  return {
    width: Math.max(16, Math.round(sourceWidth * safeCrop.width)),
    height: Math.max(16, Math.round(sourceHeight * safeCrop.height)),
  };
}

export function computeRenderLayout(
  sourceWidth: number,
  sourceHeight: number,
  state: StudioState
): RenderLayoutMetrics {
  const cropped = getCroppedDimensions(sourceWidth, sourceHeight, state.crop);
  const titleBarHeight = TITLE_BAR_HEIGHT_BY_VARIANT[state.frameVariant];
  const glassBezel = state.frameVariant === 'glass' ? 8 : 0;
  const insetPx =
    state.frameVariant === 'none'
      ? Math.max(0, state.inset)
      : Math.max(0, state.inset) + glassBezel;

  const naturalFrameWidth = cropped.width + insetPx * 2;
  const naturalFrameHeight = cropped.height + titleBarHeight + insetPx * 2;

  const preset = resolveCanvasPreset(state.canvasPresetId);
  let canvasWidth: number;
  let canvasHeight: number;
  let fitScale = 1;

  if (preset.id === 'auto' || preset.width === 0 || preset.height === 0) {
    const pad = Math.max(0, state.padding);
    canvasWidth = Math.max(320, Math.round(naturalFrameWidth * state.zoom + pad * 2));
    canvasHeight = Math.max(240, Math.round(naturalFrameHeight * state.zoom + pad * 2));
    fitScale = state.zoom;
  } else {
    canvasWidth = preset.width;
    canvasHeight = preset.height;
    const minPad = Math.max(12, state.padding);
    const availW = Math.max(80, canvasWidth - minPad * 2);
    const availH = Math.max(80, canvasHeight - minPad * 2);
    const scaleX = availW / naturalFrameWidth;
    const scaleY = availH / naturalFrameHeight;
    fitScale = Math.min(scaleX, scaleY) * state.zoom;
  }

  const imageWidth = Math.max(40, cropped.width * fitScale);
  const imageHeight = Math.max(40, cropped.height * fitScale);
  const scaledTitleBar = titleBarHeight > 0 ? Math.max(28, Math.round(titleBarHeight * Math.min(1.15, Math.max(0.85, fitScale)))) : 0;
  const scaledInset = Math.round(insetPx * Math.min(1.2, Math.max(0.7, fitScale)));

  const frameWidth = imageWidth + scaledInset * 2;
  const frameHeight = imageHeight + scaledTitleBar + scaledInset * 2;

  const freeX = Math.max(0, (canvasWidth - frameWidth) / 2);
  const freeY = Math.max(0, (canvasHeight - frameHeight) / 2);

  const clampedOffsetX = Math.max(-1, Math.min(1, state.offsetX));
  const clampedOffsetY = Math.max(-1, Math.min(1, state.offsetY));

  const centerX = canvasWidth / 2 + clampedOffsetX * freeX * 0.88;
  const centerY = canvasHeight / 2 + clampedOffsetY * freeY * 0.88;

  const frameX = centerX - frameWidth / 2;
  const frameY = centerY - frameHeight / 2;

  const imageX = frameX + scaledInset;
  const imageY = frameY + scaledTitleBar + scaledInset;

  const outerRadius = state.roundness;
  const innerRadius = computeConcentricRadius(outerRadius, scaledInset);

  return {
    canvasWidth,
    canvasHeight,
    titleBarHeight: scaledTitleBar,
    frameX,
    frameY,
    frameWidth,
    frameHeight,
    outerRadius,
    insetPx: scaledInset,
    innerRadius,
    imageX,
    imageY,
    imageWidth,
    imageHeight,
    rotationRad: (state.tiltDeg * Math.PI) / 180,
  };
}

export function getSnapOffset(col: -1 | 0 | 1, row: -1 | 0 | 1): { offsetX: number; offsetY: number } {
  return { offsetX: col, offsetY: row };
}

export function imageNormalizedToCanvas(
  normX: number,
  normY: number,
  layout: RenderLayoutMetrics
): { x: number; y: number } {
  return {
    x: layout.imageX + normX * layout.imageWidth,
    y: layout.imageY + normY * layout.imageHeight,
  };
}

export function canvasPointToImageNormalized(
  canvasX: number,
  canvasY: number,
  layout: RenderLayoutMetrics
): { x: number; y: number } {
  const cx = layout.frameX + layout.frameWidth / 2;
  const cy = layout.frameY + layout.frameHeight / 2;
  let dx = canvasX - cx;
  let dy = canvasY - cy;

  if (layout.rotationRad !== 0) {
    const cos = Math.cos(-layout.rotationRad);
    const sin = Math.sin(-layout.rotationRad);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    dx = rx;
    dy = ry;
  }

  const unrotatedX = cx + dx;
  const unrotatedY = cy + dy;

  return {
    x: (unrotatedX - layout.imageX) / Math.max(1, layout.imageWidth),
    y: (unrotatedY - layout.imageY) / Math.max(1, layout.imageHeight),
  };
}
