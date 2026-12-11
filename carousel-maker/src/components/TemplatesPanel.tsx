/**
 * @module TemplatesPanel
 *
 * Role in app pipeline:
 *   Left-rail "Templates" tab panel responsible for non-destructive visual styling:
 *     - Live miniature gallery of declarative presets from `CAROUSEL_TEMPLATES`.
 *     - Deck-level layout chrome toggles (`showProgressBar`, `showSwipeCue`, `autoFitText`).
 *     - Collapsible fine-tuning section for active Brand Kit colors, WCAG AA contrast audit +
 *       auto-fix, procedural background textures, font pairings, and local `.woff2`/`.ttf` upload.
 *
 * Inputs / Outputs:
 *   - Reads `deck` and `brandKits` from `useCarouselStore`.
 *   - Mutates store via `applyTemplate`, `updateActiveBrandKit`, `autoFixActiveContrast`, and `setDeck`.
 *
 * Critical Invariants & Gotchas:
 *   - `applyTemplate` swaps template geometry, palette, texture, and font pairing without altering
 *     any slide text copy (`headline`, `body`, `checklistItems`, etc.).
 *   - Selecting a built-in `fontPairingId` explicitly clears `customHeadingFont: null` so the
 *     chosen Google/system pairing isn't overridden by a previously uploaded custom font file.
 *   - Custom font filenames are stripped down to `[a-zA-Z0-9_-]` before registration so Canvas 2D
 *     `FontFace` / CSS `ctx.font` strings never break on spaces or punctuation.
 */

import { AlertCircle, CheckCircle2, Sparkles, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { auditBrandContrast } from '../engine/contrast';
import { FONT_PAIRINGS } from '../presets/themes';
import { fileToBase64DataUrl } from '../state/persistence';
import { useCarouselStore } from '../state/store';
import { CAROUSEL_TEMPLATES } from '../templates/registry';
import type { BackgroundTexture, FontPairingId } from '../types/carousel';

/** Available procedural Canvas 2D background patterns rendered by `engine/backgrounds.ts`. */
const TEXTURES: Array<{ id: BackgroundTexture; label: string }> = [
  { id: 'solid', label: 'Clean' },
  { id: 'radial-glow', label: 'Glow' },
  { id: 'dots', label: 'Dots' },
  { id: 'grid-lines', label: 'Grid' },
  { id: 'paper-grain', label: 'Grain' },
  { id: 'corner-accent', label: 'Rings' },
];

/**
 * Templates and visual fine-tuning control panel inside the left-rail workspace.
 */
export function TemplatesPanel() {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const applyTemplate = useCarouselStore((s) => s.applyTemplate);
  const updateActiveBrandKit = useCarouselStore((s) => s.updateActiveBrandKit);
  const autoFixActiveContrast = useCarouselStore((s) => s.autoFixActiveContrast);
  const setDeck = useCarouselStore((s) => s.setDeck);

  const [showCustomize, setShowCustomize] = useState(false);
  const customFontInputRef = useRef<HTMLInputElement | null>(null);
  // Store invariants guarantee >= 1 kit; fallback protects against stale `deck.brandKitId`.
  const activeKit = brandKits.find((k) => k.id === deck.brandKitId) ?? brandKits[0]!;

  // Compute minimum WCAG contrast ratio across text-on-background and text-on-card-surface pairs.
  const contrast = auditBrandContrast(
    activeKit.textColor,
    activeKit.backgroundColor,
    activeKit.surfaceColor
  );

  /**
   * Encodes an uploaded `.woff`/`.woff2`/`.ttf`/`.otf` font file as a local Base64 data URL
   * and attaches it as `customHeadingFont` on the active Brand Kit for offline Canvas rendering.
   */
  const handleUploadCustomFont = async (file: File | undefined) => {
    if (!file) return;
    const dataUrl = await fileToBase64DataUrl(file);
    // Strip extension and non-identifier characters so `ctx.font` family quoting remains valid.
    const fontName =
      file.name.replace(/\.(woff2?|ttf|otf)$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '') ||
      'CustomFont';
    updateActiveBrandKit({ customHeadingFont: { name: fontName, dataUrl } });
  };

  return (
    <div className="space-y-4">
      {/* Live Visual Template Gallery */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Visual Style Templates
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Switch layout geometry, typography &amp; chrome without touching your text.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {CAROUSEL_TEMPLATES.map((tpl) => {
            const active = deck.templateId === tpl.id;
            // Match sharp Swiss-style corners (`cardRadius === 0`) on the gallery button shell itself.
            const radiusClass =
              tpl.chrome.cardRadius === 0 ? 'rounded-none' : 'rounded-xl';
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl.id)}
                className={`studio-focus group flex flex-col overflow-hidden border text-left transition ${radiusClass} ${
                  active
                    ? 'border-indigo-600 ring-2 ring-indigo-500/25 dark:border-indigo-400'
                    : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                }`}
              >
                {/* Live Miniature Template Preview */}
                <div
                  className="relative flex h-24 w-full flex-col justify-between p-2.5"
                  style={{
                    background: tpl.palette.backgroundEnd
                      ? `linear-gradient(135deg, ${tpl.palette.background}, ${tpl.palette.backgroundEnd})`
                      : tpl.palette.background,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="inline-block h-1.5 w-8 rounded-full"
                      style={{ backgroundColor: tpl.palette.accent }}
                    />
                    <span
                      className="rounded px-1 py-0.5 text-[8px] font-bold uppercase tracking-wider"
                      style={{
                        backgroundColor: tpl.palette.surface,
                        color: tpl.palette.accent,
                        border: `1px solid ${tpl.palette.border}`,
                      }}
                    >
                      {tpl.category}
                    </span>
                  </div>

                  <div
                    className="p-1.5"
                    style={{
                      backgroundColor: tpl.palette.surface,
                      border: `1px solid ${tpl.palette.border}`,
                      borderRadius: tpl.chrome.cardRadius === 0 ? 0 : 6,
                    }}
                  >
                    <div
                      className="text-[11px] font-bold leading-tight"
                      style={{ color: tpl.palette.text }}
                    >
                      {tpl.name}
                    </div>
                    <div
                      className="mt-1 h-1.5 w-3/4 rounded-full opacity-55"
                      style={{ backgroundColor: tpl.palette.text }}
                    />
                  </div>
                </div>

                {/* Template Footer Meta */}
                <div className="w-full bg-white px-2.5 py-1.5 dark:bg-zinc-900">
                  <div className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
                    {tpl.name}
                  </div>
                  <div className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                    {tpl.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Deck Display Toggles (always visible) */}
      <div className="grid grid-cols-3 gap-1.5 text-[11px]">
        <button
          type="button"
          onClick={() =>
            setDeck((d) => {
              d.showProgressBar = !d.showProgressBar;
            })
          }
          className={`rounded-lg border px-2 py-1.5 font-medium transition ${
            deck.showProgressBar
              ? 'border-indigo-600 bg-indigo-50/80 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300'
              : 'border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400'
          }`}
        >
          Progress Bar
        </button>
        <button
          type="button"
          onClick={() =>
            setDeck((d) => {
              d.showSwipeCue = !d.showSwipeCue;
            })
          }
          className={`rounded-lg border px-2 py-1.5 font-medium transition ${
            deck.showSwipeCue
              ? 'border-indigo-600 bg-indigo-50/80 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300'
              : 'border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400'
          }`}
        >
          Swipe → Cue
        </button>
        <button
          type="button"
          onClick={() =>
            setDeck((d) => {
              d.autoFitText = !d.autoFitText;
            })
          }
          className={`rounded-lg border px-2 py-1.5 font-medium transition ${
            deck.autoFitText
              ? 'border-indigo-600 bg-indigo-50/80 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300'
              : 'border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400'
          }`}
        >
          Auto-Fit Text
        </button>
      </div>

      {/* Collapsible Palette, Texture & Typography Overrides */}
      <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
        <button
          type="button"
          onClick={() => setShowCustomize((v) => !v)}
          className="flex w-full items-center justify-between text-xs font-semibold text-zinc-800 dark:text-zinc-200"
        >
          <span>Fine-Tune Colors, Texture &amp; Fonts</span>
          <span className="text-[11px] text-indigo-600 dark:text-indigo-400">
            {showCustomize ? 'Hide' : 'Customize'}
          </span>
        </button>

        {showCustomize && (
          <div className="mt-3 space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            {/* Custom Color Swatches + WCAG Audit */}
            <div className="grid grid-cols-4 gap-1.5 text-[10px]">
              {(
                [
                  { key: 'backgroundColor', label: 'Bg' },
                  { key: 'surfaceColor', label: 'Card' },
                  { key: 'textColor', label: 'Text' },
                  { key: 'accentColor', label: 'Accent' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex flex-col items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1.5 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <input
                    id={`theme-color-${item.key}`}
                    name={`theme-color-${item.key}`}
                    type="color"
                    aria-label={`${item.label} color`}
                    value={activeKit[item.key]}
                    onChange={(e) => updateActiveBrandKit({ [item.key]: e.target.value })}
                    className="h-5 w-full cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="text-zinc-600 dark:text-zinc-400">{item.label}</span>
                </label>
              ))}
            </div>

            {/* Live WCAG AA (>= 4.5:1) legibility status pill with one-click contrast auto-repair */}
            <div
              className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
              style={{
                backgroundColor: contrast.passesWcagAa
                  ? 'rgba(16, 185, 129, 0.10)'
                  : 'rgba(220, 38, 38, 0.12)',
                border: `1px solid ${
                  contrast.passesWcagAa ? 'rgba(16, 185, 129, 0.35)' : 'rgba(220, 38, 38, 0.4)'
                }`,
              }}
            >
              <div className="flex items-center gap-1.5">
                {contrast.passesWcagAa ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                )}
                <span className="font-mono-num text-[10px]">
                  WCAG {contrast.minRatio}:1 {contrast.passesWcagAa ? '✓' : '(<4.5)'}
                </span>
              </div>

              {!contrast.passesWcagAa && (
                <button
                  type="button"
                  onClick={autoFixActiveContrast}
                  className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"
                >
                  <Sparkles className="h-2.5 w-2.5" /> Auto-Fix
                </button>
              )}
            </div>

            {/* Background Texture */}
            <div className="grid grid-cols-6 gap-1">
              {TEXTURES.map((tex) => (
                <button
                  key={tex.id}
                  type="button"
                  onClick={() => updateActiveBrandKit({ texture: tex.id })}
                  className={`rounded border py-1 text-[10px] font-medium transition ${
                    activeKit.texture === tex.id
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                  }`}
                >
                  {tex.label}
                </button>
              ))}
            </div>

            {/* Font Pairing + Upload */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-600 dark:text-zinc-400">Font Pairing</span>
                <button
                  type="button"
                  onClick={() => customFontInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600 underline dark:text-indigo-400"
                >
                  <Upload className="h-2.5 w-2.5" /> Upload .woff2 / .ttf
                </button>
                {/* Clearing value after read ensures re-uploading an edited font file triggers onChange */}
                <input
                  id="upload-custom-font"
                  name="upload-custom-font"
                  ref={customFontInputRef}
                  type="file"
                  accept=".woff,.woff2,.ttf,.otf"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadCustomFont(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>

              <select
                id="template-font-pairing"
                name="template-font-pairing"
                aria-label="Font pairing"
                value={activeKit.fontPairingId}
                onChange={(e) =>
                  updateActiveBrandKit({
                    fontPairingId: e.target.value as FontPairingId,
                    // Clear uploaded custom font so the newly chosen pairing renders immediately.
                    customHeadingFont: null,
                  })
                }
                className="studio-focus h-8 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {FONT_PAIRINGS.map((fp) => (
                  <option key={fp.id} value={fp.id}>
                    {fp.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
