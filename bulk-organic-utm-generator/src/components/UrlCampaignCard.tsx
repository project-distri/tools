/**
 * @module components/UrlCampaignCard
 * @description Step 1 configuration card handling destination URL entry with live query/hash
 * inspection badges, GA4-sanitized `utm_campaign` / `utm_term` inputs, and collapsible
 * Advanced Formatting Options.
 */

import { useState, type RefObject } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Hash,
  Link2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { GA4_MAX_PARAM_LENGTH, sanitizeUtmValue } from '../lib/sanitize';
import type { ParsedUrlResult, SanitizeOptions } from '../types/utm';

/** Props accepted by `UrlCampaignCard`. */
interface UrlCampaignCardProps {
  /** Controlled raw destination URL string. */
  destinationUrl: string;
  /** Controlled raw campaign input prior to sanitization. */
  campaign: string;
  /** Controlled optional default `utm_term` applied to rows without row-level overrides. */
  globalTerm: string;
  /** Global sanitization, source/medium, collision policy, and variant expansion options. */
  options: SanitizeOptions;
  /** Live inspection metadata produced by `inspectDestinationUrl`. */
  parsedUrl: ParsedUrlResult;
  /** Ref attached to the destination URL input so "Generate" can focus invalid/empty URLs. */
  urlInputRef: RefObject<HTMLInputElement | null>;
  onDestinationUrlChange: (value: string) => void;
  onCampaignChange: (value: string) => void;
  onGlobalTermChange: (value: string) => void;
  onOptionsChange: (next: SanitizeOptions) => void;
}

/**
 * Step 1 input panel for configuring the destination URL, global `utm_campaign` / `utm_term`,
 * and advanced formatting/collision behavior.
 */
export function UrlCampaignCard({
  destinationUrl,
  campaign,
  globalTerm,
  options,
  parsedUrl,
  urlInputRef,
  onDestinationUrlChange,
  onCampaignChange,
  onGlobalTermChange,
  onOptionsChange,
}: UrlCampaignCardProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Mirror `generateAllLinks` sanitization locally for immediate field-level preview and >100 char warning.
  const sanitizedCampaign = sanitizeUtmValue(campaign, {
    separator: options.separator,
    lowercase: options.lowercase,
  });

  const sanitizedTerm = sanitizeUtmValue(globalTerm, {
    separator: options.separator,
    lowercase: options.lowercase,
  });

  const campaignWasModified = Boolean(campaign.trim()) && campaign.trim() !== sanitizedCampaign;
  const campaignTooLong = sanitizedCampaign.length > GA4_MAX_PARAM_LENGTH;

  return (
    <section className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/75">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
            1
          </span>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Destination &amp; Campaign
          </h2>
        </div>
        <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
          Auto-cleans spaces &amp; casing
        </span>
      </div>

      {/* Destination URL */}
      <div className="space-y-1.5">
        <label
          htmlFor="destination-url-input"
          className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
        >
          Destination URL
        </label>
        <div className="relative">
          <Link2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            ref={urlInputRef}
            id="destination-url-input"
            type="text"
            inputMode="url"
            spellCheck={false}
            value={destinationUrl}
            onChange={(e) => onDestinationUrlChange(e.target.value)}
            placeholder="https://yourdomain.com/?ref=launch#pricing"
            className={`w-full rounded-xl border bg-zinc-50/70 py-2 pr-8 pl-9 font-mono text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:bg-white focus:ring-2 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950 ${
              parsedUrl.error
                ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20 dark:border-rose-700'
                : 'border-zinc-200 focus:border-indigo-500 focus:ring-indigo-500/20 dark:border-zinc-800 dark:focus:border-indigo-500'
            }`}
          />
          {destinationUrl && (
            <button
              type="button"
              onClick={() => onDestinationUrlChange('')}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              aria-label="Clear URL"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Live URL inspection pills */}
        {parsedUrl.error && (
          <p className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{parsedUrl.error}</span>
          </p>
        )}

        {parsedUrl.isValid && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              {parsedUrl.hasAutoProtocol ? 'Auto https://' : 'Valid URL'}
            </span>

            {parsedUrl.preservedQueryKeys.length > 0 && (
              <span className="inline-flex items-center rounded-md bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-medium text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                Query preserved ({parsedUrl.preservedQueryKeys.map((k) => `?${k}`).join(', ')})
              </span>
            )}

            {parsedUrl.hasHash && (
              <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 font-mono text-[11px] font-medium text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                <Hash className="h-2.5 w-2.5" />
                Hash preserved ({parsedUrl.hashValue})
              </span>
            )}

            {parsedUrl.existingUtmKeys.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                {options.existingUtmPolicy === 'overwrite'
                  ? `Replacing existing ${parsedUrl.existingUtmKeys.join(', ')}`
                  : `Keeping existing ${parsedUrl.existingUtmKeys.join(', ')}`}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Campaign + Optional utm_term */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
        <div className="sm:col-span-7">
          <label
            htmlFor="campaign-input"
            className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Campaign Name <span className="font-normal text-zinc-400">(utm_campaign)</span>
          </label>
          <input
            id="campaign-input"
            type="text"
            value={campaign}
            onChange={(e) => onCampaignChange(e.target.value)}
            placeholder="e.g. V2 Launch Week"
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-zinc-500 dark:text-zinc-400">Preview:</span>
            {sanitizedCampaign ? (
              <code
                className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                  campaignTooLong
                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200'
                }`}
              >
                utm_campaign={sanitizedCampaign}
              </code>
            ) : (
              <span className="text-zinc-400 italic dark:text-zinc-500">
                optional (omitted if blank)
              </span>
            )}
            {campaignWasModified && sanitizedCampaign && (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                Auto-cleaned
              </span>
            )}
            {campaignTooLong && (
              <span className="text-[10px] text-amber-600 dark:text-amber-400">
                &gt;100 chars
              </span>
            )}
          </div>
        </div>

        <div className="sm:col-span-5">
          <label
            htmlFor="term-input"
            className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Default Term <span className="font-normal text-zinc-400">(optional)</span>
          </label>
          <input
            id="term-input"
            type="text"
            value={globalTerm}
            onChange={(e) => onGlobalTermChange(e.target.value)}
            placeholder="e.g. founder-story"
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
          />
          {sanitizedTerm && (
            <p className="mt-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              utm_term={sanitizedTerm}
            </p>
          )}
        </div>
      </div>

      {/* Collapsible Advanced Options */}
      <div className="mt-4 border-t border-zinc-100 pt-3 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
        >
          {showAdvanced ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <SlidersHorizontal className="h-3 w-3" />
          <span>Advanced Formatting Options</span>
        </button>

        {showAdvanced && (
          <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-3 text-xs sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div>
              <span className="mb-1.5 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Word Separator
              </span>
              <div className="flex rounded-md border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                {(['-', '_'] as const).map((sep) => (
                  <button
                    key={sep}
                    type="button"
                    onClick={() => onOptionsChange({ ...options, separator: sep })}
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                      options.separator === sep
                        ? 'bg-indigo-600 text-white'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {sep === '-' ? 'Hyphen (-)' : 'Underscore (_)'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                X Source Tag
              </span>
              <div className="flex rounded-md border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                {(['x', 'twitter'] as const).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => onOptionsChange({ ...options, xSource: src })}
                    className={`flex-1 rounded px-2 py-1 font-mono text-[11px] font-medium transition ${
                      options.xSource === src
                        ? 'bg-indigo-600 text-white'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {src}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Reddit Medium
              </span>
              <div className="flex rounded-md border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                {(['social', 'organic_social'] as const).map((med) => (
                  <button
                    key={med}
                    type="button"
                    onClick={() => onOptionsChange({ ...options, redditMedium: med })}
                    className={`flex-1 rounded px-2 py-1 font-mono text-[11px] font-medium transition ${
                      options.redditMedium === med
                        ? 'bg-indigo-600 text-white'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {med}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Existing UTMs on Pasted URL
              </span>
              <div className="flex rounded-md border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                {(['overwrite', 'preserve'] as const).map((policy) => (
                  <button
                    key={policy}
                    type="button"
                    onClick={() => onOptionsChange({ ...options, existingUtmPolicy: policy })}
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-medium capitalize transition ${
                      options.existingUtmPolicy === policy
                        ? 'bg-indigo-600 text-white'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {policy}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={options.lowercase}
                onChange={(e) => onOptionsChange({ ...options, lowercase: e.target.checked })}
                className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="text-[11px] text-zinc-700 dark:text-zinc-300">
                Force lowercase (prevents duplicate analytics rows like <code className="font-mono">Reddit</code> vs{' '}
                <code className="font-mono">reddit</code>)
              </span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={options.includeRedditCommentVariant}
                onChange={(e) =>
                  onOptionsChange({ ...options, includeRedditCommentVariant: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="text-[11px] text-zinc-700 dark:text-zinc-300">
                Generate both Post &amp; Comment links for each selected subreddit
              </span>
            </label>
          </div>
        )}
      </div>
    </section>
  );
}
