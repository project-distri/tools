/**
 * @module state/persistence
 *
 * Client-only three-tier persistence & URL sharing module for the Screenshot Beautifier.
 *
 * Role in app pipeline:
 * 1. Binary assets (uploaded screenshots, custom wallpapers, image stickers, video clips)
 *    are stored out-of-band in IndexedDB via `idb-keyval`.
 * 2. Lightweight document JSON (`StudioDocumentState`) is auto-saved to `localStorage`.
 * 3. Shareable style presets are serialized into a compact URL `#s=<base64url>` hash
 *    so links preserve backdrops, shadows, canvas presets, and frame chrome without a backend.
 *
 * Inputs / Outputs:
 * - Reads/writes IndexedDB (`studio-v2-asset:<id>`), `localStorage` (`distridash:studio-v2:document`),
 *   and `#s=...` hash strings consumed by `state/store.ts` (`hydrateInitialDocument`).
 *
 * Critical Invariants & Gotchas:
 * - Synthetic cold-start `'sample-dashboard'` asset IDs are skipped in IDB calls because
 *   they are generated procedurally on demand in `engine/sampleGenerator.ts`.
 * - `batchItems` is stripped before `localStorage` serialization to avoid overflowing the
 *   ~5 MB synchronous storage quota when queueing up to 100 batch screenshots.
 * - `encodeStyleToHash` explicitly nulls `background.imageAssetId` since local IDB asset
 *   handles are non-portable across browsers.
 * - Storage failures (private browsing, disabled IDB, quota exhaustion) fail silently to
 *   keep the studio interactive.
 */
import { get, set, del } from 'idb-keyval';
import type { BrandKit, StudioDocumentState } from '../types/studio';

/** `localStorage` key storing serialized `StudioDocumentState` JSON. */
const DOC_STORAGE_KEY = 'distridash:studio-v2:document';
/** `localStorage` key storing saved founder Brand Kits (survives document reset). */
const BRAND_KITS_STORAGE_KEY = 'distridash:studio-v2:brand-kits';
/** Key prefix isolating studio binary blobs inside the default `idb-keyval` store. */
const IDB_ASSET_PREFIX = 'studio-v2-asset:';

/**
 * Persists a binary image/video `Blob` into IndexedDB under `studio-v2-asset:<assetId>`.
 * Skips empty IDs and the procedural `'sample-dashboard'` placeholder.
 */
export async function saveAssetBlob(assetId: string, blob: Blob): Promise<void> {
  if (!assetId || assetId === 'sample-dashboard') return;
  try {
    await set(`${IDB_ASSET_PREFIX}${assetId}`, blob);
  } catch {
    // Ignore private-browsing IndexedDB restrictions cleanly
  }
}

/**
 * Loads a previously persisted asset `Blob` from IndexedDB, returning `null` if absent,
 * invalid, or blocked by browser storage privacy settings.
 */
export async function loadAssetBlob(assetId: string): Promise<Blob | null> {
  if (!assetId || assetId === 'sample-dashboard') return null;
  try {
    const val = await get<Blob>(`${IDB_ASSET_PREFIX}${assetId}`);
    return val instanceof Blob ? val : null;
  } catch {
    return null;
  }
}

/**
 * Removes an orphaned asset `Blob` from IndexedDB when a subject or layer is replaced.
 */
export async function deleteAssetBlob(assetId: string): Promise<void> {
  if (!assetId || assetId === 'sample-dashboard') return;
  try {
    await del(`${IDB_ASSET_PREFIX}${assetId}`);
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Serializes the active `StudioDocumentState` to `localStorage` (SSR-safe).
 * Transient `batchItems` are omitted so batch queues never blow past `localStorage` limits.
 */
export function savePersistedDocument(doc: StudioDocumentState): void {
  if (typeof window === 'undefined') return;
  try {
    // Strip transient batch queue & video blob IDs safely if huge; keep complete schema
    const serializable: StudioDocumentState = {
      ...doc,
      batchItems: [],
    };
    window.localStorage.setItem(DOC_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota issues
  }
}

/**
 * Reads and parses the persisted document snapshot from `localStorage`, or returns `null`
 * in SSR, first-run cold start, or JSON parse corruption.
 */
export function loadPersistedDocument(): Partial<StudioDocumentState> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DOC_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<StudioDocumentState>;
  } catch {
    return null;
  }
}

/**
 * Encodes arbitrary UTF-8 payload bytes to unpadded URL-safe Base64 (RFC 4648 §5)
 * suitable for embedding inside `#s=...` fragment parameters.
 */
function bytesToBase64Url(bytes: Uint8Array): string {
  // Build raw Latin-1 binary string byte-by-byte to avoid `String.fromCharCode(...bytes)` stack overflow
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Decodes an unpadded URL-safe Base64 string back into raw UTF-8 `Uint8Array` bytes
 * by restoring standard Base64 alphabet characters and `=` padding length.
 */
function base64UrlToBytes(str: string): Uint8Array {
  // Restore `=` padding: length % 4 of 0->0, 2->2, 3->1 (`(len + 3) % 4` indexes `'==='` from 0..3)
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Portable subset of `StudioDocumentState` embedded inside shareable `#s=` URLs.
 * Omits user-specific image assets and annotations while keeping full aesthetic styling.
 */
export interface SharedStylePayload {
  background: StudioDocumentState['background'];
  shadow: StudioDocumentState['shadow'];
  canvas: StudioDocumentState['canvas'];
  subjectStyle?: {
    frameStyle: StudioDocumentState['subjects'][number]['frameStyle'];
    trafficLights: StudioDocumentState['subjects'][number]['trafficLights'];
    borderTreatment: StudioDocumentState['subjects'][number]['borderTreatment'];
    borderWidth: number;
    outerRadius: number;
    concentricLock: boolean;
    squircleSmoothing: number;
    tiltX: number;
    tiltY: number;
    perspective: number;
    screenGlare: number;
    insetTop: number;
  };
}

/**
 * Packs the current backdrop, shadow, canvas preset, and primary subject chrome style
 * into a compact `#s=<base64url>` hash string for one-click style sharing.
 */
export function encodeStyleToHash(doc: StudioDocumentState): string {
  const first = doc.subjects[0];
  const payload: SharedStylePayload = {
    // Strip custom local wallpaper IDB key so shared links remain self-contained
    background: { ...doc.background, imageAssetId: null },
    shadow: doc.shadow,
    canvas: doc.canvas,
    subjectStyle: first
      ? {
          frameStyle: first.frameStyle,
          trafficLights: first.trafficLights,
          borderTreatment: first.borderTreatment,
          borderWidth: first.borderWidth,
          outerRadius: first.outerRadius,
          concentricLock: first.concentricLock,
          squircleSmoothing: first.squircleSmoothing,
          tiltX: first.tiltX,
          tiltY: first.tiltY,
          perspective: first.perspective,
          screenGlare: first.screenGlare,
          insetTop: first.inset.top,
        }
      : undefined,
  };
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  return `#s=${bytesToBase64Url(encoded)}`;
}

/**
 * Extracts and validates a `SharedStylePayload` from a URL hash string (`#s=...`),
 * returning `null` if absent, malformed, or missing core `background`/`shadow`/`canvas` objects.
 */
export function decodeStyleFromHash(hash: string): SharedStylePayload | null {
  if (!hash) return null;
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(trimmed);
  const raw = params.get('s');
  if (!raw) return null;
  try {
    const json = new TextDecoder().decode(base64UrlToBytes(raw));
    const parsed = JSON.parse(json) as Partial<SharedStylePayload>;
    if (!parsed.background || !parsed.shadow || !parsed.canvas) {
      return null;
    }
    return parsed as SharedStylePayload;
  } catch {
    return null;
  }
}

/**
 * Loads saved client-side Brand Kits from `localStorage`, returning an empty array
 * if absent, corrupted, or running outside a browser context.
 */
export function loadBrandKits(): BrandKit[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BRAND_KITS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BrandKit[]) : [];
  } catch {
    return [];
  }
}

/**
 * Persists user-created Brand Kits to `localStorage` independently of document resets.
 */
export function saveBrandKits(kits: BrandKit[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BRAND_KITS_STORAGE_KEY, JSON.stringify(kits.slice(0, 24)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/**
 * Captures a portable `BrandKit` snapshot from the active studio document so teams can
 * stamp repeatable brand palettes, frames, corners, shadows, and handle signatures in 1 click.
 */
export function createBrandKitFromDocument(
  doc: StudioDocumentState,
  name: string,
  brandHandle = ''
): BrandKit {
  const subject = doc.subjects[0];
  const primaryColor =
    doc.background.mode === 'linear'
      ? doc.background.linearStops[0]?.color ?? doc.background.meshBaseColor
      : doc.background.mode === 'solid' || doc.background.mode === 'pattern'
        ? doc.background.solidColor
        : doc.background.meshPoints[0]?.color ?? doc.background.meshBaseColor;
  const secondaryColor =
    doc.background.mode === 'linear'
      ? doc.background.linearStops[1]?.color ?? doc.background.meshBaseColor
      : doc.background.meshPoints[1]?.color ?? doc.background.meshBaseColor;

  return {
    id: `kit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || 'My Brand Kit',
    primaryColor,
    secondaryColor,
    background: {
      ...doc.background,
      // Strip transient local wallpaper IDB key when saving a portable kit
      imageAssetId: null,
      linearStops: doc.background.linearStops.map((s) => ({ ...s })),
      meshPoints: doc.background.meshPoints.map((p) => ({ ...p })),
    },
    frameStyle: subject?.frameStyle ?? 'macos-dark',
    borderTreatment: subject?.borderTreatment ?? 'liquid',
    outerRadius: subject?.outerRadius ?? 18,
    shadow: { ...doc.shadow },
    brandHandle: brandHandle.trim(),
    updatedAt: Date.now(),
  };
}
