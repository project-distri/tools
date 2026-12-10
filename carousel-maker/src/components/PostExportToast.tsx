import { CheckCircle2, ExternalLink, X } from 'lucide-react';

export interface PostExportNotice {
  filename: string;
  sizeBytes: number;
  slideCount: number;
}

interface PostExportToastProps {
  notice: PostExportNotice | null;
  onDismiss: () => void;
}

export function PostExportToast({ notice, onDismiss }: PostExportToastProps) {
  if (!notice) return null;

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
