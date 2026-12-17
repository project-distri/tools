/**
 * @module components/DistriDashBridge
 * @description Promotional bridge card linking from the free UTM generator to DistriDash attribution.
 */

import { ArrowRight } from 'lucide-react';

/**
 * Secondary callout card beneath the output workbench explaining how DistriDash extends
 * UTM click tracking to user signups and revenue attribution.
 */
export function DistriDashBridge() {
  return (
    <aside className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-xs sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
            Beyond Clicks · DistriDash
          </div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            UTMs show where clicks came from. Want to see which post drove revenue?
          </h3>
          <p className="max-w-xl text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            DistriDash connects your Reddit, X, and Show HN posts directly to user signups and
            Stripe MRR—so you know what actually works.
          </p>
        </div>

        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=bulk_organic_utm_generator"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:border-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          <span>Explore DistriDash</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </a>
      </div>
    </aside>
  );
}
