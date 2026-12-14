/**
 * @module lib/storage
 * LocalStorage Persistence, Theme Preference, SEO Spoke Hydration & URL `#hash` Bookmarks.
 *
 * Architectural Role:
 * - Hydration priority on boot (`loadInitialCardState()`):
 *   1. URL `#mrr=<base64url>` hash bookmark (allows founders to save/share preset configs)
 *   2. URL `?preset=<slug>` SEO spoke query parameter (`resolveMilestonePresetQuery()`)
 *   3. LocalStorage draft (`distridash_mrr_milestone_v1`)
 *   4. Clean blank initial state (`createInitialCardState()`)
 * - Strips large `uploadedLogoDataUrl` from URL `#hash` encodings (replaces `'uploaded'` mode
 *   with `'monogram'`) so bookmark URLs never exceed browser length caps.
 */
import { createInitialCardState, resolveMilestonePresetQuery } from '../presets/milestones';
import type { MilestoneCardState, ThemeMode } from '../types/card';

const STATE_KEY = 'distridash_mrr_milestone_v1';
const THEME_KEY = 'distridash_mrr_milestone_theme_v1';

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string | null {
  try {
    const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const bin = atob(`${padded}${'='.repeat(padLen)}`);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function encodeCardStateToHash(state: MilestoneCardState): string {
  const lightCopy: MilestoneCardState = {
    ...state,
    uploadedLogoDataUrl: '',
    logoMode: state.logoMode === 'uploaded' ? 'monogram' : state.logoMode,
  };
  return `#mrr=${toBase64Url(JSON.stringify(lightCopy))}`;
}

export function decodeCardStateFromHash(hash: string): Partial<MilestoneCardState> | null {
  const match = hash.match(/#mrr=([A-Za-z0-9\-_]+)/);
  if (!match?.[1]) return null;
  const rawJson = fromBase64Url(match[1]);
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Partial<MilestoneCardState>)
      : null;
  } catch {
    return null;
  }
}

export function loadInitialCardState(
  search = typeof window !== 'undefined' ? window.location.search : '',
  hash = typeof window !== 'undefined' ? window.location.hash : ''
): MilestoneCardState {
  const base = createInitialCardState();

  // 1. Bookmark hash takes precedence when explicitly opened via shared setup URL
  const fromHash = decodeCardStateFromHash(hash);
  if (fromHash) {
    return { ...base, ...fromHash };
  }

  // 2. Programmatic SEO spoke route (?preset=1k-mrr-card-generator)
  const fromQuery = resolveMilestonePresetQuery(search);
  if (fromQuery) {
    return {
      ...base,
      milestoneTemplateId: fromQuery.id,
      ...fromQuery.patch,
    };
  }

  // 3. Previously saved local draft
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STATE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<MilestoneCardState>;
        return { ...base, ...parsed };
      }
    } catch {
      // Ignore corrupt local storage entry
    }
  }

  return base;
}

export function persistCardState(state: MilestoneCardState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota exceptions silently
  }
}

export function loadInitialTheme(): ThemeMode {
  if (typeof window !== 'undefined') {
    const embedTheme = new URLSearchParams(window.location.search).get('theme');
    if (embedTheme === 'dark' || embedTheme === 'light') return embedTheme;
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage error
    }
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage error
  }
}
