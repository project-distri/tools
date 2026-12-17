/**
 * @module storage/opfsSourceCache
 *
 * Disk-backed OPFS 32 MiB chunked media streamer and reference-counted cache manager.
 * Adapted from `localSourceFile.ts` so multi-gigabyte video recordings and imports never
 * trigger `ArrayBuffer` heap OOMs inside browser tabs.
 */

export const OPFS_COPY_CHUNK_BYTES = 32 * 1024 * 1024;
export const MAX_IN_MEMORY_SOURCE_BYTES = 256 * 1024 * 1024;
export const OPFS_SOURCE_DIR = "distridash-studio-media";

/** Byte progress snapshot reported while copying media chunks into OPFS. */
export interface OpfsCopyProgress {
  copiedBytes: number;
  totalBytes: number;
}

const activeCacheRefs = new Map<string, number>();

/** Increments the in-use reference count for an OPFS key so active recordings/clips resist pruning. */
export function retainOpfsSource(entryKey: string): void {
  activeCacheRefs.set(entryKey, (activeCacheRefs.get(entryKey) ?? 0) + 1);
}

/** Decrements the active OPFS reference count cleanly on clip deletion or finalization handoff. */
export function releaseOpfsSource(entryKey: string): void {
  const refs = activeCacheRefs.get(entryKey);
  if (refs === undefined) return;
  if (refs <= 1) activeCacheRefs.delete(entryKey);
  else activeCacheRefs.set(entryKey, refs - 1);
}

/** Returns current reference count for an OPFS file key (used for leak & retention tests). */
export function getActiveOpfsRefCount(entryKey: string): number {
  return activeCacheRefs.get(entryKey) ?? 0;
}

/** Clears active OPFS ref counts cleanly between test cases. */
export function clearAllOpfsRefsForTests(): void {
  activeCacheRefs.clear();
}

/** Returns true when `navigator.storage.getDirectory` is available. */
export function hasOpfsSupport(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function";
}

/** Minimal OPFS directory subset supporting real browsers and deterministic unit test stubs. */
export interface OpfsDirectoryLike {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry(name: string): Promise<void>;
  keys?(): AsyncIterableIterator<string>;
}

/** Minimal OPFS file handle subset for reading or streaming writable chunks. */
export interface OpfsFileHandleLike {
  getFile(): Promise<File>;
  createWritable?(): Promise<{
    write(data: Uint8Array | Blob | ArrayBuffer): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
}

/** Streams any `Blob` or `File` into an OPFS handle in `chunkBytes` slices (`32 MiB` default). */
export async function streamBlobToOpfsDir(
  dir: OpfsDirectoryLike,
  entryKey: string,
  source: Blob,
  options: {
    chunkBytes?: number;
    signal?: AbortSignal;
    onProgress?: (progress: OpfsCopyProgress) => void;
    reuseIfSameSize?: boolean;
  } = {}
): Promise<File> {
  const chunkBytes = Math.max(1024, options.chunkBytes ?? OPFS_COPY_CHUNK_BYTES);
  const totalBytes = source.size;

  const throwIfAborted = () => {
    if (options.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
  };

  throwIfAborted();

  const handle = await dir.getFileHandle(entryKey, { create: true });
  if (options?.reuseIfSameSize) {
    try {
      const existing = await handle.getFile();
      if (existing.size === totalBytes && totalBytes > 0) {
        options.onProgress?.({ copiedBytes: totalBytes, totalBytes });
        retainOpfsSource(entryKey);
        return existing;
      }
    } catch {
      // Handle may not contain readable bytes yet; overwrite freshly below.
    }
  }

  if (!handle.createWritable) {
    throw new Error("OPFS FileSystemWritableFileStream is unavailable in this environment.");
  }

  const writable = await handle.createWritable();
  let offset = 0;
  try {
    while (offset < totalBytes) {
      throwIfAborted();
      const end = Math.min(totalBytes, offset + chunkBytes);
      const slice = source.slice(offset, end);
      const buffer = await slice.arrayBuffer();
      if (buffer.byteLength === 0) {
        throw new Error("Source slice yielded 0 bytes before EOF");
      }
      await writable.write(new Uint8Array(buffer));
      offset += buffer.byteLength;
      options.onProgress?.({ copiedBytes: offset, totalBytes });
    }
    await writable.close();
  } catch (err) {
    try {
      await writable.abort();
    } catch {
      // Surface original write error
    }
    if (!activeCacheRefs.has(entryKey)) {
      await dir.removeEntry(entryKey).catch(() => undefined);
    }
    throw err;
  }

  const written = await handle.getFile();
  if (written.size !== totalBytes) {
    if (!activeCacheRefs.has(entryKey)) {
      await dir.removeEntry(entryKey).catch(() => undefined);
    }
    throw new Error(`OPFS copy mismatch: wrote ${written.size} of ${totalBytes} bytes`);
  }
  retainOpfsSource(entryKey);
  return written;
}

/** High-level browser helper copying a multi-GB user `File`/`Blob` into persistent OPFS. */
export async function copyMediaToBrowserOpfs(
  entryKey: string,
  source: Blob,
  options?: {
    chunkBytes?: number;
    signal?: AbortSignal;
    onProgress?: (progress: OpfsCopyProgress) => void;
    reuseIfSameSize?: boolean;
  }
): Promise<File> {
  if (!hasOpfsSupport()) {
    throw new Error("OPFS storage is unavailable in this browser context.");
  }
  const root = await navigator.storage.getDirectory();
  const dir = (await root.getDirectoryHandle(OPFS_SOURCE_DIR, {
    create: true,
  })) as unknown as OpfsDirectoryLike;
  return streamBlobToOpfsDir(dir, entryKey, source, options);
}

/** Reads an existing OPFS-persisted `File` without copying bytes into JS memory. */
export async function readMediaFromBrowserOpfs(entryKey: string): Promise<File | null> {
  if (!hasOpfsSupport()) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_SOURCE_DIR);
    const fileHandle = await dir.getFileHandle(entryKey);
    return await fileHandle.getFile();
  } catch {
    return null;
  }
}

/** Removes an entry from browser OPFS `OPFS_SOURCE_DIR`, ignoring missing keys. */
export async function deleteMediaFromBrowserOpfs(entryKey: string): Promise<void> {
  if (!hasOpfsSupport()) return;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_SOURCE_DIR);
    await dir.removeEntry(entryKey);
  } catch {
    // Ignore missing entry
  }
}

/** Removes any stale unreferenced OPFS entries cleanly. */
export async function pruneUnusedOpfsEntries(keepKeys: Set<string>): Promise<number> {
  if (!hasOpfsSupport()) return 0;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = (await root.getDirectoryHandle(OPFS_SOURCE_DIR)) as unknown as OpfsDirectoryLike;
    const keysIter = dir.keys?.();
    if (!keysIter) return 0;
    const toDelete: string[] = [];
    for await (const key of keysIter) {
      if (!keepKeys.has(key) && !activeCacheRefs.has(key)) {
        toDelete.push(key);
      }
    }
    await Promise.all(toDelete.map((key) => dir.removeEntry(key).catch(() => undefined)));
    return toDelete.length;
  } catch {
    return 0;
  }
}
