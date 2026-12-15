/**
 * @fileoverview Deterministic Byte-Budgeted LRU Render Cache
 *
 * Memoizes expensive intermediate Canvas 2D raster surfaces (dithered gradients,
 * OKLab mesh fields, blurred wallpaper images, noise/texture tiles, redacted
 * screenshot buffers, and sampled palettes) across interactive frames and
 * motion export passes in DistriDash Screenshot Beautifier.
 *
 * Invariants & Memory Management:
 * - Relies on ES `Map` insertion order as an O(1) LRU queue (lookup promotes via delete + set).
 * - Eviction runs explicitly in `trim()` at the end of each `renderScene` / `renderGroup`
 *   frame, keeping at least 1 entry even if a single 4K buffer exceeds `budgetBytes` so
 *   intra-frame lookups remain valid.
 * - Evicted canvas-like values have `width` and `height` reset to `0` (`releaseValue`)
 *   to free backing GPU/RAM surface allocations immediately rather than waiting for GC.
 */

/** Cached entry storing an opaque value alongside its estimated byte footprint. */
interface Entry {
  value: unknown;
  bytes: number;
}

/**
 * Releases GPU/RAM backing storage for evicted `HTMLCanvasElement` or `OffscreenCanvas`
 * instances by zeroing their dimensions; ignores read-only `ImageBitmap` or mock objects.
 */
function releaseValue(val: unknown): void {
  if (val && typeof val === "object" && "width" in val && "height" in val) {
    const c = val as { width: number; height: number };
    if (typeof c.width === "number" && typeof c.height === "number") {
      try {
        c.width = 0;
        c.height = 0;
      } catch {
        // Read-only ImageBitmap or mock canvas
      }
    }
  }
}

/**
 * Byte-budgeted Least-Recently-Used (LRU) cache keyed by deterministic render parameters.
 */
export class RenderCache {
  private readonly map = new Map<string, Entry>();
  private bytes = 0;
  /** Cumulative cache hits for telemetry and performance profiling. */
  hits = 0;
  /** Cumulative cache misses requiring recomputation. */
  misses = 0;

  /**
   * @param budgetBytes - Soft maximum memory budget in bytes before `trim()` evicts LRU entries (defaults to 256 MiB).
   */
  constructor(private readonly budgetBytes = 256 * 1024 * 1024) {}

  /**
   * Retrieves a cached value by `key` (promoting it to MRU) or computes, stores, and returns it.
   *
   * Note: `get()` intentionally defers eviction to `trim()` so surfaces allocated during a
   * single complex render pass are never evicted mid-frame.
   *
   * @param key - Deterministic cache key encoding dimensions, asset IDs, and parameters.
   * @param compute - Factory returning `{ value, bytes }` when `key` misses.
   * @returns Cached or newly computed value of type `T`.
   */
  get<T>(key: string, compute: () => { value: T; bytes: number }): T {
    const hit = this.map.get(key);
    if (hit) {
      this.hits++;
      // Re-insert to move key to the most-recently-used tail of Map iteration order.
      this.map.delete(key);
      this.map.set(key, hit);
      return hit.value as T;
    }
    this.misses++;
    const { value, bytes } = compute();
    this.map.set(key, { value, bytes });
    this.bytes += bytes;
    return value;
  }

  /**
   * Evicts oldest entries until `byteSize <= budgetBytes` (always retaining at least 1 item
   * so an oversized single surface stays cached for consecutive identical renders).
   */
  trim(): void {
    while (this.bytes > this.budgetBytes && this.map.size > 1) {
      const oldest = this.map.keys().next().value as string;
      const e = this.map.get(oldest)!;
      this.map.delete(oldest);
      this.bytes -= e.bytes;
      releaseValue(e.value);
    }
  }

  /**
   * Removes and releases all entries whose cache key contains `fragment`
   * (for example, an updated asset ID).
   *
   * @param fragment - Substring matched against cache keys.
   */
  invalidate(fragment: string): void {
    for (const [k, e] of this.map) {
      if (k.includes(fragment)) {
        this.map.delete(k);
        this.bytes -= e.bytes;
        releaseValue(e.value);
      }
    }
  }

  /**
   * Releases and deletes every cached entry, resetting total byte usage to zero.
   */
  clear(): void {
    for (const e of this.map.values()) releaseValue(e.value);
    this.map.clear();
    this.bytes = 0;
  }

  /** Number of entries currently stored in the cache. */
  get size(): number {
    return this.map.size;
  }

  /** Sum of estimated byte footprints across all currently cached entries. */
  get byteSize(): number {
    return this.bytes;
  }
}
