/**
 * @module lib/qrOptions
 * Classic Vector `qr-code-styling` Configuration Builder.
 *
 * Architectural Role:
 * - Maps studio `QrStyleConfig` tokens (colors, 45° gradients, dot/corner geometry, quiet-zone margin,
 *   center logo padding, and Reed-Solomon error correction via `resolveEffectiveEcLevel`) into
 *   validated `qr-code-styling` `Options` for SVG preview and PNG/SVG export.
 */
import type { Options } from 'qr-code-styling';
import type { MarginPreset, QrStyleConfig } from '../types/qr';
import { createSampleCenterLogoDataUrl } from './logoLoader';
import { resolveEffectiveEcLevel } from './matrixAnalyzer';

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
      color: style.fgGradientEnabled ? style.fgColor2 : style.fgColor,
    },
    backgroundOptions: {
      color: style.bgColor,
    },
  };
}
