import type { CarouselDeck } from '../types/carousel';

export type SeoPresetSlug =
  | 'linkedin'
  | 'markdown'
  | 'x-thread'
  | 'x-grid'
  | 'instagram-3x4'
  | 'safe-zone-checker';

export interface BootPresetPatch {
  presetSlug: SeoPresetSlug | null;
  openMarkdownImporter: boolean;
  focusCaptionTab: boolean;
  deckPatch: Partial<CarouselDeck>;
}

/**
 * Supports programmatic SEO micro-tool spokes (`?preset=markdown`, `?preset=x-thread`,
 * `?preset=instagram-3x4`, `?preset=safe-zone-checker`, etc.) powered by the exact same codebase.
 */
export function resolveBootPreset(searchString: string): BootPresetPatch {
  const params = new URLSearchParams(searchString);
  const raw = params.get('preset')?.toLowerCase().trim() as SeoPresetSlug | undefined;

  if (raw === 'markdown') {
    return {
      presetSlug: 'markdown',
      openMarkdownImporter: true,
      focusCaptionTab: false,
      deckPatch: { platformId: 'linkedin-4x5' },
    };
  }
  if (raw === 'x-thread') {
    return {
      presetSlug: 'x-thread',
      openMarkdownImporter: false,
      focusCaptionTab: true,
      deckPatch: { platformId: 'x-thread' },
    };
  }
  if (raw === 'x-grid') {
    return {
      presetSlug: 'x-grid',
      openMarkdownImporter: false,
      focusCaptionTab: true,
      deckPatch: { platformId: 'x-grid-2x1' },
    };
  }
  if (raw === 'instagram-3x4') {
    return {
      presetSlug: 'instagram-3x4',
      openMarkdownImporter: false,
      focusCaptionTab: false,
      deckPatch: { platformId: 'instagram-3x4', showSafeZones: true },
    };
  }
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
  if (raw === 'linkedin') {
    return {
      presetSlug: 'linkedin',
      openMarkdownImporter: false,
      focusCaptionTab: false,
      deckPatch: { platformId: 'linkedin-4x5' },
    };
  }

  return {
    presetSlug: null,
    openMarkdownImporter: false,
    focusCaptionTab: false,
    deckPatch: {},
  };
}
