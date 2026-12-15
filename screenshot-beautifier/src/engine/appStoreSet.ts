/**
 * @module engine/appStoreSet
 *
 * Pure layout solver, flowing-panorama backdrop slicer, hardware device frame compositor,
 * and 24-bit RGB PNG `.zip` exporter for App Store / Google Play Launch Slide Sets (`3..10` slides).
 */
import { zipSync } from 'fflate';
import type {
  AppStoreSetState,
  AppStoreSetStyleId,
  AppStoreSizePresetId,
  BackgroundConfig,
  StudioDocumentState,
} from '../types/studio';
import { getStylePresetById } from '../state/presets/styles';
import { drawBackdrop } from './backgrounds';
import { encodeStore24BitRgbPng } from '../workers/encode.worker';
import { drawDeviceForegroundOverlay, drawWindowAndDeviceShell } from './frames';
import { computeSubjectLayout, traceSquircleRect } from './geometry';
import type { LoadedAssetEntry } from './renderer2d';
import { drawSixLayerShadow } from './shadows';
import { wrapCanvasTextLines } from './renderer2d';

/** Official App Store / Play Store pixel dimension target. */
export interface AppStoreSizePreset {
  id: AppStoreSizePresetId;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  tablet: boolean;
}

/** Synchronized ShotCandy aesthetic theme pairing backdrop + crisp contrasting copy. */
export interface AppStoreSetTheme {
  id: Exclude<AppStoreSetStyleId, 'custom'>;
  name: string;
  backgroundPresetId: string;
  textColor: string;
  subColor: string;
  swatchCss: string;
}

export const APPSTORE_SIZE_PRESETS: AppStoreSizePreset[] = [
  { id: 'iphone-69', label: 'iPhone 6.9″ Display', shortLabel: 'iPhone 6.9″', width: 1320, height: 2868, tablet: false },
  { id: 'iphone-65', label: 'iPhone 6.5″ Display', shortLabel: 'iPhone 6.5″', width: 1242, height: 2688, tablet: false },
  { id: 'iphone-63', label: 'iPhone 6.3″ Display', shortLabel: 'iPhone 6.3″', width: 1206, height: 2622, tablet: false },
  { id: 'iphone-55', label: 'iPhone 5.5″ Classic', shortLabel: 'iPhone 5.5″', width: 1242, height: 2208, tablet: false },
  { id: 'ipad-13', label: 'iPad Pro 13″ Display', shortLabel: 'iPad 13″', width: 2048, height: 2732, tablet: true },
];

export const APPSTORE_SET_THEMES: AppStoreSetTheme[] = [
  {
    id: 'set-sherbet',
    name: 'Sherbet',
    backgroundPresetId: 'sherbet',
    textColor: '#3A1622',
    subColor: '#7A4150',
    swatchCss: 'linear-gradient(135deg, #FFB4C6, #FFD9A8)',
  },
  {
    id: 'set-grape',
    name: 'Grape Soda',
    backgroundPresetId: 'grape-soda',
    textColor: '#FFFFFF',
    subColor: '#E3D9FF',
    swatchCss: 'linear-gradient(160deg, #2B2440, #8B6CFF)',
  },
  {
    id: 'set-mint',
    name: 'Mint Refresh',
    backgroundPresetId: 'mint-julep',
    textColor: '#12352A',
    subColor: '#3D6A5A',
    swatchCss: 'linear-gradient(135deg, #C8F7E1, #5FD4A8)',
  },
  {
    id: 'set-aurora',
    name: 'Aurora Pop',
    backgroundPresetId: 'aurora-pop',
    textColor: '#FFFFFF',
    subColor: '#DDD6FE',
    swatchCss: 'linear-gradient(135deg, #1E1633, #FF4F7B)',
  },
  {
    id: 'set-licorice',
    name: 'Licorice Dark',
    backgroundPresetId: 'obsidian-carbon',
    textColor: '#FFFFFF',
    subColor: '#C9BFB8',
    swatchCss: 'linear-gradient(135deg, #09090B, #27272A)',
  },
  {
    id: 'set-paper',
    name: 'Warm Paper',
    backgroundPresetId: 'solid-paper',
    textColor: '#2A1F1A',
    subColor: '#6B5A4E',
    swatchCss: '#FBF7F1',
  },
];

/** Resolves slide dimensions accounting for optional horizontal landscape rotation. */
export function resolveAppStoreSlideDimensions(
  sizePresetId: AppStoreSizePresetId,
  landscape: boolean
): { width: number; height: number; tablet: boolean; shortLabel: string } {
  const preset = APPSTORE_SIZE_PRESETS.find((p) => p.id === sizePresetId) ?? APPSTORE_SIZE_PRESETS[0]!;
  return landscape
    ? { width: preset.height, height: preset.width, tablet: preset.tablet, shortLabel: preset.shortLabel }
    : { width: preset.width, height: preset.height, tablet: preset.tablet, shortLabel: preset.shortLabel };
}

/** Resolves active background configuration for the launch slide set (preset theme vs studio custom). */
export function resolveAppStoreBackground(
  set: AppStoreSetState,
  studioBg: BackgroundConfig
): BackgroundConfig {
  if (set.styleId === 'custom') return studioBg;
  const theme = APPSTORE_SET_THEMES.find((t) => t.id === set.styleId) ?? APPSTORE_SET_THEMES[0]!;
  const preset = getStylePresetById(theme.backgroundPresetId);
  return {
    ...studioBg,
    texture: theme.id === 'set-paper' ? 'paper' : 'none',
    textureOpacity: theme.id === 'set-paper' ? 0.35 : 0,
    vfxOverlay: 'none',
    spotlightIntensity: 0,
    vignetteOpacity: 0,
    grainOpacity: 0.03,
    dither: true,
    ...preset.patch,
  };
}

/** Measures wrapped headline + subhead typography metrics and synchronized vertical height across all slides. */
export function measureSetTextBlocks(
  measureFn: (txt: string, font: string) => number,
  set: AppStoreSetState,
  slideW: number,
  slideH: number
) {
  const shortSide = Math.min(slideW, slideH);
  const fScale = Math.max(0.75, Math.min(1.4, set.fontScale || 1));
  const headPx = Math.round(shortSide * 0.072 * fScale);
  const subPx = Math.round(shortSide * 0.038 * fScale);
  const headLh = Math.round(headPx * 1.16);
  const subLh = Math.round(subPx * 1.24);
  const maxW = Math.round(slideW * (set.landscape ? 0.72 : 0.84));
  const headFont = `800 ${headPx}px Inter, -apple-system, sans-serif`;
  const subFont = `500 ${subPx}px Inter, -apple-system, sans-serif`;

  const blocks = set.slides.map((sl) => {
    const hLines = sl.headline.trim()
      ? wrapCanvasTextLines((t) => measureFn(t, headFont), sl.headline.trim(), maxW, 3)
      : [];
    const sLines = sl.subhead.trim()
      ? wrapCanvasTextLines((t) => measureFn(t, subFont), sl.subhead.trim(), maxW, 3)
      : [];
    const gap = hLines.length > 0 && sLines.length > 0 ? Math.round(subPx * 0.7) : 0;
    const height = hLines.length * headLh + gap + sLines.length * subLh;
    return { hLines, sLines, gap, height };
  });

  const maxTextHeight = Math.max(0, ...blocks.map((b) => b.height));
  return {
    headPx,
    subPx,
    headLh,
    subLh,
    headFont,
    subFont,
    maxTextHeight,
    blocks,
  };
}

/**
 * Generates one wide offscreen panorama strip representing `[0..N]` adjacent slides joined
 * horizontally so linear/mesh/conic gradients flow seamlessly across every slide border.
 */
export function buildFlowingPanoramaCanvas(
  set: AppStoreSetState,
  bg: BackgroundConfig,
  customWallpaper: CanvasImageSource | null
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const count = Math.max(1, set.slides.length);
  const { width: slideW, height: slideH } = resolveAppStoreSlideDimensions(
    set.sizePresetId,
    set.landscape
  );
  const rawTotalW = slideW * count;
  const downScale = Math.min(1, 3200 / Math.max(1, rawTotalW));
  const panoW = Math.max(16, Math.round(rawTotalW * downScale));
  const panoH = Math.max(16, Math.round(slideH * downScale));

  const pano = document.createElement('canvas');
  pano.width = panoW;
  pano.height = panoH;
  const ctx = pano.getContext('2d');
  if (!ctx) return null;

  drawBackdrop(ctx, panoW, panoH, { ...bg, dither: false }, customWallpaper, false);
  return pano;
}

/**
 * Renders slide `slideIndex` at pixel scale `renderScale` (`renderScale = 0.25` for preview cards,
 * `renderScale = 1` for full resolution 2868px export).
 */
export function renderAppStoreSlideToCanvas(
  set: AppStoreSetState,
  baseDoc: StudioDocumentState,
  slideIndex: number,
  assets: Map<string, LoadedAssetEntry>,
  renderScale = 0.3,
  options: {
    customWallpaper?: CanvasImageSource | null;
    panoramaCanvas?: HTMLCanvasElement | null;
  } = {}
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;

  const slides = set.slides;
  const slide = slides[slideIndex] ?? slides[0];
  if (!slide) return null;

  const { width: W, height: H, tablet } = resolveAppStoreSlideDimensions(
    set.sizePresetId,
    set.landscape
  );
  const bg = resolveAppStoreBackground(set, baseDoc.background);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(16, Math.round(W * renderScale));
  canvas.height = Math.max(16, Math.round(H * renderScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.scale(renderScale, renderScale);

  // 1. Flowing continuous backdrop slice OR isolated per-slide backdrop
  if (set.flowingBackdrop && slides.length > 1) {
    const pano =
      options.panoramaCanvas ??
      buildFlowingPanoramaCanvas(set, bg, options.customWallpaper ?? null);
    if (pano) {
      const sliceW = pano.width / slides.length;
      const sx = sliceW * slideIndex;
      ctx.drawImage(pano, sx, 0, sliceW, pano.height, 0, 0, W, H);
    } else {
      drawBackdrop(ctx, W, H, bg, options.customWallpaper ?? null, false);
    }
  } else {
    drawBackdrop(ctx, W, H, bg, options.customWallpaper ?? null, false);
  }

  // 2. Measure synchronized headline + subhead reservation across ALL slides
  const textMetrics = measureSetTextBlocks(
    (str, font) => {
      ctx.font = font;
      return ctx.measureText(str).width;
    },
    set,
    W,
    H
  );
  const block = textMetrics.blocks[slideIndex] ?? textMetrics.blocks[0]!;
  const outerPad = Math.round(Math.min(W, H) * 0.068);
  const textDeviceGap = textMetrics.maxTextHeight > 0 ? Math.round(Math.min(W, H) * 0.048) : 0;

  // Compute device slot rectangle inside remaining slide area
  const textBottomY = outerPad + textMetrics.maxTextHeight;
  const devAreaTop =
    set.textPlacement === 'top' ? textBottomY + textDeviceGap : outerPad;
  const devAreaH = Math.max(
    180,
    H - outerPad * 2 - textMetrics.maxTextHeight - textDeviceGap
  );
  const devAreaW = Math.max(180, W - outerPad * 2);

  // Use matching ShotCandy tablet or flagship iPhone frame
  const targetFrameStyle = tablet ? 'device-ipad-pro-13' : 'device-iphone-17-pro';
  const slideAsset = assets.get(slide.assetId);
  const fallbackAsset = assets.get('sample-mobile') ?? assets.get('sample-dashboard');
  const effectiveAsset = slideAsset ?? fallbackAsset;
  const srcW = effectiveAsset?.width ?? (tablet ? 2048 : 780);
  const srcH = effectiveAsset?.height ?? (tablet ? 2732 : 1520);

  const syntheticSubject = {
    ...baseDoc.subjects[0]!,
    id: slide.id,
    assetId: slideAsset ? slide.assetId : 'sample-mobile',
    naturalWidth: srcW,
    naturalHeight: srcH,
    crop: { x: 0, y: 0, w: 1, h: 1 },
    position: {
      x: 0,
      y: 0,
      scale: set.deviceMode === 'bleed' ? 1.24 : 1,
    },
    rotationDeg: 0,
    tiltX: 0,
    tiltY: 0,
    frameStyle: targetFrameStyle as StudioDocumentState['subjects'][number]['frameStyle'],
  };

  // Compute local box sized to devAreaW x devAreaH, then translate cleanly onto slide
  const virtualDoc: StudioDocumentState = {
    ...baseDoc,
    mode: 'screenshot',
    canvas: {
      ...baseDoc.canvas,
      presetId: 'custom',
      width: W,
      height: H,
      padding: 0,
      canvasFit: 'contain',
      canvasAnchor: 'center',
      edgeBleed: 0,
      optInWatermark: false,
      showSafeZones: false,
    },
    header: {
      enabled: false,
      layout: 'top',
      eyebrow: '',
      headline: '',
      subtitle: '',
      align: 'center',
      fontScale: 1,
      colorMode: 'auto',
    },
    subjects: [syntheticSubject],
  };

  // Derive scale factor directly into [outerPad..W-outerPad] x [devAreaTop..devAreaTop+devAreaH]
  const rawBox = computeSubjectLayout(syntheticSubject, {
    ...virtualDoc,
    canvas: { ...virtualDoc.canvas, presetId: 'auto', padding: 0 },
  });
  const baseScale = Math.min(devAreaW / rawBox.frameWidth, devAreaH / rawBox.frameHeight) * syntheticSubject.position.scale;
  const dw = rawBox.frameWidth * baseScale;
  const dh = rawBox.frameHeight * baseScale;
  const dx = (W - dw) / 2;
  const dy =
    set.deviceMode === 'bleed'
      ? set.textPlacement === 'top'
        ? devAreaTop + 8 // bleed generously off bottom edge!
        : H - outerPad - textMetrics.maxTextHeight - textDeviceGap - dh * 0.78 // peek off top edge!
      : devAreaTop + (devAreaH - dh) / 2;

  const box = {
    ...rawBox,
    canvasWidth: W,
    canvasHeight: H,
    frameX: dx,
    frameY: dy,
    frameWidth: dw,
    frameHeight: dh,
    screenX: dx + (rawBox.screenX - rawBox.frameX) * baseScale,
    screenY: dy + (rawBox.screenY - rawBox.frameY) * baseScale,
    screenWidth: rawBox.screenWidth * baseScale,
    screenHeight: rawBox.screenHeight * baseScale,
    imageX: dx + (rawBox.imageX - rawBox.frameX) * baseScale,
    imageY: dy + (rawBox.imageY - rawBox.frameY) * baseScale,
    imageWidth: rawBox.imageWidth * baseScale,
    imageHeight: rawBox.imageHeight * baseScale,
    outerRadius: rawBox.outerRadius * baseScale,
    innerRadius: rawBox.innerRadius * baseScale,
  };

  // Paint soft multi-layer depth shadow + device shell + crisp clipped screenshot + notch/island foreground
  drawSixLayerShadow(
    ctx,
    box.frameX,
    box.frameY,
    box.frameWidth,
    box.frameHeight,
    box.outerRadius,
    syntheticSubject.squircleSmoothing,
    { ...baseDoc.shadow, preset: 'spread', elevation: 62, opacity: 0.72 },
    bg.meshBaseColor,
    false,
    W,
    H,
    renderScale < 0.5
  );

  drawWindowAndDeviceShell(ctx, syntheticSubject, box, effectiveAsset?.topBarColor ?? '#18191D');

  if (effectiveAsset?.source) {
    ctx.save();
    ctx.beginPath();
    traceSquircleRect(
      ctx,
      box.screenX,
      box.screenY,
      box.screenWidth,
      box.screenHeight,
      box.innerRadius,
      syntheticSubject.squircleSmoothing
    );
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // Cover-crop screenshot slightly inside device aperture so any mobile screenshot fits edge-to-edge cleanly
    const coverScale = Math.max(box.screenWidth / srcW, box.screenHeight / srcH);
    const drawW = srcW * coverScale;
    const drawH = srcH * coverScale;
    const drawX = box.screenX + (box.screenWidth - drawW) / 2;
    const drawY = box.screenY + (box.screenHeight - drawH) / 2;
    ctx.drawImage(effectiveAsset.source, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  drawDeviceForegroundOverlay(ctx, syntheticSubject, box);

  // 3. Draw headline & subhead copy aligned evenly across every slide
  if (block.hLines.length > 0 || block.sLines.length > 0) {
    const startY =
      set.textPlacement === 'top'
        ? outerPad + (textMetrics.maxTextHeight - block.height) / 2
        : H - outerPad - textMetrics.maxTextHeight + (textMetrics.maxTextHeight - block.height) / 2;

    let cy = startY;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    if (block.hLines.length > 0) {
      ctx.font = textMetrics.headFont;
      ctx.fillStyle = set.textColor || '#FFFFFF';
      for (const line of block.hLines) {
        ctx.fillText(line, W / 2, cy);
        cy += textMetrics.headLh;
      }
      cy += block.gap;
    }

    if (block.sLines.length > 0) {
      ctx.font = textMetrics.subFont;
      ctx.fillStyle = set.subColor || '#E2E8F0';
      for (const line of block.sLines) {
        ctx.fillText(line, W / 2, cy);
        cy += textMetrics.subLh;
      }
    }
  }

  ctx.restore();
  return canvas;
}

/**
 * Exports all slides in `set.slides` at 1:1 Apple App Store / Play Store pixel resolution
 * (`1320×2868`, `2048×2732`, etc.) as 24-bit no-alpha PNGs compressed into a Fastlane-ready `.zip`.
 */
export async function exportAppStoreSetZip(
  set: AppStoreSetState,
  baseDoc: StudioDocumentState,
  assets: Map<string, LoadedAssetEntry>,
  customWallpaper: CanvasImageSource | null = null
): Promise<{ blob: Blob; count: number; width: number; height: number }> {
  const { width, height } = resolveAppStoreSlideDimensions(set.sizePresetId, set.landscape);
  const bg = resolveAppStoreBackground(set, baseDoc.background);
  const panoCanvas =
    set.flowingBackdrop && set.slides.length > 1
      ? buildFlowingPanoramaCanvas(set, bg, customWallpaper)
      : null;

  const files: Record<string, Uint8Array> = {};

  for (let i = 0; i < set.slides.length; i++) {
    const slide = set.slides[i]!;
    const canvas = renderAppStoreSlideToCanvas(set, baseDoc, i, assets, 1, {
      customWallpaper,
      panoramaCanvas: panoCanvas,
    });
    if (!canvas) continue;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) continue;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pngBytes = encodeStore24BitRgbPng(imgData, 1);
    const slug = (slide.headline || `slide-${i + 1}`)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    const num = String(i + 1).padStart(2, '0');
    files[`appstore/${set.sizePresetId}/${num}-${slug || 'slide'}.png`] = pngBytes;
  }

  const zipped = zipSync(files, { level: 6 });
  return {
    blob: new Blob([new Uint8Array(zipped)], { type: 'application/zip' }),
    count: set.slides.length,
    width,
    height,
  };
}
