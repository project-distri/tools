/**
 * @module lib/contrast
 * WCAG 2.1 Relative Luminance, Hex Parsing, and QR Scanability Contrast Checker.
 *
 * Architectural Role:
 * - Evaluates worst-case contrast across solid or two-stop gradient QR foreground inks
 *   against the background/quiet-zone plate, flagging ratios below 3.5:1 before export.
 */
export interface QrContrastCheck {
  minRatio: number;
  isScannable: boolean;
  isInverted: boolean;
  warning: string | null;
}

/** Parses `#RGB` or `#RRGGBB` hex strings into 8-bit `[r, g, b]` tuples, or `null` if malformed. */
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
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

/** Computes WCAG 2.1 relative luminance (`0` black .. `1` white) via piecewise sRGB linearization. */
export function getRelativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  return 0.2126 * channelLum(rgb[0]) + 0.7152 * channelLum(rgb[1]) + 0.0722 * channelLum(rgb[2]);
}

/** Computes symmetric WCAG contrast ratio (`1..21`) between two hex colors. */
export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Checks whether foreground modules have enough contrast against the background for reliable camera scans.
 */
export function evaluateQrScannability(
  fgColor: string,
  fgColor2: string,
  fgGradientEnabled: boolean,
  bgColor: string
): QrContrastCheck {
  const ratio1 = getContrastRatio(fgColor, bgColor);
  const ratio2 = fgGradientEnabled ? getContrastRatio(fgColor2, bgColor) : ratio1;
  const minRatio = Number(Math.min(ratio1, ratio2).toFixed(1));

  const bgLum = getRelativeLuminance(bgColor);
  const fgLum = getRelativeLuminance(fgColor);
  const isInverted = fgLum > bgLum;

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
