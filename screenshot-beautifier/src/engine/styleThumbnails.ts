/**
 * @module engine/styleThumbnails
 *
 * Offscreen ShotCandy-style Live Thumbnail Renderer: paints miniature previews of any
 * `LookRecipeDefinition` using the user's actual active screenshot bitmap, synthesized auto
 * palette (`From Your Shot` / `Soft Mat` / `Adaptive Poster`), surface texture, ghost stacks,
 * and fast 2D foreshortened tilt without creating extra WebGL contexts.
 */
import type {
  LookRecipeDefinition,
  MockupSubject,
  StudioDocumentState,
} from '../types/studio';
import {
  getStylePresetById,
} from '../state/presets/styles';
import { synthesizeAutoBackground } from '../state/presets/looks';
import { drawBackdrop } from './backgrounds';
import { renderScene, type LoadedAssetEntry } from './renderer2d';

const MAX_CACHE_ENTRIES = 180;
const thumbnailCache = new Map<string, string>();

/** Reads and bumps a cached data-URL thumbnail in O(1) LRU order. */
export function getCachedStyleThumbnail(cacheKey: string): string | null {
  const hit = thumbnailCache.get(cacheKey);
  if (!hit) return null;
  thumbnailCache.delete(cacheKey);
  thumbnailCache.set(cacheKey, hit);
  return hit;
}

/** Inserts a generated thumbnail while capping retained memory to `MAX_CACHE_ENTRIES`. */
function setCachedStyleThumbnail(cacheKey: string, url: string): void {
  if (thumbnailCache.has(cacheKey)) thumbnailCache.delete(cacheKey);
  thumbnailCache.set(cacheKey, url);
  if (thumbnailCache.size > MAX_CACHE_ENTRIES) {
    const oldest = thumbnailCache.keys().next().value;
    if (oldest !== undefined) thumbnailCache.delete(oldest);
  }
}

/** Builds a deterministic cache key sensitive to asset identity, swatches, and dimensions. */
export function buildStyleThumbnailCacheKey(
  recipeId: string,
  assetId: string,
  swatches: readonly string[],
  width: number,
  height: number
): string {
  const palSig = recipeId === 'from-your-shot' || recipeId === 'soft-mat' || recipeId === 'poster-shot'
    ? swatches.slice(0, 3).join(',')
    : 'static';
  return `${recipeId}|${assetId}|${palSig}|${width}x${height}`;
}

/**
 * Renders a crisp `width x height` data URL of `recipe` wrapping the user's current
 * `activeSubject` bitmap cleanly on an offscreen `<canvas>` (logical `800 x 500` stage).
 */
export function renderLookThumbnailDataUrl(
  recipe: LookRecipeDefinition,
  baseDoc: StudioDocumentState,
  activeSubject: MockupSubject,
  assets: Map<string, LoadedAssetEntry>,
  swatches: readonly string[],
  width = 224,
  height = 140
): string | null {
  if (typeof document === 'undefined') return null;

  const cacheKey = buildStyleThumbnailCacheKey(
    recipe.id,
    activeSubject.assetId,
    swatches,
    width,
    height
  );
  const hit = getCachedStyleThumbnail(cacheKey);
  if (hit) return hit;

  const logicalW = 800;
  const logicalH = Math.round((800 * height) / Math.max(1, width));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const preset = getStylePresetById(recipe.backgroundPresetId);
  const autoPatch = recipe.autoPaletteMode
    ? synthesizeAutoBackground(recipe.autoPaletteMode, swatches)
    : {};

  const thumbBg: StudioDocumentState['background'] = {
    ...baseDoc.background,
    texture: 'none',
    textureOpacity: 0.35,
    spotlightIntensity: 0,
    vfxOverlay: 'none',
    floorReflection: false,
    vignetteOpacity: 0,
    grainOpacity: 0,
    dither: false,
    ...preset.patch,
    ...(recipe.backgroundPatch ?? {}),
    ...autoPatch,
  };

  // Scale padding proportionally for the 800px logical preview stage so thick mats match 1600px proportions
  const scaledPadding = Math.round(((recipe.padding ?? 64) * 800) / 1400);
  const thumbSubject: MockupSubject = {
    ...activeSubject,
    id: `thumb-${recipe.id}`,
    position: { x: 0, y: 0, scale: 1 },
    rotationDeg: 0,
    tiltX: 0,
    tiltY: 0,
    frameStyle: recipe.frameStyle,
    trafficLights: recipe.trafficLights ?? activeSubject.trafficLights,
    borderTreatment: recipe.borderTreatment,
    borderWidth: Math.max(0, Math.round(recipe.borderWidth * 0.6)),
    outerRadius: Math.max(0, Math.round(recipe.outerRadius * 0.65)),
    concentricLock: recipe.concentricLock ?? activeSubject.concentricLock,
    screenGlare: recipe.screenGlare,
    stack: recipe.stack
      ? {
          ...recipe.stack,
          offsetX: Math.round(recipe.stack.offsetX * 0.65),
          offsetY: Math.round(recipe.stack.offsetY * 0.65),
        }
      : null,
  };

  const thumbDoc: StudioDocumentState = {
    ...baseDoc,
    mode: 'screenshot',
    header: {
      layout: 'top',
      eyebrow: '',
      headline: '',
      subtitle: '',
      align: 'center',
      fontScale: 1,
      colorMode: 'auto',
      ...(baseDoc.header ?? {}),
      enabled: false,
    },
    layers: [],
    canvas: {
      ...baseDoc.canvas,
      presetId: 'custom',
      width: logicalW,
      height: logicalH,
      padding: scaledPadding,
      showSafeZones: false,
      optInWatermark: false,
      canvasFit: recipe.canvasFit ?? 'contain',
      canvasAnchor: recipe.canvasAnchor ?? 'center',
      edgeBleed: recipe.edgeBleed ?? 0,
    },
    background: thumbBg,
    shadow: { ...baseDoc.shadow, ...recipe.shadow },
    subjects: [thumbSubject],
  };

  const renderScale = width / logicalW;
  const hasTilt = Math.abs(recipe.tiltX) > 0.5 || Math.abs(recipe.tiltY) > 0.5;

  if (!hasTilt) {
    renderScene(ctx, thumbDoc, assets, {
      scale: renderScale,
      fastMode: true,
    });
  } else {
    // Draw only backdrop first (no shell), then composite fast pseudo-3D foreshortened subject plate
    ctx.save();
    ctx.scale(renderScale, renderScale);
    drawBackdrop(ctx, logicalW, logicalH, thumbBg, null, false);
    ctx.restore();
    const subjCanvas = document.createElement('canvas');
    subjCanvas.width = width;
    subjCanvas.height = height;
    const sCtx = subjCanvas.getContext('2d');
    if (sCtx) {
      renderScene(
        sCtx,
        {
          ...thumbDoc,
          background: { ...thumbBg, mode: 'transparent' },
        },
        assets,
        { scale: renderScale, fastMode: true }
      );
      const yaw = Math.max(-22, Math.min(22, recipe.tiltY));
      const pitch = Math.max(-22, Math.min(22, recipe.tiltX));
      ctx.save();
      ctx.translate(width / 2, height / 2);
      // Crisp 2D affine foreshorten approximation for lightweight thumbnail preview
      ctx.transform(
        Math.cos((yaw * Math.PI) / 180),
        (pitch * 0.008) * (yaw >= 0 ? -1 : 1),
        (-yaw * 0.008),
        Math.cos((pitch * Math.PI) / 180) * 0.94,
        0,
        0
      );
      ctx.drawImage(subjCanvas, -width / 2, -height / 2, width, height);
      ctx.restore();
    }
  }

  try {
    const dataUrl = canvas.toDataURL('image/png');
    setCachedStyleThumbnail(cacheKey, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}
