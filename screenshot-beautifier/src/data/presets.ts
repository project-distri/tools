import type { CanvasPreset, CanvasPresetId, StudioState, StylePreset } from '../types/studio';

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'midnight-indigo',
    name: 'Midnight Indigo',
    baseColor: '#0F172A',
    angleDeg: 135,
    linearStops: ['#1E1B4B', '#312E81'],
    shadowTint: '#070B19',
    meshBlobs: [
      { x: 0.16, y: 0.18, radius: 0.68, color: '#6366F1', alpha: 0.85 },
      { x: 0.85, y: 0.22, radius: 0.62, color: '#3B82F6', alpha: 0.68 },
      { x: 0.78, y: 0.86, radius: 0.7, color: '#8B5CF6', alpha: 0.75 },
      { x: 0.22, y: 0.82, radius: 0.58, color: '#0EA5E9', alpha: 0.45 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #6366F1, transparent 62%), radial-gradient(circle at 82% 80%, #8B5CF6, transparent 62%), linear-gradient(135deg, #0F172A, #1E1B4B)',
  },
  {
    id: 'aurora-emerald',
    name: 'Aurora Emerald',
    baseColor: '#042F2E',
    angleDeg: 135,
    linearStops: ['#064E3B', '#0F766E'],
    shadowTint: '#031917',
    meshBlobs: [
      { x: 0.14, y: 0.2, radius: 0.66, color: '#10B981', alpha: 0.82 },
      { x: 0.86, y: 0.22, radius: 0.6, color: '#06B6D4', alpha: 0.72 },
      { x: 0.72, y: 0.85, radius: 0.65, color: '#3B82F6', alpha: 0.52 },
      { x: 0.2, y: 0.84, radius: 0.6, color: '#14B8A6', alpha: 0.6 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #10B981, transparent 65%), radial-gradient(circle at 82% 75%, #06B6D4, transparent 65%), linear-gradient(135deg, #042F2E, #064E3B)',
  },
  {
    id: 'sunrise-coral',
    name: 'Sunrise Coral',
    baseColor: '#431407',
    angleDeg: 135,
    linearStops: ['#FB7185', '#F97316'],
    shadowTint: '#290B04',
    meshBlobs: [
      { x: 0.18, y: 0.18, radius: 0.65, color: '#FB7185', alpha: 0.9 },
      { x: 0.82, y: 0.22, radius: 0.64, color: '#F59E0B', alpha: 0.82 },
      { x: 0.78, y: 0.82, radius: 0.68, color: '#EC4899', alpha: 0.75 },
      { x: 0.2, y: 0.82, radius: 0.62, color: '#F97316', alpha: 0.72 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #FB7185, transparent 65%), radial-gradient(circle at 80% 80%, #F59E0B, transparent 65%), linear-gradient(135deg, #7C2D12, #EC4899)',
  },
  {
    id: 'nordic-slate',
    name: 'Nordic Slate',
    baseColor: '#CBD5E1',
    angleDeg: 140,
    linearStops: ['#E2E8F0', '#CBD5E1'],
    shadowTint: '#1E293B',
    meshBlobs: [
      { x: 0.18, y: 0.18, radius: 0.68, color: '#F8FAFC', alpha: 0.92 },
      { x: 0.84, y: 0.2, radius: 0.62, color: '#BFDBFE', alpha: 0.78 },
      { x: 0.8, y: 0.82, radius: 0.66, color: '#C7D2FE', alpha: 0.74 },
      { x: 0.22, y: 0.82, radius: 0.6, color: '#E2E8F0', alpha: 0.85 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #F8FAFC, transparent 65%), radial-gradient(circle at 85% 75%, #BFDBFE, transparent 65%), linear-gradient(135deg, #CBD5E1, #E2E8F0)',
  },
  {
    id: 'electric-cobalt',
    name: 'Electric Cobalt',
    baseColor: '#172554',
    angleDeg: 135,
    linearStops: ['#1D4ED8', '#2563EB'],
    shadowTint: '#081230',
    meshBlobs: [
      { x: 0.15, y: 0.2, radius: 0.66, color: '#38BDF8', alpha: 0.82 },
      { x: 0.84, y: 0.18, radius: 0.65, color: '#2563EB', alpha: 0.86 },
      { x: 0.78, y: 0.84, radius: 0.68, color: '#4F46E5', alpha: 0.75 },
      { x: 0.22, y: 0.82, radius: 0.58, color: '#60A5FA', alpha: 0.55 },
    ],
    swatchCss:
      'radial-gradient(circle at 18% 20%, #38BDF8, transparent 62%), radial-gradient(circle at 82% 80%, #4F46E5, transparent 64%), linear-gradient(135deg, #172554, #1D4ED8)',
  },
  {
    id: 'obsidian-carbon',
    name: 'Obsidian Carbon',
    baseColor: '#09090B',
    angleDeg: 145,
    linearStops: ['#18181B', '#27272A'],
    shadowTint: '#000000',
    meshBlobs: [
      { x: 0.18, y: 0.16, radius: 0.68, color: '#3F3F46', alpha: 0.62 },
      { x: 0.82, y: 0.24, radius: 0.62, color: '#27272A', alpha: 0.75 },
      { x: 0.74, y: 0.84, radius: 0.66, color: '#52525B', alpha: 0.45 },
      { x: 0.22, y: 0.84, radius: 0.58, color: '#18181B', alpha: 0.8 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #52525B, transparent 62%), linear-gradient(135deg, #09090B, #27272A)',
  },
  {
    id: 'peach-blossom',
    name: 'Peach Blossom',
    baseColor: '#FDE68A',
    angleDeg: 135,
    linearStops: ['#FED7AA', '#FBCFE8'],
    shadowTint: '#7C2D12',
    meshBlobs: [
      { x: 0.18, y: 0.2, radius: 0.66, color: '#FDBA74', alpha: 0.88 },
      { x: 0.84, y: 0.2, radius: 0.64, color: '#F9A8D4', alpha: 0.82 },
      { x: 0.78, y: 0.84, radius: 0.68, color: '#FCA5A5', alpha: 0.72 },
      { x: 0.22, y: 0.82, radius: 0.62, color: '#FDE68A', alpha: 0.75 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #FDBA74, transparent 65%), radial-gradient(circle at 80% 80%, #F9A8D4, transparent 65%), linear-gradient(135deg, #FED7AA, #FCE7F3)',
  },
  {
    id: 'violet-haze',
    name: 'Violet Haze',
    baseColor: '#2E1065',
    angleDeg: 135,
    linearStops: ['#5B21B6', '#7C3AED'],
    shadowTint: '#14062E',
    meshBlobs: [
      { x: 0.16, y: 0.18, radius: 0.65, color: '#C084FC', alpha: 0.78 },
      { x: 0.86, y: 0.22, radius: 0.64, color: '#7C3AED', alpha: 0.82 },
      { x: 0.78, y: 0.84, radius: 0.66, color: '#EC4899', alpha: 0.62 },
      { x: 0.22, y: 0.82, radius: 0.6, color: '#6366F1', alpha: 0.65 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #C084FC, transparent 62%), radial-gradient(circle at 80% 80%, #EC4899, transparent 64%), linear-gradient(135deg, #2E1065, #5B21B6)',
  },
  {
    id: 'mint-glacial',
    name: 'Glacial Mint',
    baseColor: '#CCFBF1',
    angleDeg: 135,
    linearStops: ['#E0F2FE', '#CCFBF1'],
    shadowTint: '#0F4C5C',
    meshBlobs: [
      { x: 0.16, y: 0.2, radius: 0.68, color: '#99F6E4', alpha: 0.85 },
      { x: 0.84, y: 0.2, radius: 0.65, color: '#BAE6FD', alpha: 0.85 },
      { x: 0.76, y: 0.84, radius: 0.66, color: '#A5F3FC', alpha: 0.78 },
      { x: 0.22, y: 0.82, radius: 0.62, color: '#E0E7FF', alpha: 0.72 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #99F6E4, transparent 65%), radial-gradient(circle at 80% 80%, #BAE6FD, transparent 65%), linear-gradient(135deg, #E0F2FE, #CCFBF1)',
  },
  {
    id: 'crimson-studio',
    name: 'Crimson Glow',
    baseColor: '#450A0A',
    angleDeg: 135,
    linearStops: ['#7F1D1D', '#BE123C'],
    shadowTint: '#1F0407',
    meshBlobs: [
      { x: 0.18, y: 0.2, radius: 0.65, color: '#F43F5E', alpha: 0.8 },
      { x: 0.82, y: 0.22, radius: 0.62, color: '#FB923C', alpha: 0.65 },
      { x: 0.78, y: 0.84, radius: 0.68, color: '#9F1239', alpha: 0.78 },
      { x: 0.24, y: 0.8, radius: 0.6, color: '#E11D48', alpha: 0.62 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #F43F5E, transparent 62%), radial-gradient(circle at 80% 80%, #FB923C, transparent 64%), linear-gradient(135deg, #450A0A, #881337)',
  },
  {
    id: 'oceanic-teal',
    name: 'Deep Ocean',
    baseColor: '#082F49',
    angleDeg: 140,
    linearStops: ['#0C4A6E', '#0E7490'],
    shadowTint: '#031521',
    meshBlobs: [
      { x: 0.18, y: 0.18, radius: 0.66, color: '#22D3EE', alpha: 0.68 },
      { x: 0.84, y: 0.22, radius: 0.62, color: '#0284C7', alpha: 0.78 },
      { x: 0.78, y: 0.82, radius: 0.68, color: '#0D9488', alpha: 0.72 },
      { x: 0.22, y: 0.84, radius: 0.6, color: '#38BDF8', alpha: 0.52 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #22D3EE, transparent 64%), radial-gradient(circle at 80% 80%, #0D9488, transparent 64%), linear-gradient(135deg, #082F49, #0C4A6E)',
  },
  {
    id: 'lavender-mist',
    name: 'Lavender Mist',
    baseColor: '#EDE9FE',
    angleDeg: 135,
    linearStops: ['#EDE9FE', '#FCE7F3'],
    shadowTint: '#312E81',
    meshBlobs: [
      { x: 0.18, y: 0.2, radius: 0.66, color: '#DDD6FE', alpha: 0.9 },
      { x: 0.84, y: 0.2, radius: 0.64, color: '#FBCFE8', alpha: 0.82 },
      { x: 0.76, y: 0.82, radius: 0.66, color: '#C7D2FE', alpha: 0.8 },
      { x: 0.22, y: 0.82, radius: 0.62, color: '#F5D0FE', alpha: 0.7 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #DDD6FE, transparent 65%), radial-gradient(circle at 80% 80%, #FBCFE8, transparent 65%), linear-gradient(135deg, #EDE9FE, #F5F3FF)',
  },
  {
    id: 'amber-dusk',
    name: 'Amber Dusk',
    baseColor: '#271406',
    angleDeg: 135,
    linearStops: ['#78350F', '#B45309'],
    shadowTint: '#170B02',
    meshBlobs: [
      { x: 0.18, y: 0.18, radius: 0.65, color: '#F59E0B', alpha: 0.76 },
      { x: 0.82, y: 0.24, radius: 0.64, color: '#EA580C', alpha: 0.7 },
      { x: 0.78, y: 0.84, radius: 0.68, color: '#D97706', alpha: 0.62 },
      { x: 0.22, y: 0.82, radius: 0.58, color: '#FBBF24', alpha: 0.45 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #F59E0B, transparent 62%), radial-gradient(circle at 80% 80%, #EA580C, transparent 64%), linear-gradient(135deg, #271406, #78350F)',
  },
  {
    id: 'forest-sage',
    name: 'Sage Paper',
    baseColor: '#DCFCE7',
    angleDeg: 135,
    linearStops: ['#ECFDF5', '#D1FAE5'],
    shadowTint: '#064E3B',
    meshBlobs: [
      { x: 0.18, y: 0.2, radius: 0.66, color: '#A7F3D0', alpha: 0.85 },
      { x: 0.84, y: 0.22, radius: 0.64, color: '#D9F99D', alpha: 0.68 },
      { x: 0.78, y: 0.82, radius: 0.68, color: '#6EE7B7', alpha: 0.65 },
      { x: 0.22, y: 0.82, radius: 0.6, color: '#BAE6FD', alpha: 0.55 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #A7F3D0, transparent 65%), radial-gradient(circle at 80% 80%, #D9F99D, transparent 65%), linear-gradient(135deg, #ECFDF5, #D1FAE5)',
  },
  {
    id: 'cyber-magenta',
    name: 'Neon Dusk',
    baseColor: '#1E1B4B',
    angleDeg: 135,
    linearStops: ['#312E81', '#701A75'],
    shadowTint: '#090720',
    meshBlobs: [
      { x: 0.16, y: 0.18, radius: 0.66, color: '#EC4899', alpha: 0.8 },
      { x: 0.84, y: 0.2, radius: 0.62, color: '#6366F1', alpha: 0.82 },
      { x: 0.78, y: 0.84, radius: 0.68, color: '#06B6D4', alpha: 0.68 },
      { x: 0.22, y: 0.82, radius: 0.58, color: '#A855F7', alpha: 0.72 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #EC4899, transparent 62%), radial-gradient(circle at 80% 80%, #06B6D4, transparent 64%), linear-gradient(135deg, #1E1B4B, #701A75)',
  },
  {
    id: 'clean-paper',
    name: 'Studio Paper',
    baseColor: '#F4F4F5',
    angleDeg: 135,
    linearStops: ['#FFFFFF', '#E4E4E7'],
    shadowTint: '#18181B',
    meshBlobs: [
      { x: 0.2, y: 0.18, radius: 0.7, color: '#FFFFFF', alpha: 0.95 },
      { x: 0.84, y: 0.22, radius: 0.62, color: '#F4F4F5', alpha: 0.85 },
      { x: 0.78, y: 0.84, radius: 0.66, color: '#E4E4E7', alpha: 0.72 },
      { x: 0.2, y: 0.82, radius: 0.6, color: '#FAFAFA', alpha: 0.9 },
    ],
    swatchCss:
      'radial-gradient(circle at 20% 20%, #FFFFFF, transparent 65%), linear-gradient(135deg, #F4F4F5, #E4E4E7)',
  },
];

export const CANVAS_PRESETS: CanvasPreset[] = [
  {
    id: 'auto',
    label: 'Auto (Fit Shot)',
    shortLabel: 'Auto',
    width: 0,
    height: 0,
    ratioLabel: 'Native',
    hint: 'Pixel-for-pixel fit',
  },
  {
    id: 'x-post',
    label: 'X / Twitter Post',
    shortLabel: '16:9',
    width: 1600,
    height: 900,
    ratioLabel: '16:9',
    hint: 'Largest uncropped timeline card',
  },
  {
    id: 'product-hunt',
    label: 'Product Hunt Gallery',
    shortLabel: '1.67:1',
    width: 1270,
    height: 760,
    ratioLabel: '1.67:1',
    hint: 'Exact PH gallery carousel fit',
  },
  {
    id: 'reddit',
    label: 'Reddit Desktop',
    shortLabel: '4:3',
    width: 1440,
    height: 1080,
    ratioLabel: '4:3',
    hint: 'Zero feed letterboxing',
  },
  {
    id: 'square',
    label: 'Square (X / Reddit / LI)',
    shortLabel: '1:1',
    width: 1080,
    height: 1080,
    ratioLabel: '1:1',
    hint: 'Balanced multi-platform ratio',
  },
  {
    id: 'mobile',
    label: 'Mobile Feed Portrait',
    shortLabel: '4:5',
    width: 1080,
    height: 1350,
    ratioLabel: '4:5',
    hint: 'Max vertical presence on mobile',
  },
  {
    id: 'og-card',
    label: 'Open Graph / Link Card',
    shortLabel: '1.91:1',
    width: 1200,
    height: 628,
    ratioLabel: '1.91:1',
    hint: 'Show HN & og:image size',
  },
];

export const ANNOTATION_COLORS = [
  '#EF4444',
  '#F59E0B',
  '#10B981',
  '#3B82F6',
  '#ECEEF2',
  '#141518',
];

export const DEFAULT_SLIDERS = {
  padding: 64,
  inset: 14,
  roundness: 16,
  shadow: 65,
  noise: 8,
  tiltDeg: 0,
  zoom: 1,
} as const;

export function createInitialStudioState(): StudioState {
  return {
    backgroundMode: 'mesh',
    presetId: 'midnight-indigo',
    customPreset: null,
    padding: DEFAULT_SLIDERS.padding,
    inset: DEFAULT_SLIDERS.inset,
    autoInset: false,
    roundness: DEFAULT_SLIDERS.roundness,
    shadow: DEFAULT_SLIDERS.shadow,
    noise: DEFAULT_SLIDERS.noise,
    frameVariant: 'macos',
    frameTheme: 'auto',
    trafficLights: 'color',
    browserUrl: 'distridash.com',
    canvasPresetId: 'x-post',
    offsetX: 0,
    offsetY: 0,
    tiltDeg: DEFAULT_SLIDERS.tiltDeg,
    zoom: DEFAULT_SLIDERS.zoom,
    crop: { x: 0, y: 0, width: 1, height: 1 },
    annotations: [],
  };
}

export function createExampleLaunchState(): StudioState {
  return {
    backgroundMode: 'mesh',
    presetId: 'electric-cobalt',
    customPreset: null,
    padding: 64,
    inset: 12,
    autoInset: false,
    roundness: 16,
    shadow: 70,
    noise: 8,
    frameVariant: 'browser',
    frameTheme: 'dark',
    trafficLights: 'color',
    browserUrl: 'distridash.com/dashboard',
    canvasPresetId: 'x-post',
    offsetX: 0,
    offsetY: 0,
    tiltDeg: 0,
    zoom: 1,
    crop: { x: 0, y: 0, width: 1, height: 1 },
    annotations: [
      {
        id: 'example-arrow-1',
        kind: 'arrow',
        startX: 0.49,
        startY: 0.44,
        controlX: 0.42,
        controlY: 0.25,
        endX: 0.24,
        endY: 0.26,
        color: '#F59E0B',
        strokeWidth: 4,
        dashed: false,
      },
      {
        id: 'example-blur-1',
        kind: 'blur',
        x: 0.61,
        y: 0.80,
        width: 0.22,
        height: 0.085,
        mode: 'frosted',
        color: '#18181B',
      },
    ],
  };
}

export function resolvePreset(state: Pick<StudioState, 'presetId' | 'customPreset'>): StylePreset {
  if (state.customPreset && state.presetId === state.customPreset.id) {
    return state.customPreset;
  }
  return STYLE_PRESETS.find((p) => p.id === state.presetId) ?? STYLE_PRESETS[0]!;
}

export function resolveCanvasPreset(id: CanvasPresetId): CanvasPreset {
  return CANVAS_PRESETS.find((c) => c.id === id) ?? CANVAS_PRESETS[0]!;
}
