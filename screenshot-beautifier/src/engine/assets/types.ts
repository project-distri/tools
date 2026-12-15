/**
 * @fileoverview Content-Addressed Engine Asset Resolver Contracts for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Decouples asynchronous DOM/Worker asset decoding (`ImageBitmap`, `HTMLImageElement`,
 *   `HTMLVideoElement`, hardware chassis PNGs, palette extraction) from synchronous layout
 *   (`src/engine/layout/*`) and Canvas 2D rendering (`src/engine/render/*`).
 *
 * Invariants:
 * - Resolvers are purely synchronous during layout and render passes, making frames repeatable
 *   across interactive DOM previews, background thumbnail workers, and video frame encoders.
 * - {@link AssetSource.images} may hold multiple pre-scaled mip resolutions; {@link pickImage}
 *   chooses the smallest mip covering `neededWidth` (with a `0.5px` rounding tolerance).
 * - {@link withVideoFrame} appends `#<key>` to the returned `AssetSource.id` so `RenderCache`
 *   entries keyed by `src.id` never collide between poster thumbnails and live video timestamps.
 *
 * Primary exports:
 * - Interfaces: {@link AssetImage}, {@link EnginePaletteSwatch}, {@link EnginePalette},
 *   {@link AssetSource}, {@link AssetResolver}
 * - Helpers & classes: {@link pickImage}, {@link MapAssetResolver}, {@link EMPTY_ASSETS},
 *   {@link withVideoFrame}, {@link sceneAssetIds}
 */
import type { ImageLike } from "../render/env";

/** Decoded drawable bitmap paired with its pixel dimensions. */
export interface AssetImage {
  /** Underlying Canvas-drawable image or video frame source. */
  image: ImageLike;
  width: number;
  height: number;
}

/** Weighted representative color extracted from an asset bitmap. */
export interface EnginePaletteSwatch {
  /** Hex color string (`#rrggbb`). */
  hex: string;
  /** Relative cluster dominance weight. */
  weight: number;
}

/** Semantic color palette extracted from an imported screenshot for auto-backgrounds and UI accents. */
export interface EnginePalette {
  dominant: string;
  vibrant: string;
  muted: string;
  dark: string;
  light: string;
  edge: string;
  /** `true` when all extracted clusters have negligible chroma (grayscale/monochrome UI). */
  achromatic: boolean;
  swatches: EnginePaletteSwatch[];
}

/** Decoded asset record addressed by content hash or built-in asset ID. */
export interface AssetSource {
  /** Content-addressed ID (`asset:...`, `builtin:...`, `hw-body:...`, etc.). */
  id: string;
  /** Natural full-resolution width in pixels. */
  width: number;
  /** Natural full-resolution height in pixels. */
  height: number;
  /** One or more decoded resolution mips for progressive sampling. */
  images: AssetImage[];
  /** Optional pre-extracted palette used by `"auto"` background fills and Auto-Beautify. */
  palette?: EnginePalette;
  /** Original video recording blob when imported as a screen recording. */
  video?: { blob: Blob };
  /** Original poster AssetSource when wrapping a single live video frame. */
  still?: AssetSource;
}

/** Synchronous asset lookup boundary passed to layout and render entry points. */
export interface AssetResolver {
  get(id: string): AssetSource | undefined;
}

/**
 * Select the smallest decoded {@link AssetImage} mip whose width satisfies `neededWidth`
 * (allowing `-0.5px` rounding slack), falling back to the highest-resolution mip available.
 *
 * @param source Asset record containing one or more resolution mips.
 * @param neededWidth Target raster width in output pixels (`0` returns the smallest mip).
 * @returns Best-matching {@link AssetImage}, or `undefined` when `source.images` is empty.
 */
export function pickImage(source: AssetSource, neededWidth: number): AssetImage | undefined {
  const sorted = [...source.images].sort((a, b) => a.width - b.width);
  return sorted.find((i) => i.width >= neededWidth - 0.5) ?? sorted[sorted.length - 1];
}

/** In-memory `Map`-backed {@link AssetResolver} implementation for interactive and batch rendering. */
export class MapAssetResolver implements AssetResolver {
  private readonly map = new Map<string, AssetSource>();

  /**
   * @param sources Optional initial iterable of {@link AssetSource} entries to index by `id`.
   */
  constructor(sources: Iterable<AssetSource> = []) {
    for (const s of sources) this.map.set(s.id, s);
  }

  /** Register or overwrite an {@link AssetSource} entry keyed by its `id`. */
  set(source: AssetSource): void {
    this.map.set(source.id, source);
  }

  /** Look up an {@link AssetSource} by ID. */
  get(id: string): AssetSource | undefined {
    return this.map.get(id);
  }
}

/** Empty {@link AssetResolver} returning `undefined` for every lookup (used in fallback/measurement paths). */
export const EMPTY_ASSETS: AssetResolver = { get: () => undefined };

/**
 * Wrap an {@link AssetResolver} to substitute a single live video `frame` under `assetId`,
 * tagging the derived asset ID with `#<key>` so cached poster analysis/blur keys do not clash.
 *
 * @param base Underlying resolver supplying all other assets (hardware mockups, overlays, poster metadata).
 * @param assetId Target video asset ID to override with the decoded frame.
 * @param frame Decoded video frame wrapped as an {@link AssetImage}.
 * @param key Frame timestamp or sequence identifier appended to the synthetic asset ID.
 * @returns Memoized delegating {@link AssetResolver}.
 */
export function withVideoFrame(
  base: AssetResolver,
  assetId: string,
  frame: AssetImage,
  key: string | number,
): AssetResolver {
  // Memoize the synthetic AssetSource per wrapped resolver so multiple calls within one frame reuse the object.
  let cached: AssetSource | undefined;
  return {
    get(id: string) {
      if (id !== assetId) return base.get(id);
      if (cached) return cached;
      const src = base.get(id);
      if (!src) return undefined;
      cached = {
        ...src,
        id: `${assetId}#${key}`,
        images: [frame],
        still: src,
      };
      return cached;
    },
  };
}

/**
 * Collect external and built-in asset IDs (including `overlay:*`, `hw-body:*`, and `hw-mask:*`)
 * referenced by a scene for worker preloading and dependency tracking.
 *
 * @param scene Minimal scene projection covering content, background fill/overlay, and frame ID.
 * @returns Ordered array of asset IDs needed to render `scene`.
 */
export function sceneAssetIds(scene: {
  content: { kind: string; assetId?: string | null };
  background: { fill: { kind: string; assetId?: string }; overlay?: { id: string } | null };
  card: { frame: { id: string } };
}): string[] {
  const ids: string[] = [];
  if (scene.content.kind === "image" && scene.content.assetId) {
    ids.push(scene.content.assetId);
  }
  if (scene.background.fill.kind === "image" && scene.background.fill.assetId) {
    ids.push(scene.background.fill.assetId);
  }
  if (scene.background.overlay?.id) {
    ids.push(`overlay:${scene.background.overlay.id}`);
  }
  if (scene.card.frame.id.startsWith("hw:")) {
    const bare = scene.card.frame.id.slice(3);
    ids.push(`hw-body:${bare}`, `hw-mask:${bare}`);
  }
  return ids;
}
