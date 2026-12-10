import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Code2,
  Command,
  Copy,
  Download,
  Film,
  HelpCircle,
  Layers,
  LayoutGrid,
  Link2,
  Monitor,
  Moon,
  Redo2,
  ShieldCheck,
  Sparkles,
  Sun,
  Undo2,
} from 'lucide-react';
import { findPlatformPreset } from '../state/presets/platforms';
import type { AppMode, StudioDocumentState, UiThemePreference } from '../types/studio';

interface TopActionBarProps {
  isEmbed: boolean;
  mode: AppMode;
  uiTheme: UiThemePreference;
  canUndo: boolean;
  canRedo: boolean;
  zoomUi: 'fit' | number;
  canvasWidth: number;
  canvasHeight: number;
  isPixelExact: boolean;
  exportPrefs: StudioDocumentState['exportPrefs'];
  webpNativeSupported: boolean;
  presetId: string;
  copyState: 'idle' | 'copied' | 'fallback';
  styleLinkCopied: boolean;
  isExporting: boolean;
  batchCount?: number;
  onSetMode: (mode: AppMode) => void;
  onUndo: () => void;
  onRedo: () => void;
  onChangeZoom: (z: 'fit' | number) => void;
  onOpenCanvasPresets: () => void;
  onChangeTheme: (pref: UiThemePreference) => void;
  onCopyStyleLink: () => void;
  onCopy: () => void;
  onDownload: () => void;
  onUpdateExportPrefs: (patch: Partial<StudioDocumentState['exportPrefs']>) => void;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
}

export function TopActionBar({
  isEmbed,
  mode,
  uiTheme,
  canUndo,
  canRedo,
  zoomUi,
  canvasWidth,
  canvasHeight,
  isPixelExact,
  exportPrefs,
  webpNativeSupported,
  presetId,
  copyState,
  styleLinkCopied,
  isExporting,
  batchCount = 0,
  onSetMode,
  onUndo,
  onRedo,
  onChangeZoom,
  onOpenCanvasPresets,
  onChangeTheme,
  onCopyStyleLink,
  onCopy,
  onDownload,
  onUpdateExportPrefs,
  onOpenCommandPalette,
  onOpenShortcuts,
}: TopActionBarProps) {
  const [savePopoverOpen, setSavePopoverOpen] = useState(false);
  const savePopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!savePopoverOpen) return;
    const onDocDown = (e: PointerEvent) => {
      if (savePopoverRef.current && !savePopoverRef.current.contains(e.target as Node)) {
        setSavePopoverOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSavePopoverOpen(false);
    };
    window.addEventListener('pointerdown', onDocDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('pointerdown', onDocDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [savePopoverOpen]);

  const modes: Array<{ id: AppMode; label: string; Icon: typeof LayoutGrid }> = [
    { id: 'screenshot', label: 'Screenshot', Icon: Sparkles },
    { id: 'code', label: 'Code', Icon: Code2 },
    { id: 'multi', label: 'Multi', Icon: LayoutGrid },
    { id: 'batch', label: 'Batch', Icon: Layers },
    { id: 'motion', label: 'Motion', Icon: Film },
  ];

  const activePreset = findPlatformPreset(presetId);

  const availableFormats: Array<{
    id: StudioDocumentState['exportPrefs']['format'];
    label: string;
    note: string;
  }> =
    mode === 'motion'
      ? [
          { id: 'mp4', label: 'MP4 (H.264)', note: 'WebCodecs hardware-stepped' },
          { id: 'webm', label: 'WebM (VP9)', note: 'Open alpha-ready video' },
          { id: 'gif', label: 'Animated GIF', note: '< 3 MB (800px cap, 20fps)' },
        ]
      : mode === 'code'
        ? [
            { id: 'png', label: 'PNG — Retina Lossless', note: 'pHYs DPI embedded' },
            { id: 'webp', label: 'WebP — ~30% Smaller', note: webpNativeSupported ? 'Native/WASM' : 'WASM WebP fallback active' },
            { id: 'svg', label: 'SVG — True Selectable Text', note: 'Crisp vector <tspan>' },
          ]
        : [
            { id: 'png', label: 'PNG — Universal Lossless', note: `${96 * exportPrefs.scale} PPI pHYs DPI` },
            { id: 'webp', label: 'WebP — ~30% Smaller', note: webpNativeSupported ? 'Lossless/Lossy budget' : 'Safari WASM fallback ready' },
            { id: 'jpeg', label: 'JPEG — Matte Flattened', note: 'Smaller photo backdrop' },
          ];

  return (
    <header
      className="relative z-30 flex min-h-[48px] shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-1.5"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderBottom: '1px solid var(--border-hairline)',
      }}
    >
      {/* Left: Brand & Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        {!isEmbed && (
          <a
            href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier"
            target="_blank"
            rel="noopener noreferrer"
            className="studio-focus hidden items-center gap-1.5 pr-1 text-xs font-semibold sm:inline-flex"
            style={{ color: 'var(--text-primary)' }}
          >
            <span
              className="flex h-6 w-6 items-center justify-center rounded-md"
              style={{ backgroundColor: 'var(--surface-raised)', border: '1px solid var(--border-strong)' }}
            >
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--status-success)' }} />
            </span>
            <span>Studio</span>
            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
              by DistriDash
            </span>
          </a>
        )}

        <div
          className="inline-flex items-center rounded-lg p-0.5"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
          role="tablist"
          aria-label="Studio workspace mode"
        >
          {modes.map(({ id, label, Icon }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSetMode(id)}
                className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--surface-raised)' : 'transparent',
                  border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Icon
                  className="h-3.5 w-3.5"
                  style={{ color: active ? 'var(--accent-primary)' : 'currentColor' }}
                />
                <span className="hidden md:inline">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Center: History, Zoom & Density Readout */}
      <div className="hidden items-center gap-1.5 md:flex">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Cmd/Ctrl+Z)"
          aria-label="Undo"
          className="studio-focus inline-flex h-7 w-7 items-center justify-center rounded-md transition disabled:opacity-35"
          style={{ backgroundColor: 'var(--surface-raised)', border: '1px solid var(--border-hairline)', color: 'var(--text-primary)' }}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Cmd/Ctrl+Shift+Z)"
          aria-label="Redo"
          className="studio-focus inline-flex h-7 w-7 items-center justify-center rounded-md transition disabled:opacity-35"
          style={{ backgroundColor: 'var(--surface-raised)', border: '1px solid var(--border-hairline)', color: 'var(--text-primary)' }}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <div
          className="inline-flex items-center rounded-md p-0.5 text-[11px]"
          style={{ backgroundColor: 'var(--surface-canvas)', border: '1px solid var(--border-hairline)' }}
        >
          {(['fit', 1, 2] as const).map((z) => {
            const active = zoomUi === z;
            return (
              <button
                key={String(z)}
                type="button"
                onClick={() => onChangeZoom(z)}
                className="font-mono studio-focus rounded px-1.5 py-0.5"
                style={{
                  backgroundColor: active ? 'var(--surface-raised)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {z === 'fit' ? 'Fit' : `${z * 100}%`}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenCanvasPresets}
          className="font-mono studio-focus inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px]"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <span style={{ color: 'var(--text-primary)' }}>
            {canvasWidth}×{canvasHeight}
          </span>
          <span
            className="rounded px-1 text-[10px]"
            style={{
              backgroundColor: isPixelExact ? 'rgba(52, 211, 153, 0.14)' : 'rgba(74, 158, 255, 0.14)',
              color: isPixelExact ? 'var(--status-success)' : 'var(--accent-primary)',
            }}
          >
            {isPixelExact ? `Pixel-Exact ${exportPrefs.scale}×` : 'Lanczos3'}
          </span>
        </button>
      </div>

      {/* Right: Theme, Shortcuts, Style Link, Copy & Split Save */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Command Palette (Cmd/Ctrl+K)"
          className="studio-focus hidden h-8 items-center gap-1 rounded-md px-2 text-xs sm:inline-flex"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <Command className="h-3 w-3" />
          <span className="font-mono text-[11px]">K</span>
        </button>

        {!isEmbed && (
          <button
            type="button"
            onClick={() => {
              const order: UiThemePreference[] = ['dark', 'light', 'system'];
              const next = order[(order.indexOf(uiTheme) + 1) % order.length] ?? 'dark';
              onChangeTheme(next);
            }}
            title={`Workspace theme: ${uiTheme} (click to cycle Dark / Light / System)`}
            aria-label="Switch workspace theme"
            className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-md"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {uiTheme === 'dark' ? (
              <Moon className="h-3.5 w-3.5" />
            ) : uiTheme === 'light' ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Monitor className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onCopyStyleLink}
          title="Copy Style Link (#hash presets share cleanly with teammates)"
          className="studio-focus hidden h-8 items-center gap-1 rounded-md px-2 text-xs font-medium lg:inline-flex"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: styleLinkCopied ? 'var(--status-success)' : 'var(--text-secondary)',
          }}
        >
          <Link2 className="h-3.5 w-3.5" />
          <span>{styleLinkCopied ? 'Copied!' : 'Style Link'}</span>
        </button>

        <button
          type="button"
          disabled={mode === 'batch'}
          onClick={() => {
            setSavePopoverOpen(false);
            onCopy();
          }}
          title={mode === 'batch' ? 'Copy disabled in Batch Queue mode' : 'Copy PNG to clipboard (Cmd/Ctrl+C)'}
          className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition disabled:opacity-40"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-strong)',
            color: copyState === 'copied' ? 'var(--status-success)' : 'var(--text-primary)',
          }}
        >
          {copyState === 'copied' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{copyState === 'copied' ? 'Copied' : 'Copy'}</span>
        </button>

        <div ref={savePopoverRef} className="relative flex items-stretch">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => {
              setSavePopoverOpen(false);
              onDownload();
            }}
            title="Export active file (Cmd/Ctrl+S)"
            className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-l-md px-2.5 text-xs font-semibold transition hover:opacity-95 disabled:opacity-60"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {isExporting
                ? 'Exporting…'
                : mode === 'batch'
                  ? `Batch ZIP (${batchCount})`
                  : `${exportPrefs.format.toUpperCase()} · ${exportPrefs.scale}×`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSavePopoverOpen((p) => !p)}
            aria-expanded={savePopoverOpen}
            aria-label="Export settings"
            className="studio-focus inline-flex h-8 w-7 items-center justify-center rounded-r-md"
            style={{
              backgroundColor: 'var(--accent-primary-hover)',
              borderLeft: '1px solid rgba(255,255,255,0.2)',
              color: 'var(--accent-foreground)',
            }}
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>

          {savePopoverOpen && (
            <div
              className="absolute top-full right-0 z-50 mt-2 w-80 space-y-3 rounded-xl p-3.5 shadow-2xl"
              style={{
                backgroundColor: 'var(--surface-popover)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Export Resolution</span>
                <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {canvasWidth * exportPrefs.scale}×{canvasHeight * exportPrefs.scale} ({96 * exportPrefs.scale} PPI)
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1 rounded-lg p-1" style={{ backgroundColor: 'var(--surface-canvas)' }}>
                {([1, 2, 3, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onUpdateExportPrefs({ scale: s })}
                    className="h-7 rounded text-xs font-semibold"
                    style={{
                      backgroundColor: exportPrefs.scale === s ? 'var(--surface-raised)' : 'transparent',
                      border: exportPrefs.scale === s ? '1px solid var(--accent-primary)' : '1px solid transparent',
                      color: exportPrefs.scale === s ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {s}×
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold">Format</div>
                {availableFormats.map((fmt) => {
                  const active = exportPrefs.format === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => onUpdateExportPrefs({ format: fmt.id })}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs"
                      style={{
                        backgroundColor: active ? 'var(--surface-raised)' : 'transparent',
                        border: active ? '1px solid var(--accent-primary)' : '1px solid var(--border-hairline)',
                      }}
                    >
                      <div>
                        <div className="font-semibold">{fmt.label}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {fmt.note}
                        </div>
                      </div>
                      {active && <Check className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />}
                    </button>
                  );
                })}
              </div>

              {exportPrefs.format === 'webp' && (
                <div className="space-y-2 border-t pt-2 text-xs" style={{ borderColor: 'var(--border-hairline)' }}>
                  <label className="flex items-center justify-between">
                    <span>Lossless WebP (~30% smaller)</span>
                    <input
                      type="checkbox"
                      checked={exportPrefs.webpLossless}
                      onChange={(e) => onUpdateExportPrefs({ webpLossless: e.target.checked })}
                    />
                  </label>
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--text-secondary)' }}>Max Byte Budget (KB)</span>
                    <input
                      type="number"
                      min={0}
                      step={100}
                      value={exportPrefs.targetMaxBytes ? Math.round(exportPrefs.targetMaxBytes / 1000) : 0}
                      onChange={(e) =>
                        onUpdateExportPrefs({
                          targetMaxBytes: Math.max(0, Number(e.target.value) * 1000),
                        })
                      }
                      className="font-mono h-7 w-20 rounded px-2 text-right text-xs"
                      style={{ backgroundColor: 'var(--surface-raised)', border: '1px solid var(--border-strong)' }}
                    />
                  </div>
                </div>
              )}

              {mode !== 'motion' && mode !== 'code' && (
                <div className="space-y-1.5 border-t pt-2 text-xs" style={{ borderColor: 'var(--border-hairline)' }}>
                  <label className="flex items-center justify-between">
                    <span>Transparent Backdrop Cutout</span>
                    <input
                      type="checkbox"
                      disabled={Boolean(activePreset.requireNoAlpha)}
                      checked={exportPrefs.transparentBackground}
                      onChange={(e) => onUpdateExportPrefs({ transparentBackground: e.target.checked })}
                    />
                  </label>
                  <label className="flex items-center justify-between">
                    <span>Store 24-bit RGB (No Alpha)</span>
                    <input
                      type="checkbox"
                      checked={exportPrefs.noAlpha24Bit}
                      onChange={(e) =>
                        onUpdateExportPrefs({
                          noAlpha24Bit: e.target.checked,
                          transparentBackground: e.target.checked ? false : exportPrefs.transparentBackground,
                        })
                      }
                    />
                  </label>
                </div>
              )}

              <div className="border-t pt-2 text-[11px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}>
                Zero watermarks · Posting to X or Reddit?{' '}
                <a
                  href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Track MRR on DistriDash →
                </a>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-md"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
