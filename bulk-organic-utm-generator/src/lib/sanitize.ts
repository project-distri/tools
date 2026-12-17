/**
 * @module lib/sanitize
 * @description GA4-safe UTM parameter normalization, bulk subreddit token extraction,
 * custom X placement parsing, and parameter length checks.
 */

import type { SeparatorMode } from '../types/utm';

/**
 * Practical maximum character length per UTM parameter in Google Analytics 4 before
 * reporting truncation or row-warning flags are surfaced in the UI.
 */
export const GA4_MAX_PARAM_LENGTH = 100;

/** Configuration controlling delimiter and case normalization in `sanitizeUtmValue`. */
export interface SanitizeUtmConfig {
  /** Word delimiter substituted for spaces and unsupported punctuation (defaults to `'-'`). */
  separator?: SeparatorMode;
  /** Whether to convert ASCII letters to lowercase (defaults to `true`). */
  lowercase?: boolean;
}

/**
 * Normalizes a string into a GA4-safe UTM parameter value.
 * Strips diacritics, lowercases (by default), replaces spaces/punctuation with
 * the chosen separator, and collapses redundant edge or repeated separators.
 *
 * @param raw - Arbitrary user input (campaign name, term, placement label, etc.).
 * @param config - Optional separator and casing overrides.
 * @returns Sanitized ASCII slug, or `""` when no alphanumeric characters remain.
 */
export function sanitizeUtmValue(raw: string, config: SanitizeUtmConfig = {}): string {
  const separator = config.separator ?? '-';
  const shouldLowercase = config.lowercase ?? true;

  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  // Decompose accented characters into base ASCII letters + combining marks so diacritics drop cleanly.
  let normalized = trimmed.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  if (shouldLowercase) {
    normalized = normalized.toLowerCase();
  }

  // Preserve both `-` and `_` inside the token so curated slugs like `r_saas` survive hyphen mode.
  normalized = normalized.replace(/[^a-zA-Z0-9_-]+/g, separator);

  // Collapse repeated instances of the chosen separator.
  const escapedSep = separator === '-' ? '\\-' : '_';
  normalized = normalized.replace(new RegExp(`${escapedSep}{2,}`, 'g'), separator);

  // Strip leading/trailing hyphens or underscores produced by trimming punctuation.
  normalized = normalized.replace(/^[-_]+|[-_]+$/g, '');

  return normalized;
}

/** Normalized subreddit entry returned by `parseSubredditTokens`. */
export interface ParsedSubredditToken {
  /** Lowercase subreddit name (`[a-z0-9_]+`) used as the deduplication key and `r_<slug>` tag. */
  slug: string;
  /** Human-friendly `r/<SubName>` label preserving the entered casing. */
  display: string;
}

/**
 * Parses single or bulk subreddit entries (comma, semicolon, whitespace, or newline-delimited).
 * Accepts plain names ("SaaS"), prefixed names ("r/SaaS", "/r/SaaS/"),
 * and full Reddit URLs ("https://www.reddit.com/r/SideProject/comments/...").
 *
 * @param rawInput - Raw text entered or pasted into the custom subreddit field.
 * @returns Deduplicated (case-insensitive) list of parsed subreddit tokens in entry order.
 */
export function parseSubredditTokens(rawInput: string): ParsedSubredditToken[] {
  const rawTokens = rawInput
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const results: ParsedSubredditToken[] = [];

  for (const token of rawTokens) {
    let extracted = token;

    // Extract /r/<subName> from full or partial reddit.com URLs
    const redditUrlMatch = extracted.match(/(?:https?:\/\/)?(?:[\w-]+\.)?reddit\.com\/r\/([a-zA-Z0-9_]+)/i);
    if (redditUrlMatch?.[1]) {
      extracted = redditUrlMatch[1];
    } else {
      // Strip leading/trailing slashes and optional r/ prefix
      extracted = extracted.replace(/^\/+/, '').replace(/^r\//i, '').replace(/\/+.*$/, '');
    }

    const cleanName = extracted.replace(/[^a-zA-Z0-9_]/g, '');
    if (!cleanName) {
      continue;
    }

    // Deduplicate case-insensitively on slug while retaining the first entered display casing.
    const slug = cleanName.toLowerCase();
    if (seen.has(slug)) {
      continue;
    }

    seen.add(slug);
    results.push({
      slug,
      display: `r/${cleanName}`,
    });
  }

  return results;
}

/**
 * Normalizes a custom X (Twitter) placement label into display text and utm_content slug.
 *
 * @param rawInput - Placement name entered by the user (leading `@` or `#` characters are stripped).
 * @param config - Optional separator and casing configuration forwarded to `sanitizeUtmValue`.
 * @returns Display label plus sanitized `contentSlug`, or `null` when nothing valid remains.
 */
export function parseCustomXPlacement(
  rawInput: string,
  config: SanitizeUtmConfig = {}
): { label: string; contentSlug: string } | null {
  // Users often type handles/hashtags (`@Quote Tweet`, `#Pinned`); strip prefix sigils from the display label.
  const cleanedLabel = rawInput.trim().replace(/^[@#]+/, '').trim();
  if (!cleanedLabel) {
    return null;
  }

  const contentSlug = sanitizeUtmValue(cleanedLabel, config);
  if (!contentSlug) {
    return null;
  }

  return {
    label: cleanedLabel,
    contentSlug,
  };
}

/**
 * Checks whether a UTM parameter length stays within GA4's practical safe ceiling.
 *
 * @param value - Effective UTM parameter string to measure.
 * @returns `true` when `value.length <= GA4_MAX_PARAM_LENGTH` (100 chars).
 */
export function isGa4LengthSafe(value: string): boolean {
  return value.length <= GA4_MAX_PARAM_LENGTH;
}
