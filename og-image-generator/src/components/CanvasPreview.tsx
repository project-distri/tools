import { useEffect, useState, type RefObject } from 'react';
import { Download, Eye, Globe, ShieldCheck } from 'lucide-react';
import { OG_HEIGHT, OG_WIDTH, renderSocialCardToCanvas } from '../lib/canvasRenderer';
import { evaluateCardContrast } from '../lib/contrast';
import type { CardConfig, MetaConfig, PreviewSurface } from '../types/socialCard';

interface CanvasPreviewProps {
  card: CardConfig;
  meta: MetaConfig;
  uploadedImg: HTMLImageElement | null;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onRenderInfo: (info: { headlineTruncated: boolean; subtextTruncated: boolean }) => void;
  onDownloadPng: () => void;
}

const SURFACE_TABS: Array<{ id: PreviewSurface; label: string }> = [
  { id: 'canvas', label: '1200×630 Canvas' },
  { id: 'x', label: 'X (Twitter) Card' },
  { id: 'slack', label: 'Slack Embed' },
  { id: 'linkedin', label: 'LinkedIn Feed' },
];

function extractDisplayDomain(pageUrl: string, fallback: string): string {
  try {
    const parsed = new URL(pageUrl.trim());
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return fallback.trim() || 'yourdomain.com';
  }
}

export function CanvasPreview({
  card,
  meta,
  uploadedImg,
  canvasRef,
  onRenderInfo,
  onDownloadPng,
}: CanvasPreviewProps) {
  const [surface, setSurface] = useState<PreviewSurface>('canvas');
  const [showSafeGuides, setShowSafeGuides] = useState(false);
  const [mockupDataUrl, setMockupDataUrl] = useState<string>('');

  const contrast = evaluateCardContrast(
    card.bgColor1,
    card.bgColor2,
    card.textColor,
    card.backgroundMode !== 'solid'
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const result = renderSocialCardToCanvas(ctx, card, uploadedImg, {
      showSafeGuides: surface === 'canvas' && showSafeGuides,
    });
    onRenderInfo(result);

    if (surface !== 'canvas') {
      setMockupDataUrl(canvas.toDataURL('image/png'));
    }
  }, [card, uploadedImg, surface, showSafeGuides, canvasRef, onRenderInfo]);

  const domain = extractDisplayDomain(meta.pageUrl, card.footerBrand);
  const headlineText = card.headline.trim() || 'Your Headline Goes Here';
  const descText =
    card.subtext.trim() || 'Your Open Graph description appears here when shared.';

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
      {/* Top Preview Controls */}
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
          {SURFACE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSurface(tab.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                surface === tab.id
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          {surface === 'canvas' && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
              <input
                type="checkbox"
                checked={showSafeGuides}
                onChange={(e) => setShowSafeGuides(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
              />
              <Eye className="h-3.5 w-3.5" />
              <span>Safe guides</span>
            </label>
          )}

          <button
            type="button"
            onClick={onDownloadPng}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Native Canvas (always mounted for instant crisp PNG export) */}
      <div
        className={
          surface === 'canvas'
            ? 'overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 shadow-sm dark:border-zinc-800 dark:bg-zinc-950'
            : 'hidden'
        }
      >
        <canvas
          ref={canvasRef}
          width={OG_WIDTH}
          height={OG_HEIGHT}
          className="block aspect-[1200/630] h-auto w-full"
        />
      </div>

      {/* X (Twitter) summary_large_image Preview */}
      {surface === 'x' && (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/80">
          <div className="mx-auto max-w-lg space-y-2.5">
            <div className="flex items-center gap-2 text-xs">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                {domain.charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {meta.siteName || domain}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {meta.twitterHandle || '@founder'} · 2m
                </div>
              </div>
            </div>

            <p className="text-xs text-zinc-800 dark:text-zinc-200">
              Just shipped our new release — check out how it looks when shared with proper{' '}
              <span className="text-indigo-600 dark:text-indigo-400">og:image</span> tags:
            </p>

            <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              {mockupDataUrl && (
                <img
                  src={mockupDataUrl}
                  alt="X summary_large_image card preview"
                  className="aspect-[1200/630] w-full object-cover"
                />
              )}
              <div className="border-t border-zinc-100 px-3 py-2.5 dark:border-zinc-800">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{domain}</div>
                <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {headlineText}
                </div>
                <div className="line-clamp-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  {descText}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slack Unfurl Preview */}
      {surface === 'slack' && (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/80">
          <div className="mx-auto max-w-lg rounded-lg border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-2 text-xs text-indigo-600 underline dark:text-indigo-400">
              {meta.pageUrl || 'https://yourdomain.com'}
            </div>
            <div className="border-l-4 border-zinc-300 pl-3 dark:border-zinc-700">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <Globe className="h-3.5 w-3.5 text-zinc-400" />
                <span>{meta.siteName || domain}</span>
              </div>
              <div className="mt-1 text-xs font-bold text-sky-700 dark:text-sky-400">
                {headlineText}
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                {descText}
              </p>
              {mockupDataUrl && (
                <img
                  src={mockupDataUrl}
                  alt="Slack unfurl card preview"
                  className="mt-2 aspect-[1200/630] max-w-sm rounded-md border border-zinc-200 object-cover dark:border-zinc-800"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* LinkedIn Feed Card Preview */}
      {surface === 'linkedin' && (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/80">
          <div className="mx-auto max-w-lg overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {mockupDataUrl && (
              <img
                src={mockupDataUrl}
                alt="LinkedIn link preview card"
                className="aspect-[1200/630] w-full object-cover"
              />
            )}
            <div className="bg-zinc-50 px-3.5 py-2.5 dark:bg-zinc-800/70">
              <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {headlineText}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">{domain}</div>
            </div>
          </div>
        </div>
      )}

      {/* Spec footer */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
        <span className="font-mono">1200 × 630 px · 1.91:1 Open Graph Standard</span>
        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          WCAG {contrast.level} ({contrast.ratio}:1) · Export strips UI guides
        </span>
      </div>
    </section>
  );
}
