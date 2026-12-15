/**
 * @module types/studio
 *
 * Central domain schema for the Screenshot Beautifier studio document, rendering
 * primitives, presets, annotation layers, motion timeline, and batch export queue.
 *
 * Role in app pipeline:
 * - Consumed by the Zustand/Immer/Zundo store (`state/store.ts`), persistence layer
 *   (`state/persistence.ts`), parametric layout solver (`engine/geometry.ts`),
 *   2D/WebGL2 renderers (`engine/renderer2d.ts`, `engine/webglTilt.ts`), and export
 *   workers (`engine/exportPipeline.ts`, `workers/*.worker.ts`).
 *
 * Inputs / Outputs:
 * - Pure TypeScript type definitions; no runtime side effects or state.
 *
 * Critical Invariants & Gotchas:
 * - Coordinate spaces vary intentionally by domain:
 *   1. `MockupSubject.crop`, `AnnotationLayer` coordinates/dimensions, and `ZoomEvent`
 *      anchors `(x, y)` use normalized `[0, 1]` fractions of the target image/frame.
 *   2. `BackgroundConfig.meshPoints` use normalized `[0, 1]` fractions of the output canvas.
 *   3. `MockupSubject.position.x/y` use signed `[-1, 1]` pan offsets within the remaining
 *      free canvas margin (see `engine/geometry.ts`).
 *   4. `MockupSubject` radii, insets, border widths, and `canvas.padding` are logical `px`
 *      at `1x` canvas scale before `exportPrefs.scale` multiplication.
 * - Platform presets with `requireNoAlpha` (App Store / Google Play) enforce 24-bit RGB
 *   PNG output (`noAlpha24Bit: true`) and prohibit `background.mode === 'transparent'`.
 */

/** Top-level studio workspace mode determining preview canvas and export format options. */
export type AppMode = 'screenshot' | 'code' | 'multi' | 'motion' | 'batch';

/** UI chrome theme preference; `'system'` tracks OS `prefers-color-scheme`. */
export type UiThemePreference = 'dark' | 'light' | 'system';

/**
 * Window chrome or physical hardware bezel wrapped around a `MockupSubject`.
 * Hardware styles prefixed with `'device-'` are resolved via `DEVICE_FRAME_SPECS`.
 */
export type FrameStyle =
  | 'none'
  | 'macos-light'
  | 'macos-dark'
  | 'macos-autotint'
  | 'arc-light'
  | 'arc-dark'
  | 'browser-minimal-light'
  | 'browser-minimal-dark'
  | 'browser-full-light'
  | 'browser-full-dark'
  | 'windows11-light'
  | 'windows11-dark'
  | 'outline'
  | 'device-iphone-16-pro'
  | 'device-iphone-17-pro'
  | 'device-iphone-18-pro'
  | 'device-ipad-pro-13'
  | 'device-macbook-pro-14'
  | 'device-studio-display'
  | 'device-watch-ultra'
  | 'device-generic';

/** Metallic chassis finish presets coloring hardware device rims and 3D extruded bevels. */
export type HardwareFinishId = 'default' | 'titanium' | 'space-black' | 'silver' | 'gold' | 'cobalt';

/** Atmospheric VFX lighting and floor grid overlays composited across the stage backdrop. */
export type VfxOverlayId = 'none' | 'light-leak' | 'spotlight-beam' | 'floor-grid' | 'halftone';

/** Outer frame edge/glass treatment drawn around window chrome mockups. */
export type BorderTreatment =
  | 'none'
  | 'solid'
  | 'light-glass'
  | 'dark-glass'
  | 'liquid'
  | 'outline';

/** macOS window control dot styling rendered in the top-left of window title bars. */
export type TrafficLightStyle = 'color' | 'monochrome' | 'tahoe' | 'hidden';

/** Multi-screenshot composition presets active when `AppMode === 'multi'`. */
export type MultiLayoutId =
  | 'side-by-side'
  | 'before-after'
  | 'fan'
  | 'bento'
  | 'desktop-mobile'
  | 'panorama';

/** Procedural keyframe animation curves used in `'motion'` mode and video/GIF export. */
export type MotionPresetId =
  | 'none'
  | 'float'
  | 'tilt-reveal'
  | 'punch-zoom'
  | 'soft-reveal'
  | 'scroll-pan';

/** Active pointer tool identifier in the canvas annotation toolbar. */
export type AnnotationToolId =
  | 'select'
  | 'arrow'
  | 'spotlight'
  | 'redact'
  | 'text'
  | 'loupe'
  | 'rect'
  | 'ellipse'
  | 'step-badge'
  | 'highlighter'
  | 'pen'
  | 'callout'
  | 'image';

/** Progressive edge/depth-of-field blur falloff profile applied over the screenshot edge. */
export type ProgressiveBlurMode = 'none' | 'top-down' | 'bottom-up' | 'radial';

/**
 * Master backdrop configuration painted before subjects and below-frame annotations.
 * Supports solid fills, linear/radial/mesh gradients, geometric patterns, built-in
 * procedural wallpapers, or user-uploaded blurred wallpaper images.
 */
export interface BackgroundConfig {
  /** Rendering branch selected inside `engine/backgrounds.ts`. */
  mode: 'transparent' | 'solid' | 'linear' | 'radial' | 'mesh' | 'pattern' | 'wallpaper';
  /** Identifier of the active `StylePresetDefinition` (or `'custom'`). */
  presetId: string;
  /** CSS hex color used by `'solid'` and `'pattern'` base fill, and radial fallback. */
  solidColor: string;
  /** CSS-convention gradient angle in degrees (`0..360`, where `0` points up, `90` right). */
  linearAngle: number;
  /** Ordered gradient stops with `offset` in `[0, 1]`. */
  linearStops: Array<{ color: string; offset: number }>;
  /** Base canvas fill under radial mesh blobs; also drives backdrop-tinted shadows. */
  meshBaseColor: string;
  /** Up to 6 radial blobs; `x`, `y`, and `radius` are normalized `[0, 1]` canvas fractions. */
  meshPoints: Array<{ x: number; y: number; color: string; radius: number }>;
  /** Procedural tile motif drawn atop `solidColor` when `mode === 'pattern'`. */
  patternType: 'dots' | 'grid' | 'diagonal' | 'none';
  /** CSS hex stroke/dot color for geometric pattern overlays. */
  patternColor: string;
  /** Alpha multiplier in `[0, 1]` applied to the pattern overlay. */
  patternOpacity: number;
  /** Built-in procedural wallpaper key (`'wall-sequoia'`, `'wall-monterey'`, etc.). */
  wallpaperId: string;
  /** IndexedDB asset ID for a user-uploaded custom wallpaper image, or `null`. */
  imageAssetId: string | null;
  /** Gaussian CSS canvas filter blur radius in logical `px` (`>= 0`) for wallpapers. */
  imageBlur: number;
  /** Tileable 256px monochrome film grain alpha in `[0, 0.4]` (anti-banding pass). */
  grainOpacity: number;
  /** Radial edge-darkening vignette alpha in `[0, 0.6]`. */
  vignetteOpacity: number;
  /** Optional procedural lighting/floor VFX pass drawn over the backdrop (`'none'` by default). */
  vfxOverlay?: VfxOverlayId;
  /** Normalized `[0, 1]` strength of the active `vfxOverlay`. */
  vfxIntensity?: number;
  /** Renders a subtle vertically mirrored floor reflection beneath the primary subject frame. */
  floorReflection?: boolean;
}

/**
 * Six-layer directional elevation shadow (or ambient backlight glow) configuration
 * rendered behind each mockup frame in `engine/shadows.ts` / `engine/webglTilt.ts`.
 */
export interface ShadowConfig {
  /** Shadow falloff profile (`'hug'` tight, `'spread'` soft layered, `'glow'` colored aura). */
  preset: 'none' | 'hug' | 'spread' | 'glow';
  /** Blur & offset magnitude scalar (nominal range `0..100`, normalized against `50`). */
  elevation: number;
  /** Directional drop angle in degrees (`0` right, `90` down, `115` classic top-left light). */
  angleDeg: number;
  /** Master shadow opacity multiplier in `[0, 1]`. */
  opacity: number;
  /** When `true`, derives shadow hue from `background.meshBaseColor` (HSL-darkened). */
  tintFromBackdrop: boolean;
  /** Fallback CSS hex shadow color used when `tintFromBackdrop` is `false`. */
  customColor: string;
}

/**
 * Primary screenshot/screen subject model including source bitmap dimensions,
 * normalized crop, Auto-Balance insets, 2D/3D transforms, and frame chrome options.
 */
export interface MockupSubject {
  /** Stable unique identifier within `StudioDocumentState.subjects`. */
  id: string;
  /** Asset lookup key in `LoadedAssetEntry` map / IndexedDB (e.g. `'sample-dashboard'`). */
  assetId: string;
  /** Display filename or label shown in layers/inspector. */
  name: string;
  /** Source bitmap intrinsic width in physical `px`. */
  naturalWidth: number;
  /** Source bitmap intrinsic height in physical `px`. */
  naturalHeight: number;
  /** Source DPI/PPI parsed from PNG `pHYs` chunk (e.g. `144` for macOS Retina, default `96`). */
  declaredPpi: number;
  /** Normalized `[0, 1]` crop rectangle relative to the uncropped source bitmap. */
  crop: { x: number; y: number; w: number; h: number };
  /** Whether Xnapper-style inward margin balancing is enabled for this subject. */
  autoBalance: boolean;
  /** Asymmetric padding (in logical `px` at 1x) inside the window frame filled with `fill` hex. */
  inset: { top: number; right: number; bottom: number; left: number; fill: string };
  /** Pan offset (`x`, `y` in `[-1, 1]` free margin fraction) and `scale` multiplier (`> 0`). */
  position: { x: number; y: number; scale: number };
  /** In-plane 2D rotation around frame center in degrees. */
  rotationDeg: number;
  /** WebGL2 3D X-axis pitch tilt in degrees; triggers offscreen WebGL2 path when non-zero. */
  tiltX: number;
  /** WebGL2 3D Y-axis yaw tilt in degrees; triggers offscreen WebGL2 path when non-zero. */
  tiltY: number;
  /** Virtual camera distance scalar (nominal `600..2400`, default `1400`) controlling 3D foreshortening. */
  perspective: number;
  /** Diagonal glass screen sheen intensity in `[0, 1]` (rendered via ACES in WebGL2 or gradient in 2D). */
  screenGlare: number;
  /** Selected window chrome or hardware device bezel style. */
  frameStyle: FrameStyle;
  /** macOS window control dots treatment. */
  trafficLights: TrafficLightStyle;
  /** Outer glass/outline border treatment around window mockups. */
  borderTreatment: BorderTreatment;
  /** Logical stroke/bezel thickness in `px` (glass bezels scale by `max(14, borderWidth * 8)`). */
  borderWidth: number;
  /** Outer corner radius in logical `px` (overridden by `DeviceFrameSpec` on non-generic hardware). */
  outerRadius: number;
  /** Couples inner screen corner radius to `outerRadius - (inset + borderWidth)` when `true`. */
  concentricLock: boolean;
  /** Bezier shoulder factor in `[0, 0.6]` morphing circular arcs toward Apple-style continuous squircles. */
  squircleSmoothing: number;
  /** Bezel thickness in logical `px` when `frameStyle === 'device-generic'`. */
  genericBezelWidth: number;
  /** Shell fill hex color when `frameStyle === 'device-generic'`. */
  genericBezelColor: string;
  /** Simulated address bar text rendered in browser and `macos-autotint` title bars. */
  urlBarText: string;
  /** Simulated tab/window caption rendered in `browser-full-*` and `windows11-*` chrome. */
  windowTitle: string;
  /** Toggles centered search/URL pill inside Windows 11 title bars (`48px` vs `32px` height). */
  windowsSearchBar: boolean;
  /** Metallic finish applied to hardware chassis rims and 3D extruded side depth. */
  hardwareFinish?: HardwareFinishId;
  /** Extruded 3D chassis thickness depth (`0..24`, visible whenever `tiltX/tiltY !== 0`). */
  extrudeDepth?: number;
  /** Edge depth-of-field blur falloff (`'bottom-up'`, `'top-down'`, `'radial'`, or `'none'`). */
  progressiveBlur?: ProgressiveBlurMode;
  /** Gaussian edge blur kernel radius in logical `px` (`2..24`, default `10`). */
  progressiveBlurRadius?: number;
}

/**
 * Discriminated union of non-destructive annotation layers anchored to the primary
 * subject's rendered screen box (`refBox.imageX/Y/Width/Height`) in normalized `[0, 1]` coordinates.
 *
 * Note: `'redact'` layers are baked irreversibly into pixel buffers via
 * `applyIrreversibleRedactionToImageData` before output encoding.
 */
export type AnnotationLayer =
  | {
      id: string;
      name: string;
      type: 'arrow';
      /** Controls whether the arrow renders behind (`'below'`) or in front of (`'above'`) the mockup frame. */
      zPlacement: 'above' | 'below';
      visible: boolean;
      locked: boolean;
      /** Normalized `[0, 1]` start point X relative to `imageWidth`. */
      x1: number;
      /** Normalized `[0, 1]` start point Y relative to `imageHeight`. */
      y1: number;
      /** Normalized `[0, 1]` end point X relative to `imageWidth`. */
      x2: number;
      /** Normalized `[0, 1]` end point Y relative to `imageHeight`. */
      y2: number;
      /** Signed perpendicular quadratic Bezier sag/bow as a fraction of chord length `L`. */
      curveOffset: number;
      color: string;
      /** Stroke width in logical `px` at 1000px reference image width. */
      strokeWidth: number;
      dashed: boolean;
      headStart: boolean;
      headEnd: boolean;
    }
  | {
      id: string;
      name: string;
      type: 'redact';
      /** Redactions always bake over the screenshot surface (`'above'`). */
      zPlacement: 'above';
      visible: boolean;
      locked: boolean;
      /** Normalized `[0, 1]` top-left X within the cropped screenshot image. */
      x: number;
      /** Normalized `[0, 1]` top-left Y within the cropped screenshot image. */
      y: number;
      /** Normalized `[0, 1]` width within the cropped screenshot image. */
      w: number;
      /** Normalized `[0, 1]` height within the cropped screenshot image. */
      h: number;
      /** Visual synthesis mode; `'frosted'` and `'mosaic'` sample strictly exterior perimeter pixels. */
      style: 'frosted' | 'solid' | 'mosaic';
      solidColor: string;
      /** Deterministic 32-bit PRNG seed so noise/mosaic tiles remain stable across re-renders. */
      seed: number;
      /** Secret category populated by `workers/ocr.worker.ts` or `'manual'` for user-drawn boxes. */
      detectedKind?:
        | 'aws'
        | 'stripe'
        | 'openai'
        | 'anthropic'
        | 'github'
        | 'slack'
        | 'npm'
        | 'twilio'
        | 'sendgrid'
        | 'email'
        | 'card'
        | 'ip'
        | 'manual';
    }
  | {
      id: string;
      name: string;
      type: 'spotlight';
      zPlacement: 'above';
      visible: boolean;
      locked: boolean;
      /** Normalized `[0, 1]` punch-out regions (`radius` in logical `px`) spared from dimming. */
      regions: Array<{ x: number; y: number; w: number; h: number; radius: number }>;
      /** Scrim opacity in `[0.15, 0.88]` applied outside spotlight cutouts. */
      dimOpacity: number;
    }
  | {
      id: string;
      name: string;
      type: 'loupe';
      zPlacement: 'above';
      visible: boolean;
      locked: boolean;
      /** Normalized `[0, 1]` sample center X on the source screenshot. */
      sourceX: number;
      /** Normalized `[0, 1]` sample center Y on the source screenshot. */
      sourceY: number;
      /** Normalized `[0, 1]` destination lens center X on the rendered image. */
      targetX: number;
      /** Normalized `[0, 1]` destination lens center Y on the rendered image. */
      targetY: number;
      /** Lens radius as a fraction of `min(imageWidth, imageHeight)` (floored at `24px`). */
      radius: number;
      shape: 'circle' | 'rounded-rect';
      /** Magnification multiplier (`> 1`) mapping source pixels into the lens aperture. */
      zoom: number;
      borderColor: string;
      showConnector: boolean;
    }
  | {
      id: string;
      name: string;
      type: 'text' | 'step-badge' | 'rect' | 'ellipse' | 'image';
      zPlacement: 'above' | 'below';
      visible: boolean;
      locked: boolean;
      /** Normalized `[0, 1]` top-left X relative to `imageWidth`. */
      x: number;
      /** Normalized `[0, 1]` top-left Y relative to `imageHeight`. */
      y: number;
      /** Normalized `[0, 1]` bounding width relative to `imageWidth`. */
      w: number;
      /** Normalized `[0, 1]` bounding height relative to `imageHeight`. */
      h: number;
      text?: string;
      stepNumber?: number;
      fontFamily?: string;
      /** Base font size in `px` scaled by `refScale` (`imageWidth / 1000`). */
      fontSize?: number;
      fontWeight?: number;
      color: string;
      backgroundFill?: string | null;
      strokeColor?: string;
      strokeWidth?: number;
      /** Corner radius in logical `px` scaled by `refScale`. */
      radius?: number;
      /** IndexedDB asset ID when `type === 'image'`. */
      assetId?: string;
      /** Layer opacity in `[0, 1]`. */
      opacity?: number;
    }
  | {
      id: string;
      name: string;
      type: 'highlighter';
      zPlacement: 'above' | 'below';
      visible: boolean;
      locked: boolean;
      /** Normalized `[0, 1]` polyline vertices anchored within screenshot bounds. */
      points: Array<{ x: number; y: number }>;
      color: string;
      /** Stroke width in logical `px` at 1000px reference image width. */
      strokeWidth: number;
      opacity?: number;
    }
  | {
      id: string;
      name: string;
      type: 'pen';
      zPlacement: 'above' | 'below';
      visible: boolean;
      locked: boolean;
      /** Normalized `[0, 1]` polyline vertices anchored within screenshot bounds. */
      points: Array<{ x: number; y: number }>;
      color: string;
      /** Stroke width in logical `px` at 1000px reference image width. */
      strokeWidth: number;
      opacity?: number;
    }
  | {
      id: string;
      name: string;
      type: 'callout';
      zPlacement: 'above' | 'below';
      visible: boolean;
      locked: boolean;
      x: number;
      y: number;
      w: number;
      h: number;
      /** Normalized pointer tail tip coordinate `(tipX, tipY)` on the screenshot. */
      tipX: number;
      tipY: number;
      text: string;
      fontSize?: number;
      color: string;
      backgroundFill?: string | null;
      radius?: number;
    };

/** Single screenshot entry inside the Batch Export Queue (`mode === 'batch'`). */
export interface BatchItemConfig {
  id: string;
  /** IndexedDB asset key backing this queued screenshot. */
  assetId: string;
  filename: string;
  naturalWidth: number;
  naturalHeight: number;
  declaredPpi: number;
  /** Normalized `[0, 1]` crop box inherited/customized for this batch item. */
  crop: { x: number; y: number; w: number; h: number };
  /** Optional headline pill rendered near the top of the exported frame. */
  caption?: string;
  /** Whether this item is included when running ZIP or directory batch export. */
  included: boolean;
}

/** Motion animation, video trim, and zoom-focus timeline state (`mode === 'motion'`). */
export interface VideoMotionState {
  preset: MotionPresetId;
  /** Target rendered clip duration in seconds (clamped `[1, 12]` during export). */
  durationSec: number;
  /** Target frame rate (GIF export caps at `20` fps to constrain file size). */
  fps: number;
  videoAssetId: string | null;
  videoDurationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  /** Timed focus-zoom pulses; `x` and `y` are normalized `[0, 1]` focal points. */
  zoomEvents: Array<{
    id: string;
    timeSec: number;
    durationSec: number;
    x: number;
    y: number;
    scale: number;
  }>;
}

/**
 * Complete serializable and undoable document state persisted to `localStorage`
 * (minus `batchItems`) and tracked by Zundo temporal undo/redo history.
 */
export interface HeaderOverlayConfig {
  enabled: boolean;
  /** Placement of the hero headline block relative to the mockup subject. */
  layout: 'top' | 'bottom' | 'split-left';
  /** Optional compact kicker badge rendered above the headline (e.g. `v3.0 Launch`). */
  eyebrow: string;
  /** Primary display headline wrapped cleanly across available space. */
  headline: string;
  /** Supporting subtitle line beneath the headline. */
  subtitle: string;
  align: 'left' | 'center';
  /** Typography scale multiplier (`0.75..1.45`). */
  fontScale: number;
  /** `'auto'` selects crisp light/dark ink from canvas backdrop luminance. */
  colorMode: 'auto' | 'light' | 'dark';
}

export interface StudioDocumentState {
  mode: AppMode;
  canvas: {
    /** Active `PlatformPreset.id`; `'auto'` computes tight canvas bounds from subject + padding. */
    presetId: string;
    /** Target logical canvas width in `px` (`0` when `presetId === 'auto'`). */
    width: number;
    /** Target logical canvas height in `px` (`0` when `presetId === 'auto'`). */
    height: number;
    /** Outer cushion around the framed subject in logical `px`. */
    padding: number;
    showSafeZones: boolean;
    /** Strictly opt-in subtle corner signature (`false` by default). */
    optInWatermark: boolean;
    /** Optional Brand Kit footer signature override (defaults cleanly to `distridash.com/tools` when empty). */
    brandSignature?: string;
  };
  background: BackgroundConfig;
  shadow: ShadowConfig;
  /** Ordered list of mockup subjects (`subjects[0]` is primary; `mode === 'multi'` uses up to 6). */
  subjects: MockupSubject[];
  multiLayout: MultiLayoutId;
  layers: AnnotationLayer[];
  codeBlock: {
    code: string;
    language: string;
    theme: string;
    /** Code font size in logical `px` (clamped `[12, 24]` by `codeRenderer.ts`). */
    fontSize: number;
    lineNumbers: boolean;
    title: string;
    /** 1-based line numbers highlighted in blue. */
    highlightLines: number[];
    /** 1-based line numbers marked with green `+` diff background. */
    diffAddedLines: number[];
    /** 1-based line numbers marked with red `-` diff background. */
    diffRemovedLines: number[];
  };
  motion: VideoMotionState;
  batchItems: BatchItemConfig[];
  /** Integrated poster typography overlay (`enabled: false` by default). */
  header?: HeaderOverlayConfig;
  exportPrefs: {
    format: 'png' | 'webp' | 'jpeg' | 'svg' | 'mp4' | 'webm' | 'gif';
    /** Output pixel multiplier (`1x..4x`); sets PNG `pHYs` DPI to `96 * scale`. */
    scale: 1 | 2 | 3 | 4;
    /** Lossy encoder quality in `(0, 1]` for JPEG / WebP. */
    quality: number;
    webpLossless: boolean;
    /** Forces 24-bit RGB PNG (Color Type 2, zero alpha) required by App Store & Google Play. */
    noAlpha24Bit: boolean;
    transparentBackground: boolean;
    /** Byte budget for multi-pass `@jsquash/webp` size-targeted encoding (`0` disables limit). */
    targetMaxBytes: number;
    /** Wraps batch ZIP outputs inside `fastlane/screenshots/en-US/<preset>/`. */
    fastlaneStructure: boolean;
  };
}

/** Curated backdrop preset item displayed in the inspector style swatch grid. */
export interface StylePresetDefinition {
  id: string;
  name: string;
  category: 'mesh' | 'gradient' | 'solid' | 'wallpaper' | 'pattern';
  /** Pure CSS background value used to render lightweight UI thumbnail swatches. */
  swatchCss: string;
  patch: Partial<BackgroundConfig> & { shadowTint?: string };
}

/**
 * Platform overlay box warning creators about UI chrome obstruction or recommending
 * safe margins, specified in normalized `[0, 1]` canvas percentages (`xPct..hPct`).
 */
export interface SafeZoneRegion {
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  kind: 'danger' | 'safe';
  detail: string;
}

/** Output dimension and platform-compliance preset for social, web, and mobile app stores. */
export interface PlatformPreset {
  id: string;
  label: string;
  shortLabel: string;
  category: 'Social' | 'Dev & Web' | 'App Stores';
  /** Output width in physical/logical `px` (`0` denotes dynamic auto-fit sizing). */
  width: number;
  /** Output height in physical/logical `px` (`0` denotes dynamic auto-fit sizing). */
  height: number;
  ratioLabel: string;
  note: string;
  /** Disallows alpha channels (forces opaque backdrop + 24-bit RGB PNG on store presets). */
  requireNoAlpha?: boolean;
  /** Surfaces a UI warning if a hardware device mockup is used (e.g. Google Play Feature Graphic). */
  warnDeviceFrames?: boolean;
  /** Soft/hard recommended payload ceiling in bytes used to prefill `targetMaxBytes`. */
  maxRecommendedBytes?: number;
  safeZones?: SafeZoneRegion[];
}

/**
 * Declarative hardware bezel blueprint used by `engine/geometry.ts` and `engine/frames.ts`
 * to size and render realistic device shells without external bitmap assets.
 */
export interface DeviceFrameSpec {
  id: FrameStyle;
  label: string;
  /** Outer shell width-to-height aspect ratio (`frameWidth / frameHeight`). */
  frameAspect: number;
  /** Screen aperture rectangle normalized in `[0, 1]` relative to the outer frame bounds. */
  normalizedScreenRect: { x: number; y: number; w: number; h: number };
  /** Outer shell corner radius as a fraction of `min(frameWidth, frameHeight)`. */
  outerCornerRatio: number;
  /** Inner display corner radius as a fraction of `min(frameWidth, frameHeight)`. */
  screenCornerRatio: number;
  shellColor: string;
  bezelColor: string;
  /** Foreground hardware sensor/camera cutout drawn on top of the screen image. */
  cutout: 'dynamic-island' | 'camera-dot' | 'notch' | 'none';
}

/**
 * Full-composition curated "Look Recipe" combining backdrop surface, chrome/device shell,
 * border glass treatment, corner rounding, multi-stop shadow, 3D tilt, and optional ratio.
 */
export interface LookRecipeDefinition {
  id: string;
  name: string;
  subtitle: string;
  /** CSS background preview displayed in the Studio Look Recipes shelf. */
  swatchCss: string;
  /** Base `StylePresetDefinition` ID resolved via `getStylePresetById()`. */
  backgroundPresetId: string;
  /** Optional incremental backdrop overrides layered onto the resolved preset. */
  backgroundPatch?: Partial<BackgroundConfig>;
  frameStyle: FrameStyle;
  trafficLights?: MockupSubject['trafficLights'];
  borderTreatment: BorderTreatment;
  borderWidth: number;
  outerRadius: number;
  concentricLock?: boolean;
  shadow: Partial<ShadowConfig>;
  tiltX: number;
  tiltY: number;
  screenGlare: number;
  /** Optional recommended platform canvas preset ID; omitted to keep current dimensions. */
  recommendedPresetId?: string;
  /** Outer cushion / margin in logical `px`. */
  padding?: number;
}

/**
 * Client-side founder Brand Kit persisted in `localStorage` so teams can apply a unified
 * backdrop, frame style, corner radius, shadow preset, and optional corner signature in 1 click.
 */
export interface BrandKit {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  background: BackgroundConfig;
  frameStyle: FrameStyle;
  borderTreatment: BorderTreatment;
  outerRadius: number;
  shadow: ShadowConfig;
  /** Optional corner signature shown when `canvas.optInWatermark` is enabled. */
  brandHandle: string;
  updatedAt: number;
}
