/**
 * @module types/qr
 * Domain Type Definitions for Never-Expiring Static QR & Photo QR Studio.
 */
import type { CornerDotType, CornerSquareType, DotType } from 'qr-code-styling';

/** Rendering pipeline mode (`'classic'` vector modules vs `'photo'` 3x3 halftone Canvas blending). */
export type QrRenderMode = 'classic' | 'photo';

/** User-selectable Reed-Solomon error correction setting (`'auto'` boosts automatically for logos/Photo QR). */
export type QrErrorCorrectionSetting = 'auto' | 'L' | 'M' | 'Q' | 'H';

/** Concrete ISO/IEC 18004 error correction level passed to the QR encoder (`7% | 15% | 25% | 30%`). */
export type ResolvedEcLevel = 'L' | 'M' | 'Q' | 'H';

/** Submodule glyph geometry used for data cells in Photo / Art QR mode. */
export type HalftoneDotShape = 'dot' | 'rounded' | 'square';

/** Center logo overlay mode (`'none'`, built-in `'sample'` SVG mark, or `'uploaded'` brand asset). */
export type LogoMode = 'none' | 'sample' | 'uploaded';

/** Stage mockup context tab (`'qr'` standalone, `'slide'` keynote deck, or `'flyer'` print card). */
export type PreviewContext = 'qr' | 'slide' | 'flyer';

/** Supported square raster export resolutions in pixels. */
export type ExportPngSize = 512 | 1024 | 2048;

/** Quiet-zone margin tier mapped to module counts (`2 / 4 / 5`) or export pixel ratios. */
export type MarginPreset = 'compact' | 'standard' | 'print';

/** Active studio UI color theme. */
export type ThemeMode = 'light' | 'dark';

/** Optional UTM attribution parameters appended cleanly by `urlBuilder.ts`. */
export interface UtmConfig {
  enabled: boolean;
  campaign: string;
  source: string;
  medium: string;
  content: string;
}

/** Complete visual configuration shared by Classic Vector (`qrOptions.ts`) and Photo QR (`halftoneQrRenderer.ts`). */
export interface QrStyleConfig {
  renderMode: QrRenderMode;
  ecLevel: QrErrorCorrectionSetting;
  fgColor: string;
  fgGradientEnabled: boolean;
  fgColor2: string;
  bgColor: string;
  dotType: DotType;
  cornerSquareType: CornerSquareType;
  cornerDotType: CornerDotType;
  logoMode: LogoMode;
  uploadedLogoDataUrl: string;
  logoScale: number; // 0.20 to 0.40
  marginPreset: MarginPreset;
  // Photo / Image QR (3x3 Submodule Halftoning) controls
  photoPresetId: string;
  photoDataUrl: string;
  photoOpacity: number; // 0.35 to 1.0
  halftoneDotScale: number; // 0.36 to 0.70
  halftoneShape: HalftoneDotShape;
  photoDarkTint: string;
  photoLightTint: string;
  /** Opt-in: paint photo/artwork across the outer quiet-zone margin too (off by default). */
  photoBleedMargin: boolean;
  /** Opt-in: switch to finer circular micro-dots so the underlying photo reads clearly (off by default). */
  photoClearDots: boolean;
}

/** Editable copy displayed in the `Slide Deck` and `Print Card` mockups and framed PNG exports. */
export interface PreviewCardCopy {
  slideBadge: string;
  slideHeadline: string;
  slideSubtitle: string;
  flyerBadge: string;
  flyerSubtitle: string;
}

/** Top-level serializable studio state persisted in `localStorage` and `#s=` hash bookmarks. */
export interface QrToolState {
  destinationUrl: string;
  utm: UtmConfig;
  style: QrStyleConfig;
  cardCopy: PreviewCardCopy;
  exportSize: ExportPngSize;
  downloadFilename: string;
}

/** Classic Vector foreground/background swatch preset displayed in `QrControls.tsx`. */
export interface ColorPreset {
  id: string;
  name: string;
  fgColor: string;
  fgGradientEnabled: boolean;
  fgColor2: string;
  bgColor: string;
}

/** Curated offline procedural backdrop preset for Photo / Art QR mode. */
export interface PhotoArtBackdropPreset {
  id: string;
  name: string;
  tagline: string;
  palette: [string, string, string];
  suggestedDarkTint: string;
  suggestedLightTint: string;
}

/** Quick-fill UTM surface preset for common offline/video distribution placements. */
export interface UtmSurfacePreset {
  id: string;
  label: string;
  source: string;
  medium: string;
  content: string;
}
