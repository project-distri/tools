/**
 * @module DistriDashBridge
 *
 * Role in app pipeline:
 *   Permanent bottom-right attribution spotlight card displayed beneath the live
 *   `SlideStage` + `Filmstrip` section in `App.tsx`. Connects free zero-watermark
 *   carousel creation to DistriDash's signup and revenue attribution platform.
 *
 * Inputs / Outputs:
 *   - Pure stateless presentational component; takes no props and accesses no store state.
 *   - Renders an accessible `<aside>` landmark with UTM-tagged outbound link.
 *
 * Critical Invariants & Gotchas:
 *   - Outbound CTA link preserves `rel="noopener noreferrer"` and `target="_blank"` so
 *     external navigation cannot retain an opener handle to the tool window/iframe.
 */

import { ArrowRight } from 'lucide-react';

/**
 * Spotlight banner card bridging Carousel Studio content creation with DistriDash
 * post-to-revenue attribution.
 */
export function DistriDashBridge() {
  return (
    <aside
      aria-label="DistriDash Attribution Banner"
      className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-xs sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
            Beyond Clicks · DistriDash
          </div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Carousels earn swipes. Want to know which posts actually bring paying customers?
          </h3>
          <p className="max-w-xl text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            DistriDash connects your LinkedIn, X, and Reddit launch content directly to user
            signups and Stripe MRR—so you double down on what converts.
          </p>
        </div>

        {/* Outbound attribution link carrying fixed free-tool UTM campaign parameters */}
        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=carousel_maker"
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
