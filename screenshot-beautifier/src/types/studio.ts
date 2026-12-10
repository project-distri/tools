export type AppMode = 'screenshot' | 'code' | 'multi' | 'motion' | 'batch';

export type UiThemePreference = 'dark' | 'light' | 'system';

export type FrameStyle =
  | 'none'
  | 'macos-light'
  | 'macos-dark'
  | 'macos-autotint'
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
  | 'device-generic';

export type BorderTreatment =
  | 'none'
  | 'solid'
  | 'light-glass'
  | 'dark-glass'
  | 'liquid'
  | 'outline';

export type TrafficLightStyle = 'color' | 'monochrome' | 'tahoe' | 'hidden';

export type MultiLayoutId =
  | 'side-by-side'
  | 'before-after'
  | 'fan'
  | 'bento'
  | 'desktop-mobile'
  | 'panorama';

export type MotionPresetId =
  | 'none'
  | 'float'
  | 'tilt-reveal'
  | 'punch-zoom'
  | 'soft-reveal'
  | 'scroll-pan';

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
  | 'image';

export interface BackgroundConfig {
  mode: 'transparent' | 'solid' | 'linear' | 'radial' | 'mesh' | 'pattern' | 'wallpaper';
  presetId: string;
  solidColor: string;
  linearAngle: number;
  linearStops: Array<{ color: string; offset: number }>;
  meshBaseColor: string;
  meshPoints: Array<{ x: number; y: number; color: string; radius: number }>;
  patternType: 'dots' | 'grid' | 'diagonal' | 'none';
  patternColor: string;
  patternOpacity: number;
  wallpaperId: string;
  imageAssetId: string | null;
  imageBlur: number;
  grainOpacity: number;
  vignetteOpacity: number;
}

export interface ShadowConfig {
  preset: 'none' | 'hug' | 'spread' | 'glow';
  elevation: number;
  angleDeg: number;
  opacity: number;
  tintFromBackdrop: boolean;
  customColor: string;
}

export interface MockupSubject {
  id: string;
  assetId: string;
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  declaredPpi: number;
  crop: { x: number; y: number; w: number; h: number };
  autoBalance: boolean;
  inset: { top: number; right: number; bottom: number; left: number; fill: string };
  position: { x: number; y: number; scale: number };
  rotationDeg: number;
  tiltX: number;
  tiltY: number;
  perspective: number;
  screenGlare: number;
  frameStyle: FrameStyle;
  trafficLights: TrafficLightStyle;
  borderTreatment: BorderTreatment;
  borderWidth: number;
  outerRadius: number;
  concentricLock: boolean;
  squircleSmoothing: number;
  genericBezelWidth: number;
  genericBezelColor: string;
  urlBarText: string;
  windowTitle: string;
  windowsSearchBar: boolean;
}

export type AnnotationLayer =
  | {
      id: string;
      name: string;
      type: 'arrow';
      zPlacement: 'above' | 'below';
      visible: boolean;
      locked: boolean;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      curveOffset: number;
      color: string;
      strokeWidth: number;
      dashed: boolean;
      headStart: boolean;
      headEnd: boolean;
    }
  | {
      id: string;
      name: string;
      type: 'redact';
      zPlacement: 'above';
      visible: boolean;
      locked: boolean;
      x: number;
      y: number;
      w: number;
      h: number;
      style: 'frosted' | 'solid' | 'mosaic';
      solidColor: string;
      seed: number;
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
      regions: Array<{ x: number; y: number; w: number; h: number; radius: number }>;
      dimOpacity: number;
    }
  | {
      id: string;
      name: string;
      type: 'loupe';
      zPlacement: 'above';
      visible: boolean;
      locked: boolean;
      sourceX: number;
      sourceY: number;
      targetX: number;
      targetY: number;
      radius: number;
      shape: 'circle' | 'rounded-rect';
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
      x: number;
      y: number;
      w: number;
      h: number;
      text?: string;
      stepNumber?: number;
      fontFamily?: string;
      fontSize?: number;
      fontWeight?: number;
      color: string;
      backgroundFill?: string | null;
      strokeColor?: string;
      strokeWidth?: number;
      radius?: number;
      assetId?: string;
      opacity?: number;
    };

export interface BatchItemConfig {
  id: string;
  assetId: string;
  filename: string;
  naturalWidth: number;
  naturalHeight: number;
  declaredPpi: number;
  crop: { x: number; y: number; w: number; h: number };
  caption?: string;
  included: boolean;
}

export interface VideoMotionState {
  preset: MotionPresetId;
  durationSec: number;
  fps: number;
  videoAssetId: string | null;
  videoDurationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  zoomEvents: Array<{
    id: string;
    timeSec: number;
    durationSec: number;
    x: number;
    y: number;
    scale: number;
  }>;
}

export interface StudioDocumentState {
  mode: AppMode;
  canvas: {
    presetId: string;
    width: number;
    height: number;
    padding: number;
    showSafeZones: boolean;
    optInWatermark: boolean;
  };
  background: BackgroundConfig;
  shadow: ShadowConfig;
  subjects: MockupSubject[];
  multiLayout: MultiLayoutId;
  layers: AnnotationLayer[];
  codeBlock: {
    code: string;
    language: string;
    theme: string;
    fontSize: number;
    lineNumbers: boolean;
    title: string;
    highlightLines: number[];
    diffAddedLines: number[];
    diffRemovedLines: number[];
  };
  motion: VideoMotionState;
  batchItems: BatchItemConfig[];
  exportPrefs: {
    format: 'png' | 'webp' | 'jpeg' | 'svg' | 'mp4' | 'webm' | 'gif';
    scale: 1 | 2 | 3 | 4;
    quality: number;
    webpLossless: boolean;
    noAlpha24Bit: boolean;
    transparentBackground: boolean;
    targetMaxBytes: number;
    fastlaneStructure: boolean;
  };
}

export interface StylePresetDefinition {
  id: string;
  name: string;
  category: 'mesh' | 'gradient' | 'solid' | 'wallpaper' | 'pattern';
  swatchCss: string;
  patch: Partial<BackgroundConfig> & { shadowTint?: string };
}

export interface SafeZoneRegion {
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  kind: 'danger' | 'safe';
  detail: string;
}

export interface PlatformPreset {
  id: string;
  label: string;
  shortLabel: string;
  category: 'Social' | 'Dev & Web' | 'App Stores';
  width: number;
  height: number;
  ratioLabel: string;
  note: string;
  requireNoAlpha?: boolean;
  warnDeviceFrames?: boolean;
  maxRecommendedBytes?: number;
  safeZones?: SafeZoneRegion[];
}

export interface DeviceFrameSpec {
  id: FrameStyle;
  label: string;
  frameAspect: number;
  normalizedScreenRect: { x: number; y: number; w: number; h: number };
  outerCornerRatio: number;
  screenCornerRatio: number;
  shellColor: string;
  bezelColor: string;
  cutout: 'dynamic-island' | 'camera-dot' | 'notch' | 'none';
}
