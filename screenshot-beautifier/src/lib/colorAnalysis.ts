import type { ImageAnalysis, StylePreset } from '../types/studio';

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt((clean[0] ?? '0') + (clean[0] ?? '0'), 16);
    const g = parseInt((clean[1] ?? '0') + (clean[1] ?? '0'), 16);
    const b = parseInt((clean[2] ?? '0') + (clean[2] ?? '0'), 16);
    return { r, g, b };
  }
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  return {
    r: Number.isNaN(r) ? 0 : r,
    g: Number.isNaN(g) ? 0 : g,
    b: Number.isNaN(b) ? 0 : b,
  };
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return { h: h * 360, s: s * 100, l: l * 100 };
}

export function getPerceivedLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function analyzePixelData(
  data: Uint8ClampedArray,
  width: number,
  height: number
): ImageAnalysis {
  if (width <= 0 || height <= 0 || data.length < 4) {
    return {
      detectedTheme: 'dark',
      edgeColor: '#18181B',
      palette: ['#6366F1', '#3B82F6', '#8B5CF6', '#0F172A'],
    };
  }

  const topStripRows = Math.max(1, Math.min(12, Math.floor(height * 0.08)));
  let topLumSum = 0;
  let topCount = 0;

  for (let y = 0; y < topStripRows; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3] ?? 255;
      if (a < 20) continue;
      topLumSum += getPerceivedLuminance(
        data[idx] ?? 0,
        data[idx + 1] ?? 0,
        data[idx + 2] ?? 0
      );
      topCount++;
    }
  }

  const avgTopLum = topCount > 0 ? topLumSum / topCount : 40;
  const detectedTheme: 'light' | 'dark' = avgTopLum < 128 ? 'dark' : 'light';

  let edgeR = 0;
  let edgeG = 0;
  let edgeB = 0;
  let edgeCount = 0;

  const sampleBorderBand = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) * 0.04)));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const onEdge =
        x < sampleBorderBand ||
        x >= width - sampleBorderBand ||
        y < sampleBorderBand ||
        y >= height - sampleBorderBand;
      if (!onEdge) continue;
      const idx = (y * width + x) * 4;
      if ((data[idx + 3] ?? 255) < 40) continue;
      edgeR += data[idx] ?? 0;
      edgeG += data[idx + 1] ?? 0;
      edgeB += data[idx + 2] ?? 0;
      edgeCount++;
    }
  }

  const edgeColor =
    edgeCount > 0
      ? rgbToHex(edgeR / edgeCount, edgeG / edgeCount, edgeB / edgeCount)
      : detectedTheme === 'dark'
        ? '#18181B'
        : '#FFFFFF';

  const buckets = new Map<
    string,
    { weight: number; hits: number; r: number; g: number; b: number }
  >();

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] ?? 0;
    if (a < 128) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const { s, l } = rgbToHsl(r, g, b);

    const qr = Math.round(r / 36) * 36;
    const qg = Math.round(g / 36) * 36;
    const qb = Math.round(b / 36) * 36;
    const key = `${qr},${qg},${qb}`;
    const existing = buckets.get(key);
    const weight = l > 12 && l < 92 ? 1 + (s / 100) * 3 : 0.25;
    if (existing) {
      existing.weight += weight;
      existing.hits += 1;
      existing.r += r;
      existing.g += g;
      existing.b += b;
    } else {
      buckets.set(key, { weight, hits: 1, r, g, b });
    }
  }

  const distinctColors: string[] = [];
  const sortedBuckets = Array.from(buckets.values()).sort((a, b) => b.weight - a.weight);
  for (const bucket of sortedBuckets) {
    const candidate = rgbToHex(
      bucket.r / bucket.hits,
      bucket.g / bucket.hits,
      bucket.b / bucket.hits
    );
    const cRgb = hexToRgb(candidate);
    const tooClose = distinctColors.some((existing) => {
      const eRgb = hexToRgb(existing);
      const dist = Math.hypot(cRgb.r - eRgb.r, cRgb.g - eRgb.g, cRgb.b - eRgb.b);
      return dist < 48;
    });
    if (!tooClose) {
      distinctColors.push(candidate);
      if (distinctColors.length >= 4) break;
    }
  }

  const c1 = distinctColors[0] ?? '#6366F1';
  const c2 = distinctColors[1] ?? '#3B82F6';
  const c3 = distinctColors[2] ?? c1;
  const c4 = distinctColors[3] ?? edgeColor;

  return {
    detectedTheme,
    edgeColor,
    palette: [c1, c2, c3, c4],
  };
}

export function analyzeImageElement(img: CanvasImageSource, width: number, height: number): ImageAnalysis {
  const sampleW = Math.max(1, Math.min(160, Math.round(width)));
  const sampleH = Math.max(1, Math.min(160, Math.round(height)));
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return analyzePixelData(new Uint8ClampedArray(0), 0, 0);
  }
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const imageData = ctx.getImageData(0, 0, sampleW, sampleH);
  return analyzePixelData(imageData.data, sampleW, sampleH);
}

export function buildPresetFromPalette(analysis: ImageAnalysis): StylePreset {
  const [c1, c2, c3, c4] = analysis.palette;
  return {
    id: `match-shot-${c1.slice(1)}-${c2.slice(1)}`,
    name: 'Matched to Shot',
    baseColor: analysis.edgeColor,
    angleDeg: 135,
    linearStops: [c1, c2],
    shadowTint: analysis.detectedTheme === 'dark' ? '#07090F' : '#1E293B',
    meshBlobs: [
      { x: 0.16, y: 0.18, radius: 0.7, color: c1, alpha: 0.85 },
      { x: 0.85, y: 0.22, radius: 0.65, color: c2, alpha: 0.82 },
      { x: 0.78, y: 0.84, radius: 0.7, color: c3, alpha: 0.76 },
      { x: 0.22, y: 0.82, radius: 0.62, color: c4, alpha: 0.72 },
    ],
    swatchCss: `radial-gradient(circle at 20% 20%, ${c1}, transparent 62%), radial-gradient(circle at 80% 80%, ${c2}, transparent 62%), linear-gradient(135deg, ${c3}, ${c4})`,
  };
}
