import type { CornerDotType, CornerSquareType, DotType } from 'qr-code-styling';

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
  fgColor: string;
  fgGradientEnabled: boolean;
  fgColor2: string;
  bgColor: string;
  dotType: DotType;
  cornerSquareType: CornerSquareType;
  cornerDotType: CornerDotType;
  logoMode: LogoMode;
  uploadedLogoDataUrl: string;
  logoScale: number; // 0.22 to 0.4
  marginPreset: MarginPreset;
}

export interface QrToolState {
  destinationUrl: string;
  utm: UtmConfig;
  style: QrStyleConfig;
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

export interface UtmSurfacePreset {
  id: string;
  label: string;
  source: string;
  medium: string;
  content: string;
}
