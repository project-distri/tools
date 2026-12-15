import { beforeEach, describe, expect, it } from 'vitest';
import { ditherImageData } from '../engine/backgrounds';
import { LOOK_FAMILIES, LOOK_RECIPES, synthesizeAutoBackground } from '../state/presets/looks';
import { useStudioStore } from '../state/store';

describe('ShotCandy Step 1: Dithering, Conic/Adaptive Styles, and Ghost Card Stacks', () => {
  beforeEach(() => {
    useStudioStore.getState().resetDocument();
    useStudioStore.temporal.getState().clear();
  });

  it('applies bounded -1..+1 triangular LSB dither while preserving alpha and transparent pixels', () => {
    const w = 16;
    const h = 16;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      data[o] = 128;
      data[o + 1] = 64;
      data[o + 2] = 0;
      data[o + 3] = i === 0 ? 0 : 255;
    }

    const before = new Uint8ClampedArray(data);
    ditherImageData(data, w, h);

    // Transparent pixel stays strictly untouched
    expect(data[0]).toBe(128);
    expect(data[3]).toBe(0);

    for (let i = 1; i < w * h; i++) {
      const o = i * 4;
      expect(Math.abs(data[o]! - before[o]!)).toBeLessThanOrEqual(1);
      expect(Math.abs(data[o + 1]! - before[o + 1]!)).toBeLessThanOrEqual(1);
      expect(Math.abs(data[o + 2]! - before[o + 2]!)).toBeLessThanOrEqual(1);
      expect(data[o + 3]).toBe(255);
    }
  });

  it('synthesizes adaptive backgrounds from quantized swatches across modes', () => {
    const swatches = ['#FF5E7E', '#3B82F6', '#10B981'];
    const mesh = synthesizeAutoBackground('mesh', swatches);
    expect(mesh.mode).toBe('mesh');
    expect(mesh.meshPoints?.[0]?.color).toBe('#FF5E7E');

    const soft = synthesizeAutoBackground('soft', swatches);
    expect(soft.mode).toBe('solid');
    expect(soft.solidColor).toMatch(/^#[0-9A-F]{6}$/);

    const linear = synthesizeAutoBackground('linear', swatches);
    expect(linear.mode).toBe('linear');
    expect(linear.linearStops?.length).toBe(2);
  });

  it('resets ShotCandy stack, texture, and spotlight fields cleanly when switching styles', () => {
    const store = useStudioStore.getState();

    store.applyLookRecipe('sea-glass-stack');
    let state = useStudioStore.getState();
    expect(state.subjects[0]!.stack?.count).toBe(3);

    store.applyLookRecipe('paper-studio');
    state = useStudioStore.getState();
    expect(state.background.texture).toBe('paper');
    expect(state.subjects[0]!.stack).toBeNull();

    store.applyLookRecipe('candy-wheel-pop');
    state = useStudioStore.getState();
    expect(state.background.mode).toBe('conic');
    expect(state.background.texture).toBe('none');

    store.applyLookRecipe('swiss-minimal');
    state = useStudioStore.getState();
    expect(state.background.mode).toBe('solid');
    expect(state.subjects[0]!.stack).toBeNull();
  });

  it('assigns valid ShotCandy style families across curated look recipes', () => {
    const validIds = new Set(LOOK_FAMILIES.map((f) => f.id));
    for (const look of LOOK_RECIPES) {
      if (look.family) expect(validIds.has(look.family)).toBe(true);
    }
  });
});
