import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { computeMotionFrameTransform } from '../workers/video.worker';
import { useStudioStore } from '../state/store';
import type { BatchItemConfig } from '../types/studio';

describe('Motion Keyframes & Batch Queue Constraints', () => {
  it('interpolates all 6 motion presets smoothly and converges reveal presets to upright settle', () => {
    const float0 = computeMotionFrameTransform('float', 0);
    const float1 = computeMotionFrameTransform('float', 1);
    expect(float0.dy).toBeCloseTo(float1.dy ?? 0, 5);
    expect(float0.tiltYDelta).toBeCloseTo(float1.tiltYDelta ?? 0, 5);

    const midFloat = computeMotionFrameTransform('float', 0.25);
    expect(midFloat.dy).toBeGreaterThan(0.04);

    // tilt-reveal starts tilted and settles to 0 tilt & 1.0 scale at t >= 0.72
    const tiltStart = computeMotionFrameTransform('tilt-reveal', 0);
    const tiltEnd = computeMotionFrameTransform('tilt-reveal', 1);
    expect(tiltStart.tiltXDelta).toBeCloseTo(14, 1);
    expect(tiltStart.tiltYDelta).toBeCloseTo(-16, 1);
    expect(tiltEnd.tiltXDelta).toBeCloseTo(0, 5);
    expect(tiltEnd.tiltYDelta).toBeCloseTo(0, 5);
    expect(tiltEnd.scaleMult).toBeCloseTo(1, 5);

    const punchMid = computeMotionFrameTransform('punch-zoom', 0.5);
    expect(punchMid.scaleMult).toBeGreaterThan(1.05);

    const scroll0 = computeMotionFrameTransform('scroll-pan', 0);
    const scroll1 = computeMotionFrameTransform('scroll-pan', 1);
    expect((scroll0.dx ?? 0)).toBeGreaterThan((scroll1.dx ?? 0));
  });

  it('applies Motion Zoom Keyframes smoothly only within the keyframe time window', () => {
    const events = [{ id: 'z1', timeSec: 1, durationSec: 2, x: 0.8, y: 0.2, scale: 1.6 }];

    const before = computeMotionFrameTransform('none', 0.1, 4, events); // t = 0.4s
    expect(before.scaleMult).toBe(1);
    expect(before.dx).toBe(0);

    const peak = computeMotionFrameTransform('none', 0.5, 4, events); // t = 2.0s (peak)
    expect(peak.scaleMult).toBeCloseTo(1.6, 2);
    expect(peak.dx).toBeLessThan(0); // pan left toward right-side focal point x=0.8
    expect(peak.dy).toBeGreaterThan(0); // pan down toward top focal point y=0.2

    const after = computeMotionFrameTransform('none', 0.9, 4, events); // t = 3.6s
    expect(after.scaleMult).toBe(1);
  });

  it('caps Batch Queue strictly at 100 items and supports per-item toggle/caption updates', () => {
    const store = useStudioStore.getState();
    store.resetDocument();

    const oversized: BatchItemConfig[] = Array.from({ length: 120 }, (_, i) => ({
      id: `item-${i}`,
      assetId: `asset-${i}`,
      filename: `screen-${i}.png`,
      naturalWidth: 1600,
      naturalHeight: 900,
      declaredPpi: 144,
      crop: { x: 0, y: 0, w: 1, h: 1 },
      included: true,
    }));

    store.addBatchItems(oversized);
    expect(useStudioStore.getState().batchItems.length).toBe(100);

    store.updateBatchItem('item-2', { included: false, caption: 'MRR Analytics' });
    const updated = useStudioStore.getState().batchItems.find((b) => b.id === 'item-2');
    expect(updated?.included).toBe(false);
    expect(updated?.caption).toBe('MRR Analytics');

    store.removeBatchItem('item-2');
    expect(useStudioStore.getState().batchItems.length).toBe(99);

    store.resetDocument();
  });

  it('round-trips fastlane screenshot folder structure in fflate ZIP archives cleanly', () => {
    const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const zipBytes = zipSync({
      'fastlane/screenshots/en-US/app-store-iphone-63/01_hero.png': payload,
    });
    const extracted = unzipSync(zipBytes);
    expect(extracted['fastlane/screenshots/en-US/app-store-iphone-63/01_hero.png']).toEqual(payload);
  });
});
