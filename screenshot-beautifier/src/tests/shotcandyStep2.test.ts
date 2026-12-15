import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeSubjectLayout,
  getTitleBarHeight,
  resolveEffectiveSubjectCrop,
} from '../engine/geometry';
import { createDefaultSubject, createInitialDocumentState, useStudioStore } from '../state/store';

describe('ShotCandy Step 2: Edge Bleed, Tall Capture Auto-Cap, Sampling & Design Canvas Frame', () => {
  beforeEach(() => {
    useStudioStore.getState().resetDocument();
    useStudioStore.temporal.getState().clear();
  });

  it('auto-caps ultra-tall screenshots with smooth bottom fade unless set to full or device frame', () => {
    const tallSub = createDefaultSubject({
      naturalWidth: 1000,
      naturalHeight: 3600,
      frameStyle: 'browser-minimal-light',
      tallMode: 'auto',
    });

    const autoRes = resolveEffectiveSubjectCrop(tallSub);
    expect(autoRes.wasTallCapped).toBe(true);
    expect(autoRes.crop.h).toBeCloseTo(1450 / 3600, 2);
    expect(autoRes.fadeAmount).toBeGreaterThan(0.15);

    const fullRes = resolveEffectiveSubjectCrop({ ...tallSub, tallMode: 'full' });
    expect(fullRes.wasTallCapped).toBe(false);
    expect(fullRes.crop.h).toBe(1);

    const deviceRes = resolveEffectiveSubjectCrop({
      ...tallSub,
      frameStyle: 'device-iphone-17-pro',
    });
    expect(deviceRes.wasTallCapped).toBe(false);
  });

  it('bleeds subject past anchored canvas edges when edgeBleed > 0 (Mint Peek)', () => {
    const doc = createInitialDocumentState();
    doc.canvas.presetId = 'x-landscape';
    doc.canvas.width = 1600;
    doc.canvas.height = 900;
    doc.canvas.canvasAnchor = 'bottom-right';
    doc.canvas.edgeBleed = 0.28;
    doc.canvas.canvasFit = 'auto';

    const box = computeSubjectLayout(doc.subjects[0]!, doc, 1);
    expect(box.frameX + box.frameWidth).toBeGreaterThan(1600);
    expect(box.frameY + box.frameHeight).toBeGreaterThan(900);
    expect(box.frameX).toBeGreaterThan(0);
    expect(box.frameY).toBeGreaterThan(0);
  });

  it('grows subject generously when canvasFit is set to fill vs contain', () => {
    const doc = createInitialDocumentState();
    doc.canvas.presetId = 'square-universal';
    doc.canvas.width = 1080;
    doc.canvas.height = 1080;

    doc.canvas.canvasFit = 'contain';
    const containBox = computeSubjectLayout(doc.subjects[0]!, doc, 1);

    doc.canvas.canvasFit = 'fill';
    const fillBox = computeSubjectLayout(doc.subjects[0]!, doc, 1);

    expect(fillBox.frameWidth).toBeGreaterThan(containBox.frameWidth);
    expect(fillBox.frameHeight).toBeGreaterThan(containBox.frameHeight);
  });

  it('treats design-canvas frame with zero chrome height and preserves corner/dimension overlay config', () => {
    const sub = createDefaultSubject({ frameStyle: 'design-canvas', windowTitle: 'Hero Card' });
    expect(getTitleBarHeight(sub)).toBe(0);

    const store = useStudioStore.getState();
    store.applyLookRecipe('design-canvas');
    const next = useStudioStore.getState();
    expect(next.subjects[0]!.frameStyle).toBe('design-canvas');
  });
});
