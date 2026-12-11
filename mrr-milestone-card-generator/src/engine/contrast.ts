/**
 * @module engine/contrast
 * sRGB Color Parsing, WCAG 2.1 Relative Luminance, and Contrast Helpers.
 *
 * Architectural Role:
 * - Ensures every badge pill, CTA chip, monogram fallback, and custom accent hex preserves
 *   high readability against dark obsidian cards, paper light cards, and translucent overlays.
 * - Pure TypeScript (zero DOM dependency) so color invariants run cleanly in Vitest.
 */

/** Parsed 8-bit sRGB channels `[0..255]`. */
export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/**
 * Parses a `#RGB` or `#RRGGBB` hex string into `{ r, g, b }` integers (`0..255`),
 * or returns `null` when invalid.
 */
export function parseHexRgb(hex: string): RgbColor | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return {
      r: parseInt(clean[0]! + clean[0]!, 16),
      g: parseInt(clean[1]! + clean[1]!, 16),
      b: parseInt(clean[2]! + clean[2]!, 16),
    };
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

/** Formats an opaque RGBA CSS string with clamped `[0, 1]` alpha from a hex base color. */
export function hexWithAlpha(hex: string, alpha: number, fallback = '99, 102, 241'): string {
  const rgb = parseHexRgb(hex);
  const clamped = Math.max(0, Math.min(1, alpha));
  if (!rgb) return `rgba(${fallback}, ${clamped})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamped})`;
}

/**
 * Computes WCAG 2.1 relative luminance (`0.0` black .. `1.0` white) using piecewise sRGB linearization.
 */
export function relativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  const linearize = (v255: number): number => {
    const s = v255 / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(rgb.r) + 0.7152 * linearize(rgb.g) + 0.0722 * linearize(rgb.b);
}

/**
 * Computes WCAG 2.1 contrast ratio (`1.0` .. `21.0`) between two hex colors regardless of order.
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const lA = relativeLuminance(hexA);
  const lB = relativeLuminance(hexB);
  const lighter = Math.max(lA, lB);
  const darker = Math.min(lA, lB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/** Returns `#09090B` dark ink on bright fills or `#FFFFFF` ink on saturated/dark fills. */
export function getContrastingOnColor(bgHex: string): string {
  return relativeLuminance(bgHex) > 0.42 ? '#09090B' : '#FFFFFF';
}
