/**
 * Supported Shiki Grammars & Heuristic Client-Side Language Auto-Detection
 * Adapted cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */

export interface CodeLanguage {
  id: string;
  label: string;
}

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

export function detectLanguage(code: string): string {
  const s = code.trim();
  if (!s) return "typescript";

  if (/^<!doctype\s+html/i.test(s) || /^<html[\s>]/i.test(s)) return "html";
  if ((s.startsWith("{") || s.startsWith("[")) && /"[^"]+"\s*:/.test(s)) return "json";
  if (/^(FROM|RUN|CMD|ENTRYPOINT|WORKDIR|COPY)\s+/m.test(s)) return "dockerfile";
  if (/^#!\s*\/(usr\/)?bin\/(env\s+)?(ba)?sh/m.test(s)) return "bash";
  if (/^(diff --git|---\s+a\/|\+\+\+\s+b\/|@@\s+-\d+)/m.test(s)) return "diff";

  if (/\b(SELECT|INSERT\s+INTO|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(s)) return "sql";
  if (/\bfn\s+\w+\s*\(/.test(s) && /\blet\s+mut\b|impl\s+\w+|::<\w+>/.test(s)) return "rust";
  if (/^package\s+\w+/m.test(s) && /\bfunc\s+\w+/.test(s)) return "go";
  if (/\b(def|async\s+def)\s+\w+\s*\(/.test(s) && /:\s*($|#)/m.test(s)) return "python";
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
  if (/^\s*\w[\w-]*:\s+\S+/m.test(s) && !s.includes(";")) return "yaml";
  if (/^#{1,3}\s+\w+/m.test(s) && /\[.+\]\(.+\)/.test(s)) return "markdown";
  if (/^\s*(curl|npm|pnpm|yarn|npx|git|docker|kubectl)\s+/m.test(s)) return "bash";

  return "typescript";
}

export function resolveLanguage(language: string, code: string): string {
  if (!language || language === "auto") return detectLanguage(code);
  return CODE_LANGUAGES.some((l) => l.id === language) ? language : "text";
}
