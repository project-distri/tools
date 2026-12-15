/**
 * Screen Recording Export Runner (`MP4`, `WebM`, `GIF`) via `mediabunny` & `gifenc`
 *
 * Role in DistriDash Screenshot Beautifier:
 * Decodes trimmed screen recording frames, composites each frame through the full
 * beautifier scene graph (backdrop gradients/wallpapers, device/window frames, 3D
 * perspective tilt, shadows, annotations, and keyframe motion), and encodes the
 * result into an animated `GIF` or hardware/WASM-transcoded `MP4` (H.264) / `WebM` (VP9) file.
 *
 * Architectural pipeline position:
 * Dynamically invoked by `exportAnimation()` in `engine/animation/export.ts` whenever
 * `isVideoScene(scene)` is true; bridges `mediabunny` demux/transcode pipelines with
 * `evaluateScene()` and `renderScene()`.
 *
 * Data flow, caching & invariants:
 * - Decoded video frames are blitted into a reusable `frameCanvas` capped at
 *   {@link MAX_FRAME_SIDE} (`3840px`) and injected via `withVideoFrame(assets, assetId,
 *   frameImage, n)` so `RenderCache` derives per-frame keys (`assetId#n`) for filtered
 *   or redacted content while still caching static background layers across all frames.
 * - For `GIF`, a 2-pass `CanvasSink` pipeline first samples up to 8 evenly spaced frames
 *   for {@link PaletteSampler}, then quantizes one global palette and writes every frame
 *   with {@link PaletteMapper} and centisecond-exact {@link gifDelays} (`fps <= 24`).
 * - For `MP4`/`WebM`, `mediabunny.Conversion` trims `[clip.start, clip.end]`, transforms
 *   each decoded `VideoSample` via `drawFrameAt(idx)` onto `outCanvas` (using even pixel
 *   dimensions from `planAnimation`), and applies {@link audioPlan} to preserve or transcode audio.
 * - Always cleans up `input.dispose()` and `cache.clear()` in `finally`, even on cancellation.
 *
 * Primary exports:
 * {@link renderVideoAnimation}.
 */
import { type AssetResolver, withVideoFrame } from "../assets/types";
import { type AnimationExportOptions, type AnimationExportResult, planAnimation } from "../animation/export";
import { type GifColors, PaletteMapper, PaletteSampler } from "../animation/gif";
import { evaluateScene, frameCount, gifDelays } from "../animation/timeline";
import { RenderCache } from "../render/cache";
import { type CanvasLike, defaultEnvironment, get2d } from "../render/env";
import { renderScene } from "../render/render";
import type { Scene } from "../scene/types";
import { GIFEncoder } from "gifenc";
import { audioPlan, clipLength, sceneClip } from "./clip";

const MAX_FRAME_SIDE = 3840;

const BITRATE_MULT = {
  small: 2_500_000,
  balanced: 5_000_000,
  best: 10_000_000,
};

// Yield to the macrotask queue so progress bars, cancel buttons, and browser UI remain responsive.
const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Render and encode a trimmed screen-recording {@link Scene} into `gif`, `mp4`, or `webm`.
 *
 * @param scene Video-backed scene containing an active `VideoClip` and optional motion preset.
 * @param assets Asset resolver storing the source video `Blob` and display dimensions.
 * @param options Format, scale, quality, optional FPS/palette settings, cancellation check, and progress callback.
 * @returns Exported media `Blob`, MIME type, codec description, and actual frame dimensions.
 * @throws {Error} When no playable video track exists, export is cancelled, or encoding fails.
 */
export async function renderVideoAnimation(
  scene: Scene,
  assets: AssetResolver,
  options: AnimationExportOptions,
): Promise<AnimationExportResult> {
  const clip = sceneClip(scene);
  const assetId = scene.content.kind === "image" ? scene.content.assetId : null;
  const source = assetId ? assets.get(assetId) : undefined;
  if (!clip || !assetId || !source?.video) {
    throw new Error("No active screen recording file found.");
  }

  const clipDur = clipLength(clip);
  const fps = Math.max(8, Math.min(60, Math.round(options.fps ?? scene.animation?.fps ?? 30)));
  // Cap video-to-GIF exports at 24 fps to keep palette sampling and GIF file sizes practical.
  const gifFps = options.format === "gif" ? Math.min(24, fps) : fps;
  const activeFps = options.format === "gif" ? gifFps : fps;
  const totalFrames = frameCount(clipDur, activeFps);

  const basePlan = planAnimation(
    { ...scene, animation: { ...(scene.animation ?? { preset: "still", duration: clipDur, fps: activeFps, easing: "smooth", loop: "once", intensity: 1, annotations: false, focusX: 0.5, focusY: 0.5 }), duration: clipDur, fps: activeFps } },
    assets,
    { format: options.format, scale: options.scale, fps: activeFps },
  );
  const { width, height } = basePlan;

  const env = defaultEnvironment();
  // Larger 256 MiB cache retains static backdrop/hardware layers across hundreds of video frames.
  const cache = new RenderCache(256 * 1024 * 1024);
  // Prefer a DOM `<canvas>` when available so `mediabunny.VideoSample` can draw directly from it.
  const outCanvas: CanvasLike =
    typeof document !== "undefined"
      ? document.createElement("canvas")
      : env.createCanvas(width, height);
  outCanvas.width = width;
  outCanvas.height = height;
  const g = get2d(outCanvas, { willReadFrequently: true });

  // Downscale ultra-high-res recordings (>4K) cleanly before wrapping inside the scene canvas.
  const k = Math.min(1, MAX_FRAME_SIDE / Math.max(source.width, source.height));
  const fw = Math.max(1, Math.round(source.width * k));
  const fh = Math.max(1, Math.round(source.height * k));
  const frameCanvas = env.createCanvas(fw, fh);
  const fg = get2d(frameCanvas);
  const frameImage = { image: frameCanvas, width: fw, height: fh };

  const drawFrameAt = (n: number) => {
    const t = n / activeFps;
    // Key frame wrapper as `assetId#n` so per-frame content filters/redactions never hit stale pixels.
    const resolver = withVideoFrame(assets, assetId, frameImage, n);
    const pose = evaluateScene(scene, t, { assets: resolver });
    renderScene(g, pose, resolver, {
      scale: options.scale,
      env,
      cache,
      matte: options.format === "gif" ? "#ffffff" : "#0b0b0e",
    });
  };

  const mb = await import("mediabunny");
  const input = new mb.Input({
    source: new mb.BlobSource(source.video.blob),
    formats: mb.ALL_FORMATS,
  });

  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("Screen recording contains no video track.");

    if (options.format === "gif") {
      const sink = new mb.CanvasSink(track, { width: fw, height: fh, fit: "fill", poolSize: 1 });
      const first = await track.getFirstTimestamp();
      // Clamp request timestamps to >= first sample timestamp with +0.1ms epsilon to avoid keyframe misses.
      const at = (n: number) => Math.max(first, clip.start + n / activeFps + 1e-4);

      const colors: GifColors =
        options.gifColors ??
        (options.quality === "small" ? 64 : options.quality === "balanced" ? 128 : 256);
      const samples = Math.min(totalFrames, 8);
      const picks = Array.from({ length: samples }, (_, i) =>
        samples === 1 ? 0 : Math.round((i * (totalFrames - 1)) / (samples - 1)),
      );
      const sampler = new PaletteSampler(samples);
      let sIdx = 0;
      for await (const wc of sink.canvasesAtTimestamps(picks.map(at))) {
        if (options.isCancelled?.()) throw new Error("Export cancelled");
        options.onProgress?.("palette", sIdx, samples);
        if (wc) {
          fg.clearRect(0, 0, fw, fh);
          fg.drawImage(wc.canvas as CanvasImageSource, 0, 0, fw, fh);
        }
        drawFrameAt(picks[sIdx++]!);
        sampler.add(g.getImageData(0, 0, width, height).data);
      }

      const palette = sampler.palette(colors);
      const mapper = new PaletteMapper(palette, options.dither !== false);
      const delays = gifDelays(totalFrames, activeFps);
      const encoder = new GIFEncoder();
      let n = 0;
      for await (const wc of sink.canvasesAtTimestamps(
        Array.from({ length: totalFrames }, (_, j) => at(j)),
      )) {
        if (options.isCancelled?.()) throw new Error("Export cancelled");
        options.onProgress?.("frames", n, totalFrames);
        if (wc) {
          fg.clearRect(0, 0, fw, fh);
          fg.drawImage(wc.canvas as CanvasImageSource, 0, 0, fw, fh);
        }
        drawFrameAt(n++);
        const idx = mapper.map(g.getImageData(0, 0, width, height).data, width, height);
        encoder.writeFrame(idx, width, height, {
          palette,
          delay: delays[n - 1] ?? 4,
          ...(n === 1 ? { repeat: 0 } : {}),
        });
        await yieldFrame();
      }
      options.onProgress?.("finishing", totalFrames, totalFrames);
      encoder.finish();
      const bytes = encoder.bytes();
      return {
        ...basePlan,
        frames: totalFrames,
        duration: totalFrames / activeFps,
        fps: activeFps,
        blob: new Blob([bytes.slice()], { type: "image/gif" }),
        mime: "image/gif",
        codec: `GIF (${colors} colors)`,
      };
    }

    const fmt = options.format;
    const audioTrack = await input.getPrimaryAudioTrack().catch(() => null);
    const ap = audioPlan(fmt, audioTrack?.codec ?? null, clip);
    const output = new mb.Output({
      format:
        fmt === "mp4" ? new mb.Mp4OutputFormat({ fastStart: "in-memory" }) : new mb.WebMOutputFormat(),
      target: new mb.BufferTarget(),
    });

    let doneCount = 0;
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: "primary",
      trim: { start: clip.start, end: clip.end },
      showWarnings: false,
      video: {
        codec: fmt === "mp4" ? "avc" : "vp9",
        frameRate: activeFps,
        bitrate: BITRATE_MULT[options.quality],
        keyFrameInterval: 2,
        forceTranscode: true,
        // Baked dimensions from `renderScene` already account for display orientation; strip rotation atoms.
        allowTransformationMetadata: false,
        processedWidth: width,
        processedHeight: height,
        process: (sample) => {
          if (options.isCancelled?.()) {
            void conversion.cancel();
            return null;
          }
          const idx = Math.round(sample.timestamp * activeFps);
          if (idx >= totalFrames) return null;
          fg.clearRect(0, 0, fw, fh);
          sample.drawWithFit(fg as CanvasRenderingContext2D, { fit: "fill" });
          drawFrameAt(idx);
          doneCount = Math.max(doneCount, idx + 1);
          options.onProgress?.("frames", Math.min(doneCount, totalFrames), totalFrames);
          return new mb.VideoSample(outCanvas as CanvasImageSource, {
            timestamp: sample.timestamp,
            duration: sample.duration,
          });
        },
      },
      audio:
        ap.mode === "none"
          ? { discard: true }
          : ap.mode === "copy"
            ? {}
            : { codec: ap.codec, bitrate: ap.bitrate, forceTranscode: true },
    });

    if (!conversion.isValid) {
      throw new Error(`Browser cannot encode trimmed ${fmt.toUpperCase()} recording.`);
    }

    await conversion.execute();
    options.onProgress?.("finishing", totalFrames, totalFrames);
    const buf = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
    if (!buf) throw new Error("Video encoder produced empty buffer.");
    const mime = fmt === "mp4" ? "video/mp4" : "video/webm";
    return {
      ...basePlan,
      frames: totalFrames,
      duration: totalFrames / activeFps,
      fps: activeFps,
      blob: new Blob([new Uint8Array(buf)], { type: mime }),
      mime,
      codec: fmt === "mp4" ? "H.264 / MP4" : "VP9 / WebM",
    };
  } finally {
    input.dispose();
    cache.clear();
  }
}
