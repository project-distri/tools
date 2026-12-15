/**
 * @module StageCanvas
 * Interactive preview stage coordinating Canvas 2D/WebGL2 rendering, DPI scaling, and overlays.
 *
 * Role in app pipeline:
 * - Renders the live scene (`renderScene`) for `'screenshot'`, `'code'`, `'multi'`, and `'motion'`
 *   modes inside a scrollable dotted-grid studio viewport.
 * - Composes three aligned DOM/SVG layers over the `<canvas>` preview container:
 *   1. `SafeZoneOverlay` (`z-10`, pointer-events-none platform guides).
 *   2. `AnnotationOverlay` (`z-20`, vector selection/drag/crop/WCAG handles in `screenshot`/`code`).
 *   3. Floating HUD chrome (`showSampleHint`, Motion play/pause pill, bottom-left telemetry,
 *      `BottomAnnotateDock`, and `PeakEndToast`).
 *
 * Coordinate Spaces & Scaling Invariants:
 * - Logical canvas size (`subjectBox.canvasWidth × subjectBox.canvasHeight`) is computed at `1×`.
 * - CSS display frame size (`cssFrame.width × cssFrame.height` in CSS px) scales logical size by
 *   `fitScale` (fitting inside `viewportSize` minus `padX=48` / `padY=64`) or fixed `zoomUi` (`1`/`2`).
 * - Canvas backing-store pixel dimensions multiply logical size by
 *   `renderScale = Math.min(2.5, Math.max(0.5, cssFrame.scale * dpr))` where `dpr <= 3`.
 *   Keeping `renderScale` capped at `2.5` ensures crisp Retina previews without stalling interactive
 *   pointer drags on 4K/3x displays; full `1×..4×` exports run in `exportPipeline`.
 * - The preview container uses `m-auto` inside a `flex overflow-auto` parent rather than
 *   `items-center justify-center`, preventing top/left scroll clipping at `100%`/`200%` zoom.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Pause, Play, Plus } from 'lucide-react';
import type { LoadedAssetEntry } from '../engine/renderer2d';
import { renderScene, resolveModeSubjectSurface } from '../engine/renderer2d';
import { computeSubjectLayout } from '../engine/geometry';
import { renderWebglTiltedQuad } from '../engine/webglTilt';
import { computeMotionFrameTransform } from '../workers/video.worker';
import { useStudioStore } from '../state/store';
import { AnnotationOverlay } from './AnnotationOverlay';
import { BottomAnnotateDock } from './BottomAnnotateDock';
import { PeakEndToast } from './PeakEndToast';
import { SafeZoneOverlay } from './SafeZoneOverlay';

/** Props for {@link StageCanvas}. */
interface StageCanvasProps {
  /** Map of decoded source images and `<video>` elements keyed by `assetId`. */
  assets: Map<string, LoadedAssetEntry>;
  /** Shiki-rendered offscreen `<canvas>` used as the subject image when `doc.mode === 'code'`. */
  codeCanvas: HTMLCanvasElement | null;
  /** Rendered offscreen Social/Testimonial card `<canvas>` used when `doc.mode === 'post'`. */
  postCanvas?: HTMLCanvasElement | null;
  /** Decoded custom wallpaper image for `background.mode === 'wallpaper'`. */
  customWallpaper: CanvasImageSource | null;
  /** Triggers the hidden logo uploader `<input>` in `App.tsx`. */
  onAddLogoClick: () => void;
  /** Copies shareable `#hash` style URL when triggered from `PeakEndToast`. */
  onCopyStyleLink: () => void;
  /** Confirmation state passed through to `PeakEndToast`. */
  styleLinkCopied: boolean;
  /** Quick Auto-Balance toggle surfaced inside the selected-frame contextual pill. */
  onToggleAutoBalance?: () => void;
  /** Quick Copy PNG action surfaced inside the selected-frame contextual pill. */
  onQuickCopy?: () => void;
}

/**
 * Responsive stage canvas host managing live 2D/WebGL2 drawing, motion rAF playback, and stage HUDs.
 */
export function StageCanvas({
  assets,
  codeCanvas,
  postCanvas = null,
  customWallpaper,
  onAddLogoClick,
  onCopyStyleLink,
  styleLinkCopied,
  onToggleAutoBalance,
  onQuickCopy,
}: StageCanvasProps) {
  const doc = useStudioStore((s) => s);
  const setUi = useStudioStore((s) => s.setUi);

  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 920, height: 620 });
  // Cap DPR at 3 so ultra-dense mobile viewports do not blow up live canvas backing-store budgets.
  const [dpr, setDpr] = useState(() =>
    typeof window !== 'undefined' ? Math.min(3, window.devicePixelRatio || 1) : 1
  );
  const motionPlaying = doc.ui.motionPlaying;
  const motionProgress = doc.ui.motionProgress;

  // Resolve dynamic offscreen surfaces (`codeCanvas` / `postCanvas`) through canonical engine resolver
  const activeSubject = useMemo(() => {
    const base = doc.subjects.find((s) => s.id === doc.ui.activeSubjectId) ?? doc.subjects[0]!;
    return resolveModeSubjectSurface(doc, base, { codeCanvas, postCanvas }).subject;
  }, [doc, codeCanvas, postCanvas]);

  // Compute logical 1× layout box shared by canvas rendering, SafeZoneOverlay, and AnnotationOverlay.
  const subjectBox = useMemo(
    () => computeSubjectLayout(activeSubject, doc, 1),
    [activeSubject, doc]
  );

  // Measure viewport & react to display DPI changes across monitors
  useEffect(() => {
    const el = stageViewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setViewportSize({
        width: Math.max(240, Math.round(entry.contentRect.width)),
        height: Math.max(200, Math.round(entry.contentRect.height)),
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-bind media query whenever `dpr` changes so dragging browser windows between 1x/2x monitors updates sharply.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const updateDpr = () => setDpr(Math.min(3, window.devicePixelRatio || 1));
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener?.('change', updateDpr);
    window.addEventListener('resize', updateDpr);
    return () => {
      mq.removeEventListener?.('change', updateDpr);
      window.removeEventListener('resize', updateDpr);
    };
  }, [dpr]);

  // Motion mode live preview rAF loop: resumes seamlessly from `motionProgress` after pausing/scrubbing.
  useEffect(() => {
    if (doc.mode !== 'motion' || !motionPlaying) return;
    let rafId = 0;
    const durationMs = Math.max(1000, doc.motion.durationSec * 1000);
    const startOffset = useStudioStore.getState().ui.motionProgress * durationMs;
    const start = performance.now() - startOffset;
    const tick = (now: number) => {
      const elapsed = (now - start) % durationMs;
      setUi({ motionProgress: elapsed / durationMs });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [doc.mode, doc.motion.durationSec, motionPlaying, setUi]);

  // Compute CSS preview frame size inside available viewport (subtracting `p-6` 24px*2 padding + vertical HUD margin).
  const cssFrame = useMemo(() => {
    const padX = 48;
    const padY = 64;
    const availW = Math.max(180, viewportSize.width - padX);
    const availH = Math.max(160, viewportSize.height - padY);
    const fitScale = Math.min(availW / subjectBox.canvasWidth, availH / subjectBox.canvasHeight);
    const scale = doc.ui.zoomUi === 'fit' ? fitScale : doc.ui.zoomUi;
    return {
      width: Math.round(subjectBox.canvasWidth * scale),
      height: Math.round(subjectBox.canvasHeight * scale),
      scale,
    };
  }, [viewportSize, subjectBox.canvasWidth, subjectBox.canvasHeight, doc.ui.zoomUi]);

  // Compute animated motion delta via shared timeline interpolator
  const motionTransform = useMemo(() => {
    if (doc.mode !== 'motion') return undefined;
    return computeMotionFrameTransform(
      doc.motion.preset,
      motionProgress,
      doc.motion.durationSec,
      doc.motion.zoomEvents,
      {
        loopMode: doc.motion.loopMode,
        easing: doc.motion.easing,
        revealAnnotations: doc.motion.revealAnnotations,
      }
    );
  }, [
    doc.mode,
    doc.motion.preset,
    doc.motion.durationSec,
    doc.motion.zoomEvents,
    doc.motion.loopMode,
    doc.motion.easing,
    doc.motion.revealAnnotations,
    motionProgress,
  ]);

  // Execute live 2D / WebGL2 Stage render into backing-store resolution `[0.5..2.5] × logical size`.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderScale = Math.min(2.5, Math.max(0.5, cssFrame.scale * dpr));
    const targetW = Math.max(1, Math.round(subjectBox.canvasWidth * renderScale));
    const targetH = Math.max(1, Math.round(subjectBox.canvasHeight * renderScale));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Only engage the WebGL2 3D quad perspective + ACES glare shader when pitch/yaw tilt is active.
    renderScene(ctx, doc, assets, {
      scale: renderScale,
      codeCanvas,
      postCanvas,
      customWallpaper,
      webglTiltHook:
        activeSubject.tiltX !== 0 || activeSubject.tiltY !== 0 || (motionTransform?.tiltXDelta || 0) !== 0 || (motionTransform?.tiltYDelta || 0) !== 0
          ? renderWebglTiltedQuad
          : undefined,
      motionTransform,
    });
  }, [doc, assets, codeCanvas, postCanvas, customWallpaper, cssFrame.scale, dpr, subjectBox.canvasWidth, subjectBox.canvasHeight, activeSubject.tiltX, activeSubject.tiltY, motionTransform]);

  const isTransparentPreview =
    doc.background.mode === 'transparent' || doc.exportPrefs.transparentBackground;

  return (
    <div
      ref={stageViewportRef}
      className="studio-scroll relative flex flex-1 overflow-auto p-6"
      style={{
        backgroundColor: 'var(--surface-canvas)',
        backgroundImage:
          'radial-gradient(circle at 1px 1px, rgba(128, 128, 144, 0.14) 1px, transparent 0)',
        backgroundSize: '20px 20px',
      }}
    >
      {/* Main Preview Canvas Container (m-auto keeps 100%/200% zoom scrollable on all 4 edges) */}
      <div
        className="relative m-auto shrink-0 rounded-lg shadow-2xl"
        style={{
          width: `${cssFrame.width}px`,
          height: `${cssFrame.height}px`,
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.45)',
          ...(isTransparentPreview
            ? {
                backgroundImage:
                  'linear-gradient(45deg, #27272A 25%, transparent 25%), linear-gradient(-45deg, #27272A 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #27272A 75%), linear-gradient(-45deg, transparent 75%, #27272A 75%)',
                backgroundSize: '18px 18px',
                backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0',
                backgroundColor: '#1E1E22',
              }
            : {}),
        }}
      >
        {/* ShotCandy subtle artboard corner framing brackets */}
        <span className="pointer-events-none absolute -top-2 -left-2 z-20 h-3 w-3 rounded-tl-sm border-t-2 border-l-2 opacity-60" style={{ borderColor: 'var(--accent-primary)' }} />
        <span className="pointer-events-none absolute -top-2 -right-2 z-20 h-3 w-3 rounded-tr-sm border-t-2 border-r-2 opacity-60" style={{ borderColor: 'var(--accent-primary)' }} />
        <span className="pointer-events-none absolute -bottom-2 -left-2 z-20 h-3 w-3 rounded-bl-sm border-b-2 border-l-2 opacity-60" style={{ borderColor: 'var(--accent-primary)' }} />
        <span className="pointer-events-none absolute -bottom-2 -right-2 z-20 h-3 w-3 rounded-br-sm border-b-2 border-r-2 opacity-60" style={{ borderColor: 'var(--accent-primary)' }} />

        <div className="relative h-full w-full overflow-hidden rounded-lg">
          <canvas
            ref={canvasRef}
            className="block h-full w-full"
            aria-label="Screenshot studio stage canvas"
          />

          {/* Platform crop & UI danger zone guide layer (`z-10`, pointer-events-none) */}
          <SafeZoneOverlay
            visible={doc.canvas.showSafeZones}
            presetId={doc.canvas.presetId}
            canvasWidth={subjectBox.canvasWidth}
            canvasHeight={subjectBox.canvasHeight}
          />

          {/* Interactive annotation & crop layer (`z-20`, active in Screenshot, Post, and Code modes) */}
          {(doc.mode === 'screenshot' || doc.mode === 'post' || doc.mode === 'code') && (
            <AnnotationOverlay
              canvasWidth={subjectBox.canvasWidth}
              canvasHeight={subjectBox.canvasHeight}
              subjectBox={subjectBox}
              subject={activeSubject}
              layers={doc.layers}
              selectedLayerIds={doc.ui.selectedLayerIds}
              activeTool={doc.ui.activeTool}
              isCropping={doc.ui.isCropping}
              displayCanvasRef={canvasRef}
              onToggleAutoBalance={onToggleAutoBalance}
              onQuickCopy={onQuickCopy}
            />
          )}
        </div>
      </div>

      {/* Motion playback toggle pill */}
      {doc.mode === 'motion' && (
        <div
          className="absolute top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1 text-xs shadow-lg"
          style={{
            backgroundColor: 'var(--surface-popover)',
            border: '1px solid var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <button
            type="button"
            onClick={() => setUi({ motionPlaying: !motionPlaying })}
            className="inline-flex items-center gap-1 font-medium"
          >
            {motionPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{motionPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <span style={{ color: 'var(--border-strong)' }}>|</span>
          <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {(motionProgress * doc.motion.durationSec).toFixed(1)}s / {doc.motion.durationSec}s
          </span>
        </div>
      )}

      {/* Bottom-left Technical Telemetry Bar */}
      <div
        className="pointer-events-none absolute bottom-3 left-3 z-20 hidden items-center gap-2 rounded-lg px-2.5 py-1 font-mono text-[11px] sm:inline-flex"
        style={{
          backgroundColor: 'var(--surface-popover)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-secondary)',
        }}
      >
        <span>
          {subjectBox.canvasWidth}×{subjectBox.canvasHeight}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>·</span>
        <span>{activeSubject.declaredPpi} PPI</span>
        {subjectBox.isPixelExactEligible && (
          <>
            <span style={{ color: 'var(--text-muted)' }}>·</span>
            <span style={{ color: 'var(--status-success)' }}>1:1 Pixel-Exact</span>
          </>
        )}
      </div>

      {/* Floating Annotate Dock (Screenshot, Post & Code modes, hidden while cropping) */}
      {(doc.mode === 'screenshot' || doc.mode === 'post' || doc.mode === 'code') && !doc.ui.isCropping && (
        <div className="pointer-events-none absolute right-0 bottom-3 left-0 z-30 flex justify-center px-3">
          <div className="pointer-events-auto">
            <BottomAnnotateDock
              activeTool={doc.ui.activeTool}
              onSelectTool={(tool) => setUi({ activeTool: tool })}
              onAddLogoClick={onAddLogoClick}
            />
          </div>
        </div>
      )}

      {/* Floating Bottom-Right Zoom Pill (- % + / Reset to Fit) */}
      <div
        className="absolute right-3 bottom-3 z-20 hidden items-center gap-0.5 rounded-lg px-1 py-0.5 font-mono text-[11px] shadow-md md:inline-flex"
        style={{
          backgroundColor: 'var(--surface-popover)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
        role="group"
        aria-label="Stage zoom controls"
      >
        <button
          type="button"
          aria-label="Zoom out stage"
          onClick={() => {
            const steps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
            const prev = [...steps].reverse().find((z) => z < cssFrame.scale - 0.02) ?? 0.25;
            setUi({ zoomUi: prev });
          }}
          className="studio-focus inline-flex h-6 w-6 items-center justify-center rounded hover:bg-white/10"
        >
          <Minus className="h-3 w-3" />
        </button>
        <button
          type="button"
          title="Click to reset zoom to Fit"
          onClick={() => setUi({ zoomUi: 'fit' })}
          className="studio-focus min-w-[44px] rounded px-1.5 py-0.5 text-center hover:bg-white/10"
        >
          {Math.round(cssFrame.scale * 100)}%
        </button>
        <button
          type="button"
          aria-label="Zoom in stage"
          onClick={() => {
            const steps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
            const next = steps.find((z) => z > cssFrame.scale + 0.02) ?? 2;
            setUi({ zoomUi: next });
          }}
          className="studio-focus inline-flex h-6 w-6 items-center justify-center rounded hover:bg-white/10"
        >
          <Plus className="h-3 w-3" />
        </button>
      </div>

      {/* Peak-End Export Toast (Bottom-Right cleared above bottom dock & zoom pill) */}
      <div className="absolute right-3 bottom-14 z-40">
        <PeakEndToast
          visible={Boolean(doc.ui.lastSavedToast?.visible)}
          headline={doc.ui.lastSavedToast?.headline ?? ''}
          onCopyStyleLink={onCopyStyleLink}
          styleLinkCopied={styleLinkCopied}
          onDismiss={() => setUi({ lastSavedToast: null })}
        />
      </div>
    </div>
  );
}
