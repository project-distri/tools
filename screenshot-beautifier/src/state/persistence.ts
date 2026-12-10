import { get, set, del } from 'idb-keyval';
import type { StudioDocumentState } from '../types/studio';

const DOC_STORAGE_KEY = 'distridash:studio-v2:document';
const IDB_ASSET_PREFIX = 'studio-v2-asset:';

export async function saveAssetBlob(assetId: string, blob: Blob): Promise<void> {
  if (!assetId || assetId === 'sample-dashboard') return;
  try {
    await set(`${IDB_ASSET_PREFIX}${assetId}`, blob);
  } catch {
    // Ignore private-browsing IndexedDB restrictions cleanly
  }
}

export async function loadAssetBlob(assetId: string): Promise<Blob | null> {
  if (!assetId || assetId === 'sample-dashboard') return null;
  try {
    const val = await get<Blob>(`${IDB_ASSET_PREFIX}${assetId}`);
    return val instanceof Blob ? val : null;
  } catch {
    return null;
  }
}

export async function deleteAssetBlob(assetId: string): Promise<void> {
  if (!assetId || assetId === 'sample-dashboard') return;
  try {
    await del(`${IDB_ASSET_PREFIX}${assetId}`);
  } catch {
    // Ignore cleanup errors
  }
}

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

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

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

export function encodeStyleToHash(doc: StudioDocumentState): string {
  const first = doc.subjects[0];
  const payload: SharedStylePayload = {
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
