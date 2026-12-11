/**
 * @module SlideStage
 *
 * Role in app pipeline:
 *   Live high-DPI Canvas 2D slide preview stage positioned in the right studio column (`App.tsx`).
 *   Synchronously displays zoom controls (`Fit`, `75%`, `100%`), Safe Zone & Mock Platform UI
 *   overlay toggles, two-step Reset protection, platform dimension warnings, and interactive
 *   click-to-focus hit-testing on rendered headline/body regions.
 *
 * Coordinate Spaces & Rendering Pipeline:
 *   1. **Logical Slide Coordinates (`spec.width × spec.height`)**: E.g., `1080×1350` (LinkedIn 4:5),
 *      `1080×1440` (IG 3:4), or `1200×600` (X 2:1 grid). `renderSlideToCanvas` draws and reports
 *      `headlineBox` / `bodyBox` telemetry in this logical pixel coordinate system.
 *   2. **Canvas Backing Store (`targetW × targetH`)**: Multiplied by `dpr = Math.min(2, devicePixelRatio)`
 *      for sharp Retina text; `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` maps logical drawing calls
 *      to physical pixels cleanly.
 *   3. **CSS Viewport Display Space**: Either `'fit'` (`maxHeight: 520px` maintaining `aspectRatio`)
 *      or scaled CSS preview widths (`0.45×` for `'75'` and `0.65×` for `'100'` relative to spec px).
 *   4. **Hit-Testing**: `handleStageClick` projects `(clientX - rect.left) / rect.width * spec.width`
 *      back into logical slide space before testing bounding box containment.
 *
 * Critical Invariants & Gotchas:
 *   - Async font loading, image decoding, and QR matrix generation run concurrently via `Promise.all`
 *     before painting; the `cancelled` flag prevents out-of-order renders during rapid typing.
 *   - `includeSafeZones: true` is passed ONLY here in the live preview stage; `exporter.ts` passes
 *     `includeSafeZones: false` so Safe Zone guides and Mock UI chrome never leak into PDFs/ZIPs.
 *   - Deck Reset uses a 2-click confirmation state that automatically disarms after 3000ms.
 */

import { Eye, Layers, MonitorSmartphone, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildTrackedCtaUrl, generateQrMatrix } from '../../engine/qrHelper';
import {
  preloadDeckImages,
  renderSlideToCanvas,
  type RenderedSlideTelemetry,
} from '../../engine/slideRenderer';
import { getPlatformSpec } from '../../presets/platforms';
import { ensureFontPairingReady } from '../../presets/themes';
import { useCarouselStore } from '../../state/store';
import type { TypographyGuardrailReport } from '../../types/carousel';

/** Props accepted by {@link SlideStage}. */
interface SlideStageProps {
  /** Emits updated typography auto-fit and word-count diagnostics after each Canvas render. */
  onGuardrailUpdate: (report: TypographyGuardrailReport) => void;
  /** Switches left-rail workspace to the "Write" tab when a text region on Canvas is clicked. */
  onSelectHeadlineField?: () => void;
}

/**
 * Interactive live preview Canvas stage for the currently active carousel slide.
 */
export function SlideStage({
  onGuardrailUpdate,
  onSelectHeadlineField,
}: SlideStageProps) {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const setDeck = useCarouselStore((s) => s.setDeck);
  const setUi = useCarouselStore((s) => s.setUi);
  const loadExampleDeck = useCarouselStore((s) => s.loadExampleDeck);
  const resetDeck = useCarouselStore((s) => s.resetDeck);

  // Store guarantees >= 1 BrandKit and >= 1 SlideItem; clamp active index safely >= 0.
  const activeKit = brandKits.find((k) => k.id === deck.brandKitId) ?? brandKits[0]!;
  const spec = getPlatformSpec(deck.platformId);
  const activeSlideIndex = Math.max(
    0,
    deck.slides.findIndex((s) => s.id === deck.activeSlideId)
  );
  const activeSlide = deck.slides[activeSlideIndex] ?? deck.slides[0]!;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // Caches logical-space hit-test boxes returned by the latest completed Canvas render pass.
  const telemetryRef = useRef<RenderedSlideTelemetry | null>(null);
  const [zoom, setZoom] = useState<'fit' | '75' | '100'>('fit');
  const [confirmReset, setConfirmReset] = useState(false);

  // Auto-disarm two-step Reset confirmation after 3 seconds if the user doesn't click again.
  useEffect(() => {
    if (!confirmReset) return;
    const t = setTimeout(() => setConfirmReset(false), 3000);
    return () => clearTimeout(t);
  }, [confirmReset]);

  // Asynchronously preload fonts, images, and QR matrix, then render the active slide onto Canvas.
  useEffect(() => {
    let cancelled = false;

    const paint = async () => {
      if (!canvasRef.current) return;
      // Cap backing-store DPR at 2x to keep Canvas memory bounded on 3x/4x mobile displays.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(spec.width * dpr);
      const targetH = Math.round(spec.height * dpr);

      const customFonts = [activeKit.customHeadingFont, activeKit.customBodyFont].filter(
        (f): f is NonNullable<typeof f> => Boolean(f)
      );

      // Precompute QR boolean modules only when active slide renders a non-empty CTA QR card.
      const trackedUrl =
        activeSlide.archetype === 'cta-qr' && activeSlide.ctaShowQr && activeSlide.ctaUrl.trim()
          ? buildTrackedCtaUrl(
              activeSlide.ctaUrl,
              deck.platformId,
              deck.title || 'carousel',
              activeSlide.trackWithDistriDash
            )
          : null;

      // Parallelize webfont registration, image decoding, and QR generation before touching Canvas.
      const [, images, precomputedQr] = await Promise.all([
        ensureFontPairingReady(activeKit.fontPairingId, customFonts),
        preloadDeckImages(deck.slides, activeKit),
        trackedUrl ? generateQrMatrix(trackedUrl) : Promise.resolve(null),
      ]);

      const canvas = canvasRef.current;
      if (cancelled || !canvas) return;
      // Resize backing buffer only when dimensions or DPR actually change to avoid reallocation flicker.
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Reset transform matrix to logical `spec.width × spec.height` units scaled by `dpr`.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, spec.width, spec.height);

      const telemetry = await renderSlideToCanvas(ctx, {
        deck,
        slideIndex: activeSlideIndex,
        brandKit: activeKit,
        spec,
        images,
        includeSafeZones: true,
        precomputedQr,
      });

      if (!cancelled) {
        telemetryRef.current = telemetry;
        onGuardrailUpdate(telemetry.report);
      }
    };

    void paint();
    return () => {
      cancelled = true;
    };
  }, [deck, activeKit, activeSlide, activeSlideIndex, spec, onGuardrailUpdate]);

  /**
   * Projects CSS pointer coordinates on `<canvas>` into logical `spec.width × spec.height` space
   * and triggers focus routing to the Headline or Body editor when clicking a rendered text box.
   */
  const handleStageClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const t = telemetryRef.current;
    if (!canvas || !t) return;
    const rect = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * spec.width;
    const sy = ((e.clientY - rect.top) / rect.height) * spec.height;

    const hit = (box?: { x: number; y: number; w: number; h: number }) =>
      Boolean(box && sx >= box.x && sx <= box.x + box.w && sy >= box.y && sy <= box.y + box.h);

    if (hit(t.headlineBox)) {
      onSelectHeadlineField?.();
      setUi({ leftTab: 'outline', focusField: 'headline' });
    } else if (hit(t.bodyBox)) {
      onSelectHeadlineField?.();
      setUi({ leftTab: 'outline', focusField: 'body' });
    }
  };

  // Detect completely empty slide state so stage footer offers a quick "load example" prompt.
  const isBlankSlide =
    !activeSlide.eyebrow.trim() &&
    !activeSlide.headline.trim() &&
    !activeSlide.body.trim() &&
    !activeSlide.statValue.trim() &&
    !activeSlide.mythText.trim() &&
    !activeSlide.factText.trim() &&
    !activeSlide.quoteAuthor.trim() &&
    !activeSlide.imageDataUrl &&
    !activeSlide.imageCaption.trim() &&
    !activeSlide.ctaButtonText.trim() &&
    !activeSlide.ctaUrl.trim() &&
    !activeSlide.checklistItems.some((item) => item.trim().length > 0);

  return (
    <div className="flex flex-col">
      {/* Top Stage Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-mono-num font-bold text-zinc-900 dark:text-zinc-100">
            Slide {activeSlideIndex + 1} / {deck.slides.length}
          </span>
          <span className="text-zinc-300 dark:text-zinc-700">·</span>
          <span className="font-mono-num text-[11px] text-zinc-500 dark:text-zinc-400">
            {spec.width}×{spec.height} ({spec.ratioLabel})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Preview Zoom Preset Selector */}
          <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 text-[10px] dark:border-zinc-800 dark:bg-zinc-900">
            {(['fit', '75', '100'] as const).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  zoom === z
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {z === 'fit' ? 'Fit' : `${z}%`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setDeck((d) => {
                d.showSafeZones = !d.showSafeZones;
              })
            }
            className={`studio-focus inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition ${
              deck.showSafeZones
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Safe Zones</span>
          </button>

          {/* Mock Platform Chrome overlay is only meaningful when Safe Zones preview is active */}
          {deck.showSafeZones && (
            <button
              type="button"
              onClick={() =>
                setDeck((d) => {
                  d.showMockPlatformUi = !d.showMockPlatformUi;
                })
              }
              className={`studio-focus inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition ${
                deck.showMockPlatformUi
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
              }`}
            >
              <MonitorSmartphone className="h-3.5 w-3.5" />
              <span>Mock UI</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!confirmReset) {
                setConfirmReset(true);
                return;
              }
              setConfirmReset(false);
              resetDeck();
            }}
            title="Clear deck and reset back to blank layout"
            className={`studio-focus inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] transition ${
              confirmReset
                ? 'border-rose-500 bg-rose-600 font-semibold text-white'
                : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            <span>{confirmReset ? 'Confirm?' : 'Reset'}</span>
          </button>
        </div>
      </div>

      {/* Platform Spec Guidance */}
      {spec.platformWarning && (
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200/80 bg-zinc-50/40 px-4 py-1.5 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-400">
          <div className="flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <span>{spec.platformWarning}</span>
          </div>
          <span className="hidden shrink-0 font-mono-num text-[10px] opacity-80 sm:inline">
            {spec.maxSlidesNote}
          </span>
        </div>
      )}

      {/* Generous Neutral Matte Stage */}
      <div className="studio-scroll flex justify-center overflow-auto bg-zinc-100/80 p-5 sm:p-7 dark:bg-zinc-950">
        <div className="flex flex-col items-center">
          {/* CSS dimensions control preview scale independently from 2× DPR Canvas backing store */}
          <canvas
            ref={canvasRef}
            onClick={handleStageClick}
            aria-label="Carousel slide live preview canvas"
            title="Click headline or body copy to edit in Write tab"
            className="cursor-pointer rounded-xl shadow-xl ring-1 ring-black/5 transition-all dark:ring-white/10"
            style={
              zoom === 'fit'
                ? {
                    maxWidth: '100%',
                    maxHeight: '520px',
                    width: 'auto',
                    height: 'auto',
                    aspectRatio: `${spec.width} / ${spec.height}`,
                  }
                : {
                    width: Math.round(spec.width * (zoom === '75' ? 0.45 : 0.65)),
                    height: Math.round(spec.height * (zoom === '75' ? 0.45 : 0.65)),
                  }
            }
          />

          {isBlankSlide ? (
            <p className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <span>Showing blank wireframe — write in the left panel or</span>
              <button
                type="button"
                onClick={loadExampleDeck}
                className="font-semibold text-indigo-600 underline hover:text-indigo-700 dark:text-indigo-400"
              >
                load a DistriDash example
              </button>
            </p>
          ) : (
            <p className="mt-3 text-[11px] text-zinc-500 dark:text-zinc-400">
              Click any region to edit · Safe zones automatically stripped on PDF/ZIP export
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
