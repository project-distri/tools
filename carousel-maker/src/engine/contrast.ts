import type { ContrastAuditReport } from '../types/carousel';

export function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const rgb = parseHexRgb(hex) ?? { r: 255, g: 255, b: 255 };
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }

  return { h: h * 360, s: s * 100, l: l * 100 };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hNorm = ((h % 360) + 360) % 360 / 360;
  const sNorm = Math.max(0, Math.min(100, s)) / 100;
  const lNorm = Math.max(0, Math.min(100, l)) / 100;

  if (sNorm === 0) {
    const v = Math.round(lNorm * 255);
    return rgbToHex(v, v, v);
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = lNorm < 0.5 ? lNorm * (1 + sNorm) : lNorm + sNorm - lNorm * sNorm;
  const p = 2 * lNorm - q;
  return rgbToHex(
    hue2rgb(p, q, hNorm + 1 / 3) * 255,
    hue2rgb(p, q, hNorm) * 255,
    hue2rgb(p, q, hNorm - 1 / 3) * 255
  );
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  const toLin = (c: number) => {
    const srgb = c / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(rgb.r) + 0.7152 * toLin(rgb.g) + 0.0722 * toLin(rgb.b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const brightest = Math.max(lumA, lumB);
  const darkest = Math.min(lumA, lumB);
  return (brightest + 0.05) / (darkest + 0.05);
}

export function auditBrandContrast(
  textColor: string,
  backgroundColor: string,
  surfaceColor: string
): ContrastAuditReport {
  const textOnBgRatio = Number(contrastRatio(textColor, backgroundColor).toFixed(2));
  const textOnSurfaceRatio = Number(contrastRatio(textColor, surfaceColor).toFixed(2));
  const minRatio = Math.min(textOnBgRatio, textOnSurfaceRatio);
  return {
    textOnBgRatio,
    textOnSurfaceRatio,
    minRatio,
    passesWcagAa: minRatio >= 4.5,
  };
}

/**
 * Shifts text lightness away from both background and surface luminance while preserving hue
 * until WCAG 4.5:1 AA legibility is met on both surfaces. Also ensures accentColor stays visible.
 */
export function autoFixBrandContrast(input: {
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  accentColor: string;
}): {
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  accentColor: string;
} {
  const bgLum = relativeLuminance(input.backgroundColor);
  const surfLum = relativeLuminance(input.surfaceColor);
  const avgLum = (bgLum + surfLum) / 2;
  const textHsl = hexToHsl(input.textColor);

  const pickBestLightness = (
    targetHsl: { h: number; s: number; l: number },
    surfaces: string[],
    minTarget: number
  ): string => {
    // Search moving outward toward high-contrast dark or bright polarity depending on background luminance
    const preferLightText = avgLum < 0.35;
    let bestHex = preferLightText ? '#F8FAFC' : '#111827';
    let bestRatio = 0;

    for (let step = 0; step <= 100; step += 2) {
      const candidateL = preferLightText ? 98 - step * 0.45 : 6 + step * 0.45;
      const candidate = hslToHex(targetHsl.h, Math.min(targetHsl.s, 30), candidateL);
      const minR = Math.min(...surfaces.map((s) => contrastRatio(candidate, s)));
      if (minR >= minTarget) {
        return candidate;
      }
      if (minR > bestRatio) {
        bestRatio = minR;
        bestHex = candidate;
      }
    }

    // Fallback pure extreme if hue/saturation still came up slightly short
    const lightExtreme = '#F8FAFC';
    const darkExtreme = '#0F172A';
    const lightMin = Math.min(...surfaces.map((s) => contrastRatio(lightExtreme, s)));
    const darkMin = Math.min(...surfaces.map((s) => contrastRatio(darkExtreme, s)));
    if (lightMin >= darkMin && lightMin > bestRatio) return lightExtreme;
    if (darkMin > bestRatio) return darkExtreme;
    return bestHex;
  };

  const fixedText = pickBestLightness(
    textHsl,
    [input.backgroundColor, input.surfaceColor],
    7.0
  );

  // Also ensure accentColor meets at least 3.8:1 large/UI contrast on both backgrounds
  const accentHsl = hexToHsl(input.accentColor);
  let fixedAccent = input.accentColor;
  if (
    Math.min(
      contrastRatio(input.accentColor, input.backgroundColor),
      contrastRatio(input.accentColor, input.surfaceColor)
    ) < 3.8
  ) {
    const preferBright = avgLum < 0.35;
    for (let l = preferBright ? 58 : 42; preferBright ? l <= 88 : l >= 18; l += preferBright ? 3 : -3) {
      const cand = hslToHex(accentHsl.h, Math.max(60, accentHsl.s), l);
      const r = Math.min(
        contrastRatio(cand, input.backgroundColor),
        contrastRatio(cand, input.surfaceColor)
      );
      if (r >= 4.2) {
        fixedAccent = cand;
        break;
      }
    }
  }

  return {
    backgroundColor: input.backgroundColor,
    surfaceColor: input.surfaceColor,
    textColor: fixedText,
    accentColor: fixedAccent,
  };
}
