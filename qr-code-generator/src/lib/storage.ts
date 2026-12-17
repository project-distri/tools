/**
 * @module lib/storage
 * URL `#s=` Bookmark Codec, LocalStorage Draft Persistence & Embed-Aware Theme Resolution.
 *
 * Architectural Role:
 * - Hydrates initial `QrToolState` in strict precedence order:
 *   1. `#s=<base64url>` hash bookmark (from current window or same-origin embed parent)
 *   2. `localStorage` draft (`distridash_static_qr_state_v1`)
 *   3. Clean cold-start defaults (`createInitialToolState()`)
 * - Merges persisted fields onto `createInitialToolState()` via `hydrateState` so legacy saved
 *   drafts pick up newly added fields (e.g. `photoBleedMargin`, `photoClearDots`, `cardCopy`) safely.
 */
import { createInitialToolState } from '../data/presets';
import type { QrToolState, ThemeMode } from '../types/qr';
import { getInitialEmbedTheme, getInitialHashFromContext } from '../../../shared/embed';

const STORAGE_KEY = 'distridash_static_qr_state_v1';
const THEME_STORAGE_KEY = 'distridash_static_qr_theme_v1';
const HASH_PREFIX = '#s=';
const DEFAULT_STATE_JSON = JSON.stringify(createInitialToolState());

/** Encodes arbitrary UTF-8 strings into unpadded Base64URL (`btoa` alone fails on multi-byte code points). */
function encodeUtf8Base64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Reverses `encodeUtf8Base64Url` cleanly, restoring missing `=` padding before `atob`. */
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

/** Validates untrusted JSON and overlays known fields onto current defaults to preserve schema evolution. */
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
    cardCopy: {
      ...defaults.cardCopy,
      ...(candidate.cardCopy && typeof candidate.cardCopy === 'object' ? candidate.cardCopy : {}),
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

/**
 * Serializes `state` into a compact `#s=<base64url>` bookmark fragment.
 * Strips uploaded logo/photo Data URLs larger than `2048` chars (downgrading oversized uploaded
 * logos to `'sample'`) so bookmark URLs stay safely under browser/HTTP fragment limits.
 */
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

/**
 * Resolves initial tool state on boot from URL `#s=` bookmark -> `localStorage` -> default state.
 * Safe in SSR/Node environments where `window` is undefined.
 */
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

/**
 * Persists non-default studio state to `localStorage` (preserving full uploaded logo/photo blobs)
 * and updates the URL `#s=` fragment via `history.replaceState` without adding browser history entries.
 */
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
      // Use replaceState so every debounced keystroke doesn't pollute the Back button stack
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

/** Resolves initial theme (`'light' | 'dark'`) from embed context first, then `localStorage`. */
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

/** Saves the active `'light' | 'dark'` theme preference to `localStorage` when available. */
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
