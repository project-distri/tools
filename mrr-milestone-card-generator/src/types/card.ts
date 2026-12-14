/**
 * @module types/card
 * Normalized Schema & Domain Contracts for Build-in-Public MRR & Milestone Card Generator.
 *
 * Architectural Role:
 * - Defines the single immutable-friendly JSON document state (`MilestoneCardState`) shared across:
 *   1. Form inputs & preset buttons (`components/MilestoneControls.tsx`)
 *   2. Pure HTML5 Canvas 2D renderer (`engine/cardRenderer.ts`)
 *   3. URL `#hash` bookmark serialization & LocalStorage persistence (`lib/storage.ts`)
 *   4. Companion zero-AI social post writer (`engine/postTemplates.ts`)
 * - All UI theme choices (`ThemeMode`), Canvas aesthetic themes (`ThemeId`), aspect ratios
 *   (`AspectRatioId`), and layout variants (`CardLayoutMode`) are enumerated strictly for type safety.
 */

/** Three structural card layouts selectable in the studio or pre-bound by milestone presets. */
export type CardLayoutMode = 'hero-curve' | 'attribution' | 'launch-update';

/** Built-in normalized trajectory curve shapes for rapid zero-friction mockups. */
export type CurvePresetId = 'steady-climb' | 'hockey-stick' | 'breakout-spike' | 'v-recovery' | 'none';

/** Switches curve engine between curated shapes vs comma/line-separated real founder numbers. */
export type CurveMode = 'preset' | 'custom';

/** Output social card canvas dimensions tailored for X, LinkedIn, and Instagram feeds. */
export type AspectRatioId = '16:9-hd' | '16:9-x' | '1:1' | '4:5';

/** Curated high-contrast Canvas theme identifiers. */
export type ThemeId =
  | 'midnight-obsidian'
  | 'stripe-blurple'
  | 'clean-paper'
  | 'terminal-green'
  | 'glass-gradient'
  | 'sunset-copper';

/** Subtle overlay surface treatments drawn across the backdrop prior to the inner card panel. */
export type BackgroundTextureId = 'glow' | 'dots' | 'grid' | 'solid';

/** Logo source mode rendered alongside `productName` and `productHandle`. */
export type LogoMode = 'none' | 'monogram' | 'sample' | 'uploaded';

/** Light/Dark UI workspace appearance (independent of Canvas card theme). */
export type ThemeMode = 'light' | 'dark';

/** Supporting KPI chip rendered below the hero metric (maximum 3 pills recommended for mobile legibility). */
export interface StatPill {
  id: string;
  label: string;
  value: string;
  delta?: string;
}

/** Single revenue/signup channel entry used on the signature `attribution` layout card. */
export interface ChannelSlice {
  id: string;
  label: string;
  value: number;
  color: string;
}

/**
 * Full serializable generator state persisted to `localStorage` and shareable via URL `#hash`.
 * Note: Fresh cold-start initializes copy strings empty so founders aren't forced to delete
 * unwanted brand prefills; the Canvas paints a crisp structural wireframe until populated.
 */
export interface MilestoneCardState {
  layoutMode: CardLayoutMode;
  milestoneTemplateId: string;

  /** Top pill label identifying the milestone (e.g. "🚀 $1K MRR", "✨ First $1 Online"). */
  milestoneBadge: string;
  /** Oversized centerpiece figure (e.g. "$1,040", "1,000 Users", "v2.0"). */
  heroMetric: string;
  /** Descriptive line underneath hero figure (e.g. "Monthly Recurring Revenue"). */
  heroSubtitle: string;
  /** Growth or delta badge auto-colored green (+/↑) or red (-/↓) (e.g. "+42% MoM"). */
  heroDelta: string;
  /** Timeline context badge (e.g. "Month 4 · Bootstrapped"). */
  timeWindow: string;

  /** Secondary KPI pills rendered cleanly in a row below hero metrics (up to 3). */
  statPills: StatPill[];
  /** Shipped changelog/highlight bullets rendered cleanly when `layoutMode === 'launch-update'`. */
  launchHighlights: string[];

  /** Sparkline & growth trajectory configuration (used on `hero-curve`). */
  curveMode: CurveMode;
  curvePreset: CurvePresetId;
  customSeriesInput: string;
  showCurveAreaFill: boolean;

  /** Revenue/traffic attribution breakdown configuration (used on `attribution`). */
  channels: ChannelSlice[];
  channelUnit: 'percent' | 'currency';

  /** Product branding & logo configuration rendered in card header. */
  productName: string;
  productHandle: string;
  logoMode: LogoMode;
  uploadedLogoDataUrl: string;
  logoRadius: 'rounded' | 'circle';
  logoBackdrop: boolean;

  /** Visual theme, optional custom accent hex, texture, corner geometry, and opt-in footer. */
  themeId: ThemeId;
  customAccentHex: string;
  texture: BackgroundTextureId;
  cardCorner: 'rounded' | 'sharp';
  showMadeWithDistriDash: boolean;

  /** Output dimensions preset and slugified download filename base. */
  ratioId: AspectRatioId;
  exportFilename: string;
}

/** Curated Canvas color palette + Chrome tokens decoupled from card copy. */
export interface CardThemeSpec {
  id: ThemeId;
  name: string;
  tagline: string;
  isDark: boolean;
  bgStart: string;
  bgEnd: string;
  surface: string;
  surfaceBorder: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  accentSecondary: string;
  positiveBg: string;
  positiveText: string;
  negativeBg: string;
  negativeText: string;
  fontFamily: string;
  monoFontFamily: string;
}

/** Dimension specification for supported social feed ratios. */
export interface RatioSpec {
  id: AspectRatioId;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  hint: string;
}

/** One of the 12 curated founder milestone templates + optional SEO `?preset=` slug alias. */
export interface MilestoneTemplatePreset {
  id: string;
  seoSlug: string;
  category: 'revenue' | 'users' | 'launch' | 'attribution';
  name: string;
  shortLabel: string;
  patch: Partial<MilestoneCardState>;
}
