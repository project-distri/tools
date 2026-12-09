import { ArrowRight, DollarSign, MousePointerClick } from 'lucide-react';

export function DistriDashBridge() {
  return (
    <aside className="rounded-xl border border-indigo-200/90 bg-gradient-to-br from-indigo-50/80 via-white to-emerald-50/60 p-4 shadow-xs sm:p-5 dark:border-indigo-900/60 dark:from-indigo-950/40 dark:via-zinc-900 dark:to-emerald-950/30">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:border-indigo-800/70 dark:bg-zinc-900 dark:text-indigo-300">
            <span>CTR → Post-to-MRR Bridge</span>
          </div>

          <h3 className="text-sm font-semibold text-zinc-950 sm:text-base dark:text-zinc-50">
            A sharp social card wins the click. DistriDash proves which post drives Stripe MRR.
          </h3>

          <p className="max-w-xl text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            Your <code className="font-mono text-zinc-800 dark:text-zinc-200">og:image</code> card
            makes Reddit, X, and Slack links stand out to boost click-through rate. Next, connect
            those posts directly to signups and paying customers.
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-medium">
            <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              <MousePointerClick className="h-3.5 w-3.5 text-indigo-500" />
              Social Card → Higher CTR &amp; Clicks
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-zinc-400" />
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300">
              <DollarSign className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              DistriDash → Exact Post to Stripe MRR
            </span>
          </div>
        </div>

        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=og_image_generator"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600"
        >
          <span>Track Post-to-MRR</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </a>
      </div>
    </aside>
  );
}
