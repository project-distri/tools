import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertTriangle, Download, ImagePlus, Palette, Trash2, Type } from 'lucide-react';
import { COLOR_PALETTES, TEMPLATE_OPTIONS } from '../data/presets';
import { evaluateCardContrast } from '../lib/contrast';
import { readLogoFileToDataUrl } from '../lib/logoLoader';
import { RECOMMENDED_DESC_LENGTH, RECOMMENDED_TITLE_LENGTH } from '../lib/metaTags';
import type {
  BackgroundMode,
  CardConfig,
  FontStyle,
  LogoMode,
  LogoRadius,
  LogoSize,
  MetaConfig,
  PatternOverlay,
} from '../types/socialCard';

interface CardControlsProps {
  card: CardConfig;
  meta: MetaConfig;
  headlineTruncated: boolean;
  subtextTruncated: boolean;
  onCardChange: (next: CardConfig) => void;
  onMetaChange: (next: MetaConfig) => void;
  onDownloadPng: () => void;
}

export function CardControls({
  card,
  meta,
  headlineTruncated,
  subtextTruncated,
  onCardChange,
  onMetaChange,
  onDownloadPng,
}: CardControlsProps) {
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleLogoFile(e.dataTransfer.files?.[0]);
  };

  return (
    <div className="space-y-5">
      {/* Section 1: Card Copy */}
      <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
              1
            </span>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Type className="h-3.5 w-3.5 text-zinc-400" />
              <span>Card Copy</span>
            </h2>
          </div>
          <span className="text-[11px] text-zinc-400 dark:text-zinc-500">Syncs to meta tags</span>
        </div>

        <div className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="card-badge-input"
                className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Eyebrow / Badge <span className="font-normal text-zinc-400">(optional)</span>
              </label>
              <input
                id="card-badge-input"
                name="cardBadge"
                type="text"
                value={card.badge}
                onChange={(e) => onCardChange({ ...card, badge: e.target.value })}
                placeholder="e.g. v2.0 Launch"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
              />
            </div>

            <div>
              <label
                htmlFor="card-footer-input"
                className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Footer Domain / Brand
              </label>
              <input
                id="card-footer-input"
                name="cardFooterBrand"
                type="text"
                value={card.footerBrand}
                onChange={(e) => onCardChange({ ...card, footerBrand: e.target.value })}
                placeholder="yourdomain.com"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-1.5 font-mono text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
              />
            </div>
          </div>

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
                {card.headline.length} / {RECOMMENDED_TITLE_LENGTH} chars
              </span>
            </div>
            <textarea
              id="card-headline-input"
              name="cardHeadline"
              rows={2}
              value={card.headline}
              onChange={(e) => onCardChange({ ...card, headline: e.target.value })}
              placeholder="Write a crisp, benefit-first headline..."
              className="w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
            />
            {headlineTruncated && (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>Headline wrapped past max lines on canvas — shorten slightly for best fit.</span>
              </p>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="card-subtext-input"
                className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Subtext / Meta Description
              </label>
              <span
                className={`text-[11px] ${
                  card.subtext.length > RECOMMENDED_DESC_LENGTH
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                {card.subtext.length} / {RECOMMENDED_DESC_LENGTH} chars
              </span>
            </div>
            <textarea
              id="card-subtext-input"
              name="cardSubtext"
              rows={2}
              value={card.subtext}
              onChange={(e) => onCardChange({ ...card, subtext: e.target.value })}
              placeholder="One concise sentence explaining the value..."
              className="w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:bg-zinc-950"
            />
            {subtextTruncated && (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>Subtext truncated on card — keep under ~110 chars for clean two-line fit.</span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Templates, Colors & Logo */}
      <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
              2
            </span>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Palette className="h-3.5 w-3.5 text-zinc-400" />
              <span>Design, Colors &amp; Logo</span>
            </h2>
          </div>

          <span
            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
              contrast.isReadable
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
            title="WCAG contrast ratio between background and headline color"
          >
            Contrast {contrast.level} ({contrast.ratio}:1)
          </span>
        </div>

        <div className="space-y-4">
          {/* Templates */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Layout Template
            </span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              {TEMPLATE_OPTIONS.map((tpl) => {
                const active = card.template === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onCardChange({ ...card, template: tpl.id })}
                    title={tpl.hint}
                    className={`rounded-lg border px-2 py-2 text-center transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <div className="text-xs font-semibold">{tpl.name}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Curated Color Palettes */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Color Presets
            </span>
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
                    className={`group relative h-8 w-full rounded-lg border transition ${
                      active
                        ? 'border-indigo-500 ring-2 ring-indigo-500/30'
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

          {/* Custom Color Controls */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div>
              <label
                htmlFor="bg-color-1"
                className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
              >
                {card.backgroundMode === 'solid' ? 'Background' : 'Bg Start'}
              </label>
              <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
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
                <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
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
              <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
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
                Text Ink
              </label>
              <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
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

          {/* Bg Mode, Pattern, Font */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Background Fill
              </span>
              <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                {(['gradient', 'radial', 'solid'] as BackgroundMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onCardChange({ ...card, backgroundMode: mode })}
                    className={`flex-1 rounded-md px-1.5 py-1 text-[11px] font-medium capitalize transition ${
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
                Pattern Overlay
              </span>
              <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                {(['none', 'dots', 'grid', 'glow'] as PatternOverlay[]).map((pat) => (
                  <button
                    key={pat}
                    type="button"
                    onClick={() => onCardChange({ ...card, pattern: pat })}
                    className={`flex-1 rounded-md px-1 py-1 text-[11px] font-medium capitalize transition ${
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
                Typography
              </span>
              <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                {(['sans', 'serif', 'mono'] as FontStyle[]).map((font) => (
                  <button
                    key={font}
                    type="button"
                    onClick={() => onCardChange({ ...card, fontStyle: font })}
                    className={`flex-1 rounded-md px-1.5 py-1 text-[11px] font-medium capitalize transition ${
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

          {/* Logo Uploader */}
          <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Brand Logo
              </span>
              <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                {(
                  [
                    ['sample', 'Sample'],
                    ['uploaded', 'Custom'],
                    ['none', 'None'],
                  ] as Array<[LogoMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      if (mode === 'uploaded' && !card.uploadedLogoDataUrl) {
                        fileInputRef.current?.click();
                        return;
                      }
                      onCardChange({ ...card, logoMode: mode });
                    }}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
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
              className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed p-3 transition ${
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
                    className="h-9 w-9 rounded-md border border-zinc-200 bg-white object-contain p-0.5 dark:border-zinc-700"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-400 dark:border-zinc-700 dark:bg-zinc-900">
                    <ImagePlus className="h-4 w-4" />
                  </div>
                )}
                <div>
                  <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    {card.uploadedLogoDataUrl ? 'Custom logo loaded locally' : 'Drop logo here'}
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    PNG, SVG, JPG or WebP · Stays 100% in browser
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  {card.uploadedLogoDataUrl ? 'Replace' : 'Upload Logo'}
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
                    className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-rose-600 dark:hover:bg-zinc-800 dark:hover:text-rose-400"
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

            {card.logoMode !== 'none' && (
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <div>
                  <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Logo Size
                  </span>
                  <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                    {(['sm', 'md', 'lg'] as LogoSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => onCardChange({ ...card, logoSize: sz })}
                        className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium uppercase transition ${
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
                    Logo Corners
                  </span>
                  <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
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
                        className={`flex-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition ${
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
                      Add light backdrop pill behind logo (great for dark-ink transparent logos)
                    </span>
                  </label>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Download CTA inside Editor */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <div className="flex min-w-0 flex-1 items-center rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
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
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.99] dark:bg-indigo-500 dark:hover:bg-indigo-600"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download 1200×630 PNG</span>
          </button>
        </div>
      </section>
    </div>
  );
}
