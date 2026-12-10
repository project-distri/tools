import { describe, expect, it } from 'vitest';
import {
  clampCrop,
  computeBezierMidpoint,
  computeChordBezierControl,
  computeConcentricRadius,
  computeCurveOffsetFromMidpoint,
  computeSubjectLayout,
  traceSquircleRect,
} from '../engine/geometry';
import { createInitialDocumentState } from '../state/store';

describe('Geometry, Concentric Curves & 1:1 Pixel-Exact Math', () => {
  it('computes exact inner concentric radius inside border and inset padding', () => {
    expect(computeConcentricRadius(20, 6, 0)).toBe(14);
    expect(computeConcentricRadius(18, 12, 2)).toBe(4);
    expect(computeConcentricRadius(10, 14, 0)).toBe(0);
    expect(computeConcentricRadius(0, 8, 0)).toBe(0);
  });

  it('round-trips chord-relative arrow bezier curvature cleanly', () => {
    const x1 = 120;
    const y1 = 180;
    const x2 = 640;
    const y2 = 420;
    const targetOffset = -0.35;
    const { cx, cy } = computeChordBezierControl(x1, y1, x2, y2, targetOffset);
    const { mx, my } = computeBezierMidpoint(x1, y1, cx, cy, x2, y2);
    const recovered = computeCurveOffsetFromMidpoint(x1, y1, x2, y2, mx, my);
    expect(recovered).toBeCloseTo(targetOffset, 5);
  });

  it('clamps crop rectangles within [0, 1] respecting minimum span', () => {
    const out = clampCrop({ x: -0.2, y: 0.9, w: 0.5, h: 0.4 });
    expect(out.x).toBe(0);
    expect(out.w).toBe(0.5);
    expect(out.y + out.h).toBeLessThanOrEqual(1);
    const tiny = clampCrop({ x: 0.5, y: 0.5, w: 0.001, h: 0.001 });
    expect(tiny.w).toBeGreaterThanOrEqual(0.05);
    expect(tiny.h).toBeGreaterThanOrEqual(0.05);
  });

  it('activates Pixel-Exact 1:1 mode on native Auto canvas when upright without tilt', () => {
    const doc = createInitialDocumentState();
    doc.canvas.presetId = 'auto';
    const sub = doc.subjects[0]!;
    sub.position.scale = 1;
    sub.tiltX = 0;
    sub.tiltY = 0;
    sub.rotationDeg = 0;

    const layout1x = computeSubjectLayout(sub, doc, 1);
    expect(layout1x.isPixelExactEligible).toBe(true);
    expect(Math.round(layout1x.imageWidth)).toBe(sub.naturalWidth);

    // 3D tilt or rotation disables 1:1 blitting cleanly
    sub.tiltY = -12;
    const layoutTilted = computeSubjectLayout(sub, doc, 1);
    expect(layoutTilted.isPixelExactEligible).toBe(false);
  });

  it('preserves authentic vertical iPhone physical frame proportions even for wide screenshots', () => {
    const doc = createInitialDocumentState();
    doc.subjects[0]!.frameStyle = 'device-iphone-17-pro';
    doc.subjects[0]!.naturalWidth = 1600;
    doc.subjects[0]!.naturalHeight = 1000;

    const layout = computeSubjectLayout(doc.subjects[0]!, doc, 1);
    expect(layout.frameWidth).toBeLessThan(layout.frameHeight);
    expect(layout.frameWidth / layout.frameHeight).toBeCloseTo(1300 / 2700, 2);
    expect(layout.imageWidth).toBeCloseTo(layout.screenWidth, 1);
    expect(layout.imageHeight).toBeLessThan(layout.screenHeight);
  });

  it('adds generous translucent rim bezel inset for glass and liquid border treatments', () => {
    const doc = createInitialDocumentState();
    doc.subjects[0]!.frameStyle = 'macos-dark';
    doc.subjects[0]!.borderTreatment = 'liquid';
    doc.subjects[0]!.borderWidth = 2;
    const layout = computeSubjectLayout(doc.subjects[0]!, doc, 1);
    expect(layout.insetLeft).toBeGreaterThan(10);
  });

  it('expands bezier corner shoulders noticeably as squircle smoothing increases from 0 to 0.6', () => {
    const captureCurves = (smoothing: number) => {
      const beziers: number[][] = [];
      const mockCtx = {
        moveTo: () => {},
        lineTo: () => {},
        bezierCurveTo: (...args: number[]) => {
          beziers.push(args);
        },
        closePath: () => {},
      } as unknown as CanvasRenderingContext2D;
      traceSquircleRect(mockCtx, 0, 0, 400, 300, 32, smoothing);
      return beziers;
    };

    const roundBeziers = captureCurves(0);
    const squircleBeziers = captureCurves(0.6);
    expect(roundBeziers.length).toBe(4);
    expect(squircleBeziers.length).toBe(4);
    // First top-right corner end X should pull inward further at 60% squircle curvature
    expect(squircleBeziers[0]![0]).toBeGreaterThan(roundBeziers[0]![0]!);
    expect(squircleBeziers[0]![1]).toBe(0);
  });
});
