/**
 * @fileoverview Deterministic Randomness, Hashing, and Canonical JSON Serialization for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Provides seeded pseudo-random streams for grain/texture generation (`src/engine/render/background.ts`),
 *   synchronous content-addressed asset digests (`hashBytes`), and order-independent cache keys (`stableStringify`)
 *   shared across rendering (`src/engine/render/content.ts`, `shadow.ts`) and asset storage.
 *
 * Invariants:
 * - The engine never calls `Math.random()`: every pseudo-random sequence is deterministically derived from
 *   scene seeds or byte hashes so Stage preview and high-DPI Export render identically.
 * - {@link hashBytes} runs synchronously without requiring `crypto.subtle` (safe in insecure contexts and workers).
 *
 * Primary exports:
 * - {@link mulberry32}, {@link hashString}, {@link hashBytes}, {@link stableStringify}
 */

/**
 * Mulberry32: fast, deterministic 32-bit PRNG returning floats uniformly in `[0, 1)`.
 *
 * @param seed Unsigned 32-bit seed integer.
 * @returns Stateful generator closure yielding `[0, 1)` on each invocation.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Compute an unsigned 32-bit FNV-1a hash of a UTF-16 string.
 *
 * @param input Input string.
 * @returns Unsigned 32-bit integer hash.
 */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * 128-bit non-cryptographic content hash of a byte array using four interleaved Murmur-style 32-bit lanes.
 * Synchronous and works in workers or non-HTTPS origins without WebCrypto.
 *
 * @param bytes Input raw byte buffer.
 * @returns 32-character lowercase hexadecimal digest.
 */
export function hashBytes(bytes: Uint8Array): string {
  let h1 = 0x9e3779b1 ^ bytes.length;
  let h2 = 0x85ebca77 ^ bytes.length;
  let h3 = 0xc2b2ae3d ^ bytes.length;
  let h4 = 0x27d4eb2f ^ bytes.length;
  const n = bytes.length;
  let i = 0;
  // Consume 16-byte blocks in parallel across four independent 32-bit accumulator lanes.
  for (; i + 16 <= n; i += 16) {
    const k1 = bytes[i]! | (bytes[i + 1]! << 8) | (bytes[i + 2]! << 16) | (bytes[i + 3]! << 24);
    const k2 = bytes[i + 4]! | (bytes[i + 5]! << 8) | (bytes[i + 6]! << 16) | (bytes[i + 7]! << 24);
    const k3 = bytes[i + 8]! | (bytes[i + 9]! << 8) | (bytes[i + 10]! << 16) | (bytes[i + 11]! << 24);
    const k4 = bytes[i + 12]! | (bytes[i + 13]! << 8) | (bytes[i + 14]! << 16) | (bytes[i + 15]! << 24);
    h1 = Math.imul(rotl(h1 ^ Math.imul(k1, 0xcc9e2d51), 13), 5) + 0xe6546b64;
    h2 = Math.imul(rotl(h2 ^ Math.imul(k2, 0x1b873593), 15), 5) + 0x561ccd1b;
    h3 = Math.imul(rotl(h3 ^ Math.imul(k3, 0xcc9e2d51), 17), 5) + 0x0bcaa747;
    h4 = Math.imul(rotl(h4 ^ Math.imul(k4, 0x1b873593), 19), 5) + 0x96cd1c35;
  }
  // Fold remaining 0..15 tail bytes with lane-specific primes.
  for (; i < n; i++) {
    const b = bytes[i]!;
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ b, 0x5bd1e995);
    h3 = Math.imul(h3 ^ b, 0x27d4eb2d);
    h4 = Math.imul(h4 ^ b, 0x165667b1);
  }
  // Cross-mix lanes so single-bit tail changes diffuse across all 128 output bits.
  h1 = fmix(h1 ^ h2);
  h2 = fmix(h2 ^ h3);
  h3 = fmix(h3 ^ h4);
  h4 = fmix(h4 ^ h1);
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

function rotl(x: number, r: number): number {
  return (x << r) | (x >>> (32 - r));
}

function fmix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Deterministic key-sorted JSON stringify for cache keys and content digests.
 * Omits object entries whose value is `undefined`, matching standard `JSON.stringify` semantics.
 *
 * @param value Any JSON-compatible value.
 * @returns Canonical string representation independent of object property insertion order.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}
