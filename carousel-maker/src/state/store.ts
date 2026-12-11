/**
 * @module state/store
 *
 * Central Zustand store managing `CarouselDeck`, `BrandKit[]`, transient `ui` state,
 * and undo/redo time-travel history.
 *
 * Role in app pipeline:
 * - Single source of truth consumed by React UI panels, stage previews, and exporters.
 * - Composes `immer` middleware (ergonomic draft mutations producing structural sharing)
 *   inside `zundo` `temporal` middleware (undo/redo stacks over `{ deck, brandKits }`).
 *
 * Inputs / Outputs:
 * - Exports `useCarouselStore` hook/store API, `LeftRailTab`, and `CarouselStoreState`.
 *
 * Critical invariants & gotchas:
 * - Undo history (`temporal`) tracks ONLY `PersistedSnapshot` (`{ deck, brandKits }`)
 *   via `partialize`, deliberately excluding transient `ui` flags (modals, `focusField`,
 *   `exportProgress`) so opening dialogs or tracking export progress doesn't pollute Ctrl+Z.
 * - Structural deck invariants enforced inside mutations:
 *   1) `deck.slides` always retains at least 1 slide (`deleteSlide` guards `length <= 1`).
 *   2) At least 1 slide remains visible (`toggleHideSlide` prevents hiding the last visible slide).
 *   3) `brandKits` always retains at least 1 kit (`deleteBrandKit` guards `length <= 1`).
 * - `duplicateSlide` and `createBrandKit` deep-clone via `JSON.parse(JSON.stringify(...))`
 *   to sever references to nested `checklistItems` arrays or `CustomFontAsset` objects.
 * - `applyTemplate` synchronizes the active `BrandKit`'s colors/texture/font/emphasis
 *   to match the selected template so subsequent Brand Kit sliders reflect the new base.
 */

import { create } from 'zustand';
import { temporal } from 'zundo';
import { immer } from 'zustand/middleware/immer';
import { autoFixBrandContrast } from '../engine/contrast';
import { createDefaultBrandKit, createEmptySlide, createExampleDeckAndBrand, createInitialDeck } from '../presets/starterDeck';
import { getCarouselTemplate } from '../templates/registry';
import type { BrandKit, CarouselDeck, SlideItem } from '../types/carousel';

/** Active tab identifier in the left editor rail. */
export type LeftRailTab = 'outline' | 'caption';

/**
 * Full Zustand state + action contract for the carousel editor.
 */
export interface CarouselStoreState {
  /** Active carousel deck configuration and ordered slide list. */
  deck: CarouselDeck;
  /** Available creator brand kits (invariant: length >= 1). */
  brandKits: BrandKit[];
  /** Ephemeral UI control state excluded from undo/redo snapshots. */
  ui: {
    /** Active left-rail view (`'outline'` slide editor vs `'caption'` composer). */
    leftTab: LeftRailTab;
    blueprintModalOpen: boolean;
    markdownModalOpen: boolean;
    byoAiOpen: boolean;
    csvModalOpen: boolean;
    imageToPdfOpen: boolean;
    /** Requests focus jump to `'headline'` or `'body'` input after stage click. */
    focusField: 'headline' | 'body' | null;
    /** Active batch export progress `(current, total)`, or `null` when idle. */
    exportProgress: { current: number; total: number } | null;
  };

  /** Applies an Immer draft updater directly to `state.deck`. */
  setDeck: (updater: (d: CarouselDeck) => void) => void;
  /** Switches the target social platform preset (`PlatformPresetId`). */
  setPlatform: (platformId: CarouselDeck['platformId']) => void;
  /** Selects `slideId` as `deck.activeSlideId` if it exists in `deck.slides`. */
  setActiveSlide: (slideId: string) => void;
  /** Merges a partial `SlideItem` patch into the currently active slide. */
  updateActiveSlide: (patch: Partial<SlideItem>) => void;
  /** Inserts a fresh `'classic-point'` slide after `afterSlideId` (or at deck end) and selects it. */
  addSlide: (afterSlideId?: string) => void;
  /** Deep-clones `slideId`, marks the copy visible, inserts immediately after source, and selects it. */
  duplicateSlide: (slideId: string) => void;
  /** Toggles `hidden` on `slideId` while guaranteeing >= 1 visible slide remains in the deck. */
  toggleHideSlide: (slideId: string) => void;
  /** Deletes `slideId` if >1 slide exists, selecting an adjacent slide when deleting the active one. */
  deleteSlide: (slideId: string) => void;
  /** Moves a slide from `fromIndex` to `toIndex` cleanly within bounds. */
  reorderSlides: (fromIndex: number, toIndex: number) => void;
  /** Replaces `deck.slides` (e.g., from Markdown/CSV import) and optionally updates `deck.title`. */
  replaceSlides: (slides: SlideItem[], deckTitle?: string) => void;
  /** Replaces `deck.slides` from a narrative blueprint and selects slide `0`. */
  applyBlueprint: (slides: SlideItem[]) => void;

  /** Sets `deck.templateId` and copies the template's palette/texture/font tokens onto the active BrandKit. */
  applyTemplate: (templateId: string) => void;
  /** Merges a partial patch onto the active `BrandKit` (falling back to `brandKits[0]`). */
  updateActiveBrandKit: (patch: Partial<BrandKit>) => void;
  /** Clones the active `BrandKit` under a new ID and switches `deck.brandKitId` to it. */
  createBrandKit: (name?: string) => void;
  /** Switches `deck.brandKitId` to `id` if found in `brandKits`. */
  selectBrandKit: (id: string) => void;
  /** Deletes `id` if >1 kit exists, reassigning `deck.brandKitId` to `brandKits[0]` if deleted. */
  deleteBrandKit: (id: string) => void;
  /** Runs `autoFixBrandContrast` on the active `BrandKit` to ensure WCAG AA legibility. */
  autoFixActiveContrast: () => void;

  /** Replaces both `deck` and `brandKits` from a user-imported JSON backup. */
  restoreBackup: (deck: CarouselDeck, brandKits: BrandKit[]) => void;
  /** Hydrates store state from IndexedDB / `localStorage` on application boot. */
  hydrateState: (deck: CarouselDeck, brandKits: BrandKit[]) => void;
  /** Loads the DistriDash showcase deck (`'obsidian-glass'` template + dark sky palette). */
  loadExampleDeck: () => void;
  /** Resets `deck` to a fresh blank initial deck while preserving the selected `brandKitId`. */
  resetDeck: () => void;
  /** Merges partial ephemeral flags into `state.ui`. */
  setUi: (patch: Partial<CarouselStoreState['ui']>) => void;
}

/** Subset of `CarouselStoreState` tracked by `zundo` undo/redo history. */
type PersistedSnapshot = Pick<CarouselStoreState, 'deck' | 'brandKits'>;

const initialDeck = createInitialDeck();
const initialKit = createDefaultBrandKit();

/**
 * Primary Zustand store hook (`useCarouselStore`) enhanced with `temporal` (100-step undo/redo)
 * and `immer` mutable-draft updates.
 */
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
          // Insert immediately after `afterSlideId`, or append if ID wasn't found/provided
          const insertAt = idx >= 0 ? idx + 1 : draft.deck.slides.length;
          // Combine timestamp + random suffix to prevent ID collision during rapid clicks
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
          // Deep clone so nested arrays (`checklistItems`) are not shared with the original slide
          const copy: SlideItem = JSON.parse(JSON.stringify(src));
          copy.id = copyId;
          // Duplicated slides always start visible even if the source slide was hidden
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
          // Enforce minimum 1-slide deck invariant
          if (draft.deck.slides.length <= 1) return;
          const idx = draft.deck.slides.findIndex((s) => s.id === slideId);
          if (idx < 0) return;
          draft.deck.slides.splice(idx, 1);
          // Re-anchor activeSlideId to the neighbor occupying the removed slot (or new tail)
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
          // Sync active BrandKit overrides with the template so `resolveEffectiveTemplate` renders the new palette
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
          // Deep clone to isolate nested `customHeadingFont` / `customBodyFont` objects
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
          // Always keep at least 1 BrandKit available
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
            // Preserve the user's selected BrandKit when resetting deck slides
            brandKitId: draft.deck.brandKitId,
          };
        }),

      setUi: (patch) =>
        set((draft) => {
          Object.assign(draft.ui, patch);
        }),
    })),
    {
      // Cap undo/redo stack to 100 snapshots to bound memory when slides hold base64 screenshots
      limit: 100,
      // Exclude ephemeral `ui` state from history snapshots
      partialize: (state): PersistedSnapshot => ({
        deck: state.deck,
        brandKits: state.brandKits,
      }),
      // Rely on Immer structural sharing references so UI-only updates skip history entries
      equality: (past, curr) => past.deck === curr.deck && past.brandKits === curr.brandKits,
    }
  )
);
