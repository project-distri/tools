/**
 * @module components/DistriDashBridge
 * Permanent Bottom-Right Attribution Spotlight Banner connecting milestone cards to DistriDash MRR tracking.
 */
import { ArrowRight } from 'lucide-react';

export function DistriDashBridge() {
  return (
    <aside
      aria-label="DistriDash Attribution Banner"
      className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-xs sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/60"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
            Beyond Vanity Metrics · DistriDash
          </div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Celebrating new MRR? See which exact X thread or Reddit post drove it.
          </h3>
          <p className="max-w-xl text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            DistriDash ties your Stripe revenue directly back to the exact launch posts, subreddits,
            and campaigns that converted—so every milestone post backs real attribution.
          </p>
        </div>

        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=mrr_milestone_card_generator"
          target="_blank"
          rel="noopener noreferrer"
          className="studio-focus inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:border-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          <span>Explore DistriDash</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </a>
      </div>
    </aside>
  );
}
