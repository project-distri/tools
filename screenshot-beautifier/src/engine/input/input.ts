/**
 * @fileoverview Magic-Byte Media Sniffing and Validation for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Entry validation gate executed on dropped, pasted, or file-picked buffers prior to decoding
 *   images (`decodeImageFile`) or screen recordings (`src/engine/video/import.ts`).
 *
 * Invariants:
 * - {@link sniffImageKind} and {@link sniffVideoKind} inspect binary header signatures rather than trusting
 *   filenames or browser-reported MIME strings, protecting against misnamed files and ISO BMFF ambiguity.
 * - ISO Base Media File Format containers (`ftyp` box) are explicitly disambiguated: HEIC/HEIF (`heic`,
 *   `mif1`, ...) and AVIF (`avif`, `avis`) map to image kinds rather than MP4/MOV video streams.
 *
 * Primary exports:
 * - Image constants & helpers: {@link ImageKind}, {@link ACCEPTED_KINDS}, {@link ACCEPTED_MIME},
 *   {@link ACCEPT_IMAGES}, {@link ACCEPT_ATTRIBUTE}, {@link sniffImageKind}, {@link validateImageBytes}
 * - Video constants & helpers: {@link VideoKind}, {@link ACCEPTED_VIDEO_MIME}, {@link MIME_FOR_VIDEO},
 *   {@link looksLikeVideo}, {@link sniffVideoKind}
 * - Errors: {@link ImportErrorCode}, {@link ImportError}
 */

/** Detected raster container format from magic-byte header inspection. */
export type ImageKind = "png" | "jpeg" | "webp" | "gif" | "heic" | "avif" | "bmp" | "unknown";

/** Image formats accepted directly into the canvas asset decoder. */
export const ACCEPTED_KINDS: readonly ImageKind[] = ["png", "jpeg", "webp"];
/** Accepted image MIME types matching {@link ACCEPTED_KINDS}. */
export const ACCEPTED_MIME = ["image/png", "image/jpeg", "image/webp"] as const;
/** Accepted screen-recording video MIME types. */
export const ACCEPTED_VIDEO_MIME = ["video/mp4", "video/quicktime", "video/webm"] as const;
/** Comma-separated `accept` attribute value for image-only file inputs. */
export const ACCEPT_IMAGES = ACCEPTED_MIME.join(",");
/** Comma-separated `accept` attribute value covering both screenshots and screen recordings. */
export const ACCEPT_ATTRIBUTE = [
  ...ACCEPTED_MIME,
  ...ACCEPTED_VIDEO_MIME,
  ".mov",
  ".mp4",
  ".webm",
].join(",");

/** Structured failure reason codes emitted during file ingestion and decoding. */
export type ImportErrorCode =
  | "unsupported-format"
  | "heic"
  | "too-large"
  | "too-long"
  | "decode-failed"
  | "video-codec"
  | "empty";

/** User-facing ingestion error carrying a machine-readable {@link ImportErrorCode}. */
export class ImportError extends Error {
  /**
   * @param code Machine-readable failure classification.
   * @param message Actionable message surfaced in the editor toast/alert UI.
   */
  constructor(
    readonly code: ImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ImportError";
  }
}

/**
 * Inspect leading file bytes to classify common raster image and ISO BMFF still formats.
 *
 * @param bytes File header bytes (at least 12 bytes recommended for WebP/HEIC/AVIF).
 * @returns Detected {@link ImageKind} or `"unknown"`.
 */
export function sniffImageKind(bytes: Uint8Array): ImageKind {
  const b = bytes;
  // PNG signature: 89 50 4E 47
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return "png";
  // JPEG SOI marker: FF D8 FF
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  // RIFF....WEBP container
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
  // GIF87a / GIF89a ("GIF8")
  if (b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38)
    return "gif";
  // Windows Bitmap ("BM")
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return "bmp";
  // ISO BMFF `ftyp` box at offset 4..7 with major brand at 8..11
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!);
    if (brand === "avif" || brand === "avis") return "avif";
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand))
      return "heic";
  }
  return "unknown";
}

/** Supported screen-recording container formats. */
export type VideoKind = "mp4" | "mov" | "webm";

/** Canonical MIME type lookup keyed by {@link VideoKind}. */
export const MIME_FOR_VIDEO: Record<VideoKind, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

/**
 * Quick heuristic checking whether a `File`-like descriptor appears to be a video by MIME or extension
 * before reading header bytes asynchronously.
 *
 * @param file File metadata carrying optional `type` and `name`.
 * @returns `true` if `file` likely represents a video recording.
 */
export function looksLikeVideo(file: { type?: string; name?: string }): boolean {
  const mime = (file.type ?? "").toLowerCase();
  if (mime.startsWith("video/")) return true;
  return /\.(mp4|mov|m4v|webm)$/i.test(file.name ?? "");
}

const BMFF_BOXES = ["ftyp", "moov", "mdat", "wide", "free", "skip"];

/**
 * Inspect leading file bytes to identify WebM (EBML) or MP4/MOV (ISO BMFF) video containers.
 * Rejects HEIC and AVIF `ftyp` brands so still images are never routed to the video importer.
 *
 * @param bytes File header bytes (first 12+ bytes).
 * @returns Detected {@link VideoKind}, or `null` if bytes do not match a supported video container.
 */
export function sniffVideoKind(bytes: Uint8Array): VideoKind | null {
  const b = bytes;
  // EBML header ID (0x1A 45 DF A3) identifies Matroska/WebM streams.
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)
    return "webm";
  if (b.length < 12) return null;
  const box = String.fromCharCode(b[4]!, b[5]!, b[6]!, b[7]!);
  if (!BMFF_BOXES.includes(box)) return null;
  // Non-ftyp leading QuickTime boxes (moov/mdat/wide/free) occur in legacy .mov recordings.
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

/**
 * Validate screenshot image bytes via magic-byte sniffing and return the normalized MIME type,
 * throwing a structured {@link ImportError} on empty, HEIC/HEIF, or unsupported payloads.
 *
 * @param bytes Raw uploaded or pasted byte array.
 * @returns Normalized MIME string (`"image/png"`, `"image/jpeg"`, or `"image/webp"`).
 * @throws {@link ImportError} When the file is empty, HEIC, or an unsupported format.
 */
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
