/**
 * Client-Side Asset Registry & IndexedDB Storage (`idb-keyval`)
 *
 * Architectural Role:
 * Serves as the asset lifecycle and caching layer for DistriDash Screenshot Beautifier.
 * Every user-imported screenshot, screen recording, avatar, and built-in static asset
 * (wallpapers, hardware mockup body/mask pairs, optical overlays) flows through this module
 * before reaching the synchronous rendering engine (`src/engine/render`).
 *
 * Data Flow & Invariants:
 * 1. User blobs are validated by magic bytes (`validateImageBytes` / `importVideoFile`) and
 *    content-addressed via byte hashing (`img_<hash>`) so identical uploads deduplicate automatically.
 * 2. Decoded `ImageBitmap` / `HTMLImageElement` handles, downsampled `EnginePalette` swatches,
 *    and object URLs are retained in the in-memory `registry` for zero-latency Stage and Worker access.
 * 3. Binary blobs are persisted best-effort to IndexedDB under `distri-studio:asset:<id>` so
 *    drafts survive page reloads while gracefully falling back to memory-only in quota-restricted
 *    or private browsing environments.
 * 4. Built-in static URLs are fetched once and deduplicated across concurrent callers via `pendingBuiltins`.
 *
 * Primary Exports:
 * - `ingestBlobAsset`, `ingestVideoAsset`, `hydrateStoredAsset`, `removeStoredAsset`
 * - `getLoadedAsset`, `getVideoBlob`, `clearMemoryAssets`
 * - `ensureBuiltinBackgroundAsset`, `ensureHardwareMockupAssets`, `ensureOverlayAsset`
 * - `getEngineAssetResolver`, `loadSampleImageAsset`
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

/**
 * Persisted binary asset envelope stored in IndexedDB via `idb-keyval`.
 * Video assets store the source media in `blob` and a decoded poster frame in `posterBlob`.
 */
export interface StoredAssetRecord {
  /** Content-addressed identifier (e.g., `img_<hash>`). */
  id: string;
  /** Validated MIME type of the underlying binary payload. */
  mime: string;
  /** Intrinsic pixel width of the image or video stream. */
  width: number;
  /** Intrinsic pixel height of the image or video stream. */
  height: number;
  /** Original filename or human-readable display label. */
  name: string;
  /** Primary binary payload (image file or video container). */
  blob: Blob;
  /** Decoded first-frame poster image when `blob` is a video recording. */
  posterBlob?: Blob;
  /** Trim bounds and audio flags when the asset represents a video clip. */
  clip?: VideoClip;
  /** Epoch timestamp (ms) when the record was first ingested. */
  createdAt: number;
}

/**
 * In-memory hydrated representation ready for immediate Canvas 2D and Worker rendering.
 */
export interface LoadedAsset extends StoredAssetRecord {
  /** Active `blob:` URL pointing to the visual image or video poster. */
  objectUrl: string;
  /** Hardware-decoded bitmap handle when `createImageBitmap` is supported. */
  bitmap: ImageBitmap | null;
  /** Fallback DOM `HTMLImageElement` handle when `createImageBitmap` fails or is unavailable. */
  imgElement: HTMLImageElement | null;
  /** Extracted dominant/vibrant/muted color palette for smart theme matching. */
  palette?: EnginePalette;
  /** Original video container blob retained for live `<video>` playback and timeline export. */
  videoBlob?: Blob;
}

/** IndexedDB key namespace prefix for stored studio assets. */
const ASSET_KEY_PREFIX = "distri-studio:asset:";
/** Hard pixel bound per side to prevent browser canvas/bitmap memory exhaustion. */
const MAX_DIMENSION = 16000;

/** In-memory cache of user-uploaded images and videos keyed by content-addressed `id`. */
const registry = new Map<string, LoadedAsset>();
/** In-memory cache of fetched built-in static assets (wallpapers, hardware mockups, overlays). */
const builtinRegistry = new Map<string, AssetSource>();
/** Inflight fetch promises keyed by `assetId` to coalesce parallel preload calls. */
const pendingBuiltins = new Map<string, Promise<boolean>>();

/**
 * Release object URLs and GPU-backed `ImageBitmap` handles associated with an asset entry.
 */
function revokeAssetUrl(entry: LoadedAsset | undefined): void {
  if (entry?.objectUrl.startsWith("blob:")) {
    URL.revokeObjectURL(entry.objectUrl);
  }
  entry?.bitmap?.close?.();
}

/**
 * Look up an already-hydrated asset in memory by ID.
 *
 * @param id Content-addressed asset ID.
 * @returns The loaded asset record if present in memory, otherwise `undefined`.
 */
export function getLoadedAsset(id: string | null | undefined): LoadedAsset | undefined {
  if (!id) return undefined;
  return registry.get(id);
}

/**
 * Retrieve the underlying video container `Blob` for an imported screen recording.
 *
 * @param id Content-addressed asset ID.
 * @returns Video container `Blob`, or `undefined` if not found or not a video asset.
 */
export function getVideoBlob(id: string | null | undefined): Blob | undefined {
  if (!id) return undefined;
  return registry.get(id)?.videoBlob;
}

/**
 * Dispose all in-memory user assets, revoking object URLs and closing `ImageBitmap` handles.
 */
export function clearMemoryAssets(): void {
  for (const entry of registry.values()) {
    revokeAssetUrl(entry);
  }
  registry.clear();
}

/**
 * Decode an image blob into an `ImageBitmap` (or fallback `HTMLImageElement`) and read its dimensions.
 * Honors EXIF orientation metadata via `imageOrientation: "from-image"` when supported.
 *
 * @throws Error if either image dimension exceeds `MAX_DIMENSION` or decoding fails.
 */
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
      // Propagate explicit oversize errors instead of falling back to <img>.
      if (err instanceof Error && err.message.includes("too large")) {
        throw err;
      }
    }
  }

  // Fallback for environments without `createImageBitmap` or unsupported codec paths.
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
 * Downsample an image onto a scratch <=128px Canvas 2D surface and extract its color palette.
 * Returns `undefined` safely in non-DOM contexts or if pixel readback fails.
 */
function extractPaletteFromImage(
  img: CanvasImageSource | null,
  w: number,
  h: number,
): EnginePalette | undefined {
  if (!img || typeof document === "undefined") return undefined;
  try {
    // Cap palette sampling width to 128px so large 4K+ screenshots extract in <2ms.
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

/**
 * Validate, deduplicate by content hash (`img_<hash>`), decode dimensions, extract palette,
 * persist in IndexedDB, and register in memory for instant Stage and Worker rendering.
 *
 * @param input Raw image `Blob` or `File`.
 * @param name Display filename stored alongside the asset.
 * @returns The newly created or deduplicated `LoadedAsset`.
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

/**
 * Probe and ingest an `.mp4`, `.mov`, or `.webm` screen recording via `mediabunny`,
 * cache its decoded poster image + `VideoClip` bounds, and persist to IndexedDB.
 *
 * @param input Video `Blob` or `File`.
 * @param name Display label for the recording.
 * @returns The hydrated `LoadedAsset` backed by `videoBlob` and `posterBlob`.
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

/**
 * Restore an asset previously saved by `id` from IndexedDB into the in-memory registry.
 * Video records decode their `posterBlob` visually while restoring `videoBlob` for playback.
 *
 * @param id Content-addressed asset ID to hydrate.
 * @returns The hydrated `LoadedAsset`, or `undefined` if missing or unreadable.
 */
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

/**
 * Evict an asset from memory (revoking object URLs and closing bitmaps) and remove it from IndexedDB.
 *
 * @param id Content-addressed asset ID to remove.
 */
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

/**
 * Fetch and decode a built-in static asset URL once, deduplicating concurrent requests via `pendingBuiltins`.
 *
 * @returns `true` if the asset is cached in `builtinRegistry`, otherwise `false`.
 */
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

/**
 * Ensure a built-in wallpaper/background image asset is fetched and cached in `builtinRegistry`.
 *
 * @param assetId Built-in background asset identifier.
 */
export async function ensureBuiltinBackgroundAsset(assetId: string): Promise<boolean> {
  return ensureStaticUrlAsset(assetId, resolveBuiltinBackgroundUrl(assetId));
}

/**
 * Ensure both the body PNG and screen mask PNG for a photographic hardware mockup frame are cached.
 *
 * @param frameId Hardware frame identifier (e.g., `hw:iphone-17-pro-front`).
 */
export async function ensureHardwareMockupAssets(frameId: string): Promise<boolean> {
  const spec = resolveHardwareFrame(frameId);
  if (!spec) return false;
  const [bodyOk, maskOk] = await Promise.all([
    ensureStaticUrlAsset(spec.bodyAssetId, resolveHardwareAssetUrl(spec.bodyAssetId)),
    ensureStaticUrlAsset(spec.maskAssetId, resolveHardwareAssetUrl(spec.maskAssetId)),
  ]);
  return bodyOk && maskOk;
}

/**
 * Ensure a shadow/optical overlay image asset is cached in `builtinRegistry`.
 *
 * @param overlayId Bare overlay ID or `overlay:<id>` asset reference.
 */
export async function ensureOverlayAsset(overlayId: string): Promise<boolean> {
  const assetId = overlayId.startsWith("overlay:") ? overlayId : `overlay:${overlayId}`;
  return ensureStaticUrlAsset(assetId, resolveOverlayAssetUrl(assetId));
}

/**
 * Create a synchronous `AssetResolver` facade consumed by the Canvas 2D layout and render pipeline.
 * Built-in static assets are checked first, followed by user-uploaded/hydrated assets in `registry`.
 */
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

/**
 * Fetch and ingest one of the bundled sample screenshots from `./samples/<sampleId>.webp`.
 *
 * @param sampleId Identifier of the bundled sample image.
 * @throws Error if the sample fetch returns a non-OK HTTP status.
 */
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
