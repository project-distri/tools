/**
 * @module components/OutputWorkbench
 * @description Right-rail live output toolbar, channel group filter bar, empty-state prompts,
 * split-button multi-format Copy All menu (`urls`, `markdown`, `tsv`), CSV export trigger,
 * and list of interactive `LinkRow` cards.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Link2,
  Sparkles,
} from 'lucide-react';
import { GROUP_META } from '../data/channels';
import { copyTextToClipboard, downloadCsv, formatCopyAll } from '../lib/export';
import type {
  ChannelGroupId,
  CopyFormat,
  GeneratedUtmLink,
  ParsedUrlResult,
  RowOverride,
} from '../types/utm';
import { LinkRow } from './LinkRow';

/** Props accepted by `OutputWorkbench`. */
interface OutputWorkbenchProps {
  /** Ordered generated UTM links produced by `generateAllLinks`. */
  links: GeneratedUtmLink[];
  /** Destination URL inspection status controlling the empty-URL prompt. */
  parsedUrl: ParsedUrlResult;
  /** Sanitized campaign slug passed as the default filename prefix for CSV downloads. */
  sanitizedCampaign: string;
  /** Active per-row overrides keyed by generated link `id`. */
  rowOverrides: Record<string, RowOverride>;
  /** Transient focus ring highlight triggered by the left-rail Generate CTA. */
  highlightFlash: boolean;
  onUpdateOverride: (id: string, next: RowOverride | null) => void;
  onLoadExample: () => void;
  onSelectStarterChannels: () => void;
}

/** Labels and helper hints rendered inside the Copy All format dropdown. */
const COPY_FORMAT_LABELS: Record<CopyFormat, { label: string; hint: string }> = {
  urls: { label: 'Plain URLs (one per line)', hint: 'Ready for notes or schedulers' },
  markdown: { label: 'Markdown List', hint: 'Ready for Notion / Linear docs' },
  tsv: { label: 'Spreadsheet TSV', hint: 'Paste directly into Google Sheets / Excel' },
};

/**
 * Live output workbench rendering filtered generated links, Copy All format switcher,
 * RFC-4180 CSV export, and guided empty states.
 */
export function OutputWorkbench({
  links,
  parsedUrl,
  sanitizedCampaign,
  rowOverrides,
  highlightFlash,
  onUpdateOverride,
  onLoadExample,
  onSelectStarterChannels,
}: OutputWorkbenchProps) {
  const [activeFilter, setActiveFilter] = useState<'all' | ChannelGroupId>('all');
  const [copyFormat, setCopyFormat] = useState<CopyFormat>('urls');
  const [showFormatMenu, setShowFormatMenu] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const formatMenuRef = useRef<HTMLDivElement>(null);

  // Dismiss the Copy All dropdown on outside pointer clicks or Escape without leaking listeners.
  useEffect(() => {
    if (!showFormatMenu) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (formatMenuRef.current && !formatMenuRef.current.contains(event.target as Node)) {
        setShowFormatMenu(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowFormatMenu(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showFormatMenu]);

  const availableGroups = useMemo(() => {
    const groups = new Set<ChannelGroupId>();
    for (const link of links) {
      groups.add(link.group);
    }
    return Array.from(groups);
  }, [links]);

  // Auto-fall back to `'all'` when the currently selected filter tab no longer has any links.
  const effectiveFilter =
    activeFilter !== 'all' && !availableGroups.includes(activeFilter) ? 'all' : activeFilter;

  const visibleLinks = useMemo(() => {
    if (effectiveFilter === 'all') {
      return links;
    }
    return links.filter((link) => link.group === effectiveFilter);
  }, [links, effectiveFilter]);

  const handleCopyAll = async (format: CopyFormat = copyFormat) => {
    if (visibleLinks.length === 0) return;
    const text = formatCopyAll(visibleLinks, format);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedAll(true);
      setShowFormatMenu(false);
      window.setTimeout(() => setCopiedAll(false), 1800);
    }
  };

  const handleExportCsv = () => {
    if (visibleLinks.length === 0) return;
    downloadCsv(visibleLinks, sanitizedCampaign);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div
        className={`rounded-2xl border bg-white p-3.5 shadow-sm transition sm:p-4 dark:bg-zinc-900/75 ${
          highlightFlash
            ? 'border-indigo-500 ring-2 ring-indigo-500/25 dark:border-indigo-400'
            : 'border-zinc-200/90 dark:border-zinc-800'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
              <span>{visibleLinks.length}</span>
              <span>Link{visibleLinks.length === 1 ? '' : 's'} Ready</span>
            </span>

            {visibleLinks.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Clean URLs
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Copy All Split Button */}
            <div ref={formatMenuRef} className="relative inline-flex">
              <button
                type="button"
                disabled={visibleLinks.length === 0}
                onClick={() => handleCopyAll(copyFormat)}
                className={`inline-flex items-center gap-1.5 rounded-l-lg px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  copiedAll
                    ? 'bg-emerald-600 text-white'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600'
                }`}
              >
                {copiedAll ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copied {visibleLinks.length}!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>
                      {effectiveFilter === 'all' ? 'Copy All' : `Copy ${visibleLinks.length}`} (
                      {copyFormat === 'urls' ? 'URLs' : copyFormat.toUpperCase()})
                    </span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={visibleLinks.length === 0}
                onClick={() => setShowFormatMenu((prev) => !prev)}
                aria-label="Choose Copy All format"
                className="inline-flex items-center rounded-r-lg border-l border-indigo-500 bg-indigo-600 px-2 py-1.5 text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-indigo-400 dark:bg-indigo-500 dark:hover:bg-indigo-600"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>

              {showFormatMenu && (
                <div className="absolute top-full right-0 z-20 mt-1.5 w-64 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
                  {(Object.keys(COPY_FORMAT_LABELS) as CopyFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => {
                        setCopyFormat(fmt);
                        void handleCopyAll(fmt);
                      }}
                      className={`flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition ${
                        copyFormat === fmt
                          ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/70 dark:text-indigo-100'
                          : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span className="text-xs font-semibold">
                        {COPY_FORMAT_LABELS[fmt].label}
                      </span>
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {COPY_FORMAT_LABELS[fmt].hint}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={visibleLinks.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 transition hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Channel Filter Tabs */}
        {availableGroups.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-zinc-100 pt-3 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                effectiveFilter === 'all'
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700'
              }`}
            >
              All ({links.length})
            </button>
            {availableGroups.map((group) => {
              const count = links.filter((l) => l.group === group).length;
              return (
                <button
                  key={group}
                  type="button"
                  onClick={() => setActiveFilter(group)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                    effectiveFilter === group
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700'
                  }`}
                >
                  {GROUP_META[group].shortLabel} ({count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty states vs Link rows */}
      {!parsedUrl.isValid ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white/80 p-8 text-center dark:border-zinc-700 dark:bg-zinc-900/40">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
            <Link2 className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Paste one URL to generate your launch links
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            Your existing query parameters and <code className="font-mono">#hash</code> links stay
            intact while every channel gets clean campaign tags.
          </p>
          <button
            type="button"
            onClick={onLoadExample}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Load Example Launch</span>
          </button>
        </div>
      ) : links.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white/80 p-8 text-center dark:border-zinc-700 dark:bg-zinc-900/40">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            No organic channels selected
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
            Pick subreddits, X placements, Show HN, or Email on the left—or restore the starter
            launch pack.
          </p>
          <button
            type="button"
            onClick={onSelectStarterChannels}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
          >
            <span>Select Starter Channels</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Legend for URL color segments */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span>Click any link row to copy immediately</span>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-500" />
                preserved ?query
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-indigo-500" />
                utm_* tags
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-violet-500" />
                preserved #hash
              </span>
            </div>
          </div>

          {visibleLinks.map((link) => (
            <LinkRow
              key={link.id}
              link={link}
              override={rowOverrides[link.id]}
              onUpdateOverride={onUpdateOverride}
            />
          ))}
        </div>
      )}
    </div>
  );
}
