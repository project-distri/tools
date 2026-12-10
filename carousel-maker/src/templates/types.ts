import type {
  BackgroundTexture,
  EmphasisStyle,
  FontPairingId,
} from '../types/carousel';

export type TemplateCategory = 'editorial' | 'minimal' | 'saas' | 'bold';

export type CardChromeStyle = 'elevated-shadow' | 'outlined' | 'glass' | 'flat';
export type EyebrowStyle = 'pill' | 'kicker-caps' | 'underline-bar';
export type IndexBadgeStyle =
  | 'oversized-watermark'
  | 'pill-badge'
  | 'boxed-mono'
  | 'minimal-slash';
export type ProgressIndicatorStyle = 'bar-counter' | 'segmented-dots' | 'minimal-fraction';
export type SwipeCueStyle = 'pill' | 'arrow-line';

export interface TemplatePalette {
  background: string;
  backgroundEnd?: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  border: string;
  mythAccent: string;
  factAccent: string;
}

export interface TemplateChrome {
  cardRadius: number;
  cardStyle: CardChromeStyle;
  cardBorderWidth: number;
  eyebrowStyle: EyebrowStyle;
  indexStyle: IndexBadgeStyle;
  progressStyle: ProgressIndicatorStyle;
  swipeCueStyle: SwipeCueStyle;
  texture: BackgroundTexture;
  fontPairingId: FontPairingId;
  emphasisStyle: EmphasisStyle;
  headingUppercase?: boolean;
}

export interface CarouselTemplate {
  id: string;
  name: string;
  subtitle: string;
  category: TemplateCategory;
  palette: TemplatePalette;
  chrome: TemplateChrome;
}
