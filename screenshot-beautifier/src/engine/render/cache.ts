/**
 * Deterministic LRU RenderCache (byte-budgeted memoization)
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */

interface Entry {
  value: unknown;
  bytes: number;
}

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

export class RenderCache {
  private readonly map = new Map<string, Entry>();
  private bytes = 0;
  hits = 0;
  misses = 0;

  constructor(private readonly budgetBytes = 256 * 1024 * 1024) {}

  get<T>(key: string, compute: () => { value: T; bytes: number }): T {
    const hit = this.map.get(key);
    if (hit) {
      this.hits++;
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

  trim(): void {
    while (this.bytes > this.budgetBytes && this.map.size > 1) {
      const oldest = this.map.keys().next().value as string;
      const e = this.map.get(oldest)!;
      this.map.delete(oldest);
      this.bytes -= e.bytes;
      releaseValue(e.value);
    }
  }

  invalidate(fragment: string): void {
    for (const [k, e] of this.map) {
      if (k.includes(fragment)) {
        this.map.delete(k);
        this.bytes -= e.bytes;
        releaseValue(e.value);
      }
    }
  }

  clear(): void {
    for (const e of this.map.values()) releaseValue(e.value);
    this.map.clear();
    this.bytes = 0;
  }

  get size(): number {
    return this.map.size;
  }

  get byteSize(): number {
    return this.bytes;
  }
}
