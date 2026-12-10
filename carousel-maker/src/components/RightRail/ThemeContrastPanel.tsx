import { AlertCircle, CheckCircle2, Sparkles, Upload } from 'lucide-react';
import { useRef } from 'react';
import { auditBrandContrast } from '../../engine/contrast';
import { EDITORIAL_THEMES, FONT_PAIRINGS } from '../../presets/themes';
import { fileToBase64DataUrl } from '../../state/persistence';
import { useCarouselStore } from '../../state/store';
import type { BackgroundTexture, FontPairingId } from '../../types/carousel';

const TEXTURES: Array<{ id: BackgroundTexture; label: string }> = [
  { id: 'solid', label: 'Clean' },
  { id: 'radial-glow', label: 'Glow' },
  { id: 'dots', label: 'Dots' },
  { id: 'grid-lines', label: 'Grid' },
  { id: 'paper-grain', label: 'Grain' },
  { id: 'corner-accent', label: 'Rings' },
];

export function ThemeContrastPanel() {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const applyEditorialTheme = useCarouselStore((s) => s.applyEditorialTheme);
  const updateActiveBrandKit = useCarouselStore((s) => s.updateActiveBrandKit);
  const autoFixActiveContrast = useCarouselStore((s) => s.autoFixActiveContrast);

  const customFontInputRef = useRef<HTMLInputElement | null>(null);
  const activeKit = brandKits.find((k) => k.id === deck.brandKitId) ?? brandKits[0]!;

  const contrast = auditBrandContrast(
    activeKit.textColor,
    activeKit.backgroundColor,
    activeKit.surfaceColor
  );

  const handleUploadCustomFont = async (file: File | undefined) => {
    if (!file) return;
    const dataUrl = await fileToBase64DataUrl(file);
    const fontName = file.name.replace(/\.(woff2?|ttf|otf)$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '') || 'CustomUploadFont';
    updateActiveBrandKit({
      customHeadingFont: { name: fontName, dataUrl },
    });
  };

  return (
    <div className="space-y-3 border-b pb-3" style={{ borderColor: 'var(--border-hairline)' }}>
      {/* 12 Editorial Mood Presets */}
      <div>
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
          12 Editorial Moods
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {EDITORIAL_THEMES.map((t) => {
            const active = deck.themePresetId === t.id && activeKit.backgroundColor === t.backgroundColor;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => applyEditorialTheme(t.id)}
                className="studio-focus flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[10px] font-medium transition hover:opacity-90"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: active
                    ? '1.5px solid var(--accent-primary)'
                    : '1px solid var(--border-hairline)',
                }}
              >
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/20"
                  style={{
                    background: `linear-gradient(135deg, ${t.backgroundColor} 55%, ${t.accentColor} 55%)`,
                  }}
                />
                <span className="truncate">{t.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Colors + WCAG 4.5:1 Live Validator */}
      <div>
        <div className="mb-1.5 grid grid-cols-4 gap-1.5 text-[10px]">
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
              className="flex flex-col items-center gap-1 rounded-lg p-1"
              style={{
                backgroundColor: 'var(--surface-canvas)',
                border: '1px solid var(--border-hairline)',
              }}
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
              <span style={{ color: 'var(--text-secondary)' }}>{item.label}</span>
            </label>
          ))}
        </div>

        {/* Contrast Validation Card */}
        <div
          className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
          style={{
            backgroundColor: contrast.passesWcagAa
              ? 'rgba(52, 211, 153, 0.08)'
              : 'rgba(248, 113, 113, 0.12)',
            border: `1px solid ${
              contrast.passesWcagAa ? 'rgba(52, 211, 153, 0.3)' : 'rgba(248, 113, 113, 0.45)'
            }`,
          }}
        >
          <div className="flex items-center gap-1.5">
            {contrast.passesWcagAa ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            )}
            <span className="font-mono-num text-[10px]">
              WCAG {contrast.minRatio}:1 {contrast.passesWcagAa ? '✓' : '(<4.5)'}
            </span>
          </div>

          {!contrast.passesWcagAa && (
            <button
              type="button"
              onClick={autoFixActiveContrast}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold"
              style={{
                backgroundColor: 'var(--status-danger)',
                color: '#FFFFFF',
              }}
            >
              <Sparkles className="h-2.5 w-2.5" /> Auto-Fix
            </button>
          )}
        </div>
      </div>

      {/* Subtle Background Texture */}
      <div>
        <span className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
          Background Texture
        </span>
        <div className="grid grid-cols-6 gap-1">
          {TEXTURES.map((tex) => (
            <button
              key={tex.id}
              type="button"
              onClick={() => updateActiveBrandKit({ texture: tex.id })}
              className="rounded py-1 text-[10px] font-medium"
              style={{
                backgroundColor:
                  activeKit.texture === tex.id
                    ? 'var(--accent-primary)'
                    : 'var(--surface-canvas)',
                color:
                  activeKit.texture === tex.id
                    ? 'var(--accent-foreground)'
                    : 'var(--text-secondary)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {tex.label}
            </button>
          ))}
        </div>
      </div>

      {/* Font Pairings & Local .woff2/.ttf Font Upload */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            Typography Pairing
          </span>
          <button
            type="button"
            onClick={() => customFontInputRef.current?.click()}
            className="inline-flex items-center gap-1 text-[10px] underline"
            style={{ color: 'var(--accent-primary)' }}
          >
            <Upload className="h-2.5 w-2.5" /> .woff2 / .ttf
          </button>
          <input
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
          aria-label="Font pairing"
          value={activeKit.fontPairingId}
          onChange={(e) =>
            updateActiveBrandKit({
              fontPairingId: e.target.value as FontPairingId,
              customHeadingFont: null,
            })
          }
          className="studio-focus h-8 w-full rounded-lg px-2 text-xs"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {FONT_PAIRINGS.map((fp) => (
            <option key={fp.id} value={fp.id}>
              {fp.label}
            </option>
          ))}
        </select>

        {activeKit.customHeadingFont && (
          <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--status-success)' }}>
            <span>Custom font loaded: {activeKit.customHeadingFont.name}</span>
            <button
              type="button"
              onClick={() => updateActiveBrandKit({ customHeadingFont: null })}
              className="text-rose-400 underline"
            >
              Clear
            </button>
          </div>
        )}

        <div className="flex items-center justify-between pt-0.5 text-[11px]">
          <span style={{ color: 'var(--text-secondary)' }}>Bold Emphasis Style</span>
          <div className="flex gap-1">
            {(
              [
                { id: 'accent-text', label: 'Accent' },
                { id: 'highlighter-pill', label: 'Highlight' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateActiveBrandKit({ emphasisStyle: opt.id })}
                className="rounded px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor:
                    activeKit.emphasisStyle === opt.id
                      ? 'var(--accent-primary)'
                      : 'var(--surface-canvas)',
                  color:
                    activeKit.emphasisStyle === opt.id
                      ? 'var(--accent-foreground)'
                      : 'var(--text-secondary)',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
