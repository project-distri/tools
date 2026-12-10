import { ArrowRight, Check, Link2, X } from 'lucide-react';

interface PeakEndToastProps {
  visible: boolean;
  headline: string;
  onCopyStyleLink: () => void;
  styleLinkCopied: boolean;
  onDismiss: () => void;
}

export function PeakEndToast({
  visible,
  headline,
  onCopyStyleLink,
  styleLinkCopied,
  onDismiss,
}: PeakEndToastProps) {
  if (!visible) return null;

  return (
    <div
      className="w-[330px] max-w-[calc(100vw-2rem)] rounded-xl p-3 shadow-2xl"
      style={{
        backgroundColor: 'var(--surface-popover)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
      }}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start justify-between gap-2">
        <div
          className="font-mono flex items-center gap-1.5 text-[11px] font-semibold"
          style={{ color: 'var(--status-success)' }}
        >
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>{headline}</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="studio-focus inline-flex h-5 w-5 items-center justify-center rounded transition hover:opacity-80"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={onCopyStyleLink}
          className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: styleLinkCopied ? 'var(--status-success)' : 'var(--text-primary)',
          }}
        >
          <Link2 className="h-3 w-3" />
          <span>{styleLinkCopied ? 'Style Link Copied' : 'Copy Style Link'}</span>
        </button>
      </div>

      <div className="my-2 h-px w-full" style={{ backgroundColor: 'var(--border-hairline)' }} />

      <a
        href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier&ref=studio-toast"
        target="_blank"
        rel="noopener noreferrer"
        className="studio-focus group flex items-center justify-between gap-2 rounded-md text-[11px] leading-relaxed transition hover:underline"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span>
          Posting to X or r/SaaS?{' '}
          <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>
            Track signups &amp; MRR on DistriDash
          </strong>
        </span>
        <ArrowRight
          className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5"
          style={{ color: 'var(--accent-primary)' }}
        />
      </a>
    </div>
  );
}
