/**
 * @module state/persistence
 *
 * Client-side persistence, JSON backup serialization, and binary-to-Data-URL encoding.
 *
 * Role in app pipeline:
 * - Hydrates and saves `BrandKit[]` and `CarouselDeck` across sessions via a dual-layer
 *   IndexedDB (`idb-keyval`) + `localStorage` strategy.
 * - Enables portable JSON backup export/import (`serializeBackupJson`, `parseBackupJson`)
 *   and asset encoding (`fileToBase64DataUrl`) for uploaded avatars, screenshots, and fonts.
 *
 * Inputs / Outputs:
 * - Async storage load/save functions returning valid default presets on cache miss/error.
 * - Pure JSON string <-> `StudioBackupPayload` converters.
 *
 * Critical invariants & gotchas:
 * - `localStorage` enforces a ~5 MB origin quota and throws `QuotaExceededError` once slides
 *   embed PNG screenshots or BrandKits embed custom font/avatar base64 data URLs. Writes
 *   intentionally swallow `localStorage` exceptions while persisting full multi-MB payloads
 *   into IndexedDB (`idb-keyval`).
 * - Reads check IndexedDB first (canonical multi-MB store) and fall back to `localStorage`
 *   if IndexedDB is unavailable (e.g., strict private-browsing/Node test contexts).
 * - Legacy v1/v2 `localStorage` keys are removed during `loadPersistedBrandKits()` to purge
 *   deprecated prefilled starter persona state.
 */

import { get, set } from 'idb-keyval';
import { createDefaultBrandKit, createInitialDeck } from '../presets/starterDeck';
import type { BrandKit, CarouselDeck } from '../types/carousel';

/** IndexedDB key for versioned v3 BrandKit collection. */
const IDB_BRAND_KITS_KEY = 'distridash_carousel_brand_kits_v3';
/** IndexedDB key for versioned v3 active CarouselDeck state. */
const IDB_DECK_KEY = 'distridash_carousel_deck_v3';
/** Mirror `localStorage` key for BrandKit collection (best-effort within ~5 MB quota). */
const LS_BRAND_KITS_KEY = 'dd_carousel_kits_v3';
/** Mirror `localStorage` key for CarouselDeck (best-effort within ~5 MB quota). */
const LS_DECK_KEY = 'dd_carousel_deck_v3';

/**
 * Versioned JSON backup file envelope produced by `serializeBackupJson`.
 */
export interface StudioBackupPayload {
  /** Schema version tag for forward-compatible imports. */
  version: 1;
  /** ISO-8601 UTC timestamp when the backup was generated. */
  exportedAt: string;
  /** Complete serialized deck state. */
  deck: CarouselDeck;
  /** Array of saved brand kits. */
  brandKits: BrandKit[];
}

/**
 * Loads persisted Brand Kits (IndexedDB primary, `localStorage` fallback), cleaning up
 * deprecated v1/v2 `localStorage` keys and defaulting to `[createDefaultBrandKit()]`.
 */
export async function loadPersistedBrandKits(): Promise<BrandKit[]> {
  // Clean up legacy v1 keys containing prefilled starter persona
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem('dd_carousel_kits_v1');
      localStorage.removeItem('dd_carousel_deck_v1');
      localStorage.removeItem('dd_carousel_kits_v2');
      localStorage.removeItem('dd_carousel_deck_v2');
    } catch {}
  }

  // Prefer IndexedDB because it retains large base64 avatars/fonts without 5 MB quota failures
  try {
    const idb = await get<BrandKit[]>(IDB_BRAND_KITS_KEY);
    if (Array.isArray(idb) && idb.length > 0) return idb;
  } catch {
    // Fallback to localStorage below
  }

  // Secondary fallback to localStorage if IndexedDB was empty or blocked
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LS_BRAND_KITS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as BrandKit[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  return [createDefaultBrandKit()];
}

/**
 * Persists Brand Kits to both `localStorage` (best-effort) and IndexedDB (`idb-keyval`).
 */
export async function savePersistedBrandKits(kits: BrandKit[]): Promise<void> {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LS_BRAND_KITS_KEY, JSON.stringify(kits));
    } catch {
      // Ignore quota exceeded if huge avatar base64 — IndexedDB handles multi-MB cleanly
    }
  }
  try {
    await set(IDB_BRAND_KITS_KEY, kits);
  } catch {
    // Ignore IDB unavailable in private/Node mode
  }
}

/**
 * Loads the persisted `CarouselDeck` (IndexedDB primary, `localStorage` fallback),
 * ensuring at least one slide exists before returning or falling back to `createInitialDeck()`.
 */
export async function loadPersistedDeck(): Promise<CarouselDeck> {
  // Primary read from IndexedDB
  try {
    const idb = await get<CarouselDeck>(IDB_DECK_KEY);
    if (idb && Array.isArray(idb.slides) && idb.slides.length > 0) return idb;
  } catch {
    // Fallback below
  }

  // Secondary fallback to localStorage
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LS_DECK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CarouselDeck;
        if (parsed && Array.isArray(parsed.slides) && parsed.slides.length > 0) return parsed;
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  return createInitialDeck();
}

/**
 * Persists `CarouselDeck` to both `localStorage` (best-effort) and IndexedDB (`idb-keyval`).
 */
export async function savePersistedDeck(deck: CarouselDeck): Promise<void> {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LS_DECK_KEY, JSON.stringify(deck));
    } catch {
      // Ignore quota exceeded when showcase slides embed large PNG screenshots
    }
  }
  try {
    await set(IDB_DECK_KEY, deck);
  } catch {
    // Ignore IDB unavailable
  }
}

/**
 * Serializes the active deck and all Brand Kits into a pretty-printed `StudioBackupPayload` JSON string.
 */
export function serializeBackupJson(deck: CarouselDeck, brandKits: BrandKit[]): string {
  const payload: StudioBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    deck,
    brandKits,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates an imported JSON string into a `StudioBackupPayload`.
 * Accepts both full `StudioBackupPayload` objects and standalone `BrandKit[]` arrays;
 * returns `null` on malformed JSON or structurally invalid payloads.
 */
export function parseBackupJson(jsonText: string): StudioBackupPayload | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<StudioBackupPayload>;
    if (!parsed || typeof parsed !== 'object') return null;

    // Case 1: Full backup envelope containing a non-empty slides array
    if (parsed.deck && Array.isArray(parsed.deck.slides) && parsed.deck.slides.length > 0) {
      return {
        version: 1,
        exportedAt: parsed.exportedAt ?? new Date().toISOString(),
        deck: parsed.deck,
        brandKits:
          Array.isArray(parsed.brandKits) && parsed.brandKits.length > 0
            ? parsed.brandKits
            : [createDefaultBrandKit()],
      };
    }

    // Also allow standalone array of BrandKits export/import
    if (Array.isArray(parsed) && parsed.length > 0 && 'backgroundColor' in parsed[0]) {
      return {
        version: 1,
        exportedAt: new Date().toISOString(),
        deck: createInitialDeck(),
        brandKits: parsed as unknown as BrandKit[],
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Reads a browser `File` (image avatar, screenshot, or font binary) into a Base64 `data:` URL
 * via `FileReader.readAsDataURL` so it can be persisted directly inside IndexedDB/JSON backups.
 */
export function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode file to Base64 Data URL'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(file);
  });
}
