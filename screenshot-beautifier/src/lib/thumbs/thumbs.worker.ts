/// <reference lib="webworker" />
/**
 * @fileoverview OffscreenCanvas Style Thumbnail Dedicated Web Worker
 *
 * Executes deterministic `renderToCanvas` thumbnail renders inside a Web Worker
 * using `OffscreenCanvas`, preventing main-thread jank during preset gallery scrolling
 * and interactive slider/joystick drags in DistriDash Screenshot Beautifier.
 *
 * Worker Lifecycle & Data Flow:
 * 1. Startup immediately posts `{ type: "ready", offscreen }` so `ThumbService` knows
 *    whether `OffscreenCanvas` is supported inside workers.
 * 2. `init` sets `baseUrl` for resolving relative built-in wallpaper, mesh, overlay, and
 *    hardware mockup asset paths via `fetch` + `createImageBitmap`.
 * 3. `asset` / `drop-asset` maintain the worker's `AssetSource` map, closing replaced or
 *    dropped `ImageBitmap` instances to avoid GPU memory leaks.
 * 4. `render` jobs are serialized onto a single sequential promise `chain` so shared
 *    `RenderCache` (capped at `24 MiB`) and `OffscreenCanvas` operations remain race-free,
 *    transferring the output bitmap back zero-copy via `transferToImageBitmap()`.
 */
import { type AssetSource, sceneAssetIds } from "../../engine/assets/types";
import { resolveHardwareAssetUrl } from "../../engine/frames/hardware";
import { resolveOverlayAssetUrl } from "../../engine/presets/overlays";
import { RenderCache } from "../../engine/render/cache";
import { renderToCanvas } from "../../engine/render/render";
import type { ThumbRequest, ThumbResponse } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;

/** Local worker-side asset store populated by transferred user bitmaps and fetched built-in assets. */
const assets = new Map<string, AssetSource>();

/** Deduplicates concurrent `fetch` + `createImageBitmap` loads for the same built-in asset ID. */
const pendingBuiltins = new Map<string, Promise<void>>();

/** Worker-local 24 MiB render cache shared across sequential thumbnail jobs. */
const cache = new RenderCache(24 * 1024 * 1024);
let baseUrl = "/";

/** Synchronous `AssetResolver` facade passed into `renderToCanvas`. */
const resolver = { get: (id: string) => assets.get(id) };

/** Posts a typed worker response back to the main thread with optional transferables. */
function post(msg: ThumbResponse, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer);
}

/**
 * Resolves a logical asset prefix (`builtin:`, `meshimg:`, `overlay:`, `hw-body:`, `hw-mask:`)
 * into an absolute URL anchored at `baseUrl`.
 *
 * @param id - Prefixed logical asset identifier from `sceneAssetIds`.
 * @returns Resolved URL string, or `null` for unsupported prefixes.
 */
function resolveWorkerAssetUrl(id: string): string | null {
  let rel: string | null = null;
  if (id.startsWith("builtin:")) {
    // Strip unexpected characters before constructing relative background thumb URL.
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

/**
 * Lazily fetches and decodes a built-in wallpaper, mesh, overlay, or hardware mockup asset
 * into an `ImageBitmap` and stores it in `assets`. Deduplicates concurrent requests for `id`.
 *
 * @param id - Prefixed built-in asset ID.
 * @returns Promise settling once the asset is cached or load fails gracefully.
 */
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
        // Clear failed entry so later jobs can retry if connectivity or baseUrl recovers.
        pendingBuiltins.delete(id);
      });
    pendingBuiltins.set(id, p);
  }
  return p;
}

/** Sequential promise chain serializing async asset preloads and synchronous `renderToCanvas` calls. */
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
        // Preload any static wallpaper/mesh/overlay/hardware assets referenced by the preset scene.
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
        // Transfer backing bitmap directly to the main thread with zero pixel copy.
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

// Advertise worker readiness and OffscreenCanvas support to ThumbService immediately on load.
post({ type: "ready", offscreen: typeof OffscreenCanvas !== "undefined" });
