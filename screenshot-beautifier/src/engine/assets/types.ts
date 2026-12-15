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
