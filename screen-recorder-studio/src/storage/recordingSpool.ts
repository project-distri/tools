/**
 * @module storage/recordingSpool
 *
 * Crash-durable IndexedDB recording chunk spool with strict backpressure and tab-throttling-safe
 * liveness heartbeats.
 *
 * Key Invariants:
 * - Heartbeat (`15 s`) refreshes `updatedAt` even when recording is paused and no chunks arrive.
 * - Live threshold (`180_000 ms` = 3 min = 3x Chrome background-tab throttle limit) ensures
 *   orphan recovery sweeps never delete an active background tab's crash backup.
 * - `32 MiB` pending write queue cap (`RecordingSpoolBackpressureError`) triggers clean spill
 *   to RAM backup (`MEMORY_BACKUP_MAX_BYTES = 256 MiB`) instead of exhausting browser memory.
 */

export interface RecordingSpoolSessionRecord {
  sessionId: string;
  mimeType: string;
  totalBytes: number;
  chunkCount: number;
  createdAt: number;
  updatedAt: number;
}

interface RecordingSpoolChunk {
  sessionId: string;
  index: number;
  blob: Blob;
}

/** Persistence adapter interface implemented by IndexedDB and in-memory recording spools. */
export interface RecordingSpoolBackend {
  initialize(): Promise<void>;
  createSession(session: RecordingSpoolSessionRecord): Promise<void>;
  appendChunk(
    session: RecordingSpoolSessionRecord,
    index: number,
    chunk: Blob
  ): Promise<void>;
  readChunks(sessionId: string): Promise<Blob[]>;
  listSessions(): Promise<RecordingSpoolSessionRecord[]>;
  deleteSession(sessionId: string): Promise<void>;
  getSession?(sessionId: string): Promise<RecordingSpoolSessionRecord | null>;
}

/** Recovered crash-spool session metadata paired with its reassembled media `Blob`. */
export type RecoveredRecordingSpool = RecordingSpoolSessionRecord & {
  blob: Blob;
};

const DATABASE_NAME = "distridash-recording-spool";
const DATABASE_VERSION = 1;
const SESSIONS_STORE = "sessions";
const CHUNKS_STORE = "chunks";

export const DEFAULT_MAX_PENDING_CHUNK_BYTES = 32 * 1024 * 1024;
export const MEMORY_BACKUP_MAX_BYTES = 256 * 1024 * 1024;
export const RECORDING_SPOOL_LIVE_MIN_IDLE_MS = 3 * 60 * 1000;
export const RECORDING_SPOOL_HEARTBEAT_INTERVAL_MS = 15 * 1000;
export const ORPHAN_SPOOL_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const normalizeError = (error: unknown) =>
  error instanceof Error ? error : new Error(String(error));

const requestToPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(normalizeError(request.error));
  });

const transactionToPromise = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(normalizeError(transaction.error));
    transaction.onerror = () => reject(normalizeError(transaction.error));
  });

const createSessionId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `recording-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

/** Error thrown when queued spool chunks exceed the `32 MiB` backpressure limit before flushing. */
export class RecordingSpoolBackpressureError extends Error {
  constructor() {
    super("Recording spool write queue exceeded pending byte budget");
    this.name = "RecordingSpoolBackpressureError";
  }
}

/** IndexedDB chunk spool backend storing sequential media blobs and session heartbeats. */
export class IndexedDbRecordingSpoolBackend implements RecordingSpoolBackend {
  private databasePromise: Promise<IDBDatabase> | null = null;

  async initialize(): Promise<void> {
    await this.openDatabase();
  }

  async createSession(session: RecordingSpoolSessionRecord): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction(SESSIONS_STORE, "readwrite");
    transaction.objectStore(SESSIONS_STORE).put(session);
    await transactionToPromise(transaction);
  }

  async appendChunk(
    session: RecordingSpoolSessionRecord,
    index: number,
    chunk: Blob
  ): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction([SESSIONS_STORE, CHUNKS_STORE], "readwrite");
    transaction.objectStore(SESSIONS_STORE).put(session);
    transaction.objectStore(CHUNKS_STORE).put({
      sessionId: session.sessionId,
      index,
      blob: chunk,
    } satisfies RecordingSpoolChunk);
    await transactionToPromise(transaction);
  }

  async readChunks(sessionId: string): Promise<Blob[]> {
    const database = await this.openDatabase();
    const transaction = database.transaction(CHUNKS_STORE, "readonly");
    const index = transaction.objectStore(CHUNKS_STORE).index("by-session");
    const records = await requestToPromise(index.getAll(IDBKeyRange.only(sessionId)));
    await transactionToPromise(transaction);
    return (records as RecordingSpoolChunk[])
      .sort((a, b) => a.index - b.index)
      .map((record) => record.blob);
  }

  async listSessions(): Promise<RecordingSpoolSessionRecord[]> {
    const database = await this.openDatabase();
    const transaction = database.transaction(SESSIONS_STORE, "readonly");
    const records = await requestToPromise(transaction.objectStore(SESSIONS_STORE).getAll());
    await transactionToPromise(transaction);
    return records as RecordingSpoolSessionRecord[];
  }

  async getSession(sessionId: string): Promise<RecordingSpoolSessionRecord | null> {
    const database = await this.openDatabase();
    const transaction = database.transaction(SESSIONS_STORE, "readonly");
    const record = await requestToPromise(
      transaction.objectStore(SESSIONS_STORE).get(sessionId)
    );
    await transactionToPromise(transaction);
    return (record as RecordingSpoolSessionRecord | undefined) ?? null;
  }

  async deleteSession(sessionId: string): Promise<void> {
    const database = await this.openDatabase();
    const transaction = database.transaction([SESSIONS_STORE, CHUNKS_STORE], "readwrite");
    transaction.objectStore(SESSIONS_STORE).delete(sessionId);
    const chunksStore = transaction.objectStore(CHUNKS_STORE);
    const keys = await requestToPromise(
      chunksStore.index("by-session").getAllKeys(IDBKeyRange.only(sessionId))
    );
    keys.forEach((key) => {
      chunksStore.delete(key);
    });
    await transactionToPromise(transaction);
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (!this.databasePromise) {
      this.databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
          reject(new Error("IndexedDB is not available"));
          return;
        }

        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(SESSIONS_STORE)) {
            database.createObjectStore(SESSIONS_STORE, { keyPath: "sessionId" });
          }
          if (!database.objectStoreNames.contains(CHUNKS_STORE)) {
            const chunksStore = database.createObjectStore(CHUNKS_STORE, {
              keyPath: ["sessionId", "index"],
            });
            chunksStore.createIndex("by-session", "sessionId", { unique: false });
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onclose = () => {
            this.databasePromise = null;
          };
          db.onversionchange = () => {
            this.databasePromise = null;
            db.close();
          };
          resolve(db);
        };
        request.onblocked = () =>
          reject(new Error("Recording spool IndexedDB upgrade blocked by another tab"));
        request.onerror = () => reject(normalizeError(request.error));
      }).catch((err) => {
        // Clear rejected open promise so transient IDB locks or closures can recover cleanly.
        this.databasePromise = null;
        throw err;
      });
    }
    return this.databasePromise;
  }
}

/** Deterministic in-memory spool backend for unit tests & non-IDB sandboxes. */
export class MemoryRecordingSpoolBackend implements RecordingSpoolBackend {
  private sessions = new Map<string, RecordingSpoolSessionRecord>();
  private chunks = new Map<string, Map<number, Blob>>();

  async initialize(): Promise<void> {}

  async createSession(session: RecordingSpoolSessionRecord): Promise<void> {
    this.sessions.set(session.sessionId, { ...session });
    if (!this.chunks.has(session.sessionId)) {
      this.chunks.set(session.sessionId, new Map());
    }
  }

  async appendChunk(
    session: RecordingSpoolSessionRecord,
    index: number,
    chunk: Blob
  ): Promise<void> {
    this.sessions.set(session.sessionId, { ...session });
    let bucket = this.chunks.get(session.sessionId);
    if (!bucket) {
      bucket = new Map();
      this.chunks.set(session.sessionId, bucket);
    }
    bucket.set(index, chunk);
  }

  async readChunks(sessionId: string): Promise<Blob[]> {
    const bucket = this.chunks.get(sessionId);
    if (!bucket) return [];
    return [...bucket.entries()].sort((a, b) => a[0] - b[0]).map(([, blob]) => blob);
  }

  async listSessions(): Promise<RecordingSpoolSessionRecord[]> {
    return [...this.sessions.values()].map((s) => ({ ...s }));
  }

  async getSession(sessionId: string): Promise<RecordingSpoolSessionRecord | null> {
    const hit = this.sessions.get(sessionId);
    return hit ? { ...hit } : null;
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId);
    this.chunks.delete(sessionId);
  }
}

/** Crash-resilient bounded chunk spool writing live capture data into persistent storage. */
export class RecordingSpool {
  private session: RecordingSpoolSessionRecord;
  private nextChunkIndex = 0;
  private pendingWrite = Promise.resolve();
  private pendingChunks: Blob[] = [];
  private pendingChunkBytes = 0;
  private writeError: Error | null = null;
  private disposed = false;

  private constructor(
    private readonly backend: RecordingSpoolBackend,
    session: RecordingSpoolSessionRecord,
    private readonly maxPendingChunkBytes: number
  ) {
    this.session = session;
  }

  static async create(
    options: {
      mimeType: string;
      sessionId?: string;
      maxPendingChunkBytes?: number;
      createdAt?: number;
    },
    backend: RecordingSpoolBackend = new IndexedDbRecordingSpoolBackend()
  ): Promise<RecordingSpool> {
    const now = options.createdAt ?? Date.now();
    const session: RecordingSpoolSessionRecord = {
      sessionId: options.sessionId ?? createSessionId(),
      mimeType: options.mimeType,
      totalBytes: 0,
      chunkCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await backend.initialize();
    await backend.createSession(session);

    return new RecordingSpool(
      backend,
      session,
      options.maxPendingChunkBytes ?? DEFAULT_MAX_PENDING_CHUNK_BYTES
    );
  }

  get sessionId(): string {
    return this.session.sessionId;
  }

  get totalBytes(): number {
    return this.session.totalBytes;
  }

  get chunkCount(): number {
    return this.session.chunkCount;
  }

  get updatedAt(): number {
    return this.session.updatedAt;
  }

  appendChunk(chunk: Blob): Promise<void> {
    if (this.disposed) {
      return Promise.reject(new Error("Recording spool has been disposed"));
    }
    if (this.writeError) {
      return Promise.reject(this.writeError);
    }

    this.pendingChunks.push(chunk);
    this.pendingChunkBytes += chunk.size;
    if (this.pendingChunkBytes > this.maxPendingChunkBytes) {
      this.writeError = new RecordingSpoolBackpressureError();
      return Promise.reject(this.writeError);
    }

    return this.enqueue(async () => {
      const index = this.nextChunkIndex;
      const updatedSession: RecordingSpoolSessionRecord = {
        ...this.session,
        totalBytes: this.session.totalBytes + chunk.size,
        chunkCount: this.session.chunkCount + 1,
        updatedAt: Date.now(),
      };

      await this.backend.appendChunk(updatedSession, index, chunk);
      const persistedChunk = this.pendingChunks.shift();
      if (persistedChunk) {
        this.pendingChunkBytes = Math.max(0, this.pendingChunkBytes - persistedChunk.size);
      }
      this.nextChunkIndex = index + 1;
      this.session = updatedSession;
    });
  }

  touch(timestamp = Date.now()): Promise<void> {
    if (this.disposed || this.writeError) {
      return Promise.resolve();
    }

    const operation = this.pendingWrite.then(async () => {
      if (this.disposed || this.writeError) return;
      const updatedSession: RecordingSpoolSessionRecord = {
        ...this.session,
        updatedAt: timestamp,
      };
      await this.backend.createSession(updatedSession);
      this.session = updatedSession;
    });
    this.pendingWrite = operation.then(
      () => undefined,
      () => undefined
    );
    return operation.catch(() => undefined);
  }

  async flush(): Promise<void> {
    await this.pendingWrite;
    if (this.writeError) throw this.writeError;
  }

  async toBlob(): Promise<Blob | null> {
    await this.flush();
    return this.readPersistedBlob();
  }

  async recoverBlob(): Promise<Blob | null> {
    await this.pendingWrite;
    const persistedBlob = await this.readPersistedBlob();
    if (this.pendingChunks.length === 0) return persistedBlob;

    return new Blob(
      persistedBlob ? [persistedBlob, ...this.pendingChunks] : [...this.pendingChunks],
      { type: this.session.mimeType }
    );
  }

  private async readPersistedBlob(): Promise<Blob | null> {
    const chunks = await this.backend.readChunks(this.session.sessionId);
    if (chunks.length === 0) return null;
    return new Blob(chunks, { type: this.session.mimeType });
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingChunks = [];
    this.pendingChunkBytes = 0;
    try {
      await this.pendingWrite;
    } catch {
      // Ignore pending write failure during disposal
    }
    await this.backend.deleteSession(this.session.sessionId);
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const operation = this.pendingWrite.then(async () => {
      if (this.writeError) throw this.writeError;
      await task();
    });
    this.pendingWrite = operation.then(
      () => undefined,
      () => undefined
    );
    return operation.catch((error) => {
      this.writeError = normalizeError(error);
      throw this.writeError;
    });
  }
}

/** Returns `true` when IndexedDB crash-spooling is available in the current environment. */
export function canUseRecordingSpool(): boolean {
  return typeof indexedDB !== "undefined";
}

/** Spills persisted IDB chunks + pending memory chunks into a bounded in-RAM array backup. */
export async function moveRecordingSpoolToInMemoryBackup({
  spool,
  maxBytes = MEMORY_BACKUP_MAX_BYTES,
  getRetainedChunks,
  replaceLocalRecording,
}: {
  spool: Pick<RecordingSpool, "recoverBlob">;
  maxBytes?: number;
  getRetainedChunks: () => Blob[];
  replaceLocalRecording: (chunks: Blob[]) => void;
}): Promise<boolean> {
  let recoveredBlob: Blob | null = null;
  let recovered = true;
  try {
    recoveredBlob = await spool.recoverBlob();
  } catch {
    recovered = false;
  }

  const combined = recoveredBlob ? [recoveredBlob, ...getRetainedChunks()] : getRetainedChunks();
  let total = 0;
  const bounded: Blob[] = [];
  for (const chunk of combined) {
    if (total + chunk.size > maxBytes) break;
    bounded.push(chunk);
    total += chunk.size;
  }
  replaceLocalRecording(bounded);
  return recovered;
}

/**
 * Prunes expired spools and returns metadata records for orphaned sessions without loading chunk
 * blobs into RAM. Used on boot so counting/listing recoverable takes never spikes memory.
 */
export async function listOrphanedRecordingSpoolMetadata(
  backend: RecordingSpoolBackend = new IndexedDbRecordingSpoolBackend(),
  options: { minIdleMs?: number; maxAgeMs?: number; now?: number } = {}
): Promise<RecordingSpoolSessionRecord[]> {
  await backend.initialize();
  const sessions = await backend.listSessions();
  const orphans: RecordingSpoolSessionRecord[] = [];
  const minIdleMs = options.minIdleMs ?? RECORDING_SPOOL_LIVE_MIN_IDLE_MS;
  const maxAgeMs = options.maxAgeMs ?? ORPHAN_SPOOL_MAX_AGE_MS;
  const now = options.now ?? Date.now();

  for (const session of sessions) {
    const idleMs = now - session.updatedAt;
    // Prune spools older than 14 days automatically
    if (maxAgeMs > 0 && idleMs > maxAgeMs) {
      await backend.deleteSession(session.sessionId);
      continue;
    }
    // Live-tab contract: never flag actively heartbeating sessions (< 180s)
    if (minIdleMs > 0 && idleMs < minIdleMs) {
      continue;
    }
    // Empty metadata record with zero persisted chunks -> clean up without reading chunks
    if (session.chunkCount <= 0 && session.totalBytes <= 0) {
      await backend.deleteSession(session.sessionId);
      continue;
    }
    orphans.push(session);
  }

  return orphans.sort((left, right) => right.updatedAt - left.updatedAt);
}

/** Sweeps abandoned IndexedDB recording spools (`>= 3 min` idle), pruning 14-day-old entries and loading blobs. */
export async function recoverOrphanedRecordingSpools(
  backend: RecordingSpoolBackend = new IndexedDbRecordingSpoolBackend(),
  options: { minIdleMs?: number; maxAgeMs?: number; now?: number } = {}
): Promise<RecoveredRecordingSpool[]> {
  const candidates = await listOrphanedRecordingSpoolMetadata(backend, options);
  const recovered: RecoveredRecordingSpool[] = [];

  for (const session of candidates) {
    try {
      const chunks = await backend.readChunks(session.sessionId);
      if (chunks.length === 0) {
        await backend.deleteSession(session.sessionId);
        continue;
      }
      recovered.push({
        ...session,
        blob: new Blob(chunks, { type: session.mimeType }),
      });
    } catch {
      // Leave intact if transient read failure occurs
    }
  }

  return recovered.sort((left, right) => right.updatedAt - left.updatedAt);
}

/** Lists all persisted recording spool session headers ordered newest-first. */
export async function listRecordingSpoolSessions(
  backend: RecordingSpoolBackend = new IndexedDbRecordingSpoolBackend()
): Promise<RecordingSpoolSessionRecord[]> {
  await backend.initialize();
  const sessions = await backend.listSessions();
  return sessions.sort((left, right) => right.updatedAt - left.updatedAt);
}

/** Loads and concatenates chunk blobs for a single stored recording spool session ID. */
export async function recoverRecordingSpoolSession(
  sessionId: string,
  backend: RecordingSpoolBackend = new IndexedDbRecordingSpoolBackend()
): Promise<RecoveredRecordingSpool | null> {
  await backend.initialize();
  const session = backend.getSession
    ? await backend.getSession(sessionId)
    : ((await backend.listSessions()).find((s) => s.sessionId === sessionId) ?? null);
  if (!session) return null;

  const chunks = await backend.readChunks(session.sessionId);
  if (chunks.length === 0) return null;

  return {
    ...session,
    blob: new Blob(chunks, { type: session.mimeType }),
  };
}

/** Deletes a recovered or discarded crash spool session and its IndexedDB chunk rows. */
export async function deleteRecoveredRecordingSpool(
  sessionId: string,
  backend: RecordingSpoolBackend = new IndexedDbRecordingSpoolBackend()
): Promise<void> {
  await backend.initialize();
  await backend.deleteSession(sessionId);
}
