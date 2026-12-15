/**
 * Client-Side Screen Recording Importer via `mediabunny`
 * Ported closely from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Probes MP4/MOV/WebM containers lazily and extracts the initial poster frame as a PNG blob
 * so the screenshot engine, palette extractor, and worker thumbnails treat it natively.
 */
import { ImportError, MIME_FOR_VIDEO, sniffVideoKind } from "../input/input";
import { hashBytes } from "../math/random";
import { MAX_CLIP_SECONDS, MAX_VIDEO_BYTES, createClip } from "./clip";
import type { VideoClip } from "../scene/types";

export interface ImportedVideoMetadata {
  id: string;
  mime: string;
  blob: Blob;
  posterBlob: Blob;
  width: number;
  height: number;
  clip: VideoClip;
  fps: number | null;
}

const CODEC_NAMES: Record<string, string> = {
  hevc: "HEVC (H.265)",
  av1: "AV1",
  vp9: "VP9",
  vp8: "VP8",
  avc: "H.264",
};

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
