import { useEffect, useMemo, useRef, useState } from 'react';
import { computeRenderLayout, getCroppedDimensions } from '../lib/geometry';
import { renderComposition } from '../lib/exportEngine';
import type {
  AnnotationItem,
  CropRect,
  ExportFormat,
  ExportScale,
  ImageAnalysis,
  StudioState,
  ToolMode,
} from '../types/studio';
import { AnnotationOverlay } from './AnnotationOverlay';
import { FloatingModePill, PeakEndToast, SampleHintPill } from './FloatingToolbars';

interface CanvasStageProps {
  sourceImage: CanvasImageSource | null;
  sourceWidth: number;
  sourceHeight: number;
  isSample: boolean;
  pastePulse: boolean;
  state: StudioState;
  analysis: ImageAnalysis;
  toolMode: ToolMode;
  selectedId: string | null;
  isCropping: boolean;
  draftCrop: CropRect;
  exportScale: ExportScale;
  exportFormat: ExportFormat;
  toastInfo: { visible: boolean; headline: string };
  onSelectAnnotation: (id: string | null) => void;
  onChangeMode: (mode: ToolMode) => void;
  onChangeAnnotations: (next: AnnotationItem[], commitHistory?: boolean) => void;
  onChangeCrop: (next: CropRect) => void;
  onApplyCrop: () => void;
  onResetCrop: () => void;
  onCancelCrop: () => void;
  onUpdatePosition: (offsetX: number, offsetY: number, commitHistory: boolean) => void;
  onUploadClick: () => void;
  onDismissToast: () => void;
}

export function CanvasStage({
  sourceImage,
  sourceWidth,
  sourceHeight,
  isSample,
  pastePulse,
  state,
  analysis,
  toolMode,
  selectedId,
  isCropping,
  draftCrop,
  exportScale,
  exportFormat,
  toastInfo,
  onSelectAnnotation,
  onChangeMode,
  onChangeAnnotations,
  onChangeCrop,
  onApplyCrop,
  onResetCrop,
  onCancelCrop,
  onUpdatePosition,
  onUploadClick,
  onDismissToast,
}: CanvasStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [stageSize, setStageSize] = useState({ width: 760, height: 560 });
  const [dpr, setDpr] = useState(() =>
    typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1
  );
  const [mockupDrag, setMockupDrag] = useState<{
    startClientX: number;
    startClientY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);
  const [magnetic, setMagnetic] = useState({ x: false, y: false });

  // Measure available stage dimensions cleanly
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Re-sync DPR automatically when moving window between Retina and standard displays
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    let cleanups: (() => void) | null = null;
    const attach = () => {
      const currentDpr = Math.max(1, window.devicePixelRatio || 1);
      setDpr(currentDpr);
      const mq = window.matchMedia(`(resolution: ${currentDpr}dppx)`);
      const onChange = () => {
        cleanups?.();
        attach();
      };
      mq.addEventListener?.('change', onChange);
      cleanups = () => mq.removeEventListener?.('change', onChange);
    };
    attach();
    return () => cleanups?.();
  }, []);

  // When cropping, preview uncropped full image so user can freely adjust bounds
  const activeRenderState = useMemo<StudioState>(() => {
    if (!isCropping) return state;
    return {
      ...state,
      crop: { x: 0, y: 0, width: 1, height: 1 },
      annotations: [],
    };
  }, [state, isCropping]);

  const layout = useMemo(
    () => computeRenderLayout(sourceWidth, sourceHeight, activeRenderState),
    [sourceWidth, sourceHeight, activeRenderState]
  );

  // Compute CSS preview scale preserving aspect ratio with generous 40-64px breathing room
  const padReserve = stageSize.width >= 768 ? 96 : 36;
  const maxAvailW = Math.max(220, stageSize.width - padReserve);
  const maxAvailH = Math.max(180, stageSize.height - padReserve);
  const fitRatio = Math.min(1, maxAvailW / layout.canvasWidth, maxAvailH / layout.canvasHeight);
  const cssWidth = Math.max(160, Math.round(layout.canvasWidth * fitRatio));
  const cssHeight = Math.max(120, Math.round(layout.canvasHeight * fitRatio));

  // Reposition mockup frame directly on canvas
  useEffect(() => {
    if (!mockupDrag) return;
    const posRef = { x: mockupDrag.startOffsetX, y: mockupDrag.startOffsetY };

    const handleMove = (e: PointerEvent) => {
      const dxPx = e.clientX - mockupDrag.startClientX;
      const dyPx = e.clientY - mockupDrag.startClientY;
      const lockX = e.shiftKey && Math.abs(dyPx) > Math.abs(dxPx);
      const lockY = e.shiftKey && Math.abs(dxPx) >= Math.abs(dyPx);

      const spanX = Math.max(100, cssWidth * 0.45);
      const spanY = Math.max(100, cssHeight * 0.45);

      let nextX = lockX ? mockupDrag.startOffsetX : mockupDrag.startOffsetX + dxPx / spanX;
      let nextY = lockY ? mockupDrag.startOffsetY : mockupDrag.startOffsetY + dyPx / spanY;

      nextX = Math.max(-1, Math.min(1, nextX));
      nextY = Math.max(-1, Math.min(1, nextY));

      const snapX = Math.abs(nextX) < 0.045;
      const snapY = Math.abs(nextY) < 0.045;
      if (snapX) nextX = 0;
      if (snapY) nextY = 0;

      posRef.x = nextX;
      posRef.y = nextY;
      setMagnetic({ x: snapX, y: snapY });
      onUpdatePosition(nextX, nextY, false);
    };

    const handleUp = () => {
      setMagnetic({ x: false, y: false });
      onUpdatePosition(posRef.x, posRef.y, true);
      setMockupDrag(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [mockupDrag, cssWidth, cssHeight, onUpdatePosition]);

  // Paint live HTML5 Canvas preview
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !sourceImage) return;

    const backingW = Math.max(1, Math.round(cssWidth * dpr));
    const backingH = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const totalScale = (cssWidth / layout.canvasWidth) * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    renderComposition(ctx, {
      state: activeRenderState,
      analysis,
      sourceImage,
      sourceWidth,
      sourceHeight,
      scale: totalScale,
      fastMode: Boolean(mockupDrag),
    });
  }, [
    sourceImage,
    sourceWidth,
    sourceHeight,
    activeRenderState,
    analysis,
    cssWidth,
    cssHeight,
    dpr,
    layout.canvasWidth,
    mockupDrag,
  ]);

  const cropped = getCroppedDimensions(sourceWidth, sourceHeight, state.crop);
  const fitPct = Math.round(fitRatio * 100);
  const exportW = Math.round(layout.canvasWidth * exportScale);
  const exportH = Math.round(layout.canvasHeight * exportScale);

  return (
    <section
      ref={stageRef}
      className="relative flex min-h-[340px] flex-1 flex-col items-center justify-center overflow-hidden p-4 sm:p-8 lg:p-10"
      style={{ backgroundColor: 'var(--bg-stage)' }}
      aria-label="Mockup canvas stage"
    >
      {/* Top-Center Floating Mode Pill */}
      <div className="pointer-events-auto z-20 mb-3 lg:absolute lg:top-4 lg:mb-0">
        <FloatingModePill
          toolMode={toolMode}
          isCropping={isCropping}
          onChangeMode={onChangeMode}
          onApplyCrop={onApplyCrop}
          onResetCrop={onResetCrop}
          onCancelCrop={onCancelCrop}
        />
      </div>

      {/* Centered HTML5 Canvas + Transparent Checkerboard + SVG Overlay */}
      <div
        className={`relative rounded-lg shadow-2xl transition-shadow duration-300 ${
          state.backgroundMode === 'transparent' ? 'transparent-checker' : ''
        }`}
        style={{
          width: `${cssWidth}px`,
          height: `${cssHeight}px`,
          boxShadow: pastePulse
            ? '0 0 0 3px var(--accent-primary), 0 24px 64px rgba(0,0,0,0.45)'
            : '0 20px 60px rgba(0,0,0,0.38)',
        }}
      >
        <canvas
          ref={canvasRef}
          style={{
            width: `${cssWidth}px`,
            height: `${cssHeight}px`,
            display: 'block',
            borderRadius: '6px',
          }}
        />

        <AnnotationOverlay
          layout={layout}
          tiltDeg={activeRenderState.tiltDeg}
          toolMode={toolMode}
          isCropping={isCropping}
          draftCrop={draftCrop}
          annotations={state.annotations}
          selectedId={selectedId}
          magneticX={magnetic.x}
          magneticY={magnetic.y}
          onSelect={onSelectAnnotation}
          onChangeAnnotations={onChangeAnnotations}
          onChangeCrop={onChangeCrop}
          onFinishDrawTool={() => onChangeMode('select')}
          onDragMockupStart={(clientX, clientY) => {
            setMockupDrag({
              startClientX: clientX,
              startClientY: clientY,
              startOffsetX: state.offsetX,
              startOffsetY: state.offsetY,
            });
          }}
        />
      </div>

      {/* Non-blocking Sample Replacement Pill */}
      {isSample && !isCropping && !toastInfo.visible && (
        <div className="pointer-events-auto z-20 mt-3 lg:absolute lg:bottom-11">
          <SampleHintPill onUploadClick={onUploadClick} />
        </div>
      )}

      {/* Bottom-Left Monospace Telemetry Pill */}
      <div
        className="font-mono pointer-events-none z-10 mt-2 hidden rounded-lg px-2.5 py-1 text-[11px] lg:absolute lg:bottom-3 lg:left-3 lg:mt-0 lg:block"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-secondary)',
        }}
      >
        Fit {fitPct}% · {cropped.width}×{cropped.height} → {exportW}×{exportH} ({exportScale}×{' '}
        {exportFormat.toUpperCase()})
      </div>

      {/* Peak-End Post-Export Toast (max once per session) */}
      <div className="pointer-events-auto absolute right-4 bottom-4 z-30">
        <PeakEndToast
          visible={toastInfo.visible}
          headline={toastInfo.headline}
          scale={exportScale}
          format={exportFormat}
          onDismiss={onDismissToast}
        />
      </div>
    </section>
  );
}
