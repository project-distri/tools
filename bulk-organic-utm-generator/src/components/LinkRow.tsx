/**
 * @module components/LinkRow
 * @description Single generated UTM link card displaying group badge, UTM breakdown chips,
 * syntax-tinted clickable URL preview (`originAndPath`, `preservedQuery`, `utmQuery`, `hash`),
 * GA4 length warnings, and inline `utm_content` / `utm_term` override controls.
 */

import { useState } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, Pencil, RotateCcw } from 'lucide-react';
import { GROUP_META } from '../data/channels';
import { copyTextToClipboard } from '../lib/export';
import type { GeneratedUtmLink, RowOverride } from '../types/utm';

/** Props accepted by `LinkRow`. */
interface LinkRowProps {
  /** Resolved UTM link row to display. */
  link: GeneratedUtmLink;
  /** Optional raw override object stored for `link.id` (preserves un-sanitized cursor text while typing). */
  override?: RowOverride;
  /** Updates or clears (`null`) the row-level parameter override. */
  onUpdateOverride: (id: string, next: RowOverride | null) => void;
}

/**
 * Interactive result card for one generated UTM link with click-to-copy URL box,
 * external test link, GA4 parameter warnings, and inline override editor.
 */
export function LinkRow({ link, override, onUpdateOverride }: LinkRowProps) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(link.rawUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  const groupMeta = GROUP_META[link.group];

  return (
    <article className="group rounded-2xl border border-zinc-200/90 bg-white p-3.5 shadow-2xs transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900/75 dark:hover:border-zinc-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${groupMeta.badgeClass}`}
          >
            {link.groupLabel}
          </span>
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            {link.label}
          </span>
          {link.isOverridden && (
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300">
              edited
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEditing((prev) => !prev)}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-xs transition ${
              editing
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                : 'border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
            title="Customize utm_content / utm_term for this link"
            aria-label={`Edit parameters for ${link.label}`}
          >
            <Pencil className="h-3 w-3" />
          </button>

          <a
            href={link.rawUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-500 transition hover:border-zinc-300 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-200"
            title="Test link in new tab"
            aria-label={`Open ${link.label} link in new tab`}
          >
            <ExternalLink className="h-3 w-3" />
          </a>

          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Compact UTM breakdown chips */}
      <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px]">
        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          src:{link.utmSource || '—'}
        </span>
        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          med:{link.utmMedium || '—'}
        </span>
        {link.utmCampaign && (
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            cmp:{link.utmCampaign}
          </span>
        )}
        {link.utmContent && (
          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            cnt:{link.utmContent}
          </span>
        )}
        {link.utmTerm && (
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            trm:{link.utmTerm}
          </span>
        )}
      </div>

      {/* Syntax-tinted URL display */}
      <button
        type="button"
        onClick={handleCopy}
        title="Click to copy full URL"
        className="mt-2.5 block w-full cursor-pointer rounded-lg border border-zinc-200/80 bg-zinc-50 px-3 py-2 text-left font-mono text-[11px] leading-relaxed break-all transition hover:border-indigo-300 hover:bg-zinc-100/70 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-indigo-800 dark:hover:bg-zinc-900/90"
      >
        <span className="text-zinc-800 dark:text-zinc-200">{link.segments.originAndPath}</span>
        {link.segments.preservedQuery && (
          <span className="text-sky-600 dark:text-sky-400">{link.segments.preservedQuery}</span>
        )}
        {link.segments.utmQuery && (
          <span className="font-medium text-indigo-600 dark:text-indigo-400">
            {link.segments.utmQuery}
          </span>
        )}
        {link.segments.hash && (
          <span className="font-medium text-violet-600 dark:text-violet-400">
            {link.segments.hash}
          </span>
        )}
      </button>

      {link.warnings.length > 0 && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{link.warnings.join(' · ')}</span>
        </div>
      )}

      {editing && (
        <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5 sm:grid-cols-12 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="sm:col-span-5">
            <label
              htmlFor={`override-content-${link.id}`}
              className="mb-1 block text-[10px] font-medium text-zinc-500"
            >
              Override utm_content
            </label>
            <input
              id={`override-content-${link.id}`}
              name="overrideUtmContent"
              type="text"
              // Bind inputs to raw `override` values while editing so trailing spaces/punctuation remain editable until sanitized in the generated URL.
              value={override?.utmContent ?? link.utmContent}
              onChange={(e) =>
                onUpdateOverride(link.id, {
                  ...override,
                  utmContent: e.target.value,
                })
              }
              className="w-full rounded border border-zinc-200 bg-white px-2 py-1 font-mono text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>
          <div className="sm:col-span-5">
            <label
              htmlFor={`override-term-${link.id}`}
              className="mb-1 block text-[10px] font-medium text-zinc-500"
            >
              Override utm_term
            </label>
            <input
              id={`override-term-${link.id}`}
              name="overrideUtmTerm"
              type="text"
              value={override?.utmTerm ?? link.utmTerm}
              onChange={(e) =>
                onUpdateOverride(link.id, {
                  ...override,
                  utmTerm: e.target.value,
                })
              }
              placeholder="optional"
              className="w-full rounded border border-zinc-200 bg-white px-2 py-1 font-mono text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="button"
              onClick={() => onUpdateOverride(link.id, null)}
              disabled={!link.isOverridden}
              className="inline-flex w-full items-center justify-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
