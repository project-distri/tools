/**
 * @module components/QrPreviewStage
 * Live Multi-Context Preview Stage (Classic Vector SVG + 3x3 Halftone Photo QR Canvas) with
 * Closed-Loop 6-Axis Scanability Verifier, Copy PNG, SVG/PNG Downloads & Sample Showcase.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, Infinity as InfinityIcon, Sparkles } from 'lucide-react';
import QRCodeStyling from 'qr-code-styling';
import { SAMPLE_PREVIEW_URL } from '../data/presets';
import { evaluateQrScannability } from '../lib/contrast';
import { copyQrPngToClipboard, copyTextToClipboard } from '../lib/export';
import { renderPhotoQrToCanvas } from '../lib/halftoneQrRenderer';
import type { QrMatrixSnapshot } from '../lib/matrixAnalyzer';
import { buildQrStylingOptions } from '../lib/qrOptions';
import type { FixActionKind, ScanStressReport } from '../lib/scanVerifier';
import type { ExportPngSize, PreviewContext, QrStyleConfig } from '../types/qr';
import { ScanStressPanel } from './ScanStressPanel';

interface QrPreviewStageProps {
  encodedUrl: string;
  hasCustomUrl: boolean;
  style: QrStyleConfig;
  exportSize: ExportPngSize;
  matrix: QrMatrixSnapshot;
  photoImg: HTMLImageElement | null;
  logoImg: HTMLImageElement | null;
  stressReport: ScanStressReport | null;
  isVerifying: boolean;
  onDownload: (ext: 'svg' | 'png') => void;
  onLoadExample: () => void;
  onRerunStressCheck: () => void;
  onApplyStressFix: (fix: FixActionKind) => void;
}

const CONTEXT_TABS: Array<{ id: PreviewContext; label: string }> = [
  { id: 'qr', label: 'QR Code' },
  { id: 'slide', label: 'Slide Deck' },
  { id: 'flyer', label: 'Print Card' },
];

export function QrPreviewStage({
  encodedUrl,
  hasCustomUrl,
  style,
  exportSize,
  matrix,
  photoImg,
  logoImg,
  stressReport,
  isVerifying,
  onDownload,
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
      <div className="flex min-h-[360px] items-center justify-center bg-[radial-gradient(#e4e4e7_1px,transparent_1px)] bg-[length:16px_16px] bg-zinc-50/70 p-5 sm:p-8 dark:bg-[radial-gradient(#27272a_1px,transparent_1px)] dark:bg-zinc-950/70">
        {context === 'qr' && (
          <div className="flex flex-col items-center">
            <div
              className="overflow-hidden rounded-2xl border border-zinc-200/80 p-3 shadow-xl ring-1 ring-black/5 dark:border-zinc-800 dark:ring-white/10"
              style={{ backgroundColor: stageBgColor }}
            >
              {symbolFrame}
            </div>
          </div>
        )}

        {context === 'slide' && (
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-800 bg-gradient-to-br from-slate-900 via-zinc-900 to-indigo-950 p-6 text-white shadow-2xl">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-2.5">
                <span className="inline-block rounded-full border border-indigo-400/30 bg-indigo-500/20 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-indigo-200 uppercase">
                  Keynote Slide
                </span>
                <h3 className="text-lg leading-snug font-bold tracking-tight">
                  Try the live demo right now
                </h3>
                <p className="text-xs leading-relaxed text-zinc-300">
                  Point your phone camera at the QR code to open{' '}
                  <span className="font-mono text-indigo-300">{displayHost}</span>
                </p>
              </div>

              <div
                className="shrink-0 overflow-hidden rounded-xl p-2 shadow-lg"
                style={{ backgroundColor: stageBgColor }}
              >
                {symbolFrame}
              </div>
            </div>
          </div>
        )}

        {context === 'flyer' && (
          <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
            <div className="text-[11px] font-semibold tracking-widest text-indigo-600 uppercase dark:text-indigo-400">
              Scan To Open
            </div>
            <div className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {displayHost}
            </div>
            <div
              className="mt-4 inline-block overflow-hidden rounded-xl border border-zinc-200 p-2 shadow-xs dark:border-zinc-700"
              style={{ backgroundColor: stageBgColor }}
            >
              {symbolFrame}
            </div>
            <p className="mt-3 text-[11px] text-zinc-500 dark:text-zinc-400">
              Direct link · Never expires
            </p>
          </div>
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
