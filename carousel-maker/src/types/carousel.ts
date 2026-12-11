/**
 * @module types/carousel
 *
 * Core domain schema for the Carousel Maker studio.
 *
 * Role in app pipeline:
 * - Defines the canonical data structures shared across presets (`presets/*`),
 *   visual templates (`templates/*`), Zustand state (`state/store.ts`), browser
 *   persistence (`state/persistence.ts`), outline/CSV parsers (`engine/parsers.ts`),
 *   Canvas 2D composition (`engine/slideRenderer.ts`), and PDF/ZIP export (`engine/exporter.ts`).
 *
 * Inputs / Outputs:
 * - Pure TypeScript compile-time contracts; emits zero runtime code.
 *
 * Critical invariants & gotchas:
 * - Coordinate & margin dimensions (`PlatformSpec.width`/`height`, `SafeZoneMargins`,
 *   `TypographyGuardrailReport.resolvedHeadingPx`/`resolvedBodyPx`) are expressed in
 *   logical slide pixels (`px`) before any DPR export scaling.
 * - Color fields on `BrandKit` and `EditorialThemePreset` (`backgroundColor`,
 *   `surfaceColor`, `textColor`, `accentColor`) must be `#RGB` or `#RRGGBB` hex
 *   strings because `parseHexRgb` and `relativeLuminance` in `engine/contrast.ts`
 *   only parse 3- or 6-digit hex codes.
 * - `SlideItem` stores fields for all `SlideArchetype` layouts simultaneously so
 *   switching a slide's `archetype` is non-destructive and retains prior edits.
 */

/**
 * Supported social platform aspect-ratio and export target identifiers.
 */
export type PlatformPresetId =
  | 'linkedin-4x5'
  | 'instagram-3x4'
  | 'instagram-scheduler-4x5'
  | 'universal-1x1'
  | 'x-thread'
  | 'x-grid-2x1';

/**
 * Structural layout archetypes supported by `renderSlideToCanvas`.
 *
 * - `cover-hook`: Centered high-impact opening hook with eyebrow + bold headline + sub-promise.
 * - `classic-point`: Standard numbered point card with index badge, eyebrow, headline, and body card.
 * - `big-stat`: Oversized hero metric (`statValue`) paired with headline, context, and attribution.
 * - `myth-vs-fact`: Two-panel contrast layout comparing `mythText` (avoid) vs `factText` (do).
 * - `quote-callout`: Accent-ruled editorial quote card with oversized opening mark and `quoteAuthor`.
 * - `checklist`: Stacked check-badge cards (up to 5 items) from `checklistItems`.
 * - `image-showcase`: Framed screenshot showcase supporting 2-slide panoramic splits (`spanNextSlide`).
 * - `cta-qr`: Closing call-to-action card with brand identity, button, display URL, and optional QR code.
 */
export type SlideArchetype =
  | 'cover-hook'
  | 'classic-point'
  | 'big-stat'
  | 'myth-vs-fact'
  | 'quote-callout'
  | 'checklist'
  | 'image-showcase'
  | 'cta-qr';

/**
 * Procedural backdrop overlay textures rendered by `drawSlideBackground` in `engine/backgrounds.ts`.
 */
export type BackgroundTexture =
  | 'solid'
  | 'dots'
  | 'radial-glow'
  | 'paper-grain'
  | 'grid-lines'
  | 'corner-accent';

/**
 * Visual treatment applied to `**bold**` inline Markdown spans in `drawStyledLines`:
 * - `accent-text`: Colors emphasized spans with `palette.accent`.
 * - `highlighter-pill`: Draws a translucent accent pill behind bold text while preserving `palette.text`.
 */
export type EmphasisStyle = 'accent-text' | 'highlighter-pill';

/**
 * Curated Google Fonts / system fallback pairing identifiers defined in `presets/themes.ts`.
 */
export type FontPairingId =
  | 'jakarta-inter'
  | 'dmserif-inter'
  | 'space-inter'
  | 'outfit-jakarta'
  | 'instrument-inter'
  | 'mono-inter'
  | 'playfair-sourcesans';

/**
 * Typography pairing definition combining CSS font-family stacks and a Google Fonts CSS URL.
 */
export interface FontPairing {
  /** Stable identifier referenced by `BrandKit.fontPairingId` and `TemplateChrome.fontPairingId`. */
  id: FontPairingId;
  /** Human-readable pairing name shown in selectors. */
  label: string;
  /** CSS `font-family` stack used for headlines, stat numerals, and watermark indices. */
  headingFont: string;
  /** CSS `font-family` stack used for body copy, eyebrows, and footers. */
  bodyFont: string;
  /** Stylesheet URL injected into `document.head` by `ensureFontPairingReady`. */
  googleFontsHref: string;
}

/**
 * User-uploaded custom font binary encoded as a data URL for browser `FontFace` loading.
 */
export interface CustomFontAsset {
  /** Font family name passed to `new FontFace(name, ...)` and prepended to Canvas `ctx.font` stacks. */
  name: string;
  /** Base64 `data:` URL containing `.woff2`, `.ttf`, or `.otf` bytes. */
  dataUrl: string;
}

/**
 * Platform UI clearance margins in logical canvas pixels (`px`).
 */
export interface SafeZoneMargins {
  /** Top clearance (`px`) reserved above header/slide content. */
  top: number;
  /** Right clearance (`px`) reserved inside the canvas edge. */
  right: number;
  /** Bottom clearance (`px`) reserved below the slide footer/progress bar. */
  bottom: number;
  /** Left clearance (`px`) reserved inside the canvas edge. */
  left: number;
  /** Optional horizontal pixels (`px`) cropped per side on Instagram 3:4 profile grids (slide 1). */
  gridCropSidePx?: number;
  /** Hint indicating compact horizontal layouts that center/tighten vertical spacing. */
  verticalCenterLock?: boolean;
}

/**
 * Full target specification for a social carousel format (`presets/platforms.ts`).
 */
export interface PlatformSpec {
  /** Canonical preset identifier. */
  id: PlatformPresetId;
  /** Compact chip label used in toolbar pills. */
  shortLabel: string;
  /** Descriptive label explaining aspect ratio and target platform. */
  label: string;
  /** Logical canvas width in pixels (`px`). */
  width: number;
  /** Logical canvas height in pixels (`px`). */
  height: number;
  /** Aspect ratio label (e.g., `'4:5'`, `'3:4'`, `'1:1'`, `'2:1'`). */
  ratioLabel: string;
  /** Primary export pipeline recommended for this platform (`'pdf'` for LinkedIn, `'zip'` for IG/X). */
  defaultExportFormat: 'pdf' | 'zip';
  /** Image encoding used inside ZIP slide archives (`'jpeg'` or `'png'`). */
  allowedZipFormat: 'jpeg' | 'png';
  /** Platform upload size ceiling in megabytes (MB). */
  maxFileSizeMb: number;
  /** Summary note detailing slide-count and encoding constraints. */
  maxSlidesNote: string;
  /** Safe-zone inset margins (`px`) used both for layout padding and optional overlay guides. */
  safeZone: SafeZoneMargins;
  /** Optional advisory warning surfaced in the UI regarding platform crop or API rules. */
  platformWarning?: string;
}

/**
 * Color, texture, and typography preset applied across a deck/brand kit (`presets/themes.ts`).
 */
export interface EditorialThemePreset {
  /** Unique theme preset identifier. */
  id: string;
  /** Display name in theme pickers. */
  name: string;
  /** Base canvas `#RGB`/`#RRGGBB` hex color. */
  backgroundColor: string;
  /** Elevated card surface `#RGB`/`#RRGGBB` hex color. */
  surfaceColor: string;
  /** Primary foreground copy `#RGB`/`#RRGGBB` hex color. */
  textColor: string;
  /** Highlight/badge/CTA `#RGB`/`#RRGGBB` hex color. */
  accentColor: string;
  /** Procedural background overlay texture. */
  texture: BackgroundTexture;
  /** Default font pairing identifier. */
  fontPairingId: FontPairingId;
  /** Default `**bold**` emphasis treatment. */
  emphasisStyle: EmphasisStyle;
}

/**
 * Persistent creator identity and styling overrides layered onto structural `CarouselTemplate`s.
 */
export interface BrandKit {
  /** Unique kit identifier (`'kit-default'` for the starter kit). */
  id: string;
  /** User-facing kit label. */
  name: string;
  /** Optional circular avatar encoded as a Base64 data URL, or `null`. */
  avatarDataUrl: string | null;
  /** Author/brand display name shown in slide headers and CTA cards. */
  displayName: string;
  /** Social handle (e.g., `'@handle'`) shown in headers/footers. */
  handle: string;
  /** Website domain fallback displayed when `handle` is omitted or alongside it in CTA cards. */
  website: string;
  /** Short author bio metadata stored with the kit. */
  bio: string;
  /** Whether to draw the author avatar/name strip at the top of non-CTA, non-compact slides. */
  showAuthorHeader: boolean;
  /** Whether to draw `handle`/`website` in the bottom-right footer when the swipe cue is absent. */
  showAuthorFooter: boolean;
  /** Override canvas background color (`#RGB`/`#RRGGBB` hex). */
  backgroundColor: string;
  /** Override card surface color (`#RGB`/`#RRGGBB` hex). */
  surfaceColor: string;
  /** Override primary text color (`#RGB`/`#RRGGBB` hex). */
  textColor: string;
  /** Override accent color (`#RGB`/`#RRGGBB` hex). */
  accentColor: string;
  /** Inline `**bold**` span treatment. */
  emphasisStyle: EmphasisStyle;
  /** Procedural background texture overlay. */
  texture: BackgroundTexture;
  /** Active curated font pairing identifier. */
  fontPairingId: FontPairingId;
  /** Optional custom heading font upload overriding `headingFont`. */
  customHeadingFont: CustomFontAsset | null;
  /** Optional custom body font upload overriding `bodyFont`. */
  customBodyFont: CustomFontAsset | null;
}

/**
 * Single slide model holding copy and configuration across all `SlideArchetype` variants.
 */
export interface SlideItem {
  /** Unique slide identifier (e.g., `'slide-1'`, `'bp-...'`, `'slide-imp-...'`). */
  id: string;
  /** Active layout archetype governing how `renderSlideToCanvas` arranges fields. */
  archetype: SlideArchetype;
  /** When `true`, excluded from PDF/ZIP export and skipped in visible progress numbering. */
  hidden: boolean;
  /** Short kicker text rendered uppercased above the headline. */
  eyebrow: string;
  /** Slide index token (e.g., `'01'`) rendered on `classic-point` slides. */
  indexLabel: string;
  /** Primary slide headline (supports `**bold**` inline Markdown). */
  headline: string;
  /** Supporting paragraph copy (supports `**bold**` inline Markdown). */
  body: string;
  /** Hero metric string rendered large on `big-stat` slides (e.g., `'3.4×'`, `'+142%'`). */
  statValue: string;
  /** Source/context line anchored near the bottom of `big-stat` slides. */
  statAttribution: string;
  /** Heading label for the negative/avoid card on `myth-vs-fact` slides. */
  mythLabel: string;
  /** Body copy inside the negative/avoid card (supports `**bold**`). */
  mythText: string;
  /** Heading label for the positive/recommended card on `myth-vs-fact` slides. */
  factLabel: string;
  /** Body copy inside the positive/recommended card (supports `**bold**`). */
  factText: string;
  /** Attribution string prefixed with `— ` at the bottom of `quote-callout` cards. */
  quoteAuthor: string;
  /** Bullet lines rendered inside `checklist` cards (up to 5 non-empty items rendered). */
  checklistItems: string[];
  /** Uploaded screenshot/illustration data URL for `image-showcase` slides, or `null`. */
  imageDataUrl: string | null;
  /** Optional caption placed below the screenshot frame on `image-showcase` slides. */
  imageCaption: string;
  /** When `true` on slide `i`, splits `imageDataUrl` across slide `i` (left half) and slide `i + 1` (right half). */
  spanNextSlide: boolean;
  /** Primary CTA button label rendered inside `cta-qr` cards. */
  ctaButtonText: string;
  /** Destination URL displayed cleanly and encoded into the QR code on `cta-qr` slides. */
  ctaUrl: string;
  /** Whether to draw the QR module box (or placeholder prompt when `ctaUrl` is blank) on `cta-qr` slides. */
  ctaShowQr: boolean;
  /** When `true`, `buildTrackedCtaUrl` appends `utm_source`, `utm_medium`, and `utm_campaign` to QR URLs. */
  trackWithDistriDash: boolean;
}

/**
 * Top-level carousel document state serialized to IndexedDB / `localStorage` / JSON backup.
 */
export interface CarouselDeck {
  /** Deck identifier (`'deck-default'` initially). */
  id: string;
  /** Deck title used for export filenames and `utm_campaign` slugs. */
  title: string;
  /** Active target platform preset determining canvas size and safe zones. */
  platformId: PlatformPresetId;
  /** Image format used when exporting ZIP archives (`'jpeg'` or `'png'`). */
  zipImageFormat: 'jpeg' | 'png';
  /** Toggles safe-zone margin guides and IG grid-crop lines on the live preview stage. */
  showSafeZones: boolean;
  /** Toggles simulated LinkedIn/IG/X platform UI overlays when `showSafeZones` is enabled. */
  showMockPlatformUi: boolean;
  /** Enables slide progress indicator (`bar-counter`, `segmented-dots`, or `minimal-fraction`) when >1 slide is visible. */
  showProgressBar: boolean;
  /** Enables `"Swipe →"` cue on all visible slides except the final visible slide. */
  showSwipeCue: boolean;
  /** When `true`, allows `fitStyledTextBlock` to step font sizes down further (`18px` body / `30px` heading) to fit bounds. */
  autoFitText: boolean;
  /** Identifier of the active `BrandKit` in `CarouselStoreState.brandKits`. */
  brandKitId: string;
  /** Identifier of the structural `CarouselTemplate` in `templates/registry.ts`. */
  templateId: string;
  /** Ordered array of slides in the deck (invariant: at least 1 slide, and at least 1 `!hidden`). */
  slides: SlideItem[];
  /** Identifier of the currently selected slide in the editor stage. */
  activeSlideId: string;
  /** Companion social post caption composed alongside the carousel. */
  captionText: string;
}

/**
 * Per-slide typography and density telemetry emitted by `renderSlideToCanvas`.
 */
export interface TypographyGuardrailReport {
  /** Total word count across headline, body, and active archetype fields (excluding `**` tokens). */
  wordCount: number;
  /** Word count of `headline` on `cover-hook` slides (`0` on other archetypes). */
  coverWordCount: number;
  /** Final solved headline font size in logical pixels (`px`). */
  resolvedHeadingPx: number;
  /** Final solved body font size in logical pixels (`px`). */
  resolvedBodyPx: number;
  /** Human-readable guardrail warnings (e.g., cover >8 words, copy >60 words, font shrunk below floor). */
  warnings: string[];
}

/**
 * WCAG 2.1 contrast audit summary computed by `auditBrandContrast` in `engine/contrast.ts`.
 */
export interface ContrastAuditReport {
  /** Luminance contrast ratio (`1..21`) of `textColor` against `backgroundColor`. */
  textOnBgRatio: number;
  /** Luminance contrast ratio (`1..21`) of `textColor` against `surfaceColor`. */
  textOnSurfaceRatio: number;
  /** Minimum of `textOnBgRatio` and `textOnSurfaceRatio`. */
  minRatio: number;
  /** `true` when `minRatio >= 4.5` (WCAG 2.1 Level AA normal text requirement). */
  passesWcagAa: boolean;
}
