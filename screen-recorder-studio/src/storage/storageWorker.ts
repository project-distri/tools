/**
 * @module storage/storageWorker
 *
 * Dedicated Web Worker performing sequential OPFS `FileSystemSyncAccessHandle` writes
 * during live recording so multi-gigabyte streams flush straight to SSD off the main thread.
 */

export type StorageWorkerRequest =
  | { id: number; type: "open"; entryKey: string }
  | { id: number; type: "append"; entryKey: string; bytes: ArrayBuffer }
  | { id: number; type: "close"; entryKey: string }
  | { id: number; type: "remove"; entryKey: string };

/** RPC reply envelope posted back by the OPFS storage worker for each queued request `id`. */
export type StorageWorkerResponse =
  | { id: number; ok: true; sizeBytes?: number; syncAccessUsed?: boolean }
  | { id: number; ok: false; error: string };

interface SyncHandleState {
  handle: FileSystemFileHandle;
  syncHandle?: {
    getSize(): number;
    truncate?(newSize: number): void;
    write(buffer: ArrayBuffer | Uint8Array, options?: { at?: number }): number;
    flush(): void;
    close(): void;
  };
  offset: number;
}

const OPFS_SOURCE_DIR = "distridash-studio-media";
const openHandles = new Map<string, SyncHandleState>();
let workerQueue = Promise.resolve();

async function ensureMediaDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_SOURCE_DIR, { create: true });
}

function closeSyncHandleSafely(state: SyncHandleState | undefined): void {
  if (!state?.syncHandle) return;
  try {
    state.syncHandle.flush();
  } catch {
    // Ignore flush failure before closing lock
  }
  try {
    state.syncHandle.close();
  } catch {
    // Ignore already closed sync handle
  }
}

async function handleWorkerMessage(msg: StorageWorkerRequest): Promise<void> {
  const reply = (res: StorageWorkerResponse) => {
    self.postMessage(res);
  };

  try {
    if (msg.type === "open") {
      const existing = openHandles.get(msg.entryKey);
      if (existing) {
        closeSyncHandleSafely(existing);
        openHandles.delete(msg.entryKey);
      }
      const dir = await ensureMediaDir();
      const handle = await dir.getFileHandle(msg.entryKey, { create: true });
      const anyHandle = handle as unknown as {
        createSyncAccessHandle?: () => Promise<SyncHandleState["syncHandle"]>;
      };

      let syncHandle: SyncHandleState["syncHandle"] | undefined;
      try {
        if (typeof anyHandle.createSyncAccessHandle === "function") {
          syncHandle = await anyHandle.createSyncAccessHandle();
          syncHandle?.truncate?.(0);
        }
        const offset = syncHandle ? syncHandle.getSize() : 0;
        if (!syncHandle) {
          // Ensure fresh non-sync fallback file starts truncated at 0 bytes.
          const initWritable = await handle.createWritable({ keepExistingData: false });
          try {
            await initWritable.close();
          } catch (err) {
            await initWritable.abort().catch(() => undefined);
            throw err;
          }
        }
        openHandles.set(msg.entryKey, { handle, syncHandle, offset });
        reply({ id: msg.id, ok: true, sizeBytes: offset, syncAccessUsed: Boolean(syncHandle) });
      } catch (err) {
        closeSyncHandleSafely({ handle, syncHandle, offset: 0 });
        throw err;
      }
      return;
    }

    if (msg.type === "append") {
      const state = openHandles.get(msg.entryKey);
      if (!state) throw new Error(`OPFS handle not open for ${msg.entryKey}`);
      const bytes = new Uint8Array(msg.bytes);
      if (state.syncHandle) {
        const written = state.syncHandle.write(bytes, { at: state.offset });
        state.offset += written;
      } else {
        const writable = await state.handle.createWritable({ keepExistingData: true });
        try {
          await writable.seek(state.offset);
          await writable.write(bytes);
          await writable.close();
          state.offset += bytes.byteLength;
        } catch (err) {
          await writable.abort().catch(() => undefined);
          throw err;
        }
      }
      reply({ id: msg.id, ok: true, sizeBytes: state.offset });
      return;
    }

    if (msg.type === "close") {
      const state = openHandles.get(msg.entryKey);
      try {
        closeSyncHandleSafely(state);
      } finally {
        openHandles.delete(msg.entryKey);
      }
      reply({ id: msg.id, ok: true, sizeBytes: state?.offset ?? 0 });
      return;
    }

    if (msg.type === "remove") {
      const state = openHandles.get(msg.entryKey);
      try {
        closeSyncHandleSafely(state);
      } finally {
        openHandles.delete(msg.entryKey);
      }
      const dir = await ensureMediaDir();
      await dir.removeEntry(msg.entryKey).catch(() => undefined);
      reply({ id: msg.id, ok: true });
    }
  } catch (err) {
    reply({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

self.onmessage = (event: MessageEvent<StorageWorkerRequest>) => {
  const msg = event.data;
  workerQueue = workerQueue.then(
    () => handleWorkerMessage(msg),
    () => handleWorkerMessage(msg)
  );
};
