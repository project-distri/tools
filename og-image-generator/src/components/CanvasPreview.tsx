/**
 * @module CanvasPreview
 * @description Live preview stage switching between the native `1200×630` HTML5 Canvas
 * (with toggleable 56px safe-zone guides) and realistic X Post, Slack unfurl, and
 * LinkedIn feed card mockups rendered from the same canvas snapshot.
 */
import { useEffect, useState, type RefObject } from 'react';
import { Download, Eye, Globe, Sparkles } from 'lucide-react';
import { OG_HEIGHT, OG_WIDTH, renderSocialCardToCanvas } from '../lib/canvasRenderer';
import type { CardConfig, MetaConfig, PreviewSurface } from '../types/socialCard';

/** Props accepted by {@link CanvasPreview}. */
interface CanvasPreviewProps {
  /** Active card styling and text configuration. */
  card: CardConfig;
  /** Site/URL metadata displayed inside X, Slack, and LinkedIn mockups. */
  meta: MetaConfig;
  /** Decoded custom brand logo image, or `null` when unused or loading. */
  uploadedImg: HTMLImageElement | null;
  /** Ref attached to the mounted `1200×630` `<canvas>` element. */
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Callback receiving headline/subtext line-clamping flags after each draw pass. */
  onRenderInfo: (info: { headlineTruncated: boolean; subtextTruncated: boolean }) => void;
  /** Triggered when clicking the preview toolbar `Download PNG` button. */
  onDownloadPng: () => void;
  /** Triggered by the empty-state banner CTA to populate the DistriDash launch example. */
  onLoadExample: () => void;
}

const SURFACE_TABS: Array<{ id: PreviewSurface; label: string }> = [
  { id: 'canvas', label: 'Card' },
  { id: 'x', label: 'X Post' },
  { id: 'slack', label: 'Slack' },
  { id: 'linkedin', label: 'LinkedIn' },
];

// Parses the hostname (without `www.`) from `pageUrl`, falling back to `footerBrand` when incomplete.
function extractDisplayDomain(pageUrl: string, fallback: string): string {
  try {
    const parsed = new URL(pageUrl.trim());
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return fallback.trim() || 'yourdomain.com';
  }
}

/**
 * Renders the right-column preview stage containing the `1200×630` Canvas and
 * social platform card mockups (`canvas` | `x` | `slack` | `linkedin`).
 */
export function CanvasPreview({
  card,
  meta,
  uploadedImg,
  canvasRef,
  onRenderInfo,
  onDownloadPng,
  onLoadExample,
}: CanvasPreviewProps) {
  const [surface, setSurface] = useState<PreviewSurface>('canvas');
  const [showSafeGuides, setShowSafeGuides] = useState(false);
  const [mockupDataUrl, setMockupDataUrl] = useState<string>('');

  const isEmptyContent =
    !card.badge.trim() &&
    !card.headline.trim() &&
    !card.subtext.trim() &&
    !card.footerBrand.trim();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const result = renderSocialCardToCanvas(ctx, card, uploadedImg, {
      // Never bake safe-margin guide overlays into social mockup snapshots.
      showSafeGuides: surface === 'canvas' && showSafeGuides,
      showSampleWhenEmpty: true,
    });
    onRenderInfo(result);

    // Snapshot to PNG Data URL whenever a feed mockup tab (`x`, `slack`, `linkedin`) is active.
    if (surface !== 'canvas') {
      setMockupDataUrl(canvas.toDataURL('image/png'));
    }
  }, [card, uploadedImg, surface, showSafeGuides, canvasRef, onRenderInfo]);

  const domain = extractDisplayDomain(meta.pageUrl, card.footerBrand);
  const headlineText = card.headline.trim() || 'Your headline goes here';
  const descText =
    card.subtext.trim() || 'Add a crisp one-line summary so people know why to click.';

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/75">
      {/* Top Preview Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-zinc-100 px-4 py-3 sm:px-5 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-950">
          {SURFACE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSurface(tab.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                surface === tab.id
                  ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          {surface === 'canvas' && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200">
              <input
                type="checkbox"
                checked={showSafeGuides}
                onChange={(e) => setShowSafeGuides(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
              />
              <Eye className="h-3.5 w-3.5" />
              <span>Guides</span>
            </label>
          )}

          <button
            type="button"
            onClick={onDownloadPng}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PNG</span>
          </button>
        </div>
      </div>

      {/* Studio Backdrop Stage */}
      <div className="bg-[radial-gradient(#e4e4e7_1px,transparent_1px)] bg-[length:16px_16px] bg-zinc-50/70 p-4 sm:p-6 dark:bg-[radial-gradient(#27272a_1px,transparent_1px)] dark:bg-zinc-950/70">
        {/* Native Canvas: kept mounted (hidden rather than unmounted) on feed tabs so `toDataURL` can snapshot updates live */}
        <div
          className={
            surface === 'canvas'
              ? 'overflow-hidden rounded-xl border border-zinc-200/80 shadow-xl ring-1 ring-black/5 dark:border-zinc-800 dark:ring-white/10'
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

        {/* X (Twitter) Card Preview */}
        {surface === 'x' && (
          <div className="mx-auto max-w-lg rounded-2xl border border-zinc-200 bg-white p-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5 text-xs">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                  {domain.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {meta.siteName.trim() || domain}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {meta.twitterHandle.trim() || '@yourhandle'} · 2m
                  </div>
                </div>
              </div>

              <p className="text-xs text-zinc-800 dark:text-zinc-200">
                Here&apos;s how your link preview card will appear in feeds:
              </p>

              <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
                {mockupDataUrl && (
                  <img
                    src={mockupDataUrl}
                    alt="X link preview card"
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
          <div className="mx-auto max-w-lg rounded-xl border border-zinc-200 bg-white p-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-2 text-xs text-indigo-600 underline dark:text-indigo-400">
              {meta.pageUrl.trim() || 'https://yourdomain.com'}
            </div>
            <div className="border-l-4 border-zinc-300 pl-3 dark:border-zinc-700">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <Globe className="h-3.5 w-3.5 text-zinc-400" />
                <span>{meta.siteName.trim() || domain}</span>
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
        )}

        {/* LinkedIn Feed Card Preview */}
        {surface === 'linkedin' && (
          <div className="mx-auto max-w-lg overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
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
        )}
      </div>

      {/* Bottom Stage Info */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 px-4 py-2.5 text-[11px] text-zinc-500 sm:px-5 dark:border-zinc-800 dark:text-zinc-400">
        {isEmptyContent ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>Showing sample layout — type your own headline on the left or</span>
            <button
              type="button"
              onClick={onLoadExample}
              className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              <Sparkles className="h-3 w-3" />
              load a realistic example
            </button>
          </div>
        ) : (
          <span>1200 × 630 px · Ready for X, LinkedIn, Reddit &amp; Slack</span>
        )}
      </div>
    </section>
  );
}
