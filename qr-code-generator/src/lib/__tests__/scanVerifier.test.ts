/**
 * @module __tests__/scanVerifier
 * End-to-end pure-buffer tests exercising real `jsQR` decoding across all 6 stress axes,
 * low-contrast failure fix generation, Photo QR SVG wrapping, and hash state stripping.
 */
import { describe, expect, it } from 'vitest';
import { createInitialToolState } from '../../data/presets';
import { buildEmbeddedPhotoQrSvgString } from '../halftoneQrRenderer';
import { analyzeQrMatrix, rasterizeMatrixToRgba } from '../matrixAnalyzer';
import { runScanStressVerification } from '../scanVerifier';
import { encodeStateToHash } from '../storage';

describe('6-axis jsQR closed-loop stress verifier', () => {
  it('passes all 6 stress axes (Grade A) on high-contrast crisp QR matrices', () => {
    const targetUrl = 'https://distridash.com/demo';
    const initial = createInitialToolState();
    const snapshot = analyzeQrMatrix(targetUrl, 'M');
    const rgba = rasterizeMatrixToRgba(snapshot, 320, [9, 9, 11], [255, 255, 255], 4);

    const report = runScanStressVerification(rgba, 320, targetUrl, initial.style, snapshot);

    expect(report.payloadMatched).toBe(true);
    expect(report.decodedValue).toBe(targetUrl);
    expect(report.axes).toHaveLength(6);
    expect(report.score).toBeGreaterThanOrEqual(90);
    expect(report.grade).toBe('A');
    expect(report.fixes).toHaveLength(0);
  });

  it('flags washed low-contrast palettes and emits actionable boost-contrast quick fix', () => {
    const targetUrl = 'https://distridash.com/launch';
    const base = createInitialToolState();
    const brokenStyle = {
      ...base.style,
      fgColor: '#fef08a',
      bgColor: '#ffffff',
      marginPreset: 'compact' as const,
    };
    const snapshot = analyzeQrMatrix(targetUrl, 'M');
    const rgba = rasterizeMatrixToRgba(snapshot, 320, [254, 240, 138], [255, 255, 255], 2);

    const report = runScanStressVerification(rgba, 320, targetUrl, brokenStyle, snapshot);

    expect(report.score).toBeLessThan(75);
    expect(report.fixes.some((f) => f.id === 'boost-contrast')).toBe(true);
    expect(report.fixes.some((f) => f.id === 'restore-margin')).toBe(true);
  });
});

describe('Photo QR SVG wrapping and hash bookmark sanitization', () => {
  it('wraps rasterized Photo QR PNG data URLs cleanly inside a scaled SVG container', () => {
    const svg = buildEmbeddedPhotoQrSvgString('data:image/png;base64,ABC123', 1024);
    expect(svg).toContain('width="1024"');
    expect(svg).toContain('href="data:image/png;base64,ABC123"');
  });

  it('strips oversized photoDataUrl blobs from #s= bookmark URLs cleanly', () => {
    const state = createInitialToolState();
    state.style.renderMode = 'photo';
    state.style.photoDataUrl = `data:image/png;base64,${'A'.repeat(4000)}`;
    const hash = encodeStateToHash(state);
    expect(hash.startsWith('#s=')).toBe(true);
    expect(hash.length).toBeLessThan(1200);
  });
});
