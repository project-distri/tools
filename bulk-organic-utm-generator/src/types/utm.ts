export type ChannelGroupId = 'reddit' | 'x' | 'hackernews' | 'email' | 'more' | 'custom';

export type SeparatorMode = '-' | '_';

export type ExistingUtmPolicy = 'overwrite' | 'preserve';

export type XSourceMode = 'x' | 'twitter';

export type RedditMediumMode = 'social' | 'organic_social';

export type CopyFormat = 'urls' | 'markdown' | 'tsv';

export type ThemeMode = 'light' | 'dark';

export interface SanitizeOptions {
  separator: SeparatorMode;
  lowercase: boolean;
  xSource: XSourceMode;
  redditMedium: RedditMediumMode;
  existingUtmPolicy: ExistingUtmPolicy;
  includeRedditCommentVariant: boolean;
}

export interface ChannelPreset {
  id: string;
  group: Exclude<ChannelGroupId, 'custom'>;
  label: string;
  utmSource: string;
  utmMedium: string;
  utmContent: string;
  utmTerm?: string;
  defaultSelected?: boolean;
}

export interface CustomSubreddit {
  slug: string;
  display: string;
  selected: boolean;
}

export interface CustomXPlacement {
  id: string;
  label: string;
  contentSlug: string;
  selected: boolean;
}

export interface CustomChannelRow {
  id: string;
  label: string;
  utmSource: string;
  utmMedium: string;
  utmContent: string;
  utmTerm: string;
  enabled: boolean;
}

export interface RowOverride {
  utmContent?: string;
  utmTerm?: string;
}

export interface UtmParams {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  utmTerm: string;
}

export interface UrlVisualSegments {
  originAndPath: string;
  preservedQuery: string;
  utmQuery: string;
  hash: string;
}

export interface ParsedUrlResult {
  isValid: boolean;
  error: string | null;
  normalizedBase: string;
  hasAutoProtocol: boolean;
  preservedQueryKeys: string[];
  existingUtmKeys: string[];
  hasHash: boolean;
  hashValue: string;
}

export interface GeneratedUtmLink {
  id: string;
  group: ChannelGroupId;
  groupLabel: string;
  label: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  utmTerm: string;
  rawUrl: string;
  segments: UrlVisualSegments;
  warnings: string[];
  isOverridden: boolean;
}

export interface ToolState {
  destinationUrl: string;
  campaign: string;
  globalTerm: string;
  selectedPresetIds: string[];
  customSubreddits: CustomSubreddit[];
  customXPlacements: CustomXPlacement[];
  customRows: CustomChannelRow[];
  rowOverrides: Record<string, RowOverride>;
  options: SanitizeOptions;
}
