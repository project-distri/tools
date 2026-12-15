/**
 * Motion Export Planner, Size Estimator & Multi-Format Runner (`GIF` / `MP4` / `WebM`)
 *
 * Role in DistriDash Screenshot Beautifier:
 * Computes output dimensions and frame counts for animated exports, estimates encoded file
 * sizes for the export modal, and orchestrates frame-by-frame rendering into `GIF`, `MP4`,
 * or `WebM` (or delegates video-backed scenes cleanly to {@link renderVideoAnimation}).
 *
 * Architectural pipeline position:
 * Top-level Motion export coordinator bridging `animation/timeline.ts` (`evaluateFrame`,
 * `frameCount`, `gifDelays`), `render/render.ts` (`layoutAny`, `renderScene`),
 * `animation/gif.ts` (`PaletteSampler`, `PaletteMapper`), `animation/video.ts`
 * (`createVideoSession`), and `video/export.ts` (`renderVideoAnimation`).
 *
 * Data flow, caching & invariants:
 * - {@link planAnimation} caps GIF frame rates at `<= 30 fps` and rounds `MP4`/`WebM`
 *   output pixel width and height down to even numbers (`>= 2`) as required by H.264/VP9
 *   4:2:0 encoders.
 * - {@link exportAnimation} allocates a single `RenderCache` (64 MiB) for the entire sequence
 *   so static background layers/wallpapers are computed once, uses a `#ffffff` matte for GIF
 *   and `#0b0b0e` matte for video, yields periodically via macrotasks so cancellation/UI stay
 *   responsive, and always disposes `cache.clear()` in `finally`.
 *
 * Primary exports:
 * {@link AnimationFormat}, {@link AnimationQuality}, {@link AnimationPlan},
 * {@link AnimationExportOptions}, {@link AnimationExportResult}, {@link planAnimation},
 * {@link estimateAnimationBytes}, {@link exportAnimation}.
 */
import type { AssetResolver } from "../assets/types";
import { outputSize } from "../layout/layout";
import { RenderCache } from "../render/cache";
import { type CanvasLike, defaultEnvironment, get2d } from "../render/env";
import { layoutAny, renderScene } from "../render/render";
import type { Scene } from "../scene/types";
import { type GifColors, PaletteMapper, PaletteSampler } from "./gif";
import { evaluateFrame, frameCount, gifDelays } from "./timeline";
import { createVideoSession } from "./video";
import { isVideoScene, timelineDuration } from "../video/clip";
import { renderVideoAnimation } from "../video/export";
import { GIFEncoder } from "gifenc";

/** Supported animated media export containers. */
export type AnimationFormat = "gif" | "mp4" | "webm";

/** Bitrate / palette density preset controlling size vs fidelity tradeoffs. */
export type AnimationQuality = "small" | "balanced" | "best";

/**
 * Resolved output dimensions, frame rate, frame count, and quantized duration for an animation export.
 */
export interface AnimationPlan {
  /** Export canvas width in pixels (guaranteed even for `mp4` and `webm`). */
  width: number;
  /** Export canvas height in pixels (guaranteed even for `mp4` and `webm`). */
  height: number;
  /** Effective export frame rate in frames per second. */
  fps: number;
  /** Total frames to be rendered (`>= 2`). */
  frames: number;
  /** Actual quantized timeline duration in seconds (`frames / fps`). */
  duration: number;
}

/**
 * Configuration and progress/cancellation hooks accepted by {@link exportAnimation}.
 */
export interface AnimationExportOptions {
  /** Target container format (`"gif"`, `"mp4"`, or `"webm"`). */
  format: AnimationFormat;
  /** Render scale multiplier applied on top of scene canvas dimensions. */
  scale: number;
  /** Compression quality tier (`"small"`, `"balanced"`, or `"best"`). */
  quality: AnimationQuality;
  /** Optional FPS override; defaults to `scene.animation?.fps ?? 30`. */
  fps?: number;
  /** Optional explicit GIF palette size override (`32 | 64 | 128 | 256`). */
  gifColors?: GifColors;
  /** Whether to apply 8x8 Bayer ordered dithering on GIF exports (defaults to `true`). */
  dither?: boolean;
  /** Optional callback receiving stage name and frame progress `(done, total)`. */
  onProgress?: (stage: "palette" | "frames" | "finishing", done: number, total: number) => void;
  /** Optional polling predicate checked between frames to abort encoding cleanly. */
  isCancelled?: () => boolean;
}

/**
 * Completed animation export payload containing encoded binary `Blob` and stream metadata.
 */
export interface AnimationExportResult extends AnimationPlan {
  /** Encoded binary output blob (`image/gif`, `video/mp4`, or `video/webm`). */
  blob: Blob;
  /** Output MIME type string. */
  mime: string;
  /** Human-readable codec summary (e.g. `"GIF (128 colors)"`, `"H.264 / MP4"`, `"VP9 / WebM"`). */
  codec: string;
}

const BITRATE_MULT: Record<AnimationQuality, number> = {
  small: 2_000_000,
  balanced: 4_500_000,
  best: 9_000_000,
};

/**
 * Compute deterministic output dimensions, frame rate, total frames, and quantized duration
 * for an animated scene export before allocating encoding buffers.
 *
 * @param scene Scene to plan for (either static/motion or video-backed).
 * @param assets Asset resolver used to determine reference layout dimensions at frame 0.
 * @param options Target container format, output scale, and optional FPS override.
 * @returns Computed {@link AnimationPlan}.
 */
export function planAnimation(
  scene: Scene,
  assets: AssetResolver,
  options: { format: AnimationFormat; scale: number; fps?: number },
): AnimationPlan {
  const spec = scene.animation;
  let fps = Math.max(8, Math.min(60, Math.round(options.fps ?? spec?.fps ?? 30)));
  if (options.format === "gif") fps = Math.min(30, fps);
  const duration = Math.max(0.5, timelineDuration(scene));
  const frames = frameCount(duration, fps);
  const pose0 = evaluateFrame(scene, 0, { assets });
  const rawSize = outputSize(layoutAny(pose0, assets), options.scale);
  let width = rawSize.width;
  let height = rawSize.height;
  // Hardware H.264/VP9 4:2:0 encoders require even pixel dimensions.
  if (options.format !== "gif") {
    width = Math.max(2, width - (width % 2));
    height = Math.max(2, height - (height % 2));
  }
  return { width, height, fps, frames, duration: frames / fps };
}

/**
 * Estimate encoded animation file size in bytes using empirical bits-per-pixel (GIF)
 * or target bitrate (MP4/WebM) heuristics for UI size previews.
 *
 * @param plan Precomputed {@link AnimationPlan}.
 * @param format Target container format.
 * @param quality Quality tier selected by the user.
 * @returns Approximate output byte count.
 */
export function estimateAnimationBytes(
  plan: AnimationPlan,
  format: AnimationFormat,
  quality: AnimationQuality,
): number {
  const px = plan.width * plan.height;
  if (format === "gif") {
    const bpp = quality === "small" ? 0.16 : quality === "balanced" ? 0.28 : 0.42;
    return Math.round(px * bpp * plan.frames * 0.55);
  }
  const bitsPerSec = BITRATE_MULT[quality];
  return Math.round((bitsPerSec / 8) * plan.duration * 0.85);
}

// Yield to the browser event loop so progress indicators and cancel gestures stay responsive.
const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Render and encode a {@link Scene} into an animated `GIF`, `MP4`, or `WebM` blob.
 * Automatically delegates video-backed scenes to {@link renderVideoAnimation}.
 *
 * @param scene Active scene with motion settings (or trimmed video clip).
 * @param assets Synchronous asset resolver supplying screenshot/video/hardware imagery.
 * @param options Format, scale, quality, progress, and cancellation settings.
 * @returns Encoded {@link AnimationExportResult} with downloadable `Blob`.
 * @throws {Error} When cancelled via `options.isCancelled()` or WebCodecs video encoding fails.
 */
export async function exportAnimation(
  scene: Scene,
  assets: AssetResolver,
  options: AnimationExportOptions,
): Promise<AnimationExportResult> {
  if (isVideoScene(scene)) {
    return renderVideoAnimation(scene, assets, options);
  }
  const plan = planAnimation(scene, assets, options);
  const env = defaultEnvironment();
  const cache = new RenderCache(64 * 1024 * 1024);
  // Prefer a DOM `<canvas>` for WebCodecs `CanvasSource` compatibility while remaining headless-safe.
  const canvas: CanvasLike =
    typeof document !== "undefined"
      ? document.createElement("canvas")
      : env.createCanvas(plan.width, plan.height);
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = get2d(canvas, { willReadFrequently: true });
  const matte = options.format === "gif" ? "#ffffff" : "#0b0b0e";

  try {
    if (options.format === "gif") {
      const colors: GifColors =
        options.gifColors ??
        (options.quality === "small" ? 64 : options.quality === "balanced" ? 128 : 256);
      const dither = options.dither !== false;
      const sampleIndices: number[] = [];
      // Sample up to ~8 evenly distributed frames to build one flicker-free global palette.
      const stride = Math.max(1, Math.floor(plan.frames / 8));
      for (let i = 0; i < plan.frames; i += stride) sampleIndices.push(i);

      const sampler = new PaletteSampler(sampleIndices.length);
      for (let i = 0; i < sampleIndices.length; i++) {
        if (options.isCancelled?.()) throw new Error("Export cancelled");
        options.onProgress?.("palette", i, sampleIndices.length);
        const pose = evaluateFrame(scene, sampleIndices[i]!, { assets });
        renderScene(ctx, pose, assets, { scale: options.scale, env, cache, matte });
        const img = ctx.getImageData(0, 0, plan.width, plan.height);
        sampler.add(img.data);
        await yieldFrame();
      }

      const palette = sampler.palette(colors);
      const mapper = new PaletteMapper(palette, dither);
      const delays = gifDelays(plan.frames, plan.fps);
      const encoder = new GIFEncoder();

      for (let i = 0; i < plan.frames; i++) {
        if (options.isCancelled?.()) throw new Error("Export cancelled");
        options.onProgress?.("frames", i, plan.frames);
        const pose = evaluateFrame(scene, i, { assets });
        renderScene(ctx, pose, assets, { scale: options.scale, env, cache, matte });
        const img = ctx.getImageData(0, 0, plan.width, plan.height);
        const indexed = mapper.map(img.data, plan.width, plan.height);
        encoder.writeFrame(indexed, plan.width, plan.height, {
          palette,
          delay: delays[i] ?? 4,
          // Emit Netscape 2.0 infinite loop application block only on the first frame.
          ...(i === 0 ? { repeat: 0 } : {}),
        });
        await yieldFrame();
      }
      options.onProgress?.("finishing", plan.frames, plan.frames);
      encoder.finish();
      const bytes = encoder.bytes();
      return {
        ...plan,
        blob: new Blob([bytes.slice()], { type: "image/gif" }),
        mime: "image/gif",
        codec: `GIF (${colors} colors)`,
      };
    }

    const session = await createVideoSession(
      canvas as unknown as HTMLCanvasElement | OffscreenCanvas,
      {
        format: options.format,
        fps: plan.fps,
        bitrate: BITRATE_MULT[options.quality],
      },
    );
    const frameDur = 1 / plan.fps;
    for (let i = 0; i < plan.frames; i++) {
      if (options.isCancelled?.()) throw new Error("Export cancelled");
      options.onProgress?.("frames", i, plan.frames);
      const pose = evaluateFrame(scene, i, { assets });
      renderScene(ctx, pose, assets, { scale: options.scale, env, cache, matte });
      await session.addFrame(i * frameDur, frameDur);
      if (i % 3 === 0) await yieldFrame();
    }
    options.onProgress?.("finishing", plan.frames, plan.frames);
    const encoded = await session.finalize();
    return {
      ...plan,
      ...encoded,
    };
  } finally {
    cache.clear();
  }
}
