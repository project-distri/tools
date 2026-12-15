/**
 * Perceptual OKLab Color Quantization Engine
 *
 * Role in DistriDash Screenshot Beautifier:
 * Reduces an arbitrary RGBA screenshot pixel buffer down to `k` perceptually distinct
 * color clusters sorted by pixel weight in the uniform OKLab color space.
 *
 * Architectural pipeline position:
 * Called by `extractPalette()` (`src/engine/palette/extract.ts`) after downsampling
 * imported screenshot pixel buffers.
 *
 * Algorithm & invariants:
 * 1. **5-bit RGB histogram (`histogramBins`)**: Aggregates opaque pixels (`alpha >= alphaThreshold`)
 *    into `32,768` (`32^3`) quantized buckets while accumulating exact unquantized channel sums
 *    so each occupied bucket computes an accurate sub-bucket mean OKLab color.
 * 2. **Deterministic k-means++ seeding**: Anchors centroid 0 on the single heaviest bucket and
 *    selects each subsequent seed maximizing `sqrt(weight) * minDistance^2` (no Math.random),
 *    guaranteeing identical clusters across runs and browser engines.
 * 3. **Weighted Lloyd refinement & JND merge**: Iterates up to `maxIterations` until cluster
 *    assignments converge, then merges perceptually indistinguishable clusters closer than
 *    `mergeDistance` (default `0.035` OKLab ΔE) via weighted centroid averaging.
 *
 * Primary exports:
 * {@link Cluster}, {@link QuantizeOptions}, {@link histogramBins}, {@link quantize}.
 */
import { type OKLab, deltaE, oklabToRgb, rgbToOklab, toHex } from "../math/color";

/** Weighted color cluster produced by {@link quantize}. */
export interface Cluster {
  /** Cluster centroid in perceptual OKLab coordinates. */
  lab: OKLab;
  /** Fraction of total non-transparent pixels belonging to this cluster in `(0, 1]`. */
  weight: number;
  /** Gamut-clamped sRGB hex representation (`#rrggbb`) of `lab`. */
  hex: string;
}

/** Tuning parameters for {@link quantize}. */
export interface QuantizeOptions {
  /** Target maximum number of output clusters before perceptual merging (default `10`). */
  k?: number;
  /** Minimum alpha byte `[0..255]` required for a pixel to be included (default `128`). */
  alphaThreshold?: number;
  /** Maximum Lloyd refinement iterations before stopping (default `24`). */
  maxIterations?: number;
  /** Perceptual OKLab ΔE distance below which neighboring clusters merge (default `0.035`). */
  mergeDistance?: number;
}

interface Bin {
  lab: OKLab;
  w: number;
}

/**
 * Compress an RGBA pixel buffer into a sparse histogram of populated 5-bit-per-channel
 * RGB bins converted to perceptual OKLab using exact per-bin channel averages.
 *
 * @param data Flat RGBA `Uint8ClampedArray` pixel buffer.
 * @param alphaThreshold Minimum alpha channel `[0..255]` to include a pixel (default `128`).
 * @returns Non-empty weighted OKLab histogram bins.
 */
export function histogramBins(data: Uint8ClampedArray, alphaThreshold = 128): Bin[] {
  // 32 × 32 × 32 = 32,768 bins bounds peak memory and runtime regardless of source resolution.
  const count = new Uint32Array(32768);
  const sr = new Float64Array(32768);
  const sg = new Float64Array(32768);
  const sb = new Float64Array(32768);
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) < alphaThreshold) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const idx = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    count[idx] = (count[idx] ?? 0) + 1;
    sr[idx] = (sr[idx] ?? 0) + r;
    sg[idx] = (sg[idx] ?? 0) + g;
    sb[idx] = (sb[idx] ?? 0) + b;
  }
  const bins: Bin[] = [];
  for (let i = 0; i < 32768; i++) {
    const n = count[i] ?? 0;
    if (!n) continue;
    // Average the true 8-bit RGB values accumulated in this bin before converting to OKLab.
    bins.push({ lab: rgbToOklab((sr[i] ?? 0) / n, (sg[i] ?? 0) / n, (sb[i] ?? 0) / n), w: n });
  }
  return bins;
}

/** Squared Euclidean distance in OKLab space (avoids `Math.sqrt` inside inner loops). */
function dist2(a: OKLab, b: OKLab): number {
  const dL = a.L - b.L;
  const da = a.a - b.a;
  const db = a.b - b.b;
  return dL * dL + da * da + db * db;
}

/**
 * Quantize an RGBA pixel buffer into dominant perceptual OKLab color {@link Cluster}s
 * ordered from highest pixel weight to lowest.
 *
 * @param data Flat RGBA `Uint8ClampedArray` pixel buffer.
 * @param opts Optional cluster count, alpha cutoff, iteration limit, and merge threshold.
 * @returns Sorted array of color clusters (empty when all pixels fall below `alphaThreshold`).
 */
export function quantize(data: Uint8ClampedArray, opts: QuantizeOptions = {}): Cluster[] {
  const k = opts.k ?? 10;
  const bins = histogramBins(data, opts.alphaThreshold ?? 128);
  if (bins.length === 0) return [];
  const total = bins.reduce((s, b) => s + b.w, 0);

  // Deterministic seeding: pick the heaviest bin first, then greedily maximize sqrt(w) * minDist^2
  // so small vibrant UI accents can still surface without noisy single-pixel outliers dominating.
  const centroids: OKLab[] = [];
  let heaviest = bins[0]!;
  for (const b of bins) if (b.w > heaviest.w) heaviest = b;
  centroids.push({ ...heaviest.lab });
  const minD = bins.map((b) => dist2(b.lab, heaviest.lab));

  while (centroids.length < Math.min(k, bins.length)) {
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < bins.length; i++) {
      const score = Math.sqrt(bins[i]!.w) * (minD[i] ?? 0);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0 || bestScore < 1e-9) break;
    const c = bins[best]!.lab;
    centroids.push({ ...c });
    for (let i = 0; i < bins.length; i++) {
      minD[i] = Math.min(minD[i] ?? Infinity, dist2(bins[i]!.lab, c));
    }
  }

  // Weighted Lloyd k-means refinement in OKLab until convergence or `maxIterations`.
  const assign = new Int32Array(bins.length);
  const maxIt = opts.maxIterations ?? 24;
  for (let it = 0; it < maxIt; it++) {
    let changed = 0;
    for (let i = 0; i < bins.length; i++) {
      let bestJ = 0;
      let bestD = Infinity;
      for (let j = 0; j < centroids.length; j++) {
        const d = dist2(bins[i]!.lab, centroids[j]!);
        if (d < bestD) {
          bestD = d;
          bestJ = j;
        }
      }
      if (assign[i] !== bestJ || it === 0) {
        if (assign[i] !== bestJ) changed++;
        assign[i] = bestJ;
      }
    }
    const acc = centroids.map(() => ({ L: 0, a: 0, b: 0, w: 0 }));
    for (let i = 0; i < bins.length; i++) {
      const a = acc[assign[i]!]!;
      const b = bins[i]!;
      a.L += b.lab.L * b.w;
      a.a += b.lab.a * b.w;
      a.b += b.lab.b * b.w;
      a.w += b.w;
    }
    for (let j = 0; j < centroids.length; j++) {
      const a = acc[j]!;
      if (a.w > 0) centroids[j] = { L: a.L / a.w, a: a.a / a.w, b: a.b / a.w };
    }
    if (it > 0 && changed === 0) break;
  }

  const weights = new Float64Array(centroids.length);
  for (let i = 0; i < bins.length; i++) {
    const idx = assign[i] ?? 0;
    weights[idx] = (weights[idx] ?? 0) + bins[i]!.w;
  }

  let clusters = centroids
    .map((lab, j) => ({ lab, weight: (weights[j] ?? 0) / total }))
    .filter((c) => c.weight > 0);

  // Merge clusters closer than the perceptual JND threshold (`mergeDistance`) into the heavier neighbor.
  const mergeD = opts.mergeDistance ?? 0.035;
  clusters.sort((a, b) => b.weight - a.weight);
  const merged: { lab: OKLab; weight: number }[] = [];
  for (const c of clusters) {
    const target = merged.find((m) => deltaE(m.lab, c.lab) < mergeD);
    if (target) {
      const w = target.weight + c.weight;
      target.lab = {
        L: (target.lab.L * target.weight + c.lab.L * c.weight) / w,
        a: (target.lab.a * target.weight + c.lab.a * c.weight) / w,
        b: (target.lab.b * target.weight + c.lab.b * c.weight) / w,
      };
      target.weight = w;
    } else {
      merged.push({ lab: { ...c.lab }, weight: c.weight });
    }
  }
  clusters = merged.sort((a, b) => b.weight - a.weight || a.lab.L - b.lab.L);
  return clusters.map((c) => ({ ...c, hex: toHex(oklabToRgb(c.lab)) }));
}
