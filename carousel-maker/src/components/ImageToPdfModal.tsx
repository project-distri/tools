/**
 * @module ImageToPdfModal
 *
 * Role in app pipeline:
 *   Standalone local utility modal ("Images → LinkedIn PDF Converter") triggered from `TopBar`.
 *   Lets users upload existing PNG/JPG slides created in Figma, Canva, or Instagram, reorder
 *   or prune them, choose target PDF page dimensions, and bundle them locally into a multi-page
 *   LinkedIn-compatible PDF via `bundleImagesToLinkedInPdf`.
 *
 * Inputs / Outputs:
 *   - Reads/writes `ui.imageToPdfOpen` from `useCarouselStore`.
 *   - Reads `FileList` images into local Base64 data URLs (`fileToBase64DataUrl`).
 *   - Calls `onBundledToast(filename, sizeBytes, slideCount)` after triggering browser download.
 *
 * Critical Invariants & Gotchas:
 *   - Batch selection caps at 50 files per upload (`slice(0, 50)`) and ignores non-`image/*` MIME files
 *     to prevent browser OOM while decoding/re-encoding 2× Canvas JPEG pages in `exporter.ts`.
 *   - `bundleImagesToLinkedInPdf` fits each image using aspect-preserving containment inside either
 *     `1080×1350` (`linkedin-4x5`), `1080×1080` (`universal-1x1`), or the first image's native pixels.
 *   - File input resets `e.target.value = ''` after reading so the same image set can be re-selected.
 */

import { ArrowDown, ArrowUp, FileDown, Trash2, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { bundleImagesToLinkedInPdf, triggerBrowserDownload } from '../engine/exporter';
import { fileToBase64DataUrl } from '../state/persistence';
import { useCarouselStore } from '../state/store';

/** In-memory representation of a queued slide raster image before PDF bundling. */
interface DroppedImg {
  /** Locally generated unique list key for stable React reconciliation during reordering. */
  id: string;
  /** Original uploaded filename shown in the ordered queue list. */
  name: string;
  /** Base64-encoded image data URL decoded by `bundleImagesToLinkedInPdf`. */
  dataUrl: string;
}

/** Props accepted by {@link ImageToPdfModal}. */
interface ImageToPdfModalProps {
  /** Notifies `App.tsx` to display `PostExportToast` after the bundled PDF download triggers. */
  onBundledToast: (filename: string, sizeBytes: number, slideCount: number) => void;
}

/**
 * Modal dialog for converting an ordered batch of external PNG/JPG slide images
 * into a multi-page LinkedIn PDF completely inside the browser.
 */
export function ImageToPdfModal({ onBundledToast }: ImageToPdfModalProps) {
  const open = useCarouselStore((s) => s.ui.imageToPdfOpen);
  const setUi = useCarouselStore((s) => s.setUi);
  const [items, setItems] = useState<DroppedImg[]>([]);
  const [targetMode, setTargetMode] = useState<'linkedin-4x5' | 'universal-1x1' | 'native'>('linkedin-4x5');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  /**
   * Filters selected files to `image/*`, caps batch size at 50 to avoid Canvas memory spikes,
   * converts each file to a Base64 data URL, and appends to the ordered slide list.
   */
  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    const loaded: DroppedImg[] = [];
    for (const file of Array.from(fileList).slice(0, 50)) {
      if (!file.type.startsWith('image/')) continue;
      const dataUrl = await fileToBase64DataUrl(file);
      loaded.push({
        id: `img-${Date.now()}-${Math.random()}`,
        name: file.name,
        dataUrl,
      });
    }
    setItems((prev) => [...prev, ...loaded]);
  };

  /** Shifts an image one position up (`dir = -1`) or down (`dir = 1`) with bounds clamping. */
  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const copy = [...items];
    const [picked] = copy.splice(idx, 1);
    if (picked) copy.splice(target, 0, picked);
    setItems(copy);
  };

  /** Renders queued images into a multi-page jsPDF document, downloads it, and closes the modal. */
  const handleBundle = async () => {
    if (items.length === 0) return;
    setBusy(true);
    try {
      const blob = await bundleImagesToLinkedInPdf({
        imagesDataUrls: items.map((i) => i.dataUrl),
        targetMode,
      });
      const filename = `carousel-bundled-${items.length}-slides.pdf`;
      triggerBrowserDownload(blob, filename);
      setUi({ imageToPdfOpen: false });
      onBundledToast(filename, blob.size, items.length);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div
        className="w-full max-w-lg rounded-2xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--surface-panel)',
          border: '1px solid var(--border-strong)',
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold">Images → LinkedIn PDF Converter</h2>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Drop existing Instagram / Figma PNGs or JPEGs and bundle into one crisp multi-page PDF locally.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Image to PDF converter"
            onClick={() => setUi({ imageToPdfOpen: false })}
            className="rounded-lg p-1.5 hover:opacity-80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label
          className="mb-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl py-4 text-xs font-medium"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px dashed var(--border-strong)',
          }}
        >
          <Upload className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
          <span>Select PNG / JPG Slides (up to 50)</span>
          {/* Reset input value post-read so selecting additional copies of a file still triggers onChange */}
          <input
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </label>

        {items.length > 0 && (
          <div className="studio-scroll mb-3 max-h-52 space-y-1.5 overflow-y-auto pr-1">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono-num text-[10px] opacity-60">#{idx + 1}</span>
                  <img src={item.dataUrl} alt="" className="h-7 w-7 rounded object-cover" />
                  <span className="truncate text-[11px]">{item.name}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => move(idx, -1)} className="rounded p-1 hover:bg-white/10">
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button type="button" onClick={() => move(idx, 1)} className="rounded p-1 hover:bg-white/10">
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setItems((p) => p.filter((x) => x.id !== item.id))}
                    className="rounded p-1 text-rose-400 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mb-4 flex items-center justify-between text-xs">
          <span style={{ color: 'var(--text-secondary)' }}>Output Page Fit</span>
          <select
            aria-label="Output PDF page dimensions"
            value={targetMode}
            onChange={(e) => setTargetMode(e.target.value as typeof targetMode)}
            className="h-8 rounded-lg px-2 text-xs"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-strong)',
            }}
          >
            <option value="linkedin-4x5">LinkedIn 4:5 (1080×1350)</option>
            <option value="universal-1x1">Universal Square (1080×1080)</option>
            <option value="native">First Image Native Size</option>
          </select>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setUi({ imageToPdfOpen: false })}
            className="rounded-lg px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--surface-raised)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={items.length === 0 || busy}
            onClick={handleBundle}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
            }}
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>{busy ? 'Bundling PDF...' : `Bundle ${items.length} Images to PDF`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
