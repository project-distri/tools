/**
 * @module AppStoreModeView
 *
 * Interactive 3–10 slide App Store & Google Play Launch Set Studio (`doc.mode === 'appstore'`).
 * Renders all slides side-by-side so users immediately verify seamless flowing backdrops and
 * synchronized headline horizons, edit per-slide copy & screenshots, and export Apple/Google
 * compliant 24-bit no-alpha PNGs in a single Fastlane `.zip`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FlipHorizontal2,
  Plus,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  APPSTORE_SET_THEMES,
  APPSTORE_SIZE_PRESETS,
  buildFlowingPanoramaCanvas,
  exportAppStoreSetZip,
  renderAppStoreSlideToCanvas,
  resolveAppStoreBackground,
  resolveAppStoreSlideDimensions,
} from '../engine/appStoreSet';
import { triggerDownload } from '../engine/exportPipeline';
import type { LoadedAssetEntry } from '../engine/renderer2d';
import { createDefaultAppStoreSetState, useStudioStore } from '../state/store';
import type { AppStoreSetState, AppStoreSizePresetId } from '../types/studio';

interface AppStoreModeViewProps {
  assets: Map<string, LoadedAssetEntry>;
  customWallpaper: CanvasImageSource | null;
  onPickSlideImage: (slideIndex: number) => void;
  onToast: (msg: string) => void;
}

/** Single synchronized slide preview tile backed by offscreen canvas composition. */
function SlidePreviewCard({
  set,
  slideIndex,
  assets,
  customWallpaper,
  panoramaCanvas,
  active,
  onSelect,
  onUpload,
  onMoveLeft,
  onMoveRight,
  onDelete,
  canDelete,
}: {
  set: AppStoreSetState;
  slideIndex: number;
  assets: Map<string, LoadedAssetEntry>;
  customWallpaper: CanvasImageSource | null;
  panoramaCanvas: HTMLCanvasElement | null;
  active: boolean;
  onSelect: () => void;
  onUpload: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  onDelete: () => void;
  canDelete: boolean;
}) {
  const doc = useStudioStore((s) => s);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { width, height } = resolveAppStoreSlideDimensions(set.sizePresetId, set.landscape);

  const displayW = set.landscape ? 300 : Math.round((width / height) * 340);
  const displayH = set.landscape ? Math.round((height / width) * 300) : 340;
  const previewScale = Math.max(0.14, (displayW * 1.5) / Math.max(1, width));

  useEffect(() => {
    const target = canvasRef.current;
    if (!target) return;
    const rendered = renderAppStoreSlideToCanvas(set, doc, slideIndex, assets, previewScale, {
      customWallpaper,
      panoramaCanvas,
    });
    if (!rendered) return;
    if (target.width !== rendered.width) target.width = rendered.width;
    if (target.height !== rendered.height) target.height = rendered.height;
    const ctx = target.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(rendered, 0, 0);
    }
  }, [set, doc, slideIndex, assets, customWallpaper, panoramaCanvas, previewScale]);

  return (
    <div
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className="group relative flex shrink-0 cursor-pointer flex-col overflow-hidden rounded-xl transition"
      style={{
        width: `${displayW}px`,
        border: active ? '2px solid var(--accent-primary)' : '1px solid var(--border-strong)',
        backgroundColor: 'var(--surface-panel)',
        boxShadow: active ? '0 0 0 3px rgba(99, 102, 241, 0.22)' : '0 10px 28px rgba(0,0,0,0.22)',
      }}
    >
      <div className="relative overflow-hidden" style={{ width: `${displayW}px`, height: `${displayH}px` }}>
        <canvas ref={canvasRef} className="block h-full w-full" />

        {/* Slide Index Chip */}
        <span
          className="absolute top-2 left-2 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold"
          style={{
            backgroundColor: active ? 'var(--accent-primary)' : 'rgba(9, 10, 15, 0.72)',
            color: '#FFFFFF',
          }}
        >
          #{slideIndex + 1}
        </span>

        {/* Quick Hover Toolbar */}
        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
          <button
            type="button"
            title="Move Left"
            disabled={slideIndex === 0}
            onClick={(e) => {
              e.stopPropagation();
              onMoveLeft();
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded bg-black/70 text-white disabled:opacity-35"
          >
            <ArrowLeft className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Move Right"
            disabled={slideIndex >= set.slides.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              onMoveRight();
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded bg-black/70 text-white disabled:opacity-35"
          >
            <ArrowRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Upload screenshot for this slide"
            onClick={(e) => {
              e.stopPropagation();
              onUpload();
            }}
            className="inline-flex h-6 items-center gap-1 rounded bg-black/75 px-1.5 text-[10px] font-medium text-white"
          >
            <Upload className="h-3 w-3" />
          </button>
          {canDelete && (
            <button
              type="button"
              title="Remove slide"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded bg-red-600/85 text-white"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Multi-slide App Store & Play Store horizontal studio replacing single stage when active.
 */
export function AppStoreModeView({
  assets,
  customWallpaper,
  onPickSlideImage,
  onToast,
}: AppStoreModeViewProps) {
  const doc = useStudioStore((s) => s);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const set = doc.appStoreSet ?? createDefaultAppStoreSetState();
  const [exporting, setExporting] = useState(false);

  const patchSet = (patch: Partial<AppStoreSetState>) =>
    updateDoc((d) => {
      d.appStoreSet = { ...(d.appStoreSet ?? createDefaultAppStoreSetState()), ...patch };
    });

  const dims = resolveAppStoreSlideDimensions(set.sizePresetId, set.landscape);
  const activeIndex = Math.max(0, Math.min(set.slides.length - 1, set.activeSlideIndex));
  const activeSlide = set.slides[activeIndex] ?? set.slides[0]!;

  // Cache flowing panorama backdrop strip once across all N visible preview tiles
  const panoramaCanvas = useMemo(() => {
    if (!set.flowingBackdrop || set.slides.length <= 1) return null;
    const bg = resolveAppStoreBackground(set, doc.background);
    return buildFlowingPanoramaCanvas(set, bg, customWallpaper);
  }, [set, doc.background, customWallpaper]);

  const handleMoveSlide = (from: number, to: number) => {
    if (to < 0 || to >= set.slides.length) return;
    updateDoc((d) => {
      const s = d.appStoreSet ?? createDefaultAppStoreSetState();
      const nextSlides = [...s.slides];
      const [moved] = nextSlides.splice(from, 1);
      if (moved) nextSlides.splice(to, 0, moved);
      s.slides = nextSlides;
      s.activeSlideIndex = to;
      d.appStoreSet = s;
    });
  };

  const handleExportZip = async () => {
    setExporting(true);
    try {
      const res = await exportAppStoreSetZip(set, doc, assets, customWallpaper);
      triggerDownload(res.blob, `distridash-${set.sizePresetId}-slides.zip`);
      onToast(`Exported ${res.count} store-compliant ${res.width}×${res.height} PNGs (.zip)`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--surface-canvas)' }}
    >
      {/* Top App Store Studio Control Strip */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs"
        style={{
          backgroundColor: 'var(--surface-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Smartphone className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
            <span>Launch Slide Set ({set.slides.length})</span>
          </span>

          <select
            value={set.sizePresetId}
            onChange={(e) => patchSet({ sizePresetId: e.target.value as AppStoreSizePresetId })}
            aria-label="App Store target display size"
            className="studio-focus h-7 rounded-md px-2 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            {APPSTORE_SIZE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.width}×{p.height})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => patchSet({ landscape: !set.landscape })}
            title="Toggle Portrait / Landscape orientation"
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px]"
            style={{
              backgroundColor: set.landscape ? 'var(--accent-primary)' : 'var(--surface-raised)',
              border: '1px solid var(--border-hairline)',
              color: set.landscape ? 'var(--accent-foreground)' : 'var(--text-secondary)',
            }}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
            <span>{set.landscape ? 'Landscape' : 'Portrait'}</span>
          </button>

          {/* Synchronized Theme Swatches */}
          <div className="flex items-center gap-1">
            {APPSTORE_SET_THEMES.map((theme) => {
              const active = set.styleId === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  title={theme.name}
                  onClick={() =>
                    patchSet({
                      styleId: theme.id,
                      textColor: theme.textColor,
                      subColor: theme.subColor,
                    })
                  }
                  className="studio-focus h-6 w-6 rounded-md transition hover:scale-105"
                  style={{
                    background: theme.swatchCss,
                    outline: active ? '2px solid var(--accent-primary)' : '1px solid var(--border-strong)',
                    outlineOffset: active ? '1px' : '0px',
                  }}
                />
              );
            })}
            <button
              type="button"
              onClick={() => patchSet({ styleId: 'custom' })}
              className="studio-focus h-6 rounded-md px-2 text-[10px] font-medium"
              style={{
                backgroundColor: set.styleId === 'custom' ? 'var(--accent-primary)' : 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
                color: set.styleId === 'custom' ? 'var(--accent-foreground)' : 'var(--text-secondary)',
              }}
              title="Use your active Studio backdrop from the Inspector"
            >
              Custom
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={set.flowingBackdrop}
              onChange={(e) => patchSet({ flowingBackdrop: e.target.checked })}
            />
            <span>Flowing Panorama</span>
          </label>

          <div className="inline-flex rounded-md p-0.5" style={{ backgroundColor: 'var(--surface-canvas)', border: '1px solid var(--border-hairline)' }}>
            {(['bleed', 'fit'] as const).map((dm) => (
              <button
                key={dm}
                type="button"
                onClick={() => patchSet({ deviceMode: dm })}
                className="rounded px-2 py-0.5 text-[10px] font-medium capitalize"
                style={{
                  backgroundColor: set.deviceMode === dm ? 'var(--accent-primary)' : 'transparent',
                  color: set.deviceMode === dm ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                }}
              >
                Device: {dm}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-md p-0.5" style={{ backgroundColor: 'var(--surface-canvas)', border: '1px solid var(--border-hairline)' }}>
            {(['top', 'bottom'] as const).map((tp) => (
              <button
                key={tp}
                type="button"
                onClick={() => patchSet({ textPlacement: tp })}
                className="rounded px-2 py-0.5 text-[10px] font-medium capitalize"
                style={{
                  backgroundColor: set.textPlacement === tp ? 'var(--surface-raised)' : 'transparent',
                  color: set.textPlacement === tp ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                Text {tp}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={set.slides.length >= 10}
            onClick={() => {
              updateDoc((d) => {
                const s = d.appStoreSet ?? createDefaultAppStoreSetState();
                if (s.slides.length >= 10) return;
                s.slides.push({
                  id: `app-slide-${Date.now().toString(36)}`,
                  assetId: 'sample-mobile',
                  headline: `Feature Slide ${s.slides.length + 1}`,
                  subhead: 'Highlight what converts trial signups.',
                });
                s.activeSlideIndex = s.slides.length - 1;
                d.appStoreSet = s;
              });
            }}
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium disabled:opacity-40"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Slide</span>
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportZip()}
            className="studio-focus inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[11px] font-semibold transition hover:opacity-95 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Rendering ZIP…' : `Export ZIP (${dims.width}×${dims.height})`}</span>
          </button>
        </div>
      </div>

      {/* Horizontal Continuous Preview Gallery */}
      <div
        className="studio-scroll flex flex-1 items-center overflow-x-auto px-6 py-5"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(128, 128, 144, 0.14) 1px, transparent 0)',
          backgroundSize: '20px 20px',
        }}
      >
        <div className="mx-auto flex items-center gap-3">
          {set.slides.map((sl, idx) => (
            <SlidePreviewCard
              key={sl.id}
              set={set}
              slideIndex={idx}
              assets={assets}
              customWallpaper={customWallpaper}
              panoramaCanvas={panoramaCanvas}
              active={idx === activeIndex}
              onSelect={() => patchSet({ activeSlideIndex: idx })}
              onUpload={() => onPickSlideImage(idx)}
              onMoveLeft={() => handleMoveSlide(idx, idx - 1)}
              onMoveRight={() => handleMoveSlide(idx, idx + 1)}
              canDelete={set.slides.length > 3}
              onDelete={() => {
                updateDoc((d) => {
                  const s = d.appStoreSet ?? createDefaultAppStoreSetState();
                  if (s.slides.length <= 3) return;
                  s.slides = s.slides.filter((_, i) => i !== idx);
                  s.activeSlideIndex = Math.max(0, Math.min(s.slides.length - 1, s.activeSlideIndex));
                  d.appStoreSet = s;
                });
              }}
            />
          ))}
        </div>
      </div>

      {/* Bottom Selected Slide Editor Deck */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs"
        style={{
          backgroundColor: 'var(--surface-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] font-semibold">
            Slide #{activeIndex + 1} / {set.slides.length}
          </span>
          <button
            type="button"
            onClick={() => onPickSlideImage(activeIndex)}
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Upload className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
            <span>Replace Slide Screenshot</span>
          </button>
        </div>

        <div className="grid flex-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={activeSlide.headline}
            onChange={(e) => {
              const val = e.target.value;
              updateDoc((d) => {
                const s = d.appStoreSet ?? createDefaultAppStoreSetState();
                if (s.slides[activeIndex]) {
                  s.slides[activeIndex]!.headline = val;
                }
                d.appStoreSet = s;
              });
            }}
            placeholder="Bold 1–3 line feature headline"
            aria-label="App Store slide headline"
            className="studio-focus h-8 rounded-md px-2.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          <input
            type="text"
            value={activeSlide.subhead}
            onChange={(e) => {
              const val = e.target.value;
              updateDoc((d) => {
                const s = d.appStoreSet ?? createDefaultAppStoreSetState();
                if (s.slides[activeIndex]) {
                  s.slides[activeIndex]!.subhead = val;
                }
                d.appStoreSet = s;
              });
            }}
            placeholder="Supporting subheadline"
            aria-label="App Store slide subheadline"
            className="studio-focus h-8 rounded-md px-2.5 text-xs"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          <label className="inline-flex items-center gap-1">
            <span>Size</span>
            <input
              type="range"
              min={75}
              max={135}
              value={Math.round(set.fontScale * 100)}
              onChange={(e) => patchSet({ fontScale: Number(e.target.value) / 100 })}
            />
          </label>
          <input
            type="color"
            value={set.textColor}
            title="Headline Ink Color"
            onChange={(e) => patchSet({ textColor: e.target.value })}
            className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
          />
          <input
            type="color"
            value={set.subColor}
            title="Subheadline Ink Color"
            onChange={(e) => patchSet({ subColor: e.target.value })}
            className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
          />
        </div>
      </div>
    </div>
  );
}
