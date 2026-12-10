export type PlatformPresetId =
  | 'linkedin-4x5'
  | 'instagram-3x4'
  | 'instagram-scheduler-4x5'
  | 'universal-1x1'
  | 'x-thread'
  | 'x-grid-2x1';

export type SlideArchetype =
  | 'cover-hook'
  | 'classic-point'
  | 'big-stat'
  | 'myth-vs-fact'
  | 'quote-callout'
  | 'checklist'
  | 'image-showcase'
  | 'cta-qr';

export type BackgroundTexture =
  | 'solid'
  | 'dots'
  | 'radial-glow'
  | 'paper-grain'
  | 'grid-lines'
  | 'corner-accent';

export type EmphasisStyle = 'accent-text' | 'highlighter-pill';

export type FontPairingId =
  | 'jakarta-inter'
  | 'dmserif-inter'
  | 'space-inter'
  | 'outfit-jakarta'
  | 'instrument-inter'
  | 'mono-inter'
  | 'playfair-sourcesans';

export interface FontPairing {
  id: FontPairingId;
  label: string;
  headingFont: string;
  bodyFont: string;
  googleFontsHref: string;
}

export interface CustomFontAsset {
  name: string;
  dataUrl: string;
}

export interface SafeZoneMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
  gridCropSidePx?: number;
  verticalCenterLock?: boolean;
}

export interface PlatformSpec {
  id: PlatformPresetId;
  shortLabel: string;
  label: string;
  width: number;
  height: number;
  ratioLabel: string;
  defaultExportFormat: 'pdf' | 'zip';
  allowedZipFormat: 'jpeg' | 'png';
  maxFileSizeMb: number;
  maxSlidesNote: string;
  safeZone: SafeZoneMargins;
  platformWarning?: string;
}

export interface EditorialThemePreset {
  id: string;
  name: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  accentColor: string;
  texture: BackgroundTexture;
  fontPairingId: FontPairingId;
  emphasisStyle: EmphasisStyle;
}

export interface BrandKit {
  id: string;
  name: string;
  avatarDataUrl: string | null;
  displayName: string;
  handle: string;
  website: string;
  bio: string;
  showAuthorHeader: boolean;
  showAuthorFooter: boolean;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  accentColor: string;
  emphasisStyle: EmphasisStyle;
  texture: BackgroundTexture;
  fontPairingId: FontPairingId;
  customHeadingFont: CustomFontAsset | null;
  customBodyFont: CustomFontAsset | null;
}

export interface SlideItem {
  id: string;
  archetype: SlideArchetype;
  hidden: boolean;
  eyebrow: string;
  indexLabel: string;
  headline: string;
  body: string;
  statValue: string;
  statAttribution: string;
  mythLabel: string;
  mythText: string;
  factLabel: string;
  factText: string;
  quoteAuthor: string;
  checklistItems: string[];
  imageDataUrl: string | null;
  imageCaption: string;
  spanNextSlide: boolean;
  ctaButtonText: string;
  ctaUrl: string;
  ctaShowQr: boolean;
  trackWithDistriDash: boolean;
}

export interface CarouselDeck {
  id: string;
  title: string;
  platformId: PlatformPresetId;
  zipImageFormat: 'jpeg' | 'png';
  showSafeZones: boolean;
  showMockPlatformUi: boolean;
  showProgressBar: boolean;
  showSwipeCue: boolean;
  autoFitText: boolean;
  brandKitId: string;
  themePresetId: string;
  slides: SlideItem[];
  activeSlideId: string;
  captionText: string;
}

export interface TypographyGuardrailReport {
  wordCount: number;
  coverWordCount: number;
  resolvedHeadingPx: number;
  resolvedBodyPx: number;
  warnings: string[];
}

export interface ContrastAuditReport {
  textOnBgRatio: number;
  textOnSurfaceRatio: number;
  minRatio: number;
  passesWcagAa: boolean;
}
