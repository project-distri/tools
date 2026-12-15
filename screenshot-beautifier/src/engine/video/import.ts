/**
 * Client-Side Screen Recording Importer via `mediabunny`
 *
 * Role in DistriDash Screenshot Beautifier:
 * Validates user-supplied MP4, MOV, and WebM screen recordings, verifies browser WebCodecs
 * decode support, inspects display dimensions/duration/FPS/audio tracks lazily, and extracts
 * the initial poster frame as a PNG blob.
 *
 * Architectural pipeline position:
 * Asset ingestion entry point for video content; feeds `ImportedVideoMetadata` into the
 * application asset registry so synchronous layout, palette extraction, stage rendering,
 * and worker thumbnails can treat the video's poster frame identically to a static screenshot
 * until live playback or video export runs.
 *
 * Data flow & invariants:
 * - Validates file non-emptiness, {@link MAX_VIDEO_BYTES} (`1 GiB`), and container magic bytes
 *   via `sniffVideoKind()` before dynamically importing `mediabunny`.
 * - Enforces {@link MAX_CLIP_SECONDS} (`+0.5s` container rounding tolerance) and non-zero
 *   display dimensions before decoding the poster frame capped at `1920px` longest edge.
 * - Derives a deterministic content-addressed ID (`vid_<hash>_<base36Size>`) from the first
 *   256 KiB of payload bytes and always releases demuxer resources in `finally`.
 *
 * Primary exports:
 * {@link ImportedVideoMetadata}, {@link importVideoFile}.
 */
import { ImportError, MIME_FOR_VIDEO, sniffVideoKind } from "../input/input";
import { hashBytes } from "../math/random";
import { MAX_CLIP_SECONDS, MAX_VIDEO_BYTES, createClip } from "./clip";
import type { VideoClip } from "../scene/types";

/**
 * Validated metadata, source blob, initial poster PNG, and default trim clip produced
 * by {@link importVideoFile}.
 */
export interface ImportedVideoMetadata {
  /** Content-addressed asset ID prefixed with `vid_`. */
  id: string;
  /** Canonical normalized MIME type (`video/mp4`, `video/quicktime`, or `video/webm`). */
  mime: string;
  /** Source video `Blob` tagged with normalized MIME type. */
  blob: Blob;
  /** Extracted first-frame PNG blob used for synchronous stage posters and palette extraction. */
  posterBlob: Blob;
  /** Display width of the primary video track in pixels (accounting for container rotation). */
  width: number;
  /** Display height of the primary video track in pixels. */
  height: number;
  /** Initial untrimmed {@link VideoClip} covering `[0, duration]` with audio track flag. */
  clip: VideoClip;
  /** Estimated average frame rate rounded to the nearest integer, or `null` if unavailable. */
  fps: number | null;
}

const CODEC_NAMES: Record<string, string> = {
  hevc: "HEVC (H.265)",
  av1: "AV1",
  vp9: "VP9",
  vp8: "VP8",
  avc: "H.264",
};

/**
 * Validate, probe, and extract the poster frame from an imported screen recording `Blob`.
 *
 * @param input User-dropped or file-picked `File`/`Blob` containing an MP4, MOV, or WebM video.
 * @returns Resolved {@link ImportedVideoMetadata} ready to register in the asset store.
 * @throws {ImportError} When the file is empty, exceeds 1 GiB, has an unrecognized container,
 *   uses an undecodable codec, exceeds 10 minutes, or fails first-frame decoding.
 */
export async function importVideoFile(input: Blob): Promise<ImportedVideoMetadata> {
  if (input.size === 0) throw new ImportError("empty", "This recording file is empty.");
  if (input.size > MAX_VIDEO_BYTES) {
    throw new ImportError(
      "too-large",
      `Recording is ${Math.round(input.size / 1024 / 1024)} MB (max 1 GB).`,
    );
  }
  const head = new Uint8Array(await input.slice(0, 64).arrayBuffer());
  const kind = sniffVideoKind(head);
  if (!kind) {
    throw new ImportError(
      "unsupported-format",
      "Unsupported video container. Drop an MP4, MOV, or WebM recording.",
    );
  }

  const mime = MIME_FOR_VIDEO[kind];
  const blob = input.type === mime ? input : new Blob([input], { type: mime });
  // Lazy-import `mediabunny` only when a user drops a video so image-only sessions stay light.
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const media = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });

  try {
    const track = await media.getPrimaryVideoTrack().catch(() => null);
    if (!track) {
      throw new ImportError("decode-failed", "This video contains no playable video track.");
    }
    const codec = track.codec;
    if (!(await track.canDecode())) {
      const label = (codec && CODEC_NAMES[codec]) ?? "this video codec";
      throw new ImportError(
        "video-codec",
        `Browser cannot decode ${label}. Re-export as H.264 MP4 or WebM.`,
      );
    }

    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    if (!width || !height) throw new ImportError("decode-failed", "Video has zero dimensions.");

    const duration = await media.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new ImportError("decode-failed", "Could not read video duration.");
    }
    if (duration > MAX_CLIP_SECONDS + 0.5) {
      throw new ImportError(
        "too-long",
        `Recording is ${Math.round(duration / 60)}m long (max 10 minutes). Trim it first.`,
      );
    }

    const audio = await media.getPrimaryAudioTrack().catch(() => null);
    const stats = await track.computePacketStats(90).catch(() => null);

    // Cap poster canvas dimensions at 1920px longest side for responsive thumbnail/palette analysis.
    const maxSide = 1920;
    const s = Math.min(1, maxSide / Math.max(width, height));
    const pw = Math.max(1, Math.round(width * s));
    const ph = Math.max(1, Math.round(height * s));
    const sink = new CanvasSink(track, { width: pw, height: ph, fit: "fill", poolSize: 0 });
    const first = await track.getFirstTimestamp();
    const wrapped = await sink.getCanvas(first);
    if (!wrapped?.canvas) {
      throw new ImportError("decode-failed", "Could not decode first frame from recording.");
    }

    const canvas = wrapped.canvas as HTMLCanvasElement;
    const posterBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Could not encode poster frame."))),
        "image/png",
      );
    });
    // Hash a 256 KiB prefix + byte length for fast, deterministic deduplication across re-imports.
    const sampleBytes = new Uint8Array(
      await blob.slice(0, Math.min(262144, blob.size)).arrayBuffer(),
    );
    const id = `vid_${hashBytes(sampleBytes)}_${blob.size.toString(36)}`;

    return {
      id,
      mime,
      blob,
      posterBlob,
      width,
      height,
      clip: createClip(duration, Boolean(audio)),
      fps: stats?.averagePacketRate ? Math.round(stats.averagePacketRate) : null,
    };
  } finally {
    media.dispose();
  }
}
