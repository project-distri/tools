/**
 * Shared Browser ThumbService & Ghost Asset Coordinator
 * Bridges `src/state/assets.ts` with `ThumbService` (`OffscreenCanvas` worker)
 * so every live style preview tile displays the active screenshot cleanly.
 */
import { type AssetSource } from "../engine/assets/types";
import { GHOST_H, GHOST_ID, GHOST_W, loadGhost } from "../lib/ghost";
import { ThumbService } from "../lib/thumbs/service";
import { getEngineAssetResolver, getLoadedAsset } from "./assets";

let service: ThumbService | null = null;
let ghostSource: AssetSource | null = null;
let ghostLoading: Promise<AssetSource | null> | null = null;

function createThumbResolver() {
  const base = getEngineAssetResolver();
  return {
    get(id: string): AssetSource | undefined {
      if (id === GHOST_ID && ghostSource) return ghostSource;
      return base.get(id);
    },
  };
}

export function getThumbService(): ThumbService | null {
  if (typeof window === "undefined") return null;
  if (!service) {
    service = new ThumbService(createThumbResolver());
  }
  return service;
}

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
      void svc.setAsset(GHOST_ID, bmp, GHOST_W, GHOST_H);
      return src;
    });
  }
  const res = await ghostLoading;
  return Boolean(res);
}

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
