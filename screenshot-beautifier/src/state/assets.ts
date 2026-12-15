/**
 * Client-side Asset Registry & IndexedDB Storage (`idb-keyval`).
 * Inspired by ShotCandy's content-addressed library + Screenshot-Studio draft storage.
 */
import { del, get, set } from "idb-keyval";
import type { AssetResolver, AssetSource, EnginePalette } from "../engine/assets/types";
import { validateImageBytes } from "../engine/input/input";
import { hashBytes } from "../engine/math/random";
import { resolveHardwareAssetUrl, resolveHardwareFrame } from "../engine/frames/hardware";
import { extractPalette } from "../engine/palette/extract";
import { resolveBuiltinBackgroundUrl } from "../engine/presets/backgrounds";
import { resolveOverlayAssetUrl } from "../engine/presets/overlays";
import type { VideoClip } from "../engine/scene/types";
import { importVideoFile } from "../engine/video/import";

export interface StoredAssetRecord {
  id: string;
  mime: string;
  width: number;
  height: number;
  name: string;
  blob: Blob;
  posterBlob?: Blob;
  clip?: VideoClip;
  createdAt: number;
}

export interface LoadedAsset extends StoredAssetRecord {
  objectUrl: string;
  bitmap: ImageBitmap | null;
  imgElement: HTMLImageElement | null;
  palette?: EnginePalette;
  videoBlob?: Blob;
}

const ASSET_KEY_PREFIX = "distri-studio:asset:";
const MAX_DIMENSION = 16000;

const registry = new Map<string, LoadedAsset>();
const builtinRegistry = new Map<string, AssetSource>();
const pendingBuiltins = new Map<string, Promise<boolean>>();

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

export function getVideoBlob(id: string | null | undefined): Blob | undefined {
  if (!id) return undefined;
  return registry.get(id)?.videoBlob;
}

export function clearMemoryAssets(): void {
  for (const entry of registry.values()) {
    revokeAssetUrl(entry);
  }
  registry.clear();
}

async function decodeDimensions(
  blob: Blob,
): Promise<{ width: number; height: number; bitmap: ImageBitmap | null; imgElement: HTMLImageElement | null }> {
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
      return { width: bitmap.width, height: bitmap.height, bitmap, imgElement: null };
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
      resolve({ width, height, bitmap: null, imgElement: img });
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
function extractPaletteFromImage(
  img: CanvasImageSource | null,
  w: number,
  h: number,
): EnginePalette | undefined {
  if (!img || typeof document === "undefined") return undefined;
  try {
    const pw = Math.min(128, Math.max(1, w));
    const ph = Math.max(1, Math.round((pw * h) / Math.max(1, w)));
    const c = document.createElement("canvas");
    c.width = pw;
    c.height = ph;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return undefined;
    g.drawImage(img, 0, 0, pw, ph);
    const data = g.getImageData(0, 0, pw, ph).data;
    return extractPalette({ data, width: pw, height: ph });
  } catch {
    return undefined;
  }
}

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
  const { width, height, bitmap, imgElement } = await decodeDimensions(blob);
  const objectUrl = URL.createObjectURL(blob);
  const palette = extractPaletteFromImage(bitmap ?? imgElement, width, height);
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
    imgElement,
    palette,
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
/**
 * Probe and ingest an `.mp4`, `.mov`, or `.webm` screen recording via `mediabunny`,
 * cache its decoded poster image + `VideoClip` bounds, and persist to IndexedDB.
 */
export async function ingestVideoAsset(
  input: Blob,
  name = "Screen Recording",
): Promise<LoadedAsset> {
  const meta = await importVideoFile(input);
  const existing = registry.get(meta.id);
  if (existing) return existing;

  const { width, height, bitmap, imgElement } = await decodeDimensions(meta.posterBlob);
  const objectUrl = URL.createObjectURL(meta.posterBlob);
  const palette = extractPaletteFromImage(bitmap ?? imgElement, width, height);
  const record: LoadedAsset = {
    id: meta.id,
    mime: meta.mime,
    width: meta.width || width,
    height: meta.height || height,
    name,
    blob: meta.blob,
    posterBlob: meta.posterBlob,
    clip: meta.clip,
    videoBlob: meta.blob,
    createdAt: Date.now(),
    objectUrl,
    bitmap,
    imgElement,
    palette,
  };

  registry.set(meta.id, record);

  if (typeof indexedDB !== "undefined") {
    try {
      await set(`${ASSET_KEY_PREFIX}${meta.id}`, {
        id: record.id,
        mime: record.mime,
        width: record.width,
        height: record.height,
        name: record.name,
        blob: record.blob,
        posterBlob: record.posterBlob,
        clip: record.clip,
        createdAt: record.createdAt,
      } satisfies StoredAssetRecord);
    } catch {
      // Ignore storage quota errors
    }
  }

  return record;
}

export async function hydrateStoredAsset(id: string): Promise<LoadedAsset | undefined> {
  const mem = registry.get(id);
  if (mem) return mem;
  if (typeof indexedDB === "undefined") return undefined;

  try {
    const rec = await get<StoredAssetRecord>(`${ASSET_KEY_PREFIX}${id}`);
    if (!rec?.blob) return undefined;
    const isVideo = Boolean(rec.posterBlob);
    const visualBlob = rec.posterBlob ?? rec.blob;
    const { width, height, bitmap, imgElement } = await decodeDimensions(visualBlob);
    const loaded: LoadedAsset = {
      ...rec,
      width: isVideo ? rec.width || width : width,
      height: isVideo ? rec.height || height : height,
      objectUrl: URL.createObjectURL(visualBlob),
      bitmap,
      imgElement,
      palette: extractPaletteFromImage(bitmap ?? imgElement, width, height),
      ...(isVideo ? { videoBlob: rec.blob } : {}),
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

async function ensureStaticUrlAsset(assetId: string, url: string | null): Promise<boolean> {
  if (builtinRegistry.has(assetId)) return true;
  const inflight = pendingBuiltins.get(assetId);
  if (inflight) return inflight;
  if (!url) return false;

  const job = (async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) return false;
      const blob = await res.blob();
      const { width, height, bitmap, imgElement } = await decodeDimensions(blob);
      const img = bitmap ?? imgElement;
      if (!img) return false;
      builtinRegistry.set(assetId, {
        id: assetId,
        width,
        height,
        images: [{ image: img, width, height }],
      });
      return true;
    } catch {
      return false;
    } finally {
      pendingBuiltins.delete(assetId);
    }
  })();

  pendingBuiltins.set(assetId, job);
  return job;
}

export async function ensureBuiltinBackgroundAsset(assetId: string): Promise<boolean> {
  return ensureStaticUrlAsset(assetId, resolveBuiltinBackgroundUrl(assetId));
}

export async function ensureHardwareMockupAssets(frameId: string): Promise<boolean> {
  const spec = resolveHardwareFrame(frameId);
  if (!spec) return false;
  const [bodyOk, maskOk] = await Promise.all([
    ensureStaticUrlAsset(spec.bodyAssetId, resolveHardwareAssetUrl(spec.bodyAssetId)),
    ensureStaticUrlAsset(spec.maskAssetId, resolveHardwareAssetUrl(spec.maskAssetId)),
  ]);
  return bodyOk && maskOk;
}

export async function ensureOverlayAsset(overlayId: string): Promise<boolean> {
  const assetId = overlayId.startsWith("overlay:") ? overlayId : `overlay:${overlayId}`;
  return ensureStaticUrlAsset(assetId, resolveOverlayAssetUrl(assetId));
}

export function getEngineAssetResolver(): AssetResolver {
  return {
    get(id: string): AssetSource | undefined {
      const built = builtinRegistry.get(id);
      if (built) return built;
      const user = registry.get(id);
      if (!user) return undefined;
      const img = user.bitmap ?? user.imgElement;
      if (!img) return undefined;
      return {
        id: user.id,
        width: user.width,
        height: user.height,
        images: [{ image: img, width: user.width, height: user.height }],
        palette: user.palette,
        ...(user.videoBlob ? { video: { blob: user.videoBlob } } : {}),
      };
    },
  };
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
