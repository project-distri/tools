/**
 * @module components/StageCompositorView
 *
 * Mounts the dual-tier GPU compositor canvas (`WebGpuCompositor` primary WGSL pipeline with
 * automatic `WebglFallbackCompositor` WebGL2/Canvas2D fallback), synchronizes active OPFS/IDB
 * screen + webcam `<video>` elements with `playheadMs`, drives `createPreviewRenderLoop` with
 * tab-visibility suspension and `33 ms -> 150 ms` high-res settle passes, and overlays
 * interactive `<MaskGimbalOverlay />` handles.
 */
import { FolderOpen, ShieldCheck, Video } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { renderBurnedCaptionOverlay } from "../ai/captionRenderer";
import { resolveClipSourceTimeSec } from "../audio/useAudioPreviewSync";
import {
  WebcamCutoutProcessor,
  type WebcamEffectStatus,
} from "../camera-ai/webcamEffectProcessor";
import { computeProjectedFootageQuad } from "../compositor/maskHomography";
import { resolveCanvasDimensions } from "../compositor/presets";
import {
  createPreviewRenderLoop,
  type PreviewRenderLoopHandle,
} from "../compositor/renderLoop";
import type { CompositorBackendKind, StudioCompositorBackend } from "../compositor/types";
import { WebglFallbackCompositor } from "../compositor/webgl/WebglFallbackCompositor";
import { WebGpuCompositor } from "../compositor/webgpu/WebGpuCompositor";
import type { InterpolatedZoom } from "../physics/cameraMath";
import type { SmoothedCursorFrame } from "../physics/cursorPipeline";
import type {
  CanvasAppearance,
  CaptionCue,
  ClipRegion,
  MaskRegion,
  Point2D,
  StudioMediaAsset,
} from "../schema/project";
import { resolveProjectMediaBlob } from "../storage/projectPersistence";
import { MaskGimbalOverlay } from "./MaskGimbalOverlay";

interface StageCompositorViewProps {
  playheadMs: number;
  playing: boolean;
  appearance: CanvasAppearance;
  screenAsset: StudioMediaAsset | null;
  webcamAsset: StudioMediaAsset | null;
  sampledZoom: InterpolatedZoom;
  sampledCursor: SmoothedCursorFrame | null;
  masks: readonly MaskRegion[];
  clips?: ClipRegion[];
  captionCues?: CaptionCue[];
  selectedMaskId: string | null;
  selectedZoomActive: boolean;
  onSelectMask: (id: string) => void;
  onUpdateMaskQuad: (
    id: string,
    quad: readonly [Point2D, Point2D, Point2D, Point2D],
    coalesce: boolean
  ) => void;
  onStageClickFocus: (cx: number, cy: number) => void;
  onRequestRecord?: () => void;
  onRequestImport?: () => void;
  onDropVideoFile?: (file: File) => void;
  onBackendReady?: (kind: CompositorBackendKind) => void;
  onWebcamEffectStatusChange?: (status: WebcamEffectStatus) => void;
}

export function StageCompositorView({
  playheadMs,
  playing,
  appearance,
  screenAsset,
  webcamAsset,
  sampledZoom,
  sampledCursor,
  masks,
  clips = [],
  captionCues = [],
  selectedMaskId,
  selectedZoomActive,
  onSelectMask,
  onUpdateMaskQuad,
  onStageClickFocus,
  onRequestRecord,
  onRequestImport,
  onDropVideoFile,
  onBackendReady,
  onWebcamEffectStatusChange,
}: StageCompositorViewProps) {
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const backendRef = useRef<StudioCompositorBackend | null>(null);
  const loopRef = useRef<PreviewRenderLoopHandle | null>(null);
  const cutoutRef = useRef<WebcamCutoutProcessor | null>(null);

  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const [screenReady, setScreenReady] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [dragOverStage, setDragOverStage] = useState(false);
  const lastBackendSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  const latestPropsRef = useRef({
    playheadMs,
    appearance,
    sampledZoom,
    sampledCursor,
    masks,
    captionCues,
    screenReady,
    camReady,
  });
  latestPropsRef.current = {
    playheadMs,
    appearance,
    sampledZoom,
    sampledCursor,
    masks,
    captionCues,
    screenReady,
    camReady,
  };

  const dims = resolveCanvasDimensions(appearance.aspectRatio);
  const ratioNumber = dims.width / dims.height;

  // Bind OPFS/IDB blobs to off-DOM HTMLVideoElements for frame compositing
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setScreenReady(false);
    if (!screenAsset) {
      if (screenVideoRef.current) screenVideoRef.current.src = "";
      return undefined;
    }

    void resolveProjectMediaBlob(screenAsset).then((blob) => {
      if (cancelled || !blob) return;
      url = URL.createObjectURL(blob);
      const vid = screenVideoRef.current ?? document.createElement("video");
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = "auto";
      vid.src = url;
      vid.onloadeddata = () => {
        if (!cancelled) {
          setScreenReady(true);
          loopRef.current?.requestRender();
        }
      };
      screenVideoRef.current = vid;
    });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [screenAsset]);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setCamReady(false);
    if (!webcamAsset) {
      if (camVideoRef.current) camVideoRef.current.src = "";
      return undefined;
    }

    void resolveProjectMediaBlob(webcamAsset).then((blob) => {
      if (cancelled || !blob) return;
      url = URL.createObjectURL(blob);
      const vid = camVideoRef.current ?? document.createElement("video");
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = "auto";
      vid.src = url;
      vid.onloadeddata = () => {
        if (!cancelled) {
          setCamReady(true);
          loopRef.current?.requestRender();
        }
      };
      camVideoRef.current = vid;
    });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [webcamAsset]);

  // Synchronize hardware <video> elements smoothly with Studio Play/Pause, speed, & seeks
  useEffect(() => {
    const syncVideoElement = (vid: HTMLVideoElement | null, ready: boolean) => {
      if (!vid || !ready) return;
      const mapping = resolveClipSourceTimeSec(playheadMs, clips);
      const activeSpeed = mapping.clip?.speed ?? 1;
      const targetSec =
        clips.length > 0 && mapping.inClip ? mapping.sourceTimeSec : playheadMs / 1000;
      const safeDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration - 0.01 : targetSec;
      const clampedSec = Math.max(0, Math.min(Math.max(0, safeDur), targetSec));

      if (Math.abs(vid.playbackRate - activeSpeed) > 0.01) {
        vid.playbackRate = Math.max(0.25, Math.min(4, activeSpeed));
      }

      if (playing) {
        if (!vid.seeking && Math.abs(vid.currentTime - clampedSec) > 0.35) {
          vid.currentTime = clampedSec;
        }
        if (vid.paused && !vid.seeking) {
          void vid.play().catch(() => undefined);
        }
      } else {
        if (!vid.paused) {
          vid.pause();
        }
        if (!vid.seeking && Math.abs(vid.currentTime - clampedSec) > 0.03) {
          vid.currentTime = clampedSec;
        }
      }
    };

    syncVideoElement(screenVideoRef.current, screenReady);
    syncVideoElement(camVideoRef.current, camReady);
  }, [playheadMs, playing, screenReady, camReady, clips]);

  // Also ensure clean play/pause transition immediately when `playing` flips
  useEffect(() => {
    for (const [vid, ready] of [
      [screenVideoRef.current, screenReady],
      [camVideoRef.current, camReady],
    ] as const) {
      if (!vid || !ready) continue;
      if (playing && vid.paused) {
        void vid.play().catch(() => undefined);
      } else if (!playing && !vid.paused) {
        vid.pause();
      }
    }
  }, [playing, screenReady, camReady]);

  // Initialize GPU Compositor (WebGPU WGSL -> WebGL2/Canvas2D fallback) & idle-aware RenderLoop
  useEffect(() => {
    const base = baseCanvasRef.current;
    const overlay = overlayCanvasRef.current;
    if (!base || !overlay) return undefined;

    let disposed = false;
    let rafTickerId: number | null = null;
    let tickerStarted = false;

    const ticker = {
      get started() {
        return tickerStarted;
      },
      start() {
        if (tickerStarted || disposed) return;
        tickerStarted = true;
        const step = () => {
          if (!tickerStarted || disposed) return;
          drawNow(false);
          rafTickerId = requestAnimationFrame(step);
        };
        rafTickerId = requestAnimationFrame(step);
      },
      stop() {
        tickerStarted = false;
        if (rafTickerId !== null) {
          cancelAnimationFrame(rafTickerId);
          rafTickerId = null;
        }
      },
    };

    const drawNow = (highResSettle: boolean) => {
      const backend = backendRef.current;
      if (!backend) return;
      const p = latestPropsRef.current;
      const outDims = resolveCanvasDimensions(p.appearance.aspectRatio);
      const scale = Math.min(1, 1280 / outDims.width);
      const w = Math.max(320, Math.round(outDims.width * scale));
      const h = Math.max(180, Math.round(outDims.height * scale));
      if (lastBackendSizeRef.current.w !== w || lastBackendSizeRef.current.h !== h) {
        backend.resize(w, h);
        lastBackendSizeRef.current = { w, h };
      }

      const sv = screenVideoRef.current;
      const cv = camVideoRef.current;
      let webcamInput = null;
      if (p.camReady && cv) {
        const cw = cv.videoWidth || 1280;
        const ch = cv.videoHeight || 720;
        if (!cutoutRef.current && p.appearance.webcamCutoutMode !== "off") {
          cutoutRef.current = new WebcamCutoutProcessor((s) =>
            onWebcamEffectStatusChange?.(s)
          );
        }
        const processed =
          p.appearance.webcamCutoutMode === "off"
            ? (cutoutRef.current?.processFrame(null, 0, 0, p.appearance), null)
            : cutoutRef.current?.processFrame(cv, cw, ch, p.appearance) ?? null;

        webcamInput = {
          source: processed ?? cv,
          width: processed ? processed.width : cw,
          height: processed ? processed.height : ch,
          zoomActivity: p.sampledZoom.t,
          mirrored: true,
        };
      }

      backend.renderFrame({
        timeMs: p.playheadMs,
        outputWidth: w,
        outputHeight: h,
        screenSource: p.screenReady && sv ? sv : null,
        screenWidth: p.screenReady && sv?.videoWidth ? sv.videoWidth : 1920,
        screenHeight: p.screenReady && sv?.videoHeight ? sv.videoHeight : 1080,
        zoomBounds: p.sampledZoom.bounds,
        zoomAmount: p.sampledZoom.amount,
        zoomCenter: p.sampledZoom.center,
        appearance: p.appearance,
        masks: p.masks,
        cursor: p.sampledCursor,
        webcam: webcamInput,
        highResSettle,
      });

      if (p.appearance.burnCaptions && p.captionCues.length > 0) {
        const overlayCtx = overlay.getContext("2d");
        if (overlayCtx) {
          renderBurnedCaptionOverlay(
            overlayCtx,
            overlay.width,
            overlay.height,
            p.captionCues,
            p.playheadMs,
            p.appearance.captionPosition
          );
        }
      }
    };

    const loop = createPreviewRenderLoop({
      ticker,
      compose: () => undefined,
      render: (highResSettle) => drawNow(highResSettle),
    });
    loopRef.current = loop;

    void WebGpuCompositor.create(base, overlay).then((gpu) => {
      if (disposed) {
        gpu?.dispose();
        return;
      }
      const selected = gpu ?? new WebglFallbackCompositor(base, overlay);
      backendRef.current = selected;
      onBackendReady?.(selected.kind);
      loop.requestRender();
    });

    const onVisibility = () => {
      loop.setState(playing, document.hidden);
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      loop.dispose();
      cutoutRef.current?.dispose();
      cutoutRef.current = null;
      backendRef.current?.dispose();
      backendRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync continuous vs idle render loop state only when playback transitions
  useEffect(() => {
    const loop = loopRef.current;
    if (!loop) return;
    loop.setState(playing, typeof document !== "undefined" ? document.hidden : false);
  }, [playing]);

  // Trigger coalesced / scrub-throttled renders on any paused parameter change
  useEffect(() => {
    const loop = loopRef.current;
    if (!loop || playing) return;
    loop.requestRender({ immediateScrub: true });
  }, [playheadMs, playing, appearance, sampledZoom, sampledCursor, masks, captionCues]);

  const cardQuad = useMemo(() => {
    const pad = appearance.padding;
    const availW = 1 - pad * 2;
    const availH = 1 - pad * 2;
    const srcAspect = 16 / 9;
    let cardW = availW;
    let cardH = availH;
    if (srcAspect > ratioNumber) cardH = cardW * (ratioNumber / srcAspect);
    else cardW = cardH * (srcAspect / ratioNumber);
    return computeProjectedFootageQuad({
      cardRect: {
        x: (1 - cardW) * 0.5,
        y: (1 - cardH) * 0.5,
        width: cardW,
        height: cardH,
      },
      tiltXDeg: appearance.tilt3dDeg.x,
      tiltYDeg: appearance.tilt3dDeg.y,
    });
  }, [appearance.padding, appearance.tilt3dDeg.x, appearance.tilt3dDeg.y, ratioNumber]);

  return (
    <div
      className="relative flex min-h-0 flex-1 items-center justify-center p-4"
      style={{ containerType: "size" }}
      onDragOver={(e) => {
        if (!onDropVideoFile) return;
        e.preventDefault();
        setDragOverStage(true);
      }}
      onDragLeave={() => setDragOverStage(false)}
      onDrop={(e) => {
        if (!onDropVideoFile) return;
        e.preventDefault();
        setDragOverStage(false);
        const file = e.dataTransfer.files?.[0];
        if (file) onDropVideoFile(file);
      }}
    >
      <div
        onClick={(e) => {
          if (!selectedZoomActive) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const cx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const cy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
          onStageClickFocus(cx, cy);
        }}
        className={`relative overflow-hidden rounded-[18px] ${
          selectedZoomActive ? "cursor-crosshair" : "cursor-default"
        }`}
        style={{
          width: `min(100cqw, calc(100cqh * ${ratioNumber}))`,
          height: `min(100cqh, calc(100cqw / ${ratioNumber}))`,
          aspectRatio: ratioNumber,
          boxShadow: dragOverStage
            ? "0 0 0 3px var(--rs-accent), var(--rs-shadow-float)"
            : "0 20px 50px -15px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.08)",
          background:
            appearance.backgroundType === "transparent"
              ? "repeating-conic-gradient(#1f2937 0% 25%, #111827 0% 50%) 50% / 16px 16px"
              : undefined,
        }}
      >
        <canvas ref={baseCanvasRef} className="h-full w-full block" />
        <canvas
          ref={overlayCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        <MaskGimbalOverlay
          masks={masks}
          selectedMaskId={selectedMaskId}
          timeMs={playheadMs}
          cardQuad={cardQuad}
          zoomBounds={sampledZoom.bounds}
          onSelectMask={onSelectMask}
          onUpdateMaskQuad={onUpdateMaskQuad}
        />

        {/* Sleek macOS Welcome Overlay over live GPU Canvas when no clip is loaded yet */}
        {!screenAsset && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div
              className="pointer-events-auto flex w-full max-w-[360px] flex-col items-center rounded-2xl px-6 py-5 text-center"
              style={{
                background: "color-mix(in srgb, var(--rs-surface) 96%, transparent)",
                border: "1px solid var(--rs-border-strong)",
                boxShadow: "var(--rs-shadow-float)",
              }}
            >
              <div className="mb-3 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#ff5f57]" />
                <span className="h-2 w-2 rounded-full bg-[#febc2e]" />
                <span className="h-2 w-2 rounded-full bg-[#28c840]" />
              </div>

              <h3 className="text-[15px] font-bold tracking-tight" style={{ color: "var(--rs-ink)" }}>
                Drop or record your demo clip
              </h3>
              <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
                Tweak looks, corners, &amp; 3D perspective live on canvas—your video never leaves this
                device.
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {onRequestRecord && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequestRecord();
                    }}
                    className="rs-btn-primary h-8.5 px-3.5 text-xs"
                  >
                    <Video size={13.5} />
                    <span>Record Screen</span>
                  </button>
                )}
                {onRequestImport && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequestImport();
                    }}
                    className="rs-btn-ghost h-8.5 px-3.5 text-xs"
                  >
                    <FolderOpen size={13.5} />
                    <span>Drop / Choose MP4</span>
                  </button>
                )}
              </div>

              <div
                className="mt-3.5 flex items-center gap-1.5 text-[10.5px]"
                style={{ color: "var(--rs-ink-3)" }}
              >
                <ShieldCheck size={12} style={{ color: "var(--rs-success)" }} />
                <span>100% client-side GPU • Press Space / S / 1–4</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
