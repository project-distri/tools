/**
 * @module capture/chunkSink
 *
 * Crash-safe sequential chunk durability layer and `MediaRecorder` timeslice-guard orchestrator.
 * Guarantees ordered serialized writes through a promise chain (`writeChain`), supports OPFS
 * `SyncAccessHandle` streaming via Web Worker with IndexedDB `RecordingSpool` fallback (`15 s`
 * pause-safe heartbeat), optional direct SSD `showSaveFilePicker()` mirroring, and automatic
 * `3 s` timeslice-to-manual `requestData()` fallback when browser drivers stall chunk events.
 */
import { createProjectId } from "../schema/project";
import {
  hasOpfsSupport,
  readMediaFromBrowserOpfs,
  releaseOpfsSource,
  retainOpfsSource,
} from "../storage/opfsSourceCache";
import {
  canUseRecordingSpool,
  RECORDING_SPOOL_HEARTBEAT_INTERVAL_MS,
  RecordingSpool,
} from "../storage/recordingSpool";
import type {
  StorageWorkerRequest,
  StorageWorkerResponse,
} from "../storage/storageWorker";
import {
  RECORDING_TIMESLICE_GUARD_MS,
  RECORDING_TIMESLICE_MS,
} from "./displayCapture";

/** Minimal writable stream interface matching Chromium `FileSystemWritableFileStream`. */
export interface DirectSaveWritable {
  write(data: Blob | Uint8Array | ArrayBuffer): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

/** Returns true when `window.showSaveFilePicker` is available for direct-to-disk writes. */
export function supportsSaveFilePicker(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === "function";
}

/** Prompts the user for a local file destination and opens its writable stream for live recording mirroring. */
export async function pickDirectSaveWritable(
  suggestedName: string,
  container: "webm" | "mp4"
): Promise<{ name: string; writable: DirectSaveWritable } | null> {
  if (!supportsSaveFilePicker()) return null;
  const picker = (window as unknown as {
    showSaveFilePicker: (opts: unknown) => Promise<{
      name: string;
      createWritable: () => Promise<DirectSaveWritable>;
    }>;
  }).showSaveFilePicker;

  const handle = await picker({
    suggestedName,
    types: [
      {
        description: container === "mp4" ? "MP4 Video" : "WebM Video",
        accept:
          container === "mp4"
            ? { "video/mp4": [".mp4"] }
            : { "video/webm": [".webm"] },
      },
    ],
  });
  const writable = await handle.createWritable();
  return { name: handle.name, writable };
}

/** Promisified sequential RPC client for `storage/storageWorker.ts`. */
export class OpfsWorkerClient {
  private worker: Worker;
  private nextId = 1;
  private terminated = false;
  private pending = new Map<
    number,
    { resolve: (res: StorageWorkerResponse) => void; reject: (err: Error) => void }
  >();

  constructor() {
    this.worker = new Worker(new URL("../storage/storageWorker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onmessage = (event: MessageEvent<StorageWorkerResponse>) => {
      const msg = event.data;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg);
      else entry.reject(new Error(msg.error));
    };
    const rejectAllPending = (failure: Error) => {
      for (const [, pending] of this.pending) {
        pending.reject(failure);
      }
      this.pending.clear();
    };
    this.worker.onerror = (err) => {
      rejectAllPending(new Error(err.message || "OPFS storage worker failed"));
    };
    this.worker.onmessageerror = () => {
      rejectAllPending(new Error("OPFS storage worker message deserialization failed"));
    };
  }

  private send(req: StorageWorkerRequest, transfer?: Transferable[]): Promise<StorageWorkerResponse> {
    if (this.terminated) {
      return Promise.reject(new Error("OPFS storage worker has been terminated."));
    }
    return new Promise((resolve, reject) => {
      this.pending.set(req.id, { resolve, reject });
      try {
        if (transfer && transfer.length > 0) {
          this.worker.postMessage(req, transfer);
        } else {
          this.worker.postMessage(req);
        }
      } catch (err) {
        this.pending.delete(req.id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async open(entryKey: string): Promise<void> {
    await this.send({ id: this.nextId++, type: "open", entryKey });
  }

  async append(entryKey: string, bytes: ArrayBuffer): Promise<void> {
    await this.send({ id: this.nextId++, type: "append", entryKey, bytes }, [bytes]);
  }

  async close(entryKey: string): Promise<void> {
    await this.send({ id: this.nextId++, type: "close", entryKey });
  }

  async remove(entryKey: string): Promise<void> {
    await this.send({ id: this.nextId++, type: "remove", entryKey });
  }

  terminate(): void {
    if (this.terminated) return;
    this.terminated = true;
    const err = new Error("OPFS storage worker terminated.");
    for (const [, entry] of this.pending) {
      entry.reject(err);
    }
    this.pending.clear();
    this.worker.terminate();
  }
}

/** Sequentially backed chunk receiver writing captured blobs to OPFS, IDB spool, or RAM. */
export interface TrackChunkSink {
  readonly entryKey: string;
  readonly mimeType: string;
  readonly storageBackend: "opfs" | "idb-spool" | "memory";
  appendChunk: (chunk: Blob) => Promise<void>;
  touchHeartbeat: () => Promise<void>;
  getTotalBytes: () => number;
  finalize: () => Promise<{
    blob: Blob;
    sizeBytes: number;
    storageKey: string;
    storageBackend: "opfs" | "idb-spool" | "memory";
  }>;
  abortCleanup: () => Promise<void>;
}

/** Abstract spool interface used by `createTrackChunkSink` when falling back to IndexedDB chunk persistence. */
export interface SpoolLike {
  readonly sessionId: string;
  appendChunk(chunk: Blob): Promise<void>;
  touch(): Promise<void>;
  flush(): Promise<void>;
  toBlob(): Promise<Blob | null>;
  dispose(): Promise<void>;
}

/**
 * Instantiates a crash-durable track chunk sink choosing OPFS (`SyncAccessHandle` worker) first,
 * IndexedDB chunk spooling second, or bounded in-memory buffering when browser storage is unavailable.
 */
export async function createTrackChunkSink(options: {
  entryKey?: string;
  mimeType: string;
  directWritable?: DirectSaveWritable | null;
  heartbeatIntervalMs?: number;
  opfsWorker?: OpfsWorkerClient | null;
  spoolFactory?: (mimeType: string, sessionId: string) => Promise<SpoolLike>;
}): Promise<TrackChunkSink> {
  const entryKey = options.entryKey ?? `${createProjectId("rec")}.webm`;
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ?? RECORDING_SPOOL_HEARTBEAT_INTERVAL_MS;

  let workerClient: OpfsWorkerClient | null = options.opfsWorker ?? null;
  let spool: SpoolLike | null = null;
  let storageBackend: "opfs" | "idb-spool" | "memory" = "memory";
  const memoryChunks: Blob[] = [];
  let totalBytes = 0;
  let writeChain = Promise.resolve();
  let finalized = false;
  let directWritableDisabled = false;
  let opfsRetained = false;
  let finalizePromise: Promise<{
    blob: Blob;
    sizeBytes: number;
    storageKey: string;
    storageBackend: "opfs" | "idb-spool" | "memory";
  }> | null = null;

  const canWorkerOpfs =
    !options.spoolFactory &&
    hasOpfsSupport() &&
    typeof Worker !== "undefined";

  if (workerClient) {
    await workerClient.open(entryKey);
    storageBackend = "opfs";
  } else if (canWorkerOpfs) {
    let candidate: OpfsWorkerClient | null = null;
    try {
      candidate = new OpfsWorkerClient();
      await candidate.open(entryKey);
      workerClient = candidate;
      storageBackend = "opfs";
    } catch {
      candidate?.terminate();
      workerClient = null;
    }
  }

  if (storageBackend === "opfs") {
    retainOpfsSource(entryKey);
    opfsRetained = true;
  }

  if (!workerClient) {
    if (options.spoolFactory) {
      spool = await options.spoolFactory(options.mimeType, entryKey);
      storageBackend = "idb-spool";
    } else if (canUseRecordingSpool()) {
      try {
        spool = await RecordingSpool.create({
          mimeType: options.mimeType,
          sessionId: entryKey,
        });
        storageBackend = "idb-spool";
      } catch {
        spool = null;
        storageBackend = "memory";
      }
    }
  }

  const enqueue = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = writeChain.then(fn, fn);
    writeChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };

  const releaseOpfsRetain = () => {
    if (!opfsRetained) return;
    opfsRetained = false;
    releaseOpfsSource(entryKey);
  };

  const touchHeartbeat = () =>
    enqueue(async () => {
      if (finalized) return;
      if (spool) {
        await spool.touch().catch(() => undefined);
      }
    });

  // Pause-safe liveness heartbeat prevents crash-recovery sweep from classifying an actively
  // paused long recording as an abandoned orphan.
  const heartbeatTimer = globalThis.setInterval(() => {
    void touchHeartbeat();
  }, heartbeatIntervalMs);

  const stopHeartbeat = () => {
    globalThis.clearInterval(heartbeatTimer);
  };

  return {
    entryKey,
    mimeType: options.mimeType,
    get storageBackend() {
      return storageBackend;
    },

    appendChunk(chunk: Blob) {
      if (chunk.size === 0 || finalized) return Promise.resolve();
      return enqueue(async () => {
        if (finalized) return;
        if (options.directWritable && !directWritableDisabled) {
          try {
            await options.directWritable.write(chunk);
          } catch {
            // Isolate optional SSD mirror failures so primary OPFS/IDB durability never aborts.
            directWritableDisabled = true;
            await options.directWritable.abort?.().catch(() => undefined);
          }
        }
        if (workerClient) {
          const buf = await chunk.arrayBuffer();
          await workerClient.append(entryKey, buf);
          totalBytes += chunk.size;
          return;
        }
        if (spool) {
          await spool.appendChunk(chunk);
          totalBytes += chunk.size;
          return;
        }
        memoryChunks.push(chunk);
        totalBytes += chunk.size;
      });
    },

    touchHeartbeat,

    getTotalBytes() {
      return totalBytes;
    },

    finalize() {
      if (finalizePromise) return finalizePromise;
      finalized = true;
      stopHeartbeat();
      finalizePromise = enqueue(async () => {
        if (options.directWritable && !directWritableDisabled) {
          await options.directWritable.close().catch(() => undefined);
        }

        if (workerClient) {
          try {
            await workerClient.close(entryKey);
          } finally {
            if (!options.opfsWorker) workerClient.terminate();
          }
          const file = await readMediaFromBrowserOpfs(entryKey);
          const blob = file ?? new Blob([], { type: options.mimeType });
          return {
            blob,
            sizeBytes: blob.size,
            storageKey: entryKey,
            storageBackend: "opfs" as const,
          };
        }

        if (spool) {
          await spool.flush();
          const blob = (await spool.toBlob()) ?? new Blob([], { type: options.mimeType });
          return {
            blob,
            sizeBytes: blob.size,
            storageKey: spool.sessionId,
            storageBackend: "idb-spool" as const,
          };
        }

        const blob = new Blob(memoryChunks, { type: options.mimeType });
        return {
          blob,
          sizeBytes: blob.size,
          storageKey: entryKey,
          storageBackend: "memory" as const,
        };
      });
      return finalizePromise;
    },

    async abortCleanup() {
      finalized = true;
      stopHeartbeat();
      await writeChain.catch(() => undefined);
      if (options.directWritable) {
        await options.directWritable.abort?.().catch(() => undefined);
      }
      if (workerClient) {
        try {
          await workerClient.remove(entryKey).catch(() => undefined);
        } finally {
          if (!options.opfsWorker) workerClient.terminate();
        }
      }
      releaseOpfsRetain();
      if (spool) {
        await spool.dispose().catch(() => undefined);
      }
      memoryChunks.length = 0;
    },
  };
}

/** Minimal `MediaRecorder` contract abstracted for deterministic chunk-sink testing. */
export interface RecorderLike {
  readonly state: RecordingState;
  ondataavailable: ((event: BlobEvent) => unknown) | null;
  onstop: ((event: Event) => unknown) | null;
  onerror: ((event: ErrorEvent) => unknown) | null;
  start(timeslice?: number): void;
  stop(): void;
  pause(): void;
  resume(): void;
  requestData(): void;
}

/** Lifecycle handle returned by `attachRecorderChunkPipeline` for start and buffered drain/stop. */
export interface AttachedRecorderPipeline {
  readonly start: () => void;
  readonly stopAndDrain: () => Promise<{ sizeBytes: number }>;
  readonly getMode: () => "timeslice" | "manual";
}

/**
 * Attaches chunk streaming + `3 s` timeslice guard onto any `MediaRecorder`-compatible instance.
 * If `timeslice` fails to emit a chunk within `guardMs`, switches smoothly to manual
 * `requestData()` polling at `timesliceMs`.
 */
export function attachRecorderChunkPipeline(options: {
  recorder: RecorderLike;
  sink: TrackChunkSink;
  timesliceMs?: number;
  guardMs?: number;
  onBytesWritten?: (bytes: number) => void;
  onUnexpectedError?: (error: Error) => void;
}): AttachedRecorderPipeline {
  const timesliceMs = options.timesliceMs ?? RECORDING_TIMESLICE_MS;
  const guardMs = options.guardMs ?? RECORDING_TIMESLICE_GUARD_MS;

  let mode: "timeslice" | "manual" = "timeslice";
  let lastChunkAt: number | null = null;
  let guardTimer: ReturnType<typeof setTimeout> | null = null;
  let manualInterval: ReturnType<typeof setInterval> | null = null;
  let pendingChunkPromise = Promise.resolve();
  let chunkError: Error | null = null;
  let stopping = false;

  let resolveStop!: () => void;
  let rejectStop!: (err: Error) => void;
  const stopPromise = new Promise<void>((res, rej) => {
    resolveStop = res;
    rejectStop = rej;
  });
  // Prevent unhandledrejection if MediaRecorder.onerror fires asynchronously before stopAndDrain().
  stopPromise.catch(() => undefined);

  const clearTimers = () => {
    if (guardTimer !== null) {
      globalThis.clearTimeout(guardTimer);
      guardTimer = null;
    }
    if (manualInterval !== null) {
      globalThis.clearInterval(manualInterval);
      manualInterval = null;
    }
  };

  const triggerManualRequestData = () => {
    try {
      if (options.recorder.state === "recording") {
        options.recorder.requestData();
      }
    } catch {
      // Ignore requestData errors during state transitions
    }
  };

  options.recorder.ondataavailable = (event) => {
    if (!event.data || event.data.size === 0) return;
    lastChunkAt = Date.now();
    if (mode === "timeslice" && guardTimer !== null) {
      globalThis.clearTimeout(guardTimer);
      guardTimer = null;
    }
    pendingChunkPromise = pendingChunkPromise
      .then(async () => {
        await options.sink.appendChunk(event.data);
        options.onBytesWritten?.(options.sink.getTotalBytes());
      })
      .catch((err) => {
        const error = err instanceof Error ? err : new Error(String(err));
        if (!chunkError) {
          chunkError = error;
          if (!stopping) {
            options.onUnexpectedError?.(error);
          }
        }
      });
  };

  options.recorder.onstop = () => {
    clearTimers();
    resolveStop();
  };

  options.recorder.onerror = () => {
    clearTimers();
    const err = new Error("MediaRecorder encountered an unexpected encoding error.");
    if (!stopping) {
      options.onUnexpectedError?.(err);
    }
    rejectStop(err);
  };

  return {
    start() {
      mode = "timeslice";
      lastChunkAt = null;
      options.recorder.start(timesliceMs);
      guardTimer = globalThis.setTimeout(() => {
        guardTimer = null;
        if (lastChunkAt !== null || stopping) return;
        mode = "manual";
        triggerManualRequestData();
        manualInterval = globalThis.setInterval(triggerManualRequestData, timesliceMs);
      }, guardMs);
    },

    async stopAndDrain() {
      stopping = true;
      clearTimers();
      if (options.recorder.state !== "inactive") {
        try {
          if (options.recorder.state === "recording") {
            options.recorder.requestData();
          }
          options.recorder.stop();
        } catch {
          resolveStop();
        }
      } else {
        resolveStop();
      }

      let recorderErr: Error | null = null;
      await stopPromise.catch((err) => {
        recorderErr = err instanceof Error ? err : new Error(String(err));
      });
      await pendingChunkPromise;
      if (recorderErr) throw recorderErr;
      if (chunkError) throw chunkError;
      return { sizeBytes: options.sink.getTotalBytes() };
    },

    getMode() {
      return mode;
    },
  };
}
