/**
 * @module lib/storage
 * LocalStorage Persistence, Theme Preference, and URL `#s=` Bookmark Serialization.
 *
 * Architectural Role:
 * - Hydration priority on boot (`loadInitialToolState`):
 *   1. URL `#s=<base64url>` bookmark hash (restores shared configurations)
 *   2. LocalStorage draft (`distridash_static_qr_state_v1`)
 *   3. Clean blank initial state (`createInitialToolState`)
 * - Strips large uploaded `uploadedLogoDataUrl` and `photoDataUrl` (>2KB) from URL `#s=`
 *   bookmark hashes so shared links stay compact and never hit browser URL limits.
 */
import { createInitialToolState } from '../data/presets';
import type { QrToolState, ThemeMode } from '../types/qr';
import { getInitialEmbedTheme, getInitialHashFromContext } from '../../../shared/embed';

const STORAGE_KEY = 'distridash_static_qr_state_v1';
const THEME_STORAGE_KEY = 'distridash_static_qr_theme_v1';
const HASH_PREFIX = '#s=';
const DEFAULT_STATE_JSON = JSON.stringify(createInitialToolState());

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

function hydrateState(raw: unknown): QrToolState | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const defaults = createInitialToolState();
  const candidate = raw as Partial<QrToolState>;

  return {
    destinationUrl:
      typeof candidate.destinationUrl === 'string'
        ? candidate.destinationUrl
        : defaults.destinationUrl,
    utm: {
      ...defaults.utm,
      ...(candidate.utm && typeof candidate.utm === 'object' ? candidate.utm : {}),
    },
    style: {
      ...defaults.style,
      ...(candidate.style && typeof candidate.style === 'object' ? candidate.style : {}),
    },
    exportSize:
      candidate.exportSize === 512 ||
      candidate.exportSize === 1024 ||
      candidate.exportSize === 2048
        ? candidate.exportSize
        : defaults.exportSize,
    downloadFilename:
      typeof candidate.downloadFilename === 'string'
        ? candidate.downloadFilename
        : defaults.downloadFilename,
  };
}

/** Encodes `QrToolState` into a shareable `#s=` base64url hash while stripping oversized inline images. */
export function encodeStateToHash(state: QrToolState): string {
  const hashSafeState: QrToolState = {
    ...state,
    style: {
      ...state.style,
      uploadedLogoDataUrl:
        state.style.uploadedLogoDataUrl.length <= 2048
          ? state.style.uploadedLogoDataUrl
          : '',
      logoMode:
        state.style.logoMode === 'uploaded' && state.style.uploadedLogoDataUrl.length > 2048
          ? 'sample'
          : state.style.logoMode,
      photoDataUrl:
        state.style.photoDataUrl.length <= 2048
          ? state.style.photoDataUrl
          : '',
    },
  };
  return `${HASH_PREFIX}${encodeUtf8Base64Url(JSON.stringify(hashSafeState))}`;
}

/** Resolves initial state from `#s=` hash bookmark, LocalStorage draft, or clean blank default. */
export function loadInitialToolState(): QrToolState {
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

/** Debounced persistence to LocalStorage and `history.replaceState` `#s=` URL sync. */
export function persistToolState(state: QrToolState): void {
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
    // Ignore storage quota errors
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
