/**
 * Code Window Canvas Renderer & Vector Layout Metrics
 * Ported from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Renders crisp syntax-highlighted code windows inside the canonical Card/Tilt/Shadow pass.
 */
import type { CodeContent } from "../scene/types";
import { type Ctx2D } from "../render/env";
import { type ContentDrawContext, registerContentRenderer } from "../render/content";
import { measureText } from "../render/measure";
import { resolveLanguage } from "./languages";
import { categoryColor, getCodeTheme } from "./themes";

export const CODE_FONT_STACK =
  '"JetBrains Mono", "SF Mono", "Fira Code", Menlo, Consolas, ui-monospace, monospace';
const TITLE_FONT_STACK = '"Inter", -apple-system, BlinkMacSystemFont, system-ui, sans-serif';

export interface CodeLayoutMetrics {
  width: number;
  height: number;
  padding: number;
  fontSize: number;
  lineHeight: number;
  charWidth: number;
  titleBarHeight: number;
  gutterWidth: number;
  codeX: number;
  codeY: number;
  lines: [string, number][][];
}

export function codeTokensCacheKey(c: CodeContent): string {
  return `${resolveLanguage(c.language, c.code)}\u0000${c.code}`;
}

/** Return valid tokens when fresh for current code + language, otherwise plain fallback lines. */
export function codeLines(c: CodeContent): [string, number][][] {
  if (c.tokens && c.tokens.key === codeTokensCacheKey(c) && c.tokens.lines.length > 0) {
    return c.tokens.lines;
  }
  const raw = (c.code ?? "").split("\n");
  return raw.map((line) => [[line, 0]]);
}

export function codeLayout(c: CodeContent): CodeLayoutMetrics {
  const fontSize = Math.max(11, Math.min(28, c.fontSize || 15));
  const padding = Math.max(12, Math.min(64, c.padding || 28));
  const lineHeight = Math.round(fontSize * 1.56);
  const monoFont = `400 ${fontSize}px ${CODE_FONT_STACK}`;
  const measuredTen = measureText(monoFont, "MMMMMMMMMM");
  const charWidth = measuredTen > 0 ? measuredTen / 10 : fontSize * 0.6;

  const lines = codeLines(c);
  const longestChars = Math.max(
    24,
    ...lines.map((line) => line.reduce((sum, [seg]) => sum + Array.from(seg).length, 0)),
  );

  const chrome = c.chrome ?? "mac";
  const titleBarHeight =
    chrome === "mac" ? 44 : chrome === "minimal" && c.title.trim() ? 38 : 0;
  const digits = String(Math.max(1, lines.length)).length;
  const gutterWidth = c.lineNumbers ? Math.ceil(digits * charWidth + fontSize * 1.15) : 0;

  const naturalWidth = Math.ceil(gutterWidth + longestChars * charWidth + padding * 2 + 12);
  const width =
    c.width && c.width >= 320
      ? Math.min(1400, c.width)
      : Math.max(420, Math.min(1120, naturalWidth));
  const height = titleBarHeight + padding * 2 + lines.length * lineHeight;

  return {
    width,
    height,
    padding,
    fontSize,
    lineHeight,
    charWidth,
    titleBarHeight,
    gutterWidth,
    codeX: padding + gutterWidth,
    codeY: titleBarHeight + padding,
    lines,
  };
}

export function drawCode(ctx: Ctx2D, c: CodeContent, dc: ContentDrawContext): void {
  const lay = codeLayout(c);
  const theme = getCodeTheme(c.theme);
  const sx = dc.rect.width / lay.width;
  const sy = dc.rect.height / lay.height;
  const highlightSet = new Set(c.highlight ?? []);

  ctx.save();
  ctx.translate(dc.rect.x, dc.rect.y);
  ctx.scale(sx, sy);

  // 1. Editor surface
  ctx.fillStyle = theme.surface;
  ctx.fillRect(0, 0, lay.width, lay.height);

  // 2. Title bar & traffic lights
  if (lay.titleBarHeight > 0) {
    ctx.fillStyle = theme.bar;
    ctx.fillRect(0, 0, lay.width, lay.titleBarHeight);
    ctx.fillStyle = theme.barBorder;
    ctx.fillRect(0, lay.titleBarHeight - 1, lay.width, 1);

    const midY = lay.titleBarHeight / 2;
    if ((c.chrome ?? "mac") === "mac") {
      const dots = ["#ff5f57", "#febc2e", "#28c840"];
      const startX = lay.padding;
      for (let i = 0; i < dots.length; i++) {
        ctx.beginPath();
        ctx.arc(startX + i * 20, midY, 6, 0, Math.PI * 2);
        ctx.fillStyle = dots[i]!;
        ctx.fill();
      }
    }

    if (c.title.trim()) {
      ctx.font = `500 13px ${TITLE_FONT_STACK}`;
      ctx.fillStyle = theme.title;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.title.trim(), lay.width / 2, midY + 0.5);
    }
  }

  // 3. Highlighted line bands & tokens
  const monoFont = `400 ${lay.fontSize}px ${CODE_FONT_STACK}`;
  const gutterFont = `500 ${Math.max(10, Math.round(lay.fontSize * 0.86))}px ${CODE_FONT_STACK}`;

  for (let i = 0; i < lay.lines.length; i++) {
    const lineNo = i + 1;
    const y = lay.codeY + i * lay.lineHeight;

    if (highlightSet.has(lineNo)) {
      ctx.fillStyle = theme.highlight;
      ctx.fillRect(0, y, lay.width, lay.lineHeight);
      ctx.fillStyle = theme.highlightAccent;
      ctx.fillRect(0, y, 3, lay.lineHeight);
    }

    if (c.lineNumbers) {
      ctx.font = gutterFont;
      ctx.fillStyle = highlightSet.has(lineNo) ? theme.highlightAccent : theme.gutter;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(
        String(lineNo),
        lay.padding + lay.gutterWidth - Math.round(lay.fontSize * 0.9),
        y + lay.lineHeight / 2,
      );
    }

    ctx.font = monoFont;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    let x = lay.codeX;
    const tokens = lay.lines[i]!;
    for (const [seg, catIdx] of tokens) {
      if (!seg) continue;
      ctx.fillStyle = categoryColor(theme, catIdx);
      ctx.fillText(seg, x, y + lay.lineHeight / 2);
      x += measureText(monoFont, seg);
    }
  }

  ctx.restore();
}

registerContentRenderer<CodeContent>("code", {
  naturalSize(c) {
    const { width, height } = codeLayout(c);
    return { width, height };
  },
  draw(ctx, c, dc) {
    drawCode(ctx, c, dc);
  },
});
