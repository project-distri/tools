/**
 * Motion Export Planner, Size Estimator & Multi-Format Runner (`GIF` / `MP4` / `WebM`)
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

export type AnimationFormat = "gif" | "mp4" | "webm";
export type AnimationQuality = "small" | "balanced" | "best";

export interface AnimationPlan {
  width: number;
  height: number;
  fps: number;
  frames: number;
  duration: number;
}

export interface AnimationExportOptions {
  format: AnimationFormat;
  scale: number;
  quality: AnimationQuality;
  fps?: number;
  gifColors?: GifColors;
  dither?: boolean;
  onProgress?: (stage: "palette" | "frames" | "finishing", done: number, total: number) => void;
  isCancelled?: () => boolean;
}

export interface AnimationExportResult extends AnimationPlan {
  blob: Blob;
  mime: string;
  codec: string;
}

const BITRATE_MULT: Record<AnimationQuality, number> = {
  small: 2_000_000,
  balanced: 4_500_000,
  best: 9_000_000,
};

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
  if (options.format !== "gif") {
    width = Math.max(2, width - (width % 2));
    height = Math.max(2, height - (height % 2));
  }
  return { width, height, fps, frames, duration: frames / fps };
}

/** Rough human-readable size estimator (MB) matching typical compression ratios. */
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

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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
