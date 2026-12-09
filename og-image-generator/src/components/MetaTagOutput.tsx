import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Code2, Copy } from 'lucide-react';
import { copyTextToClipboard } from '../lib/export';
import {
  generateHtmlMetaTags,
  generateNextJsMetadata,
  inspectMetaTags,
} from '../lib/metaTags';
import type { CardConfig, MetaConfig, MetaFormat } from '../types/socialCard';

interface MetaTagOutputProps {
  card: CardConfig;
  meta: MetaConfig;
  onMetaChange: (next: MetaConfig) => void;
}

export function MetaTagOutput({ card, meta, onMetaChange }: MetaTagOutputProps) {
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

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 text-indigo-500" />
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Ready-to-Paste Meta Tags
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
            <button
              type="button"
              onClick={() => setFormat('html')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                format === 'html'
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              HTML &lt;head&gt;
            </button>
            <button
              type="button"
              onClick={() => setFormat('nextjs')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                format === 'nextjs'
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              Next.js Metadata
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-indigo-600 text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600'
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
                <span>Copy Tags</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Meta URL & Social Handles */}
      <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label
            htmlFor="meta-page-url"
            className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
          >
            Canonical Page URL (og:url)
          </label>
          <input
            id="meta-page-url"
            name="metaPageUrl"
            type="text"
            value={meta.pageUrl}
            onChange={(e) => onMetaChange({ ...meta, pageUrl: e.target.value })}
            placeholder="https://yourdomain.com"
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 font-mono text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:bg-zinc-950"
          />
        </div>

        <div>
          <label
            htmlFor="meta-image-url"
            className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
          >
            Hosted Image URL (og:image — must be https://)
          </label>
          <input
            id="meta-image-url"
            name="metaImageUrl"
            type="text"
            value={meta.imageUrl}
            onChange={(e) => onMetaChange({ ...meta, imageUrl: e.target.value })}
            placeholder="https://yourdomain.com/og-image.png"
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 font-mono text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:bg-zinc-950"
          />
        </div>

        <div>
          <label
            htmlFor="meta-site-name"
            className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
          >
            Site Name (og:site_name)
          </label>
          <input
            id="meta-site-name"
            name="metaSiteName"
            type="text"
            value={meta.siteName}
            onChange={(e) => onMetaChange({ ...meta, siteName: e.target.value })}
            placeholder="DistriDash"
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:bg-zinc-950"
          />
        </div>

        <div>
          <label
            htmlFor="meta-twitter-handle"
            className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
          >
            X Handle (twitter:creator, optional)
          </label>
          <input
            id="meta-twitter-handle"
            name="metaTwitterHandle"
            type="text"
            value={meta.twitterHandle}
            onChange={(e) => onMetaChange({ ...meta, twitterHandle: e.target.value })}
            placeholder="@founder"
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 font-mono text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:bg-zinc-950"
          />
        </div>
      </div>

      {/* Guardrail warnings */}
      {inspection.warnings.length > 0 && (
        <div className="mb-3 space-y-1 rounded-lg border border-amber-200 bg-amber-50/80 p-2.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
          {inspection.warnings.map((warn) => (
            <div key={warn} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{warn}</span>
            </div>
          ))}
        </div>
      )}

      {/* Code Snippet */}
      <pre className="max-h-72 overflow-x-auto overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-950 p-3.5 font-mono text-[11px] leading-relaxed text-zinc-100 dark:border-zinc-800">
        <code>{codeSnippet}</code>
      </pre>

      {/* 3-Step Deployment Tip */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
        <span>
          <strong className="text-zinc-700 dark:text-zinc-300">1.</strong> Download PNG
        </span>
        <span>
          <strong className="text-zinc-700 dark:text-zinc-300">2.</strong> Upload to{' '}
          <code className="font-mono">/public/og-image.png</code>
        </span>
        <span>
          <strong className="text-zinc-700 dark:text-zinc-300">3.</strong> Paste tags into{' '}
          <code className="font-mono">{format === 'html' ? '<head>' : 'layout.tsx'}</code>
        </span>
      </div>
    </section>
  );
}
