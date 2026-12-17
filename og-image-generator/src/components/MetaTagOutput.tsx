/**
 * @module MetaTagOutput
 * @description Live meta tag code output panel with HTML `<head>` / Next.js App Router
 * format switching, crawler validation banners, and one-click clipboard copy.
 */
import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Code2, Copy } from 'lucide-react';
import { copyTextToClipboard } from '../lib/export';
import {
  generateHtmlMetaTags,
  generateNextJsMetadata,
  inspectMetaTags,
} from '../lib/metaTags';
import type { CardConfig, MetaConfig, MetaFormat } from '../types/socialCard';

/** Props accepted by {@link MetaTagOutput}. */
interface MetaTagOutputProps {
  /** Card copy and brand settings used for `og:title`, `og:description`, and `og:site_name` fallbacks. */
  card: CardConfig;
  /** Publishing URLs, site name, alt text, and X handle configuration. */
  meta: MetaConfig;
  /** Navigates the left-hand editor to the `'meta'` tab when URLs have not been customized yet. */
  onEditMetaUrls: () => void;
}

/**
 * Displays crawler warnings and ready-to-paste Open Graph / X Card snippets in HTML or Next.js format.
 */
export function MetaTagOutput({ card, meta, onEditMetaUrls }: MetaTagOutputProps) {
  const [format, setFormat] = useState<MetaFormat>('html');
  const [copied, setCopied] = useState(false);

  const inspection = useMemo(() => inspectMetaTags(card, meta), [card, meta]);

  const codeSnippet = useMemo(
    () =>
      format === 'html'
        ? generateHtmlMetaTags(card, meta)
        : generateNextJsMetadata(card, meta),
    [format, card, meta]
  );

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(codeSnippet);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const hasCustomUrls = Boolean(meta.pageUrl.trim() || meta.imageUrl.trim());

  return (
    <section className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-xs sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/75">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 text-indigo-500" />
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Meta Tags
          </h2>
          {!hasCustomUrls && (
            <button
              type="button"
              onClick={onEditMetaUrls}
              className="text-[11px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              Set your URLs →
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-zinc-100 p-0.5 dark:bg-zinc-950">
            <button
              type="button"
              onClick={() => setFormat('html')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                format === 'html'
                  ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              HTML
            </button>
            <button
              type="button"
              onClick={() => setFormat('nextjs')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                format === 'nextjs'
                  ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              Next.js
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {inspection.warnings.length > 0 && (
        <div className="mb-3 space-y-1 rounded-xl border border-amber-200 bg-amber-50/80 p-2.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
          {inspection.warnings.map((warn) => (
            <div key={warn} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{warn}</span>
            </div>
          ))}
        </div>
      )}

      <pre className="max-h-60 overflow-x-auto overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-950 p-3.5 font-mono text-[11px] leading-relaxed text-zinc-100 dark:border-zinc-800">
        <code>{codeSnippet}</code>
      </pre>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
        <span>
          <strong className="text-zinc-700 dark:text-zinc-300">1.</strong> Download PNG
        </span>
        <span>
          <strong className="text-zinc-700 dark:text-zinc-300">2.</strong> Upload to{' '}
          <code className="font-mono">/public/og-image.png</code>
        </span>
        <span>
          <strong className="text-zinc-700 dark:text-zinc-300">3.</strong> Paste into{' '}
          <code className="font-mono">{format === 'html' ? '<head>' : 'layout.tsx'}</code>
        </span>
      </div>
    </section>
  );
}
