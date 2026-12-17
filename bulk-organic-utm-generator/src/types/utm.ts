/**
 * @module types/utm
 * @description Core domain types for channel presets, sanitization options, URL inspection,
 * generated UTM links, and serializable tool state.
 */

/** Logical channel categories displayed in the picker, output filter tabs, and row badges. */
export type ChannelGroupId = 'reddit' | 'x' | 'hackernews' | 'email' | 'more' | 'custom';

/** Word delimiter inserted by `sanitizeUtmValue` when collapsing spaces and punctuation. */
export type SeparatorMode = '-' | '_';

/** Strategy when the pasted destination URL already contains one or more of the 5 managed `utm_*` keys. */
export type ExistingUtmPolicy = 'overwrite' | 'preserve';

/** Selectable `utm_source` tag for X (Twitter) presets and custom X placements. */
export type XSourceMode = 'x' | 'twitter';

/** Selectable `utm_medium` tag for Reddit presets and custom subreddits. */
export type RedditMediumMode = 'social' | 'organic_social';

/** Supported bulk clipboard serialization formats in the output workbench. */
export type CopyFormat = 'urls' | 'markdown' | 'tsv';

/** Supported UI color themes, synchronized with `document.documentElement.classList` and embed hosts. */
export type ThemeMode = 'light' | 'dark';

/** Global formatting and link-generation flags controlled in Advanced Formatting Options. */
export interface SanitizeOptions {
  /** Delimiter used in place of whitespace/punctuation runs (`'-'` or `'_'`). */
  separator: SeparatorMode;
  /** Whether to normalize sanitized parameter values to lowercase (prevents GA4 row fragmentation). */
  lowercase: boolean;
  /** Source tag applied to X presets and custom X placements (`'x'` or `'twitter'`). */
  xSource: XSourceMode;
  /** Medium tag applied to Reddit presets and custom subreddits (`'social'` or `'organic_social'`). */
  redditMedium: RedditMediumMode;
  /** Whether newly generated UTM tags overwrite or defer to matching `utm_*` keys already on the pasted URL. */
  existingUtmPolicy: ExistingUtmPolicy;
  /** When true, expands each selected subreddit into separate `(Post)` and `(Comment)` links. */
  includeRedditCommentVariant: boolean;
}

/** Curated organic channel template defined in `CHANNEL_PRESETS`. */
export interface ChannelPreset {
  /** Stable identifier persisted in `ToolState.selectedPresetIds` and used for override lookups. */
  id: string;
  /** Display group (`'custom'` is reserved for user-defined rows). */
  group: Exclude<ChannelGroupId, 'custom'>;
  /** Human-readable placement label shown on chips and output rows. */
  label: string;
  /** Default `utm_source` value (may be overridden by `SanitizeOptions.xSource` for `'x'` presets). */
  utmSource: string;
  /** Default `utm_medium` value (may be overridden by `SanitizeOptions.redditMedium` for `'reddit'` presets). */
  utmMedium: string;
  /** Default `utm_content` slug identifying the placement. */
  utmContent: string;
  /** Optional preset-specific `utm_term` fallback when no global term or override is set. */
  utmTerm?: string;
  /** Included in the initial starter pack created by `createInitialToolState`. */
  defaultSelected?: boolean;
}

/** User-added subreddit parsed via `parseSubredditTokens` and persisted in tool state. */
export interface CustomSubreddit {
  /** Lowercase alphanumeric/underscore subreddit identifier used for deduplication and `r_<slug>` content tags. */
  slug: string;
  /** Formatted display name preserving original case (e.g., `r/SaaS`). */
  display: string;
  /** Whether this subreddit currently emits link row(s) in the output workbench. */
  selected: boolean;
}

/** User-added placement under the X (Twitter) group. */
export interface CustomXPlacement {
  /** Unique client-generated ID used as the generated row ID and override lookup key. */
  id: string;
  /** Human-readable label shown on the chip and output row. */
  label: string;
  /** Pre-sanitized slug used as the base `utm_content` value. */
  contentSlug: string;
  /** Whether this placement currently emits a link row. */
  selected: boolean;
}

/** Arbitrary user-defined channel row managed inside the "More Organic & Custom Channels" drawer. */
export interface CustomChannelRow {
  /** Unique client-generated ID; emitted link rows are keyed as `custom-row-${id}`. */
  id: string;
  /** Display label shown in the custom list and output row. */
  label: string;
  /** Raw `utm_source` input (sanitized during link generation). */
  utmSource: string;
  /** Raw `utm_medium` input (sanitized during link generation). */
  utmMedium: string;
  /** Raw `utm_content` input (sanitized during link generation). */
  utmContent: string;
  /** Raw `utm_term` input (sanitized during link generation). */
  utmTerm: string;
  /** Whether this custom row currently emits a link row. */
  enabled: boolean;
}

/** Per-row parameter overrides stored in `ToolState.rowOverrides` keyed by generated link `id`. */
export interface RowOverride {
  /** Optional raw override for `utm_content` (`undefined` falls back to channel default; `""` omits it). */
  utmContent?: string;
  /** Optional raw override for `utm_term` (`undefined` falls back to preset/global term; `""` omits it). */
  utmTerm?: string;
}

/** Canonical five-parameter UTM bundle passed to `buildUtmUrl` and returned as effective resolved values. */
export interface UtmParams {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  utmTerm: string;
}

/**
 * Partitioned URL parts whose concatenation (`originAndPath + preservedQuery + utmQuery + hash`)
 * equals `rawUrl`, enabling syntax-highlighted segment rendering without reparsing.
 */
export interface UrlVisualSegments {
  /** Origin plus normalized pathname (e.g., `https://distridash.com/pricing`). */
  originAndPath: string;
  /** Non-UTM query string including leading `?`, or `""` when none exist. */
  preservedQuery: string;
  /** Managed `utm_*` query string including leading `?` or `&`, or `""` when empty. */
  utmQuery: string;
  /** Trailing URL fragment including `#`, or `""` when absent. */
  hash: string;
}

/** Result of parsing and validating the user's destination URL input via `inspectDestinationUrl`. */
export interface ParsedUrlResult {
  /** True when the URL uses `http:`/`https:` and passes hostname validation. */
  isValid: boolean;
  /** Human-readable validation message when input is non-empty and invalid, otherwise `null`. */
  error: string | null;
  /** Canonical serialized URL string produced by native `URL`, or `""` if invalid. */
  normalizedBase: string;
  /** True when `inspectDestinationUrl` automatically prepended `http://` or `https://`. */
  hasAutoProtocol: boolean;
  /** Unique non-managed query parameter keys found on the destination URL (in encounter order). */
  preservedQueryKeys: string[];
  /** Unique managed `utm_*` keys already present on the destination URL (in encounter order). */
  existingUtmKeys: string[];
  /** True when the destination URL includes a non-empty `#hash` fragment. */
  hasHash: boolean;
  /** Raw `#hash` fragment string (including `#`), or `""`. */
  hashValue: string;
}

/** Fully built and validated UTM link record rendered in the workbench and exported to clipboard/CSV. */
export interface GeneratedUtmLink {
  /** Stable row ID matching preset ID, `${preset.id}__comment`, `custom-sub-*`, placement ID, or `custom-row-*`. */
  id: string;
  /** Channel group identifier for filtering and styling. */
  group: ChannelGroupId;
  /** Short group label from `GROUP_META[group].shortLabel` (used in badges and exports). */
  groupLabel: string;
  /** Placement label displayed in the UI and exported as `placement`. */
  label: string;
  /** Effective `utm_source` after sanitization and `existingUtmPolicy` resolution. */
  utmSource: string;
  /** Effective `utm_medium` after sanitization and `existingUtmPolicy` resolution. */
  utmMedium: string;
  /** Effective `utm_campaign` after sanitization and `existingUtmPolicy` resolution. */
  utmCampaign: string;
  /** Effective `utm_content` after sanitization, row override, and `existingUtmPolicy` resolution. */
  utmContent: string;
  /** Effective `utm_term` after sanitization, row override, and `existingUtmPolicy` resolution. */
  utmTerm: string;
  /** Complete ready-to-share URL string. */
  rawUrl: string;
  /** Segment breakdown corresponding directly to `rawUrl`. */
  segments: UrlVisualSegments;
  /** Non-blocking length warnings (e.g., effective parameter exceeding `GA4_MAX_PARAM_LENGTH`). */
  warnings: string[];
  /** True when a per-row `utmContent` or `utmTerm` override is currently active. */
  isOverridden: boolean;
}

/** Root serializable application state persisted to `localStorage` and `#s=` bookmark URL hashes. */
export interface ToolState {
  /** Raw destination URL text entered by the user. */
  destinationUrl: string;
  /** Raw campaign name text before GA4 sanitization. */
  campaign: string;
  /** Raw global `utm_term` fallback applied across rows unless overridden. */
  globalTerm: string;
  /** Ordered IDs of active `CHANNEL_PRESETS` items. */
  selectedPresetIds: string[];
  /** User-added custom subreddits. */
  customSubreddits: CustomSubreddit[];
  /** User-added custom X placements. */
  customXPlacements: CustomXPlacement[];
  /** User-added arbitrary custom UTM rows. */
  customRows: CustomChannelRow[];
  /** Map of generated row `id` -> per-row `utmContent`/`utmTerm` overrides. */
  rowOverrides: Record<string, RowOverride>;
  /** Global formatting, source/medium, collision policy, and variant expansion options. */
  options: SanitizeOptions;
}
