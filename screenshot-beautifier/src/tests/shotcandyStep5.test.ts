import { beforeEach, describe, expect, it } from 'vitest';
import { computeMultiSlotSpecs } from '../engine/renderer2d';
import {
  collectReferencedAssetIds,
  parseStudioProjectJson,
  serializeStudioProject,
} from '../engine/projectSerializer';
import { createInitialDocumentState, useStudioStore } from '../state/store';
import {
  applyMotionEasing,
  applyMotionLoopPhase,
  computeMotionFrameTransform,
} from '../workers/video.worker';

describe('ShotCandy Step 5: Overlap/Hero/Cascade Multi-Layouts, Motion Curves, and .studio.json Portability', () => {
  beforeEach(() => {
    useStudioStore.getState().resetDocument();
    useStudioStore.temporal.getState().clear();
  });

  it('positions hero centerpieces in front with symmetrical side companions and proper painter z-order', () => {
    const heroSpecs = computeMultiSlotSpecs('hero', 3, 40, 40, 1520, 820);
    expect(heroSpecs.length).toBe(3);
    const center = heroSpecs[0]!;
    const left = heroSpecs[1]!;
    const right = heroSpecs[2]!;

    expect(center.z).toBeGreaterThan(left.z);
    expect(center.z).toBeGreaterThan(right.z);
    expect(center.slotW).toBeGreaterThan(left.slotW);
    expect(left.slotX).toBeLessThan(center.slotX);
    expect(right.slotX).toBeGreaterThan(center.slotX);
  });

  it('staggers overlap and cascade slots with front-to-back z stacking', () => {
    const overlap = computeMultiSlotSpecs('overlap', 2, 40, 40, 1520, 820);
    expect(overlap[0]!.z).toBeGreaterThan(overlap[1]!.z);

    const cascade = computeMultiSlotSpecs('cascade', 4, 40, 40, 1520, 820);
    expect(cascade.length).toBe(4);
    expect(cascade[0]!.z).toBeGreaterThan(cascade[1]!.z);
    expect(cascade[1]!.z).toBeGreaterThan(cascade[2]!.z);
  });

  it('evaluates ShotCandy boomerang phase folding, easing curves, focus zoom, and draw-on annotations', () => {
    expect(applyMotionLoopPhase(0.25, 'boomerang')).toBeCloseTo(0.5, 4);
    expect(applyMotionLoopPhase(0.5, 'boomerang')).toBeCloseTo(1.0, 4);
    expect(applyMotionLoopPhase(0.75, 'boomerang')).toBeCloseTo(0.5, 4);
    expect(applyMotionLoopPhase(1.0, 'boomerang')).toBeCloseTo(0.0, 4);

    expect(applyMotionEasing(0, 'smooth')).toBe(0);
    expect(applyMotionEasing(1, 'snappy')).toBe(1);

    const focusFrame = computeMotionFrameTransform(
      'focus',
      0.5,
      4,
      [{ id: 'z1', timeSec: 0, durationSec: 4, x: 0.25, y: 0.3, scale: 1.5 }],
      { loopMode: 'loop', easing: 'smooth', revealAnnotations: true }
    );
    expect(focusFrame.scaleMult).toBeGreaterThan(1.3);
    expect(focusFrame.annotationProgress).toBeGreaterThan(0.5);
  });

  it('serializes and parses .studio.json projects while collecting custom assets across all modes', () => {
    const doc = createInitialDocumentState();
    doc.subjects[0]!.assetId = 'custom-shot-1';
    if (doc.postCard) doc.postCard.avatarAssetId = 'custom-avatar-2';
    if (doc.appStoreSet?.slides[0]) doc.appStoreSet.slides[0].assetId = 'custom-slide-3';
    doc.background.imageAssetId = 'custom-bg-4';

    const ids = collectReferencedAssetIds(doc);
    expect(ids).toContain('custom-shot-1');
    expect(ids).toContain('custom-avatar-2');
    expect(ids).toContain('custom-slide-3');
    expect(ids).toContain('custom-bg-4');
    expect(ids).not.toContain('sample-dashboard');
    expect(ids).not.toContain('sample-mobile');

    const json = serializeStudioProject(doc, new Map());
    const parsed = parseStudioProjectJson(json, createInitialDocumentState());
    expect(parsed.document.subjects[0]!.assetId).toBe('custom-shot-1');
    expect(parsed.assets).toEqual([]);

    expect(() => parseStudioProjectJson('{bad', createInitialDocumentState())).toThrow();
    expect(() => parseStudioProjectJson('{"format":"wrong"}', createInitialDocumentState())).toThrow();
  });
});
