export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return {
      r: parseInt((clean[0] ?? '0') + (clean[0] ?? '0'), 16),
      g: parseInt((clean[1] ?? '0') + (clean[1] ?? '0'), 16),
      b: parseInt((clean[2] ?? '0') + (clean[2] ?? '0'), 16),
    };
  }
  return {
    r: parseInt(clean.slice(0, 2) || '00', 16) || 0,
    g: parseInt(clean.slice(2, 4) || '00', 16) || 0,
    b: parseInt(clean.slice(4, 6) || '00', 16) || 0,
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
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }

  return { h: h * 360, s: s * 100, l: l * 100 };
}

export function relativeLuminance(r: number, g: number, b: number): number {
  const srgb = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0]! + 0.7152 * srgb[1]! + 0.0722 * srgb[2]!;
}

export function contrastRatio(rgb1: { r: number; g: number; b: number }, rgb2: { r: number; g: number; b: number }): number {
  const l1 = relativeLuminance(rgb1.r, rgb1.g, rgb1.b);
  const l2 = relativeLuminance(rgb2.r, rgb2.g, rgb2.b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function colorDistance(
  a: [number, number, number],
  b: [number, number, number]
): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Median-Cut color quantization (~128x128 input -> 8 buckets -> top 6 swatches ranked by chroma + area)
 */
export function extractMedianCutPalette(
  data: Uint8ClampedArray,
  count = 6
): string[] {
  const pixels: Array<[number, number, number]> = [];
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) < 128) continue;
    pixels.push([data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0]);
  }

  if (pixels.length === 0) {
    return ['#6366F1', '#3B82F6', '#8B5CF6', '#34D399', '#F59E0B', '#0F172A'].slice(0, count);
  }

  const splitBucket = (bucket: Array<[number, number, number]>): Array<Array<[number, number, number]>> => {
    if (bucket.length <= 1) return [bucket];
    let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
    for (const [r, g, b] of bucket) {
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (g < minG) minG = g;
      if (g > maxG) maxG = g;
      if (b < minB) minB = b;
      if (b > maxB) maxB = b;
    }
    const rRange = maxR - minR;
    const gRange = maxG - minG;
    const bRange = maxB - minB;
    const ch = rRange >= gRange && rRange >= bRange ? 0 : gRange >= bRange ? 1 : 2;
    bucket.sort((a, b) => a[ch] - b[ch]);
    const mid = Math.floor(bucket.length / 2);
    return [bucket.slice(0, mid), bucket.slice(mid)];
  };

  let buckets: Array<Array<[number, number, number]>> = [pixels];
  while (buckets.length < 8) {
    buckets.sort((a, b) => b.length - a.length);
    const largest = buckets.shift();
    if (!largest || largest.length <= 1) {
      if (largest) buckets.push(largest);
      break;
    }
    const [left, right] = splitBucket(largest);
    if (left && left.length > 0) buckets.push(left);
    if (right && right.length > 0) buckets.push(right);
  }

  const scored = buckets
    .filter((b) => b.length > 0)
    .map((bucket) => {
      let sr = 0, sg = 0, sb = 0;
      for (const [r, g, b] of bucket) {
        sr += r;
        sg += g;
        sb += b;
      }
      const r = sr / bucket.length;
      const g = sg / bucket.length;
      const b = sb / bucket.length;
      const { s, l } = rgbToHsl(r, g, b);
      const chromaBoost = l > 10 && l < 92 ? 1 + (s / 100) * 2.4 : 0.35;
      const score = bucket.length * chromaBoost;
      return { hex: rgbToHex(r, g, b), score, rgb: [r, g, b] as [number, number, number] };
    })
    .sort((a, b) => b.score - a.score);

  const unique: string[] = [];
  for (const item of scored) {
    const close = unique.some((u) => {
      const rgb = hexToRgb(u);
      return colorDistance(item.rgb, [rgb.r, rgb.g, rgb.b]) < 36;
    });
    if (!close) {
      unique.push(item.hex);
      if (unique.length >= count) break;
    }
  }

  while (unique.length < count && scored[0]) {
    unique.push(scored[unique.length % scored.length]!.hex);
  }

  return unique;
}

export interface AutoBalanceResult {
  canBalance: boolean;
  borderColor: string;
  inset: { top: number; right: number; bottom: number; left: number; fill: string };
}

/**
 * Xnapper-style Auto-Balance corner + inward scanline detector (Section 5.4)
 */
export function detectAutoBalanceInsets(
  data: Uint8ClampedArray,
  width: number,
  height: number
): AutoBalanceResult {
  const fallback: AutoBalanceResult = {
    canBalance: false,
    borderColor: '#18181B',
    inset: { top: 0, right: 0, bottom: 0, left: 0, fill: '#18181B' },
  };
  if (width < 12 || height < 12 || data.length < width * height * 4) return fallback;

  const pxAt = (x: number, y: number): [number, number, number] => {
    const idx = (y * width + x) * 4;
    return [data[idx] ?? 0, data[idx + 1] ?? 0, data[idx + 2] ?? 0];
  };

  const corners: Array<[number, number, number]> = [
    pxAt(0, 0),
    pxAt(width - 1, 0),
    pxAt(0, height - 1),
    pxAt(width - 1, height - 1),
  ];

  // Check if at least 3 corners lie within Euclidean RGB distance 18
  let matchRef: [number, number, number] | null = null;
  for (const candidate of corners) {
    const matches = corners.filter((c) => colorDistance(c, candidate) <= 18).length;
    if (matches >= 3) {
      matchRef = candidate;
      break;
    }
  }

  const ref = matchRef ?? corners[0]!;
  const borderColor = rgbToHex(ref[0], ref[1], ref[2]);
  if (!matchRef) {
    return { ...fallback, borderColor, inset: { top: 0, right: 0, bottom: 0, left: 0, fill: borderColor } };
  }

  let mTop = 0;
  for (let y = 0; y < Math.floor(height * 0.4); y++) {
    let diff = 0;
    for (let x = 0; x < width; x++) {
      if (colorDistance(pxAt(x, y), ref) > 22) diff++;
    }
    if (diff / width > 0.02) break;
    mTop++;
  }

  let mBottom = 0;
  for (let y = height - 1; y >= Math.floor(height * 0.6); y--) {
    let diff = 0;
    for (let x = 0; x < width; x++) {
      if (colorDistance(pxAt(x, y), ref) > 22) diff++;
    }
    if (diff / width > 0.02) break;
    mBottom++;
  }

  let mLeft = 0;
  for (let x = 0; x < Math.floor(width * 0.4); x++) {
    let diff = 0;
    for (let y = 0; y < height; y++) {
      if (colorDistance(pxAt(x, y), ref) > 22) diff++;
    }
    if (diff / height > 0.02) break;
    mLeft++;
  }

  let mRight = 0;
  for (let x = width - 1; x >= Math.floor(width * 0.6); x--) {
    let diff = 0;
    for (let y = 0; y < height; y++) {
      if (colorDistance(pxAt(x, y), ref) > 22) diff++;
    }
    if (diff / height > 0.02) break;
    mRight++;
  }

  const shortSide = Math.min(width, height);
  const M = Math.min(Math.max(mTop, mRight, mBottom, mLeft), Math.round(0.06 * shortSide));

  return {
    canBalance: true,
    borderColor,
    inset: {
      top: Math.max(0, M - mTop),
      right: Math.max(0, M - mRight),
      bottom: Math.max(0, M - mBottom),
      left: Math.max(0, M - mLeft),
      fill: borderColor,
    },
  };
}

export function sampleTopScanlineColor(data: Uint8ClampedArray, width: number, height: number): {
  avgHex: string;
  isDark: boolean;
} {
  if (width <= 0 || height <= 0 || data.length < 4) {
    return { avgHex: '#18191D', isDark: true };
  }
  const rows = Math.max(1, Math.min(4, height));
  let sr = 0, sg = 0, sb = 0, count = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if ((data[idx + 3] ?? 255) < 40) continue;
      sr += data[idx] ?? 0;
      sg += data[idx + 1] ?? 0;
      sb += data[idx + 2] ?? 0;
      count++;
    }
  }
  if (count === 0) return { avgHex: '#18191D', isDark: true };
  const r = sr / count;
  const g = sg / count;
  const b = sb / count;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { avgHex: rgbToHex(r, g, b), isDark: lum < 128 };
}

export function analyzeImageSource(
  source: CanvasImageSource,
  width: number,
  height: number
): {
  swatches: string[];
  topBarColor: string;
  isDarkTop: boolean;
  autoBalance: AutoBalanceResult;
} {
  const sampleW = Math.max(1, Math.min(128, Math.round(width)));
  const sampleH = Math.max(1, Math.min(128, Math.round(height)));
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      swatches: ['#6366F1', '#3B82F6', '#8B5CF6', '#34D399', '#F59E0B', '#0F172A'],
      topBarColor: '#18191D',
      isDarkTop: true,
      autoBalance: {
        canBalance: false,
        borderColor: '#18181B',
        inset: { top: 0, right: 0, bottom: 0, left: 0, fill: '#18181B' },
      },
    };
  }
  ctx.drawImage(source, 0, 0, sampleW, sampleH);
  const imageData = ctx.getImageData(0, 0, sampleW, sampleH);
  const swatches = extractMedianCutPalette(imageData.data, 6);
  const top = sampleTopScanlineColor(imageData.data, sampleW, sampleH);
  const autoBalance = detectAutoBalanceInsets(imageData.data, sampleW, sampleH);

  // Scale normalized 128px-grid AutoBalance margins back up proportionally to logical px
  const scaleFactor = Math.max(1, Math.min(width, height) / Math.min(sampleW, sampleH));
  return {
    swatches,
    topBarColor: top.avgHex,
    isDarkTop: top.isDark,
    autoBalance: {
      ...autoBalance,
      inset: {
        top: Math.round(autoBalance.inset.top * scaleFactor),
        right: Math.round(autoBalance.inset.right * scaleFactor),
        bottom: Math.round(autoBalance.inset.bottom * scaleFactor),
        left: Math.round(autoBalance.inset.left * scaleFactor),
        fill: autoBalance.inset.fill,
      },
    },
  };
}

/**
 * Measures worst-case contrast ratio of foreground text color against underlying rendered canvas pixels
 */
export function measureWorstPixelWcagContrast(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fgHex: string,
  pillHex?: string | null
): number {
  const fgRgb = hexToRgb(fgHex);
  if (pillHex) {
    return Number(contrastRatio(fgRgb, hexToRgb(pillHex)).toFixed(2));
  }
  try {
    const sx = Math.max(0, Math.floor(x));
    const sy = Math.max(0, Math.floor(y));
    const sw = Math.max(1, Math.min(200, Math.ceil(w)));
    const sh = Math.max(1, Math.min(200, Math.ceil(h)));
    const data = ctx.getImageData(sx, sy, sw, sh).data;
    let worst = 21;
    const step = Math.max(4, Math.floor((data.length / 4) / 64) * 4);
    for (let i = 0; i < data.length; i += step) {
      const ratio = contrastRatio(fgRgb, {
        r: data[i] ?? 0,
        g: data[i + 1] ?? 0,
        b: data[i + 2] ?? 0,
      });
      if (ratio < worst) worst = ratio;
    }
    return Number(worst.toFixed(2));
  } catch {
    return 4.5;
  }
}
