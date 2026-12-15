/**
 * @module exportPipeline
 * Full-Resolution Image Export & Clipboard Pipeline (PNG, JPEG, WebP + Browser Limits).
 *
 * Architectural Role:
 * - Coordinates high-DPI scene rendering (`renderer2d.renderScene`) with platform-specific
 *   output encoders:
 *   1. Standard PNG: `toBlob('image/png')` + binary `pHYs` DPI metadata injection (`192`/`288` PPI)
 *   2. 24-bit Store PNG (`noAlpha24Bit`): flattens alpha onto white matte & emits Color Type 2 PNG
 *      required by Apple App Store Connect & Google Play Console (`workers/encode.worker.ts`)
 *   3. JPEG: flattens alpha onto white matte first (avoiding black-transparent halo) before encoding
 *   4. WebP: prefers native hardware `canvas.toBlob('image/webp')`, verifying actual MIME type so
 *      Safari's silent `image/png` fallback falls through to WASM `libwebp` (`encodeWebpWasm`)
 * - Automatically invokes `resampleHighDpiBitmap` (`MKS2013`) when scaling screenshots onto fixed
 *   social presets (`1:1`, `4:3`) that do not qualify for 1:1 `isPixelExactEligible` pass-through.
 */
import type { AppMode, FrameStyle, HeaderOverlayConfig, StudioDocumentState } from '../types/studio';
import { clampCrop, computeSubjectLayout } from './geometry';
import { renderScene, type LoadedAssetEntry } from './renderer2d';
import {
  encodeStore24BitRgbPng,
  encodeWebpWasm,
  flattenAlphaOntoMatte,
  injectPngPhysDpi,
} from '../workers/encode.worker';
import { resampleHighDpiBitmap } from '../workers/resize.worker';

/** Human-readable platform size guardrail status returned by `estimateExportPayload()`. */
export interface PlatformByteGuard {
  id: 'x' | 'youtube' | 'og';
  label: string;
  limitBytes: number;
  status: 'ok' | 'warn' | 'over';
}

/** Empirical pre-export file weight estimate and social platform compatibility summary. */
export interface ExportSizeEstimate {
  pixelWidth: number;
  pixelHeight: number;
  estimatedBytes: number;
  formattedSize: string;
  guards: PlatformByteGuard[];
  advice: string | null;
}

/** Formats byte counts into compact `KB` / `MB` labels (`340 KB`, `2.4 MB`). */
export function formatByteCount(bytes: number): string {
  if (bytes < 1024) return `${Math.max(1, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Estimates final file size before running heavy full-res PNG/WebP encoding so creators know
 * upfront when an X (5 MB), YouTube (2 MB), or Open Graph (8 MB) upload ceiling might fail.
 */
export function estimateExportPayload(params: {
  canvasWidth: number;
  canvasHeight: number;
  exportPrefs: StudioDocumentState['exportPrefs'];
  backgroundMode: StudioDocumentState['background']['mode'];
}): ExportSizeEstimate {
  const { width: pixelWidth, height: pixelHeight } = clampExportDimensions(
    params.canvasWidth * params.exportPrefs.scale,
    params.canvasHeight * params.exportPrefs.scale,
    params.exportPrefs.format === 'webp'
  );
  const pixels = pixelWidth * pixelHeight;
  const format = params.exportPrefs.format;

  let estimatedBytes = 0;
  if (format === 'svg') {
    estimatedBytes = 42_000;
  } else if (format === 'jpeg') {
    const q = Math.max(0.4, Math.min(1, params.exportPrefs.quality || 0.92));
    // Typical UI screenshot + smooth gradient at 0.92 quality averages ~0.22..0.48 BPP
    const bpp = 0.12 + q * q * 0.34;
    estimatedBytes = Math.round(pixels * bpp);
  } else if (format === 'webp') {
    if (params.exportPrefs.targetMaxBytes > 0) {
      estimatedBytes = params.exportPrefs.targetMaxBytes;
    } else if (params.exportPrefs.webpLossless) {
      const complexity = params.backgroundMode === 'solid' || params.backgroundMode === 'transparent' ? 0.42 : 0.72;
      estimatedBytes = Math.round(pixels * complexity);
    } else {
      const q = Math.max(0.4, Math.min(1, params.exportPrefs.quality || 0.92));
      estimatedBytes = Math.round(pixels * (0.09 + q * q * 0.25));
    }
  } else {
    // Lossless PNG compresses flat solids/patterns sharply, while noise + smooth mesh blobs grow ~0.8..1.35 BPP
    const hasTexture =
      params.backgroundMode === 'mesh' ||
      params.backgroundMode === 'wallpaper' ||
      params.backgroundMode === 'linear';
    const channelsFactor = params.exportPrefs.noAlpha24Bit ? 0.86 : 1;
    const bpp = (hasTexture ? 1.15 : 0.48) * channelsFactor;
    estimatedBytes = Math.round(pixels * bpp);
  }

  const limits: Array<{ id: 'x' | 'youtube' | 'og'; label: string; limitBytes: number }> = [
    { id: 'x', label: 'X 5 MB', limitBytes: 5 * 1024 * 1024 },
    { id: 'youtube', label: 'YT 2 MB', limitBytes: 2 * 1024 * 1024 },
    { id: 'og', label: 'OG 8 MB', limitBytes: 8 * 1024 * 1024 },
  ];

  const guards: PlatformByteGuard[] = limits.map((lim) => ({
    ...lim,
    status:
      estimatedBytes > lim.limitBytes
        ? 'over'
        : estimatedBytes > lim.limitBytes * 0.82
          ? 'warn'
          : 'ok',
  }));

  let advice: string | null = null;
  if (estimatedBytes > 5 * 1024 * 1024) {
    advice = 'Exceeds X 5 MB ceiling — switch to WebP / JPEG or lower scale to 2×.';
  } else if (estimatedBytes > 2 * 1024 * 1024 && format === 'png') {
    advice = 'Over 2 MB YouTube thumbnail limit; WebP lossy stays crisp under 1 MB.';
  }

  return {
    pixelWidth,
    pixelHeight,
    estimatedBytes,
    formattedSize: `~${formatByteCount(estimatedBytes)}`,
    guards,
    advice,
  };
}

/**
 * Composes crisp, screen-reader-ready image Alt Text constrained to X's 1,000-character ceiling
 * using the Poster Headline, Subtitle, mockup context, and locally extracted OCR text.
 */
export function buildAccessibleAltText(input: {
  header?: HeaderOverlayConfig;
  frameStyle: FrameStyle;
  mode: AppMode;
  ocrText?: string;
  codeTitle?: string;
}): string {
  const parts: string[] = [];
  const eyebrow = input.header?.enabled ? input.header.eyebrow.trim() : '';
  const headline = input.header?.enabled ? input.header.headline.trim() : '';
  const subtitle = input.header?.enabled ? input.header.subtitle.trim() : '';

  if (eyebrow || headline) {
    parts.push([eyebrow, headline].filter(Boolean).join(' — '));
  }
  if (subtitle) {
    parts.push(subtitle);
  }

  const contextLabel =
    input.mode === 'code'
      ? `Code snippet card${input.codeTitle ? ` (${input.codeTitle})` : ''}`
      : input.frameStyle.startsWith('device-iphone')
        ? 'Mobile app screenshot in iPhone mockup'
        : input.frameStyle.startsWith('device-ipad')
          ? 'Tablet app screenshot in iPad mockup'
          : input.frameStyle.startsWith('device-macbook')
            ? 'Web app screenshot in MacBook Pro mockup'
            : input.frameStyle.startsWith('browser')
              ? 'Product UI screenshot inside a browser window'
              : 'Product screenshot in a studio desktop frame';
  parts.push(contextLabel + '.');

  const cleanedOcr = (input.ocrText ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleanedOcr) {
    parts.push(`Visible UI text: ${cleanedOcr}`);
  }

  const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (joined.length <= 1000) return joined;
  return `${joined.slice(0, 996).replace(/\s+\S*$/, '')}...`;
}

/** Browser canvas surface area & single-edge hardware caps enforced prior to allocation. */
export interface CanvasSizeLimits {
  maxArea: number;
  maxEdge: number;
}

/**
 * Returns conservative WebKit/iOS vs Desktop Chromium canvas allocation caps.
 * iOS Safari silently fails or produces blank 0-byte Blobs above ~16.7 MP or 4096px edge.
 */
export function getBrowserCanvasLimits(): CanvasSizeLimits {
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    if (isIos) {
      return { maxArea: 16_777_216, maxEdge: 4096 };
    }
  }
  return { maxArea: 268_435_456, maxEdge: 16_384 };
}

/**
 * Proportionally scales down requested `(width, height)` if either edge or total pixel area exceeds
 * browser canvas limits or the VP8/WebP bitstream limit (`16,383` max dimension).
 */
export function clampExportDimensions(
  width: number,
  height: number,
  isWebp = false
): { width: number; height: number; clamped: boolean } {
  const limits = getBrowserCanvasLimits();
  const maxEdge = isWebp ? Math.min(limits.maxEdge, 16_383) : limits.maxEdge;

  let w = Math.max(1, Math.round(width));
  let h = Math.max(1, Math.round(height));
  let clamped = false;

  if (w > maxEdge || h > maxEdge) {
    const ratio = Math.min(maxEdge / w, maxEdge / h);
    w = Math.floor(w * ratio);
    h = Math.floor(h * ratio);
    clamped = true;
  }

  if (w * h > limits.maxArea) {
    const areaRatio = Math.sqrt(limits.maxArea / (w * h));
    w = Math.floor(w * areaRatio);
    h = Math.floor(h * areaRatio);
    clamped = true;
  }

  return { width: Math.max(1, w), height: Math.max(1, h), clamped };
}

/**
 * Probes whether the host browser actually encodes `image/webp` from `HTMLCanvasElement.toBlob`.
 * Necessary because older Safari versions ignore unknown MIME types and silently return `image/png`.
 */
export async function detectNativeWebpEncoding(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  return new Promise<boolean>((resolve) => {
    c.toBlob((blob) => resolve(blob?.type === 'image/webp'), 'image/webp', 0.92);
  });
}

/**
 * Renders the full scene offscreen at `doc.exportPrefs.scale` (1x/2x/3x, clamped to browser limits),
 * optionally runs Pica high-DPI Lanczos/MKS2013 resampling and WebGL2 3D tilt, and encodes to the
 * requested binary image Blob along with pixel & PPI telemetry.
 */
export async function renderExportBlob(
  doc: StudioDocumentState,
  assets: Map<string, LoadedAssetEntry>,
  options: {
    overrideFormat?: StudioDocumentState['exportPrefs']['format'];
    codeCanvas?: CanvasImageSource | null;
    customWallpaper?: CanvasImageSource | null;
    nativeWebpSupported?: boolean;
    webglTiltHook?: (
      flatCanvas: HTMLCanvasElement,
      subject: StudioDocumentState['subjects'][number],
      shadowColorHex: string
    ) => HTMLCanvasElement | null;
  } = {}
): Promise<{
  blob: Blob;
  width: number;
  height: number;
  ppi: number;
  pixelExact: boolean;
  usedLanczos: boolean;
  usedWasmWebp: boolean;
}> {
  const format = options.overrideFormat ?? doc.exportPrefs.format;
  const scale = doc.exportPrefs.scale;
  const baseSubject = doc.subjects[0]!;
  const codeEl = doc.mode === 'code' && options.codeCanvas ? (options.codeCanvas as HTMLCanvasElement) : null;
  const subject = codeEl
    ? {
        ...baseSubject,
        naturalWidth: Math.max(16, codeEl.width),
        naturalHeight: Math.max(16, codeEl.height),
        crop: { x: 0, y: 0, w: 1, h: 1 },
      }
    : baseSubject;
  const layout = computeSubjectLayout(subject, doc, scale);

  const clamped = clampExportDimensions(
    layout.canvasWidth * scale,
    layout.canvasHeight * scale,
    format === 'webp'
  );
  const effectiveScale = Math.min(
    scale,
    clamped.width / Math.max(1, layout.canvasWidth),
    clamped.height / Math.max(1, layout.canvasHeight)
  );

  // If image dimensions do NOT match 1:1 Pixel-Exact target (e.g. downsampling Retina shot into PH preset),
  // pre-resample via Pica Lanczos3/mks2013 worker to keep UI fonts razor sharp.
  let resampledSubjectImage: HTMLCanvasElement | null = null;
  let usedLanczos = false;

  const asset = assets.get(subject.assetId);
  const rawImg = doc.mode === 'code' && options.codeCanvas ? options.codeCanvas : asset?.source;
  const rawW =
    doc.mode === 'code' && options.codeCanvas
      ? ((options.codeCanvas as HTMLCanvasElement).width || subject.naturalWidth)
      : (asset?.width ?? subject.naturalWidth);
  const rawH =
    doc.mode === 'code' && options.codeCanvas
      ? ((options.codeCanvas as HTMLCanvasElement).height || subject.naturalHeight)
      : (asset?.height ?? subject.naturalHeight);

  const targetImgW = Math.round(layout.imageWidth * effectiveScale);
  const targetImgH = Math.round(layout.imageHeight * effectiveScale);

  if (
    rawImg &&
    doc.mode !== 'multi' &&
    !layout.isPixelExactEligible &&
    (Math.abs(targetImgW - rawW * subject.crop.w) > 2 ||
      Math.abs(targetImgH - rawH * subject.crop.h) > 2)
  ) {
    const safeCrop = clampCrop(subject.crop);
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = Math.max(1, Math.round(safeCrop.w * rawW));
    cropCanvas.height = Math.max(1, Math.round(safeCrop.h * rawH));
    const cCtx = cropCanvas.getContext('2d');
    if (cCtx) {
      cCtx.drawImage(
        rawImg,
        safeCrop.x * rawW,
        safeCrop.y * rawH,
        cropCanvas.width,
        cropCanvas.height,
        0,
        0,
        cropCanvas.width,
        cropCanvas.height
      );
      try {
        resampledSubjectImage = await resampleHighDpiBitmap(cropCanvas, targetImgW, targetImgH, 'mks2013');
        usedLanczos = true;
      } catch {
        resampledSubjectImage = null;
      }
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = clamped.width;
  outCanvas.height = clamped.height;
  const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D export canvas');
  }

  renderScene(ctx, doc, assets, {
    scale: effectiveScale,
    fastMode: false,
    resampledSubjectImage,
    codeCanvas: options.codeCanvas,
    customWallpaper: options.customWallpaper,
    webglTiltHook: options.webglTiltHook,
  });

  const ppi = Math.round(96 * scale);

  // Store-compliant 24-bit no-alpha PNG (Color Type 2) or JPEG alpha flattening
  if (format === 'jpeg' || (format === 'png' && doc.exportPrefs.noAlpha24Bit)) {
    const imgData = ctx.getImageData(0, 0, outCanvas.width, outCanvas.height);
    if (format === 'png') {
      const rgbPngBytes = encodeStore24BitRgbPng(imgData, scale);
      return {
        blob: new Blob([new Uint8Array(rgbPngBytes)], { type: 'image/png' }),
        width: outCanvas.width,
        height: outCanvas.height,
        ppi,
        pixelExact: layout.isPixelExactEligible,
        usedLanczos,
        usedWasmWebp: false,
      };
    }
    flattenAlphaOntoMatte(imgData, [255, 255, 255]);
    ctx.putImageData(imgData, 0, 0);
    const jpegBlob = await new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('JPEG encoding failed'))),
        'image/jpeg',
        doc.exportPrefs.quality
      );
    });
    return {
      blob: jpegBlob,
      width: outCanvas.width,
      height: outCanvas.height,
      ppi,
      pixelExact: layout.isPixelExactEligible,
      usedLanczos,
      usedWasmWebp: false,
    };
  }

  if (format === 'webp') {
    const needsWasm =
      options.nativeWebpSupported === false ||
      doc.exportPrefs.webpLossless ||
      doc.exportPrefs.targetMaxBytes > 0;

    if (!needsWasm) {
      const nativeBlob = await new Promise<Blob | null>((resolve) =>
        outCanvas.toBlob((b) => resolve(b), 'image/webp', doc.exportPrefs.quality)
      );
      // Verify actual MIME type so Safari's silent PNG fallback never slips through
      if (nativeBlob && nativeBlob.type === 'image/webp') {
        return {
          blob: nativeBlob,
          width: outCanvas.width,
          height: outCanvas.height,
          ppi,
          pixelExact: layout.isPixelExactEligible,
          usedLanczos,
          usedWasmWebp: false,
        };
      }
    }

    const imgData = ctx.getImageData(0, 0, outCanvas.width, outCanvas.height);
    const webpBytes = await encodeWebpWasm(imgData, {
      quality: doc.exportPrefs.quality,
      lossless: doc.exportPrefs.webpLossless,
      targetMaxBytes: doc.exportPrefs.targetMaxBytes,
    });
    return {
      blob: new Blob([new Uint8Array(webpBytes)], { type: 'image/webp' }),
      width: outCanvas.width,
      height: outCanvas.height,
      ppi,
      pixelExact: layout.isPixelExactEligible,
      usedLanczos,
      usedWasmWebp: true,
    };
  }

  // Standard lossless PNG + binary pHYs DPI chunk injection at offset 33
  const rawPngBlob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))),
      'image/png'
    );
  });
  const rawBytes = new Uint8Array(await rawPngBlob.arrayBuffer());
  const dpiPngBytes = injectPngPhysDpi(rawBytes, scale);

  return {
    blob: new Blob([new Uint8Array(dpiPngBytes)], { type: 'image/png' }),
    width: outCanvas.width,
    height: outCanvas.height,
    ppi,
    pixelExact: layout.isPixelExactEligible,
    usedLanczos,
    usedWasmWebp: false,
  };
}

/**
 * Safari-safe synchronous Promise ClipboardItem (Section 6.3 #4)
 * Guarded against pre-18.4 Safari missing ClipboardItem.supports() and NotAllowedError.
 */
export async function copyCanvasToClipboardSafe(
  renderPngBlob: () => Promise<Blob>
): Promise<'copied' | 'fallback-needed'> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    return 'fallback-needed';
  }
  const supportsFn = (ClipboardItem as unknown as { supports?: (m: string) => boolean }).supports;
  if (typeof supportsFn === 'function' && !supportsFn('image/png')) {
    return 'fallback-needed';
  }
  try {
    const item = new ClipboardItem({ 'image/png': renderPngBlob() });
    await navigator.clipboard.write([item]);
    return 'copied';
  } catch {
    return 'fallback-needed';
  }
}

/**
 * Triggers an ephemeral programmatic browser file download using a temporary Object URL.
 * Defers `URL.revokeObjectURL` by 1.5s so async browser download handoffs never race revocation.
 */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
