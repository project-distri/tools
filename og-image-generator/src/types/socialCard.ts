/**
 * @module socialCard
 * @description Core TypeScript domain types for 1200x630 social share card styling,
 * Open Graph / X Card metadata generation, live mockup surfaces, and theme state.
 */

/** Supported visual layout templates rendered on the 1200x630 canvas. */
export type CardTemplate = 'minimal' | 'split' | 'framed' | 'terminal' | 'editorial';

/** Canvas background fill strategy across one or two palette stops. */
export type BackgroundMode = 'gradient' | 'radial' | 'solid';

/** Subtle vector pattern or glow overlay composited above the background fill. */
export type PatternOverlay = 'none' | 'dots' | 'grid' | 'glow';

/** Typography preset applied to the card headline and description text blocks. */
export type FontStyle = 'sans' | 'serif' | 'mono';

/** Corner rounding applied to uploaded brand logos during canvas clipping. */
export type LogoRadius = 'none' | 'rounded' | 'circle';

/** Relative square bounding box size (`48px`, `64px`, or `84px`) for the brand logo. */
export type LogoSize = 'sm' | 'md' | 'lg';

/** Source selection controlling whether the card renders the sample mark, a user upload, or no logo. */
export type LogoMode = 'sample' | 'uploaded' | 'none';

/** Active stage view in the right-hand preview panel. */
export type PreviewSurface = 'canvas' | 'x' | 'slack' | 'linkedin';

/** Target code output format for generated social meta tags. */
export type MetaFormat = 'html' | 'nextjs';

/** Application UI color scheme mode. */
export type ThemeMode = 'light' | 'dark';

/** Complete visual and copy configuration for a 1200x630 social card. */
export interface CardConfig {
  /** Optional short top pill label (e.g., release tag or category). */
  badge: string;
  /** Primary display headline rendered on the card and used as `og:title`. */
  headline: string;
  /** Supporting summary copy rendered beneath the headline and used as `og:description`. */
  subtext: string;
  /** Footer brand mark or domain string anchored near the bottom edge. */
  footerBrand: string;
  /** Layout template governing positioning and decorative framing. */
  template: CardTemplate;
  /** Background fill algorithm (`gradient`, `radial`, or `solid`). */
  backgroundMode: BackgroundMode;
  /** Primary background hex color (and sole fill color when `backgroundMode` is `'solid'`). */
  bgColor1: string;
  /** Secondary background hex color used as gradient end stop or radial highlight core. */
  bgColor2: string;
  /** Accent hex color used for ambient sheen, pill tint, frame border, and sample logo mark. */
  accentColor: string;
  /** Primary foreground text hex color evaluated for WCAG contrast against background stops. */
  textColor: string;
  /** Decorative backdrop pattern overlay. */
  pattern: PatternOverlay;
  /** Headline/subtext font stack preset. */
  fontStyle: FontStyle;
  /** Whether to draw the built-in vector mark, an uploaded logo image, or omit the logo. */
  logoMode: LogoMode;
  /** Client-side Data URL (`image/png`, `image/jpeg`, `image/webp`, or normalized `image/svg+xml`). */
  uploadedLogoDataUrl: string;
  /** Clipping corner treatment for uploaded logos. */
  logoRadius: LogoRadius;
  /** Rendered logo size token (`sm`, `md`, or `lg`). */
  logoSize: LogoSize;
  /** Adds a frosted white backing tile behind dark transparent uploaded logos. */
  logoBackdrop: boolean;
}

/** Site and crawler metadata fields used for social feed mockups, PNG export, and tag generation. */
export interface MetaConfig {
  /** Canonical page URL (`og:url` and `twitter:url`). */
  pageUrl: string;
  /** Human-readable brand or publication name (`og:site_name`). */
  siteName: string;
  /** Public absolute HTTPS URL where the exported 1200x630 image will be hosted (`og:image`). */
  imageUrl: string;
  /** Accessible image description (`og:image:alt`); falls back to headline when empty. */
  imageAlt: string;
  /** Optional creator handle (`twitter:creator`), normalized with a leading `@`. */
  twitterHandle: string;
  /** Filename slug (without `.png`) used when downloading the rendered canvas. */
  downloadFilename: string;
}

/** Root persisted state combining card design controls and metadata settings. */
export interface SocialCardToolState {
  /** Visual card copy, template, palette, and logo configuration. */
  card: CardConfig;
  /** Publishing URLs, handles, and export filename configuration. */
  meta: MetaConfig;
}

/** Curated color theme preset selectable from the Style tab palette strip. */
export interface ColorPalettePreset {
  /** Stable identifier used as the React list key. */
  id: string;
  /** Human-readable palette label shown on hover/title tooltip. */
  name: string;
  /** Default background fill style associated with the palette. */
  backgroundMode: BackgroundMode;
  /** Primary background hex stop. */
  bgColor1: string;
  /** Secondary background hex stop. */
  bgColor2: string;
  /** Accent hex color. */
  accentColor: string;
  /** Foreground text hex color tuned for readability against `bgColor1` and `bgColor2`. */
  textColor: string;
}
