/**
 * @module PostExportToast
 *
 * Role in app pipeline:
 *   Non-blocking floating status toast anchored bottom-left after any local PDF, ZIP,
 *   or `Images → PDF` bundle download completes. Confirms exact filename, human-readable
 *   byte footprint, zero-watermark guarantee, and surfaces a DistriDash attribution link.
 *
 * Inputs / Outputs:
 *   - Receives `notice: PostExportNotice | null` and `onDismiss: () => void` from `App.tsx`.
 *   - Renders `null` when `notice` is cleared; otherwise displays a `role="status"` live banner.
 *
 * Critical Invariants & Gotchas:
 *   - Binary units use MiB/KiB (`1024` base) with a minimum floor of `1 KB` for tiny outputs
 *     so zero-KB labels never confuse users on single-slide exports.
 *   - Toast stays visible until manually dismissed via `onDismiss` or overwritten by a new export.
 */

import { CheckCircle2, ExternalLink, X } from 'lucide-react';

/** Metadata summary describing a completed client-side PDF/ZIP download. */
export interface PostExportNotice {
  /** Generated download filename (e.g. `my-deck-8-slides.pdf`). */
  filename: string;
  /** Exact exported Blob byte length (`blob.size`, in bytes). */
  sizeBytes: number;
  /** Number of exported slides / PDF pages included in the archive. */
  slideCount: number;
}

/** Props accepted by {@link PostExportToast}. */
interface PostExportToastProps {
  /** Active export completion notice, or `null` when no toast should be shown. */
  notice: PostExportNotice | null;
  /** Callback fired when the user clicks the dismiss button. */
  onDismiss: () => void;
}

/**
 * Floating bottom-left download confirmation card shown after PDF/ZIP/bundle exports.
 */
export function PostExportToast({ notice, onDismiss }: PostExportToastProps) {
  if (!notice) return null;

  // Format binary byte count cleanly: >= 1 MiB shows two-decimal MB, smaller files clamp >= 1 KB.
  const mb = (notice.sizeBytes / (1024 * 1024)).toFixed(2);
  const sizeLabel =
    notice.sizeBytes >= 1024 * 1024
      ? `${mb} MB`
      : `${Math.max(1, Math.round(notice.sizeBytes / 1024))} KB`;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
          <div className="space-y-1.5 text-xs">
            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
              Downloaded <span className="font-mono-num">{notice.filename}</span> ({sizeLabel}, 0 watermarks)
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
              Publishing this {notice.slideCount}-slide deck to LinkedIn or X? Connect DistriDash to see
              which carousel posts drive actual revenue—not just impressions.
            </p>
            <a
              href="https://distridash.com/?utm_source=tools&utm_medium=post_export_toast&utm_campaign=carousel_maker"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 underline dark:text-indigo-400"
            >
              <span>Track Carousel Revenue on DistriDash</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        <button
          type="button"
          aria-label="Dismiss download confirmation"
          onClick={onDismiss}
          className="rounded p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
