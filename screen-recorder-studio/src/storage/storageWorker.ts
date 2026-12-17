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

export type StorageWorkerResponse =
  | { id: number; ok: true; sizeBytes?: number; syncAccessUsed?: boolean }
  | { id: number; ok: false; error: string };

interface SyncHandleState {
  handle: FileSystemFileHandle;
  syncHandle?: {
    getSize(): number;
    write(buffer: ArrayBuffer | Uint8Array, options?: { at?: number }): number;
    flush(): void;
    close(): void;
  };
  offset: number;
}

const OPFS_SOURCE_DIR = "distridash-studio-media";
const openHandles = new Map<string, SyncHandleState>();

async function ensureMediaDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_SOURCE_DIR, { create: true });
}

self.onmessage = async (event: MessageEvent<StorageWorkerRequest>) => {
  const msg = event.data;
  const reply = (res: StorageWorkerResponse) => {
    self.postMessage(res);
  };

  try {
    if (msg.type === "open") {
      const dir = await ensureMediaDir();
      const handle = await dir.getFileHandle(msg.entryKey, { create: true });
      const anyHandle = handle as unknown as {
        createSyncAccessHandle?: () => Promise<SyncHandleState["syncHandle"]>;
      };

      let syncHandle: SyncHandleState["syncHandle"] | undefined;
      if (typeof anyHandle.createSyncAccessHandle === "function") {
        syncHandle = await anyHandle.createSyncAccessHandle();
      }
      const offset = syncHandle ? syncHandle.getSize() : (await handle.getFile()).size;
      openHandles.set(msg.entryKey, { handle, syncHandle, offset });
      reply({ id: msg.id, ok: true, sizeBytes: offset, syncAccessUsed: Boolean(syncHandle) });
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
        await writable.seek(state.offset);
        await writable.write(bytes);
        await writable.close();
        state.offset += bytes.byteLength;
      }
      reply({ id: msg.id, ok: true, sizeBytes: state.offset });
      return;
    }

    if (msg.type === "close") {
      const state = openHandles.get(msg.entryKey);
      if (state?.syncHandle) {
        state.syncHandle.flush();
        state.syncHandle.close();
      }
      openHandles.delete(msg.entryKey);
      reply({ id: msg.id, ok: true, sizeBytes: state?.offset ?? 0 });
      return;
    }

    if (msg.type === "remove") {
      const state = openHandles.get(msg.entryKey);
      if (state?.syncHandle) {
        state.syncHandle.close();
      }
      openHandles.delete(msg.entryKey);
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
};
