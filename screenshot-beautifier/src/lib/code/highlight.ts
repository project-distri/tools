/**
 * Shiki Client-Side JavaScript RegExp Syntax Highlighter
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Encodes all 16 token categories via `#000000`..`#00000f` sentinels so any visual
 * palette switches instantaneously without re-tokenizing code.
 */
import { createHighlighterCore, type HighlighterCore, type ThemeRegistrationRaw } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { resolveLanguage } from "../../engine/code/languages";
import type { CodeTokens } from "../../engine/scene/types";

const SENTINEL_PREFIX = "#0000";

function sentinelHex(categoryIndex: number): string {
  return `${SENTINEL_PREFIX}${categoryIndex.toString(16).padStart(2, "0")}`;
}

function sentinelToCategory(color: string | undefined): number {
  if (!color || !color.toLowerCase().startsWith(SENTINEL_PREFIX)) return 0;
  const parsed = Number.parseInt(color.slice(5, 7), 16);
  return Number.isFinite(parsed) && parsed >= 0 && parsed < 16 ? parsed : 0;
}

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

export function codeTokensKey(code: string, resolvedLanguage: string): string {
  return `${resolvedLanguage}\u0000${code}`;
}

async function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const tsMod = (await import("@shikijs/langs/typescript")) as { default?: unknown };
      return createHighlighterCore({
        themes: [SENTINEL_THEME],
        langs: [(tsMod.default ?? tsMod) as never],
        engine: createJavaScriptRegexEngine({ forgiving: true }),
      });
    })();
  }
  return highlighterPromise;
}

export async function prewarmHighlighter(language = "typescript"): Promise<void> {
  const hl = await getHighlighter();
  if (language !== "text" && !loadedLangs.has(language) && LANG_LOADERS[language]) {
    const mod = (await LANG_LOADERS[language]!()) as { default?: unknown };
    await hl.loadLanguage((mod.default ?? mod) as never);
    loadedLangs.add(language);
  }
}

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
