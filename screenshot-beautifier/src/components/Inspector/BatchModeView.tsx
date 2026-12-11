/**
 * @module BatchModeView
 * Batch mockup queue view replacing `StageCanvas` when `doc.mode === 'batch'`.
 *
 * Role in app pipeline:
 * - Renders the list of up to 100 queued screenshots (`doc.batchItems`, capped by `addBatchItems`
 *   in `store.ts`), letting users toggle inclusion, edit per-card top headline captions,
 *   toggle `fastlane iOS folders` export structure, and export either a client-side `fflate`
 *   ZIP archive or direct local folder files via the File System Access API (`showDirectoryPicker`).
 * - Shares the active `doc.background`, `doc.canvas`, `doc.shadow`, and primary frame style across
 *   all queued items inside `exportBatchQueue` so App Store / Play Store screenshot sets match.
 *
 * Critical Invariants & Gotchas:
 * - `doc.batchItems` is deliberately NOT persisted across reloads (`batchItems: []` in `store.ts`
 *   and omitted in `persistence.ts`), though uploaded blobs exist in memory via `assets`.
 * - `Save to Folder` button is rendered only when `doc.ui.directoryPickerSupported` is true
 *   (Chromium browsers exposing `window.showDirectoryPicker`).
 */
import { useState } from 'react';
import { Archive, FolderOpen, Plus, Trash2 } from 'lucide-react';
import type { LoadedAssetEntry } from '../../engine/renderer2d';
import { exportBatchQueue } from '../../engine/batchExport';
import { useStudioStore } from '../../state/store';

/** Props for {@link BatchModeView}. */
interface BatchModeViewProps {
  /** Decoded image asset map referenced by `BatchItemConfig.assetId`. */
  assets: Map<string, LoadedAssetEntry>;
  /** Optional custom wallpaper canvas passed to `exportBatchQueue` when `background.mode === 'wallpaper'`. */
  customWallpaper: CanvasImageSource | null;
  /** Opens `App.tsx`'s multi-select image `<input type="file">` to enqueue more screenshots. */
  onAddFilesClick: () => void;
  /** Surfaces Peak-End toast confirmation after ZIP or directory batch export completes. */
  onToast: (headline: string) => void;
}

/**
 * Main workspace panel for managing and exporting a multi-image batch queue.
 */
export function BatchModeView({
  assets,
  customWallpaper,
  onAddFilesClick,
  onToast,
}: BatchModeViewProps) {
  const doc = useStudioStore((s) => s);
  const updateBatchItem = useStudioStore((s) => s.updateBatchItem);
  const removeBatchItem = useStudioStore((s) => s.removeBatchItem);
  const updateDoc = useStudioStore((s) => s.updateDoc);

  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  /**
   * Executes batch rendering across all checked (`included`) items and outputs a ZIP or directory.
   *
   * @param mode - `'zip'` triggers an `fflate` archive download; `'directory'` writes directly
   *               into a user-picked folder via `showDirectoryPicker`.
   */
  const runBatch = async (mode: 'zip' | 'directory') => {
    setErrorMsg(null);
    setProgress({ done: 0, total: doc.batchItems.filter((b) => b.included).length });
    try {
      const res = await exportBatchQueue(doc, assets, {
        mode,
        customWallpaper,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      onToast(`Exported ${res.count} items -> ${res.targetName}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Batch export failed');
    } finally {
      setProgress(null);
    }
  };

  return (
    <div
      className="flex flex-1 flex-col overflow-auto p-5"
      style={{ backgroundColor: 'var(--surface-canvas)', color: 'var(--text-primary)' }}
    >
      <div className="mx-auto w-full max-w-5xl space-y-4">
        {/* Queue header & export trigger bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl p-4"
          style={{
            backgroundColor: 'var(--surface-panel)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div>
            <h2 className="text-sm font-semibold">Batch Mockup Queue ({doc.batchItems.length}/100)</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Apply your active background, frame, padding &amp; shadow uniformly across up to 100 screenshots.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Groups ZIP output into fastlane deliver locale/device subfolders when checked */}
            <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={doc.exportPrefs.fastlaneStructure}
                onChange={(e) =>
                  updateDoc((d) => {
                    d.exportPrefs.fastlaneStructure = e.target.checked;
                  })
                }
              />
              <span>fastlane iOS folders</span>
            </label>

            <button
              type="button"
              onClick={onAddFilesClick}
              className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Images</span>
            </button>

            <button
              type="button"
              disabled={Boolean(progress) || doc.batchItems.length === 0}
              onClick={() => void runBatch('zip')}
              className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-45"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-foreground)',
              }}
            >
              <Archive className="h-3.5 w-3.5" />
              <span>
                {progress ? `Rendering ${progress.done}/${progress.total}...` : 'Download ZIP'}
              </span>
            </button>

            {/* Capability-gated native directory writer (`window.showDirectoryPicker`) */}
            {doc.ui.directoryPickerSupported && (
              <button
                type="button"
                disabled={Boolean(progress) || doc.batchItems.length === 0}
                onClick={() => void runBatch('directory')}
                className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--surface-raised)',
                  border: '1px solid var(--border-strong)',
                }}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Save to Folder</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline batch export failure banner (e.g., user aborted folder picker or empty selection) */}
        {errorMsg && (
          <div
            className="rounded-lg p-3 text-xs"
            style={{
              backgroundColor: 'rgba(248, 113, 113, 0.12)',
              border: '1px solid var(--status-danger)',
              color: 'var(--status-danger)',
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Empty dropzone instructions vs per-screenshot card grid */}
        {doc.batchItems.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--surface-panel)',
            }}
          >
            <p className="text-sm font-medium">Drop multiple PNG/JPEG/WebP screenshots anywhere or click Add Images</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Generates standardized App Store / Play Store / Launch Carousel exports via client-side fflate ZIP.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {doc.batchItems.map((item) => (
              <div
                key={item.id}
                className="space-y-2 rounded-xl p-3"
                style={{
                  backgroundColor: 'var(--surface-panel)',
                  border: '1px solid var(--border-hairline)',
                  opacity: item.included ? 1 : 0.55,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="flex min-w-0 items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={item.included}
                      onChange={(e) => updateBatchItem(item.id, { included: e.target.checked })}
                    />
                    <span className="truncate">{item.filename}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => removeBatchItem(item.id)}
                    aria-label="Remove from batch"
                    style={{ color: 'var(--status-danger)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {item.naturalWidth}×{item.naturalHeight} · {item.declaredPpi} PPI
                </div>

                {/* Per-item headline rendered above the framed screenshot during batch export */}
                <input
                  type="text"
                  value={item.caption ?? ''}
                  onChange={(e) => updateBatchItem(item.id, { caption: e.target.value })}
                  placeholder="Optional top headline (e.g. Track MRR automatically)"
                  className="studio-focus h-7 w-full rounded px-2 text-xs"
                  style={{
                    backgroundColor: 'var(--surface-canvas)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
