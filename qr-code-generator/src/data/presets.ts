/**
 * @module data/presets
 * Curated Presets, Style Option Tables & Initial/Example Studio State Factories.
 *
 * Architectural Role:
 * - Centralizes built-in procedural Photo QR scene palettes (`PHOTO_ART_BACKDROPS`),
 *   one-click UTM surface attribution presets (`UTM_SURFACE_PRESETS`), Classic Vector color
 *   themes (`QR_COLOR_PRESETS`), module/corner geometry tables, and clean cold-start vs
 *   example state factories consumed by `App.tsx`, `QrControls.tsx`, and `storage.ts`.
 */
import type { CornerDotType, CornerSquareType, DotType } from 'qr-code-styling';
import type {
  ColorPreset,
  PhotoArtBackdropPreset,
  QrToolState,
  UtmSurfacePreset,
} from '../types/qr';

/**
 * Curated offline procedural artwork scenes available in Photo / Art QR mode (`renderMode: 'photo'`),
 * paired with contrast-matched default dark/light module tints.
 */
export const PHOTO_ART_BACKDROPS: PhotoArtBackdropPreset[] = [
  {
    id: 'nordic-aurora',
    name: 'Nordic Aurora',
    tagline: 'Cobalt twilight & glacier teal glow',
    palette: ['#0f172a', '#1e3a8a', '#0d9488'],
    suggestedDarkTint: '#09090b',
    suggestedLightTint: '#ffffff',
  },
  {
    id: 'sunset-dune',
    name: 'Sunset Dune',
    tagline: 'Plum horizon & amber desert light',
    palette: ['#4c1d95', '#be185d', '#fb923c'],
    suggestedDarkTint: '#1e1b4b',
    suggestedLightTint: '#fffbeb',
  },
  {
    id: 'emerald-canopy',
    name: 'Emerald Canopy',
    tagline: 'Botanical forest depth & mint highlights',
    palette: ['#022c22', '#065f46', '#6ee7b7'],
    suggestedDarkTint: '#022c22',
    suggestedLightTint: '#f0fdf4',
  },
  {
    id: 'cyber-horizon',
    name: 'Cyber Horizon',
    tagline: 'Electric sky & neon magenta beam',
    palette: ['#09090b', '#1e1b4b', '#db2777'],
    suggestedDarkTint: '#09090b',
    suggestedLightTint: '#f8fafc',
  },
  {
    id: 'cherry-blossom',
    name: 'Blossom Wash',
    tagline: 'Soft rose petals & pastel warmth',
    palette: ['#fff1f2', '#fbcfe8', '#f472b6'],
    suggestedDarkTint: '#4c0519',
    suggestedLightTint: '#ffffff',
  },
];

/**
 * Quick-fill UTM attribution templates for common offline/video distribution surfaces
 * (`Conference Slide`, `Print Flyer / Sticker`, `YouTube / Video`, `Booth / Packaging`).
 */
export const UTM_SURFACE_PRESETS: UtmSurfacePreset[] = [
  {
    id: 'conference',
    label: 'Conference Slide',
    source: 'conference',
    medium: 'slides',
    content: 'qr_slide',
  },
  {
    id: 'flyer',
    label: 'Print Flyer / Sticker',
    source: 'print',
    medium: 'flyer',
    content: 'qr_flyer',
  },
  {
    id: 'video',
    label: 'YouTube / Video',
    source: 'youtube',
    medium: 'video',
    content: 'qr_overlay',
  },
  {
    id: 'booth',
    label: 'Booth / Packaging',
    source: 'offline',
    medium: 'packaging',
    content: 'qr_box',
  },
];

/** Curated Classic Vector color themes covering light paper, brand gradients, and dark-card surfaces. */
export const QR_COLOR_PRESETS: ColorPreset[] = [
  {
    id: 'classic-ink',
    name: 'Classic Ink',
    fgColor: '#09090b',
    fgGradientEnabled: false,
    fgColor2: '#27272a',
    bgColor: '#ffffff',
  },
  {
    id: 'indigo-gradient',
    name: 'Indigo Brand',
    fgColor: '#4f46e5',
    fgGradientEnabled: true,
    fgColor2: '#7c3aed',
    bgColor: '#ffffff',
  },
  {
    id: 'emerald-clean',
    name: 'Emerald Ink',
    fgColor: '#065f46',
    fgGradientEnabled: true,
    fgColor2: '#059669',
    bgColor: '#ffffff',
  },
  {
    id: 'ocean-slate',
    name: 'Ocean Slate',
    fgColor: '#0f172a',
    fgGradientEnabled: true,
    fgColor2: '#0284c7',
    bgColor: '#ffffff',
  },
  {
    id: 'sunset-ember',
    name: 'Sunset Coral',
    fgColor: '#7c2d12',
    fgGradientEnabled: true,
    fgColor2: '#ea580c',
    bgColor: '#fffbf7',
  },
  {
    id: 'dark-card',
    name: 'Dark Card',
    fgColor: '#f8fafc',
    fgGradientEnabled: false,
    fgColor2: '#e2e8f0',
    bgColor: '#09090b',
  },
  {
    id: 'midnight-violet',
    name: 'Midnight Violet',
    fgColor: '#c4b5fd',
    fgGradientEnabled: true,
    fgColor2: '#38bdf8',
    bgColor: '#0f172a',
  },
  {
    id: 'warm-paper',
    name: 'Warm Paper',
    fgColor: '#1c1917',
    fgGradientEnabled: false,
    fgColor2: '#44403c',
    bgColor: '#fafaf9',
  },
];

/** Supported Classic Vector data-module geometries mapped directly to `qr-code-styling` `DotType`. */
export const DOT_STYLE_OPTIONS: Array<{ id: DotType; label: string }> = [
  { id: 'rounded', label: 'Rounded' },
  { id: 'dots', label: 'Dots' },
  { id: 'classy-rounded', label: 'Smooth' },
  { id: 'square', label: 'Sharp' },
  { id: 'extra-rounded', label: 'Soft' },
];

/** Paired 7x7 finder outer-frame and 3x3 inner-eye presets shared across Classic and Photo QR modes. */
export const CORNER_STYLE_OPTIONS: Array<{
  id: string;
  label: string;
  square: CornerSquareType;
  dot: CornerDotType;
}> = [
  { id: 'rounded', label: 'Rounded', square: 'extra-rounded', dot: 'dot' },
  { id: 'square', label: 'Square', square: 'square', dot: 'square' },
  { id: 'dot', label: 'Circle', square: 'dot', dot: 'dot' },
];

/** Fallback preview payload encoded before the user enters a valid destination URL. */
export const SAMPLE_PREVIEW_URL = 'https://yourdomain.com';

/**
 * Builds the clean cold-start `QrToolState` with blank URL/UTM inputs and safe defaults
 * (`ecLevel: 'auto'`, `marginPreset: 'standard'`, and opt-in Photo QR toggles disabled).
 */
export function createInitialToolState(): QrToolState {
  return {
    destinationUrl: '',
    utm: {
      enabled: false,
      campaign: '',
      source: '',
      medium: '',
      content: '',
    },
    style: {
      renderMode: 'classic',
      ecLevel: 'auto',
      fgColor: '#09090b',
      fgGradientEnabled: false,
      fgColor2: '#4f46e5',
      bgColor: '#ffffff',
      dotType: 'rounded',
      cornerSquareType: 'extra-rounded',
      cornerDotType: 'dot',
      logoMode: 'none',
      uploadedLogoDataUrl: '',
      logoScale: 0.3,
      marginPreset: 'standard',
      photoPresetId: 'nordic-aurora',
      photoDataUrl: '',
      photoOpacity: 0.84,
      halftoneDotScale: 0.6,
      halftoneShape: 'rounded',
      photoDarkTint: '#09090b',
      photoLightTint: '#ffffff',
      // Keep full-bleed margin & micro-dots opt-in so default Photo QR maximizes camera lock headroom
      photoBleedMargin: false,
      photoClearDots: false,
    },
    cardCopy: {
      slideBadge: 'Keynote Slide',
      slideHeadline: 'Try the live demo right now',
      slideSubtitle: 'Point your phone camera at the QR code to open {domain}',
      flyerBadge: 'Scan To Open',
      flyerSubtitle: 'Direct link · Never expires',
    },
    exportSize: 1024,
    downloadFilename: 'qr-code',
  };
}

/**
 * Builds a realistic populated launch-slide preset used by the header `Try Example` action
 * (demonstrating UTM tagging, `#signup` hash preservation, gradient modules, and sample center emblem).
 */
export function createExampleToolState(): QrToolState {
  return {
    destinationUrl: 'https://distridash.com/demo#signup',
    utm: {
      enabled: true,
      campaign: 'saas-conf-2026',
      source: 'conference',
      medium: 'slides',
      content: 'qr_slide',
    },
    style: {
      renderMode: 'classic',
      ecLevel: 'auto',
      fgColor: '#4f46e5',
      fgGradientEnabled: true,
      fgColor2: '#7c3aed',
      bgColor: '#ffffff',
      dotType: 'rounded',
      cornerSquareType: 'extra-rounded',
      cornerDotType: 'dot',
      logoMode: 'sample',
      uploadedLogoDataUrl: '',
      logoScale: 0.3,
      marginPreset: 'standard',
      photoPresetId: 'nordic-aurora',
      photoDataUrl: '',
      photoOpacity: 0.84,
      halftoneDotScale: 0.6,
      halftoneShape: 'rounded',
      photoDarkTint: '#09090b',
      photoLightTint: '#ffffff',
      photoBleedMargin: false,
      photoClearDots: false,
    },
    cardCopy: {
      slideBadge: 'DistriDash Launch Demo',
      slideHeadline: 'Track every scan to Stripe MRR',
      slideSubtitle: 'Scan with your camera to open {domain}',
      flyerBadge: 'Scan To Try Live',
      flyerSubtitle: 'Live telemetry · Static QR never expires',
    },
    exportSize: 1024,
    downloadFilename: 'distridash-slide-qr',
  };
}
