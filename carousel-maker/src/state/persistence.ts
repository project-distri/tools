import { get, set } from 'idb-keyval';
import { createDefaultBrandKit, createInitialDeck } from '../presets/starterDeck';
import type { BrandKit, CarouselDeck } from '../types/carousel';

const IDB_BRAND_KITS_KEY = 'distridash_carousel_brand_kits_v3';
const IDB_DECK_KEY = 'distridash_carousel_deck_v3';
const LS_BRAND_KITS_KEY = 'dd_carousel_kits_v3';
const LS_DECK_KEY = 'dd_carousel_deck_v3';

export interface StudioBackupPayload {
  version: 1;
  exportedAt: string;
  deck: CarouselDeck;
  brandKits: BrandKit[];
}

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

  try {
    const idb = await get<BrandKit[]>(IDB_BRAND_KITS_KEY);
    if (Array.isArray(idb) && idb.length > 0) return idb;
  } catch {
    // Fallback to localStorage below
  }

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

export async function loadPersistedDeck(): Promise<CarouselDeck> {
  try {
    const idb = await get<CarouselDeck>(IDB_DECK_KEY);
    if (idb && Array.isArray(idb.slides) && idb.slides.length > 0) return idb;
  } catch {
    // Fallback below
  }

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

export function serializeBackupJson(deck: CarouselDeck, brandKits: BrandKit[]): string {
  const payload: StudioBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    deck,
    brandKits,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackupJson(jsonText: string): StudioBackupPayload | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<StudioBackupPayload>;
    if (!parsed || typeof parsed !== 'object') return null;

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
