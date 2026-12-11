/**
 * @module ocr.worker
 * Client-side Secret & PII Detector + Lazy OCR Scanner (`tesseract.js` v7).
 *
 * Architectural Role:
 * - Keeps all secret scanning 100% local in the browser — screenshots are never uploaded.
 * - Exposes synchronous pattern matchers (`matchSensitiveText`, `scanOcrWordsForSecrets`)
 *   reused across BOTH:
 *   1. Instant code-block token scanning (where character coordinates are already known)
 *   2. Full OCR bitmap scanning (`runLocalOcrScan`) for pasted product screenshots.
 * - Emits normalized `0..1` bounding rectangles that map directly onto redaction blur/pixelate/bar
 *   layers (`types/studio.ts`) regardless of canvas zoom or export scale.
 */

/** Classification tags for detected API keys, credentials, emails, IPs, and card numbers. */
export type SecretCategory =
  | 'aws'
  | 'stripe'
  | 'openai'
  | 'anthropic'
  | 'github'
  | 'slack'
  | 'npm'
  | 'twilio'
  | 'sendgrid'
  | 'email'
  | 'card'
  | 'ip';

/** A detected sensitive string along with its normalized `0..1` coordinate region on the source bitmap. */
export interface DetectedSecretMatch {
  category: SecretCategory;
  text: string;
  normalizedRect: { x: number; y: number; w: number; h: number };
}

/** Word-level OCR bounding box extracted from Tesseract's layout hierarchy (source pixel units). */
export interface OcrWordBox {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Validates candidate 13–19 digit sequences using the ISO/IEC 7812 Luhn mod-10 checksum.
 * Prevents ordinary timestamps, phone numbers, or order IDs from being misflagged as credit cards.
 */
export function luhnCheck(rawDigits: string): boolean {
  const digits = rawDigits.replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits[i]!, 10);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

/**
 * Ordered list of high-signal secret signatures + false-positive guards.
 * Each global (`/g`) regex must reset `lastIndex = 0` before `.exec()` in `matchSensitiveText`.
 */
const REGEX_PATTERNS: Array<{
  category: SecretCategory;
  regex: RegExp;
  guard?: (match: string, contextText: string) => boolean;
}> = [
  {
    // Ignore AWS documentation placeholder keys (`AKIA...EXAMPLE`)
    category: 'aws',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    guard: (m) => !m.includes('EXAMPLE'),
  },
  {
    category: 'stripe',
    regex: /sk_(?:live|test)_[A-Za-z0-9]{12,}/g,
  },
  {
    category: 'anthropic',
    regex: /sk-ant-api03-[\w-]{20,}/g,
  },
  {
    category: 'openai',
    regex: /sk-proj-[A-Za-z0-9_-]{24,}/g,
  },
  {
    // Legacy OpenAI keys require nearby key/token context to reduce false positives on hashes
    category: 'openai',
    regex: /\bsk-[A-Za-z0-9]{32,}\b/g,
    guard: (_m, ctx) => /openai|api|key|token|secret/i.test(ctx),
  },
  {
    category: 'github',
    regex: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  },
  {
    category: 'slack',
    regex: /\bxox[bps]-[A-Za-z0-9-]{12,}\b/g,
  },
  {
    category: 'npm',
    regex: /\bnpm_[A-Za-z0-9]{30,}\b/g,
  },
  {
    category: 'twilio',
    regex: /\bSK[0-9a-fA-F]{32}\b/g,
  },
  {
    category: 'sendgrid',
    regex: /SG\.[A-Za-z0-9_-]{20,}/g,
  },
  {
    category: 'email',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    // Skip local loopback / wildcard bind addresses common in dev screenshots
    category: 'ip',
    regex: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|1?\d\d?)\b/g,
    guard: (m) => m !== '127.0.0.1' && m !== '0.0.0.0',
  },
  {
    category: 'card',
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
    guard: (m) => luhnCheck(m),
  },
];

/**
 * Tests a candidate string against all credential/PII signatures and contextual guards.
 *
 * @param text - Token or line text to classify.
 * @param fullContext - Surrounding document text used by disambiguation guards.
 * @returns Matching `SecretCategory`, or `null` when safe.
 */
export function matchSensitiveText(text: string, fullContext = text): SecretCategory | null {
  for (const rule of REGEX_PATTERNS) {
    // Always reset stateful `/g` cursor before running across independent tokens.
    rule.regex.lastIndex = 0;
    const match = rule.regex.exec(text);
    if (match) {
      if (!rule.guard || rule.guard(match[0], fullContext)) {
        return rule.category;
      }
    }
  }
  return null;
}

/**
 * Finds all secret/PII matches inside plain code or extracted OCR word tokens + lines,
 * adding slight padding around glyphs so redaction covers anti-aliased edges cleanly.
 */
export function scanOcrWordsForSecrets(
  words: OcrWordBox[],
  imgWidth: number,
  imgHeight: number
): DetectedSecretMatch[] {
  const results: DetectedSecretMatch[] = [];
  const fullContext = words.map((w) => w.text).join(' ');

  for (const word of words) {
    const cat = matchSensitiveText(word.text, fullContext);
    if (cat) {
      // Expand word boxes by 4x3 source px to prevent hairline character leaks after blur.
      const padX = 4;
      const padY = 3;
      const x0 = Math.max(0, word.bbox.x0 - padX);
      const y0 = Math.max(0, word.bbox.y0 - padY);
      const x1 = Math.min(imgWidth, word.bbox.x1 + padX);
      const y1 = Math.min(imgHeight, word.bbox.y1 + padY);
      results.push({
        category: cat,
        text: word.text,
        normalizedRect: {
          x: x0 / Math.max(1, imgWidth),
          y: y0 / Math.max(1, imgHeight),
          w: Math.max(0.02, (x1 - x0) / Math.max(1, imgWidth)),
          h: Math.max(0.02, (y1 - y0) / Math.max(1, imgHeight)),
        },
      });
    }
  }

  return results;
}

/**
 * Lazy-loads `tesseract.js` on demand, requests `{ blocks: true }`, and traverses
 * `blocks -> paragraphs -> lines -> words` per v6/v7 API (where `data.words` is omitted by default).
 *
 * Scans both individual words AND reconstructed full lines so spaced credit card numbers
 * split across OCR word boxes cannot slip past detection. Ensures worker termination in `finally`.
 */
export async function runLocalOcrScan(
  imageBlob: Blob,
  imgWidth: number,
  imgHeight: number
): Promise<{ fullText: string; secrets: DetectedSecretMatch[] }> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    // Passing `{ blocks: true }` is mandatory in Tesseract.js v6/v7 to receive word bboxes.
    const ret = await worker.recognize(imageBlob, {}, { blocks: true });
    const data = ret.data as {
      text?: string;
      blocks?: Array<{
        paragraphs?: Array<{
          lines?: Array<{
            text?: string;
            words?: Array<{ text?: string; bbox?: { x0: number; y0: number; x1: number; y1: number } }>;
          }>;
        }>;
      }> | null;
    };

    const words: OcrWordBox[] = [];
    const lineGroups: Array<{ text: string; lineWords: OcrWordBox[] }> = [];

    for (const block of data.blocks ?? []) {
      for (const para of block.paragraphs ?? []) {
        for (const line of para.lines ?? []) {
          const lw: OcrWordBox[] = [];
          for (const w of line.words ?? []) {
            if (w.text && w.bbox) {
              const box = { text: w.text, bbox: w.bbox };
              words.push(box);
              lw.push(box);
            }
          }
          if (line.text && lw.length > 0) {
            lineGroups.push({ text: line.text, lineWords: lw });
          }
        }
      }
    }

    const secrets = scanOcrWordsForSecrets(words, imgWidth, imgHeight);

    // Also scan joined line text so split tokens or space-grouped credit cards (4x4 digits)
    // merge into one line-spanning redaction region when word-level matching missed them.
    for (const lg of lineGroups) {
      const lineCat = matchSensitiveText(lg.text, data.text ?? lg.text);
      if (lineCat && lg.lineWords.length > 0) {
        const alreadyCovered = secrets.some((s) => lg.text.includes(s.text));
        if (!alreadyCovered) {
          const x0 = Math.min(...lg.lineWords.map((w) => w.bbox.x0));
          const y0 = Math.min(...lg.lineWords.map((w) => w.bbox.y0));
          const x1 = Math.max(...lg.lineWords.map((w) => w.bbox.x1));
          const y1 = Math.max(...lg.lineWords.map((w) => w.bbox.y1));
          secrets.push({
            category: lineCat,
            text: lg.text.trim(),
            normalizedRect: {
              x: Math.max(0, x0) / Math.max(1, imgWidth),
              y: Math.max(0, y0) / Math.max(1, imgHeight),
              w: Math.max(0.03, (x1 - x0) / Math.max(1, imgWidth)),
              h: Math.max(0.025, (y1 - y0) / Math.max(1, imgHeight)),
            },
          });
        }
      }
    }

    return { fullText: (data.text ?? '').trim(), secrets };
  } finally {
    // Always terminate Tesseract's WASM worker threads to release MBs of heap memory.
    await worker.terminate();
  }
}
