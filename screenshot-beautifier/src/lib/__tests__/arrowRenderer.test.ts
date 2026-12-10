import { describe, expect, it } from 'vitest';
import {
  computeArrowHead,
  computeDefaultCurvedControl,
  computeStraightMidpoint,
  snapEndpointAngle,
} from '../arrowRenderer';

describe('arrowRenderer helpers', () => {
  it('orients arrowhead tangent along control-to-end vector', () => {
    const head = computeArrowHead(100, 100, 200, 100, 4);
    expect(head.angleRad).toBeCloseTo(0, 5);
    expect(head.tipX).toBe(200);
    expect(head.leftX).toBeLessThan(200);
    expect(head.rightX).toBeLessThan(200);
  });

  it('snaps straight midpoints cleanly and curves off-axis by default', () => {
    const straight = computeStraightMidpoint(0.2, 0.2, 0.8, 0.6);
    expect(straight.controlX).toBeCloseTo(0.5, 5);
    expect(straight.controlY).toBeCloseTo(0.4, 5);

    const curved = computeDefaultCurvedControl(0.2, 0.2, 0.8, 0.2);
    expect(curved.controlY).not.toBeCloseTo(0.2, 3);
  });

  it('snaps endpoint angles cleanly to 15-degree increments', () => {
    const snapped = snapEndpointAngle(0, 0, 100, 4, 15);
    expect(Math.abs(snapped.y)).toBeLessThan(0.001);
  });
});
