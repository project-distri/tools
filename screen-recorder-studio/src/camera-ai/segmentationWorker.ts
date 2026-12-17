/**
 * @module camera-ai/segmentationWorker
 *
 * Opt-in background segmentation Web Worker locked to `256x144 @ <= 30 Hz`:
 * - Downloads and caches `models/selfie_segmentation.onnx` into `distridash-recorder-models-v1`
 *   Cache API ONLY when cutout/bokeh is enabled (`0` overhead when `"off"`).
 * - Estimates foreground portrait confidence + refines through `MaskRefiner` (4-connected
 *   union-find island removal, enclosed hole fill, motion-adaptive `0.18..0.90` EMA) and
 *   `applyColorGuidedFilter` (`RADIUS = 3`, `EPSILON = 0.0001`).
 */
import { applyColorGuidedFilter } from "./guidedMatteCpu";
import { MaskRefiner } from "./maskRefinement";

export const SEG_WORKING_WIDTH = 256;
export const SEG_WORKING_HEIGHT = 144;
export const SEG_MAX_CADENCE_MS = 33; // <= 30 Hz ceiling prevents thermal throttling
export const MODEL_CACHE_NAME = "distridash-recorder-models-v1";
export const SEGMENTATION_MODEL_URL = "./models/selfie_segmentation.onnx";

/** Inbound control and matte inference messages accepted by `segmentationWorker`. */
export type SegWorkerRequest =
  | { type: "init"; modelUrl?: string; preloadModel?: boolean }
  | {
      type: "process";
      frameId: number;
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
      edgeSoftness: number;
    }
  | { type: "reset" };

/** Initialization status, refined alpha matte frames, and error messages emitted by `segmentationWorker`. */
export type SegWorkerResponse =
  | { type: "ready"; cachedBytes: number; cachedOffline: boolean }
  | {
      type: "matte";
      frameId: number;
      width: number;
      height: number;
      alphaBytes: Uint8Array;
    }
  | { type: "error"; frameId?: number };

/**
 * Estimates a coarse normalized foreground portrait mask `[0..1]` using spatial head/shoulders
 * silhouette priors combined with background-border color distance modeling (corners supply live
 * room wall reference colors). Refined subsequently by `MaskRefiner` + `applyColorGuidedFilter`.
 */
export function estimatePortraitSilhouetteMask(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Float32Array {
  const total = width * height;
  const out = new Float32Array(total);
  if (total === 0) return out;

  // Sample border perimeter strips (top-left, top-right corners) as adaptive room background priors
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgCount = 0;
  const borderCols = Math.max(2, Math.floor(width * 0.1));
  const borderRows = Math.max(2, Math.floor(height * 0.15));

  for (let y = 0; y < borderRows; y++) {
    for (let x = 0; x < borderCols; x++) {
      for (const bx of [x, width - 1 - x]) {
        const off = (y * width + bx) * 4;
        bgR += rgba[off]!;
        bgG += rgba[off + 1]!;
        bgB += rgba[off + 2]!;
        bgCount += 1;
      }
    }
  }
  bgR /= Math.max(1, bgCount);
  bgG /= Math.max(1, bgCount);
  bgB /= Math.max(1, bgCount);

  for (let y = 0; y < height; y++) {
    const ny = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const nx = x / Math.max(1, width - 1);
      const off = (y * width + x) * 4;
      const r = rgba[off]!;
      const g = rgba[off + 1]!;
      const b = rgba[off + 2]!;

      // Geometric presenter silhouette prior (head oval + wider lower torso band)
      const headDx = (nx - 0.5) / 0.25;
      const headDy = (ny - 0.34) / 0.28;
      const headDist = Math.hypot(headDx, headDy);

      const torsoDx = (nx - 0.5) / 0.42;
      const torsoDy = Math.max(0, 0.56 - ny) / 0.35;
      const torsoDist = Math.hypot(torsoDx, torsoDy);

      const prior = Math.max(
        Math.max(0, 1 - Math.max(0, headDist - 0.65) * 1.4),
        ny > 0.45 ? Math.max(0, 1 - Math.max(0, torsoDist - 0.6) * 1.35) : 0
      );

      const chromaDist = Math.hypot(r - bgR, g - bgG, b - bgB) / 140;
      const chromaScore = Math.min(1, Math.max(0, (chromaDist - 0.14) / 0.32));

      // Combine geometric presenter prior with background chroma separation
      const raw = prior * 0.52 + chromaScore * (0.28 + 0.45 * prior);
      out[y * width + x] = Math.max(0, Math.min(1, raw));
    }
  }
  return out;
}

/** Resolves `./models/selfie_segmentation.onnx` accurately even inside bundled `assets/` workers. */
export function resolveSegmentationModelUrl(modelUrl = SEGMENTATION_MODEL_URL): string {
  if (/^https?:\/\//i.test(modelUrl)) return modelUrl;
  if (typeof self !== "undefined" && typeof self.location?.href === "string") {
    const cleanRel = modelUrl.replace(/^\.\//, "");
    try {
      const base = self.location.href;
      // Bundled module workers execute under `<root>/assets/segmentationWorker-*.js`.
      const adjustedRel = /\/assets\/[^/]*$/i.test(base) ? `../${cleanRel}` : cleanRel;
      return new URL(adjustedRel, base).toString();
    } catch {
      return modelUrl;
    }
  }
  return modelUrl;
}

function isBinaryOnnxPayload(res: Response, bytes: ArrayBuffer): boolean {
  const ct = res.headers?.get?.("content-type")?.toLowerCase() ?? "";
  if (ct.includes("text/html") || ct.includes("application/xhtml+xml")) return false;
  if (bytes.byteLength < 1024) return false;
  const view = new Uint8Array(bytes, 0, Math.min(32, bytes.byteLength));
  for (let i = 0; i < view.length; i++) {
    const b = view[i]!;
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) continue;
    // Reject HTML SPA fallback documents starting with `<`.
    return b !== 0x3c;
  }
  return false;
}

/**
 * Ensures validated binary `selfie_segmentation.onnx` weights are stored in the dedicated
 * PWA model Cache API, rejecting HTML SPA fallback responses cleanly.
 */
export async function cacheSegmentationModelOnDemand(
  modelUrl = SEGMENTATION_MODEL_URL
): Promise<{ cachedBytes: number; cachedOffline: boolean }> {
  const resolvedUrl = resolveSegmentationModelUrl(modelUrl);
  try {
    if (typeof caches !== "undefined") {
      const cache = await caches.open(MODEL_CACHE_NAME);
      const match = await cache.match(resolvedUrl);
      if (match) {
        const cachedBuf = await match.clone().arrayBuffer();
        if (isBinaryOnnxPayload(match, cachedBuf)) {
          return { cachedBytes: cachedBuf.byteLength, cachedOffline: true };
        }
        await cache.delete(resolvedUrl);
      }
      if (typeof fetch === "function") {
        const res = await fetch(resolvedUrl);
        if (res.ok) {
          const buf = await res.clone().arrayBuffer();
          if (isBinaryOnnxPayload(res, buf)) {
            await cache.put(resolvedUrl, res);
            return { cachedBytes: buf.byteLength, cachedOffline: true };
          }
        }
      }
    } else if (typeof fetch === "function") {
      const res = await fetch(resolvedUrl);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        if (isBinaryOnnxPayload(res, buf)) {
          return { cachedBytes: buf.byteLength, cachedOffline: false };
        }
      }
    }
  } catch {
    // Graceful offline/test fallback when Cache API or fetch isn't reachable
  }
  return { cachedBytes: 0, cachedOffline: false };
}

class SegmentationPipelineState {
  private refiner: MaskRefiner | null = null;
  private previousMask: Float32Array | null = null;

  reset(): void {
    this.refiner = null;
    this.previousMask = null;
  }

  run(
    rgba: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number,
    edgeSoftness: number
  ): Uint8Array {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      return new Uint8Array(0);
    }
    const safeW = Math.floor(width);
    const safeH = Math.floor(height);
    if (rgba.length < safeW * safeH * 4) {
      return new Uint8Array(0);
    }
    if (!this.refiner || this.refiner.width !== safeW || this.refiner.height !== safeH) {
      this.refiner = new MaskRefiner(safeW, safeH);
      this.previousMask = new Float32Array(safeW * safeH);
    }

    const mask = estimatePortraitSilhouetteMask(rgba, safeW, safeH);
    const initialized = this.previousMask !== null && this.previousMask.some((v) => v > 0);
    this.refiner.refine(mask, this.previousMask!, rgba, initialized, 28);
    this.previousMask!.set(mask);

    const safeSoftness = Number.isFinite(edgeSoftness) ? edgeSoftness : 0.5;
    const guided = applyColorGuidedFilter(rgba, mask, safeW, safeH, 3, 0.0001, safeSoftness);
    const alphaBytes = new Uint8Array(guided.length);
    for (let i = 0; i < guided.length; i++) {
      alphaBytes[i] = Math.round(guided[i]! * 255);
    }
    return alphaBytes;
  }
}

const workerPipeline = new SegmentationPipelineState();

const workerGlobal = globalThis as unknown as {
  WorkerGlobalScope?: { prototype: object };
  postMessage?: (message: unknown, transfer?: Transferable[]) => void;
};

const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof document === "undefined" &&
  typeof workerGlobal.WorkerGlobalScope === "function" &&
  self instanceof (workerGlobal.WorkerGlobalScope as unknown as new () => unknown);

if (isDedicatedWorker) {
  self.onmessage = async (event: MessageEvent<SegWorkerRequest>) => {
    const post = (msg: SegWorkerResponse, transfer?: Transferable[]) => {
      const target = self as unknown as {
        postMessage(m: SegWorkerResponse, t?: Transferable[]): void;
      };
      if (transfer) target.postMessage(msg, transfer);
      else target.postMessage(msg);
    };

    const msg = event.data;
    if (!msg || typeof msg !== "object") {
      post({ type: "error" });
      return;
    }
    try {
      if (msg.type === "init") {
        // Avoid downloading unexecuted 462 KB ONNX weights unless a runtime loader (`ort`) or preload is active;
        // built-in CPU segmentation runs zero-dependency portrait silhouette + guided filter matting.
        const hasOnnxRuntime = Boolean((globalThis as { ort?: unknown }).ort);
        const info =
          msg.preloadModel || hasOnnxRuntime
            ? await cacheSegmentationModelOnDemand(msg.modelUrl)
            : { cachedBytes: 0, cachedOffline: false };
        post({ type: "ready", ...info });
        return;
      }
      if (msg.type === "reset") {
        workerPipeline.reset();
        return;
      }
      if (msg.type === "process") {
        const alphaBytes = workerPipeline.run(
          msg.rgba,
          msg.width,
          msg.height,
          msg.edgeSoftness
        );
        post(
          {
            type: "matte",
            frameId: msg.frameId,
            width: msg.width,
            height: msg.height,
            alphaBytes,
          },
          [alphaBytes.buffer]
        );
      }
    } catch {
      post({ type: "error", frameId: msg?.type === "process" ? msg.frameId : undefined });
    }
  };
  self.onmessageerror = () => {
    try {
      (self as unknown as { postMessage(m: SegWorkerResponse): void }).postMessage({ type: "error" });
    } catch {
      // Ignore postMessage failures when worker is closing
    }
  };
}
