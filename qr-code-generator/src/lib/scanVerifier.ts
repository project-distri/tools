/**
 * @module lib/scanVerifier
 * Pre-Export 6-Axis Client-Side QR Scanability Stress Engine (`jsQR` + Pixel Perturbations).
 *
 * Architectural Role:
 * - Implements the closed-loop verification discipline described in `AI QR Code Engineering Analysis.pdf`:
 *   passing a clean studio screenshot hides real-world failures caused by glossy glare, print dot gain,
 *   distance downsampling, or exhausted Reed-Solomon capacity from oversized logos/halftones.
 * - Executes pure deterministic RGBA stress passes in ~25–60ms (works identically in browser Canvas
 *   and Node Vitest buffers with zero external server or WASM network dependency):
 *   1. Clean Decode + Distance Downscale (`180px`)
 *   2. Gaussian Defocus Blur (`radius 1 + 2` pass)
 *   3. Low-Contrast Dim Lighting (`×0.42` multiplicative crush)
 *   4. Center Specular Glare + Diagonal Shadow (directly stresses Reed-Solomon capacity)
 *   5. 18° Oblique Camera Tilt (tests quiet-zone integrity)
 *   6. Structural Margin & Contrast Headroom Grade (`L/M/Q/H`, logo occlusion & quiet zone)
 */
import jsQR from 'jsqr';
import type { QrStyleConfig } from '../types/qr';
import { evaluateQrScannability } from './contrast';
import type { QrMatrixSnapshot } from './matrixAnalyzer';

/** Identifier for each of the 6 verification axes executed by `runScanStressVerification`. */
export type StressAxisId =
  | 'clean-distance'
  | 'optics-blur'
  | 'contrast-crush'
  | 'glare-shadow'
  | 'oblique-tilt'
  | 'structural-margin';

/** Machine-actionable remediation identifier applied by `App.tsx` when the user clicks a Quick Fix pill. */
export type FixActionKind =
  | 'boost-contrast'
  | 'restore-margin'
  | 'reduce-logo'
  | 'boost-ec-high'
  | 'sharpen-halftone';

/** Actionable one-click remediation button surfaced by `ScanStressPanel` when score headroom drops. */
export interface VerificationFixAction {
  id: FixActionKind;
  label: string;
}

/** Per-axis pass/fail telemetry and earned score contribution. */
export interface StressAxisResult {
  id: StressAxisId;
  label: string;
  detail: string;
  weight: number;
  passed: boolean;
  earned: number;
}

/** Aggregate 0–100 scanability stress report produced by `runScanStressVerification`. */
export interface ScanStressReport {
  score: number;
  grade: 'A' | 'B' | 'C' | 'Risk';
  summary: string;
  decodedValue: string | null;
  payloadMatched: boolean;
  axes: StressAxisResult[];
  fixes: VerificationFixAction[];
  durationMs: number;
}

/** Downsamples an RGBA square image to `targetSize × targetSize` using box averaging. */
export function downsampleRgbaNearestOrBox(
  src: Uint8ClampedArray,
  srcSize: number,
  targetSize: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(targetSize * targetSize * 4);
  const scale = srcSize / targetSize;
  for (let y = 0; y < targetSize; y++) {
    const sy0 = Math.floor(y * scale);
    const sy1 = Math.min(srcSize, Math.max(sy0 + 1, Math.floor((y + 1) * scale)));
    for (let x = 0; x < targetSize; x++) {
      const sx0 = Math.floor(x * scale);
      const sx1 = Math.min(srcSize, Math.max(sx0 + 1, Math.floor((x + 1) * scale)));
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const i = (sy * srcSize + sx) * 4;
          rSum += src[i]!;
          gSum += src[i + 1]!;
          bSum += src[i + 2]!;
          count++;
        }
      }
      const di = (y * targetSize + x) * 4;
      out[di] = Math.round(rSum / count);
      out[di + 1] = Math.round(gSum / count);
      out[di + 2] = Math.round(bSum / count);
      out[di + 3] = 255;
    }
  }
  return out;
}

/** Applies a deterministic 3×3 binomial blur pass simulating soft camera focus or ink dot gain. */
export function blurRgba3x3(src: Uint8ClampedArray, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const kernel = [1, 2, 1, 2, 4, 2, 1, 2, 1];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let kIdx = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const sy = Math.max(0, Math.min(size - 1, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const sx = Math.max(0, Math.min(size - 1, x + dx));
          const w = kernel[kIdx++]!;
          const idx = (sy * size + sx) * 4;
          r += src[idx]! * w;
          g += src[idx + 1]! * w;
          b += src[idx + 2]! * w;
        }
      }
      const di = (y * size + x) * 4;
      out[di] = r >> 4;
      out[di + 1] = g >> 4;
      out[di + 2] = b >> 4;
      out[di + 3] = 255;
    }
  }
  return out;
}

/** Crushes tonal dynamic range toward mid-gray `128` (`factor = 0.42`) to test washed prints/dim lighting. */
export function crushContrastRgba(src: Uint8ClampedArray, factor = 0.42): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    out[i] = Math.round(128 + (src[i]! - 128) * factor);
    out[i + 1] = Math.round(128 + (src[i + 1]! - 128) * factor);
    out[i + 2] = Math.round(128 + (src[i + 2]! - 128) * factor);
    out[i + 3] = 255;
  }
  return out;
}

/**
 * Overlays a localized specular glare spot + diagonal shade gradient over the inner data region
 * (deliberately off-finder) to stress-test remaining Reed-Solomon error correction margin.
 */
export function applyGlareAndShadowRgba(src: Uint8ClampedArray, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const gx = size * 0.58;
  const gy = size * 0.56;
  const radius = size * 0.14;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // Subtle uneven left-to-right lighting shadow
      const shade = 0.8 + 0.2 * (x / size);
      let r = src[i]! * shade;
      let g = src[i + 1]! * shade;
      let b = src[i + 2]! * shade;

      // Specular glare disc in central/lower-right data block
      const dist = Math.hypot(x - gx, y - gy);
      if (dist < radius) {
        const glareStrength = Math.pow(1 - dist / radius, 1.5) * 0.72;
        r = r * (1 - glareStrength) + 252 * glareStrength;
        g = g * (1 - glareStrength) + 252 * glareStrength;
        b = b * (1 - glareStrength) + 252 * glareStrength;
      }

      out[i] = Math.min(255, Math.round(r));
      out[i + 1] = Math.min(255, Math.round(g));
      out[i + 2] = Math.min(255, Math.round(b));
      out[i + 3] = 255;
    }
  }
  return out;
}

/** Rotates RGBA buffer by `angleDeg` around center while fitting the rotated diamond inside safe border padding. */
export function rotateRgbaBilinear(
  src: Uint8ClampedArray,
  size: number,
  angleDeg = 18
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const bgR = src[0] ?? 255;
  const bgG = src[1] ?? 255;
  const bgB = src[2] ?? 255;
  const rad = (-angleDeg * Math.PI) / 180;
  // Scale down cleanly by 0.72 so rotated 45° corners + quiet zone stay completely unclipped inside `size × size`
  const invScale = 1 / 0.72;
  const cos = Math.cos(rad) * invScale;
  const sin = Math.sin(rad) * invScale;
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    const dy = y - half;
    for (let x = 0; x < size; x++) {
      const dx = x - half;
      const sx = dx * cos - dy * sin + half;
      const sy = dx * sin + dy * cos + half;
      const di = (y * size + x) * 4;

      if (sx < 0 || sx >= size - 1 || sy < 0 || sy >= size - 1) {
        out[di] = bgR;
        out[di + 1] = bgG;
        out[di + 2] = bgB;
        out[di + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * size + x0) * 4;
      const i10 = (y0 * size + x0 + 1) * 4;
      const i01 = ((y0 + 1) * size + x0) * 4;
      const i11 = ((y0 + 1) * size + x0 + 1) * 4;

      for (let c = 0; c < 3; c++) {
        const top = src[i00 + c]! * (1 - fx) + src[i10 + c]! * fx;
        const bot = src[i01 + c]! * (1 - fx) + src[i11 + c]! * fx;
        out[di + c] = Math.round(top * (1 - fy) + bot * fy);
      }
      out[di + 3] = 255;
    }
  }
  return out;
}

function tryDecode(rgba: Uint8ClampedArray, size: number): string | null {
  try {
    const decoded = jsQR(rgba, size, size, { inversionAttempts: 'attemptBoth' });
    return decoded ? decoded.data : null;
  } catch {
    return null;
  }
}

/**
 * Runs all 6 scanability verification axes against a square RGBA pixel buffer and returns
 * an actionable 0–100 score, letter grade (`A | B | C | Risk`), and one-click fix suggestions.
 */
export function runScanStressVerification(
  rgba: Uint8ClampedArray,
  size: number,
  expectedUrl: string,
  style: QrStyleConfig,
  snapshot: QrMatrixSnapshot
): ScanStressReport {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const normalizedExpected = expectedUrl.trim();
  const matchesPayload = (decoded: string | null): boolean =>
    decoded !== null && (!normalizedExpected || decoded === normalizedExpected);

  // Normalize larger buffers cleanly to <= 320px for standard camera-sensor grid passes & perturbation axes
  const workSize = Math.min(size, 320);
  const workBuf = workSize === size ? rgba : downsampleRgbaNearestOrBox(rgba, size, workSize);

  // Axis 1: Native full-res / camera-sensor decode + mobile distance downscale (180px)
  const cleanDecoded = tryDecode(rgba, size) ?? tryDecode(workBuf, workSize);
  const distSize = Math.min(size, 180);
  const distDecoded = tryDecode(downsampleRgbaNearestOrBox(rgba, size, distSize), distSize);
  const cleanPassed = matchesPayload(cleanDecoded);
  const distPassed = matchesPayload(distDecoded);

  // Axis 2: Defocus / Print Dot-Gain Blur (2 passes of 3x3 binomial blur)
  const blurred = blurRgba3x3(blurRgba3x3(workBuf, workSize), workSize);
  const blurPassed = matchesPayload(tryDecode(blurred, workSize));

  // Axis 3: Low Contrast / Dim Cafe Lighting (0.42 contrast factor)
  const crushed = crushContrastRgba(workBuf, 0.42);
  const contrastCrushPassed = matchesPayload(tryDecode(crushed, workSize));

  // Axis 4: Central Glare + Shade Stress (Reed-Solomon recovery check)
  const glared = applyGlareAndShadowRgba(workBuf, workSize);
  const glarePassed = matchesPayload(tryDecode(glared, workSize));

  // Axis 5: Oblique 18-deg Camera Tilt
  const tilted = rotateRgbaBilinear(workBuf, workSize, 18);
  const tiltPassed = matchesPayload(tryDecode(tilted, workSize));

  // Axis 6: Contrast Ratio + Quiet Zone + Logo Occlusion Headroom Check
  const isPhoto = style.renderMode === 'photo';
  const contrastEval = evaluateQrScannability(
    isPhoto ? style.photoDarkTint : style.fgColor,
    isPhoto ? style.photoDarkTint : style.fgColor2,
    !isPhoto && style.fgGradientEnabled,
    isPhoto ? style.photoLightTint : style.bgColor
  );
  const hasLogo =
    style.logoMode === 'sample' ||
    (style.logoMode === 'uploaded' && Boolean(style.uploadedLogoDataUrl));
  const safeLogoMargin = !hasLogo || style.logoScale <= 0.34 || snapshot.ecLevel === 'H';
  const safeQuietMargin = style.marginPreset !== 'compact';
  const structuralOk = contrastEval.isScannable && safeLogoMargin && safeQuietMargin;

  const axes: StressAxisResult[] = [
    {
      id: 'clean-distance',
      label: 'Clean & Distance (180px)',
      detail: cleanPassed
        ? distPassed
          ? 'Instant camera lock near & far'
          : 'Clean works; slight module density from afar'
        : 'Failed base decode — raise dot contrast or aperture',
      weight: 22,
      passed: cleanPassed && distPassed,
      earned: cleanPassed ? (distPassed ? 22 : 14) : 0,
    },
    {
      id: 'optics-blur',
      label: 'Focus Blur & Ink Bleed',
      detail: blurPassed ? 'Survives defocus & print dot gain' : 'Adjacent modules blurred together',
      weight: 18,
      passed: blurPassed,
      earned: blurPassed ? 18 : 0,
    },
    {
      id: 'contrast-crush',
      label: 'Dim Light Contrast',
      detail: contrastCrushPassed ? 'Decodes cleanly under ×0.42 crush' : 'Lacks local luminance separation',
      weight: 18,
      passed: contrastCrushPassed,
      earned: contrastCrushPassed ? 18 : 0,
    },
    {
      id: 'glare-shadow',
      label: 'Glare & Error Headroom',
      detail: glarePassed
        ? `Reed-Solomon Level ${snapshot.ecLevel} (${snapshot.recoveryPct}%) held`
        : 'Error-correction headroom too thin under glare',
      weight: 18,
      passed: glarePassed,
      earned: glarePassed ? 18 : 0,
    },
    {
      id: 'oblique-tilt',
      label: '18° Camera Tilt',
      detail: tiltPassed ? 'Finder lock holds on angled scans' : 'Tilt clipped quiet margin or finders',
      weight: 14,
      passed: tiltPassed,
      earned: tiltPassed ? 14 : 0,
    },
    {
      id: 'structural-margin',
      label: 'Quiet Margin & Contrast',
      detail: structuralOk
        ? `${contrastEval.minRatio}:1 ratio · ${style.marginPreset} zone`
        : !contrastEval.isScannable
          ? `Contrast ratio ${contrastEval.minRatio}:1 < 3.5:1`
          : !safeQuietMargin
            ? 'Compact margin crowds edge scan'
            : 'Large center logo eats parity budget',
      weight: 10,
      passed: structuralOk,
      earned: structuralOk ? 10 : safeQuietMargin && contrastEval.isScannable ? 5 : 0,
    },
  ];

  let score = axes.reduce((sum, a) => sum + a.earned, 0);
  if (!cleanPassed) {
    score = Math.min(score, 25);
  } else if (!contrastEval.isScannable || !safeQuietMargin) {
    score = Math.min(score, 74);
  }

  const grade: ScanStressReport['grade'] =
    score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 55 ? 'C' : 'Risk';

  const fixes: VerificationFixAction[] = [];
  if (!contrastEval.isScannable) {
    fixes.push({ id: 'boost-contrast', label: 'Fix Contrast (High-Contrast Ink)' });
  }
  if (!safeQuietMargin || !tiltPassed) {
    fixes.push({ id: 'restore-margin', label: 'Restore 4-Module Quiet Zone' });
  }
  if (hasLogo && style.logoScale >= 0.28 && (!glarePassed || !cleanPassed || !distPassed)) {
    fixes.push({ id: 'reduce-logo', label: 'Shrink Logo to 26%' });
  }
  if (snapshot.ecLevel !== 'H' && (!glarePassed || isPhoto)) {
    fixes.push({ id: 'boost-ec-high', label: 'Set Error Correction H (30%)' });
  }
  if (isPhoto && (!cleanPassed || !blurPassed || !contrastCrushPassed)) {
    fixes.push({ id: 'sharpen-halftone', label: 'Strengthen Halftone Dot Aperture' });
  }

  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const summary =
    grade === 'A'
      ? `Passed all stress checks (${score}/100) — safe for print & mobile.`
      : grade === 'B'
        ? `Solid readability (${score}/100) — minor sensitivity in harsh light.`
        : grade === 'C'
          ? `Borderline headroom (${score}/100) — apply recommended fixes before printing.`
          : cleanPassed
            ? `Fragile scanability (${score}/100) — likely to fail in real-world lighting.`
            : 'Code could not be reliably decoded — increase contrast or dot scale immediately.';

  return {
    score,
    grade,
    summary,
    decodedValue: cleanDecoded,
    payloadMatched: cleanPassed,
    axes,
    fixes,
    durationMs: Math.max(1, Math.round(endedAt - startedAt)),
  };
}
