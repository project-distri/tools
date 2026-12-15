/**
 * Content-Addressed Engine Asset Resolver Interface
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Keeps rendering completely synchronous & deterministic in DOM and Web Workers.
 */
import type { ImageLike } from "../render/env";

export interface AssetImage {
  image: ImageLike;
  width: number;
  height: number;
}

export interface EnginePaletteSwatch {
  hex: string;
  weight: number;
}

export interface EnginePalette {
  dominant: string;
  vibrant: string;
  muted: string;
  dark: string;
  light: string;
  edge: string;
  achromatic: boolean;
  swatches: EnginePaletteSwatch[];
}

export interface AssetSource {
  id: string;
  width: number;
  height: number;
  images: AssetImage[];
  palette?: EnginePalette;
}

export interface AssetResolver {
  get(id: string): AssetSource | undefined;
}

export function pickImage(source: AssetSource, neededWidth: number): AssetImage | undefined {
  const sorted = [...source.images].sort((a, b) => a.width - b.width);
  return sorted.find((i) => i.width >= neededWidth - 0.5) ?? sorted[sorted.length - 1];
}

export class MapAssetResolver implements AssetResolver {
  private readonly map = new Map<string, AssetSource>();

  constructor(sources: Iterable<AssetSource> = []) {
    for (const s of sources) this.map.set(s.id, s);
  }

  set(source: AssetSource): void {
    this.map.set(source.id, source);
  }

  get(id: string): AssetSource | undefined {
    return this.map.get(id);
  }
}

export const EMPTY_ASSETS: AssetResolver = { get: () => undefined };

/** Collect external/builtin asset IDs referenced by a scene (used by thumbnail worker preloaders). */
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
