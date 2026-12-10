import {
  Download,
  FileJson,
  ImagePlus,
  Moon,
  Redo2,
  Sun,
  Undo2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PLATFORM_SPECS, getPlatformSpec } from '../presets/platforms';
import { serializeBackupJson, parseBackupJson } from '../state/persistence';
import { useCarouselStore } from '../state/store';
import { estimatePdfSizeMb, triggerBrowserDownload } from '../engine/exporter';

interface TopBarProps {
  onExportPrimary: (mode: 'pdf' | 'zip') => void;
  isExporting: boolean;
  uiTheme: 'dark' | 'light';
  onToggleTheme: () => void;
}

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

  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const canUndo = useCarouselStore.temporal.getState().pastStates.length > 0;
  const canRedo = useCarouselStore.temporal.getState().futureStates.length > 0;

  const spec = getPlatformSpec(deck.platformId);
  const visibleCount = Math.max(1, deck.slides.filter((s) => !s.hidden).length);
  const estPdfMb = estimatePdfSizeMb(visibleCount);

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

  const handleDownloadBackup = () => {
    const json = serializeBackupJson(deck, brandKits);
    triggerBrowserDownload(
      new Blob([json], { type: 'application/json' }),
      'carousel-studio-backup.json'
    );
  };

  const handleImportBackup = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseBackupJson(text);
    if (parsed) {
      restoreBackup(parsed.deck, parsed.brandKits);
    }
  };

  return (
    <header
      className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Left Brand + Undo/Redo */}
      <div className="flex items-center gap-2">
        <a
          data-embed-hide
          href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=carousel_maker"
          target="_blank"
          rel="noopener noreferrer"
          className="studio-focus flex items-center gap-2 rounded-md px-1.5 py-1 text-xs font-bold tracking-tight"
          style={{ color: 'var(--text-primary)' }}
        >
          <span
            className="flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-black"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
            }}
          >
            C
          </span>
          <span className="hidden sm:inline">Carousel Studio</span>
        </a>

        <div
          className="hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium lg:inline-flex"
          style={{
            backgroundColor: 'var(--surface-raised)',
            color: 'var(--status-success)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <span>No Watermark · 100% Free</span>
        </div>

        <div className="ml-1 flex items-center gap-0.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => useCarouselStore.temporal.getState().undo()}
            title="Undo (Cmd/Ctrl+Z)"
            aria-label="Undo"
            className="studio-focus rounded-md p-1.5 transition hover:opacity-80 disabled:opacity-30"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={() => useCarouselStore.temporal.getState().redo()}
            title="Redo (Cmd/Ctrl+Shift+Z)"
            aria-label="Redo"
            className="studio-focus rounded-md p-1.5 transition hover:opacity-80 disabled:opacity-30"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Center 2026 Platform Preset Switcher */}
      <div
        className="studio-scroll flex max-w-[46vw] items-center gap-1 overflow-x-auto rounded-lg p-1"
        role="group"
        aria-label="Platform preset switcher"
        style={{
          backgroundColor: 'var(--surface-canvas)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        {PLATFORM_SPECS.map((p) => {
          const active = deck.platformId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setPlatform(p.id)}
              title={p.label}
              className="studio-focus shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition"
              style={{
                backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
                color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
              }}
            >
              {p.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Right Tools & Split Export */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setUi({ imageToPdfOpen: true })}
          title="Bundle existing PNG/JPG images into a LinkedIn PDF"
          className="studio-focus hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition hover:opacity-90 md:inline-flex"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          <ImagePlus className="h-3.5 w-3.5" />
          <span>Images → PDF</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadBackup}
          title="Download Deck + Brand Kits (.json)"
          aria-label="Export JSON backup"
          className="studio-focus hidden h-8 items-center rounded-lg px-2 text-xs transition hover:opacity-90 xl:inline-flex"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <FileJson className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => jsonInputRef.current?.click()}
          title="Restore Deck + Brand Kits (.json)"
          aria-label="Import JSON backup"
          className="studio-focus hidden h-8 items-center rounded-lg px-2 text-xs transition hover:opacity-90 xl:inline-flex"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <Upload className="h-3.5 w-3.5" />
        </button>
        <input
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
          className="studio-focus flex h-8 w-8 items-center justify-center rounded-lg transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          {uiTheme === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
        </button>

        {/* Primary Export Split Button */}
        <div className="relative flex items-center" ref={menuRef}>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => onExportPrimary(spec.defaultExportFormat)}
            className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-l-lg px-3 text-xs font-semibold transition hover:opacity-95 disabled:opacity-60"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
            }}
          >
            <Download className="h-3.5 w-3.5" />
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
            className="studio-focus flex h-8 items-center rounded-r-lg border-l border-white/20 px-1.5 text-xs font-semibold transition hover:opacity-95"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
            }}
          >
            ▾
          </button>

          {exportMenuOpen && (
            <div
              className="absolute right-0 top-10 z-50 w-68 rounded-xl p-3 shadow-2xl"
              style={{
                backgroundColor: 'var(--surface-popover)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold">
                <span>Export Targets ({spec.width}×{spec.height})</span>
                <span className="font-mono-num text-[10px]" style={{ color: 'var(--status-success)' }}>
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
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--surface-raised)' }}
                >
                  <div>
                    <div className="font-semibold">LinkedIn Multi-Page PDF</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      2× JPEG 0.92 · ~{estPdfMb} MB (&lt;100 MB cap)
                    </div>
                  </div>
                  <span className="text-[10px] font-mono-num">PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportPrimary('zip');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--surface-raised)' }}
                >
                  <div>
                    <div className="font-semibold">Slides Image ZIP ({spec.width}px)</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      Exact {spec.width}×{spec.height} for IG / X replies
                    </div>
                  </div>
                  <span className="text-[10px] font-mono-num">ZIP</span>
                </button>

                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>ZIP Slide Format</span>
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
                        className="rounded px-2 py-0.5 text-[10px] font-medium uppercase"
                        style={{
                          backgroundColor:
                            deck.zipImageFormat === fmt
                              ? 'var(--accent-primary)'
                              : 'var(--surface-raised)',
                          color:
                            deck.zipImageFormat === fmt
                              ? 'var(--accent-foreground)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
