/**
 * @module camera-ai/guidedMatteCpu
 *
 * Fast color-guided hairline filter (`RADIUS = 3`, `EPSILON = 0.0001`, 3x3 cofactor inverse)
 * and bounded foreground color unmixing (`[-0.25, +0.25]`) at bounded working resolution
 * (`<= 480 px`), powering crisp DSLR bokeh blur, transparent background cutout, and custom
 * backdrop replacement seamlessly across both WebGPU and WebGL2/Canvas2D renderers.
 */

export const GUIDED_RADIUS = 3;
export const GUIDED_EPSILON = 0.0001;
export const MATTE_LOW = 0.25;
export const MATTE_HIGH = 0.9;
export const UNMIX_MAX_SHIFT = 0.25;

/** Computes bounded color-guided working dimensions (`<= 480 px` longest side). */
export function computeGuidedWorkingDimensions(
  srcWidth: number,
  srcHeight: number,
  maxSide = 480
): { width: number; height: number } {
  const longest = Math.max(1, srcWidth, srcHeight);
  const scale = Math.min(1, maxSide / longest);
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale)),
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Applies local color-guided linear ridge regression `(a * I + b)` to snap a coarse neural
 * mask to crisp hairline and shoulder color transitions without smeared low-res stairstepping.
 */
export function applyColorGuidedFilter(
  rgba: Uint8ClampedArray | Uint8Array,
  coarseMask: Float32Array,
  width: number,
  height: number,
  radius = GUIDED_RADIUS,
  epsilon = GUIDED_EPSILON,
  edgeSoftness = 0.5
): Float32Array {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    return new Float32Array(0);
  }
  const safeW = Math.floor(width);
  const safeH = Math.floor(height);
  const total = safeW * safeH;
  if (rgba.length < total * 4 || coarseMask.length < total) {
    return new Float32Array(total);
  }
  width = safeW;
  height = safeH;
  const out = new Float32Array(total);
  const r = Number.isFinite(radius) ? Math.max(1, Math.floor(radius)) : GUIDED_RADIUS;
  epsilon = Number.isFinite(epsilon) && epsilon > 0 ? epsilon : GUIDED_EPSILON;
  const safeSoft = Number.isFinite(edgeSoftness) ? clamp01(edgeSoftness) : 0.5;
  const softSpan = Math.max(0.15, (MATTE_HIGH - MATTE_LOW) * (0.5 + safeSoft));
  const low = Math.max(0.05, 0.55 - softSpan * 0.5);
  const high = Math.min(0.98, low + softSpan);

  // Store linear coefficients (ar, ag, ab, b) per pixel in compact interleaved buffer
  const coeffs = new Float32Array(total * 4);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height - 1, y + r);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width - 1, x + r);

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumP = 0;
      let sumRR = 0;
      let sumGG = 0;
      let sumBB = 0;
      let sumRG = 0;
      let sumRB = 0;
      let sumGB = 0;
      let sumRP = 0;
      let sumGP = 0;
      let sumBP = 0;
      let count = 0;

      for (let wy = y0; wy <= y1; wy++) {
        const row = wy * width;
        for (let wx = x0; wx <= x1; wx++) {
          const i = row + wx;
          const off = i * 4;
          const cr = rgba[off]! / 255;
          const cg = rgba[off + 1]! / 255;
          const cb = rgba[off + 2]! / 255;
          const p = coarseMask[i]!;

          sumR += cr;
          sumG += cg;
          sumB += cb;
          sumP += p;
          sumRR += cr * cr;
          sumGG += cg * cg;
          sumBB += cb * cb;
          sumRG += cr * cg;
          sumRB += cr * cb;
          sumGB += cg * cb;
          sumRP += cr * p;
          sumGP += cg * p;
          sumBP += cb * p;
          count += 1;
        }
      }

      const invN = 1 / Math.max(1, count);
      const mr = sumR * invN;
      const mg = sumG * invN;
      const mb = sumB * invN;
      const mp = sumP * invN;

      const rr = sumRR * invN - mr * mr + epsilon;
      const gg = sumGG * invN - mg * mg + epsilon;
      const bb = sumBB * invN - mb * mb + epsilon;
      const rg = sumRG * invN - mr * mg;
      const rb = sumRB * invN - mr * mb;
      const gb = sumGB * invN - mg * mb;

      const cmR = sumRP * invN - mr * mp;
      const cmG = sumGP * invN - mg * mp;
      const cmB = sumBP * invN - mb * mp;

      const cRR = gg * bb - gb * gb;
      const cRG = rb * gb - rg * bb;
      const cRB = rg * gb - rb * gg;
      const cGG = rr * bb - rb * rb;
      const cGB = rb * rg - rr * gb;
      const cBB = rr * gg - rg * rg;
      const det = rr * cRR + rg * cRG + rb * cRB;
      const invDet = Math.abs(det) > 1e-12 ? 1 / det : 0;

      const ar = (cRR * cmR + cRG * cmG + cRB * cmB) * invDet;
      const ag = (cRG * cmR + cGG * cmG + cGB * cmB) * invDet;
      const ab = (cRB * cmR + cGB * cmG + cBB * cmB) * invDet;
      const bCoef = mp - (ar * mr + ag * mg + ab * mb);

      const idx4 = (y * width + x) * 4;
      coeffs[idx4] = ar;
      coeffs[idx4 + 1] = ag;
      coeffs[idx4 + 2] = ab;
      coeffs[idx4 + 3] = bCoef;
    }
  }

  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const cr = rgba[off]! / 255;
    const cg = rgba[off + 1]! / 255;
    const cb = rgba[off + 2]! / 255;
    const raw = coeffs[off]! * cr + coeffs[off + 1]! * cg + coeffs[off + 2]! * cb + coeffs[off + 3]!;
    out[i] = smoothstep(low, high, raw);
  }

  return out;
}

/**
 * Computes bounded wall-color unmixing on translucent hair/shoulder edge pixels so old room
 * tones do not bleed into transparent cutouts or replaced backdrops (`[-0.25, +0.25]`).
 */
export function unmixForegroundEdgeColor(
  fgRgb01: [number, number, number],
  bgRgb01: [number, number, number],
  alpha: number
): [number, number, number] {
  if (alpha <= 0.01 || alpha >= 0.99) return fgRgb01;
  const edgeBlend = smoothstep(0.2, 0.6, alpha);
  const res: [number, number, number] = [fgRgb01[0], fgRgb01[1], fgRgb01[2]];
  for (let c = 0; c < 3; c++) {
    const unmixed = (fgRgb01[c]! - (1 - alpha) * bgRgb01[c]!) / alpha;
    const shift = Math.max(
      -UNMIX_MAX_SHIFT,
      Math.min(UNMIX_MAX_SHIFT, unmixed - fgRgb01[c]!)
    );
    res[c] = clamp01(fgRgb01[c]! + shift * edgeBlend);
  }
  return res;
}
