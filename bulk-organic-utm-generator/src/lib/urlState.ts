/**
 * @module lib/urlState
 * @description Client-side state persistence (`localStorage` + UTF-8 Base64URL `#s=` URL hash)
 * and theme management, with iframe embed bridge integration via `shared/embed`.
 */

import { createInitialToolState, DEFAULT_OPTIONS } from '../data/channels';
import type { ThemeMode, ToolState } from '../types/utm';
import { getInitialEmbedTheme, getInitialHashFromContext } from '../../../shared/embed';

const STORAGE_KEY = 'distridash_bulk_utm_state_v1';
const THEME_STORAGE_KEY = 'distridash_bulk_utm_theme_v1';
const HASH_PREFIX = '#s=';

/** Encodes a UTF-8 JSON string into unpadded URL-safe Base64 (safe for Unicode emojis and accents). */
function encodeUtf8Base64Url(input: string): string {
  // Encode UTF-8 bytes first because `btoa` throws `InvalidCharacterError` on non-Latin1 code points.
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decodes an unpadded URL-safe Base64 token back into a UTF-8 string. */
function decodeUtf8Base64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const paddingNeeded = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(paddingNeeded);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Validates and normalizes untrusted JSON loaded from a `#s=` URL bookmark or `localStorage`,
 * falling back per-field to defaults so stale or partial payloads never crash hydration.
 */
function hydrateToolState(raw: unknown): ToolState | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const candidate = raw as Partial<ToolState>;
  const defaults = createInitialToolState();

  return {
    destinationUrl: typeof candidate.destinationUrl === 'string' ? candidate.destinationUrl : defaults.destinationUrl,
    campaign: typeof candidate.campaign === 'string' ? candidate.campaign : defaults.campaign,
    globalTerm: typeof candidate.globalTerm === 'string' ? candidate.globalTerm : defaults.globalTerm,
    selectedPresetIds: Array.isArray(candidate.selectedPresetIds)
      ? candidate.selectedPresetIds.filter((id): id is string => typeof id === 'string')
      : defaults.selectedPresetIds,
    customSubreddits: Array.isArray(candidate.customSubreddits)
      ? candidate.customSubreddits.filter(
          (item) =>
            item &&
            typeof item === 'object' &&
            typeof item.slug === 'string' &&
            typeof item.display === 'string' &&
            typeof item.selected === 'boolean'
        )
      : defaults.customSubreddits,
    customXPlacements: Array.isArray(candidate.customXPlacements)
      ? candidate.customXPlacements.filter(
          (item) =>
            item &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.label === 'string' &&
            typeof item.contentSlug === 'string' &&
            typeof item.selected === 'boolean'
        )
      : defaults.customXPlacements,
    customRows: Array.isArray(candidate.customRows)
      ? candidate.customRows.filter(
          (item) =>
            item &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.label === 'string' &&
            typeof item.utmSource === 'string' &&
            typeof item.utmMedium === 'string' &&
            typeof item.utmContent === 'string' &&
            typeof item.utmTerm === 'string' &&
            typeof item.enabled === 'boolean'
        )
      : defaults.customRows,
    rowOverrides:
      candidate.rowOverrides && typeof candidate.rowOverrides === 'object'
        ? candidate.rowOverrides
        : defaults.rowOverrides,
    options: {
      ...DEFAULT_OPTIONS,
      ...(candidate.options && typeof candidate.options === 'object' ? candidate.options : {}),
    },
  };
}

/**
 * Serializes tool state into a bookmarkable URL hash token (`#s=...`).
 *
 * @param state - Full current `ToolState`.
 * @returns Hash string prefixed with `#s=`.
 */
export function encodeStateToHash(state: ToolState): string {
  const json = JSON.stringify(state);
  return `${HASH_PREFIX}${encodeUtf8Base64Url(json)}`;
}

/**
 * Restores initial state from URL hash `#s=...` first, falling back to localStorage, then defaults.
 * In embed mode, `getInitialHashFromContext` checks the iframe hash before reading the parent window hash.
 *
 * @returns Hydrated `ToolState` plus the source it was restored from.
 */
export function loadInitialToolState(): { state: ToolState; restoredFrom: 'hash' | 'storage' | 'default' } {
  if (typeof window !== 'undefined') {
    const hash = getInitialHashFromContext();
    if (hash.startsWith(HASH_PREFIX)) {
      try {
        const json = decodeUtf8Base64Url(hash.slice(HASH_PREFIX.length));
        const parsed = hydrateToolState(JSON.parse(json));
        if (parsed) {
          return { state: parsed, restoredFrom: 'hash' };
        }
      } catch {
        // Ignore malformed bookmark hash and fall back cleanly
      }
    }

    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = hydrateToolState(JSON.parse(saved));
        if (parsed) {
          return { state: parsed, restoredFrom: 'storage' };
        }
      }
    } catch {
      // Ignore storage read errors in restricted environments
    }
  }

  return { state: createInitialToolState(), restoredFrom: 'default' };
}

// Snapshot baseline defaults once so untouched sessions leave `localStorage` and the URL hash empty.
const DEFAULT_STATE_JSON = JSON.stringify(createInitialToolState());

/**
 * Persists tool state to localStorage and updates the current URL hash without creating history entries.
 * Keeps the URL clean when state matches untouched defaults.
 *
 * @param state - Latest `ToolState` to serialize and store.
 */
export function persistToolState(state: ToolState): void {
  if (typeof window === 'undefined') {
    return;
  }

  const serialized = JSON.stringify(state);
  const isDefault = serialized === DEFAULT_STATE_JSON;

  try {
    if (isDefault) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore quota/storage errors
  }

  try {
    const nextHash = isDefault ? '' : encodeStateToHash(state);
    if (window.location.hash !== nextHash) {
      // Use `replaceState` so typing into inputs does not flood browser Back/Forward history.
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
    }
  } catch {
    // Ignore history API errors
  }
}

/**
 * Resolves initial color theme: embed host query/attribute overrides take precedence over `localStorage`.
 *
 * @returns `'light'` or `'dark'`.
 */
export function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'light';
  }
  const embedTheme = getInitialEmbedTheme();
  if (embedTheme) {
    return embedTheme;
  }
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'light';
}

/**
 * Persists the active color theme preference to `localStorage`.
 *
 * @param theme - Selected `'light'` or `'dark'` theme mode.
 */
export function saveTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage write errors
  }
}
