import { describe, expect, it } from 'vitest';
import { createInitialStudioState } from '../../data/presets';
import {
  canvasPointToImageNormalized,
  clampCropRect,
  computeConcentricRadius,
  computeRenderLayout,
  imageNormalizedToCanvas,
} from '../geometry';

describe('geometry helpers', () => {
  it('calculates concentric nested radii accurately', () => {
    expect(computeConcentricRadius(28, 12)).toBe(16);
    expect(computeConcentricRadius(0, 12)).toBe(0);
    expect(computeConcentricRadius(12, 14)).toBe(0);
    expect(computeConcentricRadius(15, 14)).toBe(2);
  });

  it('clamps crop rectangles within unit bounds', () => {
    const clamped = clampCropRect({ x: 0.96, y: -0.2, width: 0.01, height: 1.5 });
    expect(clamped.width).toBeGreaterThanOrEqual(0.08);
    expect(clamped.x + clamped.width).toBeLessThanOrEqual(1.0001);
    expect(clamped.y).toBe(0);
    expect(clamped.height).toBe(1);
  });

  it('preserves X preset dimensions and inverse-rotates canvas points accurately', () => {
    const state = {
      ...createInitialStudioState(),
      canvasPresetId: 'x-post' as const,
      tiltDeg: 3,
    };
    const layout = computeRenderLayout(1280, 800, state);
    expect(layout.canvasWidth).toBe(1600);
    expect(layout.canvasHeight).toBe(900);

    const point = imageNormalizedToCanvas(0.35, 0.6, layout);
    const cx = layout.frameX + layout.frameWidth / 2;
    const cy = layout.frameY + layout.frameHeight / 2;
    const dx = point.x - cx;
    const dy = point.y - cy;
    const rotatedX = cx + dx * Math.cos(layout.rotationRad) - dy * Math.sin(layout.rotationRad);
    const rotatedY = cy + dx * Math.sin(layout.rotationRad) + dy * Math.cos(layout.rotationRad);

    const roundTripped = canvasPointToImageNormalized(rotatedX, rotatedY, layout);
    expect(roundTripped.x).toBeCloseTo(0.35, 4);
    expect(roundTripped.y).toBeCloseTo(0.6, 4);
  });
});
