/**
 * Code Window Canvas Renderer & Vector Layout Metrics
 *
 * Role in DistriDash Screenshot Beautifier:
 * Computes deterministic 1x layout metrics for syntax-highlighted code snippets and draws
 * crisp window surfaces, title bars, traffic-light controls, line-number gutters, highlighted
 * row bands, and tokenized text runs onto Canvas 2D.
 *
 * Architectural pipeline position:
 * Registers the `"code"` {@link ContentRenderer} via {@link registerContentRenderer}, allowing
 * `engine/layout/layout.ts` and `engine/render/render.ts` to treat code cards uniformly inside
 * the canonical card clipping, border, 3D tilt, shadow, reflection, and annotation pipeline.
 * Also shares {@link codeLayout} with `engine/code/svg.ts` for pixel-matched SVG exports.
 *
 * Coordinate systems & invariants:
 * - {@link codeLayout} measures dimensions in logical 1x card pixels (`[420..1120]` auto width
 *   or `[320..1400]` explicit width) using deterministic monospace font metrics.
 * - {@link drawCode} translates to `dc.rect.x, dc.rect.y` and scales by `(dc.rect.width / lay.width,
 *   dc.rect.height / lay.height)` inside a `ctx.save()/ctx.restore()` block so stage zoom,
 *   DPI `pixelRatio`, and 3D card resizing remain lossless.
 * - {@link codeLines} stays synchronous: when precomputed Shiki tokens match {@link codeTokensCacheKey},
 *   those colored runs are used; otherwise lines fall back immediately to plain category `0`.
 *
 * Primary exports:
 * {@link CODE_FONT_STACK}, {@link CodeLayoutMetrics}, {@link codeTokensCacheKey},
 * {@link codeLines}, {@link codeLayout}, {@link drawCode}.
 */
import type { CodeContent } from "../scene/types";
import { type Ctx2D } from "../render/env";
import { type ContentDrawContext, registerContentRenderer } from "../render/content";
import { measureText } from "../render/measure";
import { resolveLanguage } from "./languages";
import { categoryColor, getCodeTheme } from "./themes";

/** Canonical monospace font stack shared across Canvas measurement, rendering, and layout sizing. */
export const CODE_FONT_STACK =
  '"JetBrains Mono", "SF Mono", "Fira Code", Menlo, Consolas, ui-monospace, monospace';
const TITLE_FONT_STACK = '"Inter", -apple-system, BlinkMacSystemFont, system-ui, sans-serif';

/**
 * Computed 1x geometry and resolved token lines for a {@link CodeContent} card.
 */
export interface CodeLayoutMetrics {
  /** Total logical card width in pixels. */
  width: number;
  /** Total logical card height in pixels including title bar and top/bottom padding. */
  height: number;
  /** Clamped inner horizontal and vertical content padding in pixels (`12..64`). */
  padding: number;
  /** Clamped code font size in pixels (`11..28`). */
  fontSize: number;
  /** Vertical advance per line (`Math.round(fontSize * 1.56)`). */
  lineHeight: number;
  /** Measured single monospace character advance width in pixels. */
  charWidth: number;
  /** Title bar height (`44` for macOS chrome, `38` for titled minimal chrome, `0` otherwise). */
  titleBarHeight: number;
  /** Width reserved for the line-number gutter (`0` when `lineNumbers` is false). */
  gutterWidth: number;
  /** X origin where tokenized code lines begin (`padding + gutterWidth`). */
  codeX: number;
  /** Y origin of the first line row (`titleBarHeight + padding`). */
  codeY: number;
  /** Tokenized lines where each token is `[textSegment, categoryIndex]`. */
  lines: [string, number][][];
}

/**
 * Build the deterministic cache key matching `CodeContent.tokens.key` for a given
 * resolved language and source string.
 *
 * @param c Code content payload from the scene.
 * @returns Null-delimited composite cache key `<resolvedLanguage>\0<code>`.
 */
export function codeTokensCacheKey(c: CodeContent): string {
  return `${resolveLanguage(c.language, c.code)}\u0000${c.code}`;
}

/**
 * Return syntax-highlighted token tuples when cached tokens match the current code and
 * resolved language, or synchronously fall back to unhighlighted plain lines (`categoryIndex = 0`).
 *
 * @param c Code content payload from the scene.
 * @returns Array of lines, each containing `[segmentText, categoryIndex]` tuples.
 */
export function codeLines(c: CodeContent): [string, number][][] {
  if (c.tokens && c.tokens.key === codeTokensCacheKey(c) && c.tokens.lines.length > 0) {
    return c.tokens.lines;
  }
  const raw = (c.code ?? "").split("\n");
  return raw.map((line) => [[line, 0]]);
}

/**
 * Measure and compute deterministic 1x card layout geometry for a {@link CodeContent} block.
 *
 * @param c Code content configuration.
 * @returns Complete {@link CodeLayoutMetrics} consumed by Canvas rendering, layout sizing, and SVG export.
 */
export function codeLayout(c: CodeContent): CodeLayoutMetrics {
  const fontSize = Math.max(11, Math.min(28, c.fontSize || 15));
  const padding = Math.max(12, Math.min(64, c.padding || 28));
  const lineHeight = Math.round(fontSize * 1.56);
  const monoFont = `400 ${fontSize}px ${CODE_FONT_STACK}`;
  // Measure a 10-character sample to average subpixel rounding and fall back cleanly in headless mode.
  const measuredTen = measureText(monoFont, "MMMMMMMMMM");
  const charWidth = measuredTen > 0 ? measuredTen / 10 : fontSize * 0.6;

  const lines = codeLines(c);
  // Count Unicode code points via `Array.from` so multi-byte glyphs/emoji don't inflate line width.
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

/**
 * Paint a {@link CodeContent} card onto a Canvas 2D context within `dc.rect`.
 * Saves and restores Canvas transform, font, and fill styles around the render pass.
 *
 * @param ctx Target 2D drawing context (already clipped to card geometry by the caller).
 * @param c Code content payload to draw.
 * @param dc Draw context supplying destination `rect` in canvas coordinates.
 */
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

  // 3. Highlighted line bands, gutter line numbers & syntax-colored token runs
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
      // Advance by exact measured segment width rather than `charWidth * len` to honor ligatures/wide glyphs.
      x += measureText(monoFont, seg);
    }
  }

  ctx.restore();
}

// Self-register the `"code"` content renderer at module load so layout & render pipelines discover it.
registerContentRenderer<CodeContent>("code", {
  naturalSize(c) {
    const { width, height } = codeLayout(c);
    return { width, height };
  },
  draw(ctx, c, dc) {
    drawCode(ctx, c, dc);
  },
});
