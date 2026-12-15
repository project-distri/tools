/**
 * Shared Browser ThumbService & Ghost Asset Coordinator
 *
 * Architectural Role:
 * Bridges the client-side asset registry (`src/state/assets.ts`) and the offscreen
 * `ThumbService` Web Worker (`src/lib/thumbs/service.ts`) for DistriDash Screenshot Beautifier.
 * Ensures every live `StyleThumb` preview tile in the rail and Candy Jar modal renders cleanly
 * with either the active user screenshot or the neutral Ghost skeleton prior to upload.
 *
 * Invariants:
 * - Only instantiated in browser contexts (`typeof window !== "undefined"`).
 * - Ghost bitmap loading is deduplicated across concurrent callers via `ghostLoading`.
 * - Resolves `GHOST_ID` locally before falling back to `getEngineAssetResolver()`.
 *
 * Primary Exports:
 * - `getThumbService`: Singleton accessor for the shared `ThumbService`.
 * - `ensureGhostAsset`: Lazy-loads and registers the neutral Ghost placeholder bitmap.
 * - `syncAssetToThumbWorker`: Transfers a loaded user asset bitmap/palette to the worker.
 */
import { type AssetSource } from "../engine/assets/types";
import { GHOST_H, GHOST_ID, GHOST_W, loadGhost } from "../lib/ghost";
import { ThumbService } from "../lib/thumbs/service";
import { getEngineAssetResolver, getLoadedAsset } from "./assets";

let service: ThumbService | null = null;
let ghostSource: AssetSource | null = null;
let ghostLoading: Promise<AssetSource | null> | null = null;

/**
 * Construct an `AssetResolver` that intercepts `GHOST_ID` with the cached placeholder
 * and delegates all other IDs to the main engine asset registry.
 */
function createThumbResolver() {
  const base = getEngineAssetResolver();
  return {
    get(id: string): AssetSource | undefined {
      if (id === GHOST_ID && ghostSource) return ghostSource;
      return base.get(id);
    },
  };
}

/**
 * Retrieve (or lazily instantiate) the singleton `ThumbService` worker coordinator.
 *
 * @returns The shared `ThumbService` instance, or `null` during SSR/non-browser execution.
 */
export function getThumbService(): ThumbService | null {
  if (typeof window === "undefined") return null;
  if (!service) {
    service = new ThumbService(createThumbResolver());
  }
  return service;
}

/**
 * Ensure the neutral Ghost placeholder asset is decoded and pushed into the thumbnail worker.
 * Safe to invoke concurrently; subsequent callers await the single inflight `ghostLoading` promise.
 *
 * @returns `true` if the Ghost asset is ready for rendering, otherwise `false`.
 */
export async function ensureGhostAsset(): Promise<boolean> {
  const svc = getThumbService();
  if (!svc) return false;
  if (ghostSource) return true;
  if (!ghostLoading) {
    ghostLoading = loadGhost().then((bmp) => {
      if (!bmp) return null;
      const src: AssetSource = {
        id: GHOST_ID,
        width: GHOST_W,
        height: GHOST_H,
        images: [{ image: bmp, width: bmp.width, height: bmp.height }],
      };
      ghostSource = src;
      // Forward resized Ghost bitmap into the OffscreenCanvas worker asynchronously.
      void svc.setAsset(GHOST_ID, bmp, GHOST_W, GHOST_H);
      return src;
    });
  }
  const res = await ghostLoading;
  return Boolean(res);
}

/**
 * Push a hydrated user screenshot (or Ghost fallback when `assetId` is null/undefined)
 * into the `ThumbService` worker so style previews render with the active image and palette.
 *
 * @param assetId Content-addressed asset ID, or `null`/`undefined` to fall back to Ghost.
 */
export async function syncAssetToThumbWorker(assetId: string | null | undefined): Promise<void> {
  const svc = getThumbService();
  if (!svc) return;
  if (!assetId) {
    await ensureGhostAsset();
    return;
  }
  const loaded = getLoadedAsset(assetId);
  if (!loaded) return;
  const img = loaded.bitmap ?? loaded.imgElement;
  if (!img) return;
  await svc.setAsset(loaded.id, img, loaded.width, loaded.height, loaded.palette);
}
