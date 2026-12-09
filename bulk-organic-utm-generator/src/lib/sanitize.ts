import type { SeparatorMode } from '../types/utm';

export const GA4_MAX_PARAM_LENGTH = 100;

export interface SanitizeUtmConfig {
  separator?: SeparatorMode;
  lowercase?: boolean;
}

/**
 * Normalizes a string into a GA4-safe UTM parameter value.
 * Strips diacritics, lowercases (by default), replaces spaces/punctuation with
 * the chosen separator, and collapses redundant edge or repeated separators.
 */
export function sanitizeUtmValue(raw: string, config: SanitizeUtmConfig = {}): string {
  const separator = config.separator ?? '-';
  const shouldLowercase = config.lowercase ?? true;

  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  let normalized = trimmed.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  if (shouldLowercase) {
    normalized = normalized.toLowerCase();
  }

  // Keep ASCII alphanumerics, hyphens, and underscores; turn any other run into separator.
  normalized = normalized.replace(/[^a-zA-Z0-9_-]+/g, separator);

  // Collapse repeated instances of the chosen separator.
  const escapedSep = separator === '-' ? '\\-' : '_';
  normalized = normalized.replace(new RegExp(`${escapedSep}{2,}`, 'g'), separator);

  // Strip leading/trailing hyphens or underscores produced by trimming punctuation.
  normalized = normalized.replace(/^[-_]+|[-_]+$/g, '');

  return normalized;
}

export interface ParsedSubredditToken {
  slug: string;
  display: string;
}

/**
 * Parses single or bulk subreddit entries (comma, semicolon, whitespace, or newline-delimited).
 * Accepts plain names ("SaaS"), prefixed names ("r/SaaS", "/r/SaaS/"),
 * and full Reddit URLs ("https://www.reddit.com/r/SideProject/comments/...").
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
 */
export function parseCustomXPlacement(
  rawInput: string,
  config: SanitizeUtmConfig = {}
): { label: string; contentSlug: string } | null {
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
 */
export function isGa4LengthSafe(value: string): boolean {
  return value.length <= GA4_MAX_PARAM_LENGTH;
}
