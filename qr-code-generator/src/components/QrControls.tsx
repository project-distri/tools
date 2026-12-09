import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Hash,
  ImagePlus,
  Link2,
  Palette,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  CORNER_STYLE_OPTIONS,
  DOT_STYLE_OPTIONS,
  QR_COLOR_PRESETS,
  UTM_SURFACE_PRESETS,
} from '../data/presets';
import { evaluateQrScannability } from '../lib/contrast';
import { readLogoFileToDataUrl } from '../lib/logoLoader';
import { sanitizeUtmTag, type UrlBuildResult } from '../lib/urlBuilder';
import type {
  ExportPngSize,
  LogoMode,
  MarginPreset,
  QrStyleConfig,
  UtmConfig,
  UtmSurfacePreset,
} from '../types/qr';

export type QrEditorTab = 'link' | 'style';

interface QrControlsProps {
  activeTab: QrEditorTab;
  destinationUrl: string;
  utm: UtmConfig;
  style: QrStyleConfig;
  exportSize: ExportPngSize;
  downloadFilename: string;
  urlResult: UrlBuildResult;
  onTabChange: (tab: QrEditorTab) => void;
  onDestinationUrlChange: (val: string) => void;
  onUtmChange: (next: UtmConfig) => void;
  onStyleChange: (next: QrStyleConfig) => void;
  onExportSizeChange: (size: ExportPngSize) => void;
  onFilenameChange: (name: string) => void;
  onDownload: (ext: 'svg' | 'png') => void;
}

export function QrControls({
  activeTab,
  destinationUrl,
  utm,
  style,
  exportSize,
  downloadFilename,
  urlResult,
  onTabChange,
  onDestinationUrlChange,
  onUtmChange,
  onStyleChange,
  onExportSizeChange,
  onFilenameChange,
  onDownload,
}: QrControlsProps) {
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scannability = evaluateQrScannability(
    style.fgColor,
    style.fgColor2,
    style.fgGradientEnabled,
    style.bgColor
  );

  const handleLogoFile = async (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    try {
      const dataUrl = await readLogoFileToDataUrl(file);
      onStyleChange({
        ...style,
        logoMode: 'uploaded',
        uploadedLogoDataUrl: dataUrl,
      });
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Could not read logo.');
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleLogoFile(e.target.files?.[0]);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleLogoFile(e.dataTransfer.files?.[0]);
  };

  const applySurfacePreset = (preset: UtmSurfacePreset) => {
    onUtmChange({
      ...utm,
      enabled: true,
      source: preset.source,
      medium: preset.medium,
      content: preset.content,
    });
  };

  const tabs: Array<{ id: QrEditorTab; label: string; icon: typeof Link2 }> = [
    { id: 'link', label: 'Link & UTMs', icon: Link2 },
    { id: 'style', label: 'Style & Logo', icon: Palette },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/75">
      {/* Clean 2-Tab Switcher */}
      <div className="border-b border-zinc-100 px-4 pt-3.5 pb-3 dark:border-zinc-800">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-950">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="p-4 sm:p-5">
        {activeTab === 'link' ? (
          <div className="space-y-4">
            {/* Destination URL */}
            <div className="space-y-1.5">
              <label
                htmlFor="qr-url-input"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Destination URL
              </label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  id="qr-url-input"
                  name="qrDestinationUrl"
                  type="text"
                  inputMode="url"
                  spellCheck={false}
                  value={destinationUrl}
                  onChange={(e) => onDestinationUrlChange(e.target.value)}
                  placeholder="https://yourdomain.com/launch"
                  className={`w-full rounded-xl border bg-zinc-50/70 py-2.5 pr-8 pl-9 font-mono text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:bg-white focus:ring-2 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950 ${
                    urlResult.error
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20 dark:border-rose-700'
                      : 'border-zinc-200 focus:border-indigo-500 focus:ring-indigo-500/20 dark:border-zinc-800 dark:focus:border-indigo-500'
                  }`}
                />
                {destinationUrl && (
                  <button
                    type="button"
                    onClick={() => onDestinationUrlChange('')}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    aria-label="Clear URL"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {urlResult.error && (
                <p className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{urlResult.error}</span>
                </p>
              )}

              {urlResult.isValid && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    {urlResult.hasAutoProtocol ? 'Auto https://' : 'Valid URL'}
                  </span>
                  {urlResult.preservedQueryKeys.length > 0 && (
                    <span className="rounded-md bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-medium text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                      Query preserved
                    </span>
                  )}
                  {urlResult.hasHash && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 font-mono text-[11px] font-medium text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                      <Hash className="h-2.5 w-2.5" />
                      {urlResult.hashValue}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Built-in UTM Tracking Panel */}
            <div className="rounded-xl border border-zinc-200/90 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Tag className="h-3.5 w-3.5 text-indigo-500" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Add UTM Tracking
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Track scans from slides, flyers, or videos
                    </div>
                  </div>
                </div>

                <label className="relative inline-flex cursor-pointer items-center">
                  <input
                    id="utm-toggle"
                    name="utmEnabled"
                    type="checkbox"
                    aria-label="Enable UTM tracking"
                    checked={utm.enabled}
                    onChange={(e) => onUtmChange({ ...utm, enabled: e.target.checked })}
                    className="peer sr-only"
                  />
                  <div className="h-5 w-9 rounded-full bg-zinc-300 transition peer-checked:bg-indigo-600 dark:bg-zinc-700" />
                  <div className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition peer-checked:translate-x-4" />
                </label>
              </div>

              {utm.enabled && (
                <div className="mt-3.5 space-y-3 border-t border-zinc-200/80 pt-3 dark:border-zinc-800">
                  <div>
                    <span className="mb-1.5 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      Quick Presets
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {UTM_SURFACE_PRESETS.map((preset) => {
                        const active =
                          utm.source === preset.source &&
                          utm.medium === preset.medium &&
                          utm.content === preset.content;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => applySurfacePreset(preset)}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                              active
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                                : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:text-zinc-100'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="qr-utm-campaign"
                        className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                      >
                        Campaign (utm_campaign)
                      </label>
                      <input
                        id="qr-utm-campaign"
                        name="utmCampaign"
                        type="text"
                        value={utm.campaign}
                        onChange={(e) => onUtmChange({ ...utm, campaign: e.target.value })}
                        placeholder="e.g. saas-conf-2026"
                        className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="qr-utm-source"
                        className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                      >
                        Source (utm_source)
                      </label>
                      <input
                        id="qr-utm-source"
                        name="utmSource"
                        type="text"
                        value={utm.source}
                        onChange={(e) => onUtmChange({ ...utm, source: e.target.value })}
                        placeholder="e.g. conference"
                        className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="qr-utm-medium"
                        className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                      >
                        Medium (utm_medium)
                      </label>
                      <input
                        id="qr-utm-medium"
                        name="utmMedium"
                        type="text"
                        value={utm.medium}
                        onChange={(e) => onUtmChange({ ...utm, medium: e.target.value })}
                        placeholder="e.g. slides"
                        className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="qr-utm-content"
                        className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                      >
                        Placement (utm_content)
                      </label>
                      <input
                        id="qr-utm-content"
                        name="utmContent"
                        type="text"
                        value={utm.content}
                        onChange={(e) => onUtmChange({ ...utm, content: e.target.value })}
                        placeholder="e.g. qr_slide"
                        className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  </div>

                  {(utm.source || utm.medium || utm.campaign || utm.content) && (
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      {sanitizeUtmTag(utm.source) && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
                          source={sanitizeUtmTag(utm.source)}
                        </span>
                      )}
                      {sanitizeUtmTag(utm.medium) && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
                          medium={sanitizeUtmTag(utm.medium)}
                        </span>
                      )}
                      {sanitizeUtmTag(utm.campaign) && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
                          campaign={sanitizeUtmTag(utm.campaign)}
                        </span>
                      )}
                      {sanitizeUtmTag(utm.content) && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-indigo-600 dark:bg-zinc-900 dark:text-indigo-400">
                          content={sanitizeUtmTag(utm.content)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Color Presets */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Color Theme
                </span>
                {scannability.warning && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                    <AlertTriangle className="h-3 w-3" />
                    Low scan contrast
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                {QR_COLOR_PRESETS.map((preset) => {
                  const active =
                    style.fgColor.toLowerCase() === preset.fgColor.toLowerCase() &&
                    style.bgColor.toLowerCase() === preset.bgColor.toLowerCase() &&
                    style.fgGradientEnabled === preset.fgGradientEnabled;

                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onStyleChange({
                          ...style,
                          fgColor: preset.fgColor,
                          fgGradientEnabled: preset.fgGradientEnabled,
                          fgColor2: preset.fgColor2,
                          bgColor: preset.bgColor,
                        })
                      }
                      title={preset.name}
                      aria-label={`Apply ${preset.name} colors`}
                      className={`relative flex h-9 w-full items-center justify-center rounded-xl border transition ${
                        active
                          ? 'border-indigo-500 ring-2 ring-indigo-500/35'
                          : 'border-zinc-300 hover:scale-105 dark:border-zinc-700'
                      }`}
                      style={{ backgroundColor: preset.bgColor }}
                    >
                      <span
                        className="h-4 w-4 rounded-md"
                        style={{
                          background: preset.fgGradientEnabled
                            ? `linear-gradient(135deg, ${preset.fgColor}, ${preset.fgColor2})`
                            : preset.fgColor,
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Color Pickers */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="qr-fg-color"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Foreground
                </label>
                <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                  <input
                    id="qr-fg-color"
                    name="qrFgColor"
                    type="color"
                    value={style.fgColor}
                    onChange={(e) => onStyleChange({ ...style, fgColor: e.target.value })}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                    {style.fgColor}
                  </span>
                </div>
              </div>

              {style.fgGradientEnabled && (
                <div>
                  <label
                    htmlFor="qr-fg-color-2"
                    className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                  >
                    Gradient End
                  </label>
                  <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                    <input
                      id="qr-fg-color-2"
                      name="qrFgColor2"
                      type="color"
                      value={style.fgColor2}
                      onChange={(e) => onStyleChange({ ...style, fgColor2: e.target.value })}
                      className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                      {style.fgColor2}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="qr-bg-color"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Background
                </label>
                <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                  <input
                    id="qr-bg-color"
                    name="qrBgColor"
                    type="color"
                    value={style.bgColor}
                    onChange={(e) => onStyleChange({ ...style, bgColor: e.target.value })}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                    {style.bgColor}
                  </span>
                </div>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={style.fgGradientEnabled}
                onChange={(e) =>
                  onStyleChange({ ...style, fgGradientEnabled: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="text-xs text-zinc-700 dark:text-zinc-300">
                Use gradient foreground
              </span>
            </label>

            {/* Dot Style */}
            <div>
              <span className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Dot Style
              </span>
              <div className="grid grid-cols-5 gap-1.5">
                {DOT_STYLE_OPTIONS.map((dot) => (
                  <button
                    key={dot.id}
                    type="button"
                    onClick={() => onStyleChange({ ...style, dotType: dot.id })}
                    className={`rounded-xl border px-2 py-1.5 text-[11px] font-medium transition ${
                      style.dotType === dot.id
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-900'
                    }`}
                  >
                    {dot.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Corners, Margin, Export Resolution */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Corners
                </span>
                <div className="flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  {CORNER_STYLE_OPTIONS.map((corner) => {
                    const active = style.cornerSquareType === corner.square;
                    return (
                      <button
                        key={corner.id}
                        type="button"
                        onClick={() =>
                          onStyleChange({
                            ...style,
                            cornerSquareType: corner.square,
                            cornerDotType: corner.dot,
                          })
                        }
                        className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                          active
                            ? 'bg-indigo-600 text-white'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                        }`}
                      >
                        {corner.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Quiet Margin
                </span>
                <div className="flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  {(['compact', 'standard', 'print'] as MarginPreset[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onStyleChange({ ...style, marginPreset: m })}
                      className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-medium capitalize transition ${
                        style.marginPreset === m
                          ? 'bg-indigo-600 text-white'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                      }`}
                    >
                      {m === 'standard' ? 'Standard' : m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2">
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  PNG Export Size
                </span>
                <div className="flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  {([512, 1024, 2048] as ExportPngSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onExportSizeChange(sz)}
                      className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                        exportSize === sz
                          ? 'bg-indigo-600 text-white'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                      }`}
                    >
                      {sz} × {sz} px
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Center Logo */}
            <div className="border-t border-zinc-100 pt-3.5 dark:border-zinc-800">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Center Logo
                </span>
                <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  {(
                    [
                      ['none', 'None'],
                      ['sample', 'Sample'],
                      ['uploaded', 'Upload'],
                    ] as Array<[LogoMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        if (mode === 'uploaded' && !style.uploadedLogoDataUrl) {
                          fileInputRef.current?.click();
                          return;
                        }
                        onStyleChange({ ...style, logoMode: mode });
                      }}
                      className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition ${
                        style.logoMode === mode
                          ? 'bg-indigo-600 text-white'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <input
                ref={fileInputRef}
                id="qr-logo-file"
                name="qrLogoFile"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleFileInputChange}
                className="hidden"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-3 transition ${
                  isDragging
                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                    : 'border-zinc-300 bg-zinc-50/70 dark:border-zinc-700 dark:bg-zinc-950/60'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {style.uploadedLogoDataUrl ? (
                    <img
                      src={style.uploadedLogoDataUrl}
                      alt="Uploaded QR center logo"
                      className="h-9 w-9 rounded-lg border border-zinc-200 bg-white object-contain p-0.5 dark:border-zinc-700"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-400 dark:border-zinc-700 dark:bg-zinc-900">
                      <ImagePlus className="h-4 w-4" />
                    </div>
                  )}
                  <div>
                    <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      {style.uploadedLogoDataUrl ? 'Custom logo ready' : 'Drop logo here'}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      PNG, SVG, JPG or WebP
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    {style.uploadedLogoDataUrl ? 'Replace' : 'Browse'}
                  </button>
                  {style.uploadedLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        onStyleChange({
                          ...style,
                          uploadedLogoDataUrl: '',
                          logoMode: 'none',
                        })
                      }
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-rose-600 dark:hover:bg-zinc-800 dark:hover:text-rose-400"
                      aria-label="Remove uploaded logo"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {logoError && (
                <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{logoError}</p>
              )}

              {style.logoMode !== 'none' && (
                <div className="mt-2.5 flex items-center gap-3">
                  <label
                    htmlFor="qr-logo-scale"
                    className="shrink-0 text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                  >
                    Logo Size ({Math.round(style.logoScale * 100)}%)
                  </label>
                  <input
                    id="qr-logo-scale"
                    name="qrLogoScale"
                    type="range"
                    min="0.2"
                    max="0.4"
                    step="0.02"
                    value={style.logoScale}
                    onChange={(e) =>
                      onStyleChange({ ...style, logoScale: Number(e.target.value) })
                    }
                    className="h-1.5 flex-1 cursor-pointer accent-indigo-600"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Persistent Download Bar */}
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 bg-zinc-50/70 px-4 py-3.5 sm:px-5 dark:border-zinc-800 dark:bg-zinc-950/60">
        <div className="flex min-w-0 flex-1 items-center rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
          <input
            id="qr-filename-input"
            name="qrDownloadFilename"
            type="text"
            value={downloadFilename}
            onChange={(e) => onFilenameChange(e.target.value)}
            placeholder="qr-code"
            aria-label="Download filename"
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-zinc-900 outline-none dark:text-zinc-100"
          />
        </div>

        <button
          type="button"
          onClick={() => onDownload('svg')}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          <Download className="h-3.5 w-3.5" />
          <span>SVG</span>
        </button>

        <button
          type="button"
          onClick={() => onDownload('png')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-indigo-700 hover:to-violet-700"
        >
          <Download className="h-3.5 w-3.5" />
          <span>PNG</span>
        </button>
      </div>
    </section>
  );
}
