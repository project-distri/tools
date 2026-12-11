/**
 * @module components/PostExportToast
 * Non-blocking bottom-left confirmation toast shown right after copying or downloading a card PNG.
 * Anchored bottom-left so it never overlaps the bottom-right `<DistriDashBridge />` spotlight card.
 */
import { CheckCircle2, ExternalLink, X } from 'lucide-react';

export interface MilestoneExportNotice {
  actionLabel: string;
  dimensionsLabel: string;
}

interface PostExportToastProps {
  notice: MilestoneExportNotice | null;
  onDismiss: () => void;
}

export function PostExportToast({ notice, onDismiss }: PostExportToastProps) {
  if (!notice) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
          <div className="space-y-1.5 text-xs">
            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
              {notice.actionLabel}{' '}
              <span className="font-mono-num text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                ({notice.dimensionsLabel})
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
              Celebrating new MRR? Connect DistriDash to see which exact X or Reddit post actually
              drove these signups and Stripe conversions.
            </p>
            <a
              href="https://distridash.com/?utm_source=tools&utm_medium=post_export_toast&utm_campaign=mrr_milestone_card_generator"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 underline dark:text-indigo-400"
            >
              <span>Track Post-to-MRR Attribution on DistriDash</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={onDismiss}
          className="rounded p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
