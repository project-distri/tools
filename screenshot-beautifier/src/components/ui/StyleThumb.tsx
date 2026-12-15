/**
 * Live Asynchronous Style Preview Tile
 * Renders any `StylePatch` onto the user's current screenshot (or neutral Ghost
 * skeleton before an upload) in the OffscreenCanvas worker via `ThumbService`.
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

function hashString(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export interface StyleThumbProps {
  styleKey: string;
  patch: StylePatch;
  aspect?: [number, number];
  target?: number;
  priority?: number;
}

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

      if (hasUserImg) {
        await syncAssetToThumbWorker(contentId);
      } else {
        const ok = await ensureGhostAsset();
        if (!ok || !alive) return;
      }

      const src = resolver.get(activeId);
      const naturalSize = src ? { width: src.width, height: src.height } : { width: 1440, height: 900 };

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
