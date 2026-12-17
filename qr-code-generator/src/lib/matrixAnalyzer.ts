/**
 * @module lib/matrixAnalyzer
 * ISO/IEC 18004 QR Matrix Extractor, Sacred Geometry Classifier & Print Density Advisor.
 *
 * Architectural Role:
 * - Converts any destination URL into its exact binary `boolean[][]` matrix using `qrcode-generator`,
 *   tagging which cells belong to "sacred geometry" (corner finder patterns, separators, timing tracks,
 *   alignment patterns, dark module, format/version strips) vs flexible encoded data cells.
 * - Reports QR Version (`1..40`), exact grid size (`21 + 4*(V-1)`), Error Correction recovery budget,
 *   and minimum safe physical print width in cm to survive CMYK dot gain and mobile focus limits.
 */
import qrcode from 'qrcode-generator';
import type { QrErrorCorrectionSetting, QrStyleConfig, ResolvedEcLevel } from '../types/qr';

/** ISO/IEC 18004 nominal data codeword recovery capacity by error correction level. */
export const EC_RECOVERY_PERCENT: Record<ResolvedEcLevel, number> = {
  L: 7,
  M: 15,
  Q: 25,
  H: 30,
};

/** Physical print / matrix density classification for user guidance. */
export type MatrixDensityTier = 'crisp' | 'balanced' | 'dense';

/** Sacred cell classification mirroring ISO/IEC 18004 structural anatomy. */
export type ModuleRole = 'finder' | 'separator' | 'timing' | 'alignment' | 'format' | 'data';

/** Complete structural, capacity, and print-sizing snapshot of an ISO/IEC 18004 QR matrix. */
export interface QrMatrixSnapshot {
  version: number;
  moduleCount: number;
  ecLevel: ResolvedEcLevel;
  recoveryPct: number;
  payloadLength: number;
  isUppercaseAlphanumericEligible: boolean;
  densityTier: MatrixDensityTier;
  densityLabel: string;
  recommendedMinPrintCm: number;
  matrix: boolean[][];
  roles: ModuleRole[][];
}

/**
 * Computes effective error correction level:
 * - Center logo or Photo QR halftone mode defaults to `'H'` (30%) or `'Q'` (25%) for resilience.
 * - Standard vector mode without center occlusion defaults to `'M'` (15%) to keep modules coarse.
 */
export function resolveEffectiveEcLevel(
  setting: QrErrorCorrectionSetting,
  style: Pick<QrStyleConfig, 'renderMode' | 'logoMode' | 'uploadedLogoDataUrl'>
): ResolvedEcLevel {
  if (setting !== 'auto') {
    return setting;
  }
  const hasCenterLogo =
    style.logoMode === 'sample' ||
    (style.logoMode === 'uploaded' && Boolean(style.uploadedLogoDataUrl));
  if (hasCenterLogo) {
    return 'H';
  }
  if (style.renderMode === 'photo') {
    return 'H';
  }
  return 'M';
}

/** Alignment pattern center coordinates defined by ISO/IEC 18004 Table E.1 (Versions 2..40). */
function getAlignmentPositions(version: number, size: number): number[] {
  if (version <= 1) return [];
  const count = Math.floor(version / 7) + 2;
  const first = 6;
  const last = size - 7;
  if (count === 2) return [first, last];
  const step = Math.ceil((last - first) / (count - 1));
  const evenStep = step % 2 === 1 ? step + 1 : step;
  const coords: number[] = [first];
  for (let i = count - 2; i >= 1; i--) {
    coords.splice(1, 0, last - i * evenStep);
  }
  coords.push(last);
  return coords;
}

/** Classifies every `(r, c)` cell as sacred function pattern vs encoded data module. */
function buildSacredRoleMap(version: number, size: number): ModuleRole[][] {
  const roles: ModuleRole[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 'data' as ModuleRole)
  );

  const markRect = (r0: number, c0: number, h: number, w: number, role: ModuleRole) => {
    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        if (r >= 0 && r < size && c >= 0 && c < size) {
          roles[r]![c] = role;
        }
      }
    }
  };

  // 1. Three 7x7 corner finder patterns + 1-module white separators
  markRect(0, 0, 8, 8, 'separator');
  markRect(0, size - 8, 8, 8, 'separator');
  markRect(size - 8, 0, 8, 8, 'separator');

  markRect(0, 0, 7, 7, 'finder');
  markRect(0, size - 7, 7, 7, 'finder');
  markRect(size - 7, 0, 7, 7, 'finder');

  // 2. 15-bit BCH format info strips adjacent to separators
  for (let i = 0; i <= 8; i++) {
    if (roles[8]?.[i] === 'data') roles[8]![i] = 'format';
    if (roles[i]?.[8] === 'data') roles[i]![8] = 'format';
  }
  for (let i = size - 8; i < size; i++) {
    if (roles[8]?.[i] === 'data') roles[8]![i] = 'format';
    if (roles[i]?.[8] === 'data') roles[i]![8] = 'format';
  }
  // Dark fixed module + version 7+ 6x3 version information blocks
  if (roles[size - 8]?.[8] === 'data') roles[size - 8]![8] = 'format';
  if (version >= 7) {
    markRect(0, size - 11, 6, 3, 'format');
    markRect(size - 11, 0, 3, 6, 'format');
  }

  // 3. Alternating timing tracks along row 6 and column 6
  for (let i = 8; i < size - 8; i++) {
    roles[6]![i] = 'timing';
    roles[i]![6] = 'timing';
  }

  // 4. 5x5 Alignment patterns (skipping overlaps with corner finders)
  const alignCoords = getAlignmentPositions(version, size);
  for (const ar of alignCoords) {
    for (const ac of alignCoords) {
      const overlapsFinder =
        (ar <= 8 && ac <= 8) ||
        (ar <= 8 && ac >= size - 9) ||
        (ar >= size - 9 && ac <= 8);
      if (!overlapsFinder) {
        markRect(ar - 2, ac - 2, 5, 5, 'alignment');
      }
    }
  }

  return roles;
}

/**
 * Generates and inspects the exact ISO/IEC 18004 matrix for the given URL/text and EC level.
 */
export function analyzeQrMatrix(data: string, ecLevel: ResolvedEcLevel): QrMatrixSnapshot {
  const payload = data.trim() || 'https://yourdomain.com';
  let qr = qrcode(0, ecLevel);
  try {
    qr.addData(payload);
    qr.make();
  } catch {
    // Fallback for extremely long payloads (> Level H byte capacity): drop cleanly to Level M/L
    const fallbackEc: ResolvedEcLevel = ecLevel === 'H' ? 'Q' : ecLevel === 'Q' ? 'M' : 'L';
    qr = qrcode(0, fallbackEc);
    qr.addData(payload.slice(0, 1200));
    qr.make();
  }

  const moduleCount = qr.getModuleCount();
  const version = Math.max(1, Math.round((moduleCount - 17) / 4));
  const matrix: boolean[][] = Array.from({ length: moduleCount }, (_, r) =>
    Array.from({ length: moduleCount }, (_, c) => qr.isDark(r, c))
  );
  const roles = buildSacredRoleMap(version, moduleCount);

  // Alphanumeric mode accepts 0-9, A-Z, space, and $ % * + - . / : (saves ~31% matrix area)
  const isUppercaseAlphanumericEligible = /^[0-9A-Z $%*+\-./:]+$/.test(payload);

  // Recommend physical print size keeping >= 0.45mm per module (ISO/IEC 15415 consumer cam safety)
  const recommendedMinPrintCm = Number(((moduleCount + 8) * 0.055).toFixed(1));

  let densityTier: MatrixDensityTier = 'crisp';
  let densityLabel = 'Ultra Coarse · Easy Scan';
  if (version >= 8) {
    densityTier = 'dense';
    densityLabel = 'Dense Grid · Print Larger';
  } else if (version >= 4) {
    densityTier = 'balanced';
    densityLabel = 'Medium Density · Balanced';
  }

  return {
    version,
    moduleCount,
    ecLevel,
    recoveryPct: EC_RECOVERY_PERCENT[ecLevel],
    payloadLength: payload.length,
    isUppercaseAlphanumericEligible,
    densityTier,
    densityLabel,
    recommendedMinPrintCm,
    matrix,
    roles,
  };
}

/**
 * Pure TypeScript matrix-to-RGBA rasterizer (zero DOM Canvas dependency) used by unit tests
 * and fallback headless stress verification.
 */
export function rasterizeMatrixToRgba(
  snapshot: QrMatrixSnapshot,
  sizePx: number,
  fgRgb: [number, number, number] = [9, 9, 11],
  bgRgb: [number, number, number] = [255, 255, 255],
  quietModules = 4
): Uint8ClampedArray {
  const totalCells = snapshot.moduleCount + quietModules * 2;
  const data = new Uint8ClampedArray(sizePx * sizePx * 4);
  for (let y = 0; y < sizePx; y++) {
    const r = Math.floor((y / sizePx) * totalCells) - quietModules;
    for (let x = 0; x < sizePx; x++) {
      const c = Math.floor((x / sizePx) * totalCells) - quietModules;
      const isDark =
        r >= 0 &&
        r < snapshot.moduleCount &&
        c >= 0 &&
        c < snapshot.moduleCount &&
        Boolean(snapshot.matrix[r]?.[c]);
      const [cr, cg, cb] = isDark ? fgRgb : bgRgb;
      const idx = (y * sizePx + x) * 4;
      data[idx] = cr;
      data[idx + 1] = cg;
      data[idx + 2] = cb;
      data[idx + 3] = 255;
    }
  }
  return data;
}
