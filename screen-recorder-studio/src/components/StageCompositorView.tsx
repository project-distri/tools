/**
 * @module components/StageCompositorView
 *
 * Mounts the dual-tier GPU compositor canvas (`WebGpuCompositor` primary WGSL pipeline with
 * automatic `WebglFallbackCompositor` WebGL2/Canvas2D fallback), synchronizes active OPFS/IDB
 * screen + webcam `<video>` elements with `playheadMs`, drives `createPreviewRenderLoop` with
 * tab-visibility suspension and `33 ms -> 150 ms` high-res settle passes, and overlays
 * interactive `<MaskGimbalOverlay />` handles.
 *
 * Performance & Coordinate Invariants:
 * - GPU compositor initialization is mount-once (`latestPropsRef` feeds fresh state into `drawNow`).
 * - Welcome/empty-state UI omits CSS `backdrop-blur` over the active GPU `<canvas>` to avoid
 *   forcing browser compositor readback/blur passes on every swapchain present.
 * - `cardQuad` calls `computeProjectedFootageQuad` with identical padding/aspect/tilt parameters
 *   as the GPU backend so DOM mask handles lock 1:1 to screen footage without GPU readback.
 *
 * Exports: `StageCompositorView`.
 */
import { FolderOpen, ShieldCheck, Video } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { renderBurnedCaptionOverlay } from "../ai/captionRenderer";
import { resolveClipSourceTimeSec } from "../audio/useAudioPreviewSync";
import {
  WebcamCutoutProcessor,
  type WebcamEffectStatus,
} from "../camera-ai/webcamEffectProcessor";
import {
  clampCropRect,
  resolveCroppedCardGeometry,
  type CropRectNorm,
} from "../compositor/cropMath";
import {
  computeProjectedFootageQuad,
  sourceUvToStagePoint,
  stagePointToSourceUv,
} from "../compositor/maskHomography";
import { resolveCanvasDimensions } from "../compositor/presets";
import {
  createPreviewRenderLoop,
  type PreviewRenderLoopHandle,
} from "../compositor/renderLoop";
import type { CompositorBackendKind, StudioCompositorBackend } from "../compositor/types";
import { computeWebcamTileRect } from "../compositor/webcamLayout";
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
import { StageCropOverlay } from "./StageCropOverlay";

/** Props for {@link StageCompositorView}. */
interface StageCompositorViewProps {
  /** Current timeline playhead position in milliseconds. */
  playheadMs: number;
  /** Whether continuous playback is active (`true`) vs paused/scrubbing (`false`). */
  playing: boolean;
  /** Stage framing, wallpaper, corner radius, shadow, tilt, cursor, and webcam styling. */
  appearance: CanvasAppearance;
  /** Primary screen/mixed recording asset loaded from OPFS/IDB, or `null` when empty. */
  screenAsset: StudioMediaAsset | null;
  /** Optional secondary picture-in-picture webcam asset. */
  webcamAsset: StudioMediaAsset | null;
  /** Memoized spring-interpolated camera zoom crop & normalized center at `playheadMs`. */
  sampledZoom: InterpolatedZoom;
  /** Memoized smoothed cursor position/click pulse state at `playheadMs`, or `null`. */
  sampledCursor: SmoothedCursorFrame | null;
  /** Privacy/spotlight mask regions rendered by the compositor and editable via gimbal handles. */
  masks: readonly MaskRegion[];
  /** Non-linear clip cuts/speeds used to map timeline `playheadMs` to source video time. */
  clips?: ClipRegion[];
  /** Timed caption cues rendered onto the overlay 2D canvas when `appearance.burnCaptions` is enabled. */
  captionCues?: CaptionCue[];
  /** Currently selected mask ID for highlighting corner handles in `<MaskGimbalOverlay />`. */
  selectedMaskId: string | null;
  /** Enables crosshair cursor and click/drag zoom targeting across the stage surface. */
  selectedZoomActive: boolean;
  /** Target magnification depth of the selected zoom (drives proportional frame size). */
  selectedZoomDepth?: number;
  /** Currently selected zoom region's normalized `(cx, cy)` target for rendering the interactive frame. */
  selectedZoomFocus?: { cx: number; cy: number } | null;
  /** When `true`, clicking the stage inserts a virtual cursor click waypoint at `playheadMs`. */
  cursorPlacementActive?: boolean;
  /** When non-null, dragging on stage creates a new mask rectangle of this mode. */
  drawMaskMode?: MaskRegion["mode"] | null;
  /** Enables full-frame interactive source video crop overlay on stage. */
  cropEditingActive?: boolean;
  /** Called when a user clicks a mask box inside `<MaskGimbalOverlay />`. */
  onSelectMask: (id: string) => void;
  /** Called during/after dragging a mask quad (`coalesce: true` folds drag steps into one undo entry). */
  onUpdateMaskQuad: (
    id: string,
    quad: readonly [Point2D, Point2D, Point2D, Point2D],
    coalesce: boolean
  ) => void;
  /** Creates a newly drawn mask region in source coordinates from stage pointer drag. */
  onDrawMaskQuad?: (
    mode: MaskRegion["mode"],
    quad: readonly [Point2D, Point2D, Point2D, Point2D]
  ) => void;
  /** Updates the active zoom segment's normalized focus `(cx, cy)` when clicking or dragging on stage. */
  onStageClickFocus: (cx: number, cy: number, coalesce?: boolean) => void;
  /** Optional handler invoked when placing a virtual cursor click waypoint directly on stage. */
  onPlaceVirtualClick?: (cx: number, cy: number) => void;
  /** Updates normalized `(webcamPosX, webcamPosY)` during direct stage PiP bubble dragging. */
  onWebcamDrag?: (posX: number, posY: number, coalesce: boolean) => void;
  /** Updates normalized source `cropRect` while using the interactive stage crop overlay. */
  onChangeCrop?: (next: CropRectNorm, coalesce: boolean) => void;
  /** Closes interactive stage crop editing mode. */
  onCloseCropEditor?: () => void;
  /** Navigates to the Record tab from the empty-stage welcome card. */
  onRequestRecord?: () => void;
  /** Triggers the hidden file input picker from the empty-stage welcome card. */
  onRequestImport?: () => void;
  /** Handles video files dropped directly onto the stage container. */
  onDropVideoFile?: (file: File) => void;
  /** Reports which GPU/fallback backend (`"webgpu"` | `"webgl2"` | `"canvas2d"`) initialized. */
  onBackendReady?: (kind: CompositorBackendKind) => void;
  /** Reports offline segmentation model cache & active processing state from `WebcamCutoutProcessor`. */
  onWebcamEffectStatusChange?: (status: WebcamEffectStatus) => void;
}

/**
 * Live GPU preview stage hosting the WebGPU/WebGL2 compositor `<canvas>`, burned-caption 2D
 * overlay `<canvas>`, homography-projected `<MaskGimbalOverlay />`, drag-and-drop video import,
 * and empty-state welcome card.
 */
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
  selectedZoomDepth = 1.8,
  selectedZoomFocus = null,
  cursorPlacementActive = false,
  drawMaskMode = null,
  cropEditingActive = false,
  onSelectMask,
  onUpdateMaskQuad,
  onDrawMaskQuad,
  onStageClickFocus,
  onPlaceVirtualClick,
  onWebcamDrag,
  onChangeCrop,
  onCloseCropEditor,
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
  const screenFrameTokenRef = useRef<number>(0);

  const renderAppearance = cropEditingActive
    ? {
        ...appearance,
        cropRect: { x: 0, y: 0, w: 1, h: 1 },
        tilt3dDeg: { x: 0, y: 0 },
      }
    : appearance;

  const renderZoom = cropEditingActive
    ? {
        ...sampledZoom,
        t: 0,
        amount: 1,
        bounds: { topLeft: { x: 0, y: 0 }, bottomRight: { x: 1, y: 1 } },
      }
    : sampledZoom;

  // Mirror reactive props into a ref so the mount-once GPU render loop reads fresh frame state
  // without tearing down or recreating WebGPU/WebGL2 swapchains and textures on every edit.
  const latestPropsRef = useRef({
    playheadMs,
    playing,
    appearance: renderAppearance,
    sampledZoom: renderZoom,
    sampledCursor,
    masks,
    captionCues,
    screenReady,
    camReady,
  });
  latestPropsRef.current = {
    playheadMs,
    playing,
    appearance: renderAppearance,
    sampledZoom: renderZoom,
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
    const cleanupVideo = (vid: HTMLVideoElement | null) => {
      if (!vid) return;
      vid.pause();
      vid.onloadeddata = null;
      vid.onseeked = null;
      vid.removeAttribute("src");
      vid.load();
    };
    if (!screenAsset) {
      cleanupVideo(screenVideoRef.current);
      return undefined;
    }

    void resolveProjectMediaBlob(screenAsset)
      .then((blob) => {
        if (cancelled || !blob) return;
        url = URL.createObjectURL(blob);
        const vid = screenVideoRef.current ?? document.createElement("video");
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = "auto";
        vid.src = url;
        vid.onloadeddata = () => {
          if (!cancelled) {
            screenFrameTokenRef.current += 1;
            setScreenReady(true);
            loopRef.current?.requestRender();
          }
        };
        vid.onseeked = () => {
          if (!cancelled) {
            screenFrameTokenRef.current += 1;
            loopRef.current?.requestRender({ immediateScrub: true });
          }
        };
        screenVideoRef.current = vid;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      cleanupVideo(screenVideoRef.current);
      if (url) URL.revokeObjectURL(url);
    };
  }, [screenAsset]);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setCamReady(false);
    const cleanupVideo = (vid: HTMLVideoElement | null) => {
      if (!vid) return;
      vid.pause();
      vid.onloadeddata = null;
      vid.onseeked = null;
      vid.removeAttribute("src");
      vid.load();
    };
    if (!webcamAsset) {
      cleanupVideo(camVideoRef.current);
      return undefined;
    }

    void resolveProjectMediaBlob(webcamAsset)
      .then((blob) => {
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
        vid.onseeked = () => {
          if (!cancelled) {
            loopRef.current?.requestRender({ immediateScrub: true });
          }
        };
        camVideoRef.current = vid;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      cleanupVideo(camVideoRef.current);
      if (url) URL.revokeObjectURL(url);
    };
  }, [webcamAsset]);

  // Synchronize hardware <video> elements smoothly with Studio Play/Pause, speed, & seeks
  useEffect(() => {
    const syncVideoElement = (vid: HTMLVideoElement | null, ready: boolean) => {
      if (!vid || !ready) return;
      const mapping = resolveClipSourceTimeSec(playheadMs, clips);
      if (clips.length > 0 && !mapping.inClip) {
        if (!vid.paused) vid.pause();
        return;
      }
      const activeSpeed = mapping.clip?.speed ?? 1;
      const targetSec = clips.length > 0 ? mapping.sourceTimeSec : playheadMs / 1000;
      const safeDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration - 0.01 : targetSec;
      const clampedSec = Math.max(0, Math.min(Math.max(0, safeDur), targetSec));

      if (Math.abs(vid.playbackRate - activeSpeed) > 0.01) {
        vid.playbackRate = Math.max(0.25, Math.min(4, activeSpeed));
      }

      // Allow ±350ms drift during live playback so hardware decoders aren't stalled by constant seeks,
      // while paused scrubbing snaps within 30ms (~1 frame). Always skip writes while a seek is in flight.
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
      // Cap interactive preview width at 1280px so 60fps live editing stays fluid regardless of 4K export settings.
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
        // When cutout mode switches back to "off", notify the processor with null so it releases idle state cleanly.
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

      if (p.playing) {
        screenFrameTokenRef.current += 1;
      }

      backend.renderFrame({
        timeMs: p.playheadMs,
        outputWidth: w,
        outputHeight: h,
        screenSource: p.screenReady && sv ? sv : null,
        screenFrameToken: p.screenReady && sv ? screenFrameTokenRef.current : undefined,
        screenWidth: p.screenReady && sv?.videoWidth ? sv.videoWidth : 1920,
        screenHeight: p.screenReady && sv?.videoHeight ? sv.videoHeight : 1080,
        zoomBounds: p.sampledZoom.bounds,
        zoomAmount: p.sampledZoom.amount,
        zoomCenter: p.sampledZoom.center,
        zoomVelocity: p.sampledZoom.zoomVelocity,
        panVector: p.sampledZoom.panVector,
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

    const attachWebGlFallback = () => {
      if (disposed) return;
      backendRef.current?.dispose();
      const glFallback = new WebglFallbackCompositor(base, overlay, () => loop.requestRender());
      backendRef.current = glFallback;
      onBackendReady?.(glFallback.kind);
      loop.requestRender();
    };

    void WebGpuCompositor.create(base, overlay, attachWebGlFallback).then((gpu) => {
      // Guard against async WebGPU adapter resolution completing after React unmount / StrictMode cleanup.
      if (disposed) {
        gpu?.dispose();
        return;
      }
      if (gpu) {
        backendRef.current = gpu;
        onBackendReady?.(gpu.kind);
        loop.requestRender();
      } else {
        attachWebGlFallback();
      }
    });

    const onVisibility = () => {
      loop.setState(latestPropsRef.current.playing, document.hidden);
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
    // Intentional mount-once GPU lifecycle: dynamic props flow via `latestPropsRef` and effects below.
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
  }, [playheadMs, playing, appearance, sampledZoom, sampledCursor, masks, captionCues, cropEditingActive]);

  const stageRef = useRef<HTMLDivElement>(null);
  const [maskDrawRect, setMaskDrawRect] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const webcamDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);

  const zoomDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    startSourceU: number;
    startSourceV: number;
    startFocus: { cx: number; cy: number };
    startBounds: typeof sampledZoom.bounds;
    moved: boolean;
  } | null>(null);

  // Project the identical fitted/cropped card geometry & 3D tilt angles as the GPU shaders
  // so DOM mask gimbal corners, zoom framing rectangles, and webcam hitboxes align 1:1.
  const rawW =
    screenReady && screenVideoRef.current?.videoWidth
      ? screenVideoRef.current.videoWidth
      : screenAsset?.width || 1920;
  const rawH =
    screenReady && screenVideoRef.current?.videoHeight
      ? screenVideoRef.current.videoHeight
      : screenAsset?.height || 1080;

  const { cardRect, effectiveBounds, cardQuad } = useMemo(() => {
    const geo = resolveCroppedCardGeometry({
      srcWidth: rawW,
      srcHeight: rawH,
      dstWidth: dims.width,
      dstHeight: dims.height,
      padding: renderAppearance.padding,
      zoomBounds: renderZoom.bounds,
      cropRect: renderAppearance.cropRect,
    });
    const quad = computeProjectedFootageQuad({
      cardRect: geo.cardRect,
      tiltXDeg: renderAppearance.tilt3dDeg.x,
      tiltYDeg: renderAppearance.tilt3dDeg.y,
    });
    return {
      cardRect: geo.cardRect,
      effectiveBounds: geo.effectiveBounds,
      cardQuad: quad,
    };
  }, [
    rawW,
    rawH,
    dims.width,
    dims.height,
    renderAppearance.padding,
    renderAppearance.cropRect,
    renderAppearance.tilt3dDeg.x,
    renderAppearance.tilt3dDeg.y,
    renderZoom.bounds,
  ]);

  const zoomFramePos = useMemo(() => {
    if (
      !selectedZoomActive ||
      !selectedZoomFocus ||
      cropEditingActive ||
      cursorPlacementActive ||
      Boolean(drawMaskMode)
    ) {
      return null;
    }
    const [sx, sy] = sourceUvToStagePoint(
      selectedZoomFocus.cx,
      selectedZoomFocus.cy,
      cardQuad,
      effectiveBounds
    );
    const depth = Math.max(1.05, selectedZoomDepth);
    // Relative to currently zoomed card viewport: at 1.0x unzoomed this equals (1 / depth) of card;
    // as spring settles to `depth`, the viewport box expands cleanly to match the active edges.
    const boxScale = Math.min(1, Math.max(0.2, sampledZoom.amount / depth));
    const boxW = cardRect.width * boxScale;
    const boxH = cardRect.height * boxScale;
    const boxLeft = Math.max(cardRect.x, Math.min(cardRect.x + cardRect.width - boxW, sx - boxW * 0.5));
    const boxTop = Math.max(cardRect.y, Math.min(cardRect.y + cardRect.height - boxH, sy - boxH * 0.5));
    return {
      cxPct: Math.max(2, Math.min(98, sx * 100)),
      cyPct: Math.max(2, Math.min(98, sy * 100)),
      leftPct: boxLeft * 100,
      topPct: boxTop * 100,
      widthPct: boxW * 100,
      heightPct: boxH * 100,
      depth,
      inView: sx >= -0.02 && sx <= 1.02 && sy >= -0.02 && sy <= 1.02,
    };
  }, [
    selectedZoomActive,
    selectedZoomFocus,
    selectedZoomDepth,
    cropEditingActive,
    cursorPlacementActive,
    drawMaskMode,
    sampledZoom.amount,
    cardQuad,
    cardRect,
    effectiveBounds,
  ]);

  const webcamStageBox = useMemo(() => {
    if (!webcamAsset || !camReady || cropEditingActive) return null;
    const rect = computeWebcamTileRect({
      width: dims.width,
      height: dims.height,
      appearance,
      zoomActivity: sampledZoom.t,
    });
    return {
      rect,
      leftPct: (rect.x / dims.width) * 100,
      topPct: (rect.y / dims.height) * 100,
      widthPct: (rect.size / dims.width) * 100,
      heightPct: (rect.size / dims.height) * 100,
      radiusPx: rect.radius,
    };
  }, [webcamAsset, camReady, cropEditingActive, dims.width, dims.height, appearance, sampledZoom.t]);

  return (
    <div
      className="relative flex min-h-0 flex-1 items-center justify-center p-4"
      // CSS size container lets the inner canvas fit any aspect ratio via cqw/cqh without ResizeObserver loops.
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
        ref={stageRef}
        onPointerDown={(e) => {
          if (cropEditingActive) return;
          const stageToRectNorm = () => {
            const rect = e.currentTarget.getBoundingClientRect();
            return {
              x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
              y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
            };
          };
          if (drawMaskMode && onDrawMaskQuad) {
            e.preventDefault();
            e.currentTarget.setPointerCapture?.(e.pointerId);
            const st = stageToRectNorm();
            setMaskDrawRect({ startX: st.x, startY: st.y, curX: st.x, curY: st.y });
            return;
          }
          if (cursorPlacementActive && onPlaceVirtualClick) {
            const st = stageToRectNorm();
            const [su, sv] = stagePointToSourceUv(st.x, st.y, cardQuad, effectiveBounds);
            onPlaceVirtualClick(su, sv);
            return;
          }
          if (!selectedZoomActive) return;
          const st = stageToRectNorm();
          const [su, sv] = stagePointToSourceUv(st.x, st.y, cardQuad, effectiveBounds);
          e.currentTarget.setPointerCapture?.(e.pointerId);
          zoomDragRef.current = {
            startClientX: e.clientX,
            startClientY: e.clientY,
            startSourceU: su,
            startSourceV: sv,
            startFocus: selectedZoomFocus ?? { cx: su, cy: sv },
            startBounds: effectiveBounds,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          if (maskDrawRect && drawMaskMode) {
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const sy = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
            setMaskDrawRect((prev) => (prev ? { ...prev, curX: sx, curY: sy } : null));
            return;
          }
          const drag = zoomDragRef.current;
          if (!drag) return;
          const dist = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
          if (dist < 4 && !drag.moved) return;
          drag.moved = true;
          const rect = e.currentTarget.getBoundingClientRect();
          const sx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          const sy = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
          // Unproject against frozen `startBounds` so moving the zoomed target never self-oscillates.
          const [su, sv] = stagePointToSourceUv(sx, sy, cardQuad, drag.startBounds);
          const nextCx = Math.max(0, Math.min(1, drag.startFocus.cx + (su - drag.startSourceU)));
          const nextCy = Math.max(0, Math.min(1, drag.startFocus.cy + (sv - drag.startSourceV)));
          onStageClickFocus(nextCx, nextCy, true);
        }}
        onPointerUp={(e) => {
          if (maskDrawRect && drawMaskMode && onDrawMaskQuad) {
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const sy = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
            const minX = Math.min(maskDrawRect.startX, sx);
            const maxX = Math.max(maskDrawRect.startX, sx);
            const minY = Math.min(maskDrawRect.startY, sy);
            const maxY = Math.max(maskDrawRect.startY, sy);
            setMaskDrawRect(null);
            if (maxX - minX > 0.015 && maxY - minY > 0.015) {
              const p0 = stagePointToSourceUv(minX, minY, cardQuad, effectiveBounds);
              const p1 = stagePointToSourceUv(maxX, minY, cardQuad, effectiveBounds);
              const p2 = stagePointToSourceUv(maxX, maxY, cardQuad, effectiveBounds);
              const p3 = stagePointToSourceUv(minX, maxY, cardQuad, effectiveBounds);
              onDrawMaskQuad(drawMaskMode, [
                { x: Math.max(0, Math.min(1, p0[0])), y: Math.max(0, Math.min(1, p0[1])) },
                { x: Math.max(0, Math.min(1, p1[0])), y: Math.max(0, Math.min(1, p1[1])) },
                { x: Math.max(0, Math.min(1, p2[0])), y: Math.max(0, Math.min(1, p2[1])) },
                { x: Math.max(0, Math.min(1, p3[0])), y: Math.max(0, Math.min(1, p3[1])) },
              ]);
            }
            return;
          }
          const drag = zoomDragRef.current;
          if (!drag) return;
          zoomDragRef.current = null;
          const rect = e.currentTarget.getBoundingClientRect();
          const sx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          const sy = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
          if (!drag.moved) {
            const [su, sv] = stagePointToSourceUv(sx, sy, cardQuad, effectiveBounds);
            onStageClickFocus(su, sv, false);
          } else {
            const [su, sv] = stagePointToSourceUv(sx, sy, cardQuad, drag.startBounds);
            const nextCx = Math.max(0, Math.min(1, drag.startFocus.cx + (su - drag.startSourceU)));
            const nextCy = Math.max(0, Math.min(1, drag.startFocus.cy + (sv - drag.startSourceV)));
            onStageClickFocus(nextCx, nextCy, false);
          }
        }}
        onPointerCancel={() => {
          zoomDragRef.current = null;
          setMaskDrawRect(null);
        }}
        className={`relative overflow-hidden rounded-[18px] ${
          cursorPlacementActive || selectedZoomActive || drawMaskMode ? "cursor-crosshair" : "cursor-default"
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
        {appearance.backgroundType === "image" && appearance.backgroundValue ? (
          <img
            src={appearance.backgroundValue}
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            style={{
              filter:
                appearance.backgroundBlur > 0
                  ? `blur(${Math.round(appearance.backgroundBlur * 32)}px)`
                  : undefined,
              transform: appearance.backgroundBlur > 0 ? "scale(1.08)" : undefined,
            }}
          />
        ) : null}
        <canvas ref={baseCanvasRef} className="relative h-full w-full block" />
        <canvas
          ref={overlayCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        {!cropEditingActive && !drawMaskMode && !cursorPlacementActive && (
          <MaskGimbalOverlay
            masks={masks}
            selectedMaskId={selectedMaskId}
            timeMs={playheadMs}
            cardQuad={cardQuad}
            zoomBounds={effectiveBounds}
            onSelectMask={onSelectMask}
            onUpdateMaskQuad={onUpdateMaskQuad}
          />
        )}

        {/* Drag-to-draw Live Mask Selection Rectangle */}
        {maskDrawRect && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-30 rounded-md border-2 border-dashed border-indigo-400 bg-indigo-500/20 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
            style={{
              left: `${Math.min(maskDrawRect.startX, maskDrawRect.curX) * 100}%`,
              top: `${Math.min(maskDrawRect.startY, maskDrawRect.curY) * 100}%`,
              width: `${Math.abs(maskDrawRect.curX - maskDrawRect.startX) * 100}%`,
              height: `${Math.abs(maskDrawRect.curY - maskDrawRect.startY) * 100}%`,
            }}
          />
        )}

        {/* Proportional Zoom Viewport Frame + Center Crosshair */}
        {zoomFramePos && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20">
            <div
              className="absolute rounded-lg border-2 border-indigo-400/90 bg-indigo-500/10 shadow-[0_0_0_9999px_rgba(9,9,11,0.18)]"
              style={{
                left: `${zoomFramePos.leftPct}%`,
                top: `${zoomFramePos.topPct}%`,
                width: `${zoomFramePos.widthPct}%`,
                height: `${zoomFramePos.heightPct}%`,
              }}
            >
              <span className="absolute -top-5 left-0 rounded bg-indigo-500 px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums text-white shadow">
                {zoomFramePos.depth.toFixed(1)}x Target
              </span>
            </div>
            <div
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{
                left: `${zoomFramePos.cxPct}%`,
                top: `${zoomFramePos.cyPct}%`,
                opacity: zoomFramePos.inView ? 0.96 : 0.45,
              }}
            >
              <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-indigo-400 bg-indigo-500/25 shadow-[0_0_0_2px_rgba(0,0,0,0.65)]">
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
              </div>
            </div>
          </div>
        )}

        {/* Direct Draggable Webcam Picture-in-Picture Bubble Hitbox */}
        {webcamStageBox && onWebcamDrag && !cursorPlacementActive && !drawMaskMode && (
          <div
            role="button"
            tabIndex={-1}
            title="Drag to reposition webcam bubble on stage"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              webcamDragRef.current = {
                startClientX: e.clientX,
                startClientY: e.clientY,
                startPosX: appearance.webcamPosX ?? 1,
                startPosY: appearance.webcamPosY ?? 1,
              };
            }}
            onPointerMove={(e) => {
              const drag = webcamDragRef.current;
              const stageEl = stageRef.current;
              if (!drag || !stageEl) return;
              e.stopPropagation();
              const sr = stageEl.getBoundingClientRect();
              const dxCanvas = ((e.clientX - drag.startClientX) / Math.max(1, sr.width)) * dims.width;
              const dyCanvas = ((e.clientY - drag.startClientY) / Math.max(1, sr.height)) * dims.height;
              const margin = Math.round((appearance.webcamMarginPx ?? 24) * (dims.height / 720));
              const availX = Math.max(1, dims.width - webcamStageBox.rect.size - margin * 2);
              const availY = Math.max(1, dims.height - webcamStageBox.rect.size - margin * 2);
              const nextX = Math.max(0, Math.min(1, drag.startPosX + dxCanvas / availX));
              const nextY = Math.max(0, Math.min(1, drag.startPosY + dyCanvas / availY));
              onWebcamDrag(nextX, nextY, true);
            }}
            onPointerUp={(e) => {
              const drag = webcamDragRef.current;
              const stageEl = stageRef.current;
              if (!drag || !stageEl) return;
              e.stopPropagation();
              const sr = stageEl.getBoundingClientRect();
              const dxCanvas = ((e.clientX - drag.startClientX) / Math.max(1, sr.width)) * dims.width;
              const dyCanvas = ((e.clientY - drag.startClientY) / Math.max(1, sr.height)) * dims.height;
              const margin = Math.round((appearance.webcamMarginPx ?? 24) * (dims.height / 720));
              const availX = Math.max(1, dims.width - webcamStageBox.rect.size - margin * 2);
              const availY = Math.max(1, dims.height - webcamStageBox.rect.size - margin * 2);
              const nextX = Math.max(0, Math.min(1, drag.startPosX + dxCanvas / availX));
              const nextY = Math.max(0, Math.min(1, drag.startPosY + dyCanvas / availY));
              webcamDragRef.current = null;
              onWebcamDrag(nextX, nextY, false);
            }}
            onPointerCancel={() => {
              webcamDragRef.current = null;
            }}
            className="group absolute z-20 cursor-grab transition-shadow hover:ring-2 hover:ring-indigo-400 active:cursor-grabbing"
            style={{
              left: `${webcamStageBox.leftPct}%`,
              top: `${webcamStageBox.topPct}%`,
              width: `${webcamStageBox.widthPct}%`,
              height: `${webcamStageBox.heightPct}%`,
              borderRadius:
                appearance.webcamShape === "circle"
                  ? "9999px"
                  : `${Math.round((webcamStageBox.radiusPx / Math.max(1, webcamStageBox.rect.size)) * 100)}%`,
            }}
          >
            <span className="pointer-events-none absolute -top-5 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-zinc-950/90 px-1.5 py-0.5 text-[9.5px] font-semibold text-white shadow group-hover:block">
              Drag Facecam
            </span>
          </div>
        )}

        {/* Interactive Non-Destructive Source Crop Overlay */}
        {cropEditingActive && onChangeCrop && onCloseCropEditor && (
          <StageCropOverlay
            cardRect={cardRect}
            srcAspect={rawW / Math.max(1, rawH)}
            cropRect={clampCropRect(appearance.cropRect)}
            onChangeCrop={onChangeCrop}
            onDone={onCloseCropEditor}
          />
        )}

        {/* Sleek macOS Welcome Overlay over live GPU Canvas when no clip is loaded yet */}
        {!screenAsset && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div
              className="pointer-events-auto flex w-full max-w-[360px] flex-col items-center rounded-2xl px-6 py-5 text-center"
              style={{
                // Avoid CSS `backdrop-blur` over the live GPU <canvas>: blurring an active WebGPU/WebGL2
                // surface forces expensive compositor readback passes on every frame; 96% opacity stays crisp.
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
                      // Prevent empty-stage button clicks from firing stage click-to-focus zoom targeting.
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
                      // Prevent empty-stage button clicks from firing stage click-to-focus zoom targeting.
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
