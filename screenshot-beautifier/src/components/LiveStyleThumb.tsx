/**
 * @module LiveStyleThumb
 * Asynchronous miniature preview card rendering any `LookRecipeDefinition` around the
 * user's active screenshot without stalling initial modal/inspector frame paint.
 */
import { useEffect, useState } from 'react';
import {
  buildStyleThumbnailCacheKey,
  getCachedStyleThumbnail,
  renderLookThumbnailDataUrl,
} from '../engine/styleThumbnails';
import type { LoadedAssetEntry } from '../engine/renderer2d';
import type { LookRecipeDefinition, MockupSubject, StudioDocumentState } from '../types/studio';

interface LiveStyleThumbProps {
  recipe: LookRecipeDefinition;
  doc: StudioDocumentState;
  activeSubject: MockupSubject;
  assets: Map<string, LoadedAssetEntry>;
  swatches: readonly string[];
  width?: number;
  height?: number;
  staggerIndex?: number;
  className?: string;
}

/**
 * Displays the CSS `swatchCss` immediately as a zero-jank placeholder and progressively
 * swaps in the cached offscreen miniature canvas render containing the active screenshot.
 */
export function LiveStyleThumb({
  recipe,
  doc,
  activeSubject,
  assets,
  swatches,
  width = 224,
  height = 140,
  staggerIndex = 0,
  className = '',
}: LiveStyleThumbProps) {
  const cacheKey = buildStyleThumbnailCacheKey(
    recipe.id,
    activeSubject.assetId,
    swatches,
    width,
    height
  );

  const [thumbUrl, setThumbUrl] = useState<string | null>(() => getCachedStyleThumbnail(cacheKey));

  useEffect(() => {
    const immediate = getCachedStyleThumbnail(cacheKey);
    if (immediate) {
      setThumbUrl(immediate);
      return;
    }

    let cancelled = false;
    const delay = Math.min(staggerIndex * 10, 240);
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const generated = renderLookThumbnailDataUrl(
        recipe,
        doc,
        activeSubject,
        assets,
        swatches,
        width,
        height
      );
      if (!cancelled && generated) {
        setThumbUrl(generated);
      }
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cacheKey, recipe, doc, activeSubject, assets, swatches, width, height, staggerIndex]);

  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{ background: recipe.swatchCss }}
    >
      {thumbUrl && (
        <img
          src={thumbUrl}
          alt=""
          loading="lazy"
          draggable={false}
          className="h-full w-full object-cover transition-opacity duration-200"
        />
      )}
    </div>
  );
}
