/**
 * @module engine/projectSerializer
 *
 * Single-file `.studio.json` project portability engine: bundles `StudioDocumentState`
 * together with base64 PNG copies of uploaded screenshots, logos, custom wallpapers,
 * avatar portraits, and App Store slide images so complete launch projects save and reload
 * offline with zero server storage.
 */
import type { StudioDocumentState } from '../types/studio';
import type { LoadedAssetEntry } from './renderer2d';

export const PROJECT_FILE_EXTENSION = '.studio.json';

/** Base64 embedded custom raster image persisted inside `.studio.json`. */
export interface SerializedProjectAsset {
  assetId: string;
  width: number;
  height: number;
  declaredPpi: number;
  dataUrl: string;
}

/** Root JSON envelope written and validated by `.studio.json` import/export. */
export interface StudioProjectFile {
  format: 'distridash-studio-project';
  version: 1;
  exportedAtIso: string;
  document: StudioDocumentState;
  assets: SerializedProjectAsset[];
}

const BUILTIN_ASSET_IDS = new Set(['sample-dashboard', 'sample-mobile']);

/** Converts any loaded Canvas/Image surface into a base64 PNG data URL safely. */
function sourceToPngDataUrl(entry: LoadedAssetEntry): string | null {
  if (typeof document === 'undefined') return null;
  const src = entry.source;
  if (typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement) {
    return null;
  }
  if (typeof HTMLCanvasElement !== 'undefined' && src instanceof HTMLCanvasElement) {
    try {
      return src.toDataURL('image/png');
    } catch {
      return null;
    }
  }
  const c = document.createElement('canvas');
  c.width = Math.max(1, entry.width);
  c.height = Math.max(1, entry.height);
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

/** Collects every unique custom asset ID actively referenced inside `doc`. */
export function collectReferencedAssetIds(doc: StudioDocumentState): string[] {
  const ids = new Set<string>();
  for (const s of doc.subjects) {
    if (s.assetId && !BUILTIN_ASSET_IDS.has(s.assetId)) ids.add(s.assetId);
  }
  for (const l of doc.layers) {
    if (l.type === 'image' && l.assetId && !BUILTIN_ASSET_IDS.has(l.assetId)) {
      ids.add(l.assetId);
    }
  }
  if (doc.background.imageAssetId && !BUILTIN_ASSET_IDS.has(doc.background.imageAssetId)) {
    ids.add(doc.background.imageAssetId);
  }
  if (doc.postCard?.avatarAssetId && !BUILTIN_ASSET_IDS.has(doc.postCard.avatarAssetId)) {
    ids.add(doc.postCard.avatarAssetId);
  }
  if (doc.appStoreSet?.slides) {
    for (const sl of doc.appStoreSet.slides) {
      if (sl.assetId && !BUILTIN_ASSET_IDS.has(sl.assetId)) ids.add(sl.assetId);
    }
  }
  return [...ids];
}

/**
 * Serializes active Studio state plus referenced custom images into a portable `.studio.json` string.
 */
export function serializeStudioProject(
  doc: StudioDocumentState,
  assets: Map<string, LoadedAssetEntry>
): string {
  const cleanDoc: StudioDocumentState = {
    mode: doc.mode,
    canvas: { ...doc.canvas },
    background: {
      ...doc.background,
      linearStops: doc.background.linearStops.map((s) => ({ ...s })),
      meshPoints: doc.background.meshPoints.map((p) => ({ ...p })),
    },
    shadow: { ...doc.shadow },
    subjects: doc.subjects.map((s) => ({ ...s, crop: { ...s.crop }, inset: { ...s.inset }, position: { ...s.position } })),
    multiLayout: doc.multiLayout,
    multiParams: doc.multiParams ? { ...doc.multiParams } : undefined,
    layers: doc.layers.map((l) => ({ ...l })),
    codeBlock: { ...doc.codeBlock },
    motion: { ...doc.motion, zoomEvents: doc.motion.zoomEvents.map((z) => ({ ...z })) },
    batchItems: [],
    header: doc.header ? { ...doc.header } : undefined,
    postCard: doc.postCard ? { ...doc.postCard } : undefined,
    appStoreSet: doc.appStoreSet
      ? { ...doc.appStoreSet, slides: doc.appStoreSet.slides.map((sl) => ({ ...sl })) }
      : undefined,
    exportPrefs: { ...doc.exportPrefs },
  };

  const embeddedAssets: SerializedProjectAsset[] = [];
  for (const id of collectReferencedAssetIds(cleanDoc)) {
    const entry = assets.get(id);
    if (!entry) continue;
    const dataUrl = sourceToPngDataUrl(entry);
    if (dataUrl) {
      embeddedAssets.push({
        assetId: id,
        width: entry.width,
        height: entry.height,
        declaredPpi: entry.declaredPpi ?? 96,
        dataUrl,
      });
    }
  }

  const envelope: StudioProjectFile = {
    format: 'distridash-studio-project',
    version: 1,
    exportedAtIso: new Date().toISOString(),
    document: cleanDoc,
    assets: embeddedAssets,
  };
  return JSON.stringify(envelope);
}

/**
 * Parses and validates a `.studio.json` project string, merging safely over `fallbackDefaults`
 * so older project files hydrate forward-compatibly without missing nested properties.
 */
export function parseStudioProjectJson(
  rawJson: string,
  fallbackDefaults: StudioDocumentState
): { document: StudioDocumentState; assets: SerializedProjectAsset[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as Partial<StudioProjectFile>).format !== 'distridash-studio-project' ||
    !(parsed as Partial<StudioProjectFile>).document
  ) {
    throw new Error('Unrecognized file format. Choose a .studio.json project exported by DistriDash Studio.');
  }

  const file = parsed as StudioProjectFile;
  const saved = file.document;
  const mergedDoc: StudioDocumentState = {
    ...fallbackDefaults,
    ...saved,
    canvas: { ...fallbackDefaults.canvas, ...(saved.canvas ?? {}) },
    background: { ...fallbackDefaults.background, ...(saved.background ?? {}) },
    shadow: { ...fallbackDefaults.shadow, ...(saved.shadow ?? {}) },
    codeBlock: { ...fallbackDefaults.codeBlock, ...(saved.codeBlock ?? {}) },
    multiParams: fallbackDefaults.multiParams
      ? { ...fallbackDefaults.multiParams, ...(saved.multiParams ?? {}) }
      : saved.multiParams,
    motion: { ...fallbackDefaults.motion, ...(saved.motion ?? {}) },
    header: fallbackDefaults.header
      ? { ...fallbackDefaults.header, ...(saved.header ?? {}) }
      : saved.header,
    postCard: fallbackDefaults.postCard
      ? { ...fallbackDefaults.postCard, ...(saved.postCard ?? {}) }
      : saved.postCard,
    appStoreSet: fallbackDefaults.appStoreSet
      ? { ...fallbackDefaults.appStoreSet, ...(saved.appStoreSet ?? {}) }
      : saved.appStoreSet,
    exportPrefs: { ...fallbackDefaults.exportPrefs, ...(saved.exportPrefs ?? {}) },
    subjects:
      Array.isArray(saved.subjects) && saved.subjects.length > 0
        ? saved.subjects.map((s) => ({ ...fallbackDefaults.subjects[0]!, ...s }))
        : fallbackDefaults.subjects,
    layers: Array.isArray(saved.layers) ? saved.layers : [],
    batchItems: [],
  };

  return {
    document: mergedDoc,
    assets: Array.isArray(file.assets) ? file.assets : [],
  };
}
