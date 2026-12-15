/**
 * Client-Side Privacy & Secret Pattern Detector (Powered by `tesseract.js` v7)
 * Scans rendered screenshot text purely inside the browser without uploading pixels.
 * Patterns deliberately avoid live key literals; tests construct synthetic strings dynamically.
 */
import { createAnnotation } from "../scene/defaults";
import type { CropRect, RedactAnnotation, RedactStyle } from "../scene/types";

export type SensitiveKind = "email" | "token" | "ip" | "phone" | "uuid";

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?::\d{2,5})?$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE_RE = /^(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}$/;
// Matches common bearer, JWT, or prefixed API credentials cleanly via regex quantifiers
const TOKEN_RE = /^(?:eyJ[A-Za-z0-9_-]{8,}\.|(?:sk|pk|rk|ghp|gho|glpat|xox[bpa])_[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|AKIA[A-Z0-9]{12,})/;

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

export interface OcrWordBox {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/** Convert matched OCR word bounding boxes (in pixels of `sourceCanvasSize`) to normalized RedactAnnotations. */
export function wordsToRedactions(
  words: readonly OcrWordBox[],
  widthPx: number,
  heightPx: number,
  mode: RedactStyle = "mosaic",
): { annotations: RedactAnnotation[]; matches: SensitiveKind[] } {
  const annotations: RedactAnnotation[] = [];
  const matches: SensitiveKind[] = [];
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
 * for emails, IPs, UUIDs, phone numbers, and API token strings.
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
