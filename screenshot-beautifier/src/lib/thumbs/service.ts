/**
 * @fileoverview Asynchronous Style Thumbnail Service (`OffscreenCanvas` Worker + Idle Main-Thread Fallback)
 *
 * Manages background rendering and LRU caching of style-preset preview thumbnails
 * as transferable `ImageBitmap`s in DistriDash Screenshot Beautifier.
 *
 * Architecture & Pipeline:
 * 1. When `Worker`, `OffscreenCanvas`, and `OffscreenCanvas.prototype.transferToImageBitmap`
 *    are available, spawns `thumbs.worker.ts` and runs up to `3` concurrent jobs off-thread
 *    so live canvas pan/zoom/tilt drags stay smooth at 60 fps.
 * 2. User image assets are downscaled to at most `WORKER_IMAGE_SIDE` (`720px`) via
 *    `createImageBitmap` and transferred zero-copy once per asset ID; render jobs wait on
 *    pending asset transfers (`assetJobs`) before dispatching.
 * 3. If the worker is unsupported, errors out, or lacks `OffscreenCanvas`, transparently
 *    falls back to main-thread `renderToCanvas` scheduled inside `requestIdleCallback`
 *    (`1` job at a time) using a 24 MiB `RenderCache`.
 * 4. Completed thumbnails reside in an LRU `Map` capped at `MAX_ENTRIES = 160` bitmaps,
 *    calling `.close()` on eviction or disposal to release GPU textures immediately.
 *
 * Primary exports:
 * - {@link ThumbService}: Queue, worker bridge, fallback scheduler, and LRU bitmap cache.
 * - {@link thumbScale}: Computes an efficient render scale for miniature preview cards.
 */
import type { AssetResolver, EnginePalette } from "../../engine/assets/types";
import type { ImageLike } from "../../engine/render/env";
import { RenderCache } from "../../engine/render/cache";
import { renderToCanvas } from "../../engine/render/render";
import type { Scene } from "../../engine/scene/types";
import type { ThumbRequest, ThumbResponse } from "./protocol";

/** Internal queued thumbnail render task. */
type Job = {
  key: string;
  scene: Scene;
  scale: number;
  priority: number;
  resolve: (b: ImageBitmap) => void;
  reject: (e: Error) => void;
};

/** Maximum cached thumbnail `ImageBitmap`s retained in the LRU cache. */
const MAX_ENTRIES = 160;

/** Maximum longest side in pixels for user screenshots transferred into the thumbnail worker. */
const WORKER_IMAGE_SIDE = 720;

/**
 * Coordinates prioritized, deduplicated, off-thread thumbnail rendering with automatic
 * idle main-thread fallback and bounded `ImageBitmap` lifecycle management.
 */
export class ThumbService {
  private worker: Worker | null = null;
  private workerOk = false;
  private readonly cache = new Map<string, ImageBitmap>();
  private readonly inflight = new Map<string, Promise<ImageBitmap>>();
  private readonly queue: Job[] = [];
  private active = 0;
  private seq = 0;
  private readonly pending = new Map<number, Job>();
  private readonly sentAssets = new Set<string>();
  private readonly assetJobs = new Map<string, Promise<void>>();
  private readonly mainCache = new RenderCache(24 * 1024 * 1024);

  /**
   * Initializes the thumbnail service and attempts to boot `thumbs.worker.ts` when
   * `OffscreenCanvas.transferToImageBitmap` is supported.
   *
   * @param resolver - Main-thread asset resolver used when falling back to main-thread rendering.
   */
  constructor(private readonly resolver: AssetResolver) {
    if (
      typeof Worker !== "undefined" &&
      typeof OffscreenCanvas !== "undefined" &&
      "transferToImageBitmap" in OffscreenCanvas.prototype &&
      typeof window !== "undefined"
    ) {
      try {
        this.worker = new Worker(new URL("./thumbs.worker.ts", import.meta.url), {
          type: "module",
          name: "distri-studio-thumbs",
        });
        this.worker.onmessage = (e: MessageEvent<ThumbResponse>) => this.onMessage(e.data);
        this.worker.onerror = () => {
          // Disable worker path permanently on crash and replay in-flight jobs on main thread.
          this.workerOk = false;
          this.worker?.terminate();
          this.worker = null;
          for (const job of this.pending.values()) this.queue.unshift(job);
          this.pending.clear();
          this.active = 0;
          this.pump();
        };
        this.workerOk = true;
        this.post({
          type: "init",
          baseUrl: new URL("./", window.location.href).href,
        });
      } catch {
        this.worker = null;
      }
    }
  }

  /** Whether thumbnail rendering is currently backed by the `OffscreenCanvas` worker. */
  get usesWorker(): boolean {
    return this.workerOk;
  }

  /** Posts a typed protocol message (with optional zero-copy transferables) to the worker. */
  private post(msg: ThumbRequest, transfer: Transferable[] = []) {
    this.worker?.postMessage(msg, transfer);
  }

  /**
   * Uploads and registers an image asset in the worker (once per unique `id`).
   * Subsequent calls with the same `id` return the existing upload promise.
   *
   * @param id - Logical asset identifier used by scene content.
   * @param image - Source image element, canvas, or bitmap.
   * @param width - Original logical asset width in pixels.
   * @param height - Original logical asset height in pixels.
   * @param palette - Optional precomputed palette to avoid worker-side extraction.
   */
  async setAsset(
    id: string,
    image: ImageLike,
    width: number,
    height: number,
    palette?: EnginePalette,
  ): Promise<void> {
    if (!this.worker || this.sentAssets.has(id)) return this.assetJobs.get(id);
    this.sentAssets.add(id);
    const job = this.sendAsset(id, image, width, height, palette);
    this.assetJobs.set(id, job);
    return job;
  }

  /** Downscales `image` to `<= 720px` and transfers the resulting `ImageBitmap` to the worker. */
  private async sendAsset(
    id: string,
    image: ImageLike,
    width: number,
    height: number,
    palette?: EnginePalette,
  ): Promise<void> {
    const s = Math.min(1, WORKER_IMAGE_SIDE / Math.max(1, width, height));
    try {
      const bitmap = await createImageBitmap(image as ImageBitmapSource, {
        resizeWidth: Math.max(1, Math.round(width * s)),
        resizeHeight: Math.max(1, Math.round(height * s)),
        resizeQuality: "high",
      });
      this.post(
        { type: "asset", id, bitmap, width, height, ...(palette ? { palette } : {}) },
        [bitmap],
      );
    } catch {
      // Allow future retries if bitmap creation failed (e.g. transiently detached source).
      this.sentAssets.delete(id);
    }
  }

  /**
   * Synchronously looks up a cached thumbnail bitmap, refreshing its LRU recency on hit.
   *
   * @param key - Deterministic cache key encoding preset/scene/scale/asset hash.
   * @returns Cached `ImageBitmap` if present, otherwise `undefined`.
   */
  get(key: string): ImageBitmap | undefined {
    const b = this.cache.get(key);
    if (b) {
      // Delete and re-insert to move entry to the MRU tail of Map iteration order.
      this.cache.delete(key);
      this.cache.set(key, b);
    }
    return b;
  }

  /**
   * Requests a rendered thumbnail `ImageBitmap` for `scene` at `scale`, returning an
   * existing cached bitmap or deduplicating against an in-flight render for `key`.
   *
   * @param key - Deterministic cache key for deduplication and LRU storage.
   * @param scene - Complete serializable scene snapshot to render.
   * @param scale - Render scale factor (typically computed via {@link thumbScale}).
   * @param priority - Scheduling weight; higher-priority jobs (e.g., visible viewport items) run first.
   * @returns Promise resolving with the rendered `ImageBitmap` (caller must NOT `.close()` it; owned by cache).
   */
  request(key: string, scene: Scene, scale: number, priority = 0): Promise<ImageBitmap> {
    const hit = this.get(key);
    if (hit) return Promise.resolve(hit);
    const existing = this.inflight.get(key);
    if (existing) return existing;

    const p = new Promise<ImageBitmap>((resolve, reject) => {
      this.queue.push({ key, scene, scale, priority, resolve, reject });
      this.queue.sort((a, b) => b.priority - a.priority);
    });
    this.inflight.set(key, p);
    p.then(
      (b) => {
        this.inflight.delete(key);
        this.cache.set(key, b);
        while (this.cache.size > MAX_ENTRIES) {
          const first = this.cache.keys().next().value as string | undefined;
          if (!first) break;
          // Explicitly close evicted ImageBitmaps so GPU memory is reclaimed immediately.
          this.cache.get(first)?.close?.();
          this.cache.delete(first);
        }
      },
      () => this.inflight.delete(key),
    );
    this.pump();
    return p;
  }

  /**
   * Cancels pending queued jobs matching `pred` (already dispatched jobs still finish).
   *
   * @param pred - Predicate receiving each queued job's cache `key`.
   */
  cancelQueued(pred: (key: string) => boolean): void {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const j = this.queue[i]!;
      if (pred(j.key)) {
        this.queue.splice(i, 1);
        this.inflight.delete(j.key);
        j.reject(new Error("cancelled"));
      }
    }
  }

  /** Dispatches queued jobs up to the active concurrency cap (3 in worker, 1 on main thread). */
  private pump() {
    const limit = this.workerOk ? 3 : 1;
    while (this.active < limit && this.queue.length) {
      const job = this.queue.shift()!;
      this.active++;
      if (this.workerOk && this.worker) {
        const id = ++this.seq;
        this.pending.set(id, job);
        const c = job.scene.content;
        const waitFor = c.kind === "image" && c.assetId ? this.assetJobs.get(c.assetId) : undefined;
        const send = () =>
          this.post({ type: "render", job: id, scene: job.scene, scale: job.scale });
        // Ensure user asset transfer finishes before the worker evaluates `job`.
        if (waitFor) void waitFor.then(send);
        else send();
      } else {
        this.renderOnMain(job);
      }
    }
  }

  /** Main-thread idle fallback renderer using `requestIdleCallback` (or 16ms timeout). */
  private renderOnMain(job: Job) {
    const run = () => {
      try {
        const { canvas } = renderToCanvas(job.scene, this.resolver, {
          scale: job.scale,
          cache: this.mainCache,
        });
        if (typeof createImageBitmap === "function") {
          createImageBitmap(canvas as HTMLCanvasElement).then(job.resolve, job.reject);
        } else {
          job.reject(new Error("ImageBitmap unavailable"));
        }
      } catch (e) {
        job.reject(e instanceof Error ? e : new Error(String(e)));
      }
      this.mainCache.trim();
      this.active--;
      this.pump();
    };
    const ric = (
      window as unknown as { requestIdleCallback?: (cb: () => void, o?: object) => number }
    ).requestIdleCallback;
    if (ric) ric(run, { timeout: 300 });
    else setTimeout(run, 16);
  }

  /** Handles worker `ready`, `done`, and `error` messages, falling back to main thread on error. */
  private onMessage(msg: ThumbResponse) {
    if (msg.type === "ready") {
      if (!msg.offscreen) {
        this.workerOk = false;
        this.worker?.terminate();
        this.worker = null;
      }
      return;
    }
    const job = this.pending.get(msg.job);
    if (!job) return;
    this.pending.delete(msg.job);
    this.active--;
    if (msg.type === "done") job.resolve(msg.bitmap);
    else {
      // Retry failed worker jobs via main-thread fallback so UI thumbnails remain resilient.
      this.active++;
      this.renderOnMain(job);
    }
    this.pump();
  }

  /**
   * Terminates the background worker and closes all cached thumbnail `ImageBitmap`s.
   */
  dispose(): void {
    this.worker?.terminate();
    for (const b of this.cache.values()) b.close?.();
    this.cache.clear();
  }
}

/**
 * Computes an appropriate downscale factor for rendering a preview thumbnail whose
 * full-resolution scene canvas has longest side `canvasLong` into `targetLong` pixels.
 *
 * Clamps scale to at most `1/8` when `canvasLong` is large enough (`canvasLong / 8 >= targetLong * 0.5`)
 * so miniature thumbnails share consistent mip levels and keep offscreen buffer allocations small.
 *
 * @param canvasLong - Longest edge of the full scene canvas in layout pixels.
 * @param targetLong - Desired longest edge of the rendered thumbnail in physical pixels.
 * @returns Render scale factor in `(0, 1]`.
 */
export function thumbScale(canvasLong: number, targetLong: number): number {
  const needed = targetLong / Math.max(1, canvasLong);
  if (canvasLong / 8 >= targetLong * 0.5) return Math.min(1 / 8, needed);
  return Math.min(1, needed);
}
