/**
 * @module RightInspector
 * Right-hand property inspector panel (`292px` desktop sidebar / collapsible mobile drawer).
 *
 * Role in app pipeline:
 * - Organizes all styling, framing, layout, shadow, 3D WebGL2 tilt, and layer management
 *   controls across four tabs (`background`, `frame`, `layout`, `layers`).
 * - Binds Backdrop/Layout/Shadow controls to document-level state (`doc.background`,
 *   `doc.canvas`, `doc.shadow`), while binding Frame, Alignment, and 3D Tilt controls to
 *   `activeSubject` (`doc.ui.activeSubjectId`) so individual screens in Multi-Screen mode
 *   can use distinct bezels, positions, and 3D angles.
 *
 * Critical Invariants & Gotchas:
 * - Fixed Apple hardware frames (`isHardwareDeviceFrame(frameStyle)` excluding
 *   `'device-generic'`) lock out glass borders, outer corner radius, concentric radius lock,
 *   and screenshot inset (`isFixedHardware`) because `DEVICE_FRAME_SPECS` defines exact
 *   hardware bezel proportions and screen corner radii.
 * - Platform compliance guards: Selecting `'transparent'` backdrop is disabled whenever
 *   `doc.exportPrefs.noAlpha24Bit` is active, and selecting a hardware bezel on presets with
 *   `warnDeviceFrames` (e.g., Google Play Feature Graphic) surfaces a non-blocking advisory.
 * - Percentage UI sliders (`patternOpacity`, `grainOpacity`, `vignetteOpacity`,
 *   `squircleSmoothing`, `position.scale`, `shadow.opacity`, `screenGlare`) display integers
 *   (`0..100` or `35..160`) while storing normalized floats (`0..1`, `0.35..1.6`) in the store.
 */
import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Layers,
  LayoutTemplate,
  Link2,
  Palette,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import { DEVICE_FRAME_SPECS, isHardwareDeviceFrame } from '../../state/presets/devices';
import { findPlatformPreset, PLATFORM_PRESETS } from '../../state/presets/platforms';
import { ALL_STYLE_PRESETS } from '../../state/presets/styles';
import { useStudioStore, type InspectorTabId } from '../../state/store';
import type { BorderTreatment, FrameStyle, TrafficLightStyle } from '../../types/studio';
import { LayersPanel } from './LayersPanel';
import { ScrubbableNumberInput } from './ScrubbableNumberInput';

/** Props for {@link RightInspector}. */
interface RightInspectorProps {
  /** Quantizes active subject colors and configures matching mesh backdrop + autotint chrome. */
  onAutoVibe: () => void;
  /** Randomizes active backdrop preset from `ALL_STYLE_PRESETS`. */
  onShuffle: () => void;
  /** Applies a specific backdrop preset ID from the curated swatch gallery. */
  onApplyStylePreset: (id: string) => void;
  /** Opens `App.tsx`'s hidden wallpaper image `<input type="file">`. */
  onPickWallpaper: () => void;
  /** Encodes style settings into URL `#hash` and copies the link to clipboard. */
  onCopyStyleLink: () => void;
  /** Visual confirmation flag after `onCopyStyleLink` succeeds. */
  styleLinkCopied: boolean;
}

/** Software window & minimal border chrome styles rendered by `renderer2d`. */
const FRAME_OPTIONS: Array<{ id: FrameStyle; label: string }> = [
  { id: 'macos-dark', label: 'macOS Dark' },
  { id: 'macos-light', label: 'macOS Light' },
  { id: 'macos-autotint', label: 'macOS Auto-Tint' },
  { id: 'browser-minimal-dark', label: 'Browser Dark' },
  { id: 'browser-minimal-light', label: 'Browser Light' },
  { id: 'browser-full-dark', label: 'URL Bar Dark' },
  { id: 'browser-full-light', label: 'URL Bar Light' },
  { id: 'windows11-dark', label: 'Windows 11 Dark' },
  { id: 'windows11-light', label: 'Windows 11 Light' },
  { id: 'outline', label: 'Minimal Stroke' },
  { id: 'none', label: 'No Frame' },
];

/** Physical device chassis presets derived from `DEVICE_FRAME_SPECS`. */
const DEVICE_OPTIONS = Object.values(DEVICE_FRAME_SPECS).filter(Boolean);

/**
 * Curated 3D perspective presets pairing pitch (`tiltX` deg), yaw (`tiltY` deg),
 * and ACES specular screen glare (`0..1`) for `webglTilt.ts`.
 */
const TILT_3D_PRESETS: Array<{ id: string; label: string; tiltX: number; tiltY: number; glare: number }> = [
  { id: 'flat', label: 'Flat', tiltX: 0, tiltY: 0, glare: 0 },
  { id: 'hero-r', label: 'Hero Right', tiltX: 8, tiltY: -16, glare: 0.25 },
  { id: 'hero-l', label: 'Hero Left', tiltX: 8, tiltY: 16, glare: 0.25 },
  { id: 'low-r', label: 'Low Right', tiltX: 16, tiltY: -18, glare: 0.35 },
  { id: 'low-l', label: 'Low Left', tiltX: 16, tiltY: 18, glare: 0.35 },
  { id: 'stage-up', label: 'Stage Tilt', tiltX: 18, tiltY: 0, glare: 0.28 },
  { id: 'top-down', label: 'High Angle', tiltX: -14, tiltY: 0, glare: 0.2 },
  { id: 'iso-r', label: 'Iso Right', tiltX: 20, tiltY: -24, glare: 0.4 },
  { id: 'iso-l', label: 'Iso Left', tiltX: 20, tiltY: 24, glare: 0.4 },
  { id: 'subtle-r', label: 'Soft Right', tiltX: 4, tiltY: -9, glare: 0.16 },
  { id: 'subtle-l', label: 'Soft Left', tiltX: 4, tiltY: 9, glare: 0.16 },
  { id: 'float-r', label: 'Float Peak', tiltX: -10, tiltY: -15, glare: 0.28 },
  { id: 'float-l', label: 'Float Dip', tiltX: -10, tiltY: 15, glare: 0.28 },
  { id: 'dramatic-r', label: 'Drama R', tiltX: 14, tiltY: -28, glare: 0.45 },
  { id: 'dramatic-l', label: 'Drama L', tiltX: 14, tiltY: 28, glare: 0.45 },
  { id: 'card-flip', label: 'Turn Left', tiltX: 6, tiltY: 32, glare: 0.38 },
];

/**
 * Tabbed inspector panel controlling backdrops, frames/devices, canvas layout/shadows/3D, and layers.
 */
export function RightInspector({
  onAutoVibe,
  onShuffle,
  onApplyStylePreset,
  onPickWallpaper,
  onCopyStyleLink,
  styleLinkCopied,
}: RightInspectorProps) {
  const doc = useStudioStore((s) => s);
  const setUi = useStudioStore((s) => s.setUi);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const updateActiveSubject = useStudioStore((s) => s.updateActiveSubject);
  const applyPlatformPreset = useStudioStore((s) => s.applyPlatformPreset);
  const resetDocument = useStudioStore((s) => s.resetDocument);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'mesh' | 'gradient' | 'solid' | 'pattern' | 'wallpaper'>('all');

  // Resolve active subject (Multi-Screen mode allows selecting individual slots).
  const activeSubject =
    doc.subjects.find((s) => s.id === doc.ui.activeSubjectId) ?? doc.subjects[0]!;
  const currentPreset = findPlatformPreset(doc.canvas.presetId);
  const activeTab = doc.ui.inspectorTab;
  const activePresetDef = ALL_STYLE_PRESETS.find((p) => p.id === doc.background.presetId);
  const filteredGalleryPresets =
    galleryFilter === 'all'
      ? ALL_STYLE_PRESETS
      : ALL_STYLE_PRESETS.filter((p) => p.category === galleryFilter);

  const tabs: Array<{ id: InspectorTabId; label: string; Icon: typeof Palette }> = [
    { id: 'background', label: 'Backdrop', Icon: Palette },
    { id: 'frame', label: 'Frame', Icon: Square },
    { id: 'layout', label: 'Layout', Icon: Sliders },
    { id: 'layers', label: 'Layers', Icon: Layers },
  ];

  /**
   * Builds a 4-anchor radial mesh gradient anchored around a clicked Median-Cut swatch,
   * paired with secondary extracted swatches and a dark lower-left grounding anchor.
   */
  const applySwatchBackground = (hex: string) => {
    updateDoc((d) => {
      d.background.mode = 'mesh';
      d.background.presetId = 'custom-swatch';
      d.background.meshBaseColor = hex;
      d.background.solidColor = hex;
      d.background.meshPoints = [
        { x: 0.18, y: 0.2, color: hex, radius: 0.72 },
        { x: 0.84, y: 0.22, color: doc.ui.extractedSwatches[1] ?? hex, radius: 0.64 },
        { x: 0.78, y: 0.84, color: doc.ui.extractedSwatches[2] ?? '#0F172A', radius: 0.7 },
        { x: 0.2, y: 0.82, color: '#09090B', radius: 0.6 },
      ];
    });
  };

  return (
    <aside
      className={`flex shrink-0 flex-col border-t lg:w-[292px] lg:border-t-0 lg:border-l ${
        mobileOpen ? 'max-h-[54vh]' : 'h-auto'
      } lg:max-h-none`}
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-primary)',
      }}
      aria-label="Studio properties inspector"
    >
      {/* Mobile drawer toggle */}
      <button
        type="button"
        onClick={() => setMobileOpen((o) => !o)}
        className="flex items-center justify-between px-3 py-2 text-xs font-medium lg:hidden"
        style={{ borderBottom: '1px solid var(--border-hairline)' }}
      >
        <span>Studio Inspector ({tabs.find((t) => t.id === activeTab)?.label})</span>
        {mobileOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
      </button>

      {/* Segmented 4-tab switcher */}
      <div
        className={`${mobileOpen ? 'grid' : 'hidden lg:grid'} grid-cols-4 gap-1 p-1.5`}
        style={{ borderBottom: '1px solid var(--border-hairline)' }}
        role="tablist"
      >
        {tabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setUi({ inspectorTab: id });
                setMobileOpen(true);
              }}
              className="studio-focus flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-medium transition"
              style={{
                backgroundColor: active ? 'var(--surface-raised)' : 'transparent',
                border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              <Icon className="h-3.5 w-3.5" style={{ color: active ? 'var(--accent-primary)' : 'currentColor' }} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Inspector Body */}
      <div className={`${mobileOpen ? 'block' : 'hidden lg:block'} flex-1 space-y-4 overflow-y-auto p-3 text-xs`}>
        {activeTab === 'background' && (
          <>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={onAutoVibe}
                className="studio-focus inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition hover:opacity-95"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-foreground)',
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Auto-Vibe</span>
              </button>
              <button
                type="button"
                onClick={onShuffle}
                title="Shuffle Preset (S)"
                className="studio-focus inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--surface-raised)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Shuffle</span>
              </button>
            </div>

            {/* Median-Cut Palette Extraction Swatches */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Extracted Image Swatches
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {doc.ui.extractedSwatches.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => applySwatchBackground(hex)}
                    title={`Apply ${hex} backdrop`}
                    className="h-6 flex-1 rounded-md border border-white/15 transition hover:scale-105"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {/* Backdrop Mode Pills */}
            <div>
              <span className="mb-1.5 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Backdrop Surface
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(['mesh', 'linear', 'solid', 'pattern', 'wallpaper', 'transparent'] as const).map(
                  (m) => {
                    const active = doc.background.mode === m;
                    const disabled = m === 'transparent' && doc.exportPrefs.noAlpha24Bit;
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          updateDoc((d) => {
                            d.background.mode = m;
                            d.exportPrefs.transparentBackground = m === 'transparent';
                          })
                        }
                        className="studio-focus h-7 rounded-md px-1.5 text-[11px] font-medium capitalize disabled:opacity-35"
                        style={{
                          backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                          border: '1px solid var(--border-hairline)',
                          color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                        }}
                      >
                        {m === 'linear' ? 'Gradient' : m}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Curated Preset Swatch Grid (Mesh / Gradient / Solid / Pattern / Wallpaper) */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="truncate text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {activePresetDef ? activePresetDef.name : `Gallery (${filteredGalleryPresets.length})`}
                </span>
                <button
                  type="button"
                  onClick={onPickWallpaper}
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium hover:underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <Upload className="h-3 w-3" /> Custom Image
                </button>
              </div>
              <div className="mb-2 flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'mesh', label: 'Mesh' },
                    { id: 'gradient', label: 'Grad' },
                    { id: 'solid', label: 'Solid' },
                    { id: 'pattern', label: 'Pattern' },
                    { id: 'wallpaper', label: 'Wall' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setGalleryFilter(cat.id)}
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor:
                        galleryFilter === cat.id ? 'var(--surface-raised)' : 'transparent',
                      border: `1px solid ${galleryFilter === cat.id ? 'var(--border-strong)' : 'transparent'}`,
                      color:
                        galleryFilter === cat.id ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {filteredGalleryPresets.map((preset) => {
                  const selected = doc.background.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onApplyStylePreset(preset.id)}
                      title={`${preset.name} (${preset.category})`}
                      className="h-8 w-full rounded-md transition hover:scale-105"
                      style={{
                        background: preset.swatchCss,
                        outline: selected ? '2px solid var(--accent-primary)' : '1px solid rgba(255,255,255,0.12)',
                        outlineOffset: selected ? '1px' : '0px',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Linear / Solid Color Pickers */}
            {doc.background.mode === 'solid' && (
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--text-secondary)' }}>Solid Color</span>
                <input
                  type="color"
                  value={doc.background.solidColor}
                  onChange={(e) =>
                    updateDoc((d) => {
                      d.background.solidColor = e.target.value;
                      d.background.meshBaseColor = e.target.value;
                    })
                  }
                  className="h-7 w-14 cursor-pointer rounded border-0 bg-transparent"
                />
              </div>
            )}

            {doc.background.mode === 'linear' && (
              <>
                <ScrubbableNumberInput
                  label="Gradient Angle"
                  value={doc.background.linearAngle}
                  min={0}
                  max={360}
                  unit="°"
                  defaultValue={135}
                  onChange={(v) =>
                    updateDoc((d) => {
                      d.background.linearAngle = v;
                    })
                  }
                />
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--text-secondary)' }}>Stops</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={doc.background.linearStops[0]?.color ?? '#1E1B4B'}
                      onChange={(e) =>
                        updateDoc((d) => {
                          if (d.background.linearStops[0]) {
                            d.background.linearStops[0].color = e.target.value;
                          }
                        })
                      }
                      className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
                    />
                    <input
                      type="color"
                      value={doc.background.linearStops[1]?.color ?? '#312E81'}
                      onChange={(e) =>
                        updateDoc((d) => {
                          if (d.background.linearStops[1]) {
                            d.background.linearStops[1].color = e.target.value;
                          }
                        })
                      }
                      className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
                    />
                  </div>
                </div>
              </>
            )}

            {doc.background.mode === 'pattern' && (
              <ScrubbableNumberInput
                label="Pattern Opacity"
                value={Math.round(doc.background.patternOpacity * 100)}
                min={0}
                max={55}
                unit="%"
                defaultValue={14}
                onChange={(v) =>
                  updateDoc((d) => {
                    d.background.patternOpacity = v / 100;
                  })
                }
              />
            )}

            {doc.background.mode === 'wallpaper' && (
              <ScrubbableNumberInput
                label="Wallpaper Blur"
                value={doc.background.imageBlur}
                min={0}
                max={40}
                unit="px"
                defaultValue={0}
                onChange={(v) =>
                  updateDoc((d) => {
                    d.background.imageBlur = v;
                  })
                }
              />
            )}

            <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <ScrubbableNumberInput
                label="Film Grain"
                value={Math.round(doc.background.grainOpacity * 100)}
                min={0}
                max={40}
                unit="%"
                defaultValue={8}
                onChange={(v) =>
                  updateDoc((d) => {
                    d.background.grainOpacity = v / 100;
                  })
                }
              />
              <ScrubbableNumberInput
                label="Vignette"
                value={Math.round(doc.background.vignetteOpacity * 100)}
                min={0}
                max={55}
                unit="%"
                defaultValue={0}
                onChange={(v) =>
                  updateDoc((d) => {
                    d.background.vignetteOpacity = v / 100;
                  })
                }
              />
            </div>
          </>
        )}

        {activeTab === 'frame' && (
          <>
            {/* Store policy warning: Google Play Feature Graphics discourage hardware device bezels */}
            {currentPreset.warnDeviceFrames && isHardwareDeviceFrame(activeSubject.frameStyle) && (
              <div
                className="rounded-lg p-2.5 text-[11px]"
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid #F59E0B',
                  color: '#FBBF24',
                }}
              >
                Google Play Feature Graphics recommend avoiding phone hardware bezels or promotional badges.
              </div>
            )}

            <div>
              <span className="mb-1.5 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Window Chrome
              </span>
              <div className="grid grid-cols-2 gap-1">
                {FRAME_OPTIONS.map((f) => {
                  const active = activeSubject.frameStyle === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => updateActiveSubject({ frameStyle: f.id })}
                      className="studio-focus h-7 rounded-md px-2 text-left text-[11px] font-medium"
                      style={{
                        backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                        border: '1px solid var(--border-hairline)',
                        color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                      }}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Hardware Device Frames
              </span>
              <div className="grid grid-cols-2 gap-1">
                {DEVICE_OPTIONS.map((dev) => {
                  if (!dev) return null;
                  const active = activeSubject.frameStyle === dev.id;
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => updateActiveSubject({ frameStyle: dev.id })}
                      className="studio-focus h-7 rounded-md px-2 text-left text-[11px] font-medium"
                      style={{
                        backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                        border: '1px solid var(--border-hairline)',
                        color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                      }}
                    >
                      {dev.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {!isHardwareDeviceFrame(activeSubject.frameStyle) && activeSubject.frameStyle !== 'none' && (
              <>
                <div>
                  <span className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Traffic Lights / Buttons
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {(['color', 'monochrome', 'tahoe', 'hidden'] as TrafficLightStyle[]).map((tl) => (
                      <button
                        key={tl}
                        type="button"
                        onClick={() => updateActiveSubject({ trafficLights: tl })}
                        className="studio-focus h-6 rounded text-[10px] font-medium capitalize"
                        style={{
                          backgroundColor:
                            activeSubject.trafficLights === tl
                              ? 'var(--accent-primary)'
                              : 'var(--surface-raised)',
                          color:
                            activeSubject.trafficLights === tl
                              ? 'var(--accent-foreground)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {tl}
                      </button>
                    ))}
                  </div>
                </div>

                {(activeSubject.frameStyle === 'browser-full-light' ||
                  activeSubject.frameStyle === 'browser-full-dark' ||
                  activeSubject.frameStyle === 'browser-minimal-light' ||
                  activeSubject.frameStyle === 'browser-minimal-dark' ||
                  activeSubject.frameStyle === 'macos-autotint' ||
                  activeSubject.frameStyle === 'windows11-light' ||
                  activeSubject.frameStyle === 'windows11-dark') && (
                  <div>
                    <label htmlFor="studio-frame-url" className="mb-1 block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Address Bar / Domain URL
                    </label>
                    <input
                      id="studio-frame-url"
                      name="frameUrlBar"
                      type="text"
                      value={activeSubject.urlBarText}
                      onChange={(e) => updateActiveSubject({ urlBarText: e.target.value })}
                      className="studio-focus h-7 w-full rounded px-2 font-mono text-[11px]"
                      style={{
                        backgroundColor: 'var(--surface-canvas)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    />
                  </div>
                )}

                {(activeSubject.frameStyle === 'windows11-light' ||
                  activeSubject.frameStyle === 'windows11-dark' ||
                  activeSubject.frameStyle === 'browser-full-light' ||
                  activeSubject.frameStyle === 'browser-full-dark') && (
                  <div>
                    <label htmlFor="studio-frame-title" className="mb-1 block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Window / Tab Title
                    </label>
                    <input
                      id="studio-frame-title"
                      name="frameWindowTitle"
                      type="text"
                      value={activeSubject.windowTitle}
                      onChange={(e) => updateActiveSubject({ windowTitle: e.target.value })}
                      className="studio-focus h-7 w-full rounded px-2 text-[11px]"
                      style={{
                        backgroundColor: 'var(--surface-canvas)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    />
                  </div>
                )}

                {(activeSubject.frameStyle === 'windows11-light' ||
                  activeSubject.frameStyle === 'windows11-dark') && (
                  <label className="flex items-center justify-between text-[11px]">
                    <span style={{ color: 'var(--text-secondary)' }}>Windows 11 Search Pill</span>
                    <input
                      type="checkbox"
                      checked={activeSubject.windowsSearchBar}
                      onChange={(e) => updateActiveSubject({ windowsSearchBar: e.target.checked })}
                    />
                  </label>
                )}
              </>
            )}

            {/* Glass/Border/Radius/Inset section: fixed Apple hardware bezels lock outer/concentric/inset */}
            {(() => {
              const isFixedHardware =
                isHardwareDeviceFrame(activeSubject.frameStyle) &&
                activeSubject.frameStyle !== 'device-generic';
              return (
                <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
                  {activeSubject.frameStyle === 'device-generic' && (
                    <ScrubbableNumberInput
                      label="Device Bezel"
                      value={activeSubject.genericBezelWidth}
                      min={4}
                      max={36}
                      unit="px"
                      defaultValue={14}
                      extraRight={
                        <input
                          type="color"
                          value={activeSubject.genericBezelColor}
                          onChange={(e) =>
                            updateActiveSubject({ genericBezelColor: e.target.value })
                          }
                          aria-label="Generic bezel color"
                          className="h-4 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                      }
                      onChange={(v) => updateActiveSubject({ genericBezelWidth: v })}
                    />
                  )}

                  {!isFixedHardware && (
                    <>
                      <div>
                        <span className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Glass &amp; Border Treatment
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'solid', label: 'Rim' },
                              { id: 'light-glass', label: 'Light Glass' },
                              { id: 'dark-glass', label: 'Dark Glass' },
                              { id: 'liquid', label: 'Liquid' },
                              { id: 'outline', label: 'Hairline' },
                              { id: 'none', label: 'None' },
                            ] as Array<{ id: BorderTreatment; label: string }>
                          ).map((bt) => (
                            <button
                              key={bt.id}
                              type="button"
                              onClick={() => updateActiveSubject({ borderTreatment: bt.id })}
                              className="studio-focus h-6 rounded px-1 text-[10px] font-medium"
                              style={{
                                backgroundColor:
                                  activeSubject.borderTreatment === bt.id
                                    ? 'var(--accent-primary)'
                                    : 'var(--surface-raised)',
                                color:
                                  activeSubject.borderTreatment === bt.id
                                    ? 'var(--accent-foreground)'
                                    : 'var(--text-secondary)',
                              }}
                            >
                              {bt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {activeSubject.borderTreatment !== 'none' &&
                        activeSubject.borderTreatment !== 'solid' && (
                          <ScrubbableNumberInput
                            label="Border / Glass Width"
                            value={activeSubject.borderWidth}
                            min={1}
                            max={12}
                            unit="px"
                            defaultValue={1}
                            onChange={(v) => updateActiveSubject({ borderWidth: v })}
                          />
                        )}
                    </>
                  )}

                  <ScrubbableNumberInput
                    label="Outer Corner Radius"
                    value={activeSubject.outerRadius}
                    min={0}
                    max={48}
                    unit="px"
                    defaultValue={18}
                    disabled={isFixedHardware}
                    disabledHint="Fixed by selected Apple hardware bezel"
                    onChange={(v) => updateActiveSubject({ outerRadius: v })}
                  />

                  <label
                    className="flex items-center justify-between text-[11px]"
                    style={{ opacity: isFixedHardware ? 0.45 : 1 }}
                  >
                    <span style={{ color: 'var(--text-secondary)' }}>Concentric Inner Radius Lock</span>
                    <input
                      type="checkbox"
                      disabled={isFixedHardware}
                      checked={activeSubject.concentricLock}
                      onChange={(e) => updateActiveSubject({ concentricLock: e.target.checked })}
                    />
                  </label>

                  <ScrubbableNumberInput
                    label="Squircle Curvature"
                    value={Math.round(activeSubject.squircleSmoothing * 100)}
                    min={0}
                    max={60}
                    unit="%"
                    defaultValue={35}
                    onChange={(v) => updateActiveSubject({ squircleSmoothing: v / 100 })}
                  />

                  <ScrubbableNumberInput
                    label="Screenshot Inset"
                    value={activeSubject.inset.top}
                    min={0}
                    max={48}
                    unit="px"
                    defaultValue={0}
                    disabled={isFixedHardware}
                    disabledHint="Inset disabled on fixed Apple hardware frames"
                    extraRight={
                      <input
                        type="color"
                        disabled={isFixedHardware}
                        value={activeSubject.inset.fill}
                        onChange={(e) =>
                          updateActiveSubject({
                            inset: { ...activeSubject.inset, fill: e.target.value },
                          })
                        }
                        aria-label="Inset matte color"
                        className="h-4 w-5 cursor-pointer rounded border-0 bg-transparent p-0 disabled:opacity-40"
                      />
                    }
                    onChange={(v) =>
                      updateActiveSubject({
                        inset: { ...activeSubject.inset, top: v, right: v, bottom: v, left: v },
                      })
                    }
                  />
                </div>
              );
            })()}
          </>
        )}

        {activeTab === 'layout' && (
          <>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Canvas Ratio &amp; Platform
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateDoc((d) => {
                      d.canvas.showSafeZones = !d.canvas.showSafeZones;
                    })
                  }
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: doc.canvas.showSafeZones
                      ? 'var(--accent-primary)'
                      : 'var(--surface-raised)',
                    color: doc.canvas.showSafeZones ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                  }}
                >
                  <LayoutTemplate className="h-3 w-3" /> Safe Zones
                </button>
              </div>

              <select
                value={doc.canvas.presetId}
                onChange={(e) => applyPlatformPreset(e.target.value)}
                aria-label="Platform export preset"
                className="studio-focus h-8 w-full rounded-lg px-2 text-xs"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {(['Social', 'Dev & Web', 'App Stores'] as const).map((cat) => (
                  <optgroup key={cat} label={cat}>
                    {PLATFORM_PRESETS.filter((p) => p.category === cat).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} ({p.width > 0 ? `${p.width}×${p.height}` : 'Fit'})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <p className="mt-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {currentPreset.note}
              </p>
            </div>

            <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <ScrubbableNumberInput
                label="Canvas Padding"
                value={doc.canvas.padding}
                min={0}
                max={220}
                unit="px"
                defaultValue={64}
                onChange={(v) =>
                  updateDoc((d) => {
                    d.canvas.padding = v;
                  })
                }
              />
              <ScrubbableNumberInput
                label="Mockup Scale"
                value={Math.round(activeSubject.position.scale * 100)}
                min={35}
                max={160}
                unit="%"
                defaultValue={100}
                onChange={(v) =>
                  updateActiveSubject({
                    position: { ...activeSubject.position, scale: v / 100 },
                  })
                }
              />
              <ScrubbableNumberInput
                label="2D Rotation"
                value={activeSubject.rotationDeg}
                min={-45}
                max={45}
                unit="°"
                defaultValue={0}
                onChange={(v) => updateActiveSubject({ rotationDeg: v })}
              />
            </div>

            {/* 9-Point Position Anchor Grid (normalized -0.9..+0.9 across free canvas margin) */}
            <div className="border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <span className="mb-1.5 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                9-Point Canvas Alignment
              </span>
              <div className="grid grid-cols-3 gap-1">
                {[-0.9, 0, 0.9].map((py) =>
                  [-0.9, 0, 0.9].map((px) => {
                    const active =
                      Math.abs(activeSubject.position.x - px) < 0.08 &&
                      Math.abs(activeSubject.position.y - py) < 0.08;
                    return (
                      <button
                        key={`${px}-${py}`}
                        type="button"
                        onClick={() =>
                          updateActiveSubject({
                            position: { ...activeSubject.position, x: px, y: py },
                          })
                        }
                        aria-label={`Align X ${px} Y ${py}`}
                        className="h-6 rounded transition"
                        style={{
                          backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                          border: '1px solid var(--border-hairline)',
                        }}
                      >
                        <span
                          className="mx-auto block h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: active ? 'var(--accent-foreground)' : 'var(--text-muted)',
                          }}
                        />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* 6-Layer Realistic Shadow Engine */}
            {/* Export watermarks (off by default), shareable Style Link, and full document reset */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <span className="block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Realistic Multi-Stop Shadow
              </span>
              <div className="grid grid-cols-4 gap-1">
                {(['none', 'hug', 'spread', 'glow'] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() =>
                      updateDoc((d) => {
                        d.shadow.preset = sp;
                      })
                    }
                    className="studio-focus h-6 rounded text-[10px] font-medium capitalize"
                    style={{
                      backgroundColor:
                        doc.shadow.preset === sp ? 'var(--accent-primary)' : 'var(--surface-raised)',
                      color:
                        doc.shadow.preset === sp
                          ? 'var(--accent-foreground)'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {sp}
                  </button>
                ))}
              </div>
              <ScrubbableNumberInput
                label="Elevation"
                value={doc.shadow.elevation}
                min={0}
                max={100}
                unit=""
                defaultValue={62}
                onChange={(v) =>
                  updateDoc((d) => {
                    d.shadow.elevation = v;
                  })
                }
              />
              <ScrubbableNumberInput
                label="Shadow Opacity"
                value={Math.round(doc.shadow.opacity * 100)}
                min={0}
                max={100}
                unit="%"
                defaultValue={85}
                onChange={(v) =>
                  updateDoc((d) => {
                    d.shadow.opacity = v / 100;
                  })
                }
              />
              <ScrubbableNumberInput
                label="Shadow Angle"
                value={doc.shadow.angleDeg}
                min={0}
                max={360}
                unit="°"
                defaultValue={115}
                disabled={doc.shadow.preset === 'none' || doc.shadow.preset === 'glow'}
                disabledHint="Shadow angle applies to directional Hug and Spread presets"
                onChange={(v) =>
                  updateDoc((d) => {
                    d.shadow.angleDeg = v;
                  })
                }
              />
            </div>

            {/* WebGL2 3D Tilt & ACES Glare */}
            {/* Export watermarks (off by default), shareable Style Link, and full document reset */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  3D WebGL2 Tilt &amp; Glare
                </span>
                <button
                  type="button"
                  onClick={() => updateActiveSubject({ tiltX: 0, tiltY: 0, screenGlare: 0 })}
                  className="text-[10px] hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Flatten
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {TILT_3D_PRESETS.map((tp) => {
                  const active =
                    Math.abs(activeSubject.tiltX - tp.tiltX) < 0.5 &&
                    Math.abs(activeSubject.tiltY - tp.tiltY) < 0.5;
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() =>
                        updateActiveSubject({
                          tiltX: tp.tiltX,
                          tiltY: tp.tiltY,
                          screenGlare: tp.glare,
                        })
                      }
                      className="studio-focus h-6 truncate rounded px-1 text-[10px]"
                      style={{
                        backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                        border: '1px solid var(--border-hairline)',
                        color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                      }}
                    >
                      {tp.label}
                    </button>
                  );
                })}
              </div>
              <ScrubbableNumberInput
                label="Tilt X (Pitch)"
                value={activeSubject.tiltX}
                min={-35}
                max={35}
                unit="°"
                defaultValue={0}
                onChange={(v) => updateActiveSubject({ tiltX: v })}
              />
              <ScrubbableNumberInput
                label="Tilt Y (Yaw)"
                value={activeSubject.tiltY}
                min={-38}
                max={38}
                unit="°"
                defaultValue={0}
                onChange={(v) => updateActiveSubject({ tiltY: v })}
              />
              <ScrubbableNumberInput
                label="ACES Glare"
                value={Math.round(activeSubject.screenGlare * 100)}
                min={0}
                max={85}
                unit="%"
                defaultValue={25}
                onChange={(v) => updateActiveSubject({ screenGlare: v / 100 })}
              />
              <ScrubbableNumberInput
                label="Perspective Depth"
                value={activeSubject.perspective}
                min={600}
                max={2400}
                step={20}
                unit=""
                defaultValue={1400}
                disabled={activeSubject.tiltX === 0 && activeSubject.tiltY === 0}
                disabledHint="Adjust Tilt X or Tilt Y above 0° to see 3D lens perspective"
                onChange={(v) => updateActiveSubject({ perspective: v })}
              />
            </div>
          </>
        )}

        {activeTab === 'layers' && (
          <div className="space-y-4">
            <LayersPanel />

            {/* Export watermarks (off by default), shareable Style Link, and full document reset */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <span className="block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Export &amp; Utility
              </span>

              <label className="flex items-center justify-between text-[11px]">
                <span style={{ color: 'var(--text-secondary)' }}>Opt-in corner watermark</span>
                <input
                  type="checkbox"
                  checked={doc.canvas.optInWatermark}
                  onChange={(e) =>
                    updateDoc((d) => {
                      d.canvas.optInWatermark = e.target.checked;
                    })
                  }
                />
              </label>

              <button
                type="button"
                onClick={onCopyStyleLink}
                className="studio-focus flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-medium"
                style={{
                  backgroundColor: 'var(--surface-raised)',
                  border: '1px solid var(--border-hairline)',
                  color: styleLinkCopied ? 'var(--status-success)' : 'var(--text-primary)',
                }}
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{styleLinkCopied ? 'Style Link Copied!' : 'Copy Shareable Style Link'}</span>
              </button>

              <button
                type="button"
                onClick={resetDocument}
                className="studio-focus flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-medium"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--status-danger)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Studio Settings</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Permanent DistriDash Attribution Banner inside right inspector footer */}
      <div
        className={`${mobileOpen ? 'block' : 'hidden lg:block'} shrink-0 border-t p-2.5`}
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--surface-canvas)',
        }}
      >
        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier"
          target="_blank"
          rel="noopener noreferrer"
          className="studio-focus group block rounded-xl p-2.5 transition hover:opacity-95"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--accent-primary)' }}>
            Beyond Screenshots · DistriDash
          </div>
          <div className="mt-0.5 text-[11px] font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
            Track which X, Reddit &amp; HN posts bring real signups and Stripe MRR
          </div>
          <div className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-semibold" style={{ color: 'var(--accent-primary)' }}>
            <span>Explore DistriDash</span>
            <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
          </div>
        </a>
      </div>
    </aside>
  );
}
