/**
 * Client-side Asset Registry & IndexedDB Storage (`idb-keyval`).
 * Inspired by ShotCandy's content-addressed library + Screenshot-Studio draft storage.
 */
import { del, get, set } from "idb-keyval";
import { validateImageBytes } from "../engine/input/input";
import { hashBytes } from "../engine/math/random";

export interface StoredAssetRecord {
  id: string;
  mime: string;
  width: number;
  height: number;
  name: string;
  blob: Blob;
  createdAt: number;
}

export interface LoadedAsset extends StoredAssetRecord {
  objectUrl: string;
  bitmap: ImageBitmap | null;
}

const ASSET_KEY_PREFIX = "distri-studio:asset:";
const MAX_DIMENSION = 16000;

const registry = new Map<string, LoadedAsset>();

function revokeAssetUrl(entry: LoadedAsset | undefined): void {
  if (entry?.objectUrl.startsWith("blob:")) {
    URL.revokeObjectURL(entry.objectUrl);
  }
  entry?.bitmap?.close?.();
}

export function getLoadedAsset(id: string | null | undefined): LoadedAsset | undefined {
  if (!id) return undefined;
  return registry.get(id);
}

export function clearMemoryAssets(): void {
  for (const entry of registry.values()) {
    revokeAssetUrl(entry);
  }
  registry.clear();
}

async function decodeDimensions(
  blob: Blob,
): Promise<{ width: number; height: number; bitmap: ImageBitmap | null }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: "from-image",
      } as ImageBitmapOptions);
      if (bitmap.width > MAX_DIMENSION || bitmap.height > MAX_DIMENSION) {
        const { width, height } = bitmap;
        bitmap.close();
        throw new Error(`Image is too large (${width}×${height}).`);
      }
      return { width: bitmap.width, height: bitmap.height, bitmap };
    } catch (err) {
      if (err instanceof Error && err.message.includes("too large")) {
        throw err;
      }
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 1280;
      const height = img.naturalHeight || 800;
      URL.revokeObjectURL(url);
      resolve({ width, height, bitmap: null });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image."));
    };
    img.src = url;
  });
}

/**
 * Validate, deduplicate by content hash (`img_<hash>`), persist in IndexedDB,
 * and register in memory for instant Stage/Worker rendering.
 */
export async function ingestBlobAsset(
  input: Blob,
  name = "screenshot.png",
): Promise<LoadedAsset> {
  const bytes = new Uint8Array(await input.arrayBuffer());
  const mime = validateImageBytes(bytes);
  const id = `img_${hashBytes(bytes)}`;

  const existing = registry.get(id);
  if (existing) {
    return existing;
  }

  const blob = input.type === mime ? input : new Blob([bytes], { type: mime });
  const { width, height, bitmap } = await decodeDimensions(blob);
  const objectUrl = URL.createObjectURL(blob);
  const record: LoadedAsset = {
    id,
    mime,
    width,
    height,
    name,
    blob,
    createdAt: Date.now(),
    objectUrl,
    bitmap,
  };

  registry.set(id, record);

  if (typeof indexedDB !== "undefined") {
    try {
      await set(`${ASSET_KEY_PREFIX}${id}`, {
        id,
        mime,
        width,
        height,
        name,
        blob,
        createdAt: record.createdAt,
      } satisfies StoredAssetRecord);
    } catch {
      // Private browsing or quota limits: keep in memory smoothly.
    }
  }

  return record;
}

/** Restore an asset previously saved by id from IndexedDB into memory. */
export async function hydrateStoredAsset(id: string): Promise<LoadedAsset | undefined> {
  const mem = registry.get(id);
  if (mem) return mem;
  if (typeof indexedDB === "undefined") return undefined;

  try {
    const rec = await get<StoredAssetRecord>(`${ASSET_KEY_PREFIX}${id}`);
    if (!rec?.blob) return undefined;
    const { width, height, bitmap } = await decodeDimensions(rec.blob);
    const loaded: LoadedAsset = {
      ...rec,
      width,
      height,
      objectUrl: URL.createObjectURL(rec.blob),
      bitmap,
    };
    registry.set(id, loaded);
    return loaded;
  } catch {
    return undefined;
  }
}

export async function removeStoredAsset(id: string): Promise<void> {
  revokeAssetUrl(registry.get(id));
  registry.delete(id);
  if (typeof indexedDB === "undefined") return;
  try {
    await del(`${ASSET_KEY_PREFIX}${id}`);
  } catch {
    // Ignore IDB delete error
  }
}

export async function loadSampleImageAsset(
  sampleId: "sample-dashboard-light" | "sample-mobile-habits" | "sample-terminal-code",
): Promise<LoadedAsset> {
  const res = await fetch(`./samples/${sampleId}.webp`);
  if (!res.ok) {
    throw new Error(`Could not load sample screenshot (${sampleId}).`);
  }
  const blob = await res.blob();
  return ingestBlobAsset(blob, `${sampleId}.webp`);
}
