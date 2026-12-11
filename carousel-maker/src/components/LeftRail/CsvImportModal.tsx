/**
 * @module CsvImportModal
 *
 * Role in app pipeline:
 *   Bulk spreadsheet-to-carousel importer modal supporting pasted CSV text or uploaded `.csv`
 *   files. Live-parses rows via `parseCsvToSlides` (`engine/parsers.ts`) and replaces the active
 *   deck slides when submitted.
 *
 * Inputs / Outputs:
 *   - Reads `ui.csvModalOpen` from `useCarouselStore`.
 *   - Dispatches `replaceSlides(previewSlides)` and closes modal via `setUi({ csvModalOpen: false })`.
 *
 * Critical Invariants & Gotchas:
 *   - Expected column headers handled by `parseCsvToSlides`: `archetype, eyebrow, headline, body, stat, url`.
 *   - File input clears `e.target.value = ''` after reading `file.text()` so re-uploading an edited
 *     `.csv` file with the same path still fires React's `onChange`.
 */

import { Upload, X } from 'lucide-react';
import { useState } from 'react';
import { parseCsvToSlides } from '../../engine/parsers';
import { SAMPLE_CSV_OUTLINE } from '../../presets/starterDeck';
import { useCarouselStore } from '../../state/store';

/**
 * Modal dialog for converting structured CSV rows into carousel slides.
 */
export function CsvImportModal() {
  const open = useCarouselStore((s) => s.ui.csvModalOpen);
  const replaceSlides = useCarouselStore((s) => s.replaceSlides);
  const setUi = useCarouselStore((s) => s.setUi);
  const [csv, setCsv] = useState(SAMPLE_CSV_OUTLINE);

  if (!open) return null;

  // Live-parse CSV buffer on every edit to show accurate slide count and gate submit readiness.
  const previewSlides = parseCsvToSlides(csv);

  /** Reads a local `.csv` file as UTF-8 text into the modal editor textarea. */
  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setCsv(await file.text());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div
        className="w-full max-w-xl rounded-2xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--surface-panel)',
          border: '1px solid var(--border-strong)',
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold">CSV-to-Carousel Bulk Importer</h2>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Supports headers: <code className="font-mono-num">archetype, eyebrow, headline, body, stat, url</code>
            </p>
          </div>
          <button
            type="button"
            aria-label="Close CSV modal"
            onClick={() => setUi({ csvModalOpen: false })}
            className="rounded-lg p-1.5 hover:opacity-80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label
          className="mb-3 flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px dashed var(--border-strong)',
          }}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Upload .CSV File</span>
          {/* Reset file input value so selecting the same updated CSV filename triggers onChange */}
          <input
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>

        <textarea
          rows={9}
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          className="font-mono-num studio-focus w-full resize-none rounded-xl p-3 text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        />

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs" style={{ color: 'var(--status-success)' }}>
            Parsed <strong>{previewSlides.length}</strong> slides
          </span>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setUi({ csvModalOpen: false })}
              className="rounded-lg px-3 py-1.5 text-xs font-medium"
              style={{ backgroundColor: 'var(--surface-raised)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={previewSlides.length === 0}
              onClick={() => {
                replaceSlides(previewSlides);
                setUi({ csvModalOpen: false });
              }}
              className="rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-foreground)',
              }}
            >
              Import CSV Deck
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
