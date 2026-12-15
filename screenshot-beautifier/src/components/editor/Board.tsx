/**
 * Side-by-Side App Store / Play Store Panoramic Board
 *
 * Architectural Role:
 * Stage canvas view rendered when `StudioMode === "appstore"` in DistriDash Screenshot Beautifier.
 * Displays all 3–10 Store slides horizontally side by side so users inspect their continuous
 * panoramic gradient flow, shared device framing, and marketing headlines in one view.
 *
 * Rendering & Interaction Invariants:
 * - Each `SlideCanvas` shares a single 64 MB `RenderCache` across the board and schedules
 *   DPR-scaled Canvas 2D renders inside `requestAnimationFrame` to coalesce rapid slider updates.
 * - `RenderCache` is explicitly cleared on unmount (`cache.clear()`) to release intermediate surfaces.
 * - Dropping multiple image files onto slide `i` fills slide `i`, `i+1`, ... up to `SET_MAX_SLIDES`.
 * - Flags orientation mismatches (`orientationMismatch`) with an amber warning badge when a
 *   landscape screenshot sits in a portrait slot (or vice versa) without an explicit crop.
 *
 * Primary Exports:
 * - `AppStoreBoard`
 */
import { AlertTriangle, Plus, Upload } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  SET_MAX_SLIDES,
  orientationMismatch,
  setCanvasSize,
  slideScene,
} from "../../engine/appstore/set";
import { outputSize } from "../../engine/layout/layout";
import { RenderCache } from "../../engine/render/cache";
import { layoutScene, renderScene } from "../../engine/render/render";
import { getEngineAssetResolver, ingestBlobAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { openFilesPicker } from "./EmptyState";

/**
 * Renders a single App Store slide (`index`) onto an HTMLCanvasElement at display DPR scale.
 * Defers drawing into `requestAnimationFrame` so rapid store updates batch cleanly.
 */
function SlideCanvas({
  index,
  width,
  cache,
}: {
  index: number;
  width: number;
  cache: RenderCache;
}) {
  const appStore = useStudioStore((s) => s.appStore);
  const template = useStudioStore((s) => s.scene);
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || width <= 0) return;
    const id = requestAnimationFrame(() => {
      const assets = getEngineAssetResolver();
      const sc = slideScene(appStore, template, index, assets);
      const lay = layoutScene(sc, assets);
      // Cap DPR at 2x to keep multi-slide canvas memory bounded on high-density displays.
      const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
      const scale = (width * dpr) / Math.max(1, lay.canvas.width);
      const out = outputSize(lay, scale);
      if (c.width !== out.width) c.width = out.width;
      if (c.height !== out.height) c.height = out.height;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      renderScene(ctx, sc, assets, { scale, cache });
    });
    return () => cancelAnimationFrame(id);
  }, [appStore, template, index, width, assetsVersion, cache]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: "100%", height: "100%", display: "block" }}
      aria-hidden="true"
    />
  );
}

/**
 * Interactive horizontal App Store / Play Store panorama board rendered in the main stage.
 * Click a slide to edit it in `AppStoreInspector`, double-click or drag-and-drop images to assign screens.
 */
export function AppStoreBoard() {
  const appStore = useStudioStore((s) => s.appStore);
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const updateAppStore = useStudioStore((s) => s.updateAppStore);
  const pushToast = useStudioStore((s) => s.pushToast);

  const wrapRef = useRef<HTMLDivElement>(null);
  const [cache] = useState(() => new RenderCache(64 * 1024 * 1024));
  const [box, setBox] = useState({ w: 960, h: 640 });
  const [dropAt, setDropAt] = useState<number | null>(null);

  // Track viewport size with ResizeObserver and dispose the shared RenderCache on unmount.
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry?.contentRect;
      if (r && r.width > 0 && r.height > 0) setBox({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => cache.clear();
  }, [cache]);

  const { width: W, height: H } = setCanvasSize(appStore);
  const n = appStore.slides.length;
  const canAdd = n < SET_MAX_SLIDES;
  const gap = 16;
  const padX = 32;
  const maxH = Math.max(180, box.h - 110);
  // Fit all slides horizontally when possible while enforcing a minimum readable width of 150px.
  const fitW =
    (box.w - padX * 2 - gap * (n + (canAdd ? 1 : 0) - 1)) / Math.max(1, n + (canAdd ? 0.42 : 0));
  const slideW = Math.max(150, Math.min(fitW, (maxH * W) / H));
  const slideH = (slideW * H) / W;

  const assets = getEngineAssetResolver();
  void assetsVersion;

  /** Ingest up to `SET_MAX_SLIDES - startIndex` dropped/picked images sequentially across slides. */
  const setSlideFiles = async (startIndex: number, files: File[]) => {
    const loadedIds: string[] = [];
    for (const f of files.slice(0, SET_MAX_SLIDES - startIndex)) {
      const rec = await ingestBlobAsset(f, f.name);
      loadedIds.push(rec.id);
    }
    if (!loadedIds.length) return;
    updateAppStore((prev) => ({
      ...prev,
      activeIndex: startIndex,
      slides: prev.slides.map((sl, idx) => {
        const offset = idx - startIndex;
        if (offset >= 0 && offset < loadedIds.length) {
          return { ...sl, assetId: loadedIds[offset]! };
        }
        return sl;
      }),
    }));
    useStudioStore.setState((s) => ({ assetsVersion: s.assetsVersion + 1 }));
    pushToast(`Updated ${loadedIds.length} slide(s)`, "success");
  };

  return (
    <div
      ref={wrapRef}
      className="w-full h-full flex items-center overflow-x-auto overflow-y-hidden select-none"
      data-testid="appstore-board"
    >
      <div
        className="flex items-center mx-auto"
        style={{ gap, padding: `24px ${padX}px` }}
        role="group"
        aria-label="App Store panorama slides"
      >
        {appStore.slides.map((sl, i) => {
          const active = appStore.activeIndex === i;
          const asset = sl.assetId ? assets.get(sl.assetId) : undefined;
          const mismatch = Boolean(
            asset && !sl.crop && orientationMismatch(appStore, asset),
          );

          return (
            <div key={sl.id} className="flex flex-col items-center gap-2 shrink-0" style={{ width: slideW }}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => updateAppStore((prev) => ({ ...prev, activeIndex: i }))}
                onDoubleClick={() => openFilesPicker((files) => void setSlideFiles(i, files))}
                onDragOver={(e) => {
                  if (Array.from(e.dataTransfer.types).includes("Files")) {
                    e.preventDefault();
                    e.stopPropagation();
                    setDropAt(i);
                  }
                }}
                onDragLeave={() => setDropAt((d) => (d === i ? null : d))}
                onDrop={(e) => {
                  const files = Array.from(e.dataTransfer.files ?? []).filter((f) =>
                    /^image\//.test(f.type),
                  );
                  if (files.length) {
                    e.preventDefault();
                    e.stopPropagation();
                    void setSlideFiles(i, files);
                  }
                  setDropAt(null);
                }}
                className="relative overflow-hidden rounded-xl transition-transform hover:-translate-y-0.5"
                style={{
                  width: slideW,
                  height: slideH,
                  boxShadow:
                    dropAt === i
                      ? "0 0 0 3px var(--sc-accent), 0 18px 40px -12px rgba(0,0,0,0.4)"
                      : active
                        ? "0 0 0 2.5px var(--sc-accent), 0 18px 40px -12px rgba(0,0,0,0.35)"
                        : "0 12px 28px -10px rgba(0,0,0,0.28)",
                }}
                title={`Slide ${i + 1}: Click to edit · Double-click or drop screenshot`}
              >
                <SlideCanvas index={i} width={slideW} cache={cache} />

                {!sl.assetId && (
                  <span
                    className="absolute inset-x-3 bottom-4 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-semibold backdrop-blur-md"
                    style={{
                      background: "rgba(255,255,255,0.82)",
                      color: "#1a1411",
                    }}
                  >
                    <Upload size={12} />
                    Drop screenshot
                  </span>
                )}

                {mismatch && (
                  <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white shadow">
                    <AlertTriangle size={10} />
                    {appStore.landscape ? "Portrait" : "Landscape"}
                  </span>
                )}
              </button>

              <span
                className="mono text-[11px] font-semibold"
                style={{ color: active ? "var(--sc-accent-text)" : "var(--sc-ink-3)" }}
              >
                {i + 1}
              </span>
            </div>
          );
        })}

        {canAdd && (
          <div className="flex flex-col items-center gap-2 shrink-0" style={{ width: slideW * 0.45 }}>
            <button
              type="button"
              onClick={() =>
                updateAppStore((prev) => ({
                  ...prev,
                  activeIndex: prev.slides.length,
                  slides: [
                    ...prev.slides,
                    {
                      id: `s_${Date.now().toString(36)}`,
                      headline: `Feature #${prev.slides.length + 1}`,
                      subhead: "Built for speed and clarity",
                      assetId: null,
                    },
                  ],
                }))
              }
              className="w-full rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1.5 text-xs font-semibold transition-colors hover:border-indigo-400"
              style={{
                height: slideH,
                borderColor: "var(--sc-line-strong)",
                color: "var(--sc-ink-2)",
                background: "color-mix(in srgb, var(--sc-surface) 60%, transparent)",
              }}
            >
              <Plus size={18} />
              <span>Add Slide</span>
            </button>
            <span className="mono text-[11px]" style={{ color: "var(--sc-ink-3)" }}>
              {n}/{SET_MAX_SLIDES}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
