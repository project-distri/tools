/**
 * @module CodeEditorDrawer
 * Contextual editor drawer mounted beneath `TopActionBar` when `doc.mode === 'code'`.
 *
 * Role in app pipeline:
 * - Edits `doc.codeBlock` properties (language grammar, Shiki syntax theme, window title,
 *   line numbers, font size in px, highlighted lines, diff-added lines, and source text).
 * - State mutations in `useStudioStore` trigger `App.tsx`'s effect to re-tokenize via Shiki
 *   (`tokenizeCodeSnippet`), apply optional secret redaction (`redactCodeSecrets`), and rasterize
 *   `codeCanvas` for `StageCanvas` / `exportPipeline`, or serialize selectable vector `<tspan>`
 *   SVG via `onExportVectorSvg`.
 *
 * Critical Invariants & Gotchas:
 * - Highlight and diff line inputs (`Focus: 7,8`, `+Diff: 9,10`) deliberately use `defaultValue`
 *   plus `onBlur` instead of controlled `value` + `onChange`, so intermediate comma-separated
 *   keystrokes (like trailing commas `"7, "`) aren't wiped by `parseLineList` mid-typing.
 * - `id="studio-code-textarea"` is an editable `<textarea>`, so global hotkeys in `App.tsx`
 *   skip it automatically via `isEditableOrSelectionActive`.
 */
import { useState } from 'react';
import { ChevronDown, ChevronUp, Code2, Download, ShieldAlert } from 'lucide-react';
import { CODE_LANGUAGES, CODE_THEMES } from '../engine/codeRenderer';
import { useStudioStore } from '../state/store';

/** Props for {@link CodeEditorDrawer}. */
interface CodeEditorDrawerProps {
  /** Whether secret tokens (API keys/bearer strings) are masked inside Shiki token runs. */
  redactCodeSecrets: boolean;
  /** Toggles `redactCodeSecrets` in `App.tsx`, re-rendering the rasterized `codeCanvas`. */
  onToggleRedactCodeSecrets: () => void;
  /** Triggers direct SVG download containing crisp `<tspan>` selectable text nodes. */
  onExportVectorSvg: () => void;
}

/**
 * Parses a comma-separated string of 1-based line numbers into positive integers.
 *
 * @param raw - User input string (e.g., `"7, 8, 12"`).
 * @returns Filtered array of strictly positive integer line indices (1-based).
 */
function parseLineList(raw: string): number[] {
  return raw
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

/**
 * Code-to-Image configuration bar and expandable source code `<textarea>`.
 */
export function CodeEditorDrawer({
  redactCodeSecrets,
  onToggleRedactCodeSecrets,
  onExportVectorSvg,
}: CodeEditorDrawerProps) {
  const codeBlock = useStudioStore((s) => s.codeBlock);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const [editorExpanded, setEditorExpanded] = useState(true);

  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-xs"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex items-center gap-1.5 font-medium">
        <Code2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
        <span>Code Studio</span>
      </div>

      {/* Shiki grammar language selector */}
      <select
        id="studio-code-lang"
        name="codeLanguage"
        value={codeBlock.language}
        onChange={(e) =>
          updateDoc((d) => {
            d.codeBlock.language = e.target.value;
          })
        }
        aria-label="Code language"
        className="studio-focus h-7 rounded-md px-2 text-xs"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {CODE_LANGUAGES.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>

      {/* Shiki syntax theme selector */}
      <select
        id="studio-code-theme"
        name="codeTheme"
        value={codeBlock.theme}
        onChange={(e) =>
          updateDoc((d) => {
            d.codeBlock.theme = e.target.value;
          })
        }
        aria-label="Syntax theme"
        className="studio-focus h-7 rounded-md px-2 text-xs"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {CODE_THEMES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>

      {/* Filename displayed in the code window tab/header */}
      <input
        type="text"
        value={codeBlock.title}
        onChange={(e) =>
          updateDoc((d) => {
            d.codeBlock.title = e.target.value;
          })
        }
        placeholder="filename.ts"
        aria-label="Window filename"
        className="studio-focus h-7 w-28 rounded-md px-2 font-mono text-[11px]"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      />

      {/* Toggle line gutter numbers */}
      <button
        type="button"
        onClick={() =>
          updateDoc((d) => {
            d.codeBlock.lineNumbers = !d.codeBlock.lineNumbers;
          })
        }
        aria-pressed={codeBlock.lineNumbers}
        className="studio-focus h-7 rounded-md px-2 text-[11px] font-medium"
        style={{
          backgroundColor: codeBlock.lineNumbers ? 'var(--accent-primary)' : 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: codeBlock.lineNumbers ? 'var(--accent-foreground)' : 'var(--text-secondary)',
        }}
      >
        # Lines
      </button>

      {/* Base monospace font size in px before canvas/export scaling */}
      <select
        id="studio-code-fontsize"
        name="codeFontSize"
        value={codeBlock.fontSize}
        onChange={(e) =>
          updateDoc((d) => {
            d.codeBlock.fontSize = Number(e.target.value);
          })
        }
        aria-label="Code font size"
        className="studio-focus h-7 rounded-md px-1.5 font-mono text-[11px]"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {[12, 13, 14, 15, 16, 18, 20, 22].map((sz) => (
          <option key={sz} value={sz}>
            {sz}px
          </option>
        ))}
      </select>

      {/* Uncontrolled onBlur line-list inputs preserve trailing commas while the user types */}
      <input
        type="text"
        defaultValue={codeBlock.highlightLines.join(',')}
        onBlur={(e) =>
          updateDoc((d) => {
            d.codeBlock.highlightLines = parseLineList(e.target.value);
          })
        }
        placeholder="Focus: 7,8"
        title="Focused highlight line numbers (comma-separated)"
        className="studio-focus h-7 w-24 rounded-md px-2 font-mono text-[11px]"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      />

      <input
        type="text"
        defaultValue={codeBlock.diffAddedLines.join(',')}
        onBlur={(e) =>
          updateDoc((d) => {
            d.codeBlock.diffAddedLines = parseLineList(e.target.value);
          })
        }
        placeholder="+Diff: 9,10"
        title="Green diff added lines (comma-separated)"
        className="studio-focus h-7 w-24 rounded-md px-2 font-mono text-[11px]"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--status-success)',
        }}
      />

      <input
        id="studio-code-diff-removed"
        name="codeDiffRemoved"
        type="text"
        defaultValue={codeBlock.diffRemovedLines.join(',')}
        onBlur={(e) =>
          updateDoc((d) => {
            d.codeBlock.diffRemovedLines = parseLineList(e.target.value);
          })
        }
        placeholder="-Diff: 4,5"
        title="Red diff removed lines (comma-separated)"
        className="studio-focus h-7 w-24 rounded-md px-2 font-mono text-[11px]"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--status-danger)',
        }}
      />

      {/* Token-level regex secret masking & crisp vector SVG export */}
      <button
        type="button"
        onClick={onToggleRedactCodeSecrets}
        aria-pressed={redactCodeSecrets}
        className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
        style={{
          backgroundColor: redactCodeSecrets ? 'rgba(52, 211, 153, 0.16)' : 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: redactCodeSecrets ? 'var(--status-success)' : 'var(--text-secondary)',
        }}
        title="Automatically mask Stripe/AWS/OpenAI/GitHub tokens directly in Shiki output"
      >
        <ShieldAlert className="h-3 w-3" />
        <span>Mask Secrets</span>
      </button>

      <button
        type="button"
        onClick={onExportVectorSvg}
        className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        <Download className="h-3 w-3" />
        <span>Vector SVG</span>
      </button>

      <button
        type="button"
        onClick={() => setEditorExpanded((v) => !v)}
        className="studio-focus ml-auto inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-secondary)',
        }}
      >
        {editorExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        <span>{editorExpanded ? 'Collapse Editor' : 'Edit Code'}</span>
      </button>

      {/* Collapsible full-width multi-line code snippet editor */}
      {editorExpanded && (
        <div className="w-full pt-1">
          <textarea
            value={codeBlock.code}
            onChange={(e) =>
              updateDoc((d) => {
                d.codeBlock.code = e.target.value;
              })
            }
            id="studio-code-textarea"
            name="codeSource"
            rows={4}
            spellCheck={false}
            aria-label="Source code snippet"
            className="studio-focus w-full resize-y rounded-lg p-2 font-mono text-[11px] leading-relaxed"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
      )}
    </div>
  );
}
