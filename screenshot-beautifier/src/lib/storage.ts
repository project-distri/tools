import { createInitialStudioState, resolvePreset } from '../data/presets';
import type { StudioState, ThemeMode } from '../types/studio';
import { getInitialEmbedTheme, isEmbedMode } from '../../../shared/embed';

const STATE_KEY = 'distridash:screenshot-beautifier:state:v1';
const THEME_KEY = 'distridash:screenshot-beautifier:theme:v1';
const DB_NAME = 'distridash-screenshot-beautifier';
const STORE_NAME = 'assets';
const IMAGE_KEY = 'active-screenshot';

export function loadInitialTheme(): ThemeMode {
  if (isEmbedMode()) {
    const embedTheme = getInitialEmbedTheme();
    if (embedTheme) return embedTheme;
  }
  if (typeof window === 'undefined') {
    return 'dark';
  }
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage restriction
  }
  return 'dark';
}

export function saveTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined' || isEmbedMode()) return;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage failure
  }
}

export function loadInitialStudioState(): StudioState {
  const defaults = createInitialStudioState();
  if (typeof window === 'undefined') {
    return defaults;
  }

  try {
    const raw = window.localStorage.getItem(STATE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<StudioState>;
    const merged: StudioState = {
      ...defaults,
      ...parsed,
      crop: parsed.crop && typeof parsed.crop.width === 'number' ? parsed.crop : defaults.crop,
      annotations: Array.isArray(parsed.annotations) ? parsed.annotations : defaults.annotations,
    };
    resolvePreset(merged);
    return merged;
  } catch {
    return defaults;
  }
}

export function persistStudioState(state: StudioState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues
  }
}

function openAssetDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function savePersistedScreenshotDataUrl(dataUrl: string | null): Promise<void> {
  const db = await openAssetDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (dataUrl) {
        store.put(dataUrl, IMAGE_KEY);
      } else {
        store.delete(IMAGE_KEY);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadPersistedScreenshotDataUrl(): Promise<string | null> {
  const db = await openAssetDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(IMAGE_KEY);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result : null;
        db.close();
        resolve(val);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}
