/**
 * @module TopBar
 *
 * Role in app pipeline:
 *   Top navigation and primary command header for Carousel Studio.
 *   Exposes global deck actions (`Try Example`, Undo/Redo, Platform Preset switcher,
 *   `Images → PDF` modal trigger, JSON backup export/import, light/dark UI toggle) and
 *   the split Export button (`PDF` or `ZIP`) with a target-format configuration popover.
 *
 * Inputs / Outputs:
 *   - Reads `deck`, `brandKits`, and `ui.exportProgress` from `useCarouselStore`.
 *   - Reads Zundo temporal stack lengths (`pastStates`, `futureStates`) for Undo/Redo affordances.
 *   - Emits `onExportPrimary(mode)` to `App.tsx` and `onToggleTheme()` for workspace theme updates.
 *
 * Critical Invariants & Gotchas:
 *   - `data-embed-hide` on the left logo link allows the DistriDash embed host bridge to hide
 *     redundant branding when rendered inside an iframe (`?embed=1`).
 *   - Hidden `<input type="file">` clears `e.target.value = ''` after selection so importing the
 *     exact same `.json` backup file twice still fires React's `onChange`.
 *   - Export dropdown closes both on outside `mousedown` (checked via `menuRef.current.contains`)
 *     and on `Escape` key press.
 */

import {
  ArrowLeft,
  ArrowRight,
  Download,
  FileJson,
  ImagePlus,
  Moon,
  Redo2,
  Sparkles,
  Sun,
  Undo2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { estimatePdfSizeMb, triggerBrowserDownload } from '../engine/exporter';
import { PLATFORM_SPECS, getPlatformSpec } from '../presets/platforms';
import { parseBackupJson, serializeBackupJson } from '../state/persistence';
import { useCarouselStore } from '../state/store';

/** Props accepted by {@link TopBar}. */
interface TopBarProps {
  /** Invoked by the split export button or dropdown targets to start a local PDF or ZIP export. */
  onExportPrimary: (mode: 'pdf' | 'zip') => void;
  /** Disables the primary export trigger and switches button copy to `current/total` progress. */
  isExporting: boolean;
  /** Current workspace UI chrome theme (`'dark'` or `'light'`), distinct from slide brand colors. */
  uiTheme: 'dark' | 'light';
  /** Toggles the studio workspace theme between light and dark modes. */
  onToggleTheme: () => void;
}

/**
 * Sticky-style top studio command bar hosting platform ratio switching, history controls,
 * JSON backup utilities, and the primary zero-watermark export split menu.
 */
export function TopBar({
  onExportPrimary,
  isExporting,
  uiTheme,
  onToggleTheme,
}: TopBarProps) {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const exportProgress = useCarouselStore((s) => s.ui.exportProgress);
  const setPlatform = useCarouselStore((s) => s.setPlatform);
  const setDeck = useCarouselStore((s) => s.setDeck);
  const setUi = useCarouselStore((s) => s.setUi);
  const restoreBackup = useCarouselStore((s) => s.restoreBackup);
  const loadExampleDeck = useCarouselStore((s) => s.loadExampleDeck);

  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  // Snapshot Zundo undo/redo availability; updates alongside `deck`/`brandKits` store subscriptions.
  const canUndo = useCarouselStore.temporal.getState().pastStates.length > 0;
  const canRedo = useCarouselStore.temporal.getState().futureStates.length > 0;

  const spec = getPlatformSpec(deck.platformId);
  // Exporter always falls back to slide 0 if all slides are hidden, so clamp count >= 1 for size estimates.
  const visibleCount = Math.max(1, deck.slides.filter((s) => !s.hidden).length);
  const estPdfMb = estimatePdfSizeMb(visibleCount);

  // Dismiss the export options popover when clicking outside its container or pressing Escape.
  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, []);

  /** Serializes current deck and all local brand kits into a portable JSON snapshot download. */
  const handleDownloadBackup = () => {
    const json = serializeBackupJson(deck, brandKits);
    triggerBrowserDownload(
      new Blob([json], { type: 'application/json' }),
      'carousel-studio-backup.json'
    );
  };

  /** Parses an uploaded `.json` backup file and replaces store deck/brand-kits when valid. */
  const handleImportBackup = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseBackupJson(await file.text());
    if (parsed) restoreBackup(parsed.deck, parsed.brandKits);
  };

  return (
    <header className="relative z-30 border-b border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2.5 px-4 sm:px-6">
        {/* Left: All Tools + Title + Try Example + Undo/Redo */}
        <div className="flex shrink-0 items-center gap-2">
          <a
            data-embed-hide
            href="/tools"
            title="Back to all free DistriDash tools"
            className="studio-focus inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-[11px] font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
          >
            <ArrowLeft className="h-3 w-3 shrink-0" />
            <span className="hidden xl:inline">Tools</span>
          </a>

          {/* `data-embed-hide` lets host embed scripts suppress redundant brand badge inside iframes */}
          <a
            data-embed-hide
            href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=carousel_maker"
            target="_blank"
            rel="noopener noreferrer"
            className="studio-focus flex shrink-0 items-center gap-2 rounded-lg py-1 pr-0.5 whitespace-nowrap"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-xs font-black text-white shadow-xs">
              C
            </span>
            <div className="hidden leading-tight sm:block">
              <div className="whitespace-nowrap text-xs font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                Carousel Studio
              </div>
              <div className="whitespace-nowrap text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                Zero Watermark
              </div>
            </div>
          </a>

          <button
            type="button"
            onClick={loadExampleDeck}
            className="studio-focus inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100/80 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>Try Example</span>
          </button>

          <div className="hidden shrink-0 items-center gap-0.5 border-l border-zinc-200 pl-1.5 sm:flex dark:border-zinc-800">
            <button
              type="button"
              disabled={!canUndo}
              onClick={() => useCarouselStore.temporal.getState().undo()}
              title="Undo (Cmd/Ctrl+Z)"
              aria-label="Undo"
              className="studio-focus rounded-md p-1.5 text-zinc-500 transition hover:bg-zinc-100 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={() => useCarouselStore.temporal.getState().redo()}
              title="Redo (Cmd/Ctrl+Shift+Z)"
              aria-label="Redo"
              className="studio-focus rounded-md p-1.5 text-zinc-500 transition hover:bg-zinc-100 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Clean 2026 Platform Preset Switcher */}
        <div
          className="studio-scroll hidden min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl border border-zinc-200 bg-zinc-100/80 p-1 lg:flex dark:border-zinc-800 dark:bg-zinc-900"
          role="group"
          aria-label="Platform preset switcher"
        >
          {PLATFORM_SPECS.map((p) => {
            const active = deck.platformId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPlatform(p.id)}
                title={p.label}
                className={`studio-focus shrink-0 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                {p.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Right: Utilities & Primary Export */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setUi({ imageToPdfOpen: true })}
            title="Bundle existing PNG/JPG images into a LinkedIn PDF"
            className="studio-focus hidden h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 md:inline-flex dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <ImagePlus className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <span>Images → PDF</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadBackup}
            title="Download Deck + Brand Kits (.json)"
            aria-label="Export JSON backup"
            className="studio-focus hidden h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition hover:bg-zinc-50 xl:inline-flex dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
          >
            <FileJson className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            title="Restore Deck + Brand Kits (.json)"
            aria-label="Import JSON backup"
            className="studio-focus hidden h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition hover:bg-zinc-50 xl:inline-flex dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
          {/* Hidden file input triggered programmatically; cleared after import to allow same-file re-selection */}
          <input
            id="top-import-json"
            name="top-import-json"
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void handleImportBackup(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={onToggleTheme}
            title="Switch workspace UI theme"
            aria-label="Switch workspace UI theme"
            className="studio-focus flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
          >
            {uiTheme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          {/* Split export button: left half exports platform default format; right chevron opens format menu */}
          <div className="relative flex shrink-0 items-center" ref={menuRef}>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => onExportPrimary(spec.defaultExportFormat)}
              className="studio-focus inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-l-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isExporting && exportProgress
                  ? `${exportProgress.current}/${exportProgress.total}`
                  : spec.defaultExportFormat === 'pdf'
                    ? 'Export PDF'
                    : 'Export ZIP'}
              </span>
            </button>
            <button
              type="button"
              aria-label="Export options"
              aria-expanded={exportMenuOpen}
              onClick={() => setExportMenuOpen((v) => !v)}
              className="studio-focus flex h-8 items-center rounded-r-lg border-l border-indigo-500 bg-indigo-600 px-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
            >
              ▾
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-zinc-200 bg-white p-3 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                  <span>Export Targets ({spec.width}×{spec.height})</span>
                  <span className="font-mono-num text-[10px] text-emerald-600 dark:text-emerald-400">
                    0 Watermarks
                  </span>
                </div>

                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      onExportPrimary('pdf');
                    }}
                    className="flex w-full items-center justify-between rounded-lg bg-zinc-50 px-2.5 py-2 text-left text-xs transition hover:bg-zinc-100 dark:bg-zinc-950 dark:hover:bg-zinc-800"
                  >
                    <div>
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                        LinkedIn Multi-Page PDF
                      </div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                        2× JPEG 0.92 · ~{estPdfMb} MB (&lt;100 MB cap)
                      </div>
                    </div>
                    <span className="font-mono-num text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                      PDF
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      onExportPrimary('zip');
                    }}
                    className="flex w-full items-center justify-between rounded-lg bg-zinc-50 px-2.5 py-2 text-left text-xs transition hover:bg-zinc-100 dark:bg-zinc-950 dark:hover:bg-zinc-800"
                  >
                    <div>
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                        Slides Image ZIP ({spec.width}px)
                      </div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                        Exact {spec.width}×{spec.height} for IG / X replies
                      </div>
                    </div>
                    <span className="font-mono-num text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                      ZIP
                    </span>
                  </button>

                  {/* ZIP raster encoder toggle: JPEG for smaller IG uploads vs lossless PNG for X/UI graphics */}
                  <div className="flex items-center justify-between pt-1 text-[11px]">
                    <span className="text-zinc-500 dark:text-zinc-400">ZIP Format</span>
                    <div className="flex gap-1">
                      {(['jpeg', 'png'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() =>
                            setDeck((d) => {
                              d.zipImageFormat = fmt;
                            })
                          }
                          className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase ${
                            deck.zipImageFormat === fmt
                              ? 'bg-indigo-600 text-white'
                              : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {fmt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <a
                    href="https://distridash.com/?utm_source=tools&utm_medium=export_popover&utm_campaign=carousel_maker"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 flex items-center justify-between border-t border-zinc-200 pt-2 text-[11px] font-semibold text-indigo-600 hover:underline dark:border-zinc-800 dark:text-indigo-400"
                  >
                    <span>Track carousel revenue on DistriDash</span>
                    <ArrowRight className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
