/**
 * Single-File Studio Project Serialization (`.studio.json`) + Brand Kits
 * Ported cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Packs active scene, optional App Store carousel set or Batch queue, optional Brand Kits,
 * and every user screenshot asset as base64 chunks so projects are 100% portable offline.
 */
import type { AppStoreSet } from "../appstore/set";
import { type Batch, batchAssetIdsFrom } from "./projectHelpers";
import { sceneAssetIds } from "../scene/patch";
import type { Scene, StylePatch } from "../scene/types";
import { createScene } from "../scene/defaults";
import { applyStylePatch } from "../scene/patch";

export const PROJECT_FORMAT = "distridash.studio.project";
export const PROJECT_FORMAT_VERSION = 2;
export const PROJECT_EXTENSION = "studio.json";
export const PROJECT_MIME = "application/json";

export interface BrandKit {
  id: string;
  name: string;
  patch: StylePatch;
  createdAt: string;
}

export interface ProjectAsset {
  name: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  data: string;
}

export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  formatVersion: number;
  app: { name: string; version: string };
  createdAt: string;
  scene: Scene;
  batch?: Batch;
  appStore?: AppStoreSet;
  brandKits?: BrandKit[];
  assets: Record<string, ProjectAsset>;
}

export interface ProjectAssetInput {
  id: string;
  name: string;
  blob: Blob;
  width: number;
  height: number;
}

export interface LoadedProject {
  scene: Scene;
  batch?: Batch;
  appStore?: AppStoreSet;
  brandKits?: BrandKit[];
  assets: { id: string; name: string; blob: Blob; mime: string; width: number; height: number }[];
  issues: string[];
}

export class ProjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectError";
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(out);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function createProjectFile(
  scene: Scene,
  assets: readonly ProjectAssetInput[],
  meta: {
    appVersion?: string;
    now?: Date;
    batch?: Batch;
    appStore?: AppStoreSet;
    brandKits?: BrandKit[];
  } = {},
): Promise<ProjectFile> {
  const needed = new Set(sceneAssetIds(scene, { includeBuiltin: false }));
  if (meta.batch) {
    for (const id of batchAssetIdsFrom(meta.batch)) {
      if (!id.startsWith("builtin:")) needed.add(id);
    }
  }
  if (meta.appStore) {
    for (const slide of meta.appStore.slides) {
      if (slide.assetId && !slide.assetId.startsWith("builtin:")) needed.add(slide.assetId);
    }
  }

  const embedded: Record<string, ProjectAsset> = {};
  for (const a of assets) {
    if (!needed.has(a.id)) continue;
    const buf = new Uint8Array(await a.blob.arrayBuffer());
    embedded[a.id] = {
      name: a.name || a.id,
      mime: a.blob.type || "image/png",
      width: a.width,
      height: a.height,
      bytes: buf.length,
      data: bytesToBase64(buf),
    };
  }

  return {
    format: PROJECT_FORMAT,
    formatVersion: PROJECT_FORMAT_VERSION,
    app: { name: "DistriDash Screenshot Studio", version: meta.appVersion ?? "2.0.0" },
    createdAt: (meta.now ?? new Date()).toISOString(),
    scene,
    ...(meta.batch ? { batch: meta.batch } : {}),
    ...(meta.appStore ? { appStore: meta.appStore } : {}),
    ...(meta.brandKits?.length ? { brandKits: meta.brandKits } : {}),
    assets: embedded,
  };
}

export function serializeProject(file: ProjectFile): string {
  return JSON.stringify(file);
}

export async function projectToBlob(file: ProjectFile): Promise<Blob> {
  return new Blob([serializeProject(file)], { type: PROJECT_MIME });
}

export async function parseProject(input: string | Blob): Promise<LoadedProject> {
  const text = typeof input === "string" ? input : await input.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectError("Invalid Studio project file (corrupt JSON).");
  }
  if (
    !raw ||
    typeof raw !== "object" ||
    (raw as { format?: unknown }).format !== PROJECT_FORMAT
  ) {
    throw new ProjectError("Unsupported file format (expected .studio.json).");
  }

  const doc = raw as Partial<ProjectFile>;
  const issues: string[] = [];
  const assets: LoadedProject["assets"] = [];

  for (const [id, entry] of Object.entries(doc.assets ?? {})) {
    if (!entry || typeof entry.data !== "string") {
      issues.push(`Asset ${id}: missing image data`);
      continue;
    }
    try {
      const bytes = base64ToBytes(entry.data);
      const mime = entry.mime || "image/png";
      assets.push({
        id,
        name: entry.name || `${id}.png`,
        blob: new Blob([bytes.slice()], { type: mime }),
        mime,
        width: Number(entry.width) || 0,
        height: Number(entry.height) || 0,
      });
    } catch {
      issues.push(`Asset ${id}: could not decode base64 payload`);
    }
  }

  // Merge parsed scene onto fresh defaults cleanly so older exports never lack required keys
  const baseScene = createScene();
  const parsedScene: Scene = doc.scene
    ? applyStylePatch(
        {
          ...baseScene,
          ...doc.scene,
          content: doc.scene.content ?? baseScene.content,
          annotations: Array.isArray(doc.scene.annotations) ? doc.scene.annotations : [],
          overlays: Array.isArray(doc.scene.overlays) ? doc.scene.overlays : [],
          meta: { ...baseScene.meta, ...(doc.scene.meta ?? {}) },
        },
        {},
      )
    : baseScene;

  return {
    scene: parsedScene,
    ...(doc.batch ? { batch: doc.batch } : {}),
    ...(doc.appStore ? { appStore: doc.appStore } : {}),
    ...(Array.isArray(doc.brandKits) ? { brandKits: doc.brandKits } : {}),
    assets,
    issues,
  };
}
