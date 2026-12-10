import { resolvePreset } from '../data/presets';
import type {
  ArrowAnnotation,
  ExportFormat,
  ExportScale,
  ImageAnalysis,
  RedactAnnotation,
  RenderLayoutMetrics,
  StudioState,
} from '../types/studio';
import { drawArrowAnnotations } from './arrowRenderer';
import { drawBackgroundLayer } from './backgroundRenderer';
import { drawWindowFrameContainer } from './frameRenderer';
import { clampCropRect, computeRenderLayout } from './geometry';
import { applyIrreversibleRedactions } from './redaction';
import { drawLayeredFrameShadow, traceRoundedRectPath } from './shadowRenderer';

export interface RenderCompositionOptions {
  state: StudioState;
  analysis: ImageAnalysis;
  sourceImage: CanvasImageSource;
  sourceWidth: number;
  sourceHeight: number;
  scale?: number;
  fastMode?: boolean;
}

export function resolveChromeTheme(
  state: Pick<StudioState, 'frameTheme'>,
  analysis: ImageAnalysis
): 'light' | 'dark' {
  if (state.frameTheme === 'auto') {
    return analysis.detectedTheme;
  }
  return state.frameTheme;
}

export function renderComposition(
  ctx: CanvasRenderingContext2D,
  options: RenderCompositionOptions
): RenderLayoutMetrics {
  const {
    state,
    analysis,
    sourceImage,
    sourceWidth,
    sourceHeight,
    scale = 1,
    fastMode = false,
  } = options;

  const layout = computeRenderLayout(sourceWidth, sourceHeight, state);
  const preset = resolvePreset(state);
  const resolvedChrome = resolveChromeTheme(state, analysis);

  ctx.save();
  ctx.scale(scale, scale);

  drawBackgroundLayer(
    ctx,
    layout.canvasWidth,
    layout.canvasHeight,
    state.backgroundMode,
    preset,
    state.noise
  );

  const centerX = layout.frameX + layout.frameWidth / 2;
  const centerY = layout.frameY + layout.frameHeight / 2;

  ctx.save();
  if (layout.rotationRad !== 0) {
    ctx.translate(centerX, centerY);
    ctx.rotate(layout.rotationRad);
    ctx.translate(-centerX, -centerY);
  }

  drawLayeredFrameShadow(
    ctx,
    layout.frameX,
    layout.frameY,
    layout.frameWidth,
    layout.frameHeight,
    layout.outerRadius,
    state.shadow,
    preset.shadowTint,
    fastMode
  );

  drawWindowFrameContainer(ctx, layout, state, resolvedChrome, analysis.edgeColor);

  const safeCrop = clampCropRect(state.crop);
  const sx = safeCrop.x * sourceWidth;
  const sy = safeCrop.y * sourceHeight;
  const sw = safeCrop.width * sourceWidth;
  const sh = safeCrop.height * sourceHeight;

  ctx.save();
  traceRoundedRectPath(
    ctx,
    layout.imageX,
    layout.imageY,
    layout.imageWidth,
    layout.imageHeight,
    layout.innerRadius
  );
  ctx.clip();

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    sourceImage,
    sx,
    sy,
    sw,
    sh,
    layout.imageX,
    layout.imageY,
    layout.imageWidth,
    layout.imageHeight
  );

  const redactions = state.annotations.filter(
    (item): item is RedactAnnotation => item.kind === 'blur'
  );
  applyIrreversibleRedactions(
    ctx,
    sourceImage,
    sourceWidth,
    sourceHeight,
    safeCrop,
    layout,
    redactions
  );
  ctx.restore();

  const arrows = state.annotations.filter(
    (item): item is ArrowAnnotation => item.kind === 'arrow'
  );
  drawArrowAnnotations(ctx, layout, arrows);

  ctx.restore();
  ctx.restore();

  return layout;
}

export async function detectWebpExportSupport(): Promise<boolean> {
  if (typeof document === 'undefined') {
    return false;
  }
  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  return new Promise<boolean>((resolve) => {
    probe.toBlob(
      (blob) => {
        resolve(blob?.type === 'image/webp');
      },
      'image/webp',
      0.92
    );
  });
}

export function renderOffscreenExportCanvas(
  state: StudioState,
  analysis: ImageAnalysis,
  sourceImage: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  exportScale: ExportScale
): { canvas: HTMLCanvasElement; layout: RenderLayoutMetrics } {
  const layout = computeRenderLayout(sourceWidth, sourceHeight, state);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(layout.canvasWidth * exportScale));
  canvas.height = Math.max(1, Math.round(layout.canvasHeight * exportScale));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    renderComposition(ctx, {
      state,
      analysis,
      sourceImage,
      sourceWidth,
      sourceHeight,
      scale: exportScale,
      fastMode: false,
    });
  }
  return { canvas, layout };
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: ExportFormat
): Promise<Blob> {
  const mime = format === 'webp' ? 'image/webp' : 'image/png';
  const quality = format === 'webp' ? 0.95 : undefined;
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Failed to encode canvas as ${mime}`));
          return;
        }
        resolve(blob);
      },
      mime,
      quality
    );
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function buildExportFilename(format: ExportFormat, scale: ExportScale): string {
  return `distridash-mockup-${scale}x.${format}`;
}

export function estimateExportSizeLabel(
  pixelWidth: number,
  pixelHeight: number,
  format: ExportFormat,
  hasGrain: boolean
): string {
  const pixels = pixelWidth * pixelHeight;
  const bytesPerPixel = format === 'webp' ? 0.14 : hasGrain ? 0.28 : 0.2;
  const estBytes = Math.round(pixels * bytesPerPixel);
  if (estBytes < 1024 * 1024) {
    return `~${Math.max(24, Math.round(estBytes / 1024))} KB`;
  }
  return `~${(estBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function canUseClipboardItemPng(): boolean {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  const supportsFn = (ClipboardItem as unknown as { supports?: (type: string) => boolean }).supports;
  if (typeof supportsFn === 'function') {
    return supportsFn('image/png');
  }
  return true;
}

export async function copyPngPromiseToClipboard(
  blobPromiseFactory: () => Promise<Blob>,
  fallbackFilename: string
): Promise<'copied' | 'fallback-downloaded'> {
  let pendingBlobPromise: Promise<Blob> | null = null;
  const getBlob = () => {
    if (!pendingBlobPromise) {
      pendingBlobPromise = blobPromiseFactory();
    }
    return pendingBlobPromise;
  };

  if (canUseClipboardItemPng()) {
    try {
      const item = new ClipboardItem({
        'image/png': getBlob(),
      });
      await navigator.clipboard.write([item]);
      return 'copied';
    } catch {
      // Safari / permission fallback -> clean PNG download
    }
  }

  const blob = await getBlob();
  triggerBlobDownload(blob, fallbackFilename);
  return 'fallback-downloaded';
}
