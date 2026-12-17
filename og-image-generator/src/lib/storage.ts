/**
 * @module storage
 * @description Client-side state persistence combining `localStorage`, Base64URL `#s=`
 * bookmark hashes, and embed-host theme/hash synchronization via `shared/embed`.
 */
import { createInitialToolState } from '../data/presets';
import type { SocialCardToolState, ThemeMode } from '../types/socialCard';
import { getInitialEmbedTheme, getInitialHashFromContext } from '../../../shared/embed';

const STORAGE_KEY = 'distridash_og_image_state_v1';
const THEME_STORAGE_KEY = 'distridash_og_image_theme_v1';
const HASH_PREFIX = '#s=';
const DEFAULT_STATE_JSON = JSON.stringify(createInitialToolState());

// Uses TextEncoder before btoa() so Unicode headlines (em-dashes, accents, emoji) encode cleanly into Base64URL.
function encodeUtf8Base64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Reverses Base64URL padding/alphabet and decodes UTF-8 bytes back into JSON text.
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

// Merges persisted partial objects over current defaults so older bookmarks hydrate safely after schema additions.
function hydrateState(raw: unknown): SocialCardToolState | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const defaults = createInitialToolState();
  const candidate = raw as Partial<SocialCardToolState>;

  return {
    card: {
      ...defaults.card,
      ...(candidate.card && typeof candidate.card === 'object' ? candidate.card : {}),
    },
    meta: {
      ...defaults.meta,
      ...(candidate.meta && typeof candidate.meta === 'object' ? candidate.meta : {}),
    },
  };
}

/**
 * Serializes card & meta setup to a Base64URL hash (`#s=...`) while stripping uploaded logo
 * payloads larger than `2048` chars (and falling back to `'sample'`) so shareable URLs
 * never hit browser URL-length limits.
 */
export function encodeStateToHash(state: SocialCardToolState): string {
  const hashSafeState: SocialCardToolState = {
    ...state,
    card: {
      ...state.card,
      uploadedLogoDataUrl:
        state.card.uploadedLogoDataUrl.length <= 2048 ? state.card.uploadedLogoDataUrl : '',
      logoMode:
        state.card.logoMode === 'uploaded' && state.card.uploadedLogoDataUrl.length > 2048
          ? 'sample'
          : state.card.logoMode,
    },
  };
  return `${HASH_PREFIX}${encodeUtf8Base64Url(JSON.stringify(hashSafeState))}`;
}

/**
 * Hydrates initial tool state on boot using precedence:
 * 1. Bookmark URL hash (`#s=...` from current window or same-origin embed parent),
 * 2. `localStorage` (`distridash_og_image_state_v1`),
 * 3. Blank default state from {@link createInitialToolState}.
 */
export function loadInitialToolState(): SocialCardToolState {
  if (typeof window !== 'undefined') {
    const hash = getInitialHashFromContext();
    if (hash.startsWith(HASH_PREFIX)) {
      try {
        const json = decodeUtf8Base64Url(hash.slice(HASH_PREFIX.length));
        const parsed = hydrateState(JSON.parse(json));
        if (parsed) {
          return parsed;
        }
      } catch {
        // Ignore malformed bookmark hash
      }
    }

    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = hydrateState(JSON.parse(saved));
        if (parsed) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }

  return createInitialToolState();
}

/**
 * Persists tool state to `localStorage` and synchronizes the `#s=` URL hash via
 * `history.replaceState`. Clears both when state matches the clean default so resets
 * leave no stale query/hash artifacts.
 */
export function persistToolState(state: SocialCardToolState): void {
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
    // Ignore storage quota errors (e.g., very large logo data URLs)
  }

  try {
    const nextHash = isDefault ? '' : encodeStateToHash(state);
    if (window.location.hash !== nextHash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${nextHash}`
      );
    }
  } catch {
    // Ignore history API errors
  }
}

/**
 * Resolves initial UI theme using embed context hints (`?theme=`, `data-theme`, or
 * same-origin parent class) before falling back to `localStorage` or `'light'`.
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
    // Ignore storage errors
  }
  return 'light';
}

/**
 * Persists the standalone UI theme selection (`'light'` | `'dark'`) to `localStorage`.
 */
export function saveTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}
