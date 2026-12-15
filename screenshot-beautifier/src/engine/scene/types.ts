/**
 * Canonical Studio Scene Model
 * Synthesizes ShotCandy's deterministic Scene graph (MIT, Copyright 2026 Bilal Tahir)
 * with Screenshot-Studio's filters, optical overlays, and redaction styles
 * (Apache 2.0, Copyright 2025 Kartik Labhshetwar).
 */

export const SCENE_VERSION = 1;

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

export type LeftRailTab = "design" | "frame3d" | "background" | "enhance";

export type ThemePreference = "system" | "light" | "dark";

export type CanvasSize =
  | { kind: "auto" }
  | { kind: "aspect"; ratioW: number; ratioH: number; presetId?: string }
  | { kind: "fixed"; width: number; height: number; presetId?: string };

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

export type CanvasFit = "auto" | "fill" | "contain";

export interface WatermarkSpec {
  enabled: boolean;
  text: string;
  position: "bottom-right" | "bottom-left" | "top-right" | "top-left";
  opacity: number;
}

export interface CanvasSpec {
  size: CanvasSize;
  padding: number;
  anchor?: CanvasAnchor;
  bleed?: number;
  fit?: CanvasFit;
  upscale?: "auto" | "off";
  borderRadius?: number;
  watermark?: WatermarkSpec;
}

export interface GradientStop {
  offset: number;
  color: string;
}

export interface MeshPoint {
  x: number;
  y: number;
  color: string;
  radius: number;
}

export type AutoBackgroundStyle = "mesh" | "linear" | "radial" | "soft" | "solid";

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

export interface GrainSpec {
  amount: number;
  size: number;
  seed: number;
}

export interface TextureSpec {
  kind: "paper" | "canvas" | "halftone";
  strength: number;
  seed?: number;
}

export interface VignetteSpec {
  strength: number;
  color: string;
  spotlight?: number;
}

export interface BackgroundPatternSpec {
  kind: "none" | "grid" | "dots" | "lines";
  spacing: number;
  opacity: number;
  color: string;
}

export interface OverlayShadowSpec {
  id: string;
  opacity: number;
  rotation?: number;
  flipX?: boolean;
  flipY?: boolean;
}

export interface BackgroundSpec {
  fill: BackgroundFill;
  grain: GrainSpec;
  blur?: number;
  texture?: TextureSpec | null;
  vignette?: VignetteSpec | null;
  pattern?: BackgroundPatternSpec;
  overlay?: OverlayShadowSpec | null;
  span?: { count: number; index: number };
}

export type FrameTheme = "auto" | "light" | "dark";

export interface FrameRef {
  id: string;
  theme: FrameTheme;
  title?: string;
  url?: string;
  /** Preferred traffic-light style (`color` vs `mono`). */
  lights?: "color" | "mono";
  /** Legacy alias kept in sync with `lights === "mono"`. */
  monoLights?: boolean;
  /** Whether camera lens/notch indicator should be drawn on vector device bezels. */
  camera?: boolean;
  /** Whether the `canvas` wireframe frame displays its W x H size badge. */
  sizeTag?: boolean;
  orientation?: "portrait" | "landscape";
  browserVariant?: "safari" | "chrome" | "arc";
  /** How screenshots fit inside fixed-screen photo hardware mockups. */
  screenFit?: "cover" | "contain";
}

export interface BorderSpec {
  width: number;
  color: string;
}

export interface InsetSpec {
  width: number;
  color: string;
}

export interface ShadowLayer {
  x: number;
  y: number;
  blur: number;
  spread: number;
  opacity: number;
}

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

export interface ShadowSpec {
  preset: ShadowPresetId | "custom";
  strength: number;
  color: string;
  layers?: ShadowLayer[];
}

export interface Tilt3D {
  rotateX: number;
  rotateY: number;
  rotateZ: number;
  perspective: number;
}

export interface Transform2D {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface StackSpec {
  count: number;
  x: number;
  y: number;
  rotate: number;
  shrink: number;
  color: string;
}

export interface ReflectionSpec {
  opacity: number;
  height: number;
  gap: number;
}

export interface ImageFilters {
  brightness: number;
  contrast: number;
  saturate: number;
  blur: number;
  hueRotate: number;
  grayscale: number;
  sepia: number;
  invert: number;
}

export interface CardStyle {
  frame: FrameRef;
  radius: number;
  smoothing: number;
  border: BorderSpec;
  inset: InsetSpec;
  shadow: ShadowSpec;
  tilt: Tilt3D;
  transform: Transform2D;
  filters: ImageFilters;
  stack?: StackSpec | null;
  reflection?: ReflectionSpec | null;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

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

export interface ImageContent {
  kind: "image";
  assetId: string | null;
  crop?: CropRect;
  tall?: "auto" | "full" | "top";
  cap?: number | "off";
  fade?: number;
  sampling?: "auto" | "pixel" | "smooth";
  widthHint?: number;
  heightHint?: number;
  /** Present when `assetId` backs an imported screen recording (.mp4/.mov/.webm). */
  clip?: VideoClip;
}

/**
 * Compact syntax token payload produced by Shiki: `[text, categoryIndex]` pairs per line.
 * Keeping tokens directly on `CodeContent` makes rendering synchronous and zero-cost.
 */
export interface CodeTokens {
  key: string;
  language: string;
  lines: [string, number][][];
}

export interface CodeContent {
  kind: "code";
  code: string;
  language: string;
  theme: string;
  chrome: "mac" | "minimal" | "none";
  title: string;
  lineNumbers: boolean;
  highlight: number[];
  fontSize: number;
  padding: number;
  width?: number;
  tokens?: CodeTokens;
}

export interface PostContent {
  kind: "post";
  variant: "social" | "testimonial";
  name: string;
  handle: string;
  avatarAssetId?: string | null;
  text: string;
  date: string;
  theme: string;
  accent: string;
  rating: number;
  verified?: boolean;
  metrics: {
    replies: string;
    reposts: string;
    likes: string;
  };
  width: number;
}

export type SceneContent = ImageContent | CodeContent | PostContent;

export type LayoutId =
  | "single"
  | "side-by-side"
  | "overlap"
  | "hero"
  | "cascade"
  | "fan"
  | "grid";

export type LayoutParamKey =
  | "spacing"
  | "tilt"
  | "overlap"
  | "angle"
  | "size"
  | "step"
  | "spread"
  | "gap";

export interface LayoutSpec {
  id: LayoutId;
  count: number;
  params?: Partial<Record<LayoutParamKey, number>>;
}

export interface ScreenSlot {
  assetId: string | null;
  crop?: CropRect;
  tall?: "auto" | "full" | "top";
  fade?: number;
  sampling?: "auto" | "pixel" | "smooth";
  name?: string;
  annotations?: Annotation[];
}

export type ToolId = "select" | "text" | "arrow" | "rect" | "redact" | "step" | "loupe";

export interface CaptionSpec {
  enabled: boolean;
  headline: string;
  subhead: string;
  align: "center" | "left";
  color: string;
  font?: string;
  size?: number;
  fontSize?: number;
}

export type RedactStyle = "blur" | "mosaic" | "frosted" | "box" | "solid";

export type AnnotationAnchor = "content" | "canvas";

export interface BaseAnnotation {
  id: string;
  anchor: AnnotationAnchor;
  /** Optional progressive reveal fraction (0..1) controlled by Motion Draw-On keyframes. */
  reveal?: number;
}

export interface TextAnnotation extends BaseAnnotation {
  kind: "text";
  x: number;
  y: number;
  text: string;
  font: string;
  size: number;
  weight: number;
  color: string;
  align: "left" | "center" | "right";
  background: string | null;
}

export interface ArrowAnnotation extends BaseAnnotation {
  kind: "arrow";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  curve: number;
  head: "triangle" | "open" | "dot" | "none";
}

export interface RectAnnotation extends BaseAnnotation {
  kind: "rect";
  x: number;
  y: number;
  w: number;
  h: number;
  style: "outline" | "fill" | "highlight" | "spotlight";
  color: string;
  width: number;
  radius: number;
}

export interface RedactAnnotation extends BaseAnnotation {
  kind: "redact";
  x: number;
  y: number;
  w: number;
  h: number;
  mode: RedactStyle;
  shape: "rectangle" | "ellipse";
  strength: number;
  color?: string;
}

export interface StepAnnotation extends BaseAnnotation {
  kind: "step";
  x: number;
  y: number;
  number: number;
  color: string;
  size: number;
}

export interface LoupeAnnotation extends BaseAnnotation {
  kind: "loupe";
  x: number;
  y: number;
  radius: number;
  zoom: number;
  borderColor: string;
}

export type Annotation =
  | TextAnnotation
  | ArrowAnnotation
  | RectAnnotation
  | RedactAnnotation
  | StepAnnotation
  | LoupeAnnotation;

export interface OpticalOverlaySpec {
  id: string;
  src: string;
  label: string;
  x: number;
  y: number;
  size: number;
  opacity: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  visible: boolean;
}

export interface SceneMeta {
  name: string;
  stylePresetId?: string;
  autoBeautifyRecipe?: string;
}

export type MotionEasing = "linear" | "smooth" | "snappy" | "gentle" | "bounce";

export type MotionLoop = "once" | "boomerang";

export interface AnimationSpec {
  preset: string;
  duration: number;
  fps: number;
  easing: MotionEasing;
  loop: MotionLoop;
  intensity: number;
  annotations: boolean;
  focusX: number;
  focusY: number;
}

export interface Scene {
  version: number;
  canvas: CanvasSpec;
  background: BackgroundSpec;
  content: SceneContent;
  card: CardStyle;
  caption?: CaptionSpec;
  overlays: OpticalOverlaySpec[];
  annotations: Annotation[];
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
