/// <reference lib="webworker" />
/**
 * OffscreenCanvas Style Thumbnail Worker
 * Renders miniature style previews using our identical deterministic `renderToCanvas`
 * engine without blocking main-thread slider/joystick interactions.
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import { type AssetSource, sceneAssetIds } from "../../engine/assets/types";
import { resolveHardwareAssetUrl } from "../../engine/frames/hardware";
import { resolveOverlayAssetUrl } from "../../engine/presets/overlays";
import { RenderCache } from "../../engine/render/cache";
import { renderToCanvas } from "../../engine/render/render";
import type { ThumbRequest, ThumbResponse } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;

const assets = new Map<string, AssetSource>();
const pendingBuiltins = new Map<string, Promise<void>>();
const cache = new RenderCache(24 * 1024 * 1024);
let baseUrl = "/";

const resolver = { get: (id: string) => assets.get(id) };

function post(msg: ThumbResponse, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer);
}

function resolveWorkerAssetUrl(id: string): string | null {
  let rel: string | null = null;
  if (id.startsWith("builtin:")) {
    const name = id.slice("builtin:".length).replace(/[^a-z0-9-]/gi, "");
    rel = `./backgrounds/thumbs/${name}.webp`;
  } else if (id.startsWith("meshimg:")) {
    const name = id.slice("meshimg:".length).replace(/[^a-z0-9-]/gi, "");
    rel = `./mesh/${name}.webp`;
  } else if (id.startsWith("overlay:")) {
    rel = resolveOverlayAssetUrl(id);
  } else if (id.startsWith("hw-body:") || id.startsWith("hw-mask:")) {
    rel = resolveHardwareAssetUrl(id);
  }
  if (!rel) return null;
  try {
    return new URL(rel, baseUrl).href;
  } catch {
    return rel;
  }
}

function loadWorkerAsset(id: string): Promise<void> {
  let p = pendingBuiltins.get(id);
  if (!p) {
    const url = resolveWorkerAssetUrl(id);
    if (!url) return Promise.resolve();
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Asset ${id} missing`);
        return r.blob();
      })
      .then((b) => createImageBitmap(b))
      .then((bmp) => {
        assets.set(id, {
          id,
          width: bmp.width,
          height: bmp.height,
          images: [{ image: bmp, width: bmp.width, height: bmp.height }],
        });
      })
      .catch(() => {
        pendingBuiltins.delete(id);
      });
    pendingBuiltins.set(id, p);
  }
  return p;
}

let chain: Promise<unknown> = Promise.resolve();

self.onmessage = (e: MessageEvent<ThumbRequest>) => {
  const msg = e.data;
  if (msg.type === "init") {
    baseUrl = msg.baseUrl || "/";
    return;
  }
  if (msg.type === "asset") {
    const old = assets.get(msg.id);
    (old?.images[0]?.image as ImageBitmap | undefined)?.close?.();
    assets.set(msg.id, {
      id: msg.id,
      width: msg.width,
      height: msg.height,
      images: [{ image: msg.bitmap, width: msg.bitmap.width, height: msg.bitmap.height }],
      ...(msg.palette ? { palette: msg.palette } : {}),
    });
    return;
  }
  if (msg.type === "drop-asset") {
    const old = assets.get(msg.id);
    (old?.images[0]?.image as ImageBitmap | undefined)?.close?.();
    assets.delete(msg.id);
    return;
  }
  if (msg.type === "render") {
    chain = chain.then(async () => {
      try {
        const needed = sceneAssetIds(msg.scene).filter(
          (id) =>
            (id.startsWith("builtin:") ||
              id.startsWith("meshimg:") ||
              id.startsWith("overlay:") ||
              id.startsWith("hw-body:") ||
              id.startsWith("hw-mask:")) &&
            !assets.has(id),
        );
        if (needed.length) await Promise.all(needed.map(loadWorkerAsset));
        const { canvas } = renderToCanvas(msg.scene, resolver, { scale: msg.scale, cache });
        const bitmap = (canvas as OffscreenCanvas).transferToImageBitmap();
        post({ type: "done", job: msg.job, bitmap }, [bitmap]);
      } catch (err) {
        post({
          type: "error",
          job: msg.job,
          message: err instanceof Error ? err.message : String(err),
        });
      }
      cache.trim();
    });
  }
};

post({ type: "ready", offscreen: typeof OffscreenCanvas !== "undefined" });
