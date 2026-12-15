import { beforeEach, describe, expect, it } from 'vitest';
import {
  APPSTORE_SET_THEMES,
  APPSTORE_SIZE_PRESETS,
  measureSetTextBlocks,
  resolveAppStoreBackground,
  resolveAppStoreSlideDimensions,
} from '../engine/appStoreSet';
import { createDefaultAppStoreSetState, useStudioStore } from '../state/store';

describe('ShotCandy Step 4: App Store & Play Store Multi-Slide Studio', () => {
  beforeEach(() => {
    useStudioStore.getState().resetDocument();
    useStudioStore.temporal.getState().clear();
  });

  it('resolves exact Apple Display presets and swaps width/height in landscape', () => {
    expect(APPSTORE_SIZE_PRESETS.length).toBeGreaterThanOrEqual(5);
    const port = resolveAppStoreSlideDimensions('iphone-69', false);
    expect(port.width).toBe(1320);
    expect(port.height).toBe(2868);
    expect(port.tablet).toBe(false);

    const land = resolveAppStoreSlideDimensions('iphone-69', true);
    expect(land.width).toBe(2868);
    expect(land.height).toBe(1320);

    const ipad = resolveAppStoreSlideDimensions('ipad-13', false);
    expect(ipad.width).toBe(2048);
    expect(ipad.height).toBe(2732);
    expect(ipad.tablet).toBe(true);
  });

  it('reserves uniform maxTextHeight across short and multi-line slides so device frames align', () => {
    const set = createDefaultAppStoreSetState();
    set.slides[0]!.headline = 'Short';
    set.slides[1]!.headline = 'A much longer headline that clearly wraps across multiple distinct lines on screen';

    // Fixed monospace width stub: ~48px per glyph at 95px bold heading
    const metrics = measureSetTextBlocks((txt, font) => txt.length * (font.includes('800') ? 52 : 26), set, 1320, 2868);
    expect(metrics.blocks[1]!.hLines.length).toBeGreaterThan(metrics.blocks[0]!.hLines.length);
    expect(metrics.maxTextHeight).toBe(Math.max(...metrics.blocks.map((b) => b.height)));
  });

  it('resolves theme textures & studio custom background fallback cleanly', () => {
    const store = useStudioStore.getState();
    const set = createDefaultAppStoreSetState();

    expect(APPSTORE_SET_THEMES.length).toBe(6);
    set.styleId = 'set-paper';
    const paperBg = resolveAppStoreBackground(set, store.background);
    expect(paperBg.texture).toBe('paper');
    expect(paperBg.solidColor).toBe('#FBF7F1');

    set.styleId = 'custom';
    const customBg = resolveAppStoreBackground(set, store.background);
    expect(customBg.presetId).toBe(store.background.presetId);
  });

  it('tracks slide additions, theme switches, and undo history cleanly in store', () => {
    const store = useStudioStore.getState();
    store.setMode('appstore');
    store.updateDoc((d) => {
      if (d.appStoreSet) {
        d.appStoreSet.flowingBackdrop = false;
        d.appStoreSet.slides.push({
          id: 's-5',
          assetId: 'sample-mobile',
          headline: 'Fifth Slide',
          subhead: 'Launch ready',
        });
      }
    });

    expect(useStudioStore.getState().appStoreSet?.slides.length).toBe(5);
    expect(useStudioStore.getState().appStoreSet?.flowingBackdrop).toBe(false);

    useStudioStore.temporal.getState().undo();
    expect(useStudioStore.getState().appStoreSet?.slides.length).toBe(4);
    expect(useStudioStore.getState().appStoreSet?.flowingBackdrop).toBe(true);
  });
});
