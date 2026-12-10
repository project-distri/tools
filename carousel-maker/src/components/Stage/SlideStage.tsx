import { Eye, Layers, MonitorSmartphone, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildTrackedCtaUrl, generateQrMatrix } from '../../engine/qrHelper';
import { preloadDeckImages, renderSlideToCanvas, type RenderedSlideTelemetry } from '../../engine/slideRenderer';
import { getPlatformSpec } from '../../presets/platforms';
import { ensureFontPairingReady } from '../../presets/themes';
import { useCarouselStore } from '../../state/store';
import type { TypographyGuardrailReport } from '../../types/carousel';

interface SlideStageProps {
  onGuardrailUpdate: (report: TypographyGuardrailReport) => void;
}

export function SlideStage({ onGuardrailUpdate }: SlideStageProps) {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const setDeck = useCarouselStore((s) => s.setDeck);
  const setUi = useCarouselStore((s) => s.setUi);
  const resetDeck = useCarouselStore((s) => s.resetDeck);

  const activeKit =
    brandKits.find((k) => k.id === deck.brandKitId) ?? brandKits[0]!;
  const spec = getPlatformSpec(deck.platformId);
  const activeSlideIndex = Math.max(
    0,
    deck.slides.findIndex((s) => s.id === deck.activeSlideId)
  );
  const activeSlide = deck.slides[activeSlideIndex] ?? deck.slides[0]!;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const telemetryRef = useRef<RenderedSlideTelemetry | null>(null);
  const [zoom, setZoom] = useState<'fit' | '75' | '100'>('fit');

  useEffect(() => {
    let cancelled = false;

    const paint = async () => {
      if (!canvasRef.current) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(spec.width * dpr);
      const targetH = Math.round(spec.height * dpr);

      const customFonts = [activeKit.customHeadingFont, activeKit.customBodyFont].filter(
        (f): f is NonNullable<typeof f> => Boolean(f)
      );

      // Resolve all async fonts, Base64 images, and QR matrix BEFORE touching canvas size
      // so the live preview never flashes blank between frames.
      const trackedUrl =
        activeSlide.archetype === 'cta-qr' && activeSlide.ctaShowQr
          ? buildTrackedCtaUrl(
              activeSlide.ctaUrl,
              deck.platformId,
              deck.title,
              activeSlide.trackWithDistriDash
            )
          : null;

      const [, images, precomputedQr] = await Promise.all([
        ensureFontPairingReady(activeKit.fontPairingId, customFonts),
        preloadDeckImages(deck.slides, activeKit),
        trackedUrl ? generateQrMatrix(trackedUrl) : Promise.resolve(null),
      ]);

      const canvas = canvasRef.current;
      if (cancelled || !canvas) return;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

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

  const handleStageClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef?.current;
    const t = telemetryRef.current;
    if (!canvas || !t) return;
    const rect = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * spec.width;
    const sy = ((e.clientY - rect.top) / rect.height) * spec.height;

    const hit = (box?: { x: number; y: number; w: number; h: number }) =>
      Boolean(box && sx >= box.x && sx <= box.x + box.w && sy >= box.y && sy <= box.y + box.h);

    if (hit(t.headlineBox)) {
      setUi({ leftTab: 'outline', focusField: 'headline' });
    } else if (hit(t.bodyBox)) {
      setUi({ leftTab: 'outline', focusField: 'body' });
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Contextual Top Stage Strip */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--surface-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex items-center gap-2 text-[11px]">
          <span className="font-mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
            Slide {activeSlideIndex + 1} / {deck.slides.length}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>·</span>
          <span className="font-mono-num" style={{ color: 'var(--text-secondary)' }}>
            {spec.width}×{spec.height} ({spec.ratioLabel})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Zoom selector */}
          <div
            className="flex rounded-md p-0.5 text-[10px]"
            style={{ backgroundColor: 'var(--surface-canvas)' }}
          >
            {(['fit', '75', '100'] as const).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className="rounded px-2 py-0.5 font-medium capitalize"
                style={{
                  backgroundColor: zoom === z ? 'var(--surface-raised)' : 'transparent',
                  color: zoom === z ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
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
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition"
            style={{
              backgroundColor: deck.showSafeZones
                ? 'var(--accent-primary)'
                : 'var(--surface-raised)',
              color: deck.showSafeZones ? 'var(--accent-foreground)' : 'var(--text-secondary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Safe Zones</span>
          </button>

          {deck.showSafeZones && (
            <button
              type="button"
              onClick={() =>
                setDeck((d) => {
                  d.showMockPlatformUi = !d.showMockPlatformUi;
                })
              }
              className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition"
              style={{
                backgroundColor: deck.showMockPlatformUi
                  ? 'var(--accent-primary)'
                  : 'var(--surface-raised)',
                color: deck.showMockPlatformUi
                  ? 'var(--accent-foreground)'
                  : 'var(--text-secondary)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <MonitorSmartphone className="h-3.5 w-3.5" />
              <span>Mock Feed UI</span>
            </button>
          )}

          <button
            type="button"
            onClick={resetDeck}
            title="Reset slides back to 8-slide sample starter"
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] transition hover:opacity-90"
            style={{
              backgroundColor: 'var(--surface-raised)',
              color: 'var(--text-secondary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* Platform Spec Hint Banner */}
      {spec.platformWarning && (
        <div
          className="flex items-center justify-between gap-2 border-b px-3 py-1 text-[10px]"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <div className="flex items-center gap-1.5">
            <Eye className="h-3 w-3 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <span>{spec.platformWarning}</span>
          </div>
          <span className="hidden shrink-0 font-mono-num opacity-75 sm:inline">
            {spec.maxSlidesNote}
          </span>
        </div>
      )}

      {/* Stage Viewport */}
      <div
        className="studio-scroll relative flex flex-1 overflow-auto p-4 sm:p-6"
        style={{ backgroundColor: 'var(--surface-canvas)' }}
      >
        <div className="m-auto flex flex-col items-center">
          <canvas
            ref={canvasRef}
            onClick={handleStageClick}
            aria-label="Carousel slide live preview canvas"
            title="Click headline or body copy to edit in left outline"
            className="cursor-pointer rounded-xl shadow-2xl transition-all"
            style={
              zoom === 'fit'
                ? {
                    maxWidth: '100%',
                    maxHeight: '56vh',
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
          <p className="mt-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Tip: Click any headline/body on canvas to jump to its editor · Exports omit Safe Zone lines cleanly
          </p>
        </div>
      </div>
    </div>
  );
}
