/**
 * @module state/store
 *
 * Central Zustand store combining Immer immutable draft updates and Zundo temporal
 * undo/redo history for the Screenshot Beautifier studio.
 *
 * Role in app pipeline:
 * - Holds the canonical `StudioDocumentState` (undoable via `temporal`, limit 100 steps)
 *   alongside non-undoable `UiEphemeralState` (`ui` slice).
 * - Hydrates cold-start defaults, merges persisted `localStorage` snapshots, applies
 *   shareable `#s=` URL hash overrides, and initializes embed-aware UI theming.
 *
 * Inputs / Outputs:
 * - Reads `persistence.ts`, `presets/styles.ts`, `presets/platforms.ts`, and `shared/embed.ts`.
 * - Exports `useStudioStore` hook plus factory helpers `createDefaultSubject` and
 *   `createInitialDocumentState`.
 *
 * Critical Invariants & Gotchas:
 * - Zundo `partialize` + reference-identity `equality` strictly exclude `ui` from undo
 *   snapshots so hovering, selecting layers, toggling zoom, or stepping motion playback
 *   never pollutes the 100-entry undo stack or triggers spurious history pushes.
 * - `setMode` automatically coerces `exportPrefs.format` into a format supported by the
 *   target workspace (`svg`/`png`/`webp` for `code`, `mp4`/`webm`/`gif` for `motion`,
 *   raster formats for `screenshot`/`multi`/`batch`).
 * - `applyPlatformPreset` propagates `requireNoAlpha` into `exportPrefs.noAlpha24Bit` and
 *   switches `'transparent'` backgrounds back to `'mesh'` so App Store exports never ship alpha.
 */
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { temporal } from 'zundo';
import type {
  AnnotationLayer,
  AnnotationToolId,
  AppMode,
  AppStoreSetState,
  BatchItemConfig,
  BrandKit,
  HeaderOverlayConfig,
  MockupSubject,
  PostCardState,
  StudioDocumentState,
  UiThemePreference,
} from '../types/studio';
import { decodeStyleFromHash, loadPersistedDocument } from './persistence';
import { getStylePresetById, MESH_PRESETS } from './presets/styles';
import { getLookRecipeById, synthesizeAutoBackground } from './presets/looks';
import { findPlatformPreset } from './presets/platforms';
import { getInitialHashFromContext, getInitialEmbedTheme, isEmbedMode } from '../../../shared/embed';

/** Active section tab inside the right-hand studio inspector panel. */
export type InspectorTabId = 'background' | 'frame' | 'layout' | 'layers';

/** Cold-start TypeScript snippet shown in `'code'` mode before user edits. */
const DEFAULT_CODE_SAMPLE = `import { createClient } from '@distridash/sdk';

const analytics = createClient({
  projectKey: process.env.DISTRIDASH_PUBLIC_KEY,
  trackDarkSocial: true,
});

// Attribute organic social spikes directly to Stripe MRR
export async function trackLaunchEvent(channel: 'x' | 'reddit' | 'show_hn') {
  return analytics.recordConversion({
    source: channel,
    plan: 'pro_annual',
    revenueCents: 2900,
  });
}`;

/**
 * Constructs a `MockupSubject` populated with Retina (`144` PPI) cold-start defaults
 * and optional property overrides (used for both primary and multi-screen subjects).
 */
export function createDefaultSubject(overrides: Partial<MockupSubject> = {}): MockupSubject {
  return {
    id: overrides.id ?? 'subject-primary',
    assetId: overrides.assetId ?? 'sample-dashboard',
    name: overrides.name ?? 'Sample Dashboard',
    naturalWidth: overrides.naturalWidth ?? 1600,
    naturalHeight: overrides.naturalHeight ?? 1000,
    declaredPpi: overrides.declaredPpi ?? 144,
    crop: overrides.crop ?? { x: 0, y: 0, w: 1, h: 1 },
    autoBalance: overrides.autoBalance ?? false,
    inset: overrides.inset ?? { top: 0, right: 0, bottom: 0, left: 0, fill: '#0B0C10' },
    position: overrides.position ?? { x: 0, y: 0, scale: 1 },
    rotationDeg: overrides.rotationDeg ?? 0,
    tiltX: overrides.tiltX ?? 0,
    tiltY: overrides.tiltY ?? 0,
    perspective: overrides.perspective ?? 1400,
    screenGlare: overrides.screenGlare ?? 0.25,
    frameStyle: overrides.frameStyle ?? 'macos-dark',
    trafficLights: overrides.trafficLights ?? 'color',
    borderTreatment: overrides.borderTreatment ?? 'solid',
    borderWidth: overrides.borderWidth ?? 1,
    outerRadius: overrides.outerRadius ?? 18,
    concentricLock: overrides.concentricLock ?? true,
    squircleSmoothing: overrides.squircleSmoothing ?? 0.35,
    genericBezelWidth: overrides.genericBezelWidth ?? 14,
    genericBezelColor: overrides.genericBezelColor ?? '#1F2024',
    urlBarText: overrides.urlBarText ?? 'distridash.com/dashboard',
    windowTitle: overrides.windowTitle ?? 'DistriDash Studio',
    windowsSearchBar: overrides.windowsSearchBar ?? false,
    hardwareFinish: overrides.hardwareFinish ?? 'default',
    extrudeDepth: overrides.extrudeDepth ?? 10,
    progressiveBlur: overrides.progressiveBlur ?? 'none',
    progressiveBlurRadius: overrides.progressiveBlurRadius ?? 10,
    stack: overrides.stack ?? null,
    tallMode: overrides.tallMode ?? 'auto',
    bottomFade: overrides.bottomFade ?? 0,
    imageSampling: overrides.imageSampling ?? 'auto',
  };
}

/** Enforces a full normalized `[0, 1]` crop rectangle on newly created default subjects. */
// Fix clean normalized CropRect default cleanly
function normalizeDefaultSubject(subject: MockupSubject): MockupSubject {
  return {
    ...subject,
    crop: { x: 0, y: 0, w: 1, h: 1 },
  };
}

/** Creates default 4-slide App Store / Launch Gallery state (`mode === 'appstore'`). */
export function createDefaultAppStoreSetState(): AppStoreSetState {
  return {
    sizePresetId: 'iphone-69',
    landscape: false,
    styleId: 'set-grape',
    flowingBackdrop: true,
    deviceMode: 'bleed',
    textPlacement: 'top',
    fontScale: 1,
    textColor: '#FFFFFF',
    subColor: '#E3D9FF',
    slides: [
      {
        id: 'app-slide-1',
        assetId: 'sample-mobile',
        headline: 'Track revenue from every post.',
        subhead: 'Zero setup · 100% client-side launch clarity.',
      },
      {
        id: 'app-slide-2',
        assetId: 'sample-mobile',
        headline: 'Know which threads convert.',
        subhead: 'See real signups across X, Reddit & Show HN.',
      },
      {
        id: 'app-slide-3',
        assetId: 'sample-mobile',
        headline: 'Ship assets in seconds.',
        subhead: 'Export 24-bit App Store PNG sets in one click.',
      },
      {
        id: 'app-slide-4',
        assetId: 'sample-mobile',
        headline: 'Built for indie launches.',
        subhead: 'Share milestones, mockups & store visuals free.',
      },
    ],
    activeSlideIndex: 0,
  };
}

/** Creates default Social Launch & 5-Star Testimonial card state for `mode === 'post'`. */
export function createDefaultPostCardState(): PostCardState {
  return {
    variant: 'social',
    theme: 'light',
    accentColor: '#6366F1',
    name: 'Maya Chen',
    handle: '@mayabuilds',
    verified: true,
    avatarAssetId: null,
    body: 'Just launched our fastest release yet after 6 weeks of deep polish.\n\nZero setup, 100% browser-based, and built for #indiehackers sharing launches on #ShowHN.\n\nTry it live at distridash.com',
    rating: 5,
    dateLabel: 'Launch Day · 09:41 AM',
    replies: 48,
    reposts: 164,
    likes: 1240,
    cardWidth: 640,
    fontScale: 1,
  };
}

/** Creates fresh disabled poster header defaults matching studio dark/light contrast. */
export function createDefaultHeaderConfig(): HeaderOverlayConfig {
  return {
    enabled: false,
    layout: 'top',
    eyebrow: '',
    headline: '',
    subtitle: '',
    align: 'center',
    fontScale: 1,
    colorMode: 'auto',
  };
}

/**
 * Builds a clean default `StudioDocumentState` (1600x900 X Landscape canvas,
 * `midnight-indigo` mesh backdrop, 6-layer spread shadow, and sample dashboard subject).
 */
export function createInitialDocumentState(): StudioDocumentState {
  const initialMesh = MESH_PRESETS[0]!;
  return {
    mode: 'screenshot',
    canvas: {
      presetId: 'x-landscape',
      width: 1600,
      height: 900,
      padding: 64,
      showSafeZones: false,
      optInWatermark: false,
      brandSignature: '',
      canvasFit: 'contain',
      canvasAnchor: 'center',
      edgeBleed: 0,
    },
    background: {
      mode: 'mesh',
      presetId: initialMesh.id,
      solidColor: '#0F172A',
      linearAngle: 135,
      linearStops: initialMesh.patch.linearStops ?? [
        { color: '#1E1B4B', offset: 0 },
        { color: '#312E81', offset: 1 },
      ],
      meshBaseColor: initialMesh.patch.meshBaseColor ?? '#0F172A',
      meshPoints: initialMesh.patch.meshPoints ?? [
        { x: 0.16, y: 0.18, color: '#6366F1', radius: 0.68 },
        { x: 0.85, y: 0.22, color: '#3B82F6', radius: 0.62 },
        { x: 0.78, y: 0.86, color: '#8B5CF6', radius: 0.7 },
        { x: 0.22, y: 0.82, color: '#0EA5E9', radius: 0.58 },
      ],
      patternType: 'dots',
      patternColor: '#FFFFFF',
      patternOpacity: 0.14,
      wallpaperId: 'wall-sequoia',
      imageAssetId: null,
      imageBlur: 0,
      grainOpacity: 0.08,
      texture: 'none',
      textureOpacity: 0.35,
      vignetteOpacity: 0,
      spotlightIntensity: 0,
      dither: true,
      vfxOverlay: 'none',
      vfxIntensity: 0.65,
      floorReflection: false,
    },
    shadow: {
      preset: 'spread',
      elevation: 62,
      angleDeg: 115,
      opacity: 0.85,
      tintFromBackdrop: true,
      customColor: '#090D16',
    },
    subjects: [normalizeDefaultSubject(createDefaultSubject())],
    multiLayout: 'side-by-side',
    multiParams: { spacing: 0.38, overlap: 0.38, angleDeg: -26, spread: 0.55 },
    layers: [],
    codeBlock: {
      code: DEFAULT_CODE_SAMPLE,
      language: 'typescript',
      theme: 'github-dark',
      fontSize: 15,
      lineNumbers: true,
      title: 'attribution.ts',
      highlightLines: [7, 8],
      diffAddedLines: [9, 10, 11],
      diffRemovedLines: [],
    },
    motion: {
      preset: 'float',
      durationSec: 4,
      fps: 30,
      loopMode: 'loop',
      easing: 'smooth',
      revealAnnotations: false,
      videoAssetId: null,
      videoDurationSec: 4,
      trimStartSec: 0,
      trimEndSec: 4,
      zoomEvents: [],
    },
    batchItems: [],
    header: createDefaultHeaderConfig(),
    postCard: createDefaultPostCardState(),
    appStoreSet: createDefaultAppStoreSetState(),
    exportPrefs: {
      format: 'png',
      scale: 2,
      quality: 0.92,
      webpLossless: true,
      noAlpha24Bit: false,
      transparentBackground: false,
      targetMaxBytes: 0,
      fastlaneStructure: true,
    },
  };
}

/**
 * Hydrates initial document state at store boot in strict precedence order:
 * 1. Fresh defaults (`createInitialDocumentState`)
 * 2. Deep-merged `localStorage` snapshot (defensively filling nested defaults for schema evolution)
 * 3. Optional `#s=` shared style payload from URL or parent iframe hash
 */
function hydrateInitialDocument(): StudioDocumentState {
  const base = createInitialDocumentState();
  const saved = loadPersistedDocument();
  let merged = base;
  if (saved) {
    merged = {
      ...base,
      ...saved,
      canvas: { ...base.canvas, ...(saved.canvas ?? {}) },
      background: { ...base.background, ...(saved.background ?? {}) },
      shadow: { ...base.shadow, ...(saved.shadow ?? {}) },
      codeBlock: { ...base.codeBlock, ...(saved.codeBlock ?? {}) },
      multiParams: {
        spacing: 0.38,
        overlap: 0.38,
        angleDeg: -26,
        spread: 0.55,
        ...(saved.multiParams ?? {}),
      },
      motion: { ...base.motion, ...(saved.motion ?? {}) },
      header: { ...createDefaultHeaderConfig(), ...(saved.header ?? {}) },
      postCard: { ...createDefaultPostCardState(), ...(saved.postCard ?? {}) },
      appStoreSet: { ...createDefaultAppStoreSetState(), ...(saved.appStoreSet ?? {}) },
      exportPrefs: { ...base.exportPrefs, ...(saved.exportPrefs ?? {}) },
      subjects:
        Array.isArray(saved.subjects) && saved.subjects.length > 0
          ? saved.subjects.map((s) => ({ ...normalizeDefaultSubject(createDefaultSubject()), ...s }))
          : base.subjects,
      layers: Array.isArray(saved.layers) ? saved.layers : base.layers,
      batchItems: [],
    };
  }

  // Apply URL #hash shared style if present
  const shared = decodeStyleFromHash(getInitialHashFromContext());
  if (shared) {
    merged = {
      ...merged,
      background: { ...merged.background, ...shared.background },
      shadow: { ...merged.shadow, ...shared.shadow },
      canvas: { ...merged.canvas, ...shared.canvas },
      subjects: merged.subjects.map((sub) =>
        shared.subjectStyle
          ? {
              ...sub,
              frameStyle: shared.subjectStyle.frameStyle,
              trafficLights: shared.subjectStyle.trafficLights,
              borderTreatment: shared.subjectStyle.borderTreatment,
              borderWidth: shared.subjectStyle.borderWidth,
              outerRadius: shared.subjectStyle.outerRadius,
              concentricLock: shared.subjectStyle.concentricLock,
              squircleSmoothing: shared.subjectStyle.squircleSmoothing,
              tiltX: shared.subjectStyle.tiltX,
              tiltY: shared.subjectStyle.tiltY,
              perspective: shared.subjectStyle.perspective,
              screenGlare: shared.subjectStyle.screenGlare,
              inset: {
                ...sub.inset,
                top: shared.subjectStyle.insetTop,
                right: shared.subjectStyle.insetTop,
                bottom: shared.subjectStyle.insetTop,
                left: shared.subjectStyle.insetTop,
              },
            }
          : sub
      ),
    };
  }

  return merged;
}

/**
 * Ephemeral UI, selection, capability-detection, and playback state excluded from
 * Zundo undo/redo snapshots and `localStorage` document persistence.
 */
export interface UiEphemeralState {
  uiTheme: UiThemePreference;
  inspectorTab: InspectorTabId;
  activeTool: AnnotationToolId;
  selectedLayerIds: string[];
  activeSubjectId: string;
  /** `'fit'` auto-scales canvas into viewport; numeric value is explicit zoom multiplier. */
  zoomUi: 'fit' | number;
  isCropping: boolean;
  commandPaletteOpen: boolean;
  shortcutsOpen: boolean;
  /** Opens ShotCandy-style full-screen Candy Jar (`G`) gallery with live screenshot style thumbnails. */
  candyJarOpen: boolean;
  isExporting: boolean;
  isOcrRunning: boolean;
  ocrStatusText: string | null;
  /** Latest local OCR text extracted from active screenshot, seeded into X Alt Text Helper. */
  extractedOcrText: string;
  /** ID of the last applied curated Look Recipe, cleared on custom overrides/reset. */
  activeLookId: string | null;
  lastSavedToast: { visible: boolean; headline: string } | null;
  peakToastConsumed: boolean;
  /** Runtime check from `detectNativeWebpEncoding()` (false on older Safari -> triggers WASM WebP). */
  webpNativeSupported: boolean;
  displayCaptureSupported: boolean;
  directoryPickerSupported: boolean;
  /** Top 6 dominant hex colors quantized from active screenshot via `extractMedianCutPalette`. */
  extractedSwatches: string[];
  sampleBannerDismissed: boolean;
  motionPlaying: boolean;
  /** Normalized `[0, 1]` timeline scrubber position in motion mode. */
  motionProgress: number;
}

/** Combined Zustand store contract exposing document state, UI state, and mutator actions. */
export interface StudioStore extends StudioDocumentState {
  ui: UiEphemeralState;
  setMode: (mode: AppMode) => void;
  setUi: (patch: Partial<UiEphemeralState>) => void;
  updateDoc: (updater: (draft: StudioDocumentState) => void) => void;
  selectLayer: (id: string | null, additive?: boolean) => void;
  addLayer: (layer: AnnotationLayer) => void;
  updateLayer: (id: string, patch: Partial<AnnotationLayer>) => void;
  deleteSelectedLayers: () => void;
  reorderLayers: (fromIndex: number, toIndex: number) => void;
  duplicateLayer: (id: string) => void;
  updateActiveSubject: (patch: Partial<MockupSubject>) => void;
  applyPlatformPreset: (presetId: string) => void;
  /** Applies a full-composition Look Recipe (backdrop, chrome, border, radius, shadow, 3D tilt). */
  applyLookRecipe: (recipeId: string) => void;
  /** Applies a saved client-side Brand Kit palette, chrome style, shadow, and corner signature. */
  applyBrandKit: (kit: BrandKit) => void;
  addBatchItems: (items: BatchItemConfig[]) => void;
  updateBatchItem: (id: string, patch: Partial<BatchItemConfig>) => void;
  removeBatchItem: (id: string) => void;
  resetDocument: () => void;
}

/**
 * Resolves initial UI theme with embed-mode priority: parent iframe host theme ->
 * persisted `localStorage` preference -> `'dark'` default.
 */
function getInitialUiTheme(): UiThemePreference {
  if (isEmbedMode()) {
    const et = getInitialEmbedTheme();
    if (et) return et;
  }
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem('distridash:studio-v2:ui-theme');
    if (saved === 'dark' || saved === 'light' || saved === 'system') {
      return saved;
    }
  }
  return 'dark';
}

/** Applies a platform preset's dimensions, alpha rules, and byte ceiling inside an Immer draft. */
function applyPlatformPresetToDraft(draft: StudioDocumentState, presetId: string): void {
  const preset = findPlatformPreset(presetId);
  draft.canvas.presetId = preset.id;
  draft.canvas.width = preset.width;
  draft.canvas.height = preset.height;
  // Enforce opaque 24-bit RGB output when switching to App Store / Google Play presets
  if (preset.requireNoAlpha) {
    draft.exportPrefs.noAlpha24Bit = true;
    draft.exportPrefs.transparentBackground = false;
    if (draft.background.mode === 'transparent') {
      draft.background.mode = 'mesh';
    }
  } else {
    draft.exportPrefs.noAlpha24Bit = false;
  }
  if (preset.maxRecommendedBytes) {
    draft.exportPrefs.targetMaxBytes = preset.maxRecommendedBytes;
  }
}

const initialDoc = hydrateInitialDocument();

/**
 * Primary studio Zustand store wrapped with Zundo `temporal` (100-step undo/redo)
 * and `immer` draft mutations.
 */
export const useStudioStore = create<StudioStore>()(
  temporal(
    immer((set) => ({
      ...initialDoc,
      ui: {
        uiTheme: getInitialUiTheme(),
        inspectorTab: 'background',
        activeTool: 'select',
        selectedLayerIds: [],
        activeSubjectId: initialDoc.subjects[0]?.id ?? 'subject-primary',
        zoomUi: 'fit',
        isCropping: false,
        commandPaletteOpen: false,
        shortcutsOpen: false,
        candyJarOpen: false,
        isExporting: false,
        isOcrRunning: false,
        ocrStatusText: null,
        extractedOcrText: '',
        activeLookId: null,
        lastSavedToast: null,
        peakToastConsumed: false,
        webpNativeSupported: true,
        displayCaptureSupported:
          typeof navigator !== 'undefined' &&
          Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function'),
        directoryPickerSupported:
          typeof window !== 'undefined' &&
          typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function',
        extractedSwatches: ['#6366F1', '#3B82F6', '#8B5CF6', '#34D399', '#F59E0B', '#0F172A'],
        sampleBannerDismissed: false,
        motionPlaying: true,
        motionProgress: 0,
      },

      setMode: (mode) =>
        set((draft) => {
          draft.mode = mode;
          draft.ui.isCropping = false;
          // Auto-seed a companion mobile device subject on first entry into Multi-Screen mode
          if (mode === 'multi' && draft.subjects.length < 2) {
            draft.subjects.push(
              normalizeDefaultSubject(
                createDefaultSubject({
                  id: 'subject-companion',
                  assetId: 'sample-mobile',
                  name: 'Mobile Pulse',
                  naturalWidth: 780,
                  naturalHeight: 1520,
                  declaredPpi: 144,
                  frameStyle: 'device-iphone-17-pro',
                })
              )
            );
          }
          // Coerce exportPrefs.format so incompatible mode/format pairs never reach export triggers
          if (mode === 'code' && draft.exportPrefs.format !== 'png' && draft.exportPrefs.format !== 'webp' && draft.exportPrefs.format !== 'svg') {
            draft.exportPrefs.format = 'png';
          }
          if (mode === 'motion' && draft.exportPrefs.format !== 'mp4' && draft.exportPrefs.format !== 'webm' && draft.exportPrefs.format !== 'gif') {
            draft.exportPrefs.format = 'mp4';
          }
          if ((mode === 'screenshot' || mode === 'post' || mode === 'appstore' || mode === 'multi' || mode === 'batch') && (draft.exportPrefs.format === 'mp4' || draft.exportPrefs.format === 'webm' || draft.exportPrefs.format === 'gif' || draft.exportPrefs.format === 'svg')) {
            draft.exportPrefs.format = 'png';
          }
        }),

      setUi: (patch) =>
        set((draft) => {
          Object.assign(draft.ui, patch);
        }),

      updateDoc: (updater) =>
        set((draft) => {
          updater(draft);
        }),

      selectLayer: (id, additive = false) =>
        set((draft) => {
          if (id === null) {
            draft.ui.selectedLayerIds = [];
            return;
          }
          if (!additive) {
            draft.ui.selectedLayerIds = [id];
            return;
          }
          const exists = draft.ui.selectedLayerIds.includes(id);
          draft.ui.selectedLayerIds = exists
            ? draft.ui.selectedLayerIds.filter((item) => item !== id)
            : [...draft.ui.selectedLayerIds, id];
        }),

      addLayer: (layer) =>
        set((draft) => {
          draft.layers.push(layer);
          draft.ui.selectedLayerIds = [layer.id];
          // Return pointer to select mode immediately after placing a shape/annotation
          draft.ui.activeTool = 'select';
        }),

      updateLayer: (id, patch) =>
        set((draft) => {
          const target = draft.layers.find((l) => l.id === id);
          if (target) {
            Object.assign(target, patch);
          }
        }),

      deleteSelectedLayers: () =>
        set((draft) => {
          const selected = new Set(draft.ui.selectedLayerIds);
          if (selected.size === 0) return;
          // Preserve locked layers even if selected during multi-delete
          draft.layers = draft.layers.filter((l) => {
            if (!selected.has(l.id)) return true;
            return l.locked;
          });
          draft.ui.selectedLayerIds = [];
        }),

      reorderLayers: (fromIndex, toIndex) =>
        set((draft) => {
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= draft.layers.length ||
            toIndex >= draft.layers.length ||
            fromIndex === toIndex
          ) {
            return;
          }
          const [moved] = draft.layers.splice(fromIndex, 1);
          if (moved) {
            draft.layers.splice(toIndex, 0, moved);
          }
        }),

      duplicateLayer: (id) =>
        set((draft) => {
          const idx = draft.layers.findIndex((l) => l.id === id);
          const orig = idx >= 0 ? draft.layers[idx] : undefined;
          if (!orig) return;
          const clone = JSON.parse(JSON.stringify(orig)) as AnnotationLayer;
          clone.id = `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          clone.name = `${orig.name} Copy`;
          // Nudge duplicated coordinates by 3% so the copy is visually distinguishable
          if ('x' in clone && 'y' in clone) {
            clone.x += 0.03;
            clone.y += 0.03;
          } else if (clone.type === 'arrow') {
            clone.x1 += 0.03;
            clone.y1 += 0.03;
            clone.x2 += 0.03;
            clone.y2 += 0.03;
          }
          draft.layers.splice(idx + 1, 0, clone);
          draft.ui.selectedLayerIds = [clone.id];
        }),

      updateActiveSubject: (patch) =>
        set((draft) => {
          const idx = draft.subjects.findIndex((s) => s.id === draft.ui.activeSubjectId);
          const target = draft.subjects[idx >= 0 ? idx : 0];
          if (target) {
            Object.assign(target, patch);
          }
        }),

      applyPlatformPreset: (presetId) =>
        set((draft) => {
          applyPlatformPresetToDraft(draft, presetId);
        }),

      applyLookRecipe: (recipeId) =>
        set((draft) => {
          const recipe = getLookRecipeById(recipeId);
          const style = getStylePresetById(recipe.backgroundPresetId);
          // Reset optional ShotCandy atmosphere flags so prior textures/vignettes/VFX never leak
          draft.background.texture = 'none';
          draft.background.textureOpacity = 0.35;
          draft.background.spotlightIntensity = 0;
          draft.background.vfxOverlay = 'none';
          draft.background.vfxIntensity = 0.65;
          draft.background.floorReflection = false;
          draft.background.dither = true;
          draft.background.vignetteOpacity = 0;
          draft.background.grainOpacity = 0.04;

          Object.assign(draft.background, style.patch);
          if (recipe.backgroundPatch) {
            Object.assign(draft.background, recipe.backgroundPatch);
          }

          // Adaptive "From Your Shot" styles synthesize colors directly from screenshot palette
          if (recipe.autoPaletteMode) {
            Object.assign(
              draft.background,
              synthesizeAutoBackground(recipe.autoPaletteMode, draft.ui.extractedSwatches)
            );
            draft.background.presetId = `auto-${recipe.id}`;
          } else {
            draft.background.presetId = style.id;
          }

          draft.exportPrefs.transparentBackground = draft.background.mode === 'transparent';

          Object.assign(draft.shadow, recipe.shadow);
          draft.canvas.canvasFit = recipe.canvasFit ?? 'contain';
          draft.canvas.canvasAnchor = recipe.canvasAnchor ?? 'center';
          draft.canvas.edgeBleed = recipe.edgeBleed ?? 0;
          if (typeof recipe.padding === 'number') {
            draft.canvas.padding = recipe.padding;
          }
          if (recipe.recommendedPresetId) {
            applyPlatformPresetToDraft(draft, recipe.recommendedPresetId);
          }

          const idx = draft.subjects.findIndex((s) => s.id === draft.ui.activeSubjectId);
          const target = draft.subjects[idx >= 0 ? idx : 0];
          if (target) {
            target.frameStyle = recipe.frameStyle;
            if (recipe.trafficLights) target.trafficLights = recipe.trafficLights;
            target.borderTreatment = recipe.borderTreatment;
            target.borderWidth = recipe.borderWidth;
            target.outerRadius = recipe.outerRadius;
            if (typeof recipe.concentricLock === 'boolean') {
              target.concentricLock = recipe.concentricLock;
            }
            target.tiltX = recipe.tiltX;
            target.tiltY = recipe.tiltY;
            target.screenGlare = recipe.screenGlare;
            target.stack = recipe.stack ? { ...recipe.stack } : null;
          }
          draft.ui.activeLookId = recipe.id;
        }),

      applyBrandKit: (kit) =>
        set((draft) => {
          Object.assign(draft.background, kit.background, {
            linearStops: kit.background.linearStops.map((s) => ({ ...s })),
            meshPoints: kit.background.meshPoints.map((p) => ({ ...p })),
          });
          draft.exportPrefs.transparentBackground = draft.background.mode === 'transparent';
          Object.assign(draft.shadow, kit.shadow);
          if (kit.brandHandle) {
            draft.canvas.brandSignature = kit.brandHandle;
          }
          const idx = draft.subjects.findIndex((s) => s.id === draft.ui.activeSubjectId);
          const target = draft.subjects[idx >= 0 ? idx : 0];
          if (target) {
            target.frameStyle = kit.frameStyle;
            target.borderTreatment = kit.borderTreatment;
            target.outerRadius = kit.outerRadius;
          }
          draft.ui.activeLookId = null;
        }),

      addBatchItems: (items) =>
        set((draft) => {
          // Cap batch queue at 100 screenshots to keep ZIP memory footprint bounded
          const remaining = Math.max(0, 100 - draft.batchItems.length);
          if (remaining === 0) return;
          draft.batchItems.push(...items.slice(0, remaining));
        }),

      updateBatchItem: (id, patch) =>
        set((draft) => {
          const item = draft.batchItems.find((b) => b.id === id);
          if (item) {
            Object.assign(item, patch);
          }
        }),

      removeBatchItem: (id) =>
        set((draft) => {
          draft.batchItems = draft.batchItems.filter((b) => b.id !== id);
        }),

      resetDocument: () =>
        set((draft) => {
          const fresh = createInitialDocumentState();
          draft.mode = fresh.mode;
          draft.canvas = fresh.canvas;
          draft.background = fresh.background;
          draft.shadow = fresh.shadow;
          draft.subjects = fresh.subjects;
          draft.multiLayout = fresh.multiLayout;
          draft.multiParams = fresh.multiParams;
          draft.header = fresh.header;
          draft.postCard = fresh.postCard;
          draft.appStoreSet = fresh.appStoreSet;
          draft.canvas.brandSignature = '';
          draft.layers = [];
          draft.ui.selectedLayerIds = [];
          draft.ui.isCropping = false;
          draft.ui.extractedOcrText = '';
          draft.ui.activeLookId = null;
          draft.ui.activeSubjectId = fresh.subjects[0]!.id;
        }),
    })),
    {
      // Retain up to 100 undo/redo document snapshots in memory
      limit: 100,
      // Exclude ephemeral `ui` state so UI interactions never record undo history entries
      partialize: (state): StudioDocumentState => ({
        mode: state.mode,
        canvas: state.canvas,
        background: state.background,
        shadow: state.shadow,
        subjects: state.subjects,
        multiLayout: state.multiLayout,
        multiParams: state.multiParams,
        layers: state.layers,
        codeBlock: state.codeBlock,
        motion: state.motion,
        batchItems: state.batchItems,
        header: state.header,
        postCard: state.postCard,
        appStoreSet: state.appStoreSet,
        exportPrefs: state.exportPrefs,
      }),
      // Shallow reference comparison across document slices exploits Immer structural sharing
      equality: (past, current) =>
        past.mode === current.mode &&
        past.canvas === current.canvas &&
        past.background === current.background &&
        past.shadow === current.shadow &&
        past.subjects === current.subjects &&
        past.multiLayout === current.multiLayout &&
        past.multiParams === current.multiParams &&
        past.layers === current.layers &&
        past.codeBlock === current.codeBlock &&
        past.motion === current.motion &&
        past.batchItems === current.batchItems &&
        past.header === current.header &&
        past.postCard === current.postCard &&
        past.appStoreSet === current.appStoreSet &&
        past.exportPrefs === current.exportPrefs,
    }
  )
);
