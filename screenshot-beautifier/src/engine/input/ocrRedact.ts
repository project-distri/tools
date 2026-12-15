/**
 * @fileoverview Client-Side Privacy & Secret Pattern Scanner for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Scans the active cropped region of an imported screenshot purely in the browser via lazy-loaded
 *   `tesseract.js` v7 OCR, outputting normalized content-anchored {@link RedactAnnotation} entries.
 *   Those annotations are later baked destructively into raster content pixels by
 *   `applyRedactionToContext` in `src/engine/render/content.ts` before card clipping or 3D tilt.
 *
 * Privacy & performance invariants:
 * - Zero network upload of user screenshot pixels—OCR executes locally in a WebAssembly worker.
 * - Patterns avoid live credential literals in source code; unit tests construct synthetic tokens dynamically.
 * - OCR rasterization caps the longest crop side at `1800px` for speed, then maps bounding boxes
 *   back to normalized `[0..1]` content coordinates so redactions scale accurately onto full-res exports.
 * - The `tesseract.js` worker is always terminated inside `try/finally` to prevent background memory leaks.
 *
 * Primary exports:
 * - {@link SensitiveKind}, {@link OcrWordBox}
 * - {@link classifySensitiveText}, {@link wordsToRedactions}, {@link scanScreenshotSecrets}
 */
import { createAnnotation } from "../scene/defaults";
import type { CropRect, RedactAnnotation, RedactStyle } from "../scene/types";

/** Categories of potentially sensitive PII/secret strings flagged by OCR scanning. */
export type SensitiveKind = "email" | "token" | "ip" | "phone" | "uuid";

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?::\d{2,5})?$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE_RE = /^(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}$/;
// Matches common bearer, JWT, or prefixed API credentials cleanly via regex quantifiers
const TOKEN_RE = /^(?:eyJ[A-Za-z0-9_-]{8,}\.|(?:sk|pk|rk|ghp|gho|glpat|xox[bpa])_[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|AKIA[A-Z0-9]{12,})/;

/**
 * Strip surrounding punctuation/delimiters from an OCR token and classify it against sensitive patterns.
 *
 * @param rawWord Raw OCR word string.
 * @returns Matched {@link SensitiveKind}, or `null` when benign or shorter than 6 characters.
 */
export function classifySensitiveText(rawWord: string): SensitiveKind | null {
  const clean = rawWord.trim().replace(/^["'`(<[{]+|["'`),.>\]}]+$/g, "");
  if (clean.length < 6) return null;
  if (EMAIL_RE.test(clean)) return "email";
  if (UUID_RE.test(clean)) return "uuid";
  if (IPV4_RE.test(clean)) return "ip";
  if (TOKEN_RE.test(clean)) return "token";
  if (PHONE_RE.test(clean)) return "phone";
  return null;
}

/** Recognized OCR word text with its pixel bounding box relative to the scanned raster. */
export interface OcrWordBox {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Convert matched OCR word bounding boxes (in pixels of the scanned canvas) into normalized
 * `[0..1]` content-anchored {@link RedactAnnotation} regions with small safety margins.
 *
 * @param words Extracted OCR word boxes.
 * @param widthPx Pixel width of the raster passed to OCR.
 * @param heightPx Pixel height of the raster passed to OCR.
 * @param mode Redaction rendering style applied to generated annotations (defaults to `"mosaic"`).
 * @returns Matched {@link RedactAnnotation} array paired with parallel {@link SensitiveKind} labels.
 */
export function wordsToRedactions(
  words: readonly OcrWordBox[],
  widthPx: number,
  heightPx: number,
  mode: RedactStyle = "mosaic",
): { annotations: RedactAnnotation[]; matches: SensitiveKind[] } {
  const annotations: RedactAnnotation[] = [];
  const matches: SensitiveKind[] = [];
  // Expand bounds slightly so OCR glyph ascenders/descenders and edge antialiasing are fully covered.
  const padX = 0.008;
  const padY = 0.006;

  for (const w of words) {
    const kind = classifySensitiveText(w.text);
    if (!kind) continue;
    const x = Math.max(0, w.bbox.x0 / Math.max(1, widthPx) - padX);
    const y = Math.max(0, w.bbox.y0 / Math.max(1, heightPx) - padY);
    const x1 = Math.min(1, w.bbox.x1 / Math.max(1, widthPx) + padX);
    const y1 = Math.min(1, w.bbox.y1 / Math.max(1, heightPx) + padY);
    const id = `redact_ocr_${Date.now().toString(36)}_${annotations.length}`;
    const base = createAnnotation("redact", id);
    annotations.push({
      ...base,
      x,
      y,
      w: Math.max(0.02, x1 - x),
      h: Math.max(0.02, y1 - y),
      mode,
    });
    matches.push(kind);
  }
  return { annotations, matches };
}

/**
 * Lazy-load `tesseract.js` in the browser and scan the active cropped screenshot
 * for emails, IPv4 addresses, UUIDs, phone numbers, and API token strings.
 *
 * @param source Decoded image/canvas source element.
 * @param naturalW Natural pixel width of `source`.
 * @param naturalH Natural pixel height of `source`.
 * @param crop Active normalized `[0..1]` crop rectangle (defaults to full frame).
 * @param mode Redaction style assigned to detected regions (defaults to `"mosaic"`).
 * @returns Generated {@link RedactAnnotation} entries and their corresponding {@link SensitiveKind} categories.
 */
export async function scanScreenshotSecrets(
  source: CanvasImageSource,
  naturalW: number,
  naturalH: number,
  crop: CropRect = { x: 0, y: 0, width: 1, height: 1 },
  mode: RedactStyle = "mosaic",
): Promise<{ annotations: RedactAnnotation[]; matches: SensitiveKind[] }> {
  const cw = Math.max(1, Math.round(crop.width * naturalW));
  const ch = Math.max(1, Math.round(crop.height * naturalH));
  // Cap OCR raster long edge at 1800px to keep WASM latency fast without hurting text legibility.
  const maxDim = 1800;
  const scale = Math.min(1, maxDim / Math.max(cw, ch));
  const w = Math.max(1, Math.round(cw * scale));
  const h = Math.max(1, Math.round(ch * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { annotations: [], matches: [] };
  ctx.drawImage(
    source,
    crop.x * naturalW,
    crop.y * naturalH,
    cw,
    ch,
    0,
    0,
    w,
    h,
  );

  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const result = await worker.recognize(canvas, {}, { blocks: true });
    const extracted: OcrWordBox[] = [];
    const blocks = result.data.blocks ?? [];
    for (const b of blocks) {
      for (const p of b.paragraphs ?? []) {
        for (const line of p.lines ?? []) {
          for (const word of line.words ?? []) {
            extracted.push({ text: word.text, bbox: word.bbox });
          }
        }
      }
    }
    return wordsToRedactions(extracted, w, h, mode);
  } finally {
    await worker.terminate();
  }
}
