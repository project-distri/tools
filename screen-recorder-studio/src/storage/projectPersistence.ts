/**
 * @module storage/projectPersistence
 *
 * IndexedDB metadata repository for local `StudioProject` workspaces, orphaned crash recovery
 * orchestration, and zero-copy File/OPFS import helpers.
 */
import {
  createEmptyProject,
  createProjectId,
  parseAndNormalizeProject,
  type StudioMediaAsset,
  type StudioProject,
} from "../schema/project";
import {
  copyMediaToBrowserOpfs,
  deleteMediaFromBrowserOpfs,
  hasOpfsSupport,
  pruneUnusedOpfsEntries,
  readMediaFromBrowserOpfs,
  releaseOpfsSource,
} from "./opfsSourceCache";
import {
  canUseRecordingSpool,
  deleteRecoveredRecordingSpool,
  listOrphanedRecordingSpoolMetadata,
  RECORDING_SPOOL_LIVE_MIN_IDLE_MS,
  recoverOrphanedRecordingSpools,
  recoverRecordingSpoolSession,
  type RecoveredRecordingSpool,
} from "./recordingSpool";

const DB_NAME = "distridash-studio-projects";
const DB_VERSION = 1;
const STORE_PROJECTS = "projects";
const LAST_ACTIVE_PROJECT_KEY = "distri-studio-active-project-id";

/** Lightweight summary card metadata displayed in Local Projects without hydrating full timelines. */
export interface ProjectSummary {
  id: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  assetCount: number;
  clipCount: number;
  totalDurationMs: number;
  totalSizeBytes: number;
}

/** Storage adapter contract implemented by IndexedDB (`IndexedDbProjectBackend`) and test stubs. */
export interface ProjectPersistenceBackend {
  putProject(project: StudioProject): Promise<void>;
  getProject(id: string): Promise<StudioProject | null>;
  listProjects(): Promise<StudioProject[]>;
  deleteProject(id: string): Promise<void>;
}

const requestToPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB error"));
  });

const txToPromise = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
    tx.onerror = () => reject(tx.error ?? new Error("Transaction error"));
  });

/** IndexedDB implementation storing normalized `StudioProject` records with auto-reset on close/block. */
export class IndexedDbProjectBackend implements ProjectPersistenceBackend {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
          reject(new Error("IndexedDB unavailable"));
          return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
            db.createObjectStore(STORE_PROJECTS, { keyPath: "id" });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onclose = () => {
            this.dbPromise = null;
          };
          db.onversionchange = () => {
            this.dbPromise = null;
            db.close();
          };
          resolve(db);
        };
        req.onblocked = () => reject(new Error("Projects IndexedDB upgrade blocked by another tab"));
        req.onerror = () => reject(req.error ?? new Error("Failed opening projects DB"));
      }).catch((err) => {
        // Clear rejected open promise so subsequent IndexedDB operations can retry cleanly.
        this.dbPromise = null;
        throw err;
      });
    }
    return this.dbPromise;
  }

  async putProject(project: StudioProject): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    tx.objectStore(STORE_PROJECTS).put(project);
    await txToPromise(tx);
  }

  async getProject(id: string): Promise<StudioProject | null> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const row = await requestToPromise(tx.objectStore(STORE_PROJECTS).get(id));
    await txToPromise(tx);
    if (!row) return null;
    try {
      return parseAndNormalizeProject(row);
    } catch {
      return null;
    }
  }

  async listProjects(): Promise<StudioProject[]> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const rows = await requestToPromise(tx.objectStore(STORE_PROJECTS).getAll());
    await txToPromise(tx);
    const out: StudioProject[] = [];
    for (const row of rows) {
      try {
        out.push(parseAndNormalizeProject(row));
      } catch {
        // Ignore invalid legacy row
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async deleteProject(id: string): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    tx.objectStore(STORE_PROJECTS).delete(id);
    await txToPromise(tx);
  }
}

/** In-memory project backend used for Node unit tests and private contexts without IDB. */
export class MemoryProjectBackend implements ProjectPersistenceBackend {
  private map = new Map<string, StudioProject>();

  async putProject(project: StudioProject): Promise<void> {
    this.map.set(project.id, parseAndNormalizeProject(project));
  }

  async getProject(id: string): Promise<StudioProject | null> {
    const row = this.map.get(id);
    return row ? parseAndNormalizeProject(row) : null;
  }

  async listProjects(): Promise<StudioProject[]> {
    return [...this.map.values()]
      .map((p) => parseAndNormalizeProject(p))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async deleteProject(id: string): Promise<void> {
    this.map.delete(id);
  }
}

/** Computes duration, asset count, and total byte size summary for a `StudioProject`. */
export function summarizeProject(project: StudioProject): ProjectSummary {
  const totalDurationMs = project.timeline.clipRegions.reduce(
    (max, clip) => Math.max(max, clip.endMs),
    0
  );
  const totalSizeBytes = project.assets.reduce((sum, asset) => sum + asset.sizeBytes, 0);
  return {
    id: project.id,
    title: project.title,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    assetCount: project.assets.length,
    clipCount: project.timeline.clipRegions.length,
    totalDurationMs,
    totalSizeBytes,
  };
}

const defaultBackend = new IndexedDbProjectBackend();

/** Persists last-active project ID in `localStorage` so Studio restores it across reloads. */
export function setActiveProjectIdCookie(id: string): void {
  try {
    localStorage.setItem(LAST_ACTIVE_PROJECT_KEY, id);
  } catch {
    // Ignore storage block
  }
}

/** Reads the last-active project ID stored in `localStorage`, or `null` when unset. */
export function getActiveProjectIdCookie(): string | null {
  try {
    return localStorage.getItem(LAST_ACTIVE_PROJECT_KEY);
  } catch {
    return null;
  }
}

/** Clears the stored active project pointer when deleting the final remaining project. */
export function clearActiveProjectIdCookie(): void {
  try {
    localStorage.removeItem(LAST_ACTIVE_PROJECT_KEY);
  } catch {
    // Ignore storage block
  }
}

/** Normalizes, writes, and marks a `StudioProject` as active in persistence storage. */
export async function saveProjectToStorage(
  project: StudioProject,
  backend: ProjectPersistenceBackend = defaultBackend
): Promise<StudioProject> {
  const normalized = parseAndNormalizeProject(project);
  await backend.putProject(normalized);
  setActiveProjectIdCookie(normalized.id);
  return normalized;
}

/** Lists all saved local projects ordered newest-first as compact summary records. */
export async function listSavedProjectSummaries(
  backend: ProjectPersistenceBackend = defaultBackend
): Promise<ProjectSummary[]> {
  if (typeof indexedDB === "undefined" && backend === defaultBackend) return [];
  const projects = await backend.listProjects();
  return projects.map(summarizeProject);
}

/** Loads and normalizes a single saved project by ID, refreshing the active-project pointer. */
export async function loadSavedProject(
  id: string,
  backend: ProjectPersistenceBackend = defaultBackend
): Promise<StudioProject | null> {
  const project = await backend.getProject(id);
  if (project) setActiveProjectIdCookie(project.id);
  return project;
}

/** Deletes a saved project and safely frees OPFS/memory/spool blobs no longer referenced by other projects. */
export async function deleteSavedProjectAndCleanup(
  id: string,
  backend: ProjectPersistenceBackend = defaultBackend
): Promise<void> {
  const existing = await backend.getProject(id);
  await backend.deleteProject(id);
  const remaining = await backend.listProjects();
  if (getActiveProjectIdCookie() === id) {
    if (remaining.length > 0) {
      setActiveProjectIdCookie(remaining[0]!.id);
    } else {
      clearActiveProjectIdCookie();
    }
  }
  if (existing) {
    const stillUsedKeys = new Set<string>();
    for (const p of remaining) {
      for (const a of p.assets) {
        stillUsedKeys.add(a.storageKey);
      }
    }
    for (const asset of existing.assets) {
      if (stillUsedKeys.has(asset.storageKey)) continue;
      if (asset.storageBackend === "opfs") {
        releaseOpfsSource(asset.storageKey);
        await deleteMediaFromBrowserOpfs(asset.storageKey);
      } else if (asset.storageBackend === "idb-spool" && canUseRecordingSpool()) {
        await deleteRecoveredRecordingSpool(asset.storageKey).catch(() => undefined);
      } else if (asset.storageBackend === "memory") {
        memoryBlobCache.delete(asset.storageKey);
      }
    }
    await pruneUnusedOpfsEntries(stillUsedKeys);
  }
}

/** Registers a fallback in-memory recording/import Blob so `resolveProjectMediaBlob` resolves it. */
export function registerMemoryMediaBlob(storageKey: string, blob: Blob): void {
  memoryBlobCache.set(storageKey, blob);
}

/**
 * Resolves a stored media asset back into a `File` or `Blob` suitable for WebCodecs / `<video>`.
 */
export async function resolveProjectMediaBlob(asset: StudioMediaAsset): Promise<Blob | null> {
  if (asset.storageBackend === "opfs") {
    return readMediaFromBrowserOpfs(asset.storageKey);
  }
  if (asset.storageBackend === "idb-spool" && canUseRecordingSpool()) {
    const recovered = await recoverRecordingSpoolSession(asset.storageKey);
    return recovered?.blob ?? null;
  }
  if (asset.storageBackend === "memory") {
    return memoryBlobCache.get(asset.storageKey) ?? null;
  }
  return null;
}

const memoryBlobCache = new Map<string, Blob>();

/**
 * Stores generated voiceover WAVs or imported companion audio beds in OPFS when
 * available, falling back seamlessly to an in-memory map if OPFS is unavailable.
 */
export async function storeAuxiliaryMediaBlob(
  storageKey: string,
  blob: Blob
): Promise<StudioMediaAsset["storageBackend"]> {
  if (hasOpfsSupport()) {
    try {
      await copyMediaToBrowserOpfs(storageKey, blob);
      return "opfs";
    } catch {
      // Fall through cleanly to memory cache if OPFS quota/write is rejected.
    }
  }
  memoryBlobCache.set(storageKey, blob);
  return "memory";
}

/**
 * Probes HTML5 `<video>` metadata safely in browser contexts, including Chromium's
 * unindexed MediaRecorder WebM `duration === Infinity` streams via bounded EOF seek.
 */
export async function probeVideoFileMetadata(
  blob: Blob,
  options?: { fallbackDurationMs?: number }
): Promise<{ durationMs: number; width: number; height: number }> {
  const fallbackMs =
    options?.fallbackDurationMs && Number.isFinite(options.fallbackDurationMs) && options.fallbackDurationMs > 0
      ? Math.round(options.fallbackDurationMs)
      : 10_000;
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return { durationMs: fallbackMs, width: 1920, height: 1080 };
  }
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    const objectUrl = URL.createObjectURL(blob);
    let settled = false;
    let timer = 0;

    const finish = (meta: { durationMs: number; width: number; height: number }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.ondurationchange = null;
      video.ontimeupdate = null;
      video.onseeked = null;
      video.onerror = null;
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute("src");
      video.load();
      resolve(meta);
    };

    const readDims = () => ({
      width: video.videoWidth || 1920,
      height: video.videoHeight || 1080,
    });

    timer = window.setTimeout(() => finish({ durationMs: fallbackMs, ...readDims() }), 3000);

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        finish({
          durationMs: Math.round(video.duration * 1000),
          ...readDims(),
        });
        return;
      }
      // Chromium MediaRecorder WebM streams often report `Infinity` until sought past EOF.
      const resolveAfterEofSeek = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          const durationMs = Math.round(video.duration * 1000);
          try {
            video.currentTime = 0;
          } catch {
            // Ignore rewind errors on stripped headers
          }
          finish({ durationMs, ...readDims() });
        }
      };
      video.ondurationchange = resolveAfterEofSeek;
      video.ontimeupdate = resolveAfterEofSeek;
      video.onseeked = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          resolveAfterEofSeek();
        } else {
          finish({ durationMs: fallbackMs, ...readDims() });
        }
      };
      try {
        video.currentTime = 1e6;
      } catch {
        finish({ durationMs: fallbackMs, ...readDims() });
      }
    };
    video.onerror = () => {
      finish({ durationMs: fallbackMs, width: 1920, height: 1080 });
    };
    video.src = objectUrl;
  });
}

/**
 * Streams a dropped or picked local video file into OPFS (`32 MiB` windows) so multi-GB files
 * become durable local projects without retaining large buffers in JS memory.
 */
export async function importExternalVideoFileToOpfsAsset(
  file: File,
  onProgress?: (copied: number, total: number) => void
): Promise<{ asset: StudioMediaAsset; durationMs: number }> {
  const entryKey = `${createProjectId("media")}-${file.name.replace(/[^a-z0-9._-]+/gi, "_")}`;
  let storageBackend: StudioMediaAsset["storageBackend"] = "memory";

  if (hasOpfsSupport()) {
    try {
      await copyMediaToBrowserOpfs(entryKey, file, {
        onProgress: (p) => onProgress?.(p.copiedBytes, p.totalBytes),
      });
      storageBackend = "opfs";
    } catch {
      storageBackend = "memory";
    }
  }
  if (storageBackend === "memory") {
    registerMemoryMediaBlob(entryKey, file);
  }

  const meta = await probeVideoFileMetadata(file);
  const asset: StudioMediaAsset = {
    id: createProjectId("asset"),
    name: file.name,
    kind: "mixed",
    mimeType: file.type || "video/mp4",
    storageBackend,
    storageKey: entryKey,
    sizeBytes: file.size,
    durationMs: meta.durationMs,
    width: meta.width,
    height: meta.height,
    fps: 30,
    createdAt: Date.now(),
  };
  return { asset, durationMs: meta.durationMs };
}

/** Converts an orphaned IndexedDB crash spool into an editable `StudioProject`. */
export async function promoteSpoolToProject(
  spool: RecoveredRecordingSpool,
  backend: ProjectPersistenceBackend = defaultBackend
): Promise<StudioProject> {
  const project = createEmptyProject(
    `Recovered Recording (${new Date(spool.createdAt).toLocaleTimeString()})`
  );
  const meta = await probeVideoFileMetadata(spool.blob);
  const mime = spool.mimeType || "video/webm";
  const ext = mime.toLowerCase().includes("mp4") ? "mp4" : "webm";
  const asset: StudioMediaAsset = {
    id: createProjectId("asset"),
    name: `recovered-${spool.sessionId.slice(0, 8)}.${ext}`,
    kind: "screen",
    mimeType: mime,
    storageBackend: "idb-spool",
    storageKey: spool.sessionId,
    sizeBytes: spool.totalBytes || spool.blob.size,
    durationMs: meta.durationMs,
    width: meta.width,
    height: meta.height,
    fps: 30,
    createdAt: spool.createdAt,
  };
  project.assets.push(asset);
  project.timeline.clipRegions.push({
    id: createProjectId("clip"),
    assetId: asset.id,
    startMs: 0,
    endMs: Math.max(500, meta.durationMs),
    sourceStartMs: 0,
    sourceEndMs: Math.max(500, meta.durationMs),
    sourceMinMs: 0,
    sourceMaxMs: Math.max(500, meta.durationMs),
    speed: 1,
    muted: false,
    gain: 1,
    showSourceAudio: true,
  });
  return saveProjectToStorage(project, backend);
}

/** Lightweight metadata-only count of orphaned crash spools for boot notifications without hydrating chunk Blobs into RAM. */
export async function countOrphanedCrashSpools(): Promise<number> {
  if (!canUseRecordingSpool()) return 0;
  try {
    const orphans = await listOrphanedRecordingSpoolMetadata(undefined, {
      minIdleMs: RECORDING_SPOOL_LIVE_MIN_IDLE_MS,
    });
    return orphans.length;
  } catch {
    return 0;
  }
}

/** Recovers full `Blob` payloads for abandoned crash spools in Local Projects (`>= 3 min` idle). */
export async function scanOrphanedCrashSpools(): Promise<RecoveredRecordingSpool[]> {
  if (!canUseRecordingSpool()) return [];
  try {
    return await recoverOrphanedRecordingSpools(undefined, {
      minIdleMs: RECORDING_SPOOL_LIVE_MIN_IDLE_MS,
    });
  } catch {
    return [];
  }
}
