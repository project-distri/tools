/**
 * Live Asynchronous Style Preview Tile
 *
 * Architectural Role:
 * Renders any `StylePatch` preview tile dynamically onto the user's current screenshot
 * (or the neutral Ghost skeleton prior to upload) inside the `OffscreenCanvas` Web Worker
 * coordinated by `src/state/thumbs.ts`.
 *
 * Caching & Performance Invariants:
 * - Each tile builds a deterministic cache key from `styleKey`, FNV-1a hashed `patch`,
 *   active asset ID (`contentId` or `GHOST_ID`), target aspect ratio, and DPR-aware scale.
 * - Uses `thumbScale` so thumbnails match crisp device pixel density (capped at `2x`).
 * - Memoized via `React.memo` and guarded with an `alive` cancellation flag so stale async
 *   worker completions never overwrite a freshly mounted canvas.
 *
 * Primary Exports:
 * - `StyleThumbProps`, `StyleThumb`
 */
import { memo, useEffect, useRef, useState } from "react";
import { applyStylePatch } from "../../engine/scene/patch";
import { createScene } from "../../engine/scene/defaults";
import type { StylePatch } from "../../engine/scene/types";
import { GHOST_ID } from "../../lib/ghost";
import { thumbScale } from "../../lib/thumbs/service";
import { getEngineAssetResolver } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { ensureGhostAsset, getThumbService, syncAssetToThumbWorker } from "../../state/thumbs";
import { computeLayout } from "../../engine/layout/layout";

/**
 * Compute a compact base-36 FNV-1a hash used to fingerprint serialized `StylePatch` payloads.
 */
function hashString(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/**
 * Props accepted by the `StyleThumb` preview component.
 */
export interface StyleThumbProps {
  /** Stable identifier for the preset style (included in the LRU bitmap cache key). */
  styleKey: string;
  /** Scene style patch applied on top of a neutral template scene for preview rendering. */
  patch: StylePatch;
  /** Output thumbnail aspect ratio `[width, height]`, defaulting to `[4, 3]`. */
  aspect?: [number, number];
  /** Target logical long-edge size in CSS pixels, defaulting to `160`. */
  target?: number;
  /** Scheduling priority passed to `ThumbService` (higher values render earlier). */
  priority?: number;
}

/**
 * Asynchronous Canvas 2D thumbnail tile that displays a live `StylePatch` preview.
 * Shows an animated skeleton placeholder until the worker returns a cached or rendered `ImageBitmap`.
 */
export const StyleThumb = memo(function StyleThumb({
  styleKey,
  patch,
  aspect = [4, 3],
  target = 160,
  priority = 0,
}: StyleThumbProps) {
  const contentId = useStudioStore((s) =>
    s.scene.content.kind === "image" ? (s.scene.content.assetId ?? null) : null,
  );
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [aw, ah] = aspect;

  useEffect(() => {
    const thumbs = getThumbService();
    if (!thumbs) return;
    let alive = true;

    const run = async () => {
      const resolver = getEngineAssetResolver();
      const hasUserImg = Boolean(contentId && resolver.get(contentId));
      const activeId = hasUserImg ? contentId! : GHOST_ID;

      // Synchronize either the user's active screenshot or the fallback Ghost skeleton to the worker.
      if (hasUserImg) {
        await syncAssetToThumbWorker(contentId);
      } else {
        const ok = await ensureGhostAsset();
        if (!ok || !alive) return;
      }

      const src = resolver.get(activeId);
      const naturalSize = src ? { width: src.width, height: src.height } : { width: 1440, height: 900 };

      // Build an isolated preview scene using the requested aspect ratio and style patch.
      let scene = createScene({ content: { kind: "image", assetId: activeId } });
      scene = applyStylePatch(scene, patch);
      scene = {
        ...scene,
        canvas: { ...scene.canvas, size: { kind: "aspect", ratioW: aw, ratioH: ah } },
      };

      const layout = computeLayout(scene, naturalSize);
      const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
      const longSide = Math.max(layout.canvas.width, layout.canvas.height);
      const scale = thumbScale(longSide, target * dpr);
      const key = `${styleKey}|${hashString(JSON.stringify(patch))}|${activeId}|${aw}:${ah}|${scale.toFixed(4)}`;

      const draw = (bmp: ImageBitmap) => {
        const c = canvasRef.current;
        if (!alive || !c) return;
        if (c.width !== bmp.width) c.width = bmp.width;
        if (c.height !== bmp.height) c.height = bmp.height;
        const g = c.getContext("2d");
        g?.clearRect(0, 0, c.width, c.height);
        g?.drawImage(bmp, 0, 0);
        setReady(true);
      };

      const hit = thumbs.get(key);
      if (hit) {
        draw(hit);
      } else {
        thumbs.request(key, scene, scale, priority).then(draw, () => {
          /* Ignore canceled thumbnails cleanly */
        });
      }
    };

    void run();
    return () => {
      alive = false;
    };
  }, [styleKey, patch, contentId, aw, ah, target, priority, assetsVersion]);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {!ready && (
        <div
          className="absolute inset-0 animate-pulse"
          style={{ background: "var(--sc-well)" }}
          aria-hidden="true"
        />
      )}
      <canvas
        ref={canvasRef}
        width={4}
        height={3}
        aria-hidden="true"
        className="w-full h-full object-cover block transition-opacity duration-200"
        style={{ opacity: ready ? 1 : 0 }}
      />
    </div>
  );
});
