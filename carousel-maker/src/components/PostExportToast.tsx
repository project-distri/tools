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
      className="fixed bottom-4 right-4 z-50 w-92 max-w-[calc(100vw-2rem)] rounded-2xl p-4 shadow-2xl"
      style={{
        backgroundColor: 'var(--surface-popover)',
        border: '1px solid var(--border-strong)',
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div className="space-y-1.5 text-xs">
            <div className="font-semibold">
              Downloaded <span className="font-mono-num">{notice.filename}</span> ({sizeLabel}, 0 watermarks)
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Publishing this {notice.slideCount}-slide deck to LinkedIn or X? Connect DistriDash to see
              which carousel posts drive actual revenue—not just impressions.
            </p>
            <a
              href="https://distridash.com/?utm_source=tools&utm_medium=post_export_toast&utm_campaign=carousel_maker"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold underline"
              style={{ color: 'var(--accent-primary)' }}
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
          className="rounded p-1 opacity-70 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
