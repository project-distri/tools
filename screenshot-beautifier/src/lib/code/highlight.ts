/**
 * @fileoverview Shiki Client-Side JavaScript RegExp Syntax Highlighter
 *
 * Tokenizes source code into compact `[text, categoryIndex]` tuples (`CodeTokens`)
 * using Shiki's pure-JS RegExp engine (`createJavaScriptRegexEngine`) so no WASM
 * binary startup delay is incurred in browser or worker bundles.
 *
 * Architecture & Sentinel Invariant:
 * - Rather than binding syntax colors during tokenization, `SENTINEL_THEME` maps
 *   TextMate scopes onto 16 distinct sentinel hex colors `#000000`..`#00000f`.
 * - `sentinelToCategory` decodes each token's hex foreground back into a `0..15`
 *   semantic category index matching `CODE_CATEGORIES` in `src/engine/code/themes.ts`.
 * - Because tokens store category indices rather than final RGB colors, switching
 *   visual code themes in the UI requires zero re-tokenization.
 *
 * Primary exports:
 * - {@link codeTokensKey}: Deterministic cache key combining resolved language and code text.
 * - {@link prewarmHighlighter}: Lazily initializes Shiki and loads a language grammar on demand.
 * - {@link highlightCode}: Tokenizes `code` into cached `CodeTokens` with plain-text fallback.
 */
import { createHighlighterCore, type HighlighterCore, type ThemeRegistrationRaw } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { resolveLanguage } from "../../engine/code/languages";
import type { CodeTokens } from "../../engine/scene/types";

/** Hex prefix shared by all 16 sentinel foreground slots (`#000000`–`#00000f`). */
const SENTINEL_PREFIX = "#0000";

/**
 * Formats a `0..15` semantic token category index as its `#0000NN` sentinel hex string.
 *
 * @param categoryIndex - Index into `CODE_CATEGORIES`.
 * @returns Six-digit lowercase hex color string.
 */
function sentinelHex(categoryIndex: number): string {
  return `${SENTINEL_PREFIX}${categoryIndex.toString(16).padStart(2, "0")}`;
}

/**
 * Decodes a Shiki token foreground color produced by `SENTINEL_THEME` back into
 * a `0..15` category index (`0` = plain fallback).
 *
 * @param color - Hex color string emitted by Shiki, or `undefined`.
 * @returns Integer semantic category index in `[0, 15]`.
 */
function sentinelToCategory(color: string | undefined): number {
  if (!color || !color.toLowerCase().startsWith(SENTINEL_PREFIX)) return 0;
  const parsed = Number.parseInt(color.slice(5, 7), 16);
  return Number.isFinite(parsed) && parsed >= 0 && parsed < 16 ? parsed : 0;
}

/**
 * TextMate scope rules mapping grammar tokens onto semantic slots `1..15`
 * (`0` is reserved for `editor.foreground` default/plain text).
 */
const SENTINEL_RULES = [
  { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: sentinelHex(1) } },
  {
    scope: [
      "keyword",
      "storage.type",
      "storage.modifier",
      "keyword.control",
      "keyword.operator.new",
      "keyword.operator.expression",
    ],
    settings: { foreground: sentinelHex(2) },
  },
  { scope: ["string", "punctuation.definition.string"], settings: { foreground: sentinelHex(3) } },
  { scope: ["constant.numeric"], settings: { foreground: sentinelHex(4) } },
  {
    scope: ["constant.language", "constant.character", "support.constant"],
    settings: { foreground: sentinelHex(5) },
  },
  {
    scope: ["entity.name.function", "support.function", "meta.function-call entity.name.function"],
    settings: { foreground: sentinelHex(6) },
  },
  {
    scope: ["entity.name.type", "entity.name.class", "support.type", "support.class"],
    settings: { foreground: sentinelHex(7) },
  },
  {
    scope: ["variable", "variable.parameter", "entity.name.variable"],
    settings: { foreground: sentinelHex(8) },
  },
  {
    scope: ["variable.other.property", "meta.object-literal.key", "support.type.property-name"],
    settings: { foreground: sentinelHex(9) },
  },
  {
    scope: ["entity.name.tag", "punctuation.definition.tag"],
    settings: { foreground: sentinelHex(10) },
  },
  {
    scope: ["keyword.operator", "punctuation.separator", "punctuation.accessor"],
    settings: { foreground: sentinelHex(11) },
  },
  { scope: ["string.regexp"], settings: { foreground: sentinelHex(12) } },
  { scope: ["markup.heading", "entity.name.section"], settings: { foreground: sentinelHex(13) } },
  { scope: ["markup.inserted", "meta.diff.header.to-file"], settings: { foreground: sentinelHex(14) } },
  { scope: ["markup.deleted", "meta.diff.header.from-file"], settings: { foreground: sentinelHex(15) } },
];

/**
 * Virtual Shiki theme whose sole purpose is emitting deterministic `#000000`..`#00000f`
 * sentinel colors for category extraction.
 */
const SENTINEL_THEME: ThemeRegistrationRaw = {
  name: "studio-sentinel",
  type: "dark",
  colors: {
    "editor.background": "#000000",
    "editor.foreground": sentinelHex(0),
  },
  settings: SENTINEL_RULES,
  tokenColors: SENTINEL_RULES,
};

/** Dynamic grammar chunk loaders so unused languages stay out of the initial bundle. */
const LANG_LOADERS: Record<string, () => Promise<unknown>> = {
  typescript: () => import("@shikijs/langs/typescript"),
  tsx: () => import("@shikijs/langs/tsx"),
  javascript: () => import("@shikijs/langs/javascript"),
  jsx: () => import("@shikijs/langs/jsx"),
  python: () => import("@shikijs/langs/python"),
  rust: () => import("@shikijs/langs/rust"),
  go: () => import("@shikijs/langs/go"),
  sql: () => import("@shikijs/langs/sql"),
  bash: () => import("@shikijs/langs/bash"),
  json: () => import("@shikijs/langs/json"),
  html: () => import("@shikijs/langs/html"),
  css: () => import("@shikijs/langs/css"),
  yaml: () => import("@shikijs/langs/yaml"),
  markdown: () => import("@shikijs/langs/markdown"),
  swift: () => import("@shikijs/langs/swift"),
  kotlin: () => import("@shikijs/langs/kotlin"),
  java: () => import("@shikijs/langs/java"),
  cpp: () => import("@shikijs/langs/cpp"),
  c: () => import("@shikijs/langs/c"),
  csharp: () => import("@shikijs/langs/csharp"),
  php: () => import("@shikijs/langs/php"),
  ruby: () => import("@shikijs/langs/ruby"),
  dockerfile: () => import("@shikijs/langs/dockerfile"),
  toml: () => import("@shikijs/langs/toml"),
  graphql: () => import("@shikijs/langs/graphql"),
  diff: () => import("@shikijs/langs/diff"),
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<string>(["typescript"]);
const memo = new Map<string, CodeTokens>();

/**
 * Builds the canonical cache key shared between `highlightCode` and the synchronous
 * Canvas renderer (`codeTokensCacheKey` in `src/engine/code/render.ts`).
 *
 * @param code - Raw source text.
 * @param resolvedLanguage - Canonical language ID returned by `resolveLanguage`.
 * @returns Composite lookup key separated by NUL (`\u0000`) to avoid delimiter collisions.
 */
export function codeTokensKey(code: string, resolvedLanguage: string): string {
  return `${resolvedLanguage}\u0000${code}`;
}

/**
 * Lazily creates and caches the singleton Shiki `HighlighterCore` instance using the
 * forgiving JavaScript RegExp engine and preloaded TypeScript grammar.
 *
 * @returns Shared `HighlighterCore` promise.
 */
async function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const tsMod = (await import("@shikijs/langs/typescript")) as { default?: unknown };
      return createHighlighterCore({
        themes: [SENTINEL_THEME],
        langs: [(tsMod.default ?? tsMod) as never],
        // Forgiving mode prevents unsupported Oniguruma constructs from throwing at runtime.
        engine: createJavaScriptRegexEngine({ forgiving: true }),
      });
    })();
  }
  return highlighterPromise;
}

/**
 * Ensures the Shiki core and requested language grammar are loaded before highlighting.
 * No-ops safely for `"text"`, already-loaded grammars, or unmapped language IDs.
 *
 * @param language - Canonical language ID (defaults to `"typescript"`).
 */
export async function prewarmHighlighter(language = "typescript"): Promise<void> {
  const hl = await getHighlighter();
  if (language !== "text" && !loadedLangs.has(language) && LANG_LOADERS[language]) {
    const mod = (await LANG_LOADERS[language]!()) as { default?: unknown };
    await hl.loadLanguage((mod.default ?? mod) as never);
    loadedLangs.add(language);
  }
}

/**
 * Syntax-highlights `code` for `language` (or auto-detects the language via `resolveLanguage`),
 * returning theme-independent `CodeTokens` cached up to 80 recent snippets.
 *
 * Falls back cleanly to single-token plain lines (`category = 0`) if Shiki fails or
 * if the resolved language is `"text"`.
 *
 * @param code - Raw source string to tokenize.
 * @param language - Requested language ID or `"auto"`.
 * @returns Compact token payload containing `key`, `language`, and per-line `[text, categoryIndex]` runs.
 */
export async function highlightCode(code: string, language: string): Promise<CodeTokens> {
  const resolved = resolveLanguage(language, code);
  const key = codeTokensKey(code, resolved);
  const hit = memo.get(key);
  if (hit) return hit;

  if (resolved === "text") {
    const plainLines: [string, number][][] = (code || "").split("\n").map((line) => [[line, 0]]);
    const tokens: CodeTokens = { key, language: resolved, lines: plainLines };
    memo.set(key, tokens);
    return tokens;
  }

  try {
    const hl = await getHighlighter();
    await prewarmHighlighter(resolved);
    const result = hl.codeToTokens(code, {
      lang: resolved,
      theme: "studio-sentinel",
    });
    const lines: [string, number][][] = result.tokens.map((line) =>
      line.length
        ? line.map((tok) => [tok.content, sentinelToCategory(tok.color)] as [string, number])
        : [["", 0]],
    );
    const out: CodeTokens = { key, language: resolved, lines };
    // Bound in-memory token cache size during interactive typing sessions.
    if (memo.size > 80) memo.clear();
    memo.set(key, out);
    return out;
  } catch {
    const fallback: CodeTokens = {
      key,
      language: resolved,
      lines: (code || "").split("\n").map((line) => [[line, 0]]),
    };
    return fallback;
  }
}
