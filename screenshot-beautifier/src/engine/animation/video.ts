/**
 * @fileoverview Hardware/WebCodecs MP4 (H.264) & WebM (VP9) Video Encoder
 *
 * Encodes deterministic frame-by-frame Canvas snapshots produced by the DistriDash
 * Screenshot Beautifier animation pipeline (`src/engine/animation/export.ts`) into
 * containerized MP4 (`avc`) or WebM (`vp9`) `Blob` outputs using `mediabunny` and
 * browser WebCodecs (`VideoEncoder` + `VideoFrame`).
 *
 * Pipeline position:
 *   `evaluateFrame` -> `renderScene(ctx, ...)` -> `MediabunnySession.addFrame(ts, dur)`
 *   -> `MediabunnySession.finalize()` -> downloadable MP4/WebM `Blob`.
 *
 * Primary exports:
 * - {@link VideoFormat}: Supported container formats (`"mp4" | "webm"`).
 * - {@link supportsVideoEncoding}: Runtime WebCodecs feature check.
 * - {@link MediabunnySession}: Stateful encoding session handle.
 * - {@link createVideoSession}: Initializes `BufferTarget`, `Output`, and `CanvasSource`.
 */
import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from "mediabunny";

/** Supported hardware-accelerated video export container formats. */
export type VideoFormat = "mp4" | "webm";

/**
 * Checks whether the current runtime exposes the WebCodecs APIs required for
 * deterministic frame-by-frame canvas encoding.
 *
 * @returns `true` when both `VideoEncoder` and `VideoFrame` globals are available.
 */
export function supportsVideoEncoding(): boolean {
  return typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";
}

/**
 * Active video muxing and encoding session bound to a single source canvas.
 */
export interface MediabunnySession {
  /**
   * Captures the current contents of the bound canvas as one video frame at an exact timestamp.
   *
   * @param timestampSec - Presentation timestamp (PTS) of the frame in seconds, monotonically increasing.
   * @param durationSec - Frame display duration in seconds (typically `1 / fps`).
   */
  addFrame(timestampSec: number, durationSec: number): Promise<void>;
  /**
   * Flushes pending encoder frames, closes the container muxer, and builds the final video `Blob`.
   *
   * @returns Encoded video `blob`, IANA `mime` type, and human-readable `codec` label.
   */
  finalize(): Promise<{ blob: Blob; mime: string; codec: string }>;
}

/**
 * Creates and starts a `mediabunny` encoding session backed by an in-memory `BufferTarget`.
 *
 * Invariants:
 * - Caller must render deterministic frame pixels into `canvas` before each `addFrame` call.
 * - `fps` and `bitrate` remain constant for the lifetime of the track.
 *
 * @param canvas - DOM `HTMLCanvasElement` or `OffscreenCanvas` whose pixels are sampled on each frame.
 * @param options - Container format (`"mp4"` -> H.264/AVC, `"webm"` -> VP9), target frame rate, and bitrate in bps.
 * @returns Initialized {@link MediabunnySession} ready to receive frames via `addFrame`.
 * @throws {Error} When WebCodecs (`VideoEncoder` / `VideoFrame`) is unavailable in the browser.
 */
export async function createVideoSession(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  options: { format: VideoFormat; fps: number; bitrate: number },
): Promise<MediabunnySession> {
  if (!supportsVideoEncoding()) {
    throw new Error(
      "This browser environment does not expose WebCodecs VideoEncoder. Export as GIF or use a modern Chromium/Safari build.",
    );
  }
  const target = new BufferTarget();
  const isMp4 = options.format === "mp4";
  // Select MP4/AVC for broad player compatibility or WebM/VP9 for open web playback.
  const format = isMp4 ? new Mp4OutputFormat() : new WebMOutputFormat();
  const codec = isMp4 ? "avc" : "vp9";
  const output = new Output({ format, target });
  const source = new CanvasSource(canvas, {
    codec,
    bitrate: options.bitrate,
  });

  // Register a single constant-frame-rate video track before starting the muxer.
  output.addVideoTrack(source, { frameRate: options.fps });
  await output.start();

  return {
    async addFrame(timestampSec, durationSec) {
      await source.add(timestampSec, durationSec);
    },
    async finalize() {
      await output.finalize();
      const mime = isMp4 ? "video/mp4" : "video/webm";
      // Guard against nullish buffer if zero frames were flushed before abort/finalize.
      const buffer = target.buffer ?? new ArrayBuffer(0);
      return {
        blob: new Blob([buffer], { type: mime }),
        mime,
        codec: isMp4 ? "H.264 / MP4" : "VP9 / WebM",
      };
    },
  };
}
