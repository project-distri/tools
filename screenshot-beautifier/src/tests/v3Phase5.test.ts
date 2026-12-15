import { describe, expect, it, vi } from 'vitest';
import { buildBatchItemVirtualDoc } from '../engine/batchExport';
import { renderScene } from '../engine/renderer2d';
import { createDefaultSubject, createInitialDocumentState } from '../state/store';
import type { BatchItemConfig } from '../types/studio';

describe('v3 Phase 5: Batch Header Captions & Multi Before/After Polish', () => {
  it('promotes Batch Queue item captions into non-overlapping top Poster Headers', () => {
    const doc = createInitialDocumentState();
    const item: BatchItemConfig = {
      id: 'b1',
      assetId: 'sample-dashboard',
      filename: 'hero-screen.png',
      naturalWidth: 1600,
      naturalHeight: 1000,
      declaredPpi: 144,
      crop: { x: 0, y: 0, w: 1, h: 1 },
      included: true,
      caption: 'Real-Time Attribution Engine',
    };

    const virtualDoc = buildBatchItemVirtualDoc(doc, item);
    expect(virtualDoc.header?.enabled).toBe(true);
    expect(virtualDoc.header?.layout).toBe('top');
    expect(virtualDoc.header?.headline).toBe('Real-Time Attribution Engine');
    expect(virtualDoc.subjects[0]!.id).toBe('b1');
  });

  it('draws BEFORE and AFTER comparison badges and vertical divider in Multi Before/After mode', () => {
    const doc = createInitialDocumentState();
    doc.mode = 'multi';
    doc.multiLayout = 'before-after';
    doc.subjects = [
      createDefaultSubject({ id: 's1', name: 'Before' }),
      createDefaultSubject({ id: 's2', name: 'After' }),
      createDefaultSubject({ id: 's3', name: 'ExtraIgnored' }),
    ];

    const grad = { addColorStop: vi.fn() };
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn((s: string) => ({ width: s.length * 7 })),
      drawImage: vi.fn(),
      createRadialGradient: vi.fn(() => grad),
      createLinearGradient: vi.fn(() => grad),
      fillStyle: '#000',
      strokeStyle: '#000',
      font: '',
      lineWidth: 1,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      textAlign: 'left',
      textBaseline: 'top',
    } as unknown as CanvasRenderingContext2D;

    const { multiBoxes } = renderScene(ctx, doc, new Map(), { fastMode: true });
    expect(multiBoxes).toHaveLength(2);
    expect(ctx.fillText).toHaveBeenCalledWith('BEFORE', expect.any(Number), expect.any(Number));
    expect(ctx.fillText).toHaveBeenCalledWith('AFTER', expect.any(Number), expect.any(Number));
    expect(ctx.setLineDash).toHaveBeenCalledWith([6, 6]);
  });
});
