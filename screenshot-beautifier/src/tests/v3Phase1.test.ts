import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeMagneticSnapBox,
  computeSubjectSnapPosition,
} from '../engine/geometry';
import {
  createBrandKitFromDocument,
  loadBrandKits,
  saveBrandKits,
} from '../state/persistence';
import { getLookRecipeById, LOOK_RECIPES } from '../state/presets/looks';
import { getStylePresetById } from '../state/presets/styles';
import { useStudioStore } from '../state/store';

function installMockLocalStorage() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
  vi.stubGlobal('window', { localStorage: storage });
}

describe('v3 Phase 1: Look Recipes, Brand Kits & Magnetic Snap Guides', () => {
  beforeEach(() => {
    installMockLocalStorage();
    useStudioStore.getState().resetDocument();
    useStudioStore.temporal.getState().clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defines unique curated Look Recipes mapping cleanly to valid style presets', () => {
    expect(LOOK_RECIPES.length).toBeGreaterThanOrEqual(28);
    const ids = new Set<string>();
    for (const look of LOOK_RECIPES) {
      expect(ids.has(look.id)).toBe(false);
      ids.add(look.id);
      expect(look.name.length).toBeGreaterThan(2);
      expect(look.swatchCss.length).toBeGreaterThan(5);
      expect(getStylePresetById(look.backgroundPresetId).id).toBe(look.backgroundPresetId);
    }
    expect(getLookRecipeById('missing-look-fallback').id).toBe(LOOK_RECIPES[0]!.id);
  });

  it('applies full Look Recipes atomically in one undo step', () => {
    const store = useStudioStore.getState();
    store.applyLookRecipe('apple-keynote');

    const updated = useStudioStore.getState();
    expect(updated.background.presetId).toBe('obsidian-carbon');
    expect(updated.subjects[0]!.frameStyle).toBe('device-iphone-17-pro');
    expect(updated.subjects[0]!.tiltX).toBe(7);
    expect(updated.subjects[0]!.tiltY).toBe(-14);
    expect(updated.ui.activeLookId).toBe('apple-keynote');

    // Undo reverts the atomic recipe change cleanly
    useStudioStore.temporal.getState().undo();
    const reverted = useStudioStore.getState();
    expect(reverted.subjects[0]!.tiltX).toBe(0);
    expect(reverted.subjects[0]!.frameStyle).toBe('macos-dark');
  });

  it('creates, persists, and re-applies local Brand Kits including corner handle signature', () => {
    useStudioStore.getState().applyLookRecipe('swiss-minimal');
    const doc = useStudioStore.getState();
    const kit = createBrandKitFromDocument(doc, 'Acme Paper', '@acme_saas');
    saveBrandKits([kit]);

    const loaded = loadBrandKits();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.name).toBe('Acme Paper');
    expect(loaded[0]!.brandHandle).toBe('@acme_saas');

    useStudioStore.getState().resetDocument();
    useStudioStore.getState().applyBrandKit(loaded[0]!);
    const after = useStudioStore.getState();
    expect(after.canvas.brandSignature).toBe('@acme_saas');
    expect(after.subjects[0]!.frameStyle).toBe('macos-light');
    expect(after.background.mode).toBe('solid');
  });

  it('snaps box annotations onto center (0.5) and safe margins (0.04 / 0.96) plus subject center', () => {
    const centerSnap = computeMagneticSnapBox(0.395, 0.402, 0.2, 0.2, 0.016);
    expect(centerSnap.guideX).toBe(0.5);
    expect(centerSnap.guideY).toBe(0.5);
    expect(centerSnap.x).toBeCloseTo(0.4, 5);
    expect(centerSnap.y).toBeCloseTo(0.4, 5);

    const edgeSnap = computeMagneticSnapBox(0.045, 0.755, 0.2, 0.2, 0.016);
    expect(edgeSnap.guideX).toBe(0.04);
    expect(edgeSnap.guideY).toBe(0.96);

    const subjectSnap = computeSubjectSnapPosition(0.02, -0.025, 0.03);
    expect(subjectSnap).toEqual({ x: 0, y: 0, snapX: true, snapY: true });
  });
});
