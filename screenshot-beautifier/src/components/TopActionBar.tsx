/**
 * @module TopActionBar
 * Persistent top studio header housing mode tabs, undo/redo history, zoom controls,
 * resolution/sampling telemetry, theme switching, Style Link sharing, Copy, and Export popover.
 *
 * Role in app pipeline:
 * - Mounted once at the top of `App.tsx` across all five Studio modes (`screenshot`, `code`,
 *   `multi`, `batch`, `motion`).
 * - Reflects derived canvas metrics (`canvasWidth`, `canvasHeight`, `isPixelExact`) computed
 *   by `computeSubjectLayout` in `App.tsx`, and delegates mutations back through callbacks.
 *
 * Critical Invariants & Gotchas:
 * - When `isEmbed === true` (`?embed=1`), the external DistriDash brand link and workspace theme
 *   switcher are hidden because the host page controls surrounding chrome and syncs `uiTheme`
 *   via `subscribeToParentTheme`.
 * - Export format options (`availableFormats`) dynamically adapt per `mode`, and `requireNoAlpha`
 *   presets (such as App Store / Google Play) lock `transparentBackground` off while `noAlpha24Bit`
 *   mutually clears `transparentBackground` when checked.
 * - Export resolution label displays `canvasWidth * scale × canvasHeight * scale` at `96 * scale` PPI
 *   matching the PNG `pHYs` chunk metadata written by `exportPipeline`.
 */
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Code2,
  Command,
  Copy,
  Download,
  Film,
  FolderOpen,
  HelpCircle,
  Layers,
  LayoutGrid,
  Link2,
  MessageSquareQuote,
  Monitor,
  Moon,
  Redo2,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Undo2,
} from 'lucide-react';
import { findPlatformPreset } from '../state/presets/platforms';
import { buildAccessibleAltText, estimateExportPayload } from '../engine/exportPipeline';
import type {
  AppMode,
  BackgroundConfig,
  FrameStyle,
  HeaderOverlayConfig,
  StudioDocumentState,
  UiThemePreference,
} from '../types/studio';

/** Props for {@link TopActionBar}. */
interface TopActionBarProps {
  /** True when embedded via `?embed=1`; suppresses redundant branding and theme switcher. */
  isEmbed: boolean;
  /** Current workspace mode controlling mode tabs, copy availability, and export formats. */
  mode: AppMode;
  /** User or parent-bridged theme preference (`'dark' | 'light' | 'system'`). */
  uiTheme: UiThemePreference;
  /** True when `useStudioStore.temporal` has at least one undoable state snapshot. */
  canUndo: boolean;
  /** True when `useStudioStore.temporal` has at least one redoable future state snapshot. */
  canRedo: boolean;
  /** Stage preview zoom setting (`'fit'` auto-scales to viewport; `1` = 100%, `2` = 200%). */
  zoomUi: 'fit' | number;
  /** Logical 1× canvas width in pixels from `computeSubjectLayout`. */
  canvasWidth: number;
  /** Logical 1× canvas height in pixels from `computeSubjectLayout`. */
  canvasHeight: number;
  /** True when the active subject renders 1:1 with source pixels at the chosen export scale. */
  isPixelExact: boolean;
  /** Current export settings (`format`, `scale`, `webpLossless`, alpha & byte-budget flags). */
  exportPrefs: StudioDocumentState['exportPrefs'];
  /** Whether the browser supports native `canvas.toBlob('image/webp')` vs WASM fallback. */
  webpNativeSupported: boolean;
  /** Active platform preset ID (`doc.canvas.presetId`), used to enforce `requireNoAlpha`. */
  presetId: string;
  /** Active backdrop surface mode used for pre-export compressed byte estimation. */
  backgroundMode: BackgroundConfig['mode'];
  /** Active subject hardware/window frame used when seeding social Alt Text. */
  frameStyle: FrameStyle;
  /** Poster header overlay config seeded into Alt Text suggestions. */
  header?: HeaderOverlayConfig;
  /** Extracted screenshot OCR text (when available) seeded into Alt Text Helper. */
  ocrText?: string;
  /** Active code snippet window title for code mode Alt Text generation. */
  codeTitle?: string;
  /** Transient clipboard copy button state (`'idle' | 'copied' | 'fallback'`). */
  copyState: 'idle' | 'copied' | 'fallback';
  /** True briefly after `#hash` style URL is copied to clipboard. */
  styleLinkCopied: boolean;
  /** Disables download button and shows progress text while rendering an export. */
  isExporting: boolean;
  /** Count of checked items in `doc.batchItems` shown on the Batch ZIP download button. */
  batchCount?: number;
  /** Switches active workspace mode (`setMode` in store). */
  onSetMode: (mode: AppMode) => void;
  /** Steps backward one atomic state in `zundo` temporal history. */
  onUndo: () => void;
  /** Steps forward one atomic state in `zundo` temporal history. */
  onRedo: () => void;
  /** Updates stage zoom level (`'fit' | 1 | 2`). */
  onChangeZoom: (z: 'fit' | number) => void;
  /** Switches `RightInspector` to the `'layout'` tab to pick platform canvas dimensions. */
  onOpenCanvasPresets: () => void;
  /** Cycles `ui.uiTheme` (`dark` -> `light` -> `system`). */
  onChangeTheme: (pref: UiThemePreference) => void;
  /** Serializes style preset state into URL `#hash` and copies the shareable link. */
  onCopyStyleLink: () => void;
  /** Exports complete scene + embedded custom images into a single `.studio.json` project file. */
  onExportProject?: () => void;
  /** Opens a local `.studio.json` file picker to restore a saved launch project. */
  onImportProjectClick?: () => void;
  /** Opens Candy Jar (`G`) live Style Gallery modal. */
  onOpenCandyJar?: () => void;
  /** Renders crisp PNG and copies to clipboard (with download fallback on permission block). */
  onCopy: () => void;
  /** Triggers primary download for active mode (single image, vector SVG, batch ZIP, or motion). */
  onDownload: () => void;
  /** Merges partial settings into `doc.exportPrefs`. */
  onUpdateExportPrefs: (patch: Partial<StudioDocumentState['exportPrefs']>) => void;
  /** Opens `CommandPalette` (`⌘K / Ctrl+K`). */
  onOpenCommandPalette: () => void;
  /** Opens `ShortcutsModal` (`?`). */
  onOpenShortcuts: () => void;
}

/**
 * Persistent top toolbar orchestrating workspace switching, history, zoom, and export controls.
 */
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
  backgroundMode,
  frameStyle,
  header,
  ocrText,
  codeTitle,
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
  onExportProject,
  onImportProjectClick,
  onOpenCandyJar,
  onCopy,
  onDownload,
  onUpdateExportPrefs,
  onOpenCommandPalette,
  onOpenShortcuts,
}: TopActionBarProps) {
  const [savePopoverOpen, setSavePopoverOpen] = useState(false);
  const [altTextDraft, setAltTextDraft] = useState('');
  const [altCopied, setAltCopied] = useState(false);
  const savePopoverRef = useRef<HTMLDivElement | null>(null);

  const sizeEstimate = estimateExportPayload({
    canvasWidth,
    canvasHeight,
    exportPrefs,
    backgroundMode,
  });

  const handleSeedAltText = () => {
    setAltTextDraft(
      buildAccessibleAltText({
        header,
        frameStyle,
        mode,
        ocrText,
        codeTitle,
      })
    );
  };

  const handleCopyAltText = async () => {
    const text =
      altTextDraft.trim() ||
      buildAccessibleAltText({ header, frameStyle, mode, ocrText, codeTitle });
    setAltTextDraft(text);
    await navigator.clipboard?.writeText(text).catch(() => {});
    setAltCopied(true);
    window.setTimeout(() => setAltCopied(false), 1800);
  };

  // Dismiss the export settings popover on outside pointerdown or Escape key.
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
    { id: 'post', label: 'Post / Review', Icon: MessageSquareQuote },
    { id: 'appstore', label: 'App Store', Icon: Smartphone },
    { id: 'code', label: 'Code', Icon: Code2 },
    { id: 'multi', label: 'Multi', Icon: LayoutGrid },
    { id: 'batch', label: 'Batch', Icon: Layers },
    { id: 'motion', label: 'Motion', Icon: Film },
  ];

  const activePreset = findPlatformPreset(presetId);

  // Mode-tailored export format choices shown inside the split Save popover.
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
      {/* Left: Back to Tools, Brand & Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        {!isEmbed && (
          <a
            href="/tools"
            title="Back to all free DistriDash tools"
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition hover:opacity-90"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ArrowLeft className="h-3 w-3" />
            <span className="hidden sm:inline">Tools</span>
          </a>
        )}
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

        {/* Stage viewport zoom switcher (`Fit`, `100%`, `200%`) */}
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

        {/* Clickable logical resolution & sampling fidelity indicator (`Pixel-Exact` vs `Lanczos3`) */}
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

        {/* Workspace theme toggle omitted in `?embed=1` mode where parent iframe dictates theme */}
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

        {/* Split primary export button + configuration popover */}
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
              {/* Output physical pixel dimensions & embedded PNG pHYs PPI */}
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Export Resolution</span>
                <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {canvasWidth * exportPrefs.scale}×{canvasHeight * exportPrefs.scale} ({96 * exportPrefs.scale} PPI)
                </span>
              </div>

              {/* Export scale multiplier selector (1× = 96 PPI through 4× = 384 PPI) */}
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

              {/* Format picker filtered by active Studio mode */}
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

              {/* WebP-specific lossless toggle and iterative byte-size budget (converted KB -> bytes) */}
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

              {/* Alpha channel controls (locked off when `requireNoAlpha` store compliance preset is active) */}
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
                          // Flattening to 24-bit RGB is mutually exclusive with transparent backdrop output.
                          transparentBackground: e.target.checked ? false : exportPrefs.transparentBackground,
                        })
                      }
                    />
                  </label>
                </div>
              )}

              {/* Pre-Export Byte Size Estimator + Platform Upload Guards */}
              {mode !== 'motion' && mode !== 'batch' && (
                <div
                  className="space-y-1.5 rounded-lg border p-2 text-[11px]"
                  style={{
                    backgroundColor: 'var(--surface-canvas)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Estimated Export Weight</span>
                    <span className="font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {sizeEstimate.formattedSize}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {sizeEstimate.guards.map((g) => (
                      <span
                        key={g.id}
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor:
                            g.status === 'over'
                              ? 'rgba(239, 68, 68, 0.16)'
                              : g.status === 'warn'
                                ? 'rgba(245, 158, 11, 0.16)'
                                : 'rgba(52, 211, 153, 0.14)',
                          color:
                            g.status === 'over'
                              ? 'var(--status-danger)'
                              : g.status === 'warn'
                                ? 'var(--status-warning)'
                                : 'var(--status-success)',
                        }}
                      >
                        {g.label} {g.status === 'over' ? 'Over' : g.status === 'warn' ? 'Near' : 'OK'}
                      </span>
                    ))}
                  </div>
                  {sizeEstimate.advice && (
                    <p className="text-[10px] leading-snug" style={{ color: 'var(--status-warning)' }}>
                      {sizeEstimate.advice}
                    </p>
                  )}
                </div>
              )}

              {/* X / Social Alt Text Helper (1,000-char limit seeded from Headline + OCR) */}
              {mode !== 'motion' && mode !== 'batch' && (
                <div className="space-y-1.5 border-t pt-2 text-xs" style={{ borderColor: 'var(--border-hairline)' }}>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Alt Text ({altTextDraft.length}/1000)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSeedAltText}
                        className="text-[10px] font-medium hover:underline"
                        style={{ color: 'var(--accent-primary)' }}
                      >
                        Auto-Fill
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyAltText()}
                        className="text-[10px] font-medium hover:underline"
                        style={{ color: altCopied ? 'var(--status-success)' : 'var(--text-primary)' }}
                      >
                        {altCopied ? 'Copied!' : 'Copy Alt'}
                      </button>
                    </div>
                  </div>
                  <textarea
                    id="studio-alt-text-helper"
                    name="altTextHelper"
                    rows={2}
                    maxLength={1000}
                    value={altTextDraft}
                    onChange={(e) => setAltTextDraft(e.target.value)}
                    placeholder="Click Auto-Fill to compose accessible alt text from your headline & shot…"
                    aria-label="Accessible image alt text"
                    className="studio-focus w-full resize-none rounded p-1.5 text-[11px] leading-snug"
                    style={{
                      backgroundColor: 'var(--surface-canvas)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onCopyStyleLink}
                    className="inline-flex items-center gap-1 font-medium hover:underline"
                    style={{ color: styleLinkCopied ? 'var(--status-success)' : 'var(--accent-primary)' }}
                  >
                    <Link2 className="h-3 w-3" />
                    <span>{styleLinkCopied ? 'Copied!' : 'Style Link'}</span>
                  </button>
                  {onExportProject && (
                    <button
                      type="button"
                      onClick={() => {
                        setSavePopoverOpen(false);
                        onExportProject();
                      }}
                      className="inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Save className="h-3 w-3" />
                      <span>Save Project</span>
                    </button>
                  )}
                  {onImportProjectClick && (
                    <button
                      type="button"
                      onClick={() => {
                        setSavePopoverOpen(false);
                        onImportProjectClick();
                      }}
                      className="inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>Open Project</span>
                    </button>
                  )}
                </div>
                {onOpenCandyJar && (
                  <button
                    type="button"
                    onClick={() => {
                      setSavePopoverOpen(false);
                      onOpenCandyJar();
                    }}
                    className="font-medium hover:underline"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    Styles (G)
                  </button>
                )}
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
