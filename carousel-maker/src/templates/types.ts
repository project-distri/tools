/**
 * @module templates/types
 *
 * Structural visual template schema separating presentation geometry and chrome
 * (`CarouselTemplate`) from slide copy (`SlideItem`) and brand overrides (`BrandKit`).
 *
 * Role in app pipeline:
 * - Defines the declarative contract implemented by `CAROUSEL_TEMPLATES` in
 *   `templates/registry.ts` and consumed by `engine/slideRenderer.ts` after merging
 *   active `BrandKit` overrides via `resolveEffectiveTemplate`.
 *
 * Inputs / Outputs:
 * - Pure TypeScript interfaces and union types.
 *
 * Critical invariants & gotchas:
 * - Geometric values (`cardRadius`, `cardBorderWidth`) are expressed in logical canvas
 *   pixels (`px`). Setting `cardRadius: 0` produces sharp architectural corners (e.g.,
 *   `swiss-bold`), which `slideRenderer.ts` also propagates to index/progress/button badges.
 * - `palette.background`, `palette.surface`, `palette.text`, and `palette.accent` must
 *   remain `#RGB` or `#RRGGBB` hex colors for `parseHexRgb` / `relativeLuminance`, whereas
 *   `palette.border` may use CSS `rgba(...)` strings directly passed to `ctx.strokeStyle`.
 */

import type {
  BackgroundTexture,
  EmphasisStyle,
  FontPairingId,
} from '../types/carousel';

/** Visual category tabs for filtering templates in template pickers. */
export type TemplateCategory = 'editorial' | 'minimal' | 'saas' | 'bold';

/**
 * Card container rendering mode applied in `drawTemplateCard`:
 * - `elevated-shadow`: Draws soft drop shadow + surface fill + border stroke.
 * - `outlined`: Draws surface fill + border stroke with no shadow.
 * - `glass`: Draws surface fill + translucent/crisp border stroke.
 * - `flat`: Draws surface fill without a border stroke unless an override color is supplied.
 */
export type CardChromeStyle = 'elevated-shadow' | 'outlined' | 'glass' | 'flat';

/** Visual style for uppercased slide kicker text in `drawEyebrow`. */
export type EyebrowStyle = 'pill' | 'kicker-caps' | 'underline-bar';

/** Visual style for numeric slide index tokens (`01`, `02`, ...) in `drawIndex`. */
export type IndexBadgeStyle =
  | 'oversized-watermark'
  | 'pill-badge'
  | 'boxed-mono'
  | 'minimal-slash';

/** Visual style for slide deck completion indicators in the slide footer. */
export type ProgressIndicatorStyle = 'bar-counter' | 'segmented-dots' | 'minimal-fraction';

/** Visual style for the `"Swipe →"` footer affordance on non-final visible slides. */
export type SwipeCueStyle = 'pill' | 'arrow-line';

/**
 * Color tokens defining a template's base surfaces, typography inks, and comparison accents.
 */
export interface TemplatePalette {
  /** Base canvas fill color (`#RGB`/`#RRGGBB` hex). */
  background: string;
  /** Optional linear-gradient bottom-right stop color (`#RGB`/`#RRGGBB` hex) drawn by `drawSlideBackground`. */
  backgroundEnd?: string;
  /** Card background color (`#RGB`/`#RRGGBB` hex). */
  surface: string;
  /** Primary heading and card text color (`#RGB`/`#RRGGBB` hex). */
  text: string;
  /** Secondary text color token (note: `slideRenderer.ts` also derives 68%-alpha text ink from `text`). */
  muted: string;
  /** Brand/CTA highlight color (`#RGB`/`#RRGGBB` hex). */
  accent: string;
  /** Card border stroke color (hex or `rgba(...)`). */
  border: string;
  /** Accent border/badge color for the negative card in `myth-vs-fact` slides. */
  mythAccent: string;
  /** Accent border/badge color for the positive card in `myth-vs-fact` slides. */
  factAccent: string;
}

/**
 * Structural chrome, spacing, and typography defaults associated with a `CarouselTemplate`.
 */
export interface TemplateChrome {
  /** Corner radius (`px`) for cards (`0` yields crisp square edges across cards and UI badges). */
  cardRadius: number;
  /** Card surface elevation/border preset. */
  cardStyle: CardChromeStyle;
  /** Border stroke thickness (`px`). */
  cardBorderWidth: number;
  /** Kicker treatment above headlines. */
  eyebrowStyle: EyebrowStyle;
  /** Numeric badge style for `classic-point` slides. */
  indexStyle: IndexBadgeStyle;
  /** Footer progress indicator format. */
  progressStyle: ProgressIndicatorStyle;
  /** Footer swipe cue format. */
  swipeCueStyle: SwipeCueStyle;
  /** Default procedural backdrop texture. */
  texture: BackgroundTexture;
  /** Default typography pairing ID. */
  fontPairingId: FontPairingId;
  /** Default `**bold**` emphasis treatment. */
  emphasisStyle: EmphasisStyle;
  /** When `true`, forces slide headlines to uppercase in `drawStyledLines`. */
  headingUppercase?: boolean;
}

/**
 * Complete declarative template specification combining identity metadata, `palette`, and `chrome`.
 */
export interface CarouselTemplate {
  /** Stable template ID stored in `CarouselDeck.templateId`. */
  id: string;
  /** Human-readable template name. */
  name: string;
  /** Short aesthetic description displayed under the template title. */
  subtitle: string;
  /** Filter group for template browser tabs. */
  category: TemplateCategory;
  /** Color tokens. */
  palette: TemplatePalette;
  /** Structural geometry and typography chrome. */
  chrome: TemplateChrome;
}
