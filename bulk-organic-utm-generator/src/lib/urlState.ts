import { createInitialToolState, DEFAULT_OPTIONS } from '../data/channels';
import type { ThemeMode, ToolState } from '../types/utm';
import { getInitialEmbedTheme, getInitialHashFromContext } from '../../../shared/embed';

const STORAGE_KEY = 'distridash_bulk_utm_state_v1';
const THEME_STORAGE_KEY = 'distridash_bulk_utm_theme_v1';
const HASH_PREFIX = '#s=';

function encodeUtf8Base64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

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
 */
export function encodeStateToHash(state: ToolState): string {
  const json = JSON.stringify(state);
  return `${HASH_PREFIX}${encodeUtf8Base64Url(json)}`;
}

/**
 * Restores initial state from URL hash `#s=...` first, falling back to localStorage, then defaults.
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

const DEFAULT_STATE_JSON = JSON.stringify(createInitialToolState());

/**
 * Persists tool state to localStorage and updates the current URL hash without creating history entries.
 * Keeps the URL clean when state matches untouched defaults.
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
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
    }
  } catch {
    // Ignore history API errors
  }
}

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
