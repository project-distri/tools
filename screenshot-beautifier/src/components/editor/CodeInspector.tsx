/**
 * Left-Rail Shiki Code-to-Image Inspector & Vector SVG Exporter
 *
 * Architectural Role:
 * Renders authoring and styling controls when `scene.content.kind === "code"` (`StudioMode === "code"`).
 * Pairs 1-click backdrop + syntax theme presets (`CODE_STYLE_PRESETS`) with language auto-detection,
 * window chrome (`mac`, `minimal`, `none`), line numbering, range-based line highlighting,
 * typography/padding/width sliders, and crisp infinite-resolution vector SVG export.
 *
 * Primary Exports:
 * - `CodeInspector`
 */
import { Code2, Download, Hash } from "lucide-react";
import { useEffect, useState } from "react";
import { CODE_LANGUAGES, detectLanguage } from "../../engine/code/languages";
import { CODE_STYLE_PRESETS } from "../../engine/code/presets";
import { exportCodeSvg } from "../../engine/code/svg";
import { CODE_THEMES } from "../../engine/code/themes";
import { SAMPLE_CODE_SNIPPET } from "../../engine/scene/defaults";
import type { CodeContent } from "../../engine/scene/types";
import { formatLineList, parseLineList } from "../../lib/code/lines";
import { useStudioStore } from "../../state/store";
import { CandySlider } from "../ui/Controls";

/**
 * Left-rail inspector for editing and styling syntax-highlighted code snippet cards.
 * Returns `null` when the active scene content is not `"code"`.
 */
export function CodeInspector() {
  const scene = useStudioStore((s) => s.scene);
  const applyStyle = useStudioStore((s) => s.applyStyle);
  const updateCodeContent = useStudioStore((s) => s.updateCodeContent);
  const content = scene.content;
  const [highlightDraft, setHighlightDraft] = useState(
    content.kind === "code" ? formatLineList(content.highlight) : "",
  );

  // Keep local range-input text synchronized when external undo/redo or presets change `highlight`.
  useEffect(() => {
    if (content.kind === "code") {
      setHighlightDraft(formatLineList(content.highlight));
    }
  }, [content.kind, content.kind === "code" ? content.highlight.join(",") : ""]);

  if (content.kind !== "code") return null;
  const code: CodeContent = content;
  const setCode = (patch: Partial<CodeContent>) => updateCodeContent(patch);
  const detectedLang = detectLanguage(code.code);

  /** Serialize the current code scene into a standalone SVG document and download it. */
  const handleDownloadSvg = () => {
    const svg = exportCodeSvg(scene);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(code.title || "code-snippet").replace(/\.[^.]+$/, "")}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
          <Code2 className="h-3.5 w-3.5 text-indigo-500" />
          Code Studio
        </div>
        <button
          type="button"
          onClick={() =>
            setCode({
              code: SAMPLE_CODE_SNIPPET,
              language: "typescript",
              title: "attribution.ts",
              highlight: [6, 7],
            })
          }
          className="text-[11px] font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
        >
          Load Example
        </button>
      </div>

      {/* 1-ClickBackdrop + Theme Combos */}
      <div className="grid grid-cols-4 gap-1.5">
        {CODE_STYLE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => {
              applyStyle(preset.patch, preset.id);
              setCode({ theme: preset.themeId });
            }}
            className="flex flex-col items-center gap-1 rounded-lg border border-zinc-200 p-1.5 text-[10px] font-medium text-zinc-700 transition hover:border-indigo-400 dark:border-zinc-800 dark:text-zinc-300"
          >
            <span className="h-5 w-full rounded" style={{ background: preset.swatch }} />
            <span className="truncate">{preset.label}</span>
          </button>
        ))}
      </div>

      {/* Language & Filename */}
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-[10px] font-medium text-zinc-500">Language</span>
          <select
            value={code.language}
            onChange={(e) => setCode({ language: e.target.value })}
            className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            <option value="auto">Auto ({detectedLang})</option>
            {CODE_LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-[10px] font-medium text-zinc-500">Window Title</span>
          <input
            type="text"
            value={code.title}
            onChange={(e) => setCode({ title: e.target.value })}
            placeholder="index.ts"
            className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>
      </div>

      {/* Syntax Palette Picker */}
      <div>
        <div className="mb-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Syntax Theme
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {CODE_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setCode({ theme: t.id })}
              className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition ${
                code.theme === t.id
                  ? "border-indigo-500 bg-indigo-50/50 font-medium text-indigo-700 dark:bg-indigo-950/30 dark:text-indigo-300"
                  : "border-zinc-200 text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:text-zinc-300"
              }`}
            >
              <span
                className="flex h-4 w-6 shrink-0 items-center justify-center gap-0.5 rounded border border-black/15 px-0.5"
                style={{ background: t.surface }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.colors.keyword }} />
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.colors.function }} />
              </span>
              <span className="truncate">{t.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Window Chrome + Line Numbers + Highlights */}
      <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex items-center justify-between gap-2">
          <div className="grid flex-1 grid-cols-3 gap-1 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
            {(["mac", "minimal", "none"] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setCode({ chrome: ch })}
                className={`rounded-md py-1 text-[11px] font-medium capitalize transition ${
                  code.chrome === ch
                    ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                    : "text-zinc-600 dark:text-zinc-400"
                }`}
              >
                {ch === "mac" ? "macOS" : ch}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setCode({ lineNumbers: !code.lineNumbers })}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              code.lineNumbers
                ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                : "border-zinc-200 bg-white text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
            }`}
          >
            <Hash className="h-3 w-3" />
            Lines
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">Highlight Lines (e.g. 2, 5-7)</span>
          <input
            type="text"
            value={highlightDraft}
            onChange={(e) => {
              const v = e.target.value;
              setHighlightDraft(v);
              setCode({ highlight: parseLineList(v) });
            }}
            placeholder="6, 7"
            className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-mono text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">Source Code</span>
          <textarea
            rows={8}
            spellCheck={false}
            value={code.code}
            onChange={(e) => setCode({ code: e.target.value })}
            className="w-full resize-y rounded-lg border border-zinc-200 bg-white p-2 font-mono text-[11px] leading-relaxed text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>
      </div>

      <div className="space-y-3">
        <CandySlider
          label="Font Size"
          value={code.fontSize}
          min={11}
          max={24}
          step={1}
          unit="px"
          onChange={(v) => setCode({ fontSize: v })}
        />
        <CandySlider
          label="Inner Padding"
          value={code.padding}
          min={14}
          max={56}
          step={2}
          unit="px"
          onChange={(v) => setCode({ padding: v })}
        />
        <CandySlider
          label="Window Width"
          value={code.width || 0}
          min={0}
          max={1100}
          step={20}
          unit="px"
          // Values below 320px collapse back to `0` (automatic content-fit width).
          onChange={(v) => setCode({ width: v < 320 ? 0 : v })}
        />
      </div>

      {/* Crisp Infinite Vector Export */}
      <button
        type="button"
        onClick={handleDownloadSvg}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-800 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-100 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300"
      >
        <Download className="h-3.5 w-3.5" />
        Export Crisp Vector SVG
      </button>
    </div>
  );
}
