import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { useCarouselStore } from '../../state/store';

export function CaptionComposer() {
  const captionText = useCarouselStore((s) => s.deck.captionText);
  const setDeck = useCarouselStore((s) => s.setDeck);
  const [copied, setCopied] = useState(false);

  const hasUrl = /https?:\/\/|www\./i.test(captionText);
  const xLimit = hasUrl ? 257 : 280;
  const charCount = captionText.length;

  const firstFold = captionText.slice(0, 155);
  const hasFold = captionText.length > 155;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(captionText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold">Companion Post Caption</span>
        <button
          type="button"
          onClick={handleCopy}
          className="studio-focus inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      <textarea
        id="companion-post-caption"
        name="companion-post-caption"
        rows={9}
        aria-label="Companion social post caption"
        value={captionText}
        onChange={(e) =>
          setDeck((d) => {
            d.captionText = e.target.value;
          })
        }
        placeholder="Write your LinkedIn post copy or X launch thread lead..."
        className="studio-focus w-full resize-none rounded-lg p-2.5 text-xs leading-relaxed"
        style={{
          backgroundColor: 'var(--surface-canvas)',
          border: '1px solid var(--border-hairline)',
        }}
      />

      {/* Dual LinkedIn + X Character Counters */}
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div
          className="rounded-lg p-2"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            LinkedIn Post
          </div>
          <div
            className="font-mono-num text-xs font-bold"
            style={{
              color: charCount <= 3000 ? 'var(--status-success)' : 'var(--status-danger)',
            }}
          >
            {charCount} / 3,000
          </div>
        </div>

        <div
          className="rounded-lg p-2"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            X Single Post {hasUrl ? '(link)' : ''}
          </div>
          <div
            className="font-mono-num text-xs font-bold"
            style={{
              color: charCount <= xLimit ? 'var(--status-success)' : 'var(--status-warning)',
            }}
          >
            {charCount} / {xLimit}
          </div>
        </div>
      </div>

      {/* Simulated Feed Fold Preview */}
      <div
        className="space-y-1.5 rounded-lg p-2.5 text-xs"
        style={{
          backgroundColor: 'var(--surface-raised)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
          Mobile Feed &ldquo;...see more&rdquo; Fold Preview
        </div>
        <p className="whitespace-pre-line text-[11px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
          {firstFold}
          {hasFold && (
            <span className="font-semibold" style={{ color: 'var(--accent-primary)' }}>
              {' '}
              ...see more
            </span>
          )}
        </p>
      </div>
    </div>
  );
}
