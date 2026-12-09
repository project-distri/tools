export type CardTemplate = 'minimal' | 'split' | 'framed' | 'terminal' | 'editorial';

export type BackgroundMode = 'gradient' | 'radial' | 'solid';

export type PatternOverlay = 'none' | 'dots' | 'grid' | 'glow';

export type FontStyle = 'sans' | 'serif' | 'mono';

export type LogoRadius = 'none' | 'rounded' | 'circle';

export type LogoSize = 'sm' | 'md' | 'lg';

export type LogoMode = 'sample' | 'uploaded' | 'none';

export type PreviewSurface = 'canvas' | 'x' | 'slack' | 'linkedin';

export type MetaFormat = 'html' | 'nextjs';

export type ThemeMode = 'light' | 'dark';

export interface CardConfig {
  badge: string;
  headline: string;
  subtext: string;
  footerBrand: string;
  template: CardTemplate;
  backgroundMode: BackgroundMode;
  bgColor1: string;
  bgColor2: string;
  accentColor: string;
  textColor: string;
  pattern: PatternOverlay;
  fontStyle: FontStyle;
  logoMode: LogoMode;
  uploadedLogoDataUrl: string;
  logoRadius: LogoRadius;
  logoSize: LogoSize;
  logoBackdrop: boolean;
}

export interface MetaConfig {
  pageUrl: string;
  siteName: string;
  imageUrl: string;
  imageAlt: string;
  twitterHandle: string;
  downloadFilename: string;
}

export interface SocialCardToolState {
  card: CardConfig;
  meta: MetaConfig;
}

export interface ColorPalettePreset {
  id: string;
  name: string;
  backgroundMode: BackgroundMode;
  bgColor1: string;
  bgColor2: string;
  accentColor: string;
  textColor: string;
}
