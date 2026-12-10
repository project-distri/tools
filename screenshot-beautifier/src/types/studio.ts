export type ThemeMode = 'dark' | 'light';

export type BackgroundMode = 'mesh' | 'gradient' | 'solid' | 'transparent';

export type FrameVariant = 'none' | 'macos' | 'browser' | 'glass';

export type FrameTheme = 'auto' | 'light' | 'dark';

export type TrafficLightStyle = 'color' | 'monochrome' | 'hidden';

export type ToolMode = 'select' | 'arrow' | 'blur';

export type RedactMode = 'frosted' | 'solid';

export type ExportScale = 1 | 2 | 3;

export type ExportFormat = 'png' | 'webp';

export type CanvasPresetId =
  | 'auto'
  | 'x-post'
  | 'product-hunt'
  | 'reddit'
  | 'square'
  | 'mobile'
  | 'og-card';

export interface MeshBlob {
  x: number;
  y: number;
  radius: number;
  color: string;
  alpha?: number;
}

export interface StylePreset {
  id: string;
  name: string;
  baseColor: string;
  angleDeg: number;
  linearStops: [string, string];
  meshBlobs: MeshBlob[];
  shadowTint: string;
  swatchCss: string;
}

export interface CanvasPreset {
  id: CanvasPresetId;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  ratioLabel: string;
  hint: string;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArrowAnnotation {
  id: string;
  kind: 'arrow';
  startX: number;
  startY: number;
  controlX: number;
  controlY: number;
  endX: number;
  endY: number;
  color: string;
  strokeWidth: number;
  dashed: boolean;
}

export interface RedactAnnotation {
  id: string;
  kind: 'blur';
  x: number;
  y: number;
  width: number;
  height: number;
  mode: RedactMode;
  color: string;
}

export type AnnotationItem = ArrowAnnotation | RedactAnnotation;

export interface StudioState {
  backgroundMode: BackgroundMode;
  presetId: string;
  customPreset: StylePreset | null;
  padding: number;
  inset: number;
  autoInset: boolean;
  roundness: number;
  shadow: number;
  noise: number;
  frameVariant: FrameVariant;
  frameTheme: FrameTheme;
  trafficLights: TrafficLightStyle;
  browserUrl: string;
  canvasPresetId: CanvasPresetId;
  offsetX: number;
  offsetY: number;
  tiltDeg: number;
  zoom: number;
  crop: CropRect;
  annotations: AnnotationItem[];
}

export interface ImageAnalysis {
  detectedTheme: 'light' | 'dark';
  edgeColor: string;
  palette: [string, string, string, string];
}

export interface RenderLayoutMetrics {
  canvasWidth: number;
  canvasHeight: number;
  titleBarHeight: number;
  frameX: number;
  frameY: number;
  frameWidth: number;
  frameHeight: number;
  outerRadius: number;
  insetPx: number;
  innerRadius: number;
  imageX: number;
  imageY: number;
  imageWidth: number;
  imageHeight: number;
  rotationRad: number;
}
