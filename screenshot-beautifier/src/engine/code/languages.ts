/**
 * Supported Shiki Grammars & Heuristic Client-Side Language Auto-Detection
 *
 * Role in DistriDash Screenshot Beautifier:
 * Defines the catalog of supported syntax-highlighting grammars for Code mode and provides
 * fast, synchronous regex-based language auto-detection before passing snippets to Shiki.
 *
 * Architectural pipeline position:
 * Consumed by `codeTokensCacheKey()` in `engine/code/render.ts`, `highlightCode()` in
 * `src/lib/code/highlight.ts`, and the Code inspector language selector.
 *
 * Data flow & invariants:
 * - {@link detectLanguage} tests unambiguous structural signatures (HTML doctypes, JSON
 *   objects/arrays, Dockerfiles, shebangs, unified diffs) before overlapping syntax rules
 *   (SQL, Rust, Go, Python, TS/TSX, JS/JSX, Swift, Kotlin, CSS, YAML) so shared tokens
 *   like braces or colons do not misclassify files.
 * - Empty snippets default to `"typescript"` for immediate syntax highlighting readiness,
 *   while {@link resolveLanguage} falls back to `"text"` for unknown explicit IDs.
 *
 * Primary exports:
 * {@link CodeLanguage}, {@link CODE_LANGUAGES}, {@link detectLanguage}, {@link resolveLanguage}.
 */

/**
 * Metadata descriptor for a code highlighting language option in the UI and Shiki loader.
 */
export interface CodeLanguage {
  /** Shiki grammar identifier (or `"text"` for unhighlighted plain text). */
  id: string;
  /** Human-readable display label shown in the language dropdown. */
  label: string;
}

/**
 * Ordered catalog of languages supported by Code mode and the Shiki syntax tokenizer.
 */
export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  { id: "typescript", label: "TypeScript" },
  { id: "tsx", label: "TSX" },
  { id: "javascript", label: "JavaScript" },
  { id: "jsx", label: "JSX" },
  { id: "python", label: "Python" },
  { id: "rust", label: "Rust" },
  { id: "go", label: "Go" },
  { id: "sql", label: "SQL" },
  { id: "bash", label: "Bash / Shell" },
  { id: "json", label: "JSON" },
  { id: "html", label: "HTML" },
  { id: "css", label: "CSS" },
  { id: "yaml", label: "YAML" },
  { id: "markdown", label: "Markdown" },
  { id: "swift", label: "Swift" },
  { id: "kotlin", label: "Kotlin" },
  { id: "java", label: "Java" },
  { id: "cpp", label: "C++" },
  { id: "c", label: "C" },
  { id: "csharp", label: "C#" },
  { id: "php", label: "PHP" },
  { id: "ruby", label: "Ruby" },
  { id: "dockerfile", label: "Dockerfile" },
  { id: "toml", label: "TOML" },
  { id: "graphql", label: "GraphQL" },
  { id: "diff", label: "Diff" },
  { id: "text", label: "Plain Text" },
];

/**
 * Infer the most likely programming language for a pasted snippet using deterministic
 * regular-expression heuristics ordered from most specific container formats to general syntax.
 *
 * @param code Raw source snippet entered or pasted by the user.
 * @returns Matching Shiki language ID from {@link CODE_LANGUAGES} (defaults to `"typescript"`).
 */
export function detectLanguage(code: string): string {
  const s = code.trim();
  if (!s) return "typescript";

  // Check unmistakable file-header / container formats first before language keywords.
  if (/^<!doctype\s+html/i.test(s) || /^<html[\s>]/i.test(s)) return "html";
  if ((s.startsWith("{") || s.startsWith("[")) && /"[^"]+"\s*:/.test(s)) return "json";
  if (/^(FROM|RUN|CMD|ENTRYPOINT|WORKDIR|COPY)\s+/m.test(s)) return "dockerfile";
  if (/^#!\s*\/(usr\/)?bin\/(env\s+)?(ba)?sh/m.test(s)) return "bash";
  if (/^(diff --git|---\s+a\/|\+\+\+\s+b\/|@@\s+-\d+)/m.test(s)) return "diff";

  if (/\b(SELECT|INSERT\s+INTO|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(s)) return "sql";
  if (/\bfn\s+\w+\s*\(/.test(s) && /\blet\s+mut\b|impl\s+\w+|::<\w+>/.test(s)) return "rust";
  if (/^package\s+\w+/m.test(s) && /\bfunc\s+\w+/.test(s)) return "go";
  if (/\b(def|async\s+def)\s+\w+\s*\(/.test(s) && /:\s*($|#)/m.test(s)) return "python";
  // Check TypeScript annotations before generic ES module imports so TS files don't fall back to JS.
  if (/\binterface\s+\w+|\btype\s+\w+\s*=|:\s*(string|number|boolean|Promise<|Record<)/.test(s)) {
    return /<[A-Z]\w*[\s/>]|className=/.test(s) ? "tsx" : "typescript";
  }
  if (/\bimport\s+.*from\s+["']|export\s+(default\s+)?(async\s+)?function\b/.test(s)) {
    return /<[A-Z]\w*[\s/>]|className=/.test(s) ? "jsx" : "javascript";
  }
  if (/\b(func\s+\w+\s*\(.*->|struct\s+\w+\s*:\s*View)\b/.test(s)) return "swift";
  if (/\bfun\s+\w+\s*\(|\bdata\s+class\b/.test(s)) return "kotlin";
  if (/^<\?php\b/m.test(s)) return "php";
  if (/^\s*@[a-z-]+\s*|\.\w[\w-]*\s*\{[^}]*:\s*[^;]+;/m.test(s)) return "css";
  // Exclude semicolon-terminated blocks before assuming YAML key-value pairs.
  if (/^\s*\w[\w-]*:\s+\S+/m.test(s) && !s.includes(";")) return "yaml";
  if (/^#{1,3}\s+\w+/m.test(s) && /\[.+\]\(.+\)/.test(s)) return "markdown";
  if (/^\s*(curl|npm|pnpm|yarn|npx|git|docker|kubectl)\s+/m.test(s)) return "bash";

  return "typescript";
}

/**
 * Resolve an explicit user-selected language or `"auto"` mode into a validated Shiki ID.
 *
 * @param language Requested language ID or `"auto"` / empty string for heuristic detection.
 * @param code Source code passed to {@link detectLanguage} when auto-detection is active.
 * @returns Known language ID from {@link CODE_LANGUAGES}, or `"text"` if unrecognized.
 */
export function resolveLanguage(language: string, code: string): string {
  if (!language || language === "auto") return detectLanguage(code);
  return CODE_LANGUAGES.some((l) => l.id === language) ? language : "text";
}
