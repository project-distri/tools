/**
 * @module lib/qrOptions
 * Classic Vector QR Configuration Mapper (`QrStyleConfig` -> `qr-code-styling` `Options`).
 *
 * Architectural Role:
 * - Translates studio styling state (quiet-zone presets, gradient foregrounds, dot/corner shapes,
 *   and center logos) into deterministic `qr-code-styling` option objects for both live SVG preview
 *   and high-resolution PNG/SVG exports.
 * - Delegates automatic error-correction boosting (`'M'` -> `'H'` when a logo is embedded) to
 *   `resolveEffectiveEcLevel` in `lib/matrixAnalyzer.ts`.
 */
import type { Options } from 'qr-code-styling';
import type { MarginPreset, QrStyleConfig } from '../types/qr';
import { createSampleCenterLogoDataUrl } from './logoLoader';
import { resolveEffectiveEcLevel } from './matrixAnalyzer';

/**
 * Converts a `MarginPreset` (`compact` = 2.5%, `standard` = 4.5%, `print` = 7.5%) into integer
 * quiet-zone pixels scaled to `sizePx` with a minimum `4px` floor.
 */
export function getMarginPixels(preset: MarginPreset, sizePx: number): number {
  const ratio = preset === 'compact' ? 0.025 : preset === 'print' ? 0.075 : 0.045;
  return Math.max(4, Math.round(sizePx * ratio));
}

/**
 * Builds clean qr-code-styling Options from our state, automatically raising
 * error correction to 'H' whenever a center logo is embedded.
 */
export function buildQrStylingOptions(
  encodedData: string,
  style: QrStyleConfig,
  sizePx: number,
  drawType: 'svg' | 'canvas' = 'svg'
): Options {
  let centerImage: string | undefined;
  if (style.logoMode === 'uploaded' && style.uploadedLogoDataUrl) {
    centerImage = style.uploadedLogoDataUrl;
  } else if (style.logoMode === 'sample') {
    centerImage = createSampleCenterLogoDataUrl(style.fgColor);
  }

  // Automatic ECC boost ensures center-logo occlusion stays inside Reed-Solomon recovery limits
  const resolvedEc = resolveEffectiveEcLevel(style.ecLevel, style);
  const gradient = style.fgGradientEnabled
    ? {
        type: 'linear' as const,
        rotation: Math.PI / 4,
        colorStops: [
          { offset: 0, color: style.fgColor },
          { offset: 1, color: style.fgColor2 },
        ],
      }
    : undefined;

  return {
    type: drawType,
    width: sizePx,
    height: sizePx,
    margin: getMarginPixels(style.marginPreset, sizePx),
    data: encodedData,
    image: centerImage,
    qrOptions: {
      errorCorrectionLevel: resolvedEc,
    },
    imageOptions: {
      // Clear data modules behind the padded center logo instead of drawing dots underneath transparent edges
      hideBackgroundDots: true,
      imageSize: style.logoScale,
      margin: Math.max(4, Math.round(sizePx * 0.018)),
    },
    dotsOptions: {
      type: style.dotType,
      color: style.fgColor,
      ...(gradient ? { gradient } : {}),
    },
    cornersSquareOptions: {
      type: style.cornerSquareType,
      color: style.fgColor,
      ...(gradient ? { gradient } : {}),
    },
    cornersDotOptions: {
      type: style.cornerDotType,
      // Anchor corner inner dots to the secondary stop so diagonal gradients look balanced
      color: style.fgGradientEnabled ? style.fgColor2 : style.fgColor,
    },
    backgroundOptions: {
      color: style.bgColor,
    },
  };
}
