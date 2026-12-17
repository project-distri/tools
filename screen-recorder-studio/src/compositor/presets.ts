/**
 * @module compositor/presets
 *
 * Unified GPU compositor configuration presets, background gradients (curated mesh, magic dark,
 * soft light, solid, and transparent), output canvas dimension resolution, and `usesLayerFilters`
 * 2-tier GPU filter gating logic.
 */
import type { AspectRatio, CanvasAppearance } from "../schema/project";

/** Normalized layer uniform payload consumed by WebGPU and 2D studio shaders. */
export interface CompositorLayerUniformSpec {
  frameWidth: number;
  frameHeight: number;
  cropX: number;
  cropY: number;
  cropWidth: number;
  cropHeight: number;
  targetWidth: number;
  targetHeight: number;
  motionBlurAmount: number;
  motionVectorMag: number;
  zoomVelocity: number;
  preserveSourceAlpha: boolean;
  enhanceUpscaleMix: number;
  enhanceDetailEnabled: boolean;
}

/**
 * Determines whether the heavy shader tier (2.2x-2.8x shrink-ring anti-shimmer, directional zoom/pan
 * motion blur taps, or Lanczos-3/detail sharpen) is active on this frame vs the lightweight plain
 * shader bypass. Keeps integrated/CPU WebGPU renderers fast when zoom/blur/shrink are idle.
 */
export function usesLayerFilters(spec: CompositorLayerUniformSpec): boolean {
  const plainSample = spec.enhanceUpscaleMix <= 0 && !spec.enhanceDetailEnabled;
  const noZoomBlur = spec.motionBlurAmount < 0.001 || spec.zoomVelocity < 0.0005;
  const noPanBlur = spec.motionBlurAmount < 0.001 || spec.motionVectorMag < 0.0005;
  if (!plainSample || !noZoomBlur || !noPanBlur) {
    return true;
  }
  if (spec.preserveSourceAlpha) {
    return false;
  }
  const safeW = Math.max(1, spec.targetWidth);
  const safeH = Math.max(1, spec.targetHeight);
  const ratioX = spec.cropWidth / safeW;
  const ratioY = spec.cropHeight / safeH;
  // Threshold 2.19 matches WGSL shrink_ring() 2.2 boundary with float guard margin
  return !(ratioX <= 2.19 && ratioY <= 2.19);
}

/** Resolves output pixel width and height for a target studio aspect ratio preset. */
export function resolveCanvasDimensions(aspectRatio: AspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case "9:16":
      return { width: 1080, height: 1920 };
    case "1:1":
      return { width: 1080, height: 1080 };
    case "4:5":
      return { width: 1080, height: 1350 };
    case "21:9":
      return { width: 2520, height: 1080 };
    case "16:9":
    default:
      return { width: 1920, height: 1080 };
  }
}

/** Descriptor for a built-in canvas backdrop gradient, mesh, or solid swatch. */
export interface StudioBackgroundPreset {
  id: string;
  label: string;
  type: CanvasAppearance["backgroundType"];
  value: string;
  stops: readonly [string, string, string?];
  angleDeg: number;
}

export const STUDIO_BACKGROUND_PRESETS: readonly StudioBackgroundPreset[] = [
  {
    id: "distri-indigo",
    label: "DistriDash Silk",
    type: "gradient",
    value: "linear-gradient(135deg, #312e81 0%, #4f46e5 48%, #7c3aed 100%)",
    stops: ["#312e81", "#4f46e5", "#7c3aed"],
    angleDeg: 135,
  },
  {
    id: "obsidian-glow",
    label: "Midnight Obsidian",
    type: "gradient",
    value: "linear-gradient(145deg, #09090b 0%, #18181b 55%, #312e81 100%)",
    stops: ["#09090b", "#18181b", "#312e81"],
    angleDeg: 145,
  },
  {
    id: "aurora-mesh",
    label: "Aurora Mesh",
    type: "gradient",
    value: "linear-gradient(135deg, #0f172a 0%, #0ea5e9 52%, #a855f7 100%)",
    stops: ["#0f172a", "#0ea5e9", "#a855f7"],
    angleDeg: 135,
  },
  {
    id: "sunset-launch",
    label: "Product Launch",
    type: "gradient",
    value: "linear-gradient(135deg, #ff512f 0%, #dd2476 100%)",
    stops: ["#ff512f", "#dd2476"],
    angleDeg: 135,
  },
  {
    id: "mint-editorial",
    label: "Clean Editorial",
    type: "gradient",
    value: "linear-gradient(155deg, #ecfdf5 0%, #dbeafe 100%)",
    stops: ["#ecfdf5", "#dbeafe"],
    angleDeg: 155,
  },
  {
    id: "emerald-depth",
    label: "Emerald Depth",
    type: "gradient",
    value: "linear-gradient(145deg, #052e16 0%, #10b981 100%)",
    stops: ["#052e16", "#10b981"],
    angleDeg: 145,
  },
  {
    id: "paper-slate",
    label: "Clean Paper",
    type: "solid",
    value: "#f8fafc",
    stops: ["#f8fafc", "#f8fafc"],
    angleDeg: 180,
  },
  {
    id: "studio-dark",
    label: "Studio Black",
    type: "solid",
    value: "#09090b",
    stops: ["#09090b", "#09090b"],
    angleDeg: 180,
  },
];

/** One-click studio look preset bundling backdrop, bezel, motion, and shadow defaults. */
export interface StudioScenePreset {
  id: string;
  label: string;
  previewBg: string;
  patch: Partial<CanvasAppearance>;
}

export const STUDIO_SCENE_PRESETS: readonly StudioScenePreset[] = [
  {
    id: "minimal-clean",
    label: "Minimal",
    previewBg: "linear-gradient(135deg, #312e81 0%, #4f46e5 55%, #7c3aed 100%)",
    patch: {
      backgroundType: "gradient",
      backgroundValue: "linear-gradient(135deg, #312e81 0%, #4f46e5 48%, #7c3aed 100%)",
      padding: 0.08,
      cornerRadius: 18,
      squirclePower: 4,
      shadowIntensity: 0.65,
      liquidGlassRim: false,
      deviceFrame: "none",
      tilt3dDeg: { x: 0, y: 0 },
    },
  },
  {
    id: "liquid-glass-pro",
    label: "macOS Glass",
    previewBg: "linear-gradient(145deg, #0f172a 0%, #0ea5e9 52%, #a855f7 100%)",
    patch: {
      backgroundType: "gradient",
      backgroundValue: "linear-gradient(135deg, #0f172a 0%, #0ea5e9 52%, #a855f7 100%)",
      padding: 0.1,
      cornerRadius: 22,
      squirclePower: 4,
      shadowIntensity: 0.85,
      liquidGlassRim: true,
      deviceFrame: "macos",
      tilt3dDeg: { x: 0, y: 0 },
    },
  },
  {
    id: "orbit-3d-hero",
    label: "3D Showcase",
    previewBg: "linear-gradient(145deg, #09090b 0%, #18181b 55%, #312e81 100%)",
    patch: {
      backgroundType: "gradient",
      backgroundValue: "linear-gradient(145deg, #09090b 0%, #18181b 55%, #312e81 100%)",
      padding: 0.11,
      cornerRadius: 20,
      squirclePower: 4,
      shadowIntensity: 0.85,
      liquidGlassRim: true,
      deviceFrame: "browser",
      tilt3dDeg: { x: -8, y: -14 },
    },
  },
  {
    id: "editorial-daylight",
    label: "Daylight",
    previewBg: "linear-gradient(155deg, #ecfdf5 0%, #dbeafe 100%)",
    patch: {
      backgroundType: "gradient",
      backgroundValue: "linear-gradient(155deg, #ecfdf5 0%, #dbeafe 100%)",
      padding: 0.09,
      cornerRadius: 18,
      squirclePower: 4,
      shadowIntensity: 0.55,
      liquidGlassRim: false,
      deviceFrame: "macos",
      tilt3dDeg: { x: 0, y: 0 },
    },
  },
  {
    id: "sunset-launch",
    label: "Launch Pop",
    previewBg: "linear-gradient(135deg, #ff512f 0%, #dd2476 100%)",
    patch: {
      backgroundType: "gradient",
      backgroundValue: "linear-gradient(135deg, #ff512f 0%, #dd2476 100%)",
      padding: 0.1,
      cornerRadius: 20,
      squirclePower: 4,
      shadowIntensity: 0.8,
      liquidGlassRim: true,
      deviceFrame: "macos",
      tilt3dDeg: { x: -6, y: 12 },
    },
  },
  {
    id: "full-bleed-raw",
    label: "Full Bleed",
    previewBg: "linear-gradient(145deg, #18181b 0%, #27272a 100%)",
    patch: {
      padding: 0,
      cornerRadius: 0,
      squirclePower: 2,
      shadowIntensity: 0,
      liquidGlassRim: false,
      deviceFrame: "none",
      tilt3dDeg: { x: 0, y: 0 },
    },
  },
];

/** Extracts `[startHex, midOrEndHex]` fallback stop pair from CSS linear-gradient/hex strings. */
export function parseCssStopsForShader(value: string): [string, string] {
  const hexes = value.match(/#[0-9a-fA-F]{3,8}/g);
  if (hexes && hexes.length >= 2) {
    return [hexes[0]!, hexes[hexes.length - 1]!];
  }
  if (hexes && hexes.length === 1) {
    return [hexes[0]!, hexes[0]!];
  }
  return ["#312e81", "#7c3aed"];
}

/** Parses a 6-digit hex color string into normalized linear-input `[r, g, b, a]` channels in `[0, 1]`. */
export function hexToRgba01(hex: string): [number, number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16) / 255;
    const g = parseInt(clean[1]! + clean[1]!, 16) / 255;
    const b = parseInt(clean[2]! + clean[2]!, 16) / 255;
    return [r, g, b, 1];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return [r, g, b, 1];
  }
  return [0.2, 0.18, 0.5, 1];
}
