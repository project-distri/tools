/**
 * @module state/bootPresets
 *
 * URL query-parameter resolver for programmatic SEO micro-tool landing routes.
 *
 * Role in app pipeline:
 * - Inspected during initial app hydration (`App.tsx`) to tailor the starting platform,
 *   safe-zone overlays, left-rail tab, or Markdown importer modal from `?preset=<slug>`.
 *
 * Inputs / Outputs:
 * - Input: raw `window.location.search` string (with or without leading `?`).
 * - Output: `BootPresetPatch` describing initial UI triggers and `CarouselDeck` partial overrides.
 *
 * Critical invariants & gotchas:
 * - Unknown or absent `?preset=` values return a clean no-op patch (`presetSlug: null`,
 *   empty `deckPatch`) so standard studio loads remain unaffected.
 * - Matches are normalized via `.toLowerCase().trim()`, making query slugs case-insensitive.
 */

import type { CarouselDeck } from '../types/carousel';

/** Supported `?preset=` query parameter slugs for specialized landing entry points. */
export type SeoPresetSlug =
  | 'linkedin'
  | 'markdown'
  | 'x-thread'
  | 'x-grid'
  | 'instagram-3x4'
  | 'safe-zone-checker';

/**
 * Initial UI and deck configuration derived from the URL query string.
 */
export interface BootPresetPatch {
  /** Matched slug, or `null` when booting in standard default studio mode. */
  presetSlug: SeoPresetSlug | null;
  /** Opens the Markdown-to-Carousel modal immediately on mount (`?preset=markdown`). */
  openMarkdownImporter: boolean;
  /** Focuses the companion social caption composer tab on mount (`x-thread`, `x-grid`). */
  focusCaptionTab: boolean;
  /** Partial deck properties applied over hydrated/default deck state. */
  deckPatch: Partial<CarouselDeck>;
}

/**
 * Supports programmatic SEO micro-tool spokes (`?preset=markdown`, `?preset=x-thread`,
 * `?preset=instagram-3x4`, `?preset=safe-zone-checker`, etc.) powered by the exact same codebase.
 */
export function resolveBootPreset(searchString: string): BootPresetPatch {
  const params = new URLSearchParams(searchString);
  const raw = params.get('preset')?.toLowerCase().trim() as SeoPresetSlug | undefined;

  // Markdown-to-Carousel spoke: open importer modal on LinkedIn 4:5 default canvas
  if (raw === 'markdown') {
    return {
      presetSlug: 'markdown',
      openMarkdownImporter: true,
      focusCaptionTab: false,
      deckPatch: { platformId: 'linkedin-4x5' },
    };
  }
  // X Thread spoke: switch platform to 4:5 reply cards and highlight caption composer
  if (raw === 'x-thread') {
    return {
      presetSlug: 'x-thread',
      openMarkdownImporter: false,
      focusCaptionTab: true,
      deckPatch: { platformId: 'x-thread' },
    };
  }
  // X 2x2 Grid spoke: switch to 1200x600 2:1 landscape tiles and focus caption composer
  if (raw === 'x-grid') {
    return {
      presetSlug: 'x-grid',
      openMarkdownImporter: false,
      focusCaptionTab: true,
      deckPatch: { platformId: 'x-grid-2x1' },
    };
  }
  // Instagram 3:4 spoke: select 1080x1440 direct upload canvas with safe-zone guides visible
  if (raw === 'instagram-3x4') {
    return {
      presetSlug: 'instagram-3x4',
      openMarkdownImporter: false,
      focusCaptionTab: false,
      deckPatch: { platformId: 'instagram-3x4', showSafeZones: true },
    };
  }
  // Safe-Zone Checker spoke: enable both margin boundaries and simulated platform UI chrome
  if (raw === 'safe-zone-checker') {
    return {
      presetSlug: 'safe-zone-checker',
      openMarkdownImporter: false,
      focusCaptionTab: false,
      deckPatch: {
        platformId: 'linkedin-4x5',
        showSafeZones: true,
        showMockPlatformUi: true,
      },
    };
  }
  // LinkedIn Document spoke: explicit 4:5 PDF preset
  if (raw === 'linkedin') {
    return {
      presetSlug: 'linkedin',
      openMarkdownImporter: false,
      focusCaptionTab: false,
      deckPatch: { platformId: 'linkedin-4x5' },
    };
  }

  // Default studio boot: no UI modals or deck overrides
  return {
    presetSlug: null,
    openMarkdownImporter: false,
    focusCaptionTab: false,
    deckPatch: {},
  };
}
