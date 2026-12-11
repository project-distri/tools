/**
 * @module templates/registry
 *
 * Declarative visual template catalog (`CAROUSEL_TEMPLATES`) and BrandKit merge helper.
 *
 * Role in app pipeline:
 * - Supplies structural card chrome, color palettes, and typography defaults to
 *   `state/store.ts` (`applyTemplate`), template selection panels, and `engine/slideRenderer.ts`
 *   (`resolveEffectiveTemplate`).
 *
 * Inputs / Outputs:
 * - Exports `CAROUSEL_TEMPLATES`, `getCarouselTemplate(id)`, and
 *   `resolveEffectiveTemplate(templateId, brandKit)`.
 *
 * Critical invariants & gotchas:
 * - `CAROUSEL_TEMPLATES[0]` (`minimal-essay`) acts as the guaranteed fallback whenever an
 *   unknown template ID is passed to `getCarouselTemplate`.
 * - `resolveEffectiveTemplate` lets active `BrandKit` color/texture/font fields override
 *   the template's base palette/chrome while preserving structural geometry (`cardRadius`,
 *   `cardStyle`, `cardBorderWidth`, `eyebrowStyle`, `indexStyle`, `progressStyle`,
 *   `swipeCueStyle`, `headingUppercase`) and semantic `mythAccent`/`factAccent`/`border` tokens.
 */

import type { BrandKit } from '../types/carousel';
import type { CarouselTemplate } from './types';

/**
 * Pure declarative visual Template registry.
 * Changing or adding a carousel aesthetic requires editing only this file (or adding a new object)
 * without touching parsers, exporters, state persistence, or form editors.
 */
export const CAROUSEL_TEMPLATES: CarouselTemplate[] = [
  {
    id: 'minimal-essay',
    name: 'Minimal Essay',
    subtitle: 'Crisp serif headlines on clean white',
    category: 'editorial',
    palette: {
      background: '#FAFAFA',
      surface: '#FFFFFF',
      text: '#09090B',
      muted: '#52525B',
      accent: '#4F46E5',
      border: '#E4E4E7',
      mythAccent: '#DC2626',
      factAccent: '#059669',
    },
    chrome: {
      cardRadius: 20,
      cardStyle: 'elevated-shadow',
      cardBorderWidth: 1,
      eyebrowStyle: 'underline-bar',
      indexStyle: 'minimal-slash',
      progressStyle: 'bar-counter',
      swipeCueStyle: 'arrow-line',
      texture: 'solid',
      fontPairingId: 'instrument-inter',
      emphasisStyle: 'highlighter-pill',
    },
  },
  {
    id: 'obsidian-glass',
    name: 'Obsidian Glass',
    subtitle: 'Dark charcoal cards with sky glow',
    category: 'saas',
    palette: {
      background: '#0C0D12',
      backgroundEnd: '#131622',
      surface: '#161822',
      text: '#F8FAFC',
      muted: '#94A3B8',
      accent: '#38BDF8',
      border: 'rgba(255,255,255,0.10)',
      mythAccent: '#F87171',
      factAccent: '#34D399',
    },
    chrome: {
      cardRadius: 24,
      cardStyle: 'glass',
      cardBorderWidth: 1.5,
      eyebrowStyle: 'pill',
      indexStyle: 'oversized-watermark',
      progressStyle: 'bar-counter',
      swipeCueStyle: 'pill',
      texture: 'radial-glow',
      fontPairingId: 'jakarta-inter',
      emphasisStyle: 'accent-text',
    },
  },
  {
    id: 'warm-editorial',
    name: 'Warm Paper',
    subtitle: 'Editorial cream + rust serif contrast',
    category: 'editorial',
    palette: {
      background: '#F6F2EA',
      surface: '#FFFFFF',
      text: '#1C1917',
      muted: '#57534E',
      accent: '#C2410C',
      border: '#E7E0D3',
      mythAccent: '#B91C1C',
      factAccent: '#047857',
    },
    chrome: {
      cardRadius: 16,
      cardStyle: 'outlined',
      cardBorderWidth: 1.5,
      eyebrowStyle: 'kicker-caps',
      indexStyle: 'pill-badge',
      progressStyle: 'minimal-fraction',
      swipeCueStyle: 'arrow-line',
      texture: 'paper-grain',
      fontPairingId: 'dmserif-inter',
      emphasisStyle: 'accent-text',
    },
  },
  {
    id: 'swiss-bold',
    name: 'Swiss Grid',
    subtitle: 'Sharp corners & architectural ink borders',
    category: 'bold',
    palette: {
      background: '#F4F4F0',
      surface: '#FFFFFF',
      text: '#111111',
      muted: '#525252',
      accent: '#DC2626',
      border: '#111111',
      mythAccent: '#DC2626',
      factAccent: '#15803D',
    },
    chrome: {
      cardRadius: 0,
      cardStyle: 'outlined',
      cardBorderWidth: 2,
      eyebrowStyle: 'kicker-caps',
      indexStyle: 'boxed-mono',
      progressStyle: 'minimal-fraction',
      swipeCueStyle: 'arrow-line',
      texture: 'grid-lines',
      fontPairingId: 'outfit-jakarta',
      emphasisStyle: 'accent-text',
      headingUppercase: true,
    },
  },
  {
    id: 'founder-emerald',
    name: 'Founder Slate',
    subtitle: 'Deep slate gradient + emerald metrics',
    category: 'saas',
    palette: {
      background: '#0F172A',
      backgroundEnd: '#1E293B',
      surface: '#172033',
      text: '#F8FAFC',
      muted: '#94A3B8',
      accent: '#34D399',
      border: 'rgba(148,163,184,0.18)',
      mythAccent: '#FB7185',
      factAccent: '#34D399',
    },
    chrome: {
      cardRadius: 24,
      cardStyle: 'elevated-shadow',
      cardBorderWidth: 1,
      eyebrowStyle: 'pill',
      indexStyle: 'pill-badge',
      progressStyle: 'segmented-dots',
      swipeCueStyle: 'pill',
      texture: 'radial-glow',
      fontPairingId: 'space-inter',
      emphasisStyle: 'accent-text',
    },
  },
  {
    id: 'linen-monograph',
    name: 'Sage Ledger',
    subtitle: 'Soft sage paper with forest ink',
    category: 'editorial',
    palette: {
      background: '#EFF3EF',
      surface: '#FFFFFF',
      text: '#14261C',
      muted: '#475E50',
      accent: '#047857',
      border: '#D5E0D7',
      mythAccent: '#B91C1C',
      factAccent: '#047857',
    },
    chrome: {
      cardRadius: 20,
      cardStyle: 'outlined',
      cardBorderWidth: 1,
      eyebrowStyle: 'underline-bar',
      indexStyle: 'oversized-watermark',
      progressStyle: 'bar-counter',
      swipeCueStyle: 'arrow-line',
      texture: 'dots',
      fontPairingId: 'playfair-sourcesans',
      emphasisStyle: 'highlighter-pill',
    },
  },
  {
    id: 'monochrome-noir',
    name: 'Monochrome Noir',
    subtitle: 'Stark zinc contrast with high clarity',
    category: 'minimal',
    palette: {
      background: '#09090B',
      surface: '#141418',
      text: '#FAFAFA',
      muted: '#A1A1AA',
      accent: '#E4E4E7',
      border: '#27272A',
      mythAccent: '#F87171',
      factAccent: '#34D399',
    },
    chrome: {
      cardRadius: 16,
      cardStyle: 'outlined',
      cardBorderWidth: 1,
      eyebrowStyle: 'kicker-caps',
      indexStyle: 'boxed-mono',
      progressStyle: 'minimal-fraction',
      swipeCueStyle: 'pill',
      texture: 'corner-accent',
      fontPairingId: 'jakarta-inter',
      emphasisStyle: 'highlighter-pill',
    },
  },
  {
    id: 'cobalt-terminal',
    name: 'Cobalt Terminal',
    subtitle: 'Developer blueprint grid + cyan mono',
    category: 'saas',
    palette: {
      background: '#091529',
      surface: '#102240',
      text: '#E6F1FF',
      muted: '#93B4E0',
      accent: '#22D3EE',
      border: 'rgba(34,211,238,0.22)',
      mythAccent: '#FB7185',
      factAccent: '#34D399',
    },
    chrome: {
      cardRadius: 14,
      cardStyle: 'outlined',
      cardBorderWidth: 1.5,
      eyebrowStyle: 'pill',
      indexStyle: 'boxed-mono',
      progressStyle: 'bar-counter',
      swipeCueStyle: 'pill',
      texture: 'grid-lines',
      fontPairingId: 'mono-inter',
      emphasisStyle: 'accent-text',
    },
  },
  {
    id: 'soft-violet',
    name: 'Violet Studio',
    subtitle: 'Bright SaaS deck with floating white cards',
    category: 'saas',
    palette: {
      background: '#F5F3FF',
      surface: '#FFFFFF',
      text: '#1E1B4B',
      muted: '#4C1D95',
      accent: '#6D28D9',
      border: '#DDD6FE',
      mythAccent: '#DC2626',
      factAccent: '#059669',
    },
    chrome: {
      cardRadius: 24,
      cardStyle: 'elevated-shadow',
      cardBorderWidth: 1,
      eyebrowStyle: 'pill',
      indexStyle: 'pill-badge',
      progressStyle: 'segmented-dots',
      swipeCueStyle: 'pill',
      texture: 'dots',
      fontPairingId: 'jakarta-inter',
      emphasisStyle: 'highlighter-pill',
    },
  },
  {
    id: 'amber-journal',
    name: 'Amber Espresso',
    subtitle: 'Warm espresso dark + golden highlight',
    category: 'bold',
    palette: {
      background: '#171210',
      surface: '#221B17',
      text: '#FAF5F0',
      muted: '#C6B8AE',
      accent: '#F59E0B',
      border: 'rgba(245,158,11,0.25)',
      mythAccent: '#F87171',
      factAccent: '#34D399',
    },
    chrome: {
      cardRadius: 20,
      cardStyle: 'outlined',
      cardBorderWidth: 1.5,
      eyebrowStyle: 'kicker-caps',
      indexStyle: 'oversized-watermark',
      progressStyle: 'bar-counter',
      swipeCueStyle: 'arrow-line',
      texture: 'corner-accent',
      fontPairingId: 'dmserif-inter',
      emphasisStyle: 'accent-text',
    },
  },
];

/**
 * Looks up a `CarouselTemplate` by `id`, falling back to `CAROUSEL_TEMPLATES[0]` (`minimal-essay`)
 * when the ID is missing or obsolete.
 */
export function getCarouselTemplate(id: string): CarouselTemplate {
  return CAROUSEL_TEMPLATES.find((t) => t.id === id) ?? CAROUSEL_TEMPLATES[0]!;
}

/**
 * Combines a base structural `CarouselTemplate` with any optional BrandKit overrides
 * cleanly, keeping visual style decoupled from slide content.
 */
export function resolveEffectiveTemplate(
  templateId: string,
  brandKit: BrandKit
): CarouselTemplate {
  const base = getCarouselTemplate(templateId);
  return {
    ...base,
    // BrandKit colors take precedence when non-empty; structural tokens (`border`, `mythAccent`, `factAccent`, `backgroundEnd`) stay template-driven
    palette: {
      ...base.palette,
      background: brandKit.backgroundColor || base.palette.background,
      surface: brandKit.surfaceColor || base.palette.surface,
      text: brandKit.textColor || base.palette.text,
      accent: brandKit.accentColor || base.palette.accent,
    },
    // BrandKit texture/typography/emphasis override base defaults while preserving card chrome geometry
    chrome: {
      ...base.chrome,
      texture: brandKit.texture || base.chrome.texture,
      fontPairingId: brandKit.fontPairingId || base.chrome.fontPairingId,
      emphasisStyle: brandKit.emphasisStyle || base.chrome.emphasisStyle,
    },
  };
}
