/**
 * @fileoverview Canonical Serializable Scene Graph Schema for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Input / Presets / UI State -> {@link Scene} -> Layout ({@link computeLayout}, {@link computeGroupLayout})
 *   -> Canvas 2D Renderer (`renderToCanvas`) -> Static & Motion Export (`exportSceneBlob`, `video/export`).
 *
 * Coordinate systems & invariants:
 * - {@link Scene} is pure JSON-serializable data: no `HTMLImageElement`, `ImageBitmap`, or `Blob`
 *   references are stored inline; external rasters and videos are referenced strictly by string `assetId`.
 * - Spatial fractions on {@link CropRect}, {@link MeshPoint}, {@link GradientStop}, {@link OpticalOverlaySpec},
 *   {@link AnimationSpec}, and content/canvas {@link Annotation} entries use normalized `[0..1]` space unless
 *   explicitly documented as pixels or card units (`cu`, where `CONTENT_UNITS = 1000`).
 * - Versioning via {@link SCENE_VERSION} guarantees safe migration of saved projects.
 *
 * Primary exports:
 * - {@link Scene}, {@link SceneContent}, {@link CardStyle}, {@link BackgroundSpec}, {@link CanvasSpec}
 * - {@link Annotation} union and tool variants, {@link LayoutSpec}, {@link AnimationSpec}, {@link StylePatch}
 */

/** Current schema version stamped onto every newly constructed {@link Scene}. */
export const SCENE_VERSION = 1;

/** Active workspace workflow mode driving editor presets, chrome, and export options. */
export type StudioMode =
  | "screenshot"
  | "browser"
  | "device"
  | "multi"
  | "post"
  | "code"
  | "appstore"
  | "batch"
  | "motion";

/** Primary sidebar navigation tabs in the inspector panel. */
export type LeftRailTab = "design" | "frame3d" | "background" | "enhance";

/** User-selectable editor UI theme preference. */
export type ThemePreference = "system" | "light" | "dark";

/**
 * Output canvas sizing mode:
 * - `auto`: hugs the laid-out card plus padding (and optional caption/reflection).
 * - `aspect`: expands to match `ratioW:ratioH` while honoring fit/bleed rules.
 * - `fixed`: renders into exact `width x height` 1x output pixels.
 */
export type CanvasSize =
  | { kind: "auto" }
  | { kind: "aspect"; ratioW: number; ratioH: number; presetId?: string }
  | { kind: "fixed"; width: number; height: number; presetId?: string };

/** Nine-point alignment anchor placing the card inside the canvas padding box. */
export type CanvasAnchor =
  | "top-left"
  | "top"
  | "top-right"
  | "left"
  | "center"
  | "right"
  | "bottom-left"
  | "bottom"
  | "bottom-right";

/** Strategy used by `compose()` when aspect-ratio slack exceeds the auto threshold. */
export type CanvasFit = "auto" | "fill" | "contain";

/** Corner watermark overlay rendered after the card and annotations. */
export interface WatermarkSpec {
  /** Whether the watermark is rendered onto stage and exported outputs. */
  enabled: boolean;
  /** Display label rendered in the selected corner. */
  text: string;
  /** Corner anchor relative to canvas bounds. */
  position: "bottom-right" | "bottom-left" | "top-right" | "top-left";
  /** Opacity multiplier in `[0..1]`. */
  opacity: number;
}

/** Outer canvas geometry, padding, anchor bleed, corner rounding, and watermark settings. */
export interface CanvasSpec {
  /** Sizing strategy (`auto`, `aspect`, or `fixed` pixels). */
  size: CanvasSize;
  /** Base margin around the card in card units (`cu`). */
  padding: number;
  /** Alignment anchor when the card is offset or bled against edges. */
  anchor?: CanvasAnchor;
  /** Fraction `[0..0.7]` of card dimension allowed to bleed off non-centered anchored edges. */
  bleed?: number;
  /** Slack-filling behavior inside aspect or fixed canvases. */
  fit?: CanvasFit;
  /** Whether small source screenshots (`< 1000px`) are crisply upscaled (`auto`) or kept 1:1 (`off`). */
  upscale?: "auto" | "off";
  /** Optional outer canvas clip corner radius in 1x canvas pixels. */
  borderRadius?: number;
  /** Optional corner watermark badge specification. */
  watermark?: WatermarkSpec;
}

/** Single color stop along a linear, radial, or conic gradient. */
export interface GradientStop {
  /** Normalized stop position in `[0..1]`. */
  offset: number;
  /** CSS hex or `rgba(...)` color string. */
  color: string;
}

/** Soft radial color blob participating in a multi-point OKLab/Canvas mesh background. */
export interface MeshPoint {
  /** Normalized horizontal center in `[0..1]`. */
  x: number;
  /** Normalized vertical center in `[0..1]`. */
  y: number;
  /** CSS color string at the center of the radial lobe. */
  color: string;
  /** Normalized falloff radius relative to the canvas longer/diagonal extent. */
  radius: number;
}

/** Synthesis family when `BackgroundFill.kind === "auto"`. */
export type AutoBackgroundStyle = "mesh" | "linear" | "radial" | "soft" | "solid";

/** Discriminated union of all supported backdrop fill definitions. */
export type BackgroundFill =
  | { kind: "none" }
  | { kind: "solid"; color: string }
  | { kind: "linear"; angle: number; stops: GradientStop[] }
  | { kind: "radial"; cx: number; cy: number; radius: number; stops: GradientStop[] }
  | { kind: "conic"; cx: number; cy: number; angle: number; stops: GradientStop[] }
  | { kind: "mesh"; base: string; points: MeshPoint[] }
  | { kind: "css"; value: string; label?: string }
  | { kind: "image"; assetId: string; fit?: "cover" | "contain"; opacity?: number }
  | { kind: "auto"; style: AutoBackgroundStyle; variant?: number };

/** Deterministic film-grain noise overlay applied over the backdrop. */
export interface GrainSpec {
  /** Noise intensity in `[0..1]`. */
  amount: number;
  /** Texel scale factor (`>= 1`). */
  size: number;
  /** Deterministic PRNG seed ensuring preview and export match pixel-for-pixel. */
  seed: number;
}

/** Procedural surface texture overlay composited over the backdrop. */
export interface TextureSpec {
  /** Surface pattern family. */
  kind: "paper" | "canvas" | "halftone";
  /** Blend intensity in `[0..1]`. */
  strength: number;
  /** Optional deterministic seed overriding default texture variation. */
  seed?: number;
}

/** Radial edge darkening / spotlight falloff applied over the backdrop. */
export interface VignetteSpec {
  /** Edge opacity multiplier in `[0..1]`. */
  strength: number;
  /** Vignette tint color (usually dark neutral or brand tint). */
  color: string;
  /** Optional central spotlight boost in `[0..1]`. */
  spotlight?: number;
}

/** Repeating geometric line/dot pattern drawn over the backdrop fill. */
export interface BackgroundPatternSpec {
  /** Pattern geometry type or `"none"`. */
  kind: "none" | "grid" | "dots" | "lines";
  /** Cell spacing in 1x canvas pixels. */
  spacing: number;
  /** Stroke/dot opacity in `[0..1]`. */
  opacity: number;
  /** Pattern ink color string. */
  color: string;
}

/** Ambient shadow/light gobo overlay asset projected onto the canvas backdrop. */
export interface OverlayShadowSpec {
  /** Built-in overlay preset identifier (resolved via `overlay:<id>`). */
  id: string;
  /** Blend opacity in `[0..1]`. */
  opacity: number;
  /** Rotation in degrees. */
  rotation?: number;
  /** Mirror horizontally before compositing. */
  flipX?: boolean;
  /** Mirror vertically before compositing. */
  flipY?: boolean;
}

/** Complete canvas backdrop pipeline: fill, blur, pattern, surface texture, grain, vignette, and gobo overlay. */
export interface BackgroundSpec {
  /** Base fill layer. */
  fill: BackgroundFill;
  /** Deterministic film grain pass. */
  grain: GrainSpec;
  /** Optional Gaussian backdrop blur radius (useful with wallpaper/image fills). */
  blur?: number;
  /** Optional procedural paper/canvas/halftone surface texture. */
  texture?: TextureSpec | null;
  /** Optional radial vignette/spotlight pass. */
  vignette?: VignetteSpec | null;
  /** Optional repeating grid/dots/lines pattern. */
  pattern?: BackgroundPatternSpec;
  /** Optional shadow/window-light gobo overlay. */
  overlay?: OverlayShadowSpec | null;
  /** Multi-slide carousel span metadata (`index` out of `count` total contiguous slides). */
  span?: { count: number; index: number };
}

/** Frame chrome theme mode; `"auto"` resolves via top-band OKLab lightness analysis. */
export type FrameTheme = "auto" | "light" | "dark";

/** Reference and configuration options for the outer vector window or hardware mockup frame. */
export interface FrameRef {
  /** Registry frame ID (`"none"`, `"macos"`, `"browser"`, `"phone"`, or `"hw:<mockupId>"`). */
  id: string;
  /** Chrome theme preference (`"auto"` resolves dynamically against screenshot top-band tone). */
  theme: FrameTheme;
  /** Window title shown in macOS/window titlebars. */
  title?: string;
  /** Address bar URL displayed in browser frames. */
  url?: string;
  /** Preferred traffic-light style (`color` vs `mono`). */
  lights?: "color" | "mono";
  /** Legacy alias kept in sync with `lights === "mono"`. */
  monoLights?: boolean;
  /** Whether camera lens/notch indicator should be drawn on vector device bezels. */
  camera?: boolean;
  /** Whether the `canvas` wireframe frame displays its W x H size badge. */
  sizeTag?: boolean;
  /** Explicit orientation override for rotatable vector phone/tablet frames. */
  orientation?: "portrait" | "landscape";
  /** Visual chrome variant when `id === "browser"`. */
  browserVariant?: "safari" | "chrome" | "arc";
  /** How screenshots fit inside fixed-screen photo hardware mockups. */
  screenFit?: "cover" | "contain";
}

/** Outer border ring around the framed card silhouette in card units (`cu`). */
export interface BorderSpec {
  /** Stroke/ring thickness in `cu`. */
  width: number;
  /** Ring color (supports alpha hex or `rgba(...)`). */
  color: string;
}

/** Inner matte/padding ring between the frame screen edge and screenshot content. */
export interface InsetSpec {
  /** Matte padding thickness in `cu`. */
  width: number;
  /** Matte fill color or `"auto"` (samples the screenshot's 1px border ring). */
  color: string;
}

/** Single drop-shadow pass contributing to a multi-layer elevation stack. */
export interface ShadowLayer {
  /** Horizontal offset in `cu`. */
  x: number;
  /** Vertical offset in `cu`. */
  y: number;
  /** Gaussian blur radius in `cu`. */
  blur: number;
  /** Silhouette expansion/contraction in `cu` prior to blurring. */
  spread: number;
  /** Base layer opacity in `[0..1]` before multiplying by `ShadowSpec.strength`. */
  opacity: number;
}

/** Named multi-layer elevation presets defined in `src/engine/presets/shadows.ts`. */
export type ShadowPresetId =
  | "none"
  | "hug"
  | "soft"
  | "float"
  | "dramatic"
  | "deep"
  | "glow"
  | "paper"
  | "lifted"
  | "ambient";

/** Card elevation shadow configuration. */
export interface ShadowSpec {
  /** Named preset or `"custom"` when overriding `layers` directly. */
  preset: ShadowPresetId | "custom";
  /** Global opacity/intensity multiplier (`0` disables shadows). */
  strength: number;
  /** Shadow tint color (tinted subtly when colored shadows or glows are used). */
  color: string;
  /** Explicit shadow passes when `preset === "custom"`. */
  layers?: ShadowLayer[];
}

/** 3D Euler rotation and perspective distance applied to the card homography. */
export interface Tilt3D {
  /** Pitch rotation around horizontal X axis in degrees. */
  rotateX: number;
  /** Yaw rotation around vertical Y axis in degrees. */
  rotateY: number;
  /** In-plane roll rotation around Z axis in degrees. */
  rotateZ: number;
  /** Viewer distance multiplier relative to `max(cardWidth, cardHeight)`. */
  perspective: number;
}

/** Post-layout 2D scale and normalized canvas-fraction translation offsets. */
export interface Transform2D {
  /** Uniform scale multiplier applied around the card center (`1` = neutral). */
  scale: number;
  /** Horizontal shift as a fraction of canvas width. */
  offsetX: number;
  /** Vertical shift as a fraction of canvas height. */
  offsetY: number;
}

/** Ghost deck of offset/rotated backdrop cards behind the primary card. */
export interface StackSpec {
  /** Number of trailing stacked cards behind the main card. */
  count: number;
  /** Horizontal step per trailing card in `cu`. */
  x: number;
  /** Vertical step per trailing card in `cu`. */
  y: number;
  /** Incremental rotation per trailing card in degrees. */
  rotate: number;
  /** Incremental shrink factor per trailing card. */
  shrink: number;
  /** Fill tint for stacked ghost cards. */
  color: string;
}

/** Mirror floor reflection cast below the primary card. */
export interface ReflectionSpec {
  /** Peak reflection opacity at the base edge in `[0..1]`. */
  opacity: number;
  /** Fraction of card height reflected onto the floor in `[0..1]`. */
  height: number;
  /** Vertical gap between card bottom and reflection start in `cu`. */
  gap: number;
}

/** Non-destructive CSS/Canvas image adjustment filters (`100` = neutral for `%` channels, `0` = neutral otherwise). */
export interface ImageFilters {
  /** Brightness percentage (`100` = normal). */
  brightness: number;
  /** Contrast percentage (`100` = normal). */
  contrast: number;
  /** Saturation percentage (`100` = normal). */
  saturate: number;
  /** Gaussian blur radius in CSS/output pixels. */
  blur: number;
  /** Hue rotation in degrees (`0..360`). */
  hueRotate: number;
  /** Grayscale amount (`0..100`). */
  grayscale: number;
  /** Sepia tone amount (`0..100`). */
  sepia: number;
  /** Color inversion amount (`0..100`). */
  invert: number;
}

/** Visual styling envelope wrapping the content slot: frame, corners, borders, shadow, 3D tilt, and filters. */
export interface CardStyle {
  /** Frame bezel or hardware mockup selection. */
  frame: FrameRef;
  /** Corner radius in `cu`. */
  radius: number;
  /** Continuous squircle corner smoothing factor in `[0..1]` (`0` = circular arc, `0.6` = squircle). */
  smoothing: number;
  /** Outer ring around the frame silhouette. */
  border: BorderSpec;
  /** Inner matte around the content area. */
  inset: InsetSpec;
  /** Elevation drop shadow specification. */
  shadow: ShadowSpec;
  /** 3D perspective tilt parameters. */
  tilt: Tilt3D;
  /** Additional 2D scale and canvas-relative offset. */
  transform: Transform2D;
  /** Non-destructive tone and color filter adjustments. */
  filters: ImageFilters;
  /** Optional ghost card deck behind the card. */
  stack?: StackSpec | null;
  /** Optional floor reflection beneath the card. */
  reflection?: ReflectionSpec | null;
}

/** Normalized `[0..1]` sub-rectangle within a source image or video frame. */
export interface CropRect {
  /** Normalized left coordinate `[0..1]`. */
  x: number;
  /** Normalized top coordinate `[0..1]`. */
  y: number;
  /** Normalized width `[0..1]`. */
  width: number;
  /** Normalized height `[0..1]`. */
  height: number;
}

/** Trim and audio metadata attached when an {@link ImageContent} references an imported video asset. */
export interface VideoClip {
  /** Total source video duration in seconds. */
  duration: number;
  /** Trim in-point in seconds. */
  start: number;
  /** Trim out-point in seconds. */
  end: number;
  /** Whether the source video contains an audio track. */
  audio: boolean;
  /** User mute toggle during playback and MP4/WebM export. */
  muted: boolean;
}

/** Primary raster screenshot or screen-recording video content payload. */
export interface ImageContent {
  /** Discriminant tag. */
  kind: "image";
  /** Content-addressed asset ID, or `null` when the slot is awaiting an image. */
  assetId: string | null;
  /** Optional normalized user crop rectangle. */
  crop?: CropRect;
  /** Handling for ultra-tall scrolling captures (`auto` caps above `TALL_THRESHOLD`, `full` keeps full height, `top` forces aspect cap). */
  tall?: "auto" | "full" | "top";
  /** Optional manual aspect cap override or `"off"`. */
  cap?: number | "off";
  /** Bottom fade-out gradient height fraction `[0..0.5]` applied when a tall image is capped. */
  fade?: number;
  /** Raster resampling strategy (`pixel` preserves crisp pixel-art/tiny UI edges). */
  sampling?: "auto" | "pixel" | "smooth";
  /** Optional fallback width before async decode completes. */
  widthHint?: number;
  /** Optional fallback height before async decode completes. */
  heightHint?: number;
  /** Present when `assetId` backs an imported screen recording (.mp4/.mov/.webm). */
  clip?: VideoClip;
}

/**
 * Compact syntax token payload produced by Shiki: `[text, categoryIndex]` pairs per line.
 * Keeping tokens directly on `CodeContent` makes rendering synchronous and zero-cost.
 */
export interface CodeTokens {
  /** Cache key matching the highlighted source text, language, and theme. */
  key: string;
  /** Resolved language identifier used during tokenization. */
  language: string;
  /** Line array of `[tokenText, paletteIndex]` tuples. */
  lines: [string, number][][];
}

/** Syntax-highlighted code snippet card content payload. */
export interface CodeContent {
  /** Discriminant tag. */
  kind: "code";
  /** Raw source code text. */
  code: string;
  /** Language slug (e.g., `"typescript"`, `"python"`). */
  language: string;
  /** Code syntax theme identifier. */
  theme: string;
  /** Window header chrome style drawn inside the code block. */
  chrome: "mac" | "minimal" | "none";
  /** Filename or tab title shown in the code chrome header. */
  title: string;
  /** Whether line numbers are rendered in the left gutter. */
  lineNumbers: boolean;
  /** 1-based line numbers highlighted with an accent background band. */
  highlight: number[];
  /** Monospace font size in 1x layout units. */
  fontSize: number;
  /** Inner content padding in 1x layout units. */
  padding: number;
  /** Optional fixed layout width override (`0` auto-measures from code lines). */
  width?: number;
  /** Pre-tokenized Shiki token lines for synchronous Canvas 2D painting. */
  tokens?: CodeTokens;
}

/** Social post or customer testimonial card content payload. */
export interface PostContent {
  /** Discriminant tag. */
  kind: "post";
  /** Visual card layout variant. */
  variant: "social" | "testimonial";
  /** Author display name. */
  name: string;
  /** Author social handle (e.g. `@username`). */
  handle: string;
  /** Optional avatar asset ID resolved via `AssetResolver`. */
  avatarAssetId?: string | null;
  /** Post body copy. */
  text: string;
  /** Formatted timestamp string. */
  date: string;
  /** Card surface theme identifier. */
  theme: string;
  /** Accent color for badges, stars, and highlights. */
  accent: string;
  /** Star rating count (`1..5`) when `variant === "testimonial"`. */
  rating: number;
  /** Whether to draw a verified badge next to the author name. */
  verified?: boolean;
  /** Formatted engagement counters shown in `"social"` mode. */
  metrics: {
    replies: string;
    reposts: string;
    likes: string;
  };
  /** Target card width in 1x layout pixels. */
  width: number;
}

/** Union of all primary card content kinds rendered inside a scene card. */
export type SceneContent = ImageContent | CodeContent | PostContent;

/** Supported single- and multi-screen arrangement identifiers. */
export type LayoutId =
  | "single"
  | "side-by-side"
  | "overlap"
  | "hero"
  | "cascade"
  | "fan"
  | "grid";

/** Tunable numeric parameter keys exposed by multi-screen {@link LayoutDef} presets. */
export type LayoutParamKey =
  | "spacing"
  | "tilt"
  | "overlap"
  | "angle"
  | "size"
  | "step"
  | "spread"
  | "gap";

/** Active multi-screen group configuration stored on {@link Scene.layout}. */
export interface LayoutSpec {
  /** Layout topology identifier. */
  id: LayoutId;
  /** Number of visible screens clamped to the layout's `[min, max]` range. */
  count: number;
  /** Sparse overrides over layout-specific parameter defaults. */
  params?: Partial<Record<LayoutParamKey, number>>;
}

/** Per-screen override data for secondary slots (`index >= 1`) in multi-screen layouts. */
export interface ScreenSlot {
  /** Content-addressed image asset ID, or `null` if empty. */
  assetId: string | null;
  /** Optional normalized crop rect for this slot. */
  crop?: CropRect;
  /** Tall-screenshot capping override for this slot. */
  tall?: "auto" | "full" | "top";
  /** Bottom fade fraction `[0..0.5]` when capped. */
  fade?: number;
  /** Resampling mode for this slot. */
  sampling?: "auto" | "pixel" | "smooth";
  /** Optional display filename/label for slot lists. */
  name?: string;
  /** Optional slot-scoped annotations. */
  annotations?: Annotation[];
}

/** Interactive stage annotation tool identifiers. */
export type ToolId = "select" | "text" | "arrow" | "rect" | "redact" | "step" | "loupe";

/** Editorial headline and subhead block positioned above the card on launch graphics. */
export interface CaptionSpec {
  /** Whether the editorial caption band is active and reserves vertical space. */
  enabled: boolean;
  /** Primary bold headline copy (wrapped up to 3 lines). */
  headline: string;
  /** Secondary supporting subtitle copy (wrapped up to 3 lines). */
  subhead: string;
  /** Horizontal alignment across the canvas width. */
  align: "center" | "left";
  /** Explicit ink color or `"auto"` (selects light/dark ink from backdrop tone). */
  color: string;
  /** Logical font ID resolved through `fontStack()`. */
  font?: string;
  /** Relative scale multiplier (`1` = default responsive sizing). */
  size?: number;
  /** Legacy pixel-equivalent font size hint converted via `fontSize / 48` when `size` is omitted. */
  fontSize?: number;
}

/** Supported privacy redaction rendering algorithms applied destructively to pixels. */
export type RedactStyle = "blur" | "mosaic" | "frosted" | "box" | "solid";

/** Coordinate space to which an annotation is bound (`content` tracks 3D tilt/crop; `canvas` stays 2D flat). */
export type AnnotationAnchor = "content" | "canvas";

/** Shared base fields inherited by every annotation variant. */
export interface BaseAnnotation {
  /** Unique stable identifier within `Scene.annotations`. */
  id: string;
  /** Coordinate frame binding (`"content"` normalized to content box, or `"canvas"` normalized to output canvas). */
  anchor: AnnotationAnchor;
  /** Optional progressive reveal fraction (0..1) controlled by Motion Draw-On keyframes. */
  reveal?: number;
}

/** Floating callout text label with optional pill background. */
export interface TextAnnotation extends BaseAnnotation {
  kind: "text";
  /** Normalized horizontal origin `[0..1]`. */
  x: number;
  /** Normalized vertical center `[0..1]`. */
  y: number;
  text: string;
  /** Logical font ID (`sans`, `display`, `serif`, `mono`). */
  font: string;
  /** Base font size in `cu` before viewport scaling. */
  size: number;
  weight: number;
  color: string;
  align: "left" | "center" | "right";
  /** Optional pill background fill color, or `null` for bare text. */
  background: string | null;
}

/** Straight or quadratic-curved callout arrow with selectable arrowhead geometry. */
export interface ArrowAnnotation extends BaseAnnotation {
  kind: "arrow";
  /** Normalized tail X `[0..1]`. */
  x1: number;
  /** Normalized tail Y `[0..1]`. */
  y1: number;
  /** Normalized head X `[0..1]`. */
  x2: number;
  /** Normalized head Y `[0..1]`. */
  y2: number;
  color: string;
  /** Stroke thickness in `cu`. */
  width: number;
  /** Perpendicular Bezier curvature factor (`0` = straight segment). */
  curve: number;
  head: "triangle" | "open" | "dot" | "none";
}

/** Rectangular callout supporting outline, tinted fill, highlighter, and outer-dimming spotlight modes. */
export interface RectAnnotation extends BaseAnnotation {
  kind: "rect";
  /** Normalized left `[0..1]`. */
  x: number;
  /** Normalized top `[0..1]`. */
  y: number;
  /** Normalized width `[0..1]`. */
  w: number;
  /** Normalized height `[0..1]`. */
  h: number;
  style: "outline" | "fill" | "highlight" | "spotlight";
  color: string;
  width: number;
  radius: number;
}

/** Destructive privacy redaction region baked directly onto content raster pixels prior to warping. */
export interface RedactAnnotation extends BaseAnnotation {
  kind: "redact";
  x: number;
  y: number;
  w: number;
  h: number;
  mode: RedactStyle;
  shape: "rectangle" | "ellipse";
  /** Intensity/block-size parameter interpreted per `mode`. */
  strength: number;
  /** Optional solid fill color when `mode === "solid"` or `"box"`. */
  color?: string;
}

/** Numbered circular step badge (`1`, `2`, `3`, ...). */
export interface StepAnnotation extends BaseAnnotation {
  kind: "step";
  x: number;
  y: number;
  number: number;
  color: string;
  /** Badge diameter in `cu`. */
  size: number;
}

/** Circular magnifying zoom loupe sampling high-resolution source asset pixels. */
export interface LoupeAnnotation extends BaseAnnotation {
  kind: "loupe";
  x: number;
  y: number;
  /** Normalized radius relative to the annotation box short side. */
  radius: number;
  /** Optical magnification factor (`> 1`). */
  zoom: number;
  borderColor: string;
}

/** Discriminated union of all stage annotation primitives. */
export type Annotation =
  | TextAnnotation
  | ArrowAnnotation
  | RectAnnotation
  | RedactAnnotation
  | StepAnnotation
  | LoupeAnnotation;

/** Positioned optical light-leak, glare, or bokeh overlay composited above the scene. */
export interface OpticalOverlaySpec {
  id: string;
  src: string;
  label: string;
  /** Normalized center X `[0..1]`. */
  x: number;
  /** Normalized center Y `[0..1]`. */
  y: number;
  /** Normalized scale relative to canvas extent. */
  size: number;
  /** Blend opacity in `[0..1]`. */
  opacity: number;
  /** Rotation in degrees. */
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  visible: boolean;
}

/** Non-visual project metadata and preset provenance tags. */
export interface SceneMeta {
  /** Human-readable document/export base name. */
  name: string;
  /** Last applied style preset identifier, if any. */
  stylePresetId?: string;
  /** Recipe identifier stamped when Auto-Beautify runs. */
  autoBeautifyRecipe?: string;
}

/** Timing curve family for deterministic motion timeline evaluation. */
export type MotionEasing = "linear" | "smooth" | "snappy" | "gentle" | "bounce";

/** Playback boundary behavior for exported motion loops. */
export type MotionLoop = "once" | "boomerang";

/** Deterministic keyframe animation configuration for GIF, MP4, and WebM export. */
export interface AnimationSpec {
  preset: string;
  /** Clip duration in seconds. */
  duration: number;
  /** Target frame rate (frames per second). */
  fps: number;
  easing: MotionEasing;
  loop: MotionLoop;
  /** Motion amplitude multiplier. */
  intensity: number;
  /** Whether to progressively draw-on annotations across the timeline. */
  annotations: boolean;
  /** Normalized focus point X `[0..1]` for zoom/pan presets. */
  focusX: number;
  /** Normalized focus point Y `[0..1]` for zoom/pan presets. */
  focusY: number;
}

/** Root immutable scene graph describing one DistriDash Screenshot Beautifier composition. */
export interface Scene {
  /** Schema version (`SCENE_VERSION`). */
  version: number;
  /** Canvas sizing, padding, bleed, and watermark specification. */
  canvas: CanvasSpec;
  /** Backdrop fill, grain, blur, texture, vignette, pattern, and gobo overlay. */
  background: BackgroundSpec;
  /** Primary slot-0 content payload (`image`, `code`, or `post`). */
  content: SceneContent;
  /** Frame, corner radius, borders, shadow, 3D tilt, and filter styling. */
  card: CardStyle;
  /** Optional editorial headline/subhead rendered above the card. */
  caption?: CaptionSpec;
  /** Foreground optical light/glare overlays. */
  overlays: OpticalOverlaySpec[];
  /** Content- or canvas-anchored callouts, redactions, steps, and loupes. */
  annotations: Annotation[];
  /** Document name and applied preset metadata. */
  meta: SceneMeta;
  /** Optional multi-screen group layout; omitted or `"single"` means one screen. */
  layout?: LayoutSpec;
  /** Slots for screens 1..n-1 when `layout` is active (slot 0 comes from `content`). */
  slots?: ScreenSlot[];
  /** Optional deterministic motion timeline for GIF/MP4/WebM export. */
  animation?: AnimationSpec;
}

/** Patch object applied by style presets (never mutates user content or size). */
export interface StylePatch {
  canvas?: Partial<Pick<CanvasSpec, "padding" | "anchor" | "bleed" | "fit" | "borderRadius">>;
  background?: Partial<Omit<BackgroundSpec, "span">>;
  card?: {
    frame?: Partial<FrameRef>;
    radius?: number;
    smoothing?: number;
    border?: Partial<BorderSpec>;
    inset?: Partial<InsetSpec>;
    shadow?: Partial<ShadowSpec>;
    tilt?: Partial<Tilt3D>;
    transform?: Partial<Transform2D>;
    filters?: Partial<ImageFilters>;
    stack?: StackSpec | null;
    reflection?: ReflectionSpec | null;
  };
}
