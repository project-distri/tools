/**
 * @module lib/contrast
 * WCAG Relative Luminance & QR Module Contrast Guardrails.
 *
 * Architectural Role:
 * - Evaluates foreground-to-background luminance separation (including both endpoints of
 *   dual-stop linear gradients) so stylized QR palettes stay readable by phone cameras.
 * - Consumed live by `QrControls.tsx`, `QrPreviewStage.tsx`, and Axis 6 of `scanVerifier.ts`.
 */

/** Result of evaluating QR foreground/background contrast and polarity inversion. */
export interface QrContrastCheck {
  /** Worst-case contrast ratio across active foreground colors, rounded to 1 decimal place. */
  minRatio: number;
  /** `true` when `minRatio >= 3.5` (minimum threshold for reliable camera binarization). */
  isScannable: boolean;
  /** `true` when foreground ink is brighter than the background (light-on-dark card mode). */
  isInverted: boolean;
  /** Human-readable low-contrast warning, or `null` when contrast is safe. */
  warning: string | null;
}

/**
 * Parses a 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hex color string into `0..255` RGB channels.
 * Returns `null` if the string is not a valid 3- or 6-digit hex color.
 */
export function parseHexRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return [
      parseInt(cleaned.charAt(0) + cleaned.charAt(0), 16),
      parseInt(cleaned.charAt(1) + cleaned.charAt(1), 16),
      parseInt(cleaned.charAt(2) + cleaned.charAt(2), 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  return null;
}

function channelLum(channel255: number): number {
  const srgb = channel255 / 255;
  // Standard WCAG 2.x piecewise sRGB-to-linear transfer curve
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

/** Computes WCAG relative luminance (`0` black to `1` white) for a hex color; invalid hex defaults to `0`. */
export function getRelativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  return 0.2126 * channelLum(rgb[0]) + 0.7152 * channelLum(rgb[1]) + 0.0722 * channelLum(rgb[2]);
}

/** Computes the symmetric WCAG contrast ratio (`1..21`) between two hex colors. */
export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Checks whether foreground modules have enough contrast against the background for reliable camera scans.
 * Evaluates both `fgColor` and `fgColor2` when `fgGradientEnabled` is active and flags ratios `< 3.5:1`.
 */
export function evaluateQrScannability(
  fgColor: string,
  fgColor2: string,
  fgGradientEnabled: boolean,
  bgColor: string
): QrContrastCheck {
  const ratio1 = getContrastRatio(fgColor, bgColor);
  // Gradient QR codes fail wherever the weakest gradient stop washes into the background
  const ratio2 = fgGradientEnabled ? getContrastRatio(fgColor2, bgColor) : ratio1;
  const minRatio = Number(Math.min(ratio1, ratio2).toFixed(1));

  const bgLum = getRelativeLuminance(bgColor);
  const fgLum = getRelativeLuminance(fgColor);
  const isInverted = fgLum > bgLum;

  // QR modules tolerate slightly lower contrast than body text (3.5:1 vs 4.5:1) because finders use large 7x7 blocks
  if (minRatio < 3.5) {
    return {
      minRatio,
      isScannable: false,
      isInverted,
      warning: `Low contrast (${minRatio}:1) — phone cameras may struggle to scan this QR code.`,
    };
  }

  return {
    minRatio,
    isScannable: true,
    isInverted,
    warning: null,
  };
}
