/**
 * @module components/CardPreviewStage
 * Live High-DPI HTML5 Canvas Preview Stage with Aspect Ratio Switcher, Copy Image, Download PNG,
 * and 1-Click "Post on X" Workflow.
 */
import { Check, Copy, Download, ExternalLink } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { renderMilestoneCard } from '../engine/cardRenderer';
import { getRatioSpec, RATIO_SPECS } from '../presets/ratios';
import type { AspectRatioId, MilestoneCardState } from '../types/card';

interface CardPreviewStageProps {
  state: MilestoneCardState;
  uploadedImg: HTMLImageElement | null;
  copiedState: 'idle' | 'copied' | 'fallback';
  isExporting: boolean;
  onChangeRatio: (ratioId: AspectRatioId) => void;
  onCopyImage: () => void;
  onDownloadPng: () => void;
  onLoadExample: () => void;
  tweetIntentText: string;
}

export function CardPreviewStage({
  state,
  uploadedImg,
  copiedState,
  isExporting,
  onChangeRatio,
  onCopyImage,
  onDownloadPng,
  onLoadExample,
  tweetIntentText,
}: CardPreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ratio = getRatioSpec(state.ratioId);

  const hasContent = Boolean(
    state.milestoneBadge.trim() ||
      state.heroMetric.trim() ||
      state.heroSubtitle.trim() ||
      state.productName.trim() ||
      state.statPills.some((p) => p.label.trim() && p.value.trim()) ||
      state.launchHighlights.some((l) => l.trim())
  );

  // Repaint live Canvas after fonts settle so headless exports and browser previews match identically.
  useEffect(() => {
    let active = true;
    const draw = async () => {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      const canvas = canvasRef.current;
      if (!active || !canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(ratio.width * dpr);
      const targetH = Math.round(ratio.height * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, ratio.width, ratio.height);
      renderMilestoneCard(ctx, state, uploadedImg);
    };

    void draw();
    return () => {
      active = false;
    };
  }, [state, uploadedImg, ratio.width, ratio.height]);

  const xIntentHref = `https://x.com/intent/tweet?text=${encodeURIComponent(tweetIntentText)}`;

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60">
      {/* Top Ratio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">Live Preview</span>
          <span className="font-mono-num text-[11px] text-zinc-500 dark:text-zinc-400">
            {ratio.width}×{ratio.height} ({ratio.width * 2}×{ratio.height * 2} @ 2×)
          </span>
        </div>

        <div
          className="flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
          role="group"
          aria-label="Card aspect ratio switcher"
        >
          {RATIO_SPECS.map((r) => {
            const active = state.ratioId === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => onChangeRatio(r.id)}
                title={r.label}
                className={`studio-focus rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                {r.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Canvas Stage */}
      <div className="flex flex-col items-center justify-center bg-zinc-100/80 p-4 sm:p-6 dark:bg-zinc-950">
        <canvas
          ref={canvasRef}
          aria-label="Live MRR milestone card canvas preview"
          className="rounded-xl shadow-xl ring-1 ring-black/5 dark:ring-white/10"
          style={{
            maxWidth: '100%',
            maxHeight: '460px',
            width: 'auto',
            height: 'auto',
            aspectRatio: `${ratio.width} / ${ratio.height}`,
          }}
        />

        {!hasContent ? (
          <p className="mt-3 text-center text-xs text-zinc-500 dark:text-zinc-400">
            100% private — your numbers stay in your browser. Fill the fields or{' '}
            <button
              type="button"
              onClick={onLoadExample}
              className="font-semibold text-indigo-600 underline hover:text-indigo-700 dark:text-indigo-400"
            >
              load a DistriDash example
            </button>
          </p>
        ) : (
          <p className="mt-3 text-center text-[11px] text-zinc-500 dark:text-zinc-400">
            {ratio.hint} · 100% private client-side Canvas export
          </p>
        )}
      </div>

      {/* Instant Export Action Bar (Copy Image | Download 2x PNG | Post on X) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isExporting}
            onClick={onDownloadPng}
            className="studio-focus inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PNG (2×)</span>
          </button>

          <button
            type="button"
            disabled={isExporting}
            onClick={onCopyImage}
            className="studio-focus inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            {copiedState === 'copied' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">Image Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-indigo-500" />
                <span>Copy Image</span>
              </>
            )}
          </button>
        </div>

        <a
          href={xIntentHref}
          target="_blank"
          rel="noopener noreferrer"
          title="Opens X post composer prefilled with your companion copy — paste or attach your PNG"
          className="studio-focus inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <span>Post on X</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </section>
  );
}
