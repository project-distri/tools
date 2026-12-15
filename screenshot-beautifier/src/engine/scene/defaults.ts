/**
 * Scene & annotation default constructors + preset canvas sizes.
 * Adapted from ShotCandy (MIT) & Screenshot-Studio (Apache 2.0).
 */
import {
  type Annotation,
  type ArrowAnnotation,
  type BackgroundPatternSpec,
  type BackgroundSpec,
  type CanvasSize,
  type CardStyle,
  type CodeContent,
  type ImageFilters,
  type LoupeAnnotation,
  type PostContent,
  type RectAnnotation,
  type RedactAnnotation,
  SCENE_VERSION,
  type Scene,
  type StepAnnotation,
  type TextAnnotation,
} from "./types";

export const DEFAULT_FILTERS: ImageFilters = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  blur: 0,
  hueRotate: 0,
  grayscale: 0,
  sepia: 0,
  invert: 0,
};

export const DEFAULT_PATTERN: BackgroundPatternSpec = {
  kind: "none",
  spacing: 28,
  opacity: 0.16,
  color: "#ffffff",
};

export const DEFAULT_BACKGROUND: BackgroundSpec = {
  fill: {
    kind: "linear",
    angle: 135,
    stops: [
      { offset: 0, color: "#ffb38a" },
      { offset: 1, color: "#ff6f91" },
    ],
  },
  grain: { amount: 0, size: 1, seed: 7 },
  blur: 0,
  pattern: { ...DEFAULT_PATTERN },
  texture: null,
  vignette: null,
};

export const DEFAULT_CARD: CardStyle = {
  frame: {
    id: "none",
    theme: "auto",
    title: "distridash.com",
    url: "distridash.com/dashboard",
    browserVariant: "safari",
  },
  radius: 16,
  smoothing: 0.6,
  border: { width: 0, color: "#ffffff66" },
  inset: { width: 0, color: "auto" },
  shadow: { preset: "soft", strength: 1, color: "#2a1408" },
  tilt: { rotateX: 0, rotateY: 0, rotateZ: 0, perspective: 3 },
  transform: { scale: 1, offsetX: 0, offsetY: 0 },
  filters: { ...DEFAULT_FILTERS },
  stack: null,
  reflection: null,
};

function cloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createScene(overrides: Partial<Scene> = {}): Scene {
  return {
    version: SCENE_VERSION,
    canvas: {
      size: { kind: "auto" },
      padding: 80,
      anchor: "center",
      bleed: 0,
      fit: "auto",
      borderRadius: 0,
      watermark: {
        enabled: false,
        text: "distridash.com/tools",
        position: "bottom-right",
        opacity: 0.65,
      },
    },
    background: cloneSafe(DEFAULT_BACKGROUND),
    content: { kind: "image", assetId: null },
    card: cloneSafe(DEFAULT_CARD),
    overlays: [],
    annotations: [],
    meta: { name: "DistriDash Studio" },
    ...overrides,
  };
}

export function createAnnotation(kind: "text", id: string): TextAnnotation;
export function createAnnotation(kind: "arrow", id: string): ArrowAnnotation;
export function createAnnotation(kind: "rect", id: string): RectAnnotation;
export function createAnnotation(kind: "redact", id: string): RedactAnnotation;
export function createAnnotation(kind: "step", id: string): StepAnnotation;
export function createAnnotation(kind: "loupe", id: string): LoupeAnnotation;
export function createAnnotation(kind: Annotation["kind"], id: string): Annotation;
export function createAnnotation(kind: Annotation["kind"], id: string): Annotation {
  switch (kind) {
    case "text":
      return {
        id,
        kind,
        anchor: "content",
        x: 0.5,
        y: 0.45,
        text: "Key highlight",
        font: "sans",
        size: 42,
        weight: 700,
        color: "#1a1411",
        align: "center",
        background: "#fffcf7",
      };
    case "arrow":
      return {
        id,
        kind,
        anchor: "content",
        x1: 0.25,
        y1: 0.3,
        x2: 0.56,
        y2: 0.52,
        color: "#ff4f7b",
        width: 7,
        curve: 0.25,
        head: "triangle",
      };
    case "rect":
      return {
        id,
        kind,
        anchor: "content",
        x: 0.35,
        y: 0.35,
        w: 0.3,
        h: 0.2,
        style: "outline",
        color: "#ff4f7b",
        width: 5,
        radius: 10,
      };
    case "redact":
      return {
        id,
        kind,
        anchor: "content",
        x: 0.32,
        y: 0.38,
        w: 0.36,
        h: 0.14,
        mode: "mosaic",
        shape: "rectangle",
        strength: 18,
      };
    case "step":
      return {
        id,
        kind,
        anchor: "content",
        x: 0.5,
        y: 0.5,
        number: 1,
        color: "#ff4f7b",
        size: 38,
      };
    case "loupe":
      return {
        id,
        kind,
        anchor: "content",
        x: 0.5,
        y: 0.5,
        radius: 0.14,
        zoom: 2.0,
        borderColor: "#ffffff",
      };
  }
}

export interface SizePresetOption {
  id: string;
  label: string;
  hint: string;
  size: CanvasSize;
}

export const SIZE_PRESETS: readonly SizePresetOption[] = [
  { id: "auto", label: "Auto Fit", hint: "Adapts to image", size: { kind: "auto" } },
  {
    id: "16x9",
    label: "16:9",
    hint: "X, LinkedIn, Hero",
    size: { kind: "aspect", ratioW: 16, ratioH: 9, presetId: "16x9" },
  },
  {
    id: "4x3",
    label: "4:3",
    hint: "Product Hunt, Dribbble",
    size: { kind: "aspect", ratioW: 4, ratioH: 3, presetId: "4x3" },
  },
  {
    id: "1x1",
    label: "1:1",
    hint: "Square Social",
    size: { kind: "aspect", ratioW: 1, ratioH: 1, presetId: "1x1" },
  },
  {
    id: "4x5",
    label: "4:5",
    hint: "Instagram Portrait",
    size: { kind: "aspect", ratioW: 4, ratioH: 5, presetId: "4x5" },
  },
  {
    id: "9x16",
    label: "9:16",
    hint: "Stories & Reels",
    size: { kind: "aspect", ratioW: 9, ratioH: 16, presetId: "9x16" },
  },
  {
    id: "og",
    label: "Open Graph",
    hint: "1200 × 630",
    size: { kind: "fixed", width: 1200, height: 630, presetId: "og" },
  },
  {
    id: "x-banner",
    label: "X Header",
    hint: "1500 × 500",
    size: { kind: "fixed", width: 1500, height: 500, presetId: "x-banner" },
  },
  {
    id: "chrome-store",
    label: "Chrome Store",
    hint: "1280 × 800",
    size: { kind: "fixed", width: 1280, height: 800, presetId: "chrome-store" },
  },
];

export const DEFAULT_POST_CONTENT: PostContent = {
  kind: "post",
  variant: "testimonial",
  name: "Maya Lin",
  handle: "@mayalin_builds",
  avatarAssetId: null,
  text: "Turned every changelog screenshot on X into tracked trial signups inside DistriDash. Ten minutes to ship, zero guesswork on which post actually converted.",
  date: "Dec 15, 2026",
  theme: "candy",
  accent: "#ff5c8a",
  rating: 5,
  verified: true,
  metrics: {
    replies: "24",
    reposts: "68",
    likes: "512",
  },
  width: 680,
};

export const SAMPLE_CODE_SNIPPET = `import { trackAttribution } from "@distridash/sdk";

export async function recordSignup(req: Request) {
  const utm = new URL(req.url).searchParams.get("utm_campaign");

  // Bridge launch screenshots directly to recurring MRR
  return trackAttribution({
    source: "x-launch-card",
    campaign: utm ?? "v2-release",
    plan: "pro-monthly",
    mrrCents: 4900,
  });
}`;

export const DEFAULT_CODE_CONTENT: CodeContent = {
  kind: "code",
  code: SAMPLE_CODE_SNIPPET,
  language: "typescript",
  theme: "midnight-candy",
  chrome: "mac",
  title: "attribution.ts",
  lineNumbers: true,
  highlight: [6, 7],
  fontSize: 15,
  padding: 28,
  width: 0,
};

export function formatSizeLabel(size: CanvasSize): string {
  if (size.kind === "auto") return "Auto";
  const matched = size.presetId ? SIZE_PRESETS.find((p) => p.id === size.presetId) : undefined;
  if (matched) return matched.label;
  return size.kind === "aspect" ? `${size.ratioW}:${size.ratioH}` : `${size.width}×${size.height}`;
}
