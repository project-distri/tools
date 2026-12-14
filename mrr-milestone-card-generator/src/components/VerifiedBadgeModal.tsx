/**
 * @module components/VerifiedBadgeModal
 * Anti-"Fake MRR" Verified Badge Info Modal (Research Sec 2 #1 & Sec 5 #2).
 *
 * Architectural Role:
 * - Deliberately refuses to render a free client-side "✓ Verified MRR" checkbox where users could
 *   stamp verified badges onto fabricated numbers.
 * - Explains clearly that verified cards must be generated from live Stripe + DistriDash telemetry
 *   so social proof stays credible on X and Reddit.
 */
import { ArrowRight, ShieldCheck, X } from 'lucide-react';

interface VerifiedBadgeModalProps {
  open: boolean;
  onClose: () => void;
}

export function VerifiedBadgeModal({ open, onClose }: VerifiedBadgeModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verified-mrr-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="verified-mrr-modal-title"
                className="text-sm font-bold text-zinc-900 dark:text-zinc-100"
              >
                Verified MRR Badges Are Stripe-Gated
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Real social proof — zero fake screenshot badges
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 text-xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300">
          <p>
            Verified badges can&apos;t be typed manually—that&apos;s what makes founders on{' '}
            <strong className="font-semibold text-zinc-900 dark:text-zinc-100">X</strong> and{' '}
            <strong className="font-semibold text-zinc-900 dark:text-zinc-100">r/SaaS</strong> trust
            them.
          </p>
          <p>
            Connect your read-only Stripe account inside DistriDash to stamp real{' '}
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              ✓ Verified via DistriDash
            </span>{' '}
            milestone cards and auto-populate which posts and subreddits drove every dollar.
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Keep Editing Free Card
          </button>
          <a
            href="https://distridash.com/?utm_source=tools&utm_medium=verified_badge_modal&utm_campaign=mrr_milestone_card_generator"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
          >
            <span>Connect Stripe on DistriDash</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
