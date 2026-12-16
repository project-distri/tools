/**
 * @file Center Studio Stage Viewport (`StageShell.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Hosts the primary central canvas workbench viewport, coordinating deterministic Canvas 2D
 *   rendering, interactive zoom/pan gestures, drag-and-drop file veil, real-time video clip
 *   playback, `requestAnimationFrame` motion preview, App Store panorama switching, and all
 *   interactive Stage overlays (`ScreensLayer`, `CodeLineLayer`, `AnnotationLayer`, `ActionDock`).
 *
 * Architectural Pipeline Position:
 *   Renders directly through the engine's pure `renderScene` + `layoutAny` pipeline so
 *   on-screen Stage output matches high-DPI PNG/WebP/JPEG exports pixel-for-pixel.
 *   In `appstore` mode, derives the active slide scene via `slideScene` (or renders `AppStoreBoard`
 *   in Panorama Strip view). In `motion` or video-clip mode, evaluates keyframe poses at timestamp
 *   `t` via `evaluateScene` and substitutes live video frames with `withVideoFrame`.
 *
 * Memory, Caching & Performance Invariants:
 *   - Maintains a 96 MB `RenderCache` LRU instance across renders and clears it on unmount.
 *   - Clamps Stage `renderScale` to `[0.2 .. 2.0]` so interactive 3D tilt sliders and motion
 *     playback stay smooth at 60fps on high-DPI displays.
 *   - Preloads Shiki syntax highlighting, builtin background wallpapers, hardware device
 *     PNGs/masks, and optical shadow overlays lazily; writes Shiki tokens with `{ transient: true }`
 *     so tokenization never pollutes undo history.
 *
 * Primary Exports:
 *   - `StageShell`: Central workbench stage component.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Columns3, Maximize2, Minus, Plus } from "lucide-react";
import { evaluateScene } from "../../engine/animation/timeline";
import { withVideoFrame } from "../../engine/assets/types";
import { slideScene } from "../../engine/appstore/set";
import { codeTokensCacheKey } from "../../engine/code/render";
import { RenderCache } from "../../engine/render/cache";
import { layoutAny, renderScene } from "../../engine/render/render";
import { activeLayout } from "../../engine/scene/layouts";
import { sceneClip, sourceTime, timelineDuration } from "../../engine/video/clip";
import { highlightCode, prewarmHighlighter } from "../../lib/code/highlight";
import { getEngineAssetResolver, getLoadedAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { ActionDock } from "./ActionDock";
import { AnnotationLayer } from "./AnnotationLayer";
import { AppStoreBoard } from "./Board";
import { EmptyState } from "./EmptyState";
import { ScreensLayer } from "./ScreensLayer";
import { CodeLineLayer, StageNotes } from "./StageNotes";
import { StageTimeline } from "./Timeline";
import { VideoPreviewController } from "./videoPreview";

/**
 * Central interactive Canvas 2D stage container.
 *
 * Manages viewport measurement, pan/zoom controls, asset preloading, video playback syncing,
 * animation loop scheduling, and layered SVG/DOM editing overlays.
 */
export function StageShell() {
  const mode = useStudioStore((s) => s.mode);
  const scene = useStudioStore((s) => s.scene);
  const appStore = useStudioStore((s) => s.appStore);
  const motionPlaying = useStudioStore((s) => s.motionPlaying);
  const zoom = useStudioStore((s) => s.zoom);
  const panX = useStudioStore((s) => s.panX);
  const panY = useStudioStore((s) => s.panY);
  const stepZoom = useStudioStore((s) => s.stepZoom);
  const setPan = useStudioStore((s) => s.setPan);
  const resetView = useStudioStore((s) => s.resetView);
  const dragActive = useStudioStore((s) => s.dragActive);
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const preloadBackgroundAsset = useStudioStore((s) => s.preloadBackgroundAsset);
  const preloadHardwareAssets = useStudioStore((s) => s.preloadHardwareAssets);
  const preloadOverlayAsset = useStudioStore((s) => s.preloadOverlayAsset);
  const activeTool = useStudioStore((s) => s.activeTool);
  const setSelection = useStudioStore((s) => s.setSelection);
  const setEditingTextId = useStudioStore((s) => s.setEditingTextId);
  const setMotionPlaying = useStudioStore((s) => s.setMotionPlaying);
  const updateScene = useStudioStore((s) => s.updateScene);
  const interacting = useStudioStore((s) => s.interacting);

  const stageRef = useRef<HTMLElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // 96 MB LRU cache for mesh fields, grain tiles, blurred backdrops, and hardware frame surfaces
  const cacheRef = useRef<RenderCache | null>(null);
  if (!cacheRef.current) cacheRef.current = new RenderCache(96 * 1024 * 1024);

  const [boxSize, setBoxSize] = useState({ width: 960, height: 700 });
  const [panning, setPanning] = useState(false);
  const panStart = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const panRafRef = useRef<number | null>(null);
  const pendingPanRef = useRef<{ x: number; y: number } | null>(null);
  const [storeBoardView, setStoreBoardView] = useState(true);
  const [playTime, setPlayTime] = useState(0);
  const playTimeRef = useRef(0);
  const [videoTick, setVideoTick] = useState(0);
  const [seekTick, setSeekTick] = useState(0);
  const videoCtrlRef = useRef<VideoPreviewController | null>(null);
  if (!videoCtrlRef.current && typeof document !== "undefined") {
    videoCtrlRef.current = new VideoPreviewController(() => setVideoTick((v) => v + 1));
  }

  const hasContent =
    mode === "appstore" ||
    scene.content.kind !== "image" ||
    Boolean(scene.content.assetId) ||
    Boolean(activeLayout(scene));

  // Prewarm Shiki JavaScript regex highlighter on mount so Code Studio opens instantaneously
  useEffect(() => {
    void prewarmHighlighter("typescript");
  }, []);

  // Re-tokenize code snippet cleanly via transient state update whenever code/language changes
  const codeSource = scene.content.kind === "code" ? scene.content.code : null;
  const codeLang = scene.content.kind === "code" ? scene.content.language : null;
  const codeTokenKey = scene.content.kind === "code" ? scene.content.tokens?.key : null;
  useEffect(() => {
    if (scene.content.kind !== "code" || codeSource === null || codeLang === null) return;
    const expected = codeTokensCacheKey(scene.content);
    if (codeTokenKey === expected) return;
    let cancelled = false;
    void highlightCode(codeSource, codeLang).then((tokens) => {
      if (cancelled) return;
      updateScene(
        (prev) => {
          if (prev.content.kind !== "code") return prev;
          if (codeTokensCacheKey(prev.content) !== tokens.key) return prev;
          return { ...prev, content: { ...prev.content, tokens } };
        },
        { transient: true },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [scene.content, codeSource, codeLang, codeTokenKey, updateScene]);

  // Preload builtin background asset or hardware PNG/mask whenever scene references one
  useEffect(() => {
    if (scene.background.fill.kind === "image") {
      void preloadBackgroundAsset(scene.background.fill.assetId);
    }
  }, [scene.background.fill, preloadBackgroundAsset]);

  useEffect(() => {
    if (scene.card.frame.id.startsWith("hw:")) {
      void preloadHardwareAssets(scene.card.frame.id);
    }
  }, [scene.card.frame.id, preloadHardwareAssets]);

  useEffect(() => {
    if (scene.background.overlay?.id) {
      void preloadOverlayAsset(scene.background.overlay.id);
    }
  }, [scene.background.overlay?.id, preloadOverlayAsset]);

  // Track stage container size so Fit zoom updates immediately on window or rail resize (rAF-coalesced)
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let rafId: number | null = null;
    let nextRect: { width: number; height: number } | null = null;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r || r.width <= 0 || r.height <= 0) return;
      nextRect = { width: r.width, height: r.height };
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (nextRect) setBoxSize(nextRect);
        });
      }
    });
    ro.observe(el);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const assets = useMemo(() => getEngineAssetResolver(), [assetsVersion]);
  const displayScene = useMemo(() => {
    if (mode === "appstore") {
      return slideScene(appStore, scene, appStore.activeIndex, assets);
    }
    return scene;
  }, [mode, appStore, scene, assets]);

  const layout = useMemo(() => {
    if (!hasContent) return null;
    return layoutAny(displayScene, assets);
  }, [displayScene, assets, hasContent]);

  // Compute maximum zoom <= 1x that fits the canvas cleanly within a 32px stage margin
  const fitScale = useMemo(() => {
    if (!layout) return 1;
    const pad = 64;
    const availW = Math.max(200, boxSize.width - pad);
    const availH = Math.max(200, boxSize.height - pad);
    return Math.min(1, availW / layout.canvas.width, availH / layout.canvas.height);
  }, [layout, boxSize]);

  const effectiveZoom = zoom === "fit" ? fitScale : zoom;
  const activeClip = sceneClip(displayScene);
  const activeVideoAssetId =
    activeClip && displayScene.content.kind === "image" ? displayScene.content.assetId : null;
  const totalTimelineDur = timelineDuration(displayScene);
  const isBoardMode = mode === "appstore" && storeBoardView;
  const showTimelineBar = hasContent && !isBoardMode && (mode === "motion" || Boolean(activeClip));
  const shouldAnimate = Boolean(
    motionPlaying && !isBoardMode && (mode === "motion" || activeClip),
  );

  // Attach/detach hidden HTML5 <video> element whenever active scene clip changes
  useEffect(() => {
    const vc = videoCtrlRef.current;
    if (!vc) return;
    if (!activeVideoAssetId || !activeClip) {
      vc.detach();
      playTimeRef.current = 0;
      setPlayTime(0);
      return;
    }
    const rec = getLoadedAsset(activeVideoAssetId);
    if (!rec?.videoBlob) return;
    const isNew = vc.currentAssetId !== activeVideoAssetId;
    vc.attach(activeVideoAssetId, rec.videoBlob, rec.width, rec.height);
    vc.setMuted(Boolean(activeClip.muted));
    const maxRel = Math.max(0.2, activeClip.end - activeClip.start);
    if (isNew || playTimeRef.current > maxRel) {
      playTimeRef.current = 0;
      setPlayTime(0);
    }
    if (!motionPlaying) {
      vc.seek(sourceTime(activeClip, playTimeRef.current));
    }
  }, [
    activeVideoAssetId,
    activeClip,
    assetsVersion,
    motionPlaying,
  ]);

  // Ensure hidden <video> object URLs are revoked cleanly if StageShell unmounts
  useEffect(() => {
    const vc = videoCtrlRef.current;
    return () => vc?.detach();
  }, []);

  /** Seeks timeline playhead and underlying video element to `t` (paused). */
  const handleTimelineSeek = (t: number) => {
    const clamped = Math.max(0, Math.min(totalTimelineDur, t));
    playTimeRef.current = clamped;
    setPlayTime(clamped);
    setSeekTick((v) => v + 1);
    if (motionPlaying) setMotionPlaying(false);
    if (activeClip) {
      videoCtrlRef.current?.seek(sourceTime(activeClip, clamped));
    }
  };

  /** Toggles playback, rewinding to `0` automatically when starting from the end of the timeline. */
  const handleTogglePlay = () => {
    if (!motionPlaying && playTimeRef.current >= totalTimelineDur - 0.05) {
      playTimeRef.current = 0;
      setPlayTime(0);
      if (activeClip) videoCtrlRef.current?.seek(sourceTime(activeClip, 0));
    }
    setMotionPlaying(!motionPlaying);
  };

  // Primary Canvas 2D draw / requestAnimationFrame motion loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout || !hasContent || isBoardMode) return;

    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const cssW = Math.max(1, layout.canvas.width * effectiveZoom);
    const cssH = Math.max(1, layout.canvas.height * effectiveZoom);
    // Full resting raster scale vs. lightweight interactive draft scale during active drags.
    const renderScale = Math.min(2, Math.max(0.2, (cssW * dpr) / layout.canvas.width));
    const draftScale = Math.min(renderScale, Math.max(0.2, (cssW * 0.85) / layout.canvas.width), 1);
    const animScale = Math.min(1.5, renderScale);
    const activeScale = interacting ? draftScale : shouldAnimate ? animScale : renderScale;
    const pxW = Math.max(1, Math.round(layout.canvas.width * activeScale));
    const pxH = Math.max(1, Math.round(layout.canvas.height * activeScale));

    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    /** Injects the latest decoded `<video>` canvas frame when a recording clip is active. */
    const frameAssets = (): typeof assets => {
      if (!activeClip || !activeVideoAssetId || !videoCtrlRef.current) return assets;
      const vf = videoCtrlRef.current.frame();
      return vf ? withVideoFrame(assets, activeVideoAssetId, vf, vf.key) : assets;
    };

    if (shouldAnimate && displayScene.animation) {
      let rafId = 0;
      const startMs = performance.now();
      const baseT = playTimeRef.current >= totalTimelineDur - 0.02 ? 0 : playTimeRef.current;
      let lastHudMs = 0;
      if (activeClip) {
        videoCtrlRef.current?.play(sourceTime(activeClip, baseT), activeClip.muted);
      }

      const tick = (now: number) => {
        const rawT = baseT + (now - startMs) / 1000;
        const dur = Math.max(0.2, totalTimelineDur);
        const loopWrap = rawT >= dur;
        const t = rawT % dur;
        if (loopWrap && activeClip) {
          videoCtrlRef.current?.play(sourceTime(activeClip, 0), activeClip.muted);
        }
        playTimeRef.current = t;
        // Throttle React playhead HUD updates (~15 Hz) while Canvas draws at full RAF speed
        if (now - lastHudMs > 65) {
          lastHudMs = now;
          setPlayTime(t);
        }
        const curAssets = frameAssets();
        const pose = evaluateScene(displayScene, t, { assets: curAssets });
        renderScene(ctx, pose, curAssets, {
          scale: activeScale,
          interactive: true,
          cache: cacheRef.current ?? undefined,
          emptySlots: "placeholder",
        });
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(rafId);
        videoCtrlRef.current?.pause();
      };
    }

    const pausedAssets = frameAssets();
    const pausedPose =
      (mode === "motion" || activeClip) && displayScene.animation && playTimeRef.current > 0
        ? evaluateScene(displayScene, playTimeRef.current, { assets: pausedAssets })
        : displayScene;
    renderScene(ctx, pausedPose, pausedAssets, {
      scale: activeScale,
      interactive: interacting,
      cache: cacheRef.current ?? undefined,
      emptySlots: "placeholder",
    });
  }, [
    mode,
    isBoardMode,
    motionPlaying,
    shouldAnimate,
    totalTimelineDur,
    activeClip,
    activeVideoAssetId,
    displayScene,
    assets,
    layout,
    hasContent,
    effectiveZoom,
    assetsVersion,
    seekTick,
    videoTick,
    interacting,
  ]);

  // Free retained offscreen cached bitmaps and any queued pan frame when StageShell unmounts
  useEffect(() => {
    return () => {
      if (panRafRef.current !== null) cancelAnimationFrame(panRafRef.current);
      cacheRef.current?.clear();
    };
  }, []);

  /** Flush any queued pan coordinates and settle pan state cleanly. */
  const finishPan = () => {
    if (panRafRef.current !== null) {
      cancelAnimationFrame(panRafRef.current);
      panRafRef.current = null;
    }
    const pending = pendingPanRef.current;
    pendingPanRef.current = null;
    if (pending) setPan(pending.x, pending.y);
    panStart.current = null;
    setPanning(false);
  };

  return (
    <main
      ref={stageRef}
      className="studio-stage"
      aria-label="Canvas workbench"
      onWheel={(e) => {
        if (!hasContent) return;
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          stepZoom(e.deltaY < 0 ? 0.1 : -0.1, effectiveZoom);
        }
      }}
      onPointerDown={(e) => {
        if (!hasContent) return;
        if (e.button === 1 || (e.button === 0 && e.altKey)) {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setPanning(true);
          panStart.current = { x: e.clientX, y: e.clientY, px: panX, py: panY };
        }
      }}
      onPointerMove={(e) => {
        if (!panStart.current) return;
        pendingPanRef.current = {
          x: panStart.current.px + (e.clientX - panStart.current.x),
          y: panStart.current.py + (e.clientY - panStart.current.y),
        };
        if (panRafRef.current === null) {
          panRafRef.current = requestAnimationFrame(() => {
            panRafRef.current = null;
            const next = pendingPanRef.current;
            pendingPanRef.current = null;
            if (next) setPan(next.x, next.y);
          });
        }
      }}
      onPointerUp={finishPan}
      onPointerCancel={finishPan}
      onLostPointerCapture={finishPan}
    >
      {dragActive && (
        <div className="drop-veil" role="status">
          <div className="msg">Drop screenshot or screen recording to frame it</div>
        </div>
      )}

      <StageNotes />

      {mode === "appstore" && (
        <div
          className="pointer-events-auto absolute top-3 right-4 z-25 inline-flex items-center gap-1 rounded-xl border p-1 shadow-md"
          style={{
            background: "color-mix(in srgb, var(--sc-surface) 96%, transparent)",
            borderColor: "var(--sc-line-strong)",
          }}
          data-testid="appstore-view-toggle"
        >
          <button
            type="button"
            onClick={() => setStoreBoardView(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              storeBoardView ? "text-white shadow-sm" : "hover:opacity-80"
            }`}
            style={{
              background: storeBoardView ? "var(--sc-accent)" : "transparent",
              color: storeBoardView ? "#ffffff" : "var(--sc-ink-2)",
            }}
          >
            <Columns3 size={12} />
            Panorama Strip
          </button>
          <button
            type="button"
            onClick={() => setStoreBoardView(false)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              !storeBoardView ? "text-white shadow-sm" : "hover:opacity-80"
            }`}
            style={{
              background: !storeBoardView ? "var(--sc-accent)" : "transparent",
              color: !storeBoardView ? "#ffffff" : "var(--sc-ink-2)",
            }}
          >
            <Maximize2 size={12} />
            Slide #{appStore.activeIndex + 1}
          </button>
        </div>
      )}

      {!hasContent ? (
        <EmptyState />
      ) : isBoardMode ? (
        <AppStoreBoard />
      ) : (
        <div
          className="w-full h-full flex items-center justify-center overflow-hidden select-none"
          style={{ cursor: panning ? "grabbing" : "default" }}
          onPointerDown={(e) => {
            if (e.button === 0 && !e.altKey && activeTool === "select") {
              setSelection(null);
              setEditingTextId(null);
            }
          }}
        >
          <div
            ref={stageBoxRef}
            style={{
              position: "relative",
              transform: `translate(${panX}px, ${panY}px)`,
              willChange: panning ? "transform" : undefined,
              borderRadius: `${(scene.canvas.borderRadius ?? 0) * effectiveZoom}px`,
              boxShadow: interacting ? "none" : "0 8px 24px -8px rgba(42, 20, 8, 0.16)",
              lineHeight: 0,
            }}
          >
            <canvas
              ref={canvasRef}
              data-testid="studio-stage-canvas"
              style={{ display: "block", borderRadius: "inherit" }}
            />
            {layout && (
              <ScreensLayer
                scale={effectiveZoom}
                width={layout.canvas.width * effectiveZoom}
                height={layout.canvas.height * effectiveZoom}
              />
            )}
            {layout && <CodeLineLayer layout={layout} zoom={effectiveZoom} />}
            {layout && <AnnotationLayer geo={{ layout, zoom: effectiveZoom }} containerRef={stageBoxRef} />}
          </div>
        </div>
      )}

      {showTimelineBar && (
        <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[72px] z-24">
          <StageTimeline
            currentTime={playTime}
            onSeek={handleTimelineSeek}
            onTogglePlay={handleTogglePlay}
          />
        </div>
      )}

      {hasContent && !isBoardMode && <ActionDock />}

      {/* Output Resolution Pill (Bottom-Left of Stage) */}
      {hasContent && !isBoardMode && layout && (
        <div
          className="absolute left-4 bottom-4 px-2.5 py-1 rounded-lg mono text-[11px] pointer-events-none"
          style={{
            background: "color-mix(in srgb, var(--sc-surface) 88%, transparent)",
            color: "var(--sc-ink-2)",
            boxShadow: "var(--sc-shadow-raised)",
          }}
        >
          {layout.canvas.width} × {layout.canvas.height} px
        </div>
      )}

      {/* Bottom-Right Zoom Pill */}
      {hasContent && !isBoardMode && (
        <div className="zoom-pill" aria-label="Canvas zoom controls">
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => stepZoom(-0.12, effectiveZoom)}
            aria-label="Zoom out"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="mono px-2 h-7 rounded-lg hover:bg-black/5"
            onClick={resetView}
            title="Reset zoom & pan to Fit"
          >
            {zoom === "fit" ? `Fit (${Math.round(effectiveZoom * 100)}%)` : `${Math.round(effectiveZoom * 100)}%`}
          </button>
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => stepZoom(0.12, effectiveZoom)}
            aria-label="Zoom in"
          >
            <Plus size={14} />
          </button>
        </div>
      )}
    </main>
  );
}
