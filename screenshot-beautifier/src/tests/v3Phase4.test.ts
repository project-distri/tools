import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSubjectLayout } from '../engine/geometry';
import { getProgressiveBlurAlphaMaskStops } from '../engine/redaction';
import { computeStrokeBoundingBox, drawAnnotationLayer } from '../engine/renderer2d';
import { createInitialDocumentState, useStudioStore } from '../state/store';
import type { AnnotationLayer } from '../types/studio';

describe('v3 Phase 4: Highlighter, Pen, Speech Callouts & Progressive Blur', () => {
  beforeEach(() => {
    useStudioStore.getState().resetDocument();
    useStudioStore.temporal.getState().clear();
  });

  it('computes accurate bounding boxes for freehand highlighter & pen polylines', () => {
    const bounds = computeStrokeBoundingBox([
      { x: 0.2, y: 0.3 },
      { x: 0.55, y: 0.32 },
      { x: 0.4, y: 0.48 },
    ]);
    expect(bounds.x).toBeCloseTo(0.2, 5);
    expect(bounds.y).toBeCloseTo(0.3, 5);
    expect(bounds.w).toBeCloseTo(0.35, 5);
    expect(bounds.h).toBeCloseTo(0.18, 5);

    const flatLine = computeStrokeBoundingBox([
      { x: 0.1, y: 0.5 },
      { x: 0.7, y: 0.5 },
    ]);
    // Enforces clickable minimum hit height on horizontal straight highlights
    expect(flatLine.h).toBeGreaterThanOrEqual(0.025);
    expect(flatLine.w).toBeCloseTo(0.6, 5);
  });

  it('renders highlighter curves, pen paths, and speech callout bubbles with tails cleanly', () => {
    const doc = createInitialDocumentState();
    const box = computeSubjectLayout(doc.subjects[0]!, doc, 1);

    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      globalAlpha: 1,
      strokeStyle: '#000',
      fillStyle: '#fff',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetY: 0,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
    } as unknown as CanvasRenderingContext2D;

    const hl: AnnotationLayer = {
      id: 'hl-1',
      name: 'Highlighter',
      type: 'highlighter',
      zPlacement: 'above',
      visible: true,
      locked: false,
      points: [
        { x: 0.15, y: 0.2 },
        { x: 0.35, y: 0.22 },
        { x: 0.65, y: 0.21 },
      ],
      color: '#FACC15',
      strokeWidth: 24,
      opacity: 0.38,
    };

    const callout: AnnotationLayer = {
      id: 'cal-1',
      name: 'Bubble',
      type: 'callout',
      zPlacement: 'above',
      visible: true,
      locked: false,
      x: 0.2,
      y: 0.2,
      w: 0.24,
      h: 0.1,
      tipX: 0.35,
      tipY: 0.42,
      text: 'Zero backend!',
      color: '#09090B',
      backgroundFill: '#FFFFFF',
    };

    drawAnnotationLayer(ctx, hl, box, new Map());
    expect(ctx.quadraticCurveTo).toHaveBeenCalled();
    expect(ctx.stroke).toHaveBeenCalled();

    drawAnnotationLayer(ctx, callout, box, new Map());
    expect(ctx.fill).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith(
      'Zero backend!',
      expect.any(Number),
      expect.any(Number),
      expect.any(Number)
    );
  });

  it('produces symmetric gradient mask stops for progressive edge blur presets', () => {
    expect(getProgressiveBlurAlphaMaskStops('none')).toHaveLength(0);
    const bottom = getProgressiveBlurAlphaMaskStops('bottom-up');
    expect(bottom[0]!.alpha).toBe(0);
    expect(bottom[bottom.length - 1]!.alpha).toBe(1);

    const top = getProgressiveBlurAlphaMaskStops('top-down');
    expect(top[0]!.alpha).toBe(1);
    expect(top[top.length - 1]!.alpha).toBe(0);

    const radial = getProgressiveBlurAlphaMaskStops('radial');
    expect(radial.length).toBeGreaterThanOrEqual(4);
  });

  it('adds and updates highlighter/callout layers in the reactive studio store', () => {
    const store = useStudioStore.getState();
    store.addLayer({
      id: 'c1',
      name: 'Callout',
      type: 'callout',
      zPlacement: 'above',
      visible: true,
      locked: false,
      x: 0.2,
      y: 0.2,
      w: 0.24,
      h: 0.1,
      tipX: 0.3,
      tipY: 0.4,
      text: 'Hello',
      color: '#09090B',
      backgroundFill: '#FFFFFF',
    });
    store.updateLayer('c1', { tipX: 0.45, tipY: 0.52 });
    const layer = useStudioStore.getState().layers.find((l) => l.id === 'c1');
    expect(layer?.type === 'callout' && layer.tipX).toBe(0.45);
  });
});
