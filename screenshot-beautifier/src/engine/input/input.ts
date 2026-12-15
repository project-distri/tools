/**
 * Magic-byte ingestion & container sniffing for screenshots and recordings.
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */

export type ImageKind = "png" | "jpeg" | "webp" | "gif" | "heic" | "avif" | "bmp" | "unknown";

export const ACCEPTED_KINDS: readonly ImageKind[] = ["png", "jpeg", "webp"];
export const ACCEPTED_MIME = ["image/png", "image/jpeg", "image/webp"] as const;
export const ACCEPTED_VIDEO_MIME = ["video/mp4", "video/quicktime", "video/webm"] as const;
export const ACCEPT_IMAGES = ACCEPTED_MIME.join(",");
export const ACCEPT_ATTRIBUTE = [
  ...ACCEPTED_MIME,
  ...ACCEPTED_VIDEO_MIME,
  ".mov",
  ".mp4",
  ".webm",
].join(",");

export type ImportErrorCode =
  | "unsupported-format"
  | "heic"
  | "too-large"
  | "too-long"
  | "decode-failed"
  | "video-codec"
  | "empty";

export class ImportError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ImportError";
  }
}

export function sniffImageKind(bytes: Uint8Array): ImageKind {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  )
    return "webp";
  if (b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38)
    return "gif";
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return "bmp";
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!);
    if (brand === "avif" || brand === "avis") return "avif";
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand))
      return "heic";
  }
  return "unknown";
}

export type VideoKind = "mp4" | "mov" | "webm";

export const MIME_FOR_VIDEO: Record<VideoKind, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

export function looksLikeVideo(file: { type?: string; name?: string }): boolean {
  const mime = (file.type ?? "").toLowerCase();
  if (mime.startsWith("video/")) return true;
  return /\.(mp4|mov|m4v|webm)$/i.test(file.name ?? "");
}

const BMFF_BOXES = ["ftyp", "moov", "mdat", "wide", "free", "skip"];

export function sniffVideoKind(bytes: Uint8Array): VideoKind | null {
  const b = bytes;
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)
    return "webm";
  if (b.length < 12) return null;
  const box = String.fromCharCode(b[4]!, b[5]!, b[6]!, b[7]!);
  if (!BMFF_BOXES.includes(box)) return null;
  if (box !== "ftyp") return "mov";
  const kind = sniffImageKind(b);
  if (kind === "heic" || kind === "avif") return null;
  const brand = String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!);
  return brand === "qt  " ? "mov" : "mp4";
}

const MIME_BY_KIND: Record<"png" | "jpeg" | "webp", string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** Validate image bytes and return normalized MIME type, or throw structured ImportError. */
export function validateImageBytes(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    throw new ImportError("empty", "This file is empty.");
  }
  const kind = sniffImageKind(bytes);
  if (kind === "heic") {
    throw new ImportError(
      "heic",
      "HEIC/HEIF photos are not supported directly in browsers — convert to PNG or JPEG first.",
    );
  }
  if (kind === "png" || kind === "jpeg" || kind === "webp") {
    return MIME_BY_KIND[kind];
  }
  throw new ImportError(
    "unsupported-format",
    "Unsupported image format. Drop a PNG, JPEG, or WebP screenshot.",
  );
}
