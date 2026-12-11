/**
 * @module ByoAiDrawer
 *
 * Role in app pipeline:
 *   Zero-API-cost "Bring Your Own AI" workflow modal. Injects an optional user topic into
 *   `BYO_AI_PROMPT_TEMPLATE`, copies the structured Markdown prompt to clipboard for external
 *   ChatGPT/Claude generation, and parses pasted LLM Markdown responses directly into slides via
 *   `parseMarkdownOutlineToSlides`.
 *
 * Inputs / Outputs:
 *   - Reads `ui.byoAiOpen` from `useCarouselStore`.
 *   - Writes formatted prompt to `navigator.clipboard` and commits parsed slides via `replaceSlides`.
 *
 * Critical Invariants & Gotchas:
 *   - Placeholder string `'[INSERT YOUR TOPIC OR PASTE DRAFT NOTES HERE]'` must stay synchronized
 *     with `BYO_AI_PROMPT_TEMPLATE` in `presets/starterDeck.ts` for topic substitution to work.
 *   - Clipboard write errors (e.g., restricted iframe permissions) are swallowed silently rather than
 *     throwing unhandled promise rejections.
 */

import { Check, Copy, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { parseMarkdownOutlineToSlides } from '../../engine/parsers';
import { BYO_AI_PROMPT_TEMPLATE } from '../../presets/starterDeck';
import { useCarouselStore } from '../../state/store';

/**
 * Modal assistant guiding users through prompting an external LLM and importing the returned slides.
 */
export function ByoAiDrawer() {
  const open = useCarouselStore((s) => s.ui.byoAiOpen);
  const replaceSlides = useCarouselStore((s) => s.replaceSlides);
  const setUi = useCarouselStore((s) => s.setUi);

  const [topic, setTopic] = useState('');
  const [aiResponse, setAiResponse] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  if (!open) return null;

  // Interpolate user topic into the prompt template placeholder when non-empty.
  const builtPrompt = topic.trim()
    ? BYO_AI_PROMPT_TEMPLATE.replace('[INSERT YOUR TOPIC OR PASTE DRAFT NOTES HERE]', topic.trim())
    : BYO_AI_PROMPT_TEMPLATE;

  // Parse pasted LLM Markdown output continuously so slide count updates live.
  const parsedSlides = parseMarkdownOutlineToSlides(aiResponse);

  /** Copies the assembled prompt to clipboard and flashes temporary confirmation state. */
  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(builtPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore unavailable clipboard
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div
        className="w-full max-w-xl rounded-2xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--surface-panel)',
          border: '1px solid var(--border-strong)',
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
            <h2 className="text-sm font-bold">Generate with Your Own ChatGPT / Claude ($0 Cost)</h2>
          </div>
          <button
            type="button"
            aria-label="Close BYO AI modal"
            onClick={() => setUi({ byoAiOpen: false })}
            className="rounded-lg p-1.5 hover:opacity-80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label
              htmlFor="byo-ai-topic"
              className="mb-1 block text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              1. Optional Topic or Rough Notes (inserted cleanly into prompt)
            </label>
            <input
              id="byo-ai-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. 5 lessons scaling our B2B micro-SaaS to $10k MRR"
              className="studio-focus h-8 w-full rounded-lg px-2.5 text-xs"
              style={{
                backgroundColor: 'var(--surface-canvas)',
                border: '1px solid var(--border-hairline)',
              }}
            />
          </div>

          <button
            type="button"
            onClick={handleCopyPrompt}
            className="studio-focus flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition hover:opacity-95"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
            }}
          >
            {copiedPrompt ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>
              {copiedPrompt
                ? 'Copied Prompt! Paste in ChatGPT or Claude'
                : 'Copy Carousel Prompt (ChatGPT / Claude Ready)'}
            </span>
          </button>

          <div>
            <label
              htmlFor="byo-ai-paste"
              className="mb-1 block text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              2. Paste AI Markdown Output Below
            </label>
            <textarea
              id="byo-ai-paste"
              rows={8}
              value={aiResponse}
              onChange={(e) => setAiResponse(e.target.value)}
              placeholder="Paste the generated --- slides response here..."
              className="font-mono-num studio-focus w-full resize-none rounded-xl p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--surface-canvas)',
                border: '1px solid var(--border-hairline)',
              }}
            />
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Ready: <strong>{parsedSlides.length}</strong> slides parsed
          </span>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setUi({ byoAiOpen: false })}
              className="rounded-lg px-3 py-1.5 text-xs font-medium"
              style={{ backgroundColor: 'var(--surface-raised)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={parsedSlides.length === 0}
              onClick={() => {
                replaceSlides(parsedSlides);
                setUi({ byoAiOpen: false });
              }}
              className="rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-foreground)',
              }}
            >
              Build Slides
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
