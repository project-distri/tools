export interface ContrastEvaluation {
  ratio: number;
  level: 'AAA' | 'AA' | 'Low';
  isReadable: boolean;
}

/**
 * Parses a #RGB or #RRGGBB hex string into RGB channels [0..255].
 */
export function parseHexRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = parseInt(cleaned.charAt(0) + cleaned.charAt(0), 16);
    const g = parseInt(cleaned.charAt(1) + cleaned.charAt(1), 16);
    const b = parseInt(cleaned.charAt(2) + cleaned.charAt(2), 16);
    return [r, g, b];
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

function channelLuminance(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) {
    return 0;
  }
  const [r, g, b] = rgb;
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/**
 * Computes WCAG 2.1 contrast ratio between two hex colors (1 to 21).
 */
export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Determines whether a hex background color is dark enough to need light foreground ink.
 */
export function isDarkColor(hex: string): boolean {
  return getRelativeLuminance(hex) < 0.35;
}

/**
 * Evaluates minimum readability across solid or two-stop gradient backgrounds.
 */
export function evaluateCardContrast(
  bgColor1: string,
  bgColor2: string,
  textColor: string,
  useTwoColors: boolean
): ContrastEvaluation {
  const ratio1 = getContrastRatio(bgColor1, textColor);
  const ratio2 = useTwoColors ? getContrastRatio(bgColor2, textColor) : ratio1;
  const minRatio = Math.min(ratio1, ratio2);

  if (minRatio >= 7) {
    return { ratio: Number(minRatio.toFixed(1)), level: 'AAA', isReadable: true };
  }
  if (minRatio >= 4.5) {
    return { ratio: Number(minRatio.toFixed(1)), level: 'AA', isReadable: true };
  }
  return { ratio: Number(minRatio.toFixed(1)), level: 'Low', isReadable: minRatio >= 3 };
}
