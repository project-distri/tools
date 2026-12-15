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
  Bookmark,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Layers,
  LayoutTemplate,
  Link2,
  Palette,
  Plus,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  DEVICE_FRAME_SPECS,
  HARDWARE_FINISH_PALETTES,
  isHardwareDeviceFrame,
} from '../../state/presets/devices';
import { findPlatformPreset, PLATFORM_PRESETS } from '../../state/presets/platforms';
import { LOOK_RECIPES } from '../../state/presets/looks';
import { ALL_STYLE_PRESETS } from '../../state/presets/styles';
import {
  createBrandKitFromDocument,
  loadBrandKits,
  saveBrandKits,
} from '../../state/persistence';
import type { LoadedAssetEntry } from '../../engine/renderer2d';
import { computeSubjectLayout } from '../../engine/geometry';
import { useStudioStore, type InspectorTabId } from '../../state/store';
import type {
  BackdropTextureId,
  BorderTreatment,
  BrandKit,
  CanvasAnchorId,
  FrameStyle,
  HardwareFinishId,
  HeaderOverlayConfig,
  ProgressiveBlurMode,
  StackSpec,
  TrafficLightStyle,
  VfxOverlayId,
} from '../../types/studio';
import { LiveStyleThumb } from '../LiveStyleThumb';
import { LayersPanel } from './LayersPanel';
import { ScrubbableNumberInput } from './ScrubbableNumberInput';

/** Props for {@link RightInspector}. */
interface RightInspectorProps {
  /** Active asset map used to render live miniature screenshots inside Style thumbnails. */
  assets: Map<string, LoadedAssetEntry>;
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
  { id: 'arc-dark', label: 'Arc Browser Dark' },
  { id: 'arc-light', label: 'Arc Browser Light' },
  { id: 'browser-minimal-dark', label: 'Browser Dark' },
  { id: 'browser-minimal-light', label: 'Browser Light' },
  { id: 'browser-full-dark', label: 'URL Bar Dark' },
  { id: 'browser-full-light', label: 'URL Bar Light' },
  { id: 'windows11-dark', label: 'Windows 11 Dark' },
  { id: 'windows11-light', label: 'Windows 11 Light' },
  { id: 'design-canvas', label: 'Design Canvas' },
  { id: 'outline', label: 'Minimal Stroke' },
  { id: 'none', label: 'No Frame' },
];

const FINISH_OPTIONS = Object.values(HARDWARE_FINISH_PALETTES);

/** Physical device chassis presets derived from `DEVICE_FRAME_SPECS`. */
const DEVICE_OPTIONS = Object.values(DEVICE_FRAME_SPECS).filter(Boolean);

/**
 * Curated 3D perspective presets pairing pitch (`tiltX` deg), yaw (`tiltY` deg),
 * and ACES specular screen glare (`0..1`) for `webglTilt.ts`.
 */
const TILT_3D_PRESETS: Array<{ id: string; label: string; tiltX: number; tiltY: number; glare: number }> = [
  { id: 'flat', label: 'Flat', tiltX: 0, tiltY: 0, glare: 0 },
  { id: 'subtle-r', label: 'Soft Right', tiltX: 4, tiltY: -8, glare: 0.12 },
  { id: 'subtle-l', label: 'Soft Left', tiltX: 4, tiltY: 8, glare: 0.12 },
  { id: 'keynote', label: 'Keynote', tiltX: 7, tiltY: -14, glare: 0.16 },
  { id: 'stage-up', label: 'Stage Up', tiltX: 12, tiltY: 0, glare: 0.18 },
  { id: 'hero-iso', label: 'Hero 3D', tiltX: 9, tiltY: 14, glare: 0.18 },
];

/**
 * Tabbed inspector panel controlling backdrops, frames/devices, canvas layout/shadows/3D, and layers.
 */
export function RightInspector({
  assets,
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
  const applyLookRecipe = useStudioStore((s) => s.applyLookRecipe);
  const applyBrandKit = useStudioStore((s) => s.applyBrandKit);
  const resetDocument = useStudioStore((s) => s.resetDocument);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'mesh' | 'gradient' | 'solid' | 'pattern' | 'wallpaper'>('all');
  const [showAllLooks, setShowAllLooks] = useState(false);
  const [showAllGallery, setShowAllGallery] = useState(false);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [brandKits, setBrandKits] = useState<BrandKit[]>(() => loadBrandKits());
  const [savingKit, setSavingKit] = useState(false);
  const [kitName, setKitName] = useState('');
  const [kitHandle, setKitHandle] = useState('');

  // Resolve active subject (Multi-Screen mode allows selecting individual slots).
  const activeSubject =
    doc.subjects.find((s) => s.id === doc.ui.activeSubjectId) ?? doc.subjects[0]!;
  const currentPreset = findPlatformPreset(doc.canvas.presetId);
  const liveLayout = computeSubjectLayout(activeSubject, doc, 1);
  const isAutoCanvas = doc.canvas.presetId === 'auto';
  const featuredIds = [
    'from-your-shot',
    'midnight-stage',
    'sherbet',
    'sea-glass-stack',
    'apple-keynote',
    'swiss-minimal',
  ];
  const visibleLooks = showAllLooks
    ? LOOK_RECIPES
    : featuredIds
        .map((id) => LOOK_RECIPES.find((r) => r.id === id))
        .filter((r): r is (typeof LOOK_RECIPES)[number] => Boolean(r));
  const headerCfg: HeaderOverlayConfig = doc.header ?? {
    enabled: false,
    layout: 'top',
    eyebrow: '',
    headline: '',
    subtitle: '',
    align: 'center',
    fontScale: 1,
    colorMode: 'auto',
  };

  const patchHeader = (patch: Partial<HeaderOverlayConfig>) =>
    updateDoc((d) => {
      d.header = { ...(d.header ?? headerCfg), ...patch };
    });

  const handleSaveBrandKit = () => {
    const kit = createBrandKitFromDocument(doc, kitName || 'My Brand Kit', kitHandle);
    const next = [kit, ...brandKits].slice(0, 24);
    setBrandKits(next);
    saveBrandKits(next);
    setKitName('');
    setSavingKit(false);
  };

  const handleDeleteBrandKit = (id: string) => {
    const next = brandKits.filter((k) => k.id !== id);
    setBrandKits(next);
    saveBrandKits(next);
  };
  const activeTab = doc.ui.inspectorTab;
  const activePresetDef = ALL_STYLE_PRESETS.find((p) => p.id === doc.background.presetId);
  const filteredGalleryPresets =
    galleryFilter === 'all'
      ? ALL_STYLE_PRESETS
      : ALL_STYLE_PRESETS.filter((p) => p.category === galleryFilter);
  const visibleGalleryPresets =
    showAllGallery || galleryFilter !== 'all'
      ? filteredGalleryPresets
      : filteredGalleryPresets.slice(0, 15);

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
      className={`flex shrink-0 flex-col border-t lg:w-[324px] lg:border-t-0 lg:border-l ${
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
            {/* One-Click Full Look Recipes (Backdrop + Chrome + Shadow + 3D Tilt) */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  <Wand2 className="h-3 w-3" style={{ color: 'var(--accent-primary)' }} />
                  Styles ({LOOK_RECIPES.length})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setUi({ candyJarOpen: true })}
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold transition hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--surface-raised)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--accent-primary)',
                    }}
                  >
                    Candy Jar (G)
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllLooks((v) => !v)}
                    className="text-[10px] font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {showAllLooks ? 'Show 6' : 'Expand'}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {visibleLooks.map((look, idx) => {
                  const selected = doc.ui.activeLookId === look.id;
                  return (
                    <button
                      key={look.id}
                      type="button"
                      onClick={() => applyLookRecipe(look.id)}
                      className="studio-focus flex flex-col overflow-hidden rounded-lg text-left transition hover:opacity-95"
                      style={{
                        backgroundColor: 'var(--surface-raised)',
                        border: selected
                          ? '1px solid var(--accent-primary)'
                          : '1px solid var(--border-hairline)',
                      }}
                    >
                      <LiveStyleThumb
                        recipe={look}
                        doc={doc}
                        activeSubject={activeSubject}
                        assets={assets}
                        swatches={doc.ui.extractedSwatches}
                        width={160}
                        height={96}
                        staggerIndex={idx}
                        className="h-14 w-full border-b border-white/10"
                      />
                      <span className="w-full px-2 py-1.5">
                        <span className="block truncate text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {look.name}
                        </span>
                        <span className="block truncate text-[9px]" style={{ color: 'var(--text-muted)' }}>
                          {look.subtitle}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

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

            {/* Client-Side Saved Brand Kits */}
            <div className="rounded-lg border p-2" style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--surface-canvas)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  <Bookmark className="h-3 w-3" style={{ color: 'var(--accent-primary)' }} />
                  Brand Kits ({brandKits.length})
                </span>
                <button
                  type="button"
                  onClick={() => setSavingKit((v) => !v)}
                  className="inline-flex items-center gap-0.5 text-[10px] font-medium hover:underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <Plus className="h-3 w-3" />
                  {savingKit ? 'Cancel' : 'Save Current'}
                </button>
              </div>
              {savingKit && (
                <div className="mt-2 space-y-1.5">
                  <input
                    id="studio-brand-kit-name"
                    name="brandKitName"
                    type="text"
                    placeholder="Kit name (e.g. Acme Dark)"
                    value={kitName}
                    onChange={(e) => setKitName(e.target.value)}
                    aria-label="Brand kit name"
                    className="studio-focus h-7 w-full rounded px-2 text-[11px]"
                    style={{
                      backgroundColor: 'var(--surface-raised)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <div className="flex gap-1.5">
                    <input
                      id="studio-brand-kit-handle"
                      name="brandKitHandle"
                      type="text"
                      placeholder="Handle (optional, e.g. @acme)"
                      value={kitHandle}
                      onChange={(e) => setKitHandle(e.target.value)}
                      aria-label="Brand kit corner signature handle"
                      className="studio-focus h-7 min-w-0 flex-1 rounded px-2 text-[11px]"
                      style={{
                        backgroundColor: 'var(--surface-raised)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleSaveBrandKit}
                      className="studio-focus h-7 rounded px-2.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--accent-primary)',
                        color: 'var(--accent-foreground)',
                      }}
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
              {brandKits.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {brandKits.map((kit) => (
                    <div
                      key={kit.id}
                      className="inline-flex items-center rounded-md border"
                      style={{
                        backgroundColor: 'var(--surface-raised)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => applyBrandKit(kit)}
                        title={`Apply ${kit.name}${kit.brandHandle ? ` (${kit.brandHandle})` : ''}`}
                        className="inline-flex items-center gap-1.5 px-2 py-1 text-[10px] font-medium"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-white/20"
                          style={{
                            background: `linear-gradient(135deg, ${kit.primaryColor}, ${kit.secondaryColor})`,
                          }}
                        />
                        <span className="max-w-[95px] truncate">{kit.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBrandKit(kit.id)}
                        aria-label={`Delete ${kit.name}`}
                        className="px-1 py-1 opacity-60 hover:opacity-100"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                !savingKit && (
                  <p className="mt-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    Save your gradient, frame, radius, and handle locally for instant reuse.
                  </p>
                )
              )}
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
                {visibleGalleryPresets.map((preset) => {
                  const selected = doc.background.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onApplyStylePreset(preset.id)}
                      title={`${preset.name} (${preset.category})`}
                      className="h-7 w-full rounded-md transition hover:scale-105"
                      style={{
                        background: preset.swatchCss,
                        outline: selected ? '2px solid var(--accent-primary)' : '1px solid rgba(255,255,255,0.12)',
                        outlineOffset: selected ? '1px' : '0px',
                      }}
                    />
                  );
                })}
              </div>
              {galleryFilter === 'all' && filteredGalleryPresets.length > 15 && (
                <button
                  type="button"
                  onClick={() => setShowAllGallery((v) => !v)}
                  className="mt-1.5 text-[10px] font-medium hover:underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  {showAllGallery ? 'Show fewer swatches' : `Show all ${filteredGalleryPresets.length} backdrops`}
                </button>
              )}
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

            {doc.background.mode === 'conic' && (
              <ScrubbableNumberInput
                label="Conic Sweep Angle"
                value={doc.background.conicAngle ?? 200}
                min={0}
                max={360}
                unit="°"
                defaultValue={200}
                onChange={(v) =>
                  updateDoc((d) => {
                    d.background.conicAngle = v;
                  })
                }
              />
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

            <div className="border-t pt-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
              <button
                type="button"
                onClick={() => setEffectsOpen((o) => !o)}
                className="flex w-full items-center justify-between text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>Texture, VFX &amp; Floor Mirror</span>
                {effectsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>

              {(effectsOpen ||
                Boolean(doc.background.floorReflection) ||
                (doc.background.texture && doc.background.texture !== 'none') ||
                (doc.background.spotlightIntensity ?? 0) > 0 ||
                (doc.background.vfxOverlay && doc.background.vfxOverlay !== 'none')) && (
                <div className="mt-2.5 space-y-2.5">
                  <div>
                    <span className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Surface Texture (Paper / Weave)
                    </span>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { id: 'none', label: 'Smooth' },
                          { id: 'paper', label: 'Paper' },
                          { id: 'canvas', label: 'Canvas' },
                          { id: 'halftone', label: 'Halftone' },
                        ] as Array<{ id: BackdropTextureId; label: string }>
                      ).map((tex) => {
                        const active = (doc.background.texture ?? 'none') === tex.id;
                        return (
                          <button
                            key={tex.id}
                            type="button"
                            onClick={() =>
                              updateDoc((d) => {
                                d.background.texture = tex.id;
                              })
                            }
                            className="studio-focus h-6 rounded text-[10px] font-medium"
                            style={{
                              backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                              border: '1px solid var(--border-hairline)',
                              color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                            }}
                          >
                            {tex.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {doc.background.texture && doc.background.texture !== 'none' && (
                    <ScrubbableNumberInput
                      label="Texture Depth"
                      value={Math.round((doc.background.textureOpacity ?? 0.35) * 100)}
                      min={5}
                      max={100}
                      unit="%"
                      defaultValue={35}
                      onChange={(v) =>
                        updateDoc((d) => {
                          d.background.textureOpacity = v / 100;
                        })
                      }
                    />
                  )}
                  <ScrubbableNumberInput
                    label="Stage Spotlight"
                    value={Math.round((doc.background.spotlightIntensity ?? 0) * 100)}
                    min={0}
                    max={100}
                    unit="%"
                    defaultValue={0}
                    onChange={(v) =>
                      updateDoc((d) => {
                        d.background.spotlightIntensity = v / 100;
                      })
                    }
                  />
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

                  <label className="flex items-center justify-between text-[11px]">
                    <span style={{ color: 'var(--text-secondary)' }}>Anti-Banding Dither</span>
                    <input
                      id="studio-dither-toggle"
                      name="backdropDither"
                      type="checkbox"
                      checked={Boolean(doc.background.dither ?? true)}
                      onChange={(e) =>
                        updateDoc((d) => {
                          d.background.dither = e.target.checked;
                        })
                      }
                    />
                  </label>

                  <label className="flex items-center justify-between text-[11px]">
                    <span style={{ color: 'var(--text-secondary)' }}>Soft Floor Mirror Reflection</span>
                    <input
                      id="studio-floor-reflection"
                      name="floorReflection"
                      type="checkbox"
                      checked={Boolean(doc.background.floorReflection)}
                      onChange={(e) =>
                        updateDoc((d) => {
                          d.background.floorReflection = e.target.checked;
                        })
                      }
                    />
                  </label>

                  <div>
                    <span className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Lighting &amp; Stage VFX
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'none', label: 'Clean' },
                          { id: 'light-leak', label: 'Light Leak' },
                          { id: 'spotlight-beam', label: 'Spotlight' },
                          { id: 'floor-grid', label: 'Floor Grid' },
                          { id: 'halftone', label: 'Halftone' },
                        ] as Array<{ id: VfxOverlayId; label: string }>
                      ).map((fx) => {
                        const active = (doc.background.vfxOverlay ?? 'none') === fx.id;
                        return (
                          <button
                            key={fx.id}
                            type="button"
                            onClick={() =>
                              updateDoc((d) => {
                                d.background.vfxOverlay = fx.id;
                              })
                            }
                            className="studio-focus h-6 rounded px-1 text-[10px] font-medium"
                            style={{
                              backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                              border: '1px solid var(--border-hairline)',
                              color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                            }}
                          >
                            {fx.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {doc.background.vfxOverlay && doc.background.vfxOverlay !== 'none' && (
                    <ScrubbableNumberInput
                      label="FX Intensity"
                      value={Math.round((doc.background.vfxIntensity ?? 0.65) * 100)}
                      min={10}
                      max={100}
                      unit="%"
                      defaultValue={65}
                      onChange={(v) =>
                        updateDoc((d) => {
                          d.background.vfxIntensity = v / 100;
                        })
                      }
                    />
                  )}
                </div>
              )}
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

              {isHardwareDeviceFrame(activeSubject.frameStyle) && (
                <div className="mt-2.5">
                  <span className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Metallic Chassis Finish
                  </span>
                  <div className="flex items-center gap-1.5">
                    {FINISH_OPTIONS.map((fin: { id: HardwareFinishId; label: string; shellColor: string }) => {
                      const active = (activeSubject.hardwareFinish ?? 'default') === fin.id;
                      return (
                        <button
                          key={fin.id}
                          type="button"
                          title={fin.label}
                          aria-label={`Hardware finish: ${fin.label}`}
                          onClick={() => updateActiveSubject({ hardwareFinish: fin.id })}
                          className="studio-focus h-6 flex-1 rounded-md border border-white/20 transition hover:scale-105"
                          style={{
                            backgroundColor: fin.shellColor,
                            outline: active ? '2px solid var(--accent-primary)' : 'none',
                            outlineOffset: '1px',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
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
                  activeSubject.frameStyle === 'browser-full-dark' ||
                  activeSubject.frameStyle === 'design-canvas') && (
                  <div>
                    <label htmlFor="studio-frame-title" className="mb-1 block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {activeSubject.frameStyle === 'design-canvas' ? 'Artboard Frame Label' : 'Window / Tab Title'}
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

            {/* Progressive Edge Depth-of-Field Blur over screenshot boundary */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <span className="block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Edge Depth Blur (Screenshot Focus)
              </span>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'none', label: 'Off' },
                    { id: 'bottom-up', label: 'Bottom' },
                    { id: 'top-down', label: 'Top' },
                    { id: 'radial', label: 'Radial' },
                  ] as Array<{ id: ProgressiveBlurMode; label: string }>
                ).map((bm) => {
                  const active = (activeSubject.progressiveBlur ?? 'none') === bm.id;
                  return (
                    <button
                      key={bm.id}
                      type="button"
                      onClick={() => updateActiveSubject({ progressiveBlur: bm.id })}
                      className="studio-focus h-6 rounded text-[10px] font-medium"
                      style={{
                        backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                        border: '1px solid var(--border-hairline)',
                        color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                      }}
                    >
                      {bm.label}
                    </button>
                  );
                })}
              </div>
              {activeSubject.progressiveBlur && activeSubject.progressiveBlur !== 'none' && (
                <ScrubbableNumberInput
                  label="Blur Radius"
                  value={activeSubject.progressiveBlurRadius ?? 10}
                  min={2}
                  max={24}
                  unit="px"
                  defaultValue={10}
                  onChange={(v) => updateActiveSubject({ progressiveBlurRadius: v })}
                />
              )}
            </div>

            {/* ShotCandy Fanned Ghost Card Stack */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Ghost Card Stack
                </span>
                <div className="flex gap-1">
                  {[0, 1, 2, 3].map((cnt) => {
                    const active = (activeSubject.stack?.count ?? 0) === cnt;
                    return (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => {
                          if (cnt === 0) {
                            updateActiveSubject({ stack: null });
                          } else {
                            const prev: StackSpec = activeSubject.stack ?? {
                              count: cnt,
                              offsetX: 16,
                              offsetY: 14,
                              rotateDeg: 0,
                              shrink: 0.035,
                              color: 'auto',
                            };
                            updateActiveSubject({ stack: { ...prev, count: cnt } });
                          }
                        }}
                        className="studio-focus h-5 w-6 rounded text-[10px] font-medium"
                        style={{
                          backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                          border: '1px solid var(--border-hairline)',
                          color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                        }}
                      >
                        {cnt === 0 ? '0' : cnt}
                      </button>
                    );
                  })}
                </div>
              </div>
              {activeSubject.stack && activeSubject.stack.count > 0 && (
                <div className="space-y-1.5">
                  <ScrubbableNumberInput
                    label="Stack Offset X"
                    value={activeSubject.stack.offsetX}
                    min={-40}
                    max={40}
                    unit="px"
                    defaultValue={16}
                    onChange={(v) =>
                      activeSubject.stack &&
                      updateActiveSubject({ stack: { ...activeSubject.stack, offsetX: v } })
                    }
                  />
                  <ScrubbableNumberInput
                    label="Stack Offset Y"
                    value={activeSubject.stack.offsetY}
                    min={-40}
                    max={40}
                    unit="px"
                    defaultValue={14}
                    onChange={(v) =>
                      activeSubject.stack &&
                      updateActiveSubject({ stack: { ...activeSubject.stack, offsetY: v } })
                    }
                  />
                  <ScrubbableNumberInput
                    label="Stack Fan Angle"
                    value={activeSubject.stack.rotateDeg}
                    min={-15}
                    max={15}
                    step={0.5}
                    unit="°"
                    defaultValue={0}
                    onChange={(v) =>
                      activeSubject.stack &&
                      updateActiveSubject({ stack: { ...activeSubject.stack, rotateDeg: v } })
                    }
                  />
                </div>
              )}
            </div>

            {/* ShotCandy Tall-Page Capture Cap, Bottom Edge Fade & Crisp Pixel Sampling */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <span className="block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Tall Capture &amp; Resampling
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'auto', label: 'Auto Cap' },
                    { id: 'top', label: 'Top Hero' },
                    { id: 'full', label: 'Full Page' },
                  ] as const
                ).map((tm) => {
                  const active = (activeSubject.tallMode ?? 'auto') === tm.id;
                  return (
                    <button
                      key={tm.id}
                      type="button"
                      onClick={() => updateActiveSubject({ tallMode: tm.id })}
                      className="studio-focus h-6 rounded text-[10px] font-medium"
                      style={{
                        backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                        border: '1px solid var(--border-hairline)',
                        color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                      }}
                    >
                      {tm.label}
                    </button>
                  );
                })}
              </div>
              <ScrubbableNumberInput
                label="Bottom Fade"
                value={Math.round((activeSubject.bottomFade ?? 0) * 100)}
                min={0}
                max={50}
                unit="%"
                defaultValue={0}
                onChange={(v) => updateActiveSubject({ bottomFade: v / 100 })}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Scaling Filter
                </span>
                <div className="flex gap-1">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'smooth', label: 'Smooth' },
                      { id: 'pixel', label: 'Crisp' },
                    ] as const
                  ).map((sm) => {
                    const active = (activeSubject.imageSampling ?? 'auto') === sm.id;
                    return (
                      <button
                        key={sm.id}
                        type="button"
                        onClick={() => updateActiveSubject({ imageSampling: sm.id })}
                        className="studio-focus h-5 rounded px-2 text-[10px] font-medium"
                        style={{
                          backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                          border: '1px solid var(--border-hairline)',
                          color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                        }}
                      >
                        {sm.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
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
              <div
                className="mt-1.5 flex items-center justify-between rounded px-2 py-1 text-[10px] font-medium"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>Output (1×): {liveLayout.canvasWidth} × {liveLayout.canvasHeight} px</span>
                <span style={{ color: 'var(--accent-primary)' }}>
                  {isAutoCanvas ? 'Auto-Hug' : currentPreset.ratioLabel}
                </span>
              </div>
            </div>

            <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <div>
                <ScrubbableNumberInput
                  label={isAutoCanvas ? 'Outer Cushion' : 'Safe Frame Margin'}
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
                <p className="mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {isAutoCanvas
                    ? 'Expands backdrop canvas evenly around the scaled mockup.'
                    : 'Reserves outer breathing room inside the fixed aspect canvas.'}
                </p>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveSubject({
                        position: { x: 0, y: 0, scale: 1 },
                        rotationDeg: 0,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[10px] font-medium hover:underline"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    <Crosshair className="h-3 w-3" /> Center &amp; 100%
                  </button>
                </div>
                <ScrubbableNumberInput
                  label="Subject Zoom"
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
              </div>
              <ScrubbableNumberInput
                label="2D Rotation"
                value={activeSubject.rotationDeg}
                min={-45}
                max={45}
                unit="°"
                defaultValue={0}
                onChange={(v) => updateActiveSubject({ rotationDeg: v })}
              />

              {/* ShotCandy Fit Mode + 9-Point Anchor Pin + Edge Peek / Bleed */}
              <div className="space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Canvas Framing &amp; Bleed
                  </span>
                  <div className="flex gap-1">
                    {(
                      [
                        { id: 'contain', label: 'Contain' },
                        { id: 'auto', label: 'Smart' },
                        { id: 'fill', label: 'Fill' },
                      ] as const
                    ).map((fm) => {
                      const active = (doc.canvas.canvasFit ?? 'contain') === fm.id;
                      return (
                        <button
                          key={fm.id}
                          type="button"
                          onClick={() =>
                            updateDoc((d) => {
                              d.canvas.canvasFit = fm.id;
                            })
                          }
                          className="studio-focus h-5 rounded px-1.5 text-[10px] font-medium"
                          style={{
                            backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                            border: '1px solid var(--border-hairline)',
                            color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                          }}
                        >
                          {fm.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <ScrubbableNumberInput
                  label="Edge Peek / Bleed"
                  value={Math.round((doc.canvas.edgeBleed ?? 0) * 100)}
                  min={0}
                  max={65}
                  unit="%"
                  defaultValue={0}
                  onChange={(v) =>
                    updateDoc((d) => {
                      d.canvas.edgeBleed = v / 100;
                    })
                  }
                />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    Anchor / Peek Side
                  </span>
                  <div className="grid grid-cols-3 gap-0.5">
                    {(
                      [
                        'top-left',
                        'top',
                        'top-right',
                        'left',
                        'center',
                        'right',
                        'bottom-left',
                        'bottom',
                        'bottom-right',
                      ] as CanvasAnchorId[]
                    ).map((anch) => {
                      const active = (doc.canvas.canvasAnchor ?? 'center') === anch;
                      return (
                        <button
                          key={anch}
                          type="button"
                          title={`Anchor: ${anch}`}
                          aria-label={`Anchor ${anch}`}
                          onClick={() =>
                            updateDoc((d) => {
                              d.canvas.canvasAnchor = anch;
                            })
                          }
                          className="studio-focus h-4 w-5 rounded-[3px] border text-[8px]"
                          style={{
                            backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-canvas)',
                            borderColor: active ? 'var(--accent-primary)' : 'var(--border-hairline)',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Integrated Canvas Poster Headline Composer (reserves safe zone above/below/left) */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={headerCfg.enabled}
                    onChange={(e) => {
                      const nextEnabled = e.target.checked;
                      const needsSeed =
                        nextEnabled &&
                        !headerCfg.eyebrow &&
                        !headerCfg.headline &&
                        !headerCfg.subtitle;
                      patchHeader({
                        enabled: nextEnabled,
                        ...(needsSeed
                          ? {
                              eyebrow: 'v3.0 Release',
                              headline: 'Ship screenshots that stop scrolling.',
                              subtitle: 'Zero watermarks · Studio contrast in 1 click',
                            }
                          : {}),
                      });
                    }}
                  />
                  <span>Poster Headline Band</span>
                </label>
                {headerCfg.enabled && (
                  <button
                    type="button"
                    onClick={() =>
                      patchHeader({
                        eyebrow: 'v3.0 Release',
                        headline: 'Ship screenshots that stop scrolling.',
                        subtitle: 'Zero watermarks · Studio contrast in 1 click',
                      })
                    }
                    className="text-[10px] hover:underline"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    Demo Copy
                  </button>
                )}
              </div>

              {headerCfg.enabled && (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'top', label: 'Top Header' },
                        { id: 'bottom', label: 'Bottom Deck' },
                        { id: 'split-left', label: 'Split Hero' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchHeader({ layout: opt.id })}
                        className="studio-focus h-6 rounded text-[10px] font-medium"
                        style={{
                          backgroundColor:
                            headerCfg.layout === opt.id ? 'var(--accent-primary)' : 'var(--surface-raised)',
                          color:
                            headerCfg.layout === opt.id
                              ? 'var(--accent-foreground)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <input
                    id="studio-poster-eyebrow"
                    name="posterEyebrow"
                    type="text"
                    placeholder="Eyebrow badge (optional, e.g. LAUNCHING V3)"
                    value={headerCfg.eyebrow}
                    onChange={(e) => patchHeader({ eyebrow: e.target.value })}
                    aria-label="Poster eyebrow text"
                    className="studio-focus h-7 w-full rounded px-2 text-[11px]"
                    style={{
                      backgroundColor: 'var(--surface-canvas)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <input
                    id="studio-poster-headline"
                    name="posterHeadline"
                    type="text"
                    placeholder="Headline copy"
                    value={headerCfg.headline}
                    onChange={(e) => patchHeader({ headline: e.target.value })}
                    aria-label="Poster headline text"
                    className="studio-focus h-7 w-full rounded px-2 text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--surface-canvas)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <input
                    id="studio-poster-subtitle"
                    name="posterSubtitle"
                    type="text"
                    placeholder="Subtitle / deck (optional)"
                    value={headerCfg.subtitle}
                    onChange={(e) => patchHeader({ subtitle: e.target.value })}
                    aria-label="Poster subtitle text"
                    className="studio-focus h-7 w-full rounded px-2 text-[11px]"
                    style={{
                      backgroundColor: 'var(--surface-canvas)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />

                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="grid grid-cols-2 gap-1">
                      {(['left', 'center'] as const).map((al) => (
                        <button
                          key={al}
                          type="button"
                          disabled={headerCfg.layout === 'split-left'}
                          onClick={() => patchHeader({ align: al })}
                          className="h-6 rounded text-[10px] capitalize disabled:opacity-40"
                          style={{
                            backgroundColor:
                              headerCfg.align === al ? 'var(--surface-raised)' : 'transparent',
                            border: '1px solid var(--border-hairline)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {al}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['auto', 'light', 'dark'] as const).map((cm) => (
                        <button
                          key={cm}
                          type="button"
                          onClick={() => patchHeader({ colorMode: cm })}
                          className="h-6 rounded text-[10px] capitalize"
                          style={{
                            backgroundColor:
                              headerCfg.colorMode === cm ? 'var(--surface-raised)' : 'transparent',
                            border: '1px solid var(--border-hairline)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {cm}
                        </button>
                      ))}
                    </div>
                  </div>

                  <ScrubbableNumberInput
                    label="Text Scale"
                    value={Math.round(headerCfg.fontScale * 100)}
                    min={75}
                    max={145}
                    unit="%"
                    defaultValue={100}
                    onChange={(v) => patchHeader({ fontScale: v / 100 })}
                  />
                </div>
              )}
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
              <div className="grid grid-cols-3 gap-1">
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
              <ScrubbableNumberInput
                label="3D Chassis Thickness"
                value={activeSubject.extrudeDepth ?? 10}
                min={0}
                max={24}
                unit="px"
                defaultValue={10}
                disabled={activeSubject.tiltX === 0 && activeSubject.tiltY === 0}
                disabledHint="Extruded metallic bezel edge renders when 3D Tilt X or Y is non-zero"
                onChange={(v) => updateActiveSubject({ extrudeDepth: v })}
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
                <span style={{ color: 'var(--text-secondary)' }}>Opt-in corner signature</span>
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

              {doc.canvas.optInWatermark && (
                <input
                  id="studio-brand-signature"
                  name="brandSignature"
                  type="text"
                  value={doc.canvas.brandSignature ?? ''}
                  onChange={(e) =>
                    updateDoc((d) => {
                      d.canvas.brandSignature = e.target.value;
                    })
                  }
                  placeholder="distridash.com/tools or @yourhandle"
                  aria-label="Corner signature label"
                  className="studio-focus h-7 w-full rounded px-2 text-[11px]"
                  style={{
                    backgroundColor: 'var(--surface-canvas)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
              )}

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
        className={`${mobileOpen ? 'block' : 'hidden lg:block'} shrink-0 border-t px-2.5 py-2`}
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--surface-canvas)',
        }}
      >
        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier"
          target="_blank"
          rel="noopener noreferrer"
          className="studio-focus group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition hover:opacity-95"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--accent-primary)' }}>
              DistriDash
            </div>
            <div className="truncate text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
              Track which posts bring signups &amp; MRR
            </div>
          </div>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: 'var(--accent-primary)' }} />
        </a>
      </div>
    </aside>
  );
}
