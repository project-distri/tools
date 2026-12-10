import { zipSync } from 'fflate';
import type { BatchItemConfig, StudioDocumentState } from '../types/studio';
import { renderExportBlob, triggerDownload } from './exportPipeline';
import type { LoadedAssetEntry } from './renderer2d';
import { renderWebglTiltedQuad } from './webglTilt';

/**
 * Exports all included Batch Queue items into a single client-side .zip archive via `fflate`
 * (including optional fastlane iOS directory structure) OR directly into a local directory via
 * Chromium `showDirectoryPicker()` (Section 2.5).
 */
export async function exportBatchQueue(
  doc: StudioDocumentState,
  assets: Map<string, LoadedAssetEntry>,
  opts: {
    mode: 'zip' | 'directory';
    onProgress?: (done: number, total: number) => void;
    customWallpaper?: CanvasImageSource | null;
  }
): Promise<{ count: number; targetName: string }> {
  const included: BatchItemConfig[] = doc.batchItems.filter((b) => b.included);
  if (included.length === 0) {
    throw new Error('Add at least one image to the batch queue first.');
  }

  let dirHandle: FileSystemDirectoryHandle | null = null;
  if (opts.mode === 'directory') {
    const picker = (window as unknown as {
      showDirectoryPicker?: (o?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    }).showDirectoryPicker;
    if (!picker) {
      throw new Error('Directory export requires Chromium File System Access API.');
    }
    dirHandle = await picker({ mode: 'readwrite' });
  }

  const zipFiles: Record<string, Uint8Array> = {};
  const ext = doc.exportPrefs.format === 'jpeg' ? 'jpg' : doc.exportPrefs.format === 'webp' ? 'webp' : 'png';
  const folderPrefix = doc.exportPrefs.fastlaneStructure
    ? `fastlane/screenshots/en-US/${doc.canvas.presetId}/`
    : 'distridash-batch/';

  for (let i = 0; i < included.length; i++) {
    const item = included[i]!;
    const itemDoc: StudioDocumentState = {
      ...doc,
      mode: 'screenshot',
      subjects: [
        {
          ...doc.subjects[0]!,
          id: item.id,
          assetId: item.assetId,
          name: item.filename,
          naturalWidth: item.naturalWidth,
          naturalHeight: item.naturalHeight,
          declaredPpi: item.declaredPpi,
          crop: item.crop,
        },
      ],
      layers: item.caption
        ? [
            ...doc.layers,
            {
              id: `batch-cap-${item.id}`,
              name: 'Batch Caption',
              type: 'text',
              zPlacement: 'above',
              visible: true,
              locked: false,
              x: 0.08,
              y: 0.06,
              w: 0.8,
              h: 0.1,
              text: item.caption,
              fontSize: 28,
              fontWeight: 700,
              color: '#FFFFFF',
              backgroundFill: 'rgba(17, 18, 20, 0.72)',
              radius: 10,
            },
          ]
        : doc.layers,
    };

    const result = await renderExportBlob(itemDoc, assets, {
      overrideFormat: doc.exportPrefs.format === 'jpeg' ? 'jpeg' : doc.exportPrefs.format === 'webp' ? 'webp' : 'png',
      customWallpaper: opts.customWallpaper,
      webglTiltHook: renderWebglTiltedQuad,
    });

    const baseName = item.filename.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-');
    const outFilename = `${String(i + 1).padStart(2, '0')}_${baseName}.${ext}`;

    if (dirHandle) {
      const fh = await dirHandle.getFileHandle(outFilename, { create: true });
      const writable = await fh.createWritable();
      await writable.write(result.blob);
      await writable.close();
    } else {
      zipFiles[`${folderPrefix}${outFilename}`] = new Uint8Array(await result.blob.arrayBuffer());
    }

    opts.onProgress?.(i + 1, included.length);
  }

  if (dirHandle) {
    return { count: included.length, targetName: dirHandle.name };
  }

  const zipped = zipSync(zipFiles, { level: 6 });
  const zipBlob = new Blob([new Uint8Array(zipped)], { type: 'application/zip' });
  const zipFilename = doc.exportPrefs.fastlaneStructure
    ? 'fastlane-screenshots.zip'
    : 'distridash-batch-mockups.zip';
  triggerDownload(zipBlob, zipFilename);
  return { count: included.length, targetName: zipFilename };
}
