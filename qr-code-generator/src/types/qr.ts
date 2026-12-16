/**
 * @module types/qr
 * Domain Type Definitions for Never-Expiring Static QR & Photo QR Studio.
 */
import type { CornerDotType, CornerSquareType, DotType } from 'qr-code-styling';

export type QrRenderMode = 'classic' | 'photo';

export type QrErrorCorrectionSetting = 'auto' | 'L' | 'M' | 'Q' | 'H';

export type ResolvedEcLevel = 'L' | 'M' | 'Q' | 'H';

export type HalftoneDotShape = 'dot' | 'rounded' | 'square';

export type LogoMode = 'none' | 'sample' | 'uploaded';

export type PreviewContext = 'qr' | 'slide' | 'flyer';

export type ExportPngSize = 512 | 1024 | 2048;

export type MarginPreset = 'compact' | 'standard' | 'print';

export type ThemeMode = 'light' | 'dark';

export interface UtmConfig {
  enabled: boolean;
  campaign: string;
  source: string;
  medium: string;
  content: string;
}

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

export interface PreviewCardCopy {
  slideBadge: string;
  slideHeadline: string;
  slideSubtitle: string;
  flyerBadge: string;
  flyerSubtitle: string;
}

export interface QrToolState {
  destinationUrl: string;
  utm: UtmConfig;
  style: QrStyleConfig;
  cardCopy: PreviewCardCopy;
  exportSize: ExportPngSize;
  downloadFilename: string;
}

export interface ColorPreset {
  id: string;
  name: string;
  fgColor: string;
  fgGradientEnabled: boolean;
  fgColor2: string;
  bgColor: string;
}

export interface PhotoArtBackdropPreset {
  id: string;
  name: string;
  tagline: string;
  palette: [string, string, string];
  suggestedDarkTint: string;
  suggestedLightTint: string;
}

export interface UtmSurfacePreset {
  id: string;
  label: string;
  source: string;
  medium: string;
  content: string;
}
