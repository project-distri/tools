/**
 * @module tests/storageSpoolAndOpfs
 * Unit tests covering OPFS reference-counted stream storage, crash-spool lifecycle,
 * and project deletion cleanup.
 */
import { describe, expect, it } from "vitest";
import { createEmptyProject } from "../schema/project";
import {
  clearAllOpfsRefsForTests,
  getActiveOpfsRefCount,
  releaseOpfsSource,
  streamBlobToOpfsDir,
  type OpfsDirectoryLike,
} from "../storage/opfsSourceCache";
import {
  MemoryProjectBackend,
  deleteSavedProjectAndCleanup,
  listSavedProjectSummaries,
  loadSavedProject,
  promoteSpoolToProject,
  saveProjectToStorage,
} from "../storage/projectPersistence";
import {
  MemoryRecordingSpoolBackend,
  ORPHAN_SPOOL_MAX_AGE_MS,
  RECORDING_SPOOL_LIVE_MIN_IDLE_MS,
  RecordingSpool,
  RecordingSpoolBackpressureError,
  moveRecordingSpoolToInMemoryBackup,
  recoverOrphanedRecordingSpools,
} from "../storage/recordingSpool";

function createFakeOpfsDir(): OpfsDirectoryLike & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();

  return {
    files,
    async getFileHandle(name: string) {
      return {
        async getFile() {
          const data = files.get(name) ?? new Uint8Array(0);
          return new File([data as unknown as BlobPart], name, { type: "video/mp4" });
        },
        async createWritable() {
          const chunks: Uint8Array[] = [];
          return {
            async write(data: Uint8Array | Blob | ArrayBuffer) {
              if (data instanceof Uint8Array) chunks.push(new Uint8Array(data));
              else if (data instanceof ArrayBuffer) chunks.push(new Uint8Array(data));
              else chunks.push(new Uint8Array(await data.arrayBuffer()));
            },
            async close() {
              const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
              const out = new Uint8Array(total);
              let offset = 0;
              for (const c of chunks) {
                out.set(c, offset);
                offset += c.byteLength;
              }
              files.set(name, out);
            },
            async abort() {
              chunks.length = 0;
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
  };
}

describe("Crash-safe RecordingSpool & OPFS 32 MiB chunk storage (Step 2)", () => {
  it("writes ordered chunks, recovers full blob, and triggers backpressure beyond budget", async () => {
    const backend = new MemoryRecordingSpoolBackend();
    const spool = await RecordingSpool.create(
      { mimeType: "video/webm", sessionId: "s1", maxPendingChunkBytes: 10 },
      backend
    );

    await spool.appendChunk(new Blob([new Uint8Array([1, 2, 3, 4])]));
    await spool.appendChunk(new Blob([new Uint8Array([5, 6])]));
    const blob = await spool.toBlob();
    expect(blob).not.toBeNull();
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6]));

    // Trigger queue budget exceeded -> backpressure error + in-memory backup salvage
    await expect(spool.appendChunk(new Blob([new Uint8Array(25)]))).rejects.toBeInstanceOf(
      RecordingSpoolBackpressureError
    );

    const salvaged: Blob[] = [];
    const ok = await moveRecordingSpoolToInMemoryBackup({
      spool,
      getRetainedChunks: () => [new Blob([new Uint8Array([9])])],
      replaceLocalRecording: (chunks) => salvaged.push(...chunks),
    });
    expect(ok).toBe(true);
    expect(salvaged.length).toBeGreaterThanOrEqual(1);
  });

  it("respects 180s heartbeat live grace window and prunes spools older than 14 days", async () => {
    const backend = new MemoryRecordingSpoolBackend();
    const now = 2_000_000_000;

    // 1) Active session updated 60s ago (< 180s grace) -> MUST NOT be recovered as orphaned
    await backend.createSession({
      sessionId: "live_tab",
      mimeType: "video/webm",
      totalBytes: 4,
      chunkCount: 1,
      createdAt: now - 100_000,
      updatedAt: now - 60_000,
    });
    await backend.appendChunk(
      (await backend.getSession("live_tab"))!,
      0,
      new Blob([new Uint8Array([1, 2, 3, 4])])
    );

    // 2) Crashed session stale for 5 minutes (> 180s) -> recovered cleanly
    await backend.createSession({
      sessionId: "crashed_take",
      mimeType: "video/webm",
      totalBytes: 3,
      chunkCount: 1,
      createdAt: now - 400_000,
      updatedAt: now - 300_000,
    });
    await backend.appendChunk(
      (await backend.getSession("crashed_take"))!,
      0,
      new Blob([new Uint8Array([7, 8, 9])])
    );

    // 3) Ancient session older than 14 days -> deleted automatically
    await backend.createSession({
      sessionId: "ancient_take",
      mimeType: "video/webm",
      totalBytes: 2,
      chunkCount: 1,
      createdAt: now - ORPHAN_SPOOL_MAX_AGE_MS - 100_000,
      updatedAt: now - ORPHAN_SPOOL_MAX_AGE_MS - 50_000,
    });
    await backend.appendChunk(
      (await backend.getSession("ancient_take"))!,
      0,
      new Blob([new Uint8Array([1, 1])])
    );

    const recovered = await recoverOrphanedRecordingSpools(backend, {
      minIdleMs: RECORDING_SPOOL_LIVE_MIN_IDLE_MS,
      now,
    });

    expect(recovered.map((r) => r.sessionId)).toEqual(["crashed_take"]);
    expect(await backend.getSession("live_tab")).not.toBeNull();
    expect(await backend.getSession("ancient_take")).toBeNull();
  });

  it("streams multi-chunk media blobs into OPFS with ref counting and progress", async () => {
    clearAllOpfsRefsForTests();
    const dir = createFakeOpfsDir();
    const payload = new Uint8Array(5000);
    for (let i = 0; i < payload.length; i++) payload[i] = i & 0xff;
    const blob = new Blob([payload], { type: "video/mp4" });

    const progressUpdates: number[] = [];
    const file = await streamBlobToOpfsDir(dir, "clip_big.mp4", blob, {
      chunkBytes: 1024,
      onProgress: (p) => progressUpdates.push(p.copiedBytes),
    });

    expect(file.size).toBe(5000);
    expect(progressUpdates[progressUpdates.length - 1]).toBe(5000);
    expect(progressUpdates.length).toBeGreaterThanOrEqual(4);
    expect(getActiveOpfsRefCount("clip_big.mp4")).toBe(1);
    releaseOpfsSource("clip_big.mp4");
    expect(getActiveOpfsRefCount("clip_big.mp4")).toBe(0);
  });

  it("saves, lists, promotes crashed spools, and deletes local projects via persistence backend", async () => {
    const backend = new MemoryProjectBackend();
    const p1 = createEmptyProject("First Demo");
    await saveProjectToStorage(p1, backend);

    const loaded = await loadSavedProject(p1.id, backend);
    expect(loaded?.title).toBe("First Demo");

    const promoted = await promoteSpoolToProject(
      {
        sessionId: "spool_abc",
        mimeType: "video/webm",
        totalBytes: 1024,
        chunkCount: 2,
        createdAt: 1000,
        updatedAt: 2000,
        blob: new Blob([new Uint8Array(1024)], { type: "video/webm" }),
      },
      backend
    );
    expect(promoted.assets[0]?.storageBackend).toBe("idb-spool");
    expect(promoted.timeline.clipRegions).toHaveLength(1);

    const list = await listSavedProjectSummaries(backend);
    expect(list).toHaveLength(2);

    await deleteSavedProjectAndCleanup(p1.id, backend);
    expect(await listSavedProjectSummaries(backend)).toHaveLength(1);
  });
});
