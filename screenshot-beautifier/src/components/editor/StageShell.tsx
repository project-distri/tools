/**
 * Center Dotted Studio Stage — Deterministic Canvas 2D Viewport
 * Renders directly through ShotCandy's pure `renderScene` + `layoutScene` pipeline
 * so what you see on Stage matches high-DPI PNG/WebP/JPEG exports pixel-for-pixel.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { evaluateScene } from "../../engine/animation/timeline";
import { slideScene } from "../../engine/appstore/set";
import { codeTokensCacheKey } from "../../engine/code/render";
import { RenderCache } from "../../engine/render/cache";
import { layoutAny, renderScene } from "../../engine/render/render";
import { activeLayout } from "../../engine/scene/layouts";
import { highlightCode, prewarmHighlighter } from "../../lib/code/highlight";
import { getEngineAssetResolver } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { ActionDock } from "./ActionDock";
import { AnnotationLayer } from "./AnnotationLayer";
import { EmptyState } from "./EmptyState";
import { ScreensLayer } from "./ScreensLayer";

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
  const updateScene = useStudioStore((s) => s.updateScene);

  const stageRef = useRef<HTMLElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cacheRef = useRef<RenderCache | null>(null);
  if (!cacheRef.current) cacheRef.current = new RenderCache(96 * 1024 * 1024);

  const [boxSize, setBoxSize] = useState({ width: 960, height: 700 });
  const [panning, setPanning] = useState(false);
  const panStart = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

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

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setBoxSize({ width: r.width, height: r.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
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

  const fitScale = useMemo(() => {
    if (!layout) return 1;
    const pad = 64;
    const availW = Math.max(200, boxSize.width - pad);
    const availH = Math.max(200, boxSize.height - pad);
    return Math.min(1, availW / layout.canvas.width, availH / layout.canvas.height);
  }, [layout, boxSize]);

  const effectiveZoom = zoom === "fit" ? fitScale : zoom;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout || !hasContent) return;

    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const cssW = Math.max(1, layout.canvas.width * effectiveZoom);
    const cssH = Math.max(1, layout.canvas.height * effectiveZoom);
    // Target device scale capped cleanly so 3D warp sliders stay responsive at 60fps
    const renderScale = Math.min(2, Math.max(0.2, (cssW * dpr) / layout.canvas.width));
    const pxW = Math.max(1, Math.round(layout.canvas.width * renderScale));
    const pxH = Math.max(1, Math.round(layout.canvas.height * renderScale));

    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (mode === "motion" && motionPlaying && displayScene.animation) {
      let rafId = 0;
      const startMs = performance.now();
      const tick = (now: number) => {
        const t = (now - startMs) / 1000;
        const pose = evaluateScene(displayScene, t, { assets });
        renderScene(ctx, pose, assets, {
          scale: renderScale,
          cache: cacheRef.current ?? undefined,
          emptySlots: "placeholder",
        });
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }

    renderScene(ctx, displayScene, assets, {
      scale: renderScale,
      cache: cacheRef.current ?? undefined,
      emptySlots: "placeholder",
    });
  }, [mode, motionPlaying, displayScene, assets, layout, hasContent, effectiveZoom, assetsVersion]);

  useEffect(() => {
    return () => {
      cacheRef.current?.clear();
    };
  }, []);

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
        setPan(
          panStart.current.px + (e.clientX - panStart.current.x),
          panStart.current.py + (e.clientY - panStart.current.y),
        );
      }}
      onPointerUp={() => {
        panStart.current = null;
        setPanning(false);
      }}
    >
      {dragActive && (
        <div className="drop-veil" role="status">
          <div className="msg">Drop screenshot to frame it</div>
        </div>
      )}

      {!hasContent ? (
        <EmptyState />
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
              borderRadius: `${(scene.canvas.borderRadius ?? 0) * effectiveZoom}px`,
              boxShadow: "0 20px 60px -18px rgba(42, 20, 8, 0.25)",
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
            {layout && <AnnotationLayer geo={{ layout, zoom: effectiveZoom }} containerRef={stageBoxRef} />}
          </div>
        </div>
      )}

      {hasContent && <ActionDock />}

      {/* Output Resolution Pill (Bottom-Left of Stage) */}
      {hasContent && layout && (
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
      {hasContent && (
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
