/**
 * @module lib/urlBuilder
 * @description Destination URL validation via native `URL`, non-UTM query and `#hash`
 * preservation, `existingUtmPolicy` resolution, and bulk link generation across presets,
 * custom subreddits, custom X placements, and custom rows.
 */

import { CHANNEL_PRESETS, GROUP_META } from '../data/channels';
import type {
  ChannelGroupId,
  ExistingUtmPolicy,
  GeneratedUtmLink,
  ParsedUrlResult,
  ToolState,
  UrlVisualSegments,
  UtmParams,
} from '../types/utm';
import { GA4_MAX_PARAM_LENGTH, sanitizeUtmValue } from './sanitize';

// Reject non-web/executable schemes before auto-prefixing `https://` so inputs like `javascript:alert(1)` fail safely.
const DISALLOWED_SCHEMES_RE = /^(javascript|data|vbscript|file|mailto|tel|blob):/i;
const EXPLICIT_SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//;
// Bare local development hosts default to `http://` instead of `https://` when no scheme is supplied.
const LOCALHOST_HOST_RE = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i;
// Only the 5 canonical UTM parameters are managed/replaced; auxiliary tags such as `utm_id` are preserved verbatim.
const MANAGED_UTM_KEYS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
]);

/** Case-insensitively checks whether a query parameter belongs to the 5 managed UTM tags. */
function isManagedUtmKey(key: string): boolean {
  return MANAGED_UTM_KEYS.has(key.toLowerCase());
}

/**
 * Parses and validates a founder's destination URL while preserving query params and hash fragments.
 *
 * @param rawUrl - Raw destination string typed or pasted by the user.
 * @returns Structured inspection metadata including validation errors, normalized URL, and detected query/hash parts.
 */
export function inspectDestinationUrl(rawUrl: string): ParsedUrlResult {
  const trimmed = rawUrl.trim();

  if (!trimmed) {
    return {
      isValid: false,
      error: null,
      normalizedBase: '',
      hasAutoProtocol: false,
      preservedQueryKeys: [],
      existingUtmKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  if (DISALLOWED_SCHEMES_RE.test(trimmed)) {
    return {
      isValid: false,
      error: 'Enter a valid http:// or https:// web URL.',
      normalizedBase: '',
      hasAutoProtocol: false,
      preservedQueryKeys: [],
      existingUtmKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  const hasExplicitScheme = EXPLICIT_SCHEME_RE.test(trimmed);
  let candidate = trimmed;
  let hasAutoProtocol = false;

  if (!hasExplicitScheme) {
    const defaultProtocol = LOCALHOST_HOST_RE.test(trimmed) ? 'http://' : 'https://';
    candidate = `${defaultProtocol}${trimmed}`;
    hasAutoProtocol = true;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      isValid: false,
      error: 'Could not parse URL. Check domain and path formatting.',
      normalizedBase: '',
      hasAutoProtocol: false,
      preservedQueryKeys: [],
      existingUtmKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      isValid: false,
      error: 'Only http:// and https:// URLs are supported.',
      normalizedBase: '',
      hasAutoProtocol: false,
      preservedQueryKeys: [],
      existingUtmKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  // Require a dot in public hostnames so bare single words (e.g., "distridash") fail early,
  // while permitting dotless local hosts (`localhost`, `127.0.0.1`, bracketed IPv6).
  const host = parsed.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host.startsWith('[');
  if (!host || (!isLocal && !host.includes('.'))) {
    return {
      isValid: false,
      error: 'Include a full domain name (e.g. yourdomain.com).',
      normalizedBase: '',
      hasAutoProtocol: false,
      preservedQueryKeys: [],
      existingUtmKeys: [],
      hasHash: false,
      hashValue: '',
    };
  }

  const preservedQueryKeys: string[] = [];
  const existingUtmKeys: string[] = [];

  for (const [key] of parsed.searchParams.entries()) {
    if (isManagedUtmKey(key)) {
      if (!existingUtmKeys.includes(key)) {
        existingUtmKeys.push(key);
      }
    } else if (!preservedQueryKeys.includes(key)) {
      preservedQueryKeys.push(key);
    }
  }

  return {
    isValid: true,
    error: null,
    normalizedBase: parsed.toString(),
    hasAutoProtocol,
    preservedQueryKeys,
    existingUtmKeys,
    hasHash: Boolean(parsed.hash),
    hashValue: parsed.hash,
  };
}

/**
 * Builds a single UTM-tagged URL while preserving non-UTM query parameters and the trailing #hash.
 *
 * @param parsed - Validated URL inspection result from `inspectDestinationUrl`.
 * @param utm - Sanitized UTM values proposed for this channel row.
 * @param policy - Collision strategy (`'overwrite'` replaces existing managed keys; `'preserve'` keeps them).
 * @returns Full `rawUrl`, syntax-highlightable `segments`, and final `effectiveUtm` values.
 */
export function buildUtmUrl(
  parsed: ParsedUrlResult,
  utm: UtmParams,
  policy: ExistingUtmPolicy
): { rawUrl: string; segments: UrlVisualSegments; effectiveUtm: UtmParams } {
  const url = new URL(parsed.normalizedBase);
  const hash = url.hash;
  const originAndPath = `${url.origin}${url.pathname}`;

  const preservedEntries: Array<[string, string]> = [];
  const existingUtmMap = new Map<string, string>();

  // Partition existing query params into preserved non-UTM pairs vs managed `utm_*` collisions.
  for (const [key, value] of url.searchParams.entries()) {
    if (isManagedUtmKey(key)) {
      if (policy === 'preserve' && !existingUtmMap.has(key.toLowerCase())) {
        existingUtmMap.set(key.toLowerCase(), value);
      }
    } else {
      preservedEntries.push([key, value]);
    }
  }

  // Serialize preserved and UTM query strings separately so UI segment coloring matches `rawUrl` byte-for-byte.
  const preservedParams = new URLSearchParams();
  for (const [key, value] of preservedEntries) {
    preservedParams.append(key, value);
  }
  const preservedStr = preservedParams.toString();
  const preservedQuery = preservedStr ? `?${preservedStr}` : '';

  const effectiveSource =
    policy === 'preserve' && existingUtmMap.has('utm_source')
      ? (existingUtmMap.get('utm_source') ?? '')
      : utm.utmSource;
  const effectiveMedium =
    policy === 'preserve' && existingUtmMap.has('utm_medium')
      ? (existingUtmMap.get('utm_medium') ?? '')
      : utm.utmMedium;
  const effectiveCampaign =
    policy === 'preserve' && existingUtmMap.has('utm_campaign')
      ? (existingUtmMap.get('utm_campaign') ?? '')
      : utm.utmCampaign;
  const effectiveContent =
    policy === 'preserve' && existingUtmMap.has('utm_content')
      ? (existingUtmMap.get('utm_content') ?? '')
      : utm.utmContent;
  const effectiveTerm =
    policy === 'preserve' && existingUtmMap.has('utm_term')
      ? (existingUtmMap.get('utm_term') ?? '')
      : utm.utmTerm;

  const utmParams = new URLSearchParams();
  if (effectiveSource) utmParams.set('utm_source', effectiveSource);
  if (effectiveMedium) utmParams.set('utm_medium', effectiveMedium);
  if (effectiveCampaign) utmParams.set('utm_campaign', effectiveCampaign);
  if (effectiveContent) utmParams.set('utm_content', effectiveContent);
  if (effectiveTerm) utmParams.set('utm_term', effectiveTerm);

  const utmStr = utmParams.toString();
  // Prefix UTM parameters with `&` when preserved query parameters already opened `?`, otherwise `?`.
  const utmPrefix = preservedQuery ? '&' : '?';
  const utmQuery = utmStr ? `${utmPrefix}${utmStr}` : '';

  const segments: UrlVisualSegments = {
    originAndPath,
    preservedQuery,
    utmQuery,
    hash,
  };

  return {
    rawUrl: `${segments.originAndPath}${segments.preservedQuery}${segments.utmQuery}${segments.hash}`,
    segments,
    effectiveUtm: {
      utmSource: effectiveSource,
      utmMedium: effectiveMedium,
      utmCampaign: effectiveCampaign,
      utmContent: effectiveContent,
      utmTerm: effectiveTerm,
    },
  };
}

/** Normalized intermediate channel candidate prior to override resolution and URL assembly. */
interface CandidateChannelItem {
  id: string;
  group: ChannelGroupId;
  label: string;
  utmSource: string;
  utmMedium: string;
  utmContent: string;
  utmTerm: string;
}

/**
 * Generates the ordered, deduplicated list of standardized organic UTM links for the current state.
 *
 * @param state - Full serializable `ToolState` from the UI.
 * @param parsedUrl - Result of `inspectDestinationUrl(state.destinationUrl)`.
 * @returns Ordered `GeneratedUtmLink` list (empty when `parsedUrl.isValid` is `false`).
 */
export function generateAllLinks(state: ToolState, parsedUrl: ParsedUrlResult): GeneratedUtmLink[] {
  if (!parsedUrl.isValid) {
    return [];
  }

  const sanitizeConfig = {
    separator: state.options.separator,
    lowercase: state.options.lowercase,
  };

  const sanitizedCampaign = sanitizeUtmValue(state.campaign, sanitizeConfig);
  const sanitizedGlobalTerm = sanitizeUtmValue(state.globalTerm, sanitizeConfig);

  const candidates: CandidateChannelItem[] = [];
  const selectedSet = new Set(state.selectedPresetIds);

  // 1. Selected preset channels (preserving curated group order)
  for (const preset of CHANNEL_PRESETS) {
    if (!selectedSet.has(preset.id)) {
      continue;
    }

    const effectiveSource = preset.group === 'x' ? state.options.xSource : preset.utmSource;
    const effectiveMedium = preset.group === 'reddit' ? state.options.redditMedium : preset.utmMedium;

    if (preset.group === 'reddit' && state.options.includeRedditCommentVariant) {
      candidates.push({
        id: preset.id,
        group: preset.group,
        label: `${preset.label} (Post)`,
        utmSource: effectiveSource,
        utmMedium: effectiveMedium,
        utmContent: `${preset.utmContent}_post`,
        utmTerm: preset.utmTerm ?? '',
      });
      candidates.push({
        id: `${preset.id}__comment`,
        group: preset.group,
        label: `${preset.label} (Comment)`,
        utmSource: effectiveSource,
        utmMedium: effectiveMedium,
        utmContent: `${preset.utmContent}_comment`,
        utmTerm: preset.utmTerm ?? '',
      });
    } else {
      candidates.push({
        id: preset.id,
        group: preset.group,
        label: preset.label,
        utmSource: effectiveSource,
        utmMedium: effectiveMedium,
        utmContent: preset.utmContent,
        utmTerm: preset.utmTerm ?? '',
      });
    }
  }

  // 2. Custom subreddits (deduplicated against preset Reddit subs)
  const presetSubSlugs = new Set(
    CHANNEL_PRESETS.filter((p) => p.group === 'reddit').map((p) => p.utmContent.replace(/^r_/, ''))
  );

  for (const sub of state.customSubreddits) {
    if (!sub.selected || presetSubSlugs.has(sub.slug)) {
      continue;
    }

    const baseId = `custom-sub-${sub.slug}`;
    const baseContent = `r_${sub.slug}`;

    if (state.options.includeRedditCommentVariant) {
      candidates.push({
        id: baseId,
        group: 'reddit',
        label: `${sub.display} (Post)`,
        utmSource: 'reddit',
        utmMedium: state.options.redditMedium,
        utmContent: `${baseContent}_post`,
        utmTerm: '',
      });
      candidates.push({
        id: `${baseId}__comment`,
        group: 'reddit',
        label: `${sub.display} (Comment)`,
        utmSource: 'reddit',
        utmMedium: state.options.redditMedium,
        utmContent: `${baseContent}_comment`,
        utmTerm: '',
      });
    } else {
      candidates.push({
        id: baseId,
        group: 'reddit',
        label: sub.display,
        utmSource: 'reddit',
        utmMedium: state.options.redditMedium,
        utmContent: baseContent,
        utmTerm: '',
      });
    }
  }

  // 3. Custom X placements
  for (const placement of state.customXPlacements) {
    if (!placement.selected) {
      continue;
    }
    candidates.push({
      id: placement.id,
      group: 'x',
      label: placement.label,
      utmSource: state.options.xSource,
      utmMedium: 'social',
      utmContent: placement.contentSlug,
      utmTerm: '',
    });
  }

  // 4. Fully custom rows
  for (const row of state.customRows) {
    if (!row.enabled) {
      continue;
    }
    const source = sanitizeUtmValue(row.utmSource, sanitizeConfig);
    const medium = sanitizeUtmValue(row.utmMedium, sanitizeConfig);
    if (!source && !medium) {
      continue;
    }

    candidates.push({
      id: `custom-row-${row.id}`,
      group: 'custom',
      label: row.label.trim() || source || 'Custom',
      utmSource: source,
      utmMedium: medium,
      utmContent: sanitizeUtmValue(row.utmContent, sanitizeConfig),
      utmTerm: sanitizeUtmValue(row.utmTerm, sanitizeConfig),
    });
  }

  return candidates.map((item) => {
    const override = state.rowOverrides[item.id];
    // Check `!== undefined` rather than truthiness so an explicit empty override clears a default/global tag.
    const hasContentOverride = override?.utmContent !== undefined;
    const hasTermOverride = override?.utmTerm !== undefined;

    const finalContent = hasContentOverride
      ? sanitizeUtmValue(override.utmContent ?? '', sanitizeConfig)
      : sanitizeUtmValue(item.utmContent, sanitizeConfig);

    const rawDefaultTerm = item.utmTerm || sanitizedGlobalTerm;
    const finalTerm = hasTermOverride
      ? sanitizeUtmValue(override.utmTerm ?? '', sanitizeConfig)
      : rawDefaultTerm;

    const finalSource = sanitizeUtmValue(item.utmSource, sanitizeConfig);
    const finalMedium = sanitizeUtmValue(item.utmMedium, sanitizeConfig);

    const { rawUrl, segments, effectiveUtm } = buildUtmUrl(
      parsedUrl,
      {
        utmSource: finalSource,
        utmMedium: finalMedium,
        utmCampaign: sanitizedCampaign,
        utmContent: finalContent,
        utmTerm: finalTerm,
      },
      state.options.existingUtmPolicy
    );

    // Warn on the final post-policy `effectiveUtm` values (which may come from preserved URL params).
    const warnings: string[] = [];
    const paramChecks: Array<[string, string]> = [
      ['utm_source', effectiveUtm.utmSource],
      ['utm_medium', effectiveUtm.utmMedium],
      ['utm_campaign', effectiveUtm.utmCampaign],
      ['utm_content', effectiveUtm.utmContent],
      ['utm_term', effectiveUtm.utmTerm],
    ];
    for (const [name, value] of paramChecks) {
      if (value.length > GA4_MAX_PARAM_LENGTH) {
        warnings.push(`${name} exceeds ${GA4_MAX_PARAM_LENGTH} chars`);
      }
    }

    return {
      id: item.id,
      group: item.group,
      groupLabel: GROUP_META[item.group].shortLabel,
      label: item.label,
      utmSource: effectiveUtm.utmSource,
      utmMedium: effectiveUtm.utmMedium,
      utmCampaign: effectiveUtm.utmCampaign,
      utmContent: effectiveUtm.utmContent,
      utmTerm: effectiveUtm.utmTerm,
      rawUrl,
      segments,
      warnings,
      isOverridden: hasContentOverride || hasTermOverride,
    };
  });
}
