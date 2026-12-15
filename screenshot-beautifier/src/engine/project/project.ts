/**
 * Single-File Studio Project Serialization (`.studio.json`) & Brand Kits
 *
 * Role in DistriDash Screenshot Beautifier:
 * Packs and unpacks self-contained offline `.studio.json` project archives containing the
 * active {@link Scene}, optional {@link Batch} queue, optional {@link AppStoreSet} carousel,
 * optional {@link BrandKit} library, and every referenced user screenshot/avatar blob encoded
 * as base64 chunks.
 *
 * Architectural pipeline position:
 * Serialization boundary between the Zustand editor store / IndexedDB asset store and
 * local filesystem save/load workflows.
 *
 * Data flow & invariants:
 * - {@link PROJECT_FORMAT} (`"distridash.studio.project"`) and {@link PROJECT_EXTENSION}
 *   (`"studio.json"`) are stable file-format magic tokens validated by {@link parseProject}.
 * - {@link createProjectFile} collects only user-owned asset IDs (skipping `"builtin:"`
 *   wallpapers/mockups) across the scene, batch queue, and App Store slides.
 * - {@link bytesToBase64} encodes binary payloads in `0x8000`-byte slices so `String.fromCharCode`
 *   spread arguments never trigger call-stack overflow on multi-megabyte screenshots.
 * - {@link parseProject} merges loaded scenes onto fresh `createScene()` defaults via
 *   `applyStylePatch` so older project files seamlessly inherit newly introduced fields,
 *   while collecting non-fatal asset decode failures in `LoadedProject.issues`.
 *
 * Primary exports:
 * {@link PROJECT_FORMAT}, {@link PROJECT_FORMAT_VERSION}, {@link PROJECT_EXTENSION},
 * {@link PROJECT_MIME}, {@link BrandKit}, {@link ProjectAsset}, {@link ProjectFile},
 * {@link ProjectAssetInput}, {@link LoadedProject}, {@link ProjectError},
 * {@link bytesToBase64}, {@link base64ToBytes}, {@link createProjectFile},
 * {@link serializeProject}, {@link projectToBlob}, {@link parseProject}.
 */
import type { AppStoreSet } from "../appstore/set";
import { type Batch, batchAssetIdsFrom } from "./projectHelpers";
import { sceneAssetIds } from "../scene/patch";
import type { Scene, StylePatch } from "../scene/types";
import { createScene } from "../scene/defaults";
import { applyStylePatch } from "../scene/patch";

/** Magic format discriminator embedded at the root of every `.studio.json` document. */
export const PROJECT_FORMAT = "distridash.studio.project";

/** Current project envelope schema version. */
export const PROJECT_FORMAT_VERSION = 2;

/** Recommended file extension (without leading dot) for saved project downloads. */
export const PROJECT_EXTENSION = "studio.json";

/** MIME type used when packaging project JSON into a `Blob`. */
export const PROJECT_MIME = "application/json";

/**
 * Reusable saved style recipe exported/imported alongside a project or persisted in the UI.
 */
export interface BrandKit {
  /** Unique kit identifier. */
  id: string;
  /** User-assigned kit name shown in the Brand Kits library. */
  name: string;
  /** Non-destructive {@link StylePatch} applied when activating this kit. */
  patch: StylePatch;
  /** ISO-8601 creation timestamp string. */
  createdAt: string;
}

/**
 * Embedded binary asset record inside {@link ProjectFile.assets}.
 */
export interface ProjectAsset {
  /** Original asset filename. */
  name: string;
  /** Stored MIME type (e.g. `"image/png"`). */
  mime: string;
  /** Intrinsic image width in pixels. */
  width: number;
  /** Intrinsic image height in pixels. */
  height: number;
  /** Unencoded byte length of the raw asset payload. */
  bytes: number;
  /** Base64-encoded binary payload of the image/poster blob. */
  data: string;
}

/**
 * Top-level JSON structure of a serialized `.studio.json` project archive.
 */
export interface ProjectFile {
  /** Format magic token matching {@link PROJECT_FORMAT}. */
  format: typeof PROJECT_FORMAT;
  /** Envelope schema version matching {@link PROJECT_FORMAT_VERSION}. */
  formatVersion: number;
  /** Originating application metadata block. */
  app: { name: string; version: string };
  /** ISO-8601 timestamp when the project file was created. */
  createdAt: string;
  /** Active {@link Scene} configuration. */
  scene: Scene;
  /** Optional serialized Batch mode queue. */
  batch?: Batch;
  /** Optional serialized App Store carousel project. */
  appStore?: AppStoreSet;
  /** Optional saved {@link BrandKit} presets bundled with the project. */
  brandKits?: BrandKit[];
  /** Map of referenced non-builtin asset IDs to embedded {@link ProjectAsset} records. */
  assets: Record<string, ProjectAsset>;
}

/**
 * Raw asset input descriptor accepted by {@link createProjectFile}.
 */
export interface ProjectAssetInput {
  /** Content-addressed asset ID referenced by the scene/batch/carousel. */
  id: string;
  /** Display filename for the asset. */
  name: string;
  /** Binary image blob to serialize into base64. */
  blob: Blob;
  /** Intrinsic image width in pixels. */
  width: number;
  /** Intrinsic image height in pixels. */
  height: number;
}

/**
 * Unpacked result returned by {@link parseProject} ready for hydration into app state.
 */
export interface LoadedProject {
  /** Normalized {@link Scene} merged onto current defaults. */
  scene: Scene;
  /** Restored Batch queue if present in the archive. */
  batch?: Batch;
  /** Restored App Store carousel if present in the archive. */
  appStore?: AppStoreSet;
  /** Restored Brand Kits array if present in the archive. */
  brandKits?: BrandKit[];
  /** Decoded asset blobs and metadata ready to register in the asset store. */
  assets: { id: string; name: string; blob: Blob; mime: string; width: number; height: number }[];
  /** Non-fatal per-asset warnings encountered while decoding embedded assets. */
  issues: string[];
}

/**
 * Domain error thrown when parsing a malformed or unrecognized `.studio.json` project file.
 */
export class ProjectError extends Error {
  /**
   * Construct a {@link ProjectError} with a user-facing diagnostic message.
   *
   * @param message Human-readable reason explaining why loading failed.
   */
  constructor(message: string) {
    super(message);
    this.name = "ProjectError";
  }
}

/**
 * Encode raw binary bytes into a standard base64 string without overflowing the JS
 * argument stack on large buffers.
 *
 * @param bytes Source binary byte array.
 * @returns Base64-encoded ASCII string.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  // Chunk at 32 KiB so `String.fromCharCode(...slice)` stays safely below engine max-argument limits.
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(out);
}

/**
 * Decode a standard base64 ASCII string back into a `Uint8Array`.
 *
 * @param b64 Base64-encoded payload string.
 * @returns Decoded binary byte view.
 */
export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Assemble a portable {@link ProjectFile} containing the active scene, optional batch/carousel/kits,
 * and base64-encoded payloads for every referenced non-builtin asset.
 *
 * @param scene Active editor {@link Scene}.
 * @param assets Candidate loaded user assets available for embedding.
 * @param meta Optional version override, timestamp, batch queue, App Store set, and Brand Kits.
 * @returns Complete {@link ProjectFile} ready for JSON serialization.
 */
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
  // Collect only assets actually referenced across active modes to keep project files compact.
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
    app: { name: "DistriDash Screenshot Beautifier", version: meta.appVersion ?? "2.0.0" },
    createdAt: (meta.now ?? new Date()).toISOString(),
    scene,
    ...(meta.batch ? { batch: meta.batch } : {}),
    ...(meta.appStore ? { appStore: meta.appStore } : {}),
    ...(meta.brandKits?.length ? { brandKits: meta.brandKits } : {}),
    assets: embedded,
  };
}

/**
 * Serialize a {@link ProjectFile} object into a JSON string.
 *
 * @param file Assembled project envelope.
 * @returns Compact JSON representation.
 */
export function serializeProject(file: ProjectFile): string {
  return JSON.stringify(file);
}

/**
 * Package a {@link ProjectFile} into a downloadable JSON `Blob`.
 *
 * @param file Assembled project envelope.
 * @returns `Blob` typed as {@link PROJECT_MIME}.
 */
export async function projectToBlob(file: ProjectFile): Promise<Blob> {
  return new Blob([serializeProject(file)], { type: PROJECT_MIME });
}

/**
 * Parse, validate, and decode a `.studio.json` project from a JSON string or uploaded `Blob`.
 * Normalizes missing scene fields against fresh defaults and isolates corrupt asset payloads
 * into `issues` rather than failing the whole import.
 *
 * @param input Raw JSON string or `File`/`Blob` selected by the user.
 * @returns Unpacked {@link LoadedProject} with hydrated scene, decoded assets, and issue log.
 * @throws {ProjectError} When JSON parsing fails or the `format` magic field does not match {@link PROJECT_FORMAT}.
 */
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
        // Copy into a fresh ArrayBuffer-backed view (`bytes.slice()`) for strict TS BlobPart compatibility.
        blob: new Blob([bytes.slice()], { type: mime }),
        mime,
        width: Number(entry.width) || 0,
        height: Number(entry.height) || 0,
      });
    } catch {
      issues.push(`Asset ${id}: could not decode base64 payload`);
    }
  }

  // Merge parsed scene onto fresh defaults cleanly so older exports never lack required keys.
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
