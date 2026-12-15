/**
 * @module __tests__/matrixAnalyzer
 * Unit tests for ISO/IEC 18004 matrix version sizing, sacred cell classification,
 * error correction resolution, and long-UTM density warnings.
 */
import { describe, expect, it } from 'vitest';
import { createInitialToolState } from '../../data/presets';
import { analyzeQrMatrix, resolveEffectiveEcLevel } from '../matrixAnalyzer';

describe('matrixAnalyzer ISO/IEC 18004 analysis', () => {
  it('computes exact module dimensions (21 + 4*(V-1)) and classifies sacred patterns', () => {
    const snap = analyzeQrMatrix('https://distridash.com', 'M');
    expect(snap.moduleCount).toBe(21 + 4 * (snap.version - 1));
    expect(snap.roles[0]?.[0]).toBe('finder');
    expect(snap.roles[snap.moduleCount - 1]?.[0]).toBe('finder');
    expect(snap.roles[0]?.[snap.moduleCount - 1]).toBe('finder');
    expect(snap.roles[7]?.[7]).toBe('separator');
    expect(snap.roles[6]?.[8]).toBe('timing');
  });

  it('detects version growth and dense tier when long UTM tags are appended', () => {
    const shortSnap = analyzeQrMatrix('https://qrc-ai.com/76xMa', 'H');
    const utmSnap = analyzeQrMatrix(
      'https://distridash.com/pricing?utm_source=conference_booth_eu&utm_medium=printed_flyer&utm_campaign=saas_launch_q4_2026&utm_content=hero_table_card',
      'H'
    );

    expect(shortSnap.version).toBeLessThanOrEqual(4);
    expect(utmSnap.version).toBeGreaterThanOrEqual(7);
    expect(utmSnap.recommendedMinPrintCm).toBeGreaterThan(shortSnap.recommendedMinPrintCm);
    expect(utmSnap.densityTier).not.toBe('crisp');
  });

  it('automatically promotes error correction level to H when logo or Photo QR is enabled', () => {
    const base = createInitialToolState().style;
    expect(resolveEffectiveEcLevel('auto', base)).toBe('M');
    expect(resolveEffectiveEcLevel('auto', { ...base, logoMode: 'sample' })).toBe('H');
    expect(resolveEffectiveEcLevel('auto', { ...base, renderMode: 'photo' })).toBe('H');
    expect(resolveEffectiveEcLevel('L', { ...base, logoMode: 'sample' })).toBe('L');
  });
});
