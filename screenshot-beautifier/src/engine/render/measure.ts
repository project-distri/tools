/**
 * @fileoverview Deterministic Canvas Text Measurement & Greedy Word Wrapper
 *
 * Provides fast, bounded-memory string width measurement and multi-line wrapping
 * shared between the pure layout engine (`caption.ts`, `code/render.ts`, `post/render.ts`)
 * and the Canvas 2D renderer in DistriDash Screenshot Beautifier.
 *
 * Caching & Invalidation Strategy:
 * - Maintains a lazily initialized scratch 4x4 2D canvas context so measurement works
 *   without requiring a live render pass context.
 * - Falls back cleanly to a `0.6 * fontSize` per-code-point estimate in headless Node
 *   environments without a Canvas 2D polyfill.
 * - Tracks a monotonic `generation` counter incremented whenever fonts finish loading
 *   (`clearTextMeasureCache`) or the active `RenderEnvironment` swaps (`setMeasureEnvironment`),
 *   allowing upstream layout caches to detect stale measurements.
 */
import { type Ctx2D, type RenderEnvironment, defaultEnvironment, get2d } from "./env";

let env: RenderEnvironment | null = null;
let ctx: Ctx2D | null = null;
let failed = false;
const memo = new Map<string, number>();
/** Hard cap on cached `(font, text) -> width` entries before full cache reset. */
const MAX_MEMO = 20_000;
let generation = 0;

/**
 * Returns the monotonic invalidation generation counter for text measurement.
 * Upstream layout consumers can compare this value to detect webfont load changes.
 *
 * @returns Current measurement cache generation integer.
 */
export function measureGeneration(): number {
  return generation;
}

/**
 * Overrides the {@link RenderEnvironment} used to create the scratch measurement canvas,
 * clearing cached widths and bumping {@link measureGeneration}.
 *
 * @param e - Custom environment or `null` to restore `defaultEnvironment()`.
 */
export function setMeasureEnvironment(e: RenderEnvironment | null): void {
  env = e;
  ctx = null;
  failed = false;
  memo.clear();
  generation++;
}

/**
 * Clears all memoized string widths and increments {@link measureGeneration}.
 * Typically called after `document.fonts.ready` resolves so newly loaded webfonts
 * replace fallback metrics.
 */
export function clearTextMeasureCache(): void {
  memo.clear();
  generation++;
}

/** Lazily acquires and caches a minimal 4x4 scratch 2D context, marking `failed` if unavailable. */
function context(): Ctx2D | null {
  if (ctx || failed) return ctx;
  try {
    ctx = get2d((env ?? defaultEnvironment()).createCanvas(4, 4));
  } catch {
    failed = true;
  }
  return ctx;
}

/**
 * Measures the horizontal advance width of `text` rendered with CSS `font` string,
 * using a bounded memoization map (`MAX_MEMO = 20_000`).
 *
 * @param font - Complete CSS `ctx.font` string (e.g. `'600 24px "SF Pro Display", sans-serif'`).
 * @param text - Single-line text string to measure.
 * @returns Width in CSS/Canvas units (`0` for empty string).
 */
export function measureText(font: string, text: string): number {
  if (!text) return 0;
  // Separate font and text with NUL so font strings cannot collide with text content.
  const key = `${font}\u0000${text}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const c = context();
  let w: number;
  if (c) {
    c.font = font;
    w = c.measureText(text).width;
  } else {
    // Deterministic headless fallback (~0.6em average glyph advance) when no 2D context exists.
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
    w = Array.from(text).length * size * 0.6;
  }
  if (memo.size > MAX_MEMO) memo.clear();
  memo.set(key, w);
  return w;
}

/** Characters treated as preferred soft break points inside overlong unspaced tokens (URLs, paths). */
const SOFT_BREAK = /[/\-_.?&=#:,]/;

/**
 * Splits a single token that exceeds `maxWidth` at Unicode code-point boundaries,
 * preferring nearby `SOFT_BREAK` punctuation if it appears in the second half of the fit.
 */
function breakToken(font: string, token: string, maxWidth: number, lead = ""): string[] {
  const chars = Array.from(token);
  const out: string[] = [];
  let start = 0;
  let first = true;
  while (start < chars.length) {
    const prefix = first ? lead : "";
    let end = start;
    let soft = -1;
    while (end < chars.length) {
      const piece = prefix + chars.slice(start, end + 1).join("");
      if (measureText(font, piece) > maxWidth && end > start) break;
      if (SOFT_BREAK.test(chars[end]!)) soft = end;
      end++;
    }
    // Prefer breaking right after punctuation only if it avoids wasting >50% of the line.
    if (end < chars.length && soft >= start && soft - start >= (end - start) / 2) end = soft + 1;
    if (end === start) end = start + 1;
    out.push(prefix + chars.slice(start, end).join(""));
    start = end;
    first = false;
  }
  return out;
}

/**
 * Greedily wraps multi-paragraph `text` to fit within `maxWidth` under CSS `font`.
 * Preserves explicit `\n` line breaks (emitting `""` for empty paragraphs), trims
 * trailing spaces per line, and breaks long URL/identifier tokens safely.
 *
 * @param font - Complete CSS `ctx.font` string used for width measurement.
 * @param text - Input text possibly containing `\n` paragraph separators.
 * @param maxWidth - Maximum line width in the same coordinate units as `font`.
 * @returns Array of wrapped line strings ready for vertical layout and `ctx.fillText`.
 */
export function wrapText(font: string, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  const fits = (s: string) => measureText(font, s.trimEnd()) <= maxWidth;
  for (const para of text.split("\n")) {
    if (!para) {
      out.push("");
      continue;
    }
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let line = "";
    for (const word of words) {
      if (/^\s+$/.test(word)) {
        if (line) line += word;
        continue;
      }
      if (fits(line + word)) {
        line += word;
        continue;
      }
      if (line.trim() && fits(word)) {
        out.push(line.trimEnd());
        line = word;
        continue;
      }
      const lead = line.trim() ? line : "";
      const pieces = breakToken(font, word, maxWidth, lead);
      // If even the first broken fragment overflows with `lead`, flush `line` first and re-wrap `word` standalone.
      if (lead && measureText(font, pieces[0]!) > maxWidth) {
        out.push(line.trimEnd());
        pieces.splice(0, pieces.length, ...breakToken(font, word, maxWidth));
      }
      for (let i = 0; i < pieces.length - 1; i++) out.push(pieces[i]!.trimEnd());
      line = pieces[pieces.length - 1]!;
    }
    out.push(line.trimEnd());
  }
  return out;
}
