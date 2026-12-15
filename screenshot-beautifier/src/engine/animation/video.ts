/**
 * MP4 (H.264) & WebM (VP9) Hardware/WebCodecs Encoder powered by `mediabunny`
 * Provides deterministic frame-by-frame Canvas encoding with exact timestamps.
 */
import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from "mediabunny";

export type VideoFormat = "mp4" | "webm";

export function supportsVideoEncoding(): boolean {
  return typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";
}

export interface MediabunnySession {
  addFrame(timestampSec: number, durationSec: number): Promise<void>;
  finalize(): Promise<{ blob: Blob; mime: string; codec: string }>;
}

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
  const format = isMp4 ? new Mp4OutputFormat() : new WebMOutputFormat();
  const codec = isMp4 ? "avc" : "vp9";
  const output = new Output({ format, target });
  const source = new CanvasSource(canvas, {
    codec,
    bitrate: options.bitrate,
  });

  output.addVideoTrack(source, { frameRate: options.fps });
  await output.start();

  return {
    async addFrame(timestampSec, durationSec) {
      await source.add(timestampSec, durationSec);
    },
    async finalize() {
      await output.finalize();
      const mime = isMp4 ? "video/mp4" : "video/webm";
      const buffer = target.buffer ?? new ArrayBuffer(0);
      return {
        blob: new Blob([buffer], { type: mime }),
        mime,
        codec: isMp4 ? "H.264 / MP4" : "VP9 / WebM",
      };
    },
  };
}
