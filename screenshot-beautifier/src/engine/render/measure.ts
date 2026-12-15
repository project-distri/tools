/**
 * Deterministic Canvas Text Measurement & Greedy Word Wrapper
 * Ported from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import { type Ctx2D, type RenderEnvironment, defaultEnvironment, get2d } from "./env";

let env: RenderEnvironment | null = null;
let ctx: Ctx2D | null = null;
let failed = false;
const memo = new Map<string, number>();
const MAX_MEMO = 20_000;
let generation = 0;

export function measureGeneration(): number {
  return generation;
}

export function setMeasureEnvironment(e: RenderEnvironment | null): void {
  env = e;
  ctx = null;
  failed = false;
  memo.clear();
  generation++;
}

export function clearTextMeasureCache(): void {
  memo.clear();
  generation++;
}

function context(): Ctx2D | null {
  if (ctx || failed) return ctx;
  try {
    ctx = get2d((env ?? defaultEnvironment()).createCanvas(4, 4));
  } catch {
    failed = true;
  }
  return ctx;
}

export function measureText(font: string, text: string): number {
  if (!text) return 0;
  const key = `${font}\u0000${text}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const c = context();
  let w: number;
  if (c) {
    c.font = font;
    w = c.measureText(text).width;
  } else {
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
    w = Array.from(text).length * size * 0.6;
  }
  if (memo.size > MAX_MEMO) memo.clear();
  memo.set(key, w);
  return w;
}

const SOFT_BREAK = /[/\-_.?&=#:,]/;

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
    if (end < chars.length && soft >= start && soft - start >= (end - start) / 2) end = soft + 1;
    if (end === start) end = start + 1;
    out.push(prefix + chars.slice(start, end).join(""));
    start = end;
    first = false;
  }
  return out;
}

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
