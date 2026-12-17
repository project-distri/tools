/**
 * @module components/QrPreviewStage
 * Live Multi-Context Preview Stage (Classic Vector SVG + 3x3 Halftone Photo QR Canvas) with
 * Closed-Loop 6-Axis Scanability Verifier, Copy PNG, SVG/PNG Downloads & Sample Showcase.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, Image as ImageIcon, Infinity as InfinityIcon, Sparkles, Type } from 'lucide-react';
import QRCodeStyling from 'qr-code-styling';
import { SAMPLE_PREVIEW_URL } from '../data/presets';
import { evaluateQrScannability } from '../lib/contrast';
import { copyQrPngToClipboard, copyTextToClipboard, formatCardTemplateText } from '../lib/export';
import { renderPhotoQrToCanvas } from '../lib/halftoneQrRenderer';
import type { QrMatrixSnapshot } from '../lib/matrixAnalyzer';
import { buildQrStylingOptions } from '../lib/qrOptions';
import type { FixActionKind, ScanStressReport } from '../lib/scanVerifier';
import type { ExportPngSize, PreviewCardCopy, PreviewContext, QrStyleConfig } from '../types/qr';
import { ScanStressPanel } from './ScanStressPanel';

interface QrPreviewStageProps {
  encodedUrl: string;
  hasCustomUrl: boolean;
  style: QrStyleConfig;
  cardCopy: PreviewCardCopy;
  exportSize: ExportPngSize;
  matrix: QrMatrixSnapshot;
  photoImg: HTMLImageElement | null;
  logoImg: HTMLImageElement | null;
  stressReport: ScanStressReport | null;
  isVerifying: boolean;
  onCardCopyChange: (next: PreviewCardCopy) => void;
  onDownload: (ext: 'svg' | 'png') => void;
  onDownloadCard: (context: 'slide' | 'flyer') => void;
  onLoadExample: () => void;
  onRerunStressCheck: () => void;
  onApplyStressFix: (fix: FixActionKind) => void;
}

const CONTEXT_TABS: Array<{ id: PreviewContext; label: string }> = [
  { id: 'qr', label: 'QR Code' },
  { id: 'slide', label: 'Slide Deck' },
  { id: 'flyer', label: 'Print Card' },
];

/**
 * Right-column live preview stage rendering Classic Vector SVGs or HiDPI Photo QR canvases
 * across `QR Code`, `Slide Deck`, and `Print Card` mockups alongside the 6-axis verifier.
 */
export function QrPreviewStage({
  encodedUrl,
  hasCustomUrl,
  style,
  cardCopy,
  exportSize,
  matrix,
  photoImg,
  logoImg,
  stressReport,
  isVerifying,
  onCardCopyChange,
  onDownload,
  onDownloadCard,
  onLoadExample,
  onRerunStressCheck,
  onApplyStressFix,
}: QrPreviewStageProps) {
  const [context, setContext] = useState<PreviewContext>('qr');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPng, setCopiedPng] = useState(false);

  const qrContainerRef = useRef<HTMLDivElement>(null);
  const photoCanvasRef = useRef<HTMLCanvasElement>(null);

  const displayData = encodedUrl || SAMPLE_PREVIEW_URL;
  const isPhoto = style.renderMode === 'photo';

  const scannability = evaluateQrScannability(
    isPhoto ? style.photoDarkTint : style.fgColor,
    isPhoto ? style.photoDarkTint : style.fgColor2,
    !isPhoto && style.fgGradientEnabled,
    isPhoto ? style.photoLightTint : style.bgColor
  );

  const renderSize = context === 'qr' ? 288 : context === 'slide' ? 172 : 204;

  // Render Classic Vector SVG or HiDPI 3x3 Halftone Photo QR Canvas cleanly on any change
  useEffect(() => {
    if (isPhoto) {
      const canvas = photoCanvasRef.current;
      if (!canvas) return;
      // Cap devicePixelRatio at 2x so Retina previews stay crisp without excessive canvas memory churn
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetPx = Math.round(renderSize * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, renderSize, renderSize);
      renderPhotoQrToCanvas(ctx, {
        encodedData: displayData,
        style,
        sizePx: renderSize,
        photoImg,
        logoImg,
        snapshot: matrix,
      });
      return;
    }

    const container = qrContainerRef.current;
    if (!container) return;
    // qr-code-styling appends a fresh SVG node on each call, so clear prior nodes first
    container.innerHTML = '';
    const options = buildQrStylingOptions(displayData, style, renderSize, 'svg');
    const instance = new QRCodeStyling(options);
    instance.append(container);
  }, [displayData, style, renderSize, context, isPhoto, photoImg, logoImg, matrix]);

  const handleCopyUrl = async () => {
    const ok = await copyTextToClipboard(displayData);
    if (ok) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1600);
    }
  };

  const handleCopyPng = async () => {
    const ok = await copyQrPngToClipboard(displayData, style, exportSize);
    if (ok) {
      setCopiedPng(true);
      window.setTimeout(() => setCopiedPng(false), 1600);
    }
  };

  let displayHost = 'yourdomain.com';
  try {
    displayHost = new URL(displayData).hostname.replace(/^www\./, '');
  } catch {
    displayHost = 'yourdomain.com';
  }

  const symbolFrame = isPhoto ? (
    <canvas
      ref={photoCanvasRef}
      style={{ width: renderSize, height: renderSize }}
      className="block rounded-lg"
      aria-label="Photo QR halftone live preview"
    />
  ) : (
    <div ref={qrContainerRef} className="leading-none [&_svg]:block" />
  );

  const stageBgColor = isPhoto ? style.photoLightTint : style.bgColor;

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/75">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-zinc-100 px-4 py-3 sm:px-5 dark:border-zinc-800">
        <div className="flex items-center gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-950">
          {CONTEXT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setContext(tab.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                context === tab.id
                  ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {context !== 'qr' && (
            <button
              type="button"
              onClick={() => onDownloadCard(context)}
              aria-label={context === 'slide' ? 'Download Slide Card PNG' : 'Download Print Card PNG'}
              className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-950/50 dark:text-indigo-200 dark:hover:bg-indigo-900/50"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>{context === 'slide' ? 'Slide PNG' : 'Card PNG'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyPng}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {copiedPng ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">Copied PNG</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy PNG</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onDownload('svg')}
            aria-label="Download SVG"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>SVG</span>
          </button>

          <button
            type="button"
            onClick={() => onDownload('png')}
            aria-label="Download PNG"
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Studio Backdrop Stage */}
      <div className="flex min-h-[360px] flex-col items-center justify-center gap-5 bg-[radial-gradient(#e4e4e7_1px,transparent_1px)] bg-[length:16px_16px] bg-zinc-50/70 p-5 sm:p-8 dark:bg-[radial-gradient(#27272a_1px,transparent_1px)] dark:bg-zinc-950/70">
        {context === 'qr' && (
          <div className="flex flex-col items-center">
            <div
              className="overflow-hidden rounded-2xl border border-zinc-200/80 p-3 shadow-xl ring-1 ring-black/5 dark:border-zinc-800 dark:ring-white/10"
              style={{
                backgroundColor: stageBgColor,
                padding: isPhoto && style.photoBleedMargin ? 0 : undefined,
              }}
            >
              {symbolFrame}
            </div>
          </div>
        )}

        {context === 'slide' && (
          <>
            <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-800 bg-gradient-to-br from-slate-900 via-zinc-900 to-indigo-950 p-6 text-white shadow-2xl">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-2.5">
                  <span className="inline-block rounded-full border border-indigo-400/30 bg-indigo-500/20 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-indigo-200 uppercase">
                    {formatCardTemplateText(cardCopy.slideBadge || 'Keynote Slide', displayHost)}
                  </span>
                  <h3 className="text-lg leading-snug font-bold tracking-tight break-words">
                    {formatCardTemplateText(cardCopy.slideHeadline || 'Try the live demo right now', displayHost)}
                  </h3>
                  <p className="text-xs leading-relaxed text-zinc-300 break-words">
                    {formatCardTemplateText(
                      cardCopy.slideSubtitle || 'Point your phone camera at the QR code to open {domain}',
                      displayHost
                    )}
                  </p>
                </div>

                <div
                  className="shrink-0 overflow-hidden rounded-xl shadow-lg"
                  style={{
                    backgroundColor: stageBgColor,
                    padding: isPhoto && style.photoBleedMargin ? 0 : 8,
                  }}
                >
                  {symbolFrame}
                </div>
              </div>
            </div>

            {/* Editable Slide Deck Text Controls */}
            <div className="w-full max-w-lg space-y-2.5 rounded-xl border border-zinc-200/90 bg-white/95 p-3.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/90">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                  <Type className="h-3.5 w-3.5 text-indigo-500" />
                  Edit Slide Deck Text
                </span>
                <span className="text-[10px] text-zinc-400 dark:text-zinc-500">
                  Use <code className="font-mono">{'{domain}'}</code> to auto-insert host
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="qr-slide-badge" className="mb-1 block text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                    Badge Label
                  </label>
                  <input
                    id="qr-slide-badge"
                    type="text"
                    value={cardCopy.slideBadge}
                    onChange={(e) => onCardCopyChange({ ...cardCopy, slideBadge: e.target.value })}
                    placeholder="Keynote Slide"
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label htmlFor="qr-slide-headline" className="mb-1 block text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                    Headline
                  </label>
                  <input
                    id="qr-slide-headline"
                    type="text"
                    value={cardCopy.slideHeadline}
                    onChange={(e) => onCardCopyChange({ ...cardCopy, slideHeadline: e.target.value })}
                    placeholder="Try the live demo right now"
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="qr-slide-subtitle" className="mb-1 block text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                  Subtitle / Instructions
                </label>
                <input
                  id="qr-slide-subtitle"
                  type="text"
                  value={cardCopy.slideSubtitle}
                  onChange={(e) => onCardCopyChange({ ...cardCopy, slideSubtitle: e.target.value })}
                  placeholder="Point your phone camera at the QR code to open {domain}"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
            </div>
          </>
        )}

        {context === 'flyer' && (
          <>
            <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
              <div className="text-[11px] font-semibold tracking-widest text-indigo-600 uppercase dark:text-indigo-400">
                {formatCardTemplateText(cardCopy.flyerBadge || 'Scan To Open', displayHost)}
              </div>
              <div className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {displayHost}
              </div>
              <div
                className="mt-4 inline-block overflow-hidden rounded-xl border border-zinc-200 shadow-xs dark:border-zinc-700"
                style={{
                  backgroundColor: stageBgColor,
                  padding: isPhoto && style.photoBleedMargin ? 0 : 8,
                }}
              >
                {symbolFrame}
              </div>
              <p className="mt-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                {formatCardTemplateText(cardCopy.flyerSubtitle || 'Direct link · Never expires', displayHost)}
              </p>
            </div>

            {/* Editable Print Card Text Controls */}
            <div className="w-full max-w-sm space-y-2 rounded-xl border border-zinc-200/90 bg-white/95 p-3.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/90">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                <Type className="h-3.5 w-3.5 text-indigo-500" />
                Edit Print Card Text
              </span>
              <div className="grid grid-cols-1 gap-2">
                <div>
                  <label htmlFor="qr-flyer-badge" className="mb-1 block text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                    Top Eyebrow
                  </label>
                  <input
                    id="qr-flyer-badge"
                    type="text"
                    value={cardCopy.flyerBadge}
                    onChange={(e) => onCardCopyChange({ ...cardCopy, flyerBadge: e.target.value })}
                    placeholder="Scan To Open"
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label htmlFor="qr-flyer-subtitle" className="mb-1 block text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                    Footer Caption
                  </label>
                  <input
                    id="qr-flyer-subtitle"
                    type="text"
                    value={cardCopy.flyerSubtitle}
                    onChange={(e) => onCardCopyChange({ ...cardCopy, flyerSubtitle: e.target.value })}
                    placeholder="Direct link · Never expires"
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Live 6-Axis Verification + Warnings + Baked URL Footer */}
      <div className="space-y-2.5 border-t border-zinc-100 px-4 py-3.5 sm:px-5 dark:border-zinc-800">
        {scannability.warning && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{scannability.warning}</span>
          </div>
        )}

        <ScanStressPanel
          matrix={matrix}
          report={stressReport}
          isVerifying={isVerifying}
          onRerunCheck={onRerunStressCheck}
          onApplyFix={onApplyStressFix}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50/80 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/70">
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-medium tracking-wide text-zinc-500 uppercase dark:text-zinc-400">
              {hasCustomUrl ? 'Encoded Direct URL' : 'Sample Preview URL'}
            </div>
            <div className="truncate font-mono text-xs text-zinc-800 dark:text-zinc-200">
              {displayData}
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyUrl}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {copiedUrl ? (
              <>
                <Check className="h-3 w-3 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy URL</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
            <InfinityIcon className="h-3.5 w-3.5" />
            <span>Direct link encoded inside QR · Never expires</span>
          </span>

          {!hasCustomUrl && (
            <button
              type="button"
              onClick={onLoadExample}
              className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              <Sparkles className="h-3 w-3" />
              <span>Load launch slide example</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
