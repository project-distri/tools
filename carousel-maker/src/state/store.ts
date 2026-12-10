import { create } from 'zustand';
import { temporal } from 'zundo';
import { immer } from 'zustand/middleware/immer';
import { autoFixBrandContrast } from '../engine/contrast';
import { createDefaultBrandKit, createEmptySlide, createExampleDeckAndBrand, createInitialDeck } from '../presets/starterDeck';
import { getCarouselTemplate } from '../templates/registry';
import type { BrandKit, CarouselDeck, SlideItem } from '../types/carousel';

export type LeftRailTab = 'outline' | 'caption';

export interface CarouselStoreState {
  deck: CarouselDeck;
  brandKits: BrandKit[];
  ui: {
    leftTab: LeftRailTab;
    blueprintModalOpen: boolean;
    markdownModalOpen: boolean;
    byoAiOpen: boolean;
    csvModalOpen: boolean;
    imageToPdfOpen: boolean;
    focusField: 'headline' | 'body' | null;
    exportProgress: { current: number; total: number } | null;
  };

  setDeck: (updater: (d: CarouselDeck) => void) => void;
  setPlatform: (platformId: CarouselDeck['platformId']) => void;
  setActiveSlide: (slideId: string) => void;
  updateActiveSlide: (patch: Partial<SlideItem>) => void;
  addSlide: (afterSlideId?: string) => void;
  duplicateSlide: (slideId: string) => void;
  toggleHideSlide: (slideId: string) => void;
  deleteSlide: (slideId: string) => void;
  reorderSlides: (fromIndex: number, toIndex: number) => void;
  replaceSlides: (slides: SlideItem[], deckTitle?: string) => void;
  applyBlueprint: (slides: SlideItem[]) => void;

  applyTemplate: (templateId: string) => void;
  updateActiveBrandKit: (patch: Partial<BrandKit>) => void;
  createBrandKit: (name?: string) => void;
  selectBrandKit: (id: string) => void;
  deleteBrandKit: (id: string) => void;
  autoFixActiveContrast: () => void;

  restoreBackup: (deck: CarouselDeck, brandKits: BrandKit[]) => void;
  hydrateState: (deck: CarouselDeck, brandKits: BrandKit[]) => void;
  loadExampleDeck: () => void;
  resetDeck: () => void;
  setUi: (patch: Partial<CarouselStoreState['ui']>) => void;
}

type PersistedSnapshot = Pick<CarouselStoreState, 'deck' | 'brandKits'>;

const initialDeck = createInitialDeck();
const initialKit = createDefaultBrandKit();

export const useCarouselStore = create<CarouselStoreState>()(
  temporal(
    immer((set) => ({
      deck: initialDeck,
      brandKits: [initialKit],
      ui: {
        leftTab: 'outline',
        blueprintModalOpen: false,
        markdownModalOpen: false,
        byoAiOpen: false,
        csvModalOpen: false,
        imageToPdfOpen: false,
        focusField: null,
        exportProgress: null,
      },

      setDeck: (updater) =>
        set((draft) => {
          updater(draft.deck);
        }),

      setPlatform: (platformId) =>
        set((draft) => {
          draft.deck.platformId = platformId;
        }),

      setActiveSlide: (slideId) =>
        set((draft) => {
          if (draft.deck.slides.some((s) => s.id === slideId)) {
            draft.deck.activeSlideId = slideId;
          }
        }),

      updateActiveSlide: (patch) =>
        set((draft) => {
          const slide = draft.deck.slides.find((s) => s.id === draft.deck.activeSlideId);
          if (slide) {
            Object.assign(slide, patch);
          }
        }),

      addSlide: (afterSlideId) =>
        set((draft) => {
          const idx = afterSlideId
            ? draft.deck.slides.findIndex((s) => s.id === afterSlideId)
            : draft.deck.slides.length - 1;
          const insertAt = idx >= 0 ? idx + 1 : draft.deck.slides.length;
          const newId = `slide-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          const created = createEmptySlide(newId, {
            archetype: 'classic-point',
          });
          draft.deck.slides.splice(insertAt, 0, created);
          draft.deck.activeSlideId = newId;
        }),

      duplicateSlide: (slideId) =>
        set((draft) => {
          const idx = draft.deck.slides.findIndex((s) => s.id === slideId);
          if (idx < 0) return;
          const src = draft.deck.slides[idx]!;
          const copyId = `slide-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          const copy: SlideItem = JSON.parse(JSON.stringify(src));
          copy.id = copyId;
          copy.hidden = false;
          draft.deck.slides.splice(idx + 1, 0, copy);
          draft.deck.activeSlideId = copyId;
        }),

      toggleHideSlide: (slideId) =>
        set((draft) => {
          const target = draft.deck.slides.find((s) => s.id === slideId);
          if (!target) return;
          const visibleCount = draft.deck.slides.filter((s) => !s.hidden).length;
          // Always keep at least 1 visible slide
          if (!target.hidden && visibleCount <= 1) return;
          target.hidden = !target.hidden;
        }),

      deleteSlide: (slideId) =>
        set((draft) => {
          if (draft.deck.slides.length <= 1) return;
          const idx = draft.deck.slides.findIndex((s) => s.id === slideId);
          if (idx < 0) return;
          draft.deck.slides.splice(idx, 1);
          if (draft.deck.activeSlideId === slideId) {
            const next = draft.deck.slides[Math.min(idx, draft.deck.slides.length - 1)]!;
            draft.deck.activeSlideId = next.id;
          }
        }),

      reorderSlides: (fromIndex, toIndex) =>
        set((draft) => {
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= draft.deck.slides.length ||
            toIndex >= draft.deck.slides.length ||
            fromIndex === toIndex
          ) {
            return;
          }
          const [moved] = draft.deck.slides.splice(fromIndex, 1);
          if (moved) {
            draft.deck.slides.splice(toIndex, 0, moved);
          }
        }),

      replaceSlides: (slides, deckTitle) =>
        set((draft) => {
          if (slides.length === 0) return;
          draft.deck.slides = slides;
          draft.deck.activeSlideId = slides[0]!.id;
          if (deckTitle) draft.deck.title = deckTitle;
        }),

      applyBlueprint: (slides) =>
        set((draft) => {
          if (slides.length === 0) return;
          draft.deck.slides = slides;
          draft.deck.activeSlideId = slides[0]!.id;
        }),

      applyTemplate: (templateId) =>
        set((draft) => {
          const tpl = getCarouselTemplate(templateId);
          draft.deck.templateId = tpl.id;
          const kit = draft.brandKits.find((k) => k.id === draft.deck.brandKitId) ?? draft.brandKits[0];
          if (kit) {
            kit.backgroundColor = tpl.palette.background;
            kit.surfaceColor = tpl.palette.surface;
            kit.textColor = tpl.palette.text;
            kit.accentColor = tpl.palette.accent;
            kit.texture = tpl.chrome.texture;
            kit.fontPairingId = tpl.chrome.fontPairingId;
            kit.emphasisStyle = tpl.chrome.emphasisStyle;
          }
        }),

      updateActiveBrandKit: (patch) =>
        set((draft) => {
          const kit = draft.brandKits.find((k) => k.id === draft.deck.brandKitId) ?? draft.brandKits[0];
          if (kit) {
            Object.assign(kit, patch);
          }
        }),

      createBrandKit: (name) =>
        set((draft) => {
          const active = draft.brandKits.find((k) => k.id === draft.deck.brandKitId) ?? draft.brandKits[0]!;
          const copy: BrandKit = {
            ...JSON.parse(JSON.stringify(active)),
            id: `kit-${Date.now()}`,
            name: name?.trim() || `Brand Kit ${draft.brandKits.length + 1}`,
          };
          draft.brandKits.push(copy);
          draft.deck.brandKitId = copy.id;
        }),

      selectBrandKit: (id) =>
        set((draft) => {
          if (draft.brandKits.some((k) => k.id === id)) {
            draft.deck.brandKitId = id;
          }
        }),

      deleteBrandKit: (id) =>
        set((draft) => {
          if (draft.brandKits.length <= 1) return;
          draft.brandKits = draft.brandKits.filter((k) => k.id !== id);
          if (draft.deck.brandKitId === id) {
            draft.deck.brandKitId = draft.brandKits[0]!.id;
          }
        }),

      autoFixActiveContrast: () =>
        set((draft) => {
          const kit = draft.brandKits.find((k) => k.id === draft.deck.brandKitId) ?? draft.brandKits[0];
          if (!kit) return;
          const fixed = autoFixBrandContrast({
            backgroundColor: kit.backgroundColor,
            surfaceColor: kit.surfaceColor,
            textColor: kit.textColor,
            accentColor: kit.accentColor,
          });
          kit.textColor = fixed.textColor;
          kit.accentColor = fixed.accentColor;
        }),

      restoreBackup: (deck, brandKits) =>
        set((draft) => {
          draft.deck = deck;
          draft.brandKits = brandKits;
        }),

      hydrateState: (deck, brandKits) =>
        set((draft) => {
          draft.deck = deck;
          draft.brandKits = brandKits;
        }),

      loadExampleDeck: () =>
        set((draft) => {
          const ex = createExampleDeckAndBrand();
          draft.deck.title = ex.title;
          draft.deck.templateId = 'obsidian-glass';
          draft.deck.slides = ex.slides;
          draft.deck.activeSlideId = ex.slides[0]!.id;
          draft.deck.captionText = ex.captionText;
          const kit =
            draft.brandKits.find((k) => k.id === draft.deck.brandKitId) ?? draft.brandKits[0];
          if (kit) {
            Object.assign(kit, ex.brandPatch);
          }
        }),

      resetDeck: () =>
        set((draft) => {
          const fresh = createInitialDeck();
          draft.deck = {
            ...fresh,
            brandKitId: draft.deck.brandKitId,
          };
        }),

      setUi: (patch) =>
        set((draft) => {
          Object.assign(draft.ui, patch);
        }),
    })),
    {
      limit: 100,
      partialize: (state): PersistedSnapshot => ({
        deck: state.deck,
        brandKits: state.brandKits,
      }),
      equality: (past, curr) => past.deck === curr.deck && past.brandKits === curr.brandKits,
    }
  )
);
