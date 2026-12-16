/**
 * @file Contextual Stage Notes & Code Line Highlight Overlay (`StageNotes.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Provides two unobtrusive Stage overlays inside `StageShell`:
 *   1. `StageNotes`: Floating suggestion pills surfaced at the top of the Stage when
 *      an imported screenshot is tall/scrollable, small/pixel-art, or contains significant
 *      alpha transparency (offering 1-click crop, crisp pixel-sampling, or transparency fixes).
 *   2. `CodeLineLayer`: Interactive pointer overlay in Code Studio mode letting users hover
 *      individual rendered code lines and click to toggle line highlighting.
 *
 * Architectural Pipeline Position:
 *   - `StageNotes` combines `effectiveCrop` (`engine/layout/layout`), `sourceAdvice`
 *     (`engine/analysis/tone`), and a memoized offscreen alpha scan (`hasSignificantAlpha`).
 *   - `CodeLineLayer` projects DOM pointer coordinates through `canvasToContent` and
 *     `contentToCanvas` against `codeLayout` (`engine/code/render`).
 *
 * Performance & Invariants:
 *   - `alphaCache` memoizes alpha inspection per `asset.id` on a `<=64px` downsampled canvas
 *     with `willReadFrequently: true`, avoiding repeated `getImageData` readbacks on sliders.
 *   - `CodeLineLayer` disables itself whenever a non-select annotation tool, active selection,
 *     or 3D tilt perspective is enabled so overlays never misalign or steal strokes.
 *
 * Primary Exports:
 *   - `StageNotes`: Floating smart-advice pill bar.
 *   - `CodeLineLayer`: Click-to-highlight stage overlay for Code Studio.
 */
import { Image as ImageIcon, MonitorSmartphone, Sparkles, X } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { sourceAdvice } from "../../engine/analysis/tone";
import { codeLayout } from "../../engine/code/render";
import { type SceneLayout, canvasToContent, contentToCanvas, effectiveCrop } from "../../engine/layout/layout";
import type { CodeContent } from "../../engine/scene/types";
import { getEngineAssetResolver } from "../../state/assets";
import { useStudioStore } from "../../state/store";

/** Memoized per-asset flag indicating whether >2% of pixels are translucent (`alpha < 200`). */
const alphaCache = new Map<string, boolean>();

/**
 * Downsamples an image onto a `<=64px` offscreen canvas to detect meaningful alpha transparency
 * cleanly and deterministically without stalling the UI thread.
 */
function hasSignificantAlpha(id: string, img: CanvasImageSource, w: number, h: number): boolean {
  const hit = alphaCache.get(id);
  if (hit !== undefined) return hit;
  let found = false;
  try {
    const s = 64 / Math.max(1, w, h);
    const cw = Math.max(1, Math.round(w * s));
    const ch = Math.max(1, Math.round(h * s));
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (g) {
      g.drawImage(img, 0, 0, cw, ch);
      const d = g.getImageData(0, 0, cw, ch).data;
      let clear = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]! < 200) clear++;
      // Require >2% translucent pixels so single-pixel anti-aliased edges don't trigger noise
      found = clear > (cw * ch) / 50;
    }
  } catch {
    // Guard against SecurityError if a cross-origin canvas ever lacks CORS headers
    found = false;
  }
  alphaCache.set(id, found);
  return found;
}

/**
 * Floating contextual pill banner recommending smart framing, upscaling, or transparency
 * adjustments for the currently active screenshot asset.
 */
export const StageNotes = memo(function StageNotes() {
  const content = useStudioStore((s) => s.scene.content);
  const frameId = useStudioStore((s) => s.scene.card.frame.id);
  const canvasSize = useStudioStore((s) => s.scene.canvas.size);
  const canvasUpscale = useStudioStore((s) => s.scene.canvas.upscale);
  const bgFillKind = useStudioStore((s) => s.scene.background.fill.kind);
  const insetWidth = useStudioStore((s) => s.scene.card.inset.width);
  const mode = useStudioStore((s) => s.mode);
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const updateScene = useStudioStore((s) => s.updateScene);
  const setSceneField = useStudioStore((s) => s.setSceneField);
  const pushToast = useStudioStore((s) => s.pushToast);

  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});

  const image = content.kind === "image" && content.assetId ? content : null;
  const asset = useMemo(() => {
    void assetsVersion;
    return image?.assetId ? getEngineAssetResolver().get(image.assetId) : undefined;
  }, [image?.assetId, assetsVersion]);

  const size = useMemo(
    () => (asset ? { width: asset.width, height: asset.height } : null),
    [asset],
  );

  const tall = useMemo(() => {
    if (!image || !size) return null;
    const auto = effectiveCrop({ ...image, tall: "auto" }, size, frameId);
    const now = effectiveCrop(image, size, frameId);
    if (!auto.capped && image.tall !== "top") return null;
    return { capped: now.capped };
  }, [image, size, frameId]);

  const advice = useMemo(() => (size ? sourceAdvice(size) : null), [size]);

  const alpha = useMemo(() => {
    if (!asset || !image) return false;
    const first = asset.images[0];
    return first
      ? hasSignificantAlpha(asset.id, first.image as CanvasImageSource, first.width, first.height)
      : false;
  }, [asset, image]);

  if (
    (mode !== "screenshot" && mode !== "browser" && mode !== "device") ||
    !image ||
    !asset ||
    !size
  ) {
    return null;
  }

  const key = asset.id;
  const notes: React.ReactNode[] = [];

  if (tall) {
    notes.push(
      <div
        key="tall"
        data-testid="note-tall"
        className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium shadow-sm"
        style={{
          background: "color-mix(in srgb, var(--sc-surface) 96%, transparent)",
          borderColor: "var(--sc-line-strong)",
          color: "var(--sc-ink-2)",
        }}
      >
        <MonitorSmartphone size={13} style={{ color: "var(--sc-accent-text)" }} />
        <span>{tall.capped ? "Tall capture: cropped to top" : "Showing full tall page"}</span>
        <button
          type="button"
          onClick={() => {
            setSceneField(["content", "tall"], tall.capped ? "full" : "auto");
            pushToast(tall.capped ? "Showing full page" : "Cropped to top fold", "info");
          }}
          className="font-semibold underline hover:no-underline"
          style={{ color: "var(--sc-accent-text)" }}
        >
          {tall.capped ? "Show all" : "Top only"}
        </button>
        {tall.capped && (
          <button
            type="button"
            onClick={() => {
              const soft = (image.fade ?? 0.18) > 0;
              setSceneField(["content", "fade"], soft ? 0 : 0.18);
            }}
            className="font-semibold underline hover:no-underline"
            style={{ color: "var(--sc-ink)" }}
          >
            {(image.fade ?? 0.18) > 0 ? "Clean cut" : "Soft fade"}
          </button>
        )}
      </div>,
    );
  }

  if (advice?.small && canvasSize.kind !== "fixed" && !dismissed[`small:${key}`]) {
    const on = canvasUpscale !== "off";
    const pixel = image.sampling === "pixel";
    notes.push(
      <div
        key="small"
        data-testid="note-small"
        className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium shadow-sm"
        style={{
          background: "color-mix(in srgb, var(--sc-surface) 96%, transparent)",
          borderColor: "var(--sc-line-strong)",
          color: "var(--sc-ink-2)",
        }}
      >
        <Sparkles size={13} style={{ color: "var(--sc-accent-text)" }} />
        <span>
          {on
            ? `Small capture: upscaled ${advice.upscale}×`
            : `Original size (${size.width} × ${size.height})`}
        </span>
        {on && (
          <button
            type="button"
            onClick={() => setSceneField(["content", "sampling"], pixel ? "smooth" : "pixel")}
            className="font-semibold underline hover:no-underline"
            style={{ color: "var(--sc-ink)" }}
          >
            {pixel ? "Smooth" : "Pixel crisp"}
          </button>
        )}
        <button
          type="button"
          onClick={() => setSceneField(["canvas", "upscale"], on ? "off" : "auto")}
          className="font-semibold underline hover:no-underline"
          style={{ color: "var(--sc-accent-text)" }}
        >
          {on ? "1× Native" : `Upscale ${advice.upscale}×`}
        </button>
        <button
          type="button"
          onClick={() => setDismissed((d) => ({ ...d, [`small:${key}`]: true }))}
          aria-label="Dismiss note"
          className="opacity-60 hover:opacity-100"
        >
          <X size={12} />
        </button>
      </div>,
    );
  }

  const hasBackdrop = frameId !== "none" || bgFillKind !== "none" || insetWidth > 0;
  if (alpha && hasBackdrop && !dismissed[`alpha:${key}`]) {
    notes.push(
      <div
        key="alpha"
        data-testid="note-alpha"
        className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium shadow-sm"
        style={{
          background: "color-mix(in srgb, var(--sc-surface) 96%, transparent)",
          borderColor: "var(--sc-line-strong)",
          color: "var(--sc-ink-2)",
        }}
      >
        <ImageIcon size={13} style={{ color: "var(--sc-accent-text)" }} />
        <span>Transparent PNG detected</span>
        <button
          type="button"
          onClick={() => {
            updateScene((s) => ({
              ...s,
              background: { ...s.background, fill: { kind: "none" } },
              card: {
                ...s.card,
                frame: { ...s.card.frame, id: "none" },
                inset: { ...s.card.inset, width: 0 },
                shadow: { ...s.card.shadow, preset: "none" },
              },
            }));
            pushToast("Kept clean transparency (no backdrop or frame)", "info");
          }}
          className="font-semibold underline hover:no-underline"
          style={{ color: "var(--sc-accent-text)" }}
        >
          Keep transparency
        </button>
        <button
          type="button"
          onClick={() => setDismissed((d) => ({ ...d, [`alpha:${key}`]: true }))}
          aria-label="Dismiss transparency note"
          className="opacity-60 hover:opacity-100"
        >
          <X size={12} />
        </button>
      </div>,
    );
  }

  if (!notes.length) return null;

  return (
    <div
      className="pointer-events-auto absolute top-3 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2 px-4"
      role="group"
      aria-label="Capture suggestions"
    >
      {notes}
    </div>
  );
});

/**
 * Interactive stage overlay for Code Studio: hover any line of code and click to toggle highlighting.
 *
 * Maps DOM pointer coordinates through `canvasToContent` into 1-based line indices computed
 * by `codeLayout`, and skips rendering when 3D perspective tilt or an active annotation tool
 * takes precedence.
 *
 * @param props.layout - Current solved `SceneLayout` in logical canvas units.
 * @param props.zoom - Active viewport zoom multiplier (`effectiveZoom`).
 */
export const CodeLineLayer = memo(function CodeLineLayer({
  layout,
  zoom,
}: {
  layout: SceneLayout;
  zoom: number;
}) {
  const code = useStudioStore((s) =>
    s.scene.content.kind === "code" ? s.scene.content : null,
  );
  const activeTool = useStudioStore((s) => s.activeTool);
  const selection = useStudioStore((s) => s.selection);
  const updateCodeContent = useStudioStore((s) => s.updateCodeContent);
  const [hoverLine, setHoverLine] = useState<number | null>(null);

  useEffect(() => {
    setHoverLine(null);
  }, [code?.code]);

  if (!code || activeTool !== "select" || selection || layout.perspective) return null;
  const lay = codeLayout(code as CodeContent);

  /** Resolves the 1-based code line under DOM pointer `(clientX, clientY)`, or `null` outside content. */
  const lineAt = (clientX: number, clientY: number, el: HTMLElement): number | null => {
    const r = el.getBoundingClientRect();
    const p = canvasToContent(layout, (clientX - r.left) / zoom, (clientY - r.top) / zoom);
    if (!p || p.x < 0 || p.x > 1) return null;
    const idx = Math.floor((p.y * lay.height - lay.codeY) / lay.lineHeight);
    return idx >= 0 && idx < Math.max(1, lay.lines.length) ? idx + 1 : null;
  };

  /** Computes the scaled CSS bounding box for highlighting line `lineNo` on the Stage overlay. */
  const bandBox = (lineNo: number) => {
    const y0 = (lay.codeY + (lineNo - 1) * lay.lineHeight) / lay.height;
    const a = contentToCanvas(layout, 0, y0);
    const b = contentToCanvas(layout, 1, y0 + lay.lineHeight / lay.height);
    return {
      left: Math.min(a.x, b.x) * zoom,
      top: Math.min(a.y, b.y) * zoom,
      width: Math.abs(b.x - a.x) * zoom,
      height: Math.abs(b.y - a.y) * zoom,
    };
  };

  const isHighlighted = hoverLine !== null && code.highlight.includes(hoverLine);

  return (
    <div
      className="absolute inset-0 z-10"
      style={{ cursor: hoverLine ? "pointer" : undefined }}
      onPointerMove={(e) => setHoverLine(lineAt(e.clientX, e.clientY, e.currentTarget))}
      onPointerLeave={() => setHoverLine(null)}
      onPointerDown={(e) => {
        const lineNo = lineAt(e.clientX, e.clientY, e.currentTarget);
        if (lineNo === null) return;
        e.stopPropagation();
        const exists = code.highlight.includes(lineNo);
        const next = exists
          ? code.highlight.filter((n) => n !== lineNo)
          : [...code.highlight, lineNo].sort((a, b) => a - b);
        updateCodeContent({ highlight: next }, "code:highlight-click");
      }}
      data-testid="code-line-layer"
    >
      {hoverLine !== null && (
        <div
          className="pointer-events-none absolute border-l-2 transition-colors"
          style={{
            ...bandBox(hoverLine),
            background: isHighlighted ? "rgba(255, 92, 138, 0.16)" : "rgba(255, 255, 255, 0.08)",
            borderColor: "var(--sc-accent)",
          }}
        >
          <span
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[10px] font-semibold shadow"
            style={{ background: "var(--sc-ink)", color: "var(--sc-on-ink)" }}
          >
            {isHighlighted ? "Unhighlight" : "Highlight"} L{hoverLine}
          </span>
        </div>
      )}
    </div>
  );
});
