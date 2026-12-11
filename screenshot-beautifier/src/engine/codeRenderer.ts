/**
 * @module engine/codeRenderer
 *
 * Shiki-powered syntax highlighter producing both high-DPI Canvas 2D bitmaps and
 * selectable vector SVG code cards for `'code'` studio mode.
 *
 * Role in app pipeline:
 * - Lazy-initializes a shared `HighlighterCore` instance using Shiki's pure-JS
 *   regex engine (avoiding Oniguruma WASM fetches/CSP issues) and caches language
 *   & theme modules on demand.
 * - `tokenizeCodeSnippet` -> `renderTokenizedCodeToCanvas` supplies `codeCanvas`
 *   into `renderer2d.ts` and `exportPipeline.ts` so code snippets inherit full
 *   window chrome, 3D tilt, shadows, and mesh backdrops.
 * - `buildVectorCodeSvg` exports crisp selectable `<svg>` with `<text>` / `<tspan>`
 *   elements when SVG format is chosen in Code mode.
 *
 * Inputs / Outputs:
 * - Accepts raw source text, Shiki language/theme IDs, and `StudioDocumentState['codeBlock']`.
 * - Outputs `TokenizedCodeScene`, a `2x`-scaled `HTMLCanvasElement`, or an XML SVG string.
 *
 * Critical Invariants & Gotchas:
 * - `renderTokenizedCodeToCanvas` always renders at `scale = 2` into `out` so Retina
 *   code glyphs stay crisp when framed inside `renderer2d.ts`.
 * - When `redactSecrets` is true, individual token strings are tested via
 *   `matchSensitiveText` (`workers/ocr.worker.ts`) and replaced with solid opaque
 *   blocks instead of drawing sensitive characters onto the bitmap.
 */
import { createHighlighterCore, type HighlighterCore, type ThemedToken } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { StudioDocumentState } from '../types/studio';
import { matchSensitiveText } from '../workers/ocr.worker';

/** Supported Shiki language grammars with code-split dynamic ESM loaders. */
export const CODE_LANGUAGES = [
  { id: 'typescript', label: 'TypeScript', loader: () => import('@shikijs/langs/typescript') },
  { id: 'tsx', label: 'TSX / React', loader: () => import('@shikijs/langs/tsx') },
  { id: 'javascript', label: 'JavaScript', loader: () => import('@shikijs/langs/javascript') },
  { id: 'python', label: 'Python', loader: () => import('@shikijs/langs/python') },
  { id: 'rust', label: 'Rust', loader: () => import('@shikijs/langs/rust') },
  { id: 'go', label: 'Go', loader: () => import('@shikijs/langs/go') },
  { id: 'bash', label: 'Bash / Shell', loader: () => import('@shikijs/langs/bash') },
  { id: 'json', label: 'JSON', loader: () => import('@shikijs/langs/json') },
  { id: 'sql', label: 'SQL', loader: () => import('@shikijs/langs/sql') },
  { id: 'css', label: 'CSS', loader: () => import('@shikijs/langs/css') },
  { id: 'html', label: 'HTML', loader: () => import('@shikijs/langs/html') },
] as const;

/** Curated Shiki color themes with code-split dynamic ESM loaders. */
export const CODE_THEMES = [
  { id: 'github-dark', label: 'GitHub Dark', loader: () => import('@shikijs/themes/github-dark') },
  { id: 'github-light', label: 'GitHub Light', loader: () => import('@shikijs/themes/github-light') },
  { id: 'vitesse-dark', label: 'Vitesse Dark', loader: () => import('@shikijs/themes/vitesse-dark') },
  { id: 'nord', label: 'Nord', loader: () => import('@shikijs/themes/nord') },
  { id: 'tokyo-night', label: 'Tokyo Night', loader: () => import('@shikijs/themes/tokyo-night') },
  { id: 'one-dark-pro', label: 'One Dark Pro', loader: () => import('@shikijs/themes/one-dark-pro') },
] as const;

/** Module-level singleton Shiki highlighter and loaded language/theme caches. */
let sharedHighlighter: HighlighterCore | null = null;
const loadedLangs = new Set<string>();
const loadedThemes = new Set<string>();

/**
 * Lazily initializes the shared Shiki `HighlighterCore` (JS regex engine) and
 * dynamically loads `langId` and `themeId` if not yet registered.
 */
async function ensureHighlighter(langId: string, themeId: string): Promise<HighlighterCore> {
  if (!sharedHighlighter) {
    sharedHighlighter = await createHighlighterCore({
      engine: createJavaScriptRegexEngine(),
    });
  }

  const langSpec = CODE_LANGUAGES.find((l) => l.id === langId) ?? CODE_LANGUAGES[0];
  if (!loadedLangs.has(langSpec.id)) {
    await sharedHighlighter.loadLanguage(await langSpec.loader());
    loadedLangs.add(langSpec.id);
  }

  const themeSpec = CODE_THEMES.find((t) => t.id === themeId) ?? CODE_THEMES[0];
  if (!loadedThemes.has(themeSpec.id)) {
    await sharedHighlighter.loadTheme(await themeSpec.loader());
    loadedThemes.add(themeSpec.id);
  }

  return sharedHighlighter;
}

/** Theme-resolved Shiki token grid ready for Canvas 2D or vector SVG emission. */
export interface TokenizedCodeScene {
  /** Theme background color hex. */
  bg: string;
  /** Default theme foreground text color hex. */
  fg: string;
  /** Per-line arrays of colored Shiki `ThemedToken` spans. */
  lines: ThemedToken[][];
}

/**
 * Tokenizes source `code` with Shiki for `language` and `theme`, returning base
 * palette colors and per-line token lists.
 */
export async function tokenizeCodeSnippet(
  code: string,
  language: string,
  theme: string
): Promise<TokenizedCodeScene> {
  const hl = await ensureHighlighter(language, theme);
  const res = hl.codeToTokens(code, {
    lang: language,
    theme,
  });
  return {
    bg: res.bg || '#0D1117',
    fg: res.fg || '#E6EDF3',
    lines: res.tokens,
  };
}

/**
 * Rasterizes a `TokenizedCodeScene` onto a `2x`-resolution `HTMLCanvasElement` with
 * line highlights, git-style `+/-` diff bands, optional gutter line numbers, and optional
 * token-level secret redaction (`redactSecrets`).
 */
export function renderTokenizedCodeToCanvas(
  tokenized: TokenizedCodeScene,
  codeBlock: StudioDocumentState['codeBlock'],
  redactSecrets = false
): HTMLCanvasElement {
  const fontSize = Math.max(12, Math.min(24, codeBlock.fontSize));
  const lineH = Math.round(fontSize * 1.62);
  const padX = 28;
  const padY = 24;
  const gutterW = codeBlock.lineNumbers ? 44 : 0;

  // Measure actual monospace glyph advance across all lines (falling back to 0.62em estimate)
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  let maxChars = 48;
  for (const line of tokenized.lines) {
    const len = line.reduce((s, t) => s + t.content.length, 0);
    if (len > maxChars) maxChars = len;
  }

  let widestLine = maxChars * fontSize * 0.62;
  if (mCtx) {
    mCtx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    for (const line of tokenized.lines) {
      const txt = line.map((t) => t.content).join('');
      widestLine = Math.max(widestLine, mCtx.measureText(txt).width);
    }
  }

  const canvasW = Math.max(520, Math.round(padX * 2 + gutterW + widestLine + 32));
  const canvasH = Math.max(240, Math.round(padY * 2 + tokenized.lines.length * lineH));

  // Rasterize at internal 2x Retina pixel density for crisp code glyphs after framing
  const scale = 2;
  const out = document.createElement('canvas');
  out.width = canvasW * scale;
  out.height = canvasH * scale;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  ctx.scale(scale, scale);
  ctx.fillStyle = tokenized.bg;
  ctx.fillRect(0, 0, canvasW, canvasH);

  const hlSet = new Set(codeBlock.highlightLines);
  const addSet = new Set(codeBlock.diffAddedLines);
  const remSet = new Set(codeBlock.diffRemovedLines);

  ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'middle';

  tokenized.lines.forEach((tokens, idx) => {
    const lineNum = idx + 1;
    const y = padY + idx * lineH;
    const cy = y + lineH / 2;

    // Diff bands take visual precedence over generic blue line highlights
    if (addSet.has(lineNum)) {
      ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
      ctx.fillRect(0, y, canvasW, lineH);
    } else if (remSet.has(lineNum)) {
      ctx.fillStyle = 'rgba(255, 99, 99, 0.14)';
      ctx.fillRect(0, y, canvasW, lineH);
    } else if (hlSet.has(lineNum)) {
      ctx.fillStyle = 'rgba(74, 158, 255, 0.14)';
      ctx.fillRect(0, y, canvasW, lineH);
    }

    if (codeBlock.lineNumbers) {
      ctx.fillStyle = 'rgba(156, 156, 157, 0.48)';
      ctx.textAlign = 'right';
      ctx.fillText(String(lineNum), padX + gutterW - 18, cy);
      if (addSet.has(lineNum) || remSet.has(lineNum)) {
        ctx.fillStyle = addSet.has(lineNum) ? '#34D399' : '#FF6363';
        ctx.fillText(addSet.has(lineNum) ? '+' : '-', padX + gutterW - 6, cy);
      }
    }

    let cursorX = padX + gutterW;
    ctx.textAlign = 'left';
    for (const token of tokens) {
      const secretCat = redactSecrets ? matchSensitiveText(token.content) : null;
      const w = ctx.measureText(token.content).width;
      if (secretCat) {
        // Never draw sensitive token glyphs onto the canvas; overwrite span with solid bar
        ctx.fillStyle = '#3F3F46';
        ctx.fillRect(cursorX, y + 3, Math.max(12, w), lineH - 6);
      } else {
        ctx.fillStyle = token.color || tokenized.fg;
        ctx.fillText(token.content, cursorX, cy);
      }
      cursorX += w;
    }
  });

  return out;
}

/** Escapes XML special characters so code tokens and titles cannot break SVG markup. */
function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates selectable vector <svg> with true `<text>` & `<tspan>` tokens for Code mode (Section 2.5).
 * Preserves indentation via `xml:space="preserve"` inside a rounded macOS window card
 * padded by a `48px` outer backdrop frame.
 */
export function buildVectorCodeSvg(
  tokenized: TokenizedCodeScene,
  codeBlock: StudioDocumentState['codeBlock'],
  backdropColor = '#0F172A'
): string {
  const fontSize = Math.max(12, Math.min(24, codeBlock.fontSize));
  const lineH = Math.round(fontSize * 1.62);
  const padX = 28;
  const padY = 24;
  const gutterW = codeBlock.lineNumbers ? 44 : 0;
  const maxChars = Math.max(
    48,
    ...tokenized.lines.map((line) => line.reduce((s, t) => s + t.content.length, 0))
  );
  const cardW = Math.round(padX * 2 + gutterW + maxChars * fontSize * 0.61 + 24);
  const cardH = Math.round(padY * 2 + 40 + tokenized.lines.length * lineH);
  // Add 48px cushion on all four edges (96px total per axis) around the code card
  const totalW = cardW + 96;
  const totalH = cardH + 96;

  const linesSvg = tokenized.lines
    .map((tokens, idx) => {
      const lineNum = idx + 1;
      // Baseline offset ~0.85em places monospace lines neatly below the 40px title strip
      const y = 48 + 40 + padY + idx * lineH + Math.round(fontSize * 0.85);
      const tspans = tokens
        .map(
          (tok) =>
            `<tspan fill="${escapeXml(tok.color || tokenized.fg)}">${escapeXml(tok.content)}</tspan>`
        )
        .join('');
      const numTag = codeBlock.lineNumbers
        ? `<text x="${48 + padX + gutterW - 18}" y="${y}" text-anchor="end" fill="#6A6B6C" font-size="${fontSize}" font-family="JetBrains Mono, ui-monospace, monospace">${lineNum}</text>`
        : '';
      return `${numTag}<text x="${48 + padX + gutterW}" y="${y}" xml:space="preserve" font-size="${fontSize}" font-family="JetBrains Mono, ui-monospace, monospace">${tspans}</text>`;
    })
    .join('\n  ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">
  <rect width="${totalW}" height="${totalH}" fill="${escapeXml(backdropColor)}" rx="0" />
  <rect x="48" y="48" width="${cardW}" height="${cardH}" rx="16" fill="${escapeXml(tokenized.bg)}" stroke="rgba(255,255,255,0.12)" />
  <circle cx="70" cy="68" r="6" fill="#ED6A5F" />
  <circle cx="90" cy="68" r="6" fill="#F6BE50" />
  <circle cx="110" cy="68" r="6" fill="#61C555" />
  <text x="${totalW / 2}" y="72" text-anchor="middle" fill="#9C9C9D" font-size="13" font-family="Inter, sans-serif">${escapeXml(codeBlock.title || 'snippet.ts')}</text>
  ${linesSvg}
</svg>`;
}
