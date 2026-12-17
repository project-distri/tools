/**
 * @module CardControls
 * @description Tabbed left-hand editor panel (`Content`, `Style`, `Meta URLs`) with
 * local logo upload/dropzone, template & palette pickers, WCAG contrast warning badge,
 * and persistent `1200×630` PNG export bar.
 */
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertTriangle,
  Code2,
  Download,
  ImagePlus,
  Palette,
  Trash2,
  Type,
} from 'lucide-react';
import { COLOR_PALETTES, TEMPLATE_OPTIONS } from '../data/presets';
import { evaluateCardContrast } from '../lib/contrast';
import { readLogoFileToDataUrl } from '../lib/logoLoader';
import { RECOMMENDED_DESC_LENGTH, RECOMMENDED_TITLE_LENGTH } from '../lib/metaTags';
import type {
  BackgroundMode,
  CardConfig,
  CardTemplate,
  FontStyle,
  LogoMode,
  LogoRadius,
  LogoSize,
  MetaConfig,
  PatternOverlay,
} from '../types/socialCard';

/** Active section tab in {@link CardControls}. */
export type EditorTab = 'content' | 'style' | 'meta';

/** Props accepted by {@link CardControls}. */
interface CardControlsProps {
  /** Currently selected editor tab (`'content'`, `'style'`, or `'meta'`). */
  activeTab: EditorTab;
  /** Active card styling and text configuration. */
  card: CardConfig;
  /** Active publishing URLs, site name, X handle, and export filename slug. */
  meta: MetaConfig;
  /** True when the rendered headline overflowed the active template's max line limit. */
  headlineTruncated: boolean;
  /** True when the rendered description overflowed the active template's max line limit. */
  subtextTruncated: boolean;
  /** Switches between `'content'`, `'style'`, and `'meta'` tabs. */
  onTabChange: (tab: EditorTab) => void;
  /** Emits updated {@link CardConfig} state. */
  onCardChange: (next: CardConfig) => void;
  /** Emits updated {@link MetaConfig} state. */
  onMetaChange: (next: MetaConfig) => void;
  /** Triggers offscreen `1200×630` PNG rendering and browser download. */
  onDownloadPng: () => void;
}

// Inline wireframe SVG preview representing each canvas template's spatial layout.
function TemplateThumbnail({ template }: { template: CardTemplate }) {
  if (template === 'split') {
    return (
      <svg viewBox="0 0 64 36" className="h-7 w-full" aria-hidden="true">
        <rect x="4" y="6" width="12" height="3.5" rx="1.75" fill="currentColor" opacity="0.4" />
        <rect x="4" y="13" width="28" height="4" rx="1.5" fill="currentColor" opacity="0.85" />
        <rect x="4" y="19" width="24" height="3" rx="1.5" fill="currentColor" opacity="0.45" />
        <rect x="38" y="5" width="22" height="26" rx="4" fill="currentColor" opacity="0.18" />
        <circle cx="49" cy="18" r="4.5" fill="currentColor" opacity="0.65" />
      </svg>
    );
  }
  if (template === 'framed') {
    return (
      <svg viewBox="0 0 64 36" className="h-7 w-full" aria-hidden="true">
        <rect x="5" y="4" width="54" height="28" rx="5" stroke="currentColor" strokeWidth="1.8" fill="none" opacity="0.45" />
        <rect x="11" y="9" width="8" height="8" rx="2" fill="currentColor" opacity="0.65" />
        <rect x="11" y="20" width="36" height="3.8" rx="1.5" fill="currentColor" opacity="0.85" />
        <rect x="11" y="26" width="24" height="2.5" rx="1.2" fill="currentColor" opacity="0.4" />
      </svg>
    );
  }
  if (template === 'terminal') {
    return (
      <svg viewBox="0 0 64 36" className="h-7 w-full" aria-hidden="true">
        <rect x="0" y="0" width="3" height="36" rx="1" fill="currentColor" opacity="0.8" />
        <rect x="8" y="7" width="16" height="3.5" rx="1.75" fill="currentColor" opacity="0.45" />
        <rect x="8" y="14" width="44" height="4.2" rx="1.5" fill="currentColor" opacity="0.85" />
        <rect x="8" y="21" width="34" height="3" rx="1.5" fill="currentColor" opacity="0.45" />
        <rect x="8" y="28" width="18" height="2.5" rx="1.2" fill="currentColor" opacity="0.55" />
      </svg>
    );
  }
  if (template === 'editorial') {
    return (
      <svg viewBox="0 0 64 36" className="h-7 w-full" aria-hidden="true">
        <rect x="27" y="5" width="10" height="6" rx="2" fill="currentColor" opacity="0.6" />
        <rect x="14" y="15" width="36" height="4.2" rx="1.5" fill="currentColor" opacity="0.85" />
        <rect x="19" y="22" width="26" height="3" rx="1.5" fill="currentColor" opacity="0.45" />
        <rect x="24" y="29" width="16" height="2.2" rx="1.1" fill="currentColor" opacity="0.55" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 36" className="h-7 w-full" aria-hidden="true">
      <rect x="6" y="6" width="8" height="8" rx="2" fill="currentColor" opacity="0.65" />
      <rect x="17" y="8" width="14" height="4" rx="2" fill="currentColor" opacity="0.35" />
      <rect x="6" y="18" width="44" height="4.2" rx="1.5" fill="currentColor" opacity="0.85" />
      <rect x="6" y="25" width="32" height="3" rx="1.5" fill="currentColor" opacity="0.45" />
    </svg>
  );
}

/**
 * Renders the tabbed card copy, visual styling, logo upload, and meta URL controls.
 */
export function CardControls({
  activeTab,
  card,
  meta,
  headlineTruncated,
  subtextTruncated,
  onTabChange,
  onCardChange,
  onMetaChange,
  onDownloadPng,
}: CardControlsProps) {
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Check both background stops whenever fill mode uses a two-color gradient or radial falloff.
  const contrast = evaluateCardContrast(
    card.bgColor1,
    card.bgColor2,
    card.textColor,
    card.backgroundMode !== 'solid'
  );

  const handleLogoFile = async (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    try {
      const dataUrl = await readLogoFileToDataUrl(file);
      onCardChange({
        ...card,
        logoMode: 'uploaded',
        uploadedLogoDataUrl: dataUrl,
      });
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Failed to load logo file.');
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleLogoFile(e.target.files?.[0]);
    // Reset input value so picking the exact same file again after clearing still fires `onChange`.
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleLogoFile(e.dataTransfer.files?.[0]);
  };

  const tabs: Array<{ id: EditorTab; label: string; icon: typeof Type }> = [
    { id: 'content', label: 'Content', icon: Type },
    { id: 'style', label: 'Style', icon: Palette },
    { id: 'meta', label: 'Meta URLs', icon: Code2 },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/75">
      {/* Clean 3-Tab Switcher */}
      <div className="border-b border-zinc-100 px-4 pt-3.5 pb-3 dark:border-zinc-800">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-950">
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
        {activeTab === 'content' && (
          <div className="space-y-4">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="card-headline-input"
                  className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Headline
                </label>
                <span
                  className={`text-[11px] ${
                    card.headline.length > RECOMMENDED_TITLE_LENGTH
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-zinc-400 dark:text-zinc-500'
                  }`}
                >
                  {card.headline.length} / {RECOMMENDED_TITLE_LENGTH}
                </span>
              </div>
              <textarea
                id="card-headline-input"
                name="cardHeadline"
                rows={2}
                value={card.headline}
                onChange={(e) => onCardChange({ ...card, headline: e.target.value })}
                placeholder="e.g. Ship customer updates in minutes, not Fridays."
                className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 transition outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
              />
              {headlineTruncated && (
                <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>Headline wrapped past max lines — shorten slightly so nothing cuts off.</span>
                </p>
              )}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="card-subtext-input"
                  className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Description
                </label>
                <span
                  className={`text-[11px] ${
                    card.subtext.length > RECOMMENDED_DESC_LENGTH
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-zinc-400 dark:text-zinc-500'
                  }`}
                >
                  {card.subtext.length} / {RECOMMENDED_DESC_LENGTH}
                </span>
              </div>
              <textarea
                id="card-subtext-input"
                name="cardSubtext"
                rows={2}
                value={card.subtext}
                onChange={(e) => onCardChange({ ...card, subtext: e.target.value })}
                placeholder="e.g. Turn pull requests into clean changelogs and release notes automatically."
                className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
              />
              {subtextTruncated && (
                <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>Description truncated on card — keep under ~110 chars for two lines.</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="card-badge-input"
                  className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Top Pill <span className="font-normal text-zinc-400">(optional)</span>
                </label>
                <input
                  id="card-badge-input"
                  name="cardBadge"
                  type="text"
                  value={card.badge}
                  onChange={(e) => onCardChange({ ...card, badge: e.target.value })}
                  placeholder="e.g. v2.0 Launch"
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
                />
              </div>

              <div>
                <label
                  htmlFor="card-footer-input"
                  className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Footer Brand / Domain
                </label>
                <input
                  id="card-footer-input"
                  name="cardFooterBrand"
                  type="text"
                  value={card.footerBrand}
                  onChange={(e) => onCardChange({ ...card, footerBrand: e.target.value })}
                  placeholder="e.g. yourdomain.com"
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 font-mono text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
                />
              </div>
            </div>

            {/* Logo Picker */}
            <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Brand Logo
                </span>
                <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  {(
                    [
                      ['sample', 'Sample'],
                      ['uploaded', 'Upload'],
                      ['none', 'None'],
                    ] as Array<[LogoMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        // Prompt immediately for a file when switching to `uploaded` with no cached Data URL yet.
                        if (mode === 'uploaded' && !card.uploadedLogoDataUrl) {
                          fileInputRef.current?.click();
                          return;
                        }
                        onCardChange({ ...card, logoMode: mode });
                      }}
                      className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition ${
                        card.logoMode === mode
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
                id="logo-file-input"
                name="logoFile"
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
                  {card.uploadedLogoDataUrl ? (
                    <img
                      src={card.uploadedLogoDataUrl}
                      alt="Uploaded brand logo preview"
                      className="h-9 w-9 rounded-lg border border-zinc-200 bg-white object-contain p-0.5 dark:border-zinc-700"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-400 dark:border-zinc-700 dark:bg-zinc-900">
                      <ImagePlus className="h-4 w-4" />
                    </div>
                  )}
                  <div>
                    <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      {card.uploadedLogoDataUrl ? 'Custom logo ready' : 'Drop your logo here'}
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
                    {card.uploadedLogoDataUrl ? 'Replace' : 'Browse'}
                  </button>
                  {card.uploadedLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        onCardChange({
                          ...card,
                          uploadedLogoDataUrl: '',
                          logoMode: 'sample',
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
            </div>
          </div>
        )}

        {activeTab === 'style' && (
          <div className="space-y-4">
            {/* Visual Layout Thumbnails */}
            <div>
              <span className="mb-2 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Layout
              </span>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {TEMPLATE_OPTIONS.map((tpl) => {
                  const active = card.template === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onCardChange({ ...card, template: tpl.id })}
                      title={tpl.hint}
                      className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition ${
                        active
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-2xs dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                          : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      <TemplateThumbnail template={tpl.id} />
                      <span className="text-[11px] font-semibold">{tpl.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Palettes */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Color Theme
                </span>
                {!contrast.isReadable && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                    <AlertTriangle className="h-3 w-3" />
                    Low text contrast
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                {COLOR_PALETTES.map((palette) => {
                  const active =
                    card.bgColor1.toLowerCase() === palette.bgColor1.toLowerCase() &&
                    card.bgColor2.toLowerCase() === palette.bgColor2.toLowerCase() &&
                    card.accentColor.toLowerCase() === palette.accentColor.toLowerCase();

                  return (
                    <button
                      key={palette.id}
                      type="button"
                      onClick={() =>
                        onCardChange({
                          ...card,
                          backgroundMode: palette.backgroundMode,
                          bgColor1: palette.bgColor1,
                          bgColor2: palette.bgColor2,
                          accentColor: palette.accentColor,
                          textColor: palette.textColor,
                        })
                      }
                      title={palette.name}
                      aria-label={`Apply ${palette.name} palette`}
                      className={`group relative h-9 w-full rounded-xl border transition ${
                        active
                          ? 'border-indigo-500 ring-2 ring-indigo-500/35'
                          : 'border-zinc-300 hover:scale-105 dark:border-zinc-700'
                      }`}
                      style={{
                        background: `linear-gradient(135deg, ${palette.bgColor1}, ${palette.bgColor2})`,
                      }}
                    >
                      <span
                        className="absolute right-1 bottom-1 h-2.5 w-2.5 rounded-full border border-white/60"
                        style={{ backgroundColor: palette.accentColor }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Color Pickers */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label
                  htmlFor="bg-color-1"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  {card.backgroundMode === 'solid' ? 'Background' : 'Bg Start'}
                </label>
                <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                  <input
                    id="bg-color-1"
                    name="bgColor1"
                    type="color"
                    value={card.bgColor1}
                    onChange={(e) => onCardChange({ ...card, bgColor1: e.target.value })}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                    {card.bgColor1}
                  </span>
                </div>
              </div>

              {card.backgroundMode !== 'solid' && (
                <div>
                  <label
                    htmlFor="bg-color-2"
                    className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                  >
                    Bg End
                  </label>
                  <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                    <input
                      id="bg-color-2"
                      name="bgColor2"
                      type="color"
                      value={card.bgColor2}
                      onChange={(e) => onCardChange({ ...card, bgColor2: e.target.value })}
                      className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                      {card.bgColor2}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="accent-color"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Accent
                </label>
                <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                  <input
                    id="accent-color"
                    name="accentColor"
                    type="color"
                    value={card.accentColor}
                    onChange={(e) => onCardChange({ ...card, accentColor: e.target.value })}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                    {card.accentColor}
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="text-color"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Text
                </label>
                <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                  <input
                    id="text-color"
                    name="textColor"
                    type="color"
                    value={card.textColor}
                    onChange={(e) => onCardChange({ ...card, textColor: e.target.value })}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                    {card.textColor}
                  </span>
                </div>
              </div>
            </div>

            {/* Fill, Pattern, Font */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Fill Style
                </span>
                <div className="flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  {(['gradient', 'radial', 'solid'] as BackgroundMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onCardChange({ ...card, backgroundMode: mode })}
                      className={`flex-1 rounded-lg px-1.5 py-1 text-[11px] font-medium capitalize transition ${
                        card.backgroundMode === mode
                          ? 'bg-indigo-600 text-white'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Backdrop
                </span>
                <div className="flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  {(['none', 'dots', 'grid', 'glow'] as PatternOverlay[]).map((pat) => (
                    <button
                      key={pat}
                      type="button"
                      onClick={() => onCardChange({ ...card, pattern: pat })}
                      className={`flex-1 rounded-lg px-1 py-1 text-[11px] font-medium capitalize transition ${
                        card.pattern === pat
                          ? 'bg-indigo-600 text-white'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                      }`}
                    >
                      {pat}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Font
                </span>
                <div className="flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  {(['sans', 'serif', 'mono'] as FontStyle[]).map((font) => (
                    <button
                      key={font}
                      type="button"
                      onClick={() => onCardChange({ ...card, fontStyle: font })}
                      className={`flex-1 rounded-lg px-1.5 py-1 text-[11px] font-medium capitalize transition ${
                        card.fontStyle === font
                          ? 'bg-indigo-600 text-white'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                      }`}
                    >
                      {font}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {card.logoMode !== 'none' && (
              <div className="grid grid-cols-2 gap-2.5 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                <div>
                  <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Logo Size
                  </span>
                  <div className="flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                    {(['sm', 'md', 'lg'] as LogoSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => onCardChange({ ...card, logoSize: sz })}
                        className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-medium uppercase transition ${
                          card.logoSize === sz
                            ? 'bg-indigo-600 text-white'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Logo Shape
                  </span>
                  <div className="flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                    {(
                      [
                        ['none', 'Square'],
                        ['rounded', 'Round'],
                        ['circle', 'Circle'],
                      ] as Array<[LogoRadius, string]>
                    ).map(([rad, label]) => (
                      <button
                        key={rad}
                        type="button"
                        onClick={() => onCardChange({ ...card, logoRadius: rad })}
                        className={`flex-1 rounded-lg px-1.5 py-1 text-[11px] font-medium transition ${
                          card.logoRadius === rad
                            ? 'bg-indigo-600 text-white'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {card.logoMode === 'uploaded' && (
                  <label className="col-span-2 flex cursor-pointer items-center gap-2 pt-0.5">
                    <input
                      type="checkbox"
                      checked={card.logoBackdrop}
                      onChange={(e) =>
                        onCardChange({ ...card, logoBackdrop: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                      Add white badge behind logo (for dark transparent logos)
                    </span>
                  </label>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'meta' && (
          <div className="space-y-3.5">
            <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Fill your site details below to generate ready-to-paste Open Graph and X Card tags.
            </p>

            <div>
              <label
                htmlFor="meta-page-url"
                className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Page URL (og:url)
              </label>
              <input
                id="meta-page-url"
                name="metaPageUrl"
                type="text"
                value={meta.pageUrl}
                onChange={(e) => onMetaChange({ ...meta, pageUrl: e.target.value })}
                placeholder="https://yourdomain.com"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 font-mono text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
              />
            </div>

            <div>
              <label
                htmlFor="meta-image-url"
                className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Hosted Image URL (og:image)
              </label>
              <input
                id="meta-image-url"
                name="metaImageUrl"
                type="text"
                value={meta.imageUrl}
                onChange={(e) => onMetaChange({ ...meta, imageUrl: e.target.value })}
                placeholder="https://yourdomain.com/og-image.png"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 font-mono text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="meta-site-name"
                  className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Site Name
                </label>
                <input
                  id="meta-site-name"
                  name="metaSiteName"
                  type="text"
                  value={meta.siteName}
                  onChange={(e) => onMetaChange({ ...meta, siteName: e.target.value })}
                  placeholder="e.g. Acme"
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
                />
              </div>

              <div>
                <label
                  htmlFor="meta-twitter-handle"
                  className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  X Handle <span className="font-normal text-zinc-400">(optional)</span>
                </label>
                <input
                  id="meta-twitter-handle"
                  name="metaTwitterHandle"
                  type="text"
                  value={meta.twitterHandle}
                  onChange={(e) => onMetaChange({ ...meta, twitterHandle: e.target.value })}
                  placeholder="@yourhandle"
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 font-mono text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Persistent Download Bar */}
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 bg-zinc-50/70 px-4 py-3.5 sm:px-5 dark:border-zinc-800 dark:bg-zinc-950/60">
        <div className="flex min-w-0 flex-1 items-center rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
          <input
            id="download-filename-input"
            name="downloadFilename"
            type="text"
            value={meta.downloadFilename}
            onChange={(e) => onMetaChange({ ...meta, downloadFilename: e.target.value })}
            placeholder="og-image"
            aria-label="PNG filename"
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-zinc-900 outline-none dark:text-zinc-100"
          />
          <span className="font-mono text-xs text-zinc-400">.png</span>
        </div>
        <button
          type="button"
          onClick={onDownloadPng}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:from-indigo-700 hover:to-violet-700 active:scale-[0.99]"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download 1200×630 PNG</span>
        </button>
      </div>
    </section>
  );
}
